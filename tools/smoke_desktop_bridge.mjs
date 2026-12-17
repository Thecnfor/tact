import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTactEnv, loadDotEnv } from '../packages/core/dist/index.js';

/**
 * 真 Electron 桌面桥端到端烟测（`pnpm smoke:desktop`）。
 *
 * 验证的是交付架构本身，不是单测替身：
 * 1. 用生产构建（`tact-app://local/`）启动 Electron，渲染层没有 HTTP 兜底；
 * 2. 经 CDP 在渲染层直接调用 `window.__tactOrpc`，走 oRPC MessagePort 到 utilityProcess；
 * 3. 覆盖账号、模板、设置、历史分页、Chrome 检测等真实业务往返；
 * 4. 在运行中从外部 SIGKILL utilityProcess，验证守护重启 + 重新握手；
 * 5. 可选（TACT_SMOKE_LIVE=1）：真实 Chrome 下执行一次任务（需要网络与已登录账号）。
 *
 * 数据隔离：使用临时 `TACT_DATA_HOME`，不污染真实用户数据。
 * 报告写到 `.local-workspace/smoke/`（gitignore）。
 *
 * 前置：`pnpm build`（主进程/渲染层/utility 产物已生成）。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(ROOT, 'apps/desktop/node_modules/.bin/electron');
const REPORT_DIR = path.join(ROOT, '.local-workspace', 'smoke');
loadDotEnv(ROOT);
const env = getTactEnv();
const DEBUG_PORT = Number(process.env.TACT_SMOKE_CDP_PORT ?? 9333);
const KEEP_DATA = process.env.TACT_SMOKE_KEEP === '1';
const LIVE = process.env.TACT_SMOKE_LIVE === '1';
const TIMEOUT_MS = env.TACT_SMOKE_TIMEOUT_MS;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function prepareDataHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tact-desktop-smoke-'));
  for (const sub of ['profiles', 'secrets']) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  return dir;
}

function pickDisplay() {
  for (let n = 90; n < 140; n += 1) {
    if (!fs.existsSync(`/tmp/.X11-unix/X${n}`)) return `:${n}`;
  }
  throw new Error('找不到空闲 X display');
}

function startXvfb(display) {
  return spawn('Xvfb', [display, '-screen', '0', '1600x1000x24', '-nolisten', 'tcp'], {
    stdio: 'ignore',
    detached: true,
  });
}

function startElectron(display, dataHome, userDataDir) {
  const args = [
    '.',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--remote-debugging-address=127.0.0.1',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--ozone-platform=x11',
    `--user-data-dir=${userDataDir}`,
  ];
  const child = spawn(ELECTRON, args, {
    cwd: path.join(ROOT, 'apps/desktop'),
    env: {
      ...process.env,
      DISPLAY: display,
      // 空字符串让 Main 走 tact-app://local/（生产路径），而不是 Vite dev server。
      ELECTRON_RENDERER_URL: '',
      TACT_SMOKE: '1',
      TACT_DATA_HOME: dataHome,
      TACT_REPO_ROOT: ROOT,
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let log = '';
  child.stdout.on('data', (d) => {
    log += d.toString();
  });
  child.stderr.on('data', (d) => {
    log += d.toString();
  });
  return { child, log: () => log };
}

async function waitForTarget(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const list = await res.json();
      const page = list.find(
        (t) => t.type === 'page' && /^(tact-app:|http:\/\/localhost|http:\/\/127\.0\.0\.1)/.test(t.url),
      );
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      /* 调试端口还没就绪 */
    }
    await sleep(300);
  }
  throw new Error('等待 CDP page target 超时');
}

async function connectCdp(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) entry.reject(new Error(`${msg.error.message}（${msg.error.code}）`));
    else entry.resolve(msg.result);
  });
  const send = (method, params = {}, timeoutMs = 60_000) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} 超时`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, send, close: () => ws.close() };
}

async function evaluate(cdp, expression, timeoutMs = 60_000) {
  const r = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    timeoutMs,
  );
  if (r.exceptionDetails) {
    const detail = r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'renderer 异常';
    throw new Error(detail);
  }
  return r.result?.value;
}

async function waitFor(label, fn, timeoutMs, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      if (Date.now() >= deadline) throw err;
    }
    if (Date.now() >= deadline) throw new Error(`等待超时：${label}`);
    await sleep(intervalMs);
  }
}

function readProc(pid) {
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const after = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { pid, ppid: Number(after[1]), cmdline: cmdline.join(' ') };
  } catch {
    return null;
  }
}

function descendants(rootPid) {
  const procs = fs
    .readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .map((name) => readProc(Number(name)))
    .filter(Boolean);
  const children = new Map();
  for (const proc of procs) {
    if (!children.has(proc.ppid)) children.set(proc.ppid, []);
    children.get(proc.ppid).push(proc);
  }
  const out = [];
  const queue = [rootPid];
  while (queue.length > 0) {
    const pid = queue.shift();
    for (const child of children.get(pid) ?? []) {
      out.push(child);
      queue.push(child.pid);
    }
  }
  return out;
}

function findUtilityPid(mainPid) {
  const procs = descendants(mainPid);
  const byEntry = procs.find((p) => p.cmdline.includes('utility.mjs'));
  if (byEntry) return byEntry;
  return procs.find((p) => p.cmdline.includes('--utility-sub-type=node.mojom.NodeService')) ?? null;
}

function orpcCallExpr(callExpr) {
  return `(async () => {
    const start = Date.now();
    try {
      const data = await window.__tactOrpc.${callExpr};
      return { ok: true, data, text: JSON.stringify(data), ms: Date.now() - start };
    } catch (err) {
      return { ok: false, error: { code: err?.code ?? null, message: String(err?.message ?? err) }, ms: Date.now() - start };
    }
  })()`;
}

async function orpcCall(cdp, callExpr, timeoutMs = 120_000) {
  return evaluate(cdp, orpcCallExpr(callExpr), timeoutMs);
}

async function handshake(cdp, timeoutMs = 30_000) {
  return waitFor(
    'MessagePort 握手完成',
    async () =>
      evaluate(
        cdp,
        `(async () => {
          try {
            await Promise.race([
              window.__tactOrpc.runtime_info({}),
              new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
            ]);
            return true;
          } catch {
            return false;
          }
        })()`,
      ),
    timeoutMs,
  );
}

async function main() {
  if (!fs.existsSync(ELECTRON)) {
    throw new Error(`缺少 Electron 可执行体：${ELECTRON}`);
  }
  const builtMain = path.join(ROOT, 'apps/desktop/out/main/index.mjs');
  const builtUtility = path.join(ROOT, 'apps/desktop/out/main/utility.mjs');
  if (!fs.existsSync(builtMain) || !fs.existsSync(builtUtility)) {
    throw new Error('缺少 apps/desktop/out 构建产物，请先运行 pnpm build');
  }

  const metrics = {};
  const dataHome = prepareDataHome();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tact-desktop-userdata-'));
  const display = pickDisplay();
  const xvfb = startXvfb(display);
  let electron = null;
  let cdp = null;

  try {
    await sleep(800);
    electron = startElectron(display, dataHome, userDataDir);
    const target = await waitForTarget(60_000);
    cdp = await connectCdp(target.webSocketDebuggerUrl);
    metrics.target_url = target.url;
    check('生产构建经 tact-app://local/ 加载', target.url.startsWith('tact-app://local/'), target.url);

    await waitFor(
      'preload 暴露 tactDesktop 与 oRPC 客户端',
      async () =>
        evaluate(
          cdp,
          'typeof window.tactDesktop !== "undefined" && typeof window.__tactOrpc !== "undefined"',
        ),
      30_000,
    );
    const handshakeStart = Date.now();
    await handshake(cdp, 60_000);
    metrics.handshake_ms = Date.now() - handshakeStart;
    check('preload 已暴露 tactDesktop 与 oRPC 客户端', true);
    check('MessagePort 握手完成', true, `${metrics.handshake_ms} ms`);

    const bridgeShape = await evaluate(
      cdp,
      `(() => {
        const b = window.tactDesktop;
        return {
          platform: b.platform,
          uiFlags: b.uiFlags,
          hasPickPath: typeof b.pickPath === 'function',
          hasWindowChrome: typeof b.setWindowChrome === 'function',
        };
      })()`,
    );
    metrics.bridge_shape = bridgeShape;
    check(
      '同步 uiFlags 注入生效 (TACT_SMOKE=1)',
      bridgeShape.uiFlags?.smoke === true,
      JSON.stringify(bridgeShape.uiFlags),
    );
    check('preload 暴露 pickPath 与 setWindowChrome', bridgeShape.hasPickPath && bridgeShape.hasWindowChrome);

    await evaluate(
      cdp,
      `(() => {
        window.__smoke = { statuses: [], events: [] };
        window.addEventListener('tact:bridge:status', (e) =>
          window.__smoke.statuses.push({ at: Date.now(), status: e.detail }));
        window.addEventListener('tact:event', (e) =>
          window.__smoke.events.push(e.detail));
        return true;
      })()`,
    );

    // 1) 运行时与初始化状态
    const info = await orpcCall(cdp, 'runtime_info({})');
    metrics.runtime_info = info.data;
    check(
      'oRPC runtime_info 返回正常',
      info.ok === true && Boolean(info.data?.version),
      info.text?.slice(0, 160),
    );
    check('数据目录指向隔离临时目录', info.data?.dataDir === dataHome, info.data?.dataDir ?? '');
    check('SQLite 已创建', typeof info.data?.dbPath === 'string' && fs.existsSync(info.data.dbPath));

    const setup0 = await orpcCall(cdp, 'setup_state({})');
    check(
      'setup_state 返回初始状态',
      setup0.ok === true && setup0.data?.account === null,
      setup0.text?.slice(0, 160),
    );
    check('Chrome 检测结果结构正常', Array.isArray(setup0.data?.chromeCandidates));

    const detect = await orpcCall(cdp, 'chrome_detect({})');
    check('chrome_detect 返回数组', detect.ok === true && Array.isArray(detect.data));

    // 2) 账号 / 模板 / 设置往返
    const created = await orpcCall(
      cdp,
      `account_create({ label: 'smoke', targetOrigin: 'https://www.douyin.com', proxy: null })`,
    );
    metrics.account = created.data;
    check(
      'account_create 返回账号',
      created.ok === true && typeof created.data?.id === 'string',
      created.text?.slice(0, 160),
    );
    const accountId = created.data?.id;

    const accounts = await orpcCall(cdp, 'account_list({})');
    check('account_list 包含新账号', accounts.ok === true && accounts.data?.some((a) => a.id === accountId));

    const templates = await orpcCall(cdp, 'template_list({})');
    check(
      'template_list 返回 10 个模板',
      templates.ok === true && templates.data?.length === 10,
      `count=${templates.data?.length}`,
    );

    if (accountId) {
      const applied = await orpcCall(
        cdp,
        `template_apply({ accountId: ${JSON.stringify(accountId)}, templateId: '01-food' })`,
      );
      check(
        'template_apply 写入规则树',
        applied.ok === true &&
          Array.isArray(applied.data?.ruleGroups) &&
          applied.data.ruleGroups.length === 2,
        applied.text?.slice(0, 160),
      );

      const exported = await orpcCall(cdp, `settings_export({ accountId: ${JSON.stringify(accountId)} })`);
      check('settings_export 返回 JSON 文本', exported.ok === true && typeof exported.data === 'string');
      const exportedOk = (() => {
        try {
          return JSON.parse(exported.data).ruleGroups.length === 2;
        } catch {
          return false;
        }
      })();
      check('settings_export 内容可解析', exportedOk);

      const validated = await orpcCall(
        cdp,
        `settings_validate({ accountId: ${JSON.stringify(accountId)}, settings: ${exported.data ?? '{}'} })`,
      );
      check(
        'settings_validate 返回校验结果',
        validated.ok === true && typeof validated.data?.ok === 'boolean',
      );

      const imported = await orpcCall(
        cdp,
        `settings_import({ accountId: ${JSON.stringify(accountId)}, json: ${JSON.stringify(exported.data ?? '')} })`,
      );
      check(
        'settings_import 往返成功',
        imported.ok === true && imported.data?.ok === true,
        imported.text?.slice(0, 160),
      );

      const saved = await orpcCall(
        cdp,
        `settings_save({ accountId: ${JSON.stringify(accountId)}, settings: ${exported.data ?? '{}'} })`,
      );
      check('settings_save 返回校验通过', saved.ok === true && saved.data?.ok === true);

      const aiGet = await orpcCall(cdp, 'ai_settings_get({})');
      check('ai_settings_get 返回默认配置', aiGet.ok === true && aiGet.data?.platform === 'deepseek');

      const aiSave = await orpcCall(
        cdp,
        `ai_settings_save({ update: { platform: 'deepseek', model: 'deepseek-chat', baseUrl: null, apiKey: null } })`,
      );
      check('ai_settings_save 持久化成功', aiSave.ok === true && aiSave.data?.model === 'deepseek-chat');

      const page = await orpcCall(cdp, 'job_page({ cursor: null, limit: 10 })');
      check(
        'job_page 返回空分页',
        page.ok === true && page.data?.items?.length === 0 && page.data?.total === 0,
      );

      const current = await orpcCall(cdp, 'job_current({})');
      check('job_current 无运行任务返回 null', current.ok === true && current.data === null);

      // 未构建 sidecar 时启动任务必须显式失败，且任务被标记为 error 而不是静默丢失。
      const sidecarPresent = info.data?.sidecarPresent === true;
      if (!sidecarPresent && !LIVE) {
        const started = await orpcCall(
          cdp,
          `job_start({ req: { accountId: ${JSON.stringify(accountId)}, url: '', settings: null } })`,
        );
        const jobId = started.data?.id;
        check('sidecar 缺失时 job_start 仍创建任务记录', started.ok === true && typeof jobId === 'string');
        if (jobId) {
          const job = await waitFor(
            '任务落为 error 状态',
            async () => {
              const detail = await orpcCall(cdp, `job_get({ jobId: ${JSON.stringify(jobId)} })`);
              return detail.ok && detail.data?.job?.status === 'error' ? detail.data : null;
            },
            15_000,
          );
          check('缺失 sidecar 的任务标记为 error', job.job.status === 'error', job.job.errorMessage ?? '');
          const deleted = await orpcCall(cdp, `job_delete({ jobId: ${JSON.stringify(jobId)} })`);
          check('job_delete 可删除已结束任务', deleted.ok === true);
        }
      } else if (LIVE) {
        const started = await orpcCall(
          cdp,
          `job_start({ req: { accountId: ${JSON.stringify(accountId)}, url: '', settings: null } })`,
        );
        check(
          'LIVE job_start 创建任务',
          started.ok === true && typeof started.data?.id === 'string',
          started.text?.slice(0, 160),
        );
        if (started.ok && started.data?.id) {
          const jobId = started.data.id;
          const ended = await waitFor(
            '任务结束事件',
            async () => {
              const detail = await orpcCall(cdp, `job_get({ jobId: ${JSON.stringify(jobId)} })`);
              if (!detail.ok) return null;
              return detail.data?.job?.status !== 'running' ? detail.data : null;
            },
            TIMEOUT_MS,
            1000,
          );
          check('LIVE 任务进入终态', ended.job.status !== 'running', ended.job.status);
          const events = await evaluate(cdp, 'window.__smoke.events.slice()');
          check('LIVE 渲染层收到桥转发事件', events.length > 0, `events=${events.length}`);
        }
      } else {
        console.log('      sidecar 已构建：设置 TACT_SMOKE_LIVE=1 可执行真实任务烟测。');
      }
    }

    // 3) utilityProcess 崩溃后自动重启 + 重新握手
    const utility = findUtilityPid(electron.child.pid);
    if (!utility) {
      throw new Error('未找到 utilityProcess 子进程，无法执行真崩溃测试');
    }
    metrics.utility_pid = utility.pid;
    const killAt = Date.now();
    process.kill(utility.pid, 'SIGKILL');
    console.log(`      已 SIGKILL utilityProcess (pid=${utility.pid})`);

    await waitFor(
      '收到 restarting 状态',
      async () =>
        (await evaluate(cdp, 'window.__smoke.statuses.map((s) => s.status)')).includes('restarting'),
      20_000,
    );
    await handshake(cdp, 60_000);
    metrics.restart_recovery_ms = Date.now() - killAt;
    const statuses = await evaluate(cdp, 'window.__smoke.statuses.slice()');
    check(
      'utilityProcess 崩溃后自动重启',
      statuses.some((s) => s.status === 'restarting'),
      statuses.map((s) => s.status).join(','),
    );
    check('重启后重新握手完成', metrics.restart_recovery_ms > 0, `${metrics.restart_recovery_ms} ms`);

    const afterRestart = await orpcCall(cdp, 'runtime_info({})');
    check('重启后业务请求仍可达', afterRestart.ok === true && Boolean(afterRestart.data?.version));

    const failed = checks.filter((c) => !c.ok);
    const report = {
      at: new Date().toISOString(),
      dataHome,
      passed: checks.length - failed.length,
      total: checks.length,
      checks,
      metrics,
    };
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    const reportPath = path.join(REPORT_DIR, `desktop-bridge-${Date.now()}.json`);
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`\n汇总：${report.passed}/${report.total} 通过`);
    console.log(`报告：${reportPath}`);
    console.log(JSON.stringify(metrics, null, 2));
    if (failed.length > 0) process.exitCode = 1;
  } catch (err) {
    console.error('\n烟测失败：', err instanceof Error ? err.message : String(err));
    if (electron) {
      const lines = electron.log().split('\n').slice(-40).join('\n');
      if (lines.trim()) console.error(`\nElectron 日志（末尾）：\n${lines}`);
      const tree = descendants(electron.child.pid)
        .map((p) => `  ${p.pid} <- ${p.ppid} ${p.cmdline.slice(0, 140)}`)
        .join('\n');
      if (tree) console.error(`\n进程树：\n${tree}`);
    }
    process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    for (const child of [electron?.child, xvfb]) {
      if (!child?.pid) continue;
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        /* 进程组已退出 */
      }
      try {
        child.kill('SIGTERM');
      } catch {
        /* 已退出 */
      }
    }
    await sleep(500);
    for (const child of [electron?.child, xvfb]) {
      if (!child?.pid) continue;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* 已退出 */
      }
    }
    if (!KEEP_DATA) {
      fs.rmSync(dataHome, { recursive: true, force: true });
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } else {
      console.log(`临时数据保留：${dataHome}`);
    }
  }
}

await main();
