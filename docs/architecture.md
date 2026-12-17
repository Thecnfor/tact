# tact — 本地/预发布 Web 应用 QA 工作流自动化

四层架构：**React 19 渲染层（Electron）** → **Main + UtilityProcess 业务宿主（oRPC over MessagePort）**
→ **数据/密钥（`node:sqlite` + OS keyring / 加密文件降级）** → **浏览器执行 Sidecar（Bun + Patchright，NDJSON over stdio）**。

目标面是**抖音 Web 推荐流**。站点相关的 URL、选择器、按键与时间常量全部集中在
`sidecar/src/douyin.ts`；决策（过滤、规则树、AI、活跃度阈值、熔断）全部在
`packages/core/`（UtilityProcess 内运行），sidecar 只执行 DOM 与网络观测。

---

## 1. 目录结构

```
tact/
├── package.json / pnpm-workspace.yaml
├── tsconfig.base.json
├── biome.json / knip.json / VERSION
├── docs/
│   ├── architecture.md          # 本文件（树 / DDL / 协议）
│   ├── worker-contract.md       # 冻结的 31 invoke / 3 event 契约面
│   └── laizan-reference.md
├── tools/
│   ├── arch_check.mjs           # UI / 环境变量 / 文件行数硬门禁
│   ├── verify_contracts.mjs     # invoke / event / router / schema / DDL / 协议 / 模板对齐
│   ├── sync_contracts.mjs       # Zod v4 -> packages/contracts/generated/*.schema.json
│   ├── sync_templates.mjs       # packages/core/templates/*.json -> engine/templates/*.ts
│   ├── version_sync.mjs         # VERSION -> package.json / README 徽章
│   └── smoke_desktop_bridge.mjs # 真 Electron 生产构建端到端烟测
├── apps/desktop/                # Electron 桌面端
│   ├── electron.vite.config.ts
│   ├── electron-builder.yml
│   ├── scripts/dev.mjs
│   └── src/
│       ├── main/
│       │   ├── index.ts         # 单实例、tact-app:// 协议、CSP、窗口状态、菜单、退出
│       │   ├── bridge.ts        # utilityProcess 守护、MessagePort 升级、事件转发、重启退避
│       │   ├── host-router.ts   # 主进程特权方法（secrets / chrome.select）
│       │   ├── secure-store.ts  # Electron safeStorage 封装
│       │   ├── window-chrome.ts # 三端标题栏/overlay 配色
│       │   ├── window-state.ts  # 持久化窗口尺寸位置（夹紧到可见区域）
│       │   └── single-instance.ts
│       ├── preload/index.ts     # contextBridge：tactDesktop、事件、MessagePort 桥
│       ├── utility/
│       │   ├── index.ts         # 等待 hello、升级 host port、挂载 renderer 端口
│       │   └── router.ts        # createTactRuntime + 31 方法 oRPC router
│       └── renderer/
│           ├── index.html / main.tsx / router.tsx / index.css
│           ├── public/theme-init.js
│           ├── lib/             # orpc、api、events、desktop、utils、validation、rule-tree
│           ├── store/           # zustand：ui / setup / config / jobs
│           ├── components/      # AppShell、RuleTree、LogStream、StatsBar、ConfirmDialog…
│           └── features/        # auth / config / history / detail / settings（@container 布局）
├── packages/
│   ├── contracts/src/           # models.ts、protocol.ts、rpc.ts、index.ts
│   ├── core/src/
│   │   ├── config/              # env.ts（唯一 env 入口）、paths.ts
│   │   ├── db/                  # index.ts（SCHEMA_SQL）、accounts/rules/jobs/steps/events/fixtures
│   │   ├── secrets/             # keyring + AEAD 文件降级
│   │   ├── platform/            # chrome.ts 三端探测、process-tree.ts 进程树终止
│   │   ├── sidecar/             # manager.ts 生命周期、transport.ts NDJSON 双向多路复用
│   │   ├── engine/              # rules / activity / ai / migrate / templates
│   │   ├── commands/            # setup / config / jobs / ai-settings / helpers
│   │   ├── rpc/router.ts        # 31 个扁平 snake_case oRPC 方法
│   │   ├── runtime.ts / state.ts / runner.ts / events.ts / errors.ts
│   ├── core/schema.sql          # 与 SCHEMA_SQL 语义一致的 DDL 参考
│   ├── core/templates/*.json    # 10 套行业模板（构建时经 engine/templates/*.ts 内嵌）
│   └── design-system/           # @tact/design-system：令牌、组件、a2ui
├── sidecar/
│   ├── package.json / tsconfig.json
│   ├── scripts/build.ts         # 编译到 build/bin/tact-sidecar-<triple>[.exe]
│   ├── scripts/douyin-smoke.ts / live-e2e-verify.ts
│   └── src/
│       ├── index.ts             # stdio NDJSON 主循环 + host RPC 客户端
│       ├── protocol.ts          # 帧与线协议类型（与 @tact/contracts 镜像）
│       ├── browser.ts           # launch / profile / storageState / captureLogin
│       ├── interceptor.ts       # 响应捕获 LRU + publish/verify 探测
│       ├── humanize.ts          # 输入/停顿/滚动节奏
│       ├── dom.ts               # 弹性选择器、条目抽取
│       ├── workflow.ts          # 唯一的目标相关执行器（解释 plan）
│       └── douyin.ts            # 站点常量：URL / 选择器 / 按键 / 时间
├── build/bin/                   # sidecar 产物（gitignore）
└── assets/                      # 应用图标
```

### 1.1 Electron 进程与安全边界

- **Main**：单实例锁、`tact-app://local/` 特权协议、生产 CSP、`contextIsolation: true`、
  `sandbox: true`、`nodeIntegration: false`、权限全部拒绝、导航仅允许精确 origin、
  `window.open` 仅 https 且转交系统浏览器。窗口持久化状态夹紧到可见屏幕，`ready-to-show` 后再显示。
- **Preload**：只暴露 `window.tactDesktop`（平台、uiFlags、窗口控制、剪贴板、密钥探测、文件选择）
  与事件桥；不暴露 Node API。
- **UtilityProcess**：承载 `@tact/core` runtime 与 31 方法 oRPC router；不监听任何 HTTP/TCP 端口，
  渲染层经 `MessagePort` 直连。主进程通过 host port 提供 `secrets.*` 与原生 `chrome.select` 对话框。
- **Renderer**：只依赖 `@tact/design-system` 与 `window.__tactOrpc`；无直接 `fetch`、无直接
  `localStorage`（zustand persist / theme-init 除外）、无原生 `<select>`。
- **事件**：Utility 订阅 `EventHub` → `parentPort` → Main `webContents.send('tact:events')` →
  Preload `CustomEvent('tact:event')` → 渲染层 `lib/events.ts`。事件不在 oRPC 方法面里。
- **重启**：Main 守护 utilityProcess，崩溃后 250ms 起指数退避至 5s 重启，重新握手后渲染层重连
  `MessagePort`；退出时先发 shutdown，70s 宽限后终止整棵进程树。

## 2. SQLite Schema

`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;`

使用 Node 内置 `node:sqlite`（`DatabaseSync`），由 Electron 以 `ELECTRON_RUN_AS_NODE=1` 运行
UtilityProcess。四张业务表 `accounts` / `rule_groups` / `jobs` / `step_records`，加两张支撑表
`fixture_usage`（冷却持久化）与 `job_events`（日志重放）。完整 DDL 见 `packages/core/schema.sql`
（嵌入在 `packages/core/src/db/index.ts` 的 `SCHEMA_SQL`，`verify:contracts` 校验两者一致）。

| 表 | 关键约束 | 解决的问题 |
| --- | --- | --- |
| `accounts` | `UNIQUE(target_origin,label)`；`profile_dir` 每账号隔离；`storage_ref` 仅存 keyring 引用名 | 多账号、无明文凭证 |
| `rule_groups` | `parent_id` 自引用 + `ON DELETE CASCADE`；`json_valid()` CHECK；`kind/relation/attachment_kind` CHECK | 递归树、写入即校验 |
| `fixture_usage` | 主键 `(rule_group_id, fixture_key)` | 文案/夹具冷却跨进程重启仍有效 |
| `jobs` | `attempted/confirmed/skipped/failed/untracked` 分列；`stop_reason`；`config_snapshot` 冻结 | 双口径统计、无 O(n²) 全量重写 |
| `step_records` | `UNIQUE(job_id,seq)`；`outcome` CHECK；`skip_reason` | 每条结果可审计、可分页 |
| `job_events` | `UNIQUE(job_id,seq)` | 详情页断线重连后补日志 |

分页：`jobs` 用游标 `(started_at,id) < (?,?)` 键集分页；`step_records` 用 `seq` 游标；均带 `total` 计数。
启动时把遗留 `running` 任务批量标记为 `error`（「应用异常关闭」）。

## 3. 宿主 ↔ Sidecar NDJSON 协议

### 3.1 传输

- 每帧 = 一行 UTF-8 JSON + `\n`；禁止帧内换行；单行上限 **8 MiB**，超限即 `E_FRAME_TOO_LARGE` 并重启 sidecar。
- 所有时间戳在线上统一为 **Unix 秒**；宿主侧对毫秒输入（`> 1e11`）做一次归一化，避免日志时间错位。
- 三条管道：宿主→sidecar `stdin`，sidecar→宿主 `stdout`，诊断日志走 `stderr`（宿主只转发，不解析）。
- **双向多路复用**：两侧都可发 `request`。宿主 id 前缀 `r-`，sidecar 前缀 `s-`，各自维护 pending 表，默认超时 30s
  （`workflow.run` 无超时，由 `maxDuration` 与取消令牌控制）。
- 不占端口，无防火墙弹窗；sidecar 退出码非 0 或 stdout EOF 均视为致命，宿主熔断并落 `error`。

### 3.2 帧

```json
{"v":1,"kind":"request","id":"r-7","method":"browser.launch","params":{...}}
{"v":1,"kind":"response","id":"r-7","ok":true,"result":{...}}
{"v":1,"kind":"response","id":"r-7","ok":false,"error":{"code":"E_TIMEOUT","message":"...","retryable":true}}
{"v":1,"kind":"notification","method":"event","params":{...}}
{"v":1,"kind":"notification","method":"ready","params":{"protocol":1,"version":"0.2.0","platform":"linux","capabilities":["browser","workflow","douyin"]}}
```

### 3.3 宿主 → Sidecar 方法

| method | params | result |
| --- | --- | --- |
| `hello` | `{protocol:1}` | `{protocol,version,platform,capabilities[]}` |
| `browser.launch` | `{executablePath,headless,userDataDir,proxy?,args?,viewport?,timeoutMs,startUrl?}` | `{pid,version,browserVersion}` |
| `browser.close` | `{force?}` | `{closed:true}` |
| `session.storageState` | `{}` | `{storageState}` |
| `session.restore` | `{storageState}` | `{restored:true}` |
| `session.waitForLogin` | `{readySelector?,flagKey,flagValue,timeoutMs,settleMs?}` | `{storageState,elapsedMs}` |
| `session.captureLogin` | `{url,timeoutMs}` | `{storageState,elapsedMs}` |
| `page.screenshot` | `{path,fullPage?}` | `{path}` |
| `workflow.run` | `{jobId,url,plan,limits,context}` | `WorkflowSummary` |
| `workflow.cancel` | `{jobId}` | `{cancelled:true}` |

`WorkflowSummary = {jobId,attempted,confirmed,failed,skipped,untracked,stopReason,durationMs}`
`stopReason ∈ completed|cancelled|max_duration|circuit_open|fatal`

### 3.4 Sidecar → 宿主方法（host RPC）

| method | params | result |
| --- | --- | --- |
| `host.classify` | `{jobId,seq,item}` | `{action:"run"\|"skip",ruleGroupId?,fixture?,attachmentPath?,skipReason?,dwellMs?}` |
| `host.activity` | `{jobId,seq,item}` | `{active,detail}` or `null` when the policy is disabled |
| `host.record` | `{jobId,seq,item,outcome,skipReason?,fixture?,attemptMs?,httpStatus?,detail?}` | `{ok:true}` |
| `host.shouldContinue` | `{jobId,counts}` | `{continue:boolean,reason?}` |

`item = {key,title,author,tags[],url?,itemType:number,signalTimestamps:number[],totalSignals:number}`

**决策权在宿主**：过滤、规则树、AI、活跃度阈值、冷却、熔断全部由 `host.classify` / `host.activity` /
`host.shouldContinue` 回答；sidecar 只执行 DOM 与网络观测，不再保留这些规则的 JS 副本。sidecar 侧保留
`maxDurationMs` 的本地兜底计时，避免宿主卡死时无限运行。

### 3.5 事件（19 种 + `log`）

`event = {jobId,seq,kind,message,payload?,at}`，宿主持久化到 `job_events` 并转发 `job:event`。

| kind | 语义 |
| --- | --- |
| `ready` | 拦截器与首屏就绪（`payload.stage = "ready"`） |
| `loaded` | 目标页加载完成 / 首条视频就绪 |
| `processing` | 开始处理第 N 个视频 |
| `item-miss` | 取不到当前视频元信息（记 `untracked`） |
| `skip-nonstandard` | `itemType !== 0` |
| `skip-blocked` | 命中作者/标题屏蔽词 |
| `fast-skip` | 规则树未命中 |
| `dwell` | 模拟观看 N 秒 |
| `open-panel` | 打开评论区 |
| `activity` | 活跃度结论 |
| `browse` | 面板内浏览停顿 |
| `attempt` | 提交尝试 |
| `confirmed` | 已确认成功（`comment/publish` 的 `status_code === 0`） |
| `failed` | 失败（超时或非 0，必落 `skipReason`） |
| `inactive` | 活跃度不足 |
| `challenge` / `challenge-cleared` / `challenge-timeout` / `challenge-error` | 验证码四态（人工接管 60s） |
| `completed` | 达到上限或正常收尾 |
| `log` | 中性记录（翻页停滞、关闭评论区走兜底按钮等） |

每个事件的可选 `payload.stage` 直接沿用 `laizan-reference.md` §3.14 的 19 个原始名字，便于对照。

### 3.6 错误码

`E_PROTOCOL` `E_FRAME_TOO_LARGE` `E_TIMEOUT` `E_BROWSER_LAUNCH` `E_BROWSER_GONE` `E_NAVIGATION` `E_UPLOAD` `E_CANCELLED` `E_VERIFY_TIMEOUT` `E_INTERNAL`

`retryable` 仅对 `E_TIMEOUT` / `E_NAVIGATION` 为 true，用于浏览器级重试（最多 2 次）。

### 3.7 任务时序

```mermaid
sequenceDiagram
  participant U as UtilityProcess (runner)
  participant S as Sidecar
  participant P as Target app
  U->>S: hello
  S-->>U: ready
  U->>S: browser.launch(profile, proxy, headless)
  U->>S: session.restore(storageState)
  U->>S: workflow.run(jobId, url, limits)
  loop 每个视频
    S->>P: 读 [data-e2e=feed-active-video] 的 data-e2e-vid
    S->>P: tab/feed → aweme 缓存 / __RENDER_DATA__ / DOM 兜底
    S->>U: host.classify(item)
    U-->>S: run/skip + fixture + dwellMs
    alt run
      S->>P: 观看 → x 开评论区（先挂 comment/list）→ 活跃度 → 逐字输入 → 上传 → Enter
      S->>P: comment/publish → status_code === 0 才算成功
      S->>U: host.record(outcome, httpStatus, skipReason)
      U-->>S: ok
    end
    S->>P: x 关评论区（失败则点 comment-icon）→ ArrowDown → 等下一个 active-video
    S->>U: event(kind,message)
    U->>U: persist + EventHub → Main → Renderer
  end
  S-->>U: WorkflowSummary
  U->>S: session.storageState / browser.close
```

## 4. 三端适配

| 关注点 | 实现 |
| --- | --- |
| Chrome 探测 | Windows: 注册表 App Paths + `ProgramFiles` 常见路径；macOS: `/Applications/Google Chrome.app/...` + Chromium/Edge 变体；Linux: `google-chrome-stable/google-chrome/chromium/chromium-browser` 与 `HOME`/`PATH` 探测 |
| 进程树 | Windows: `taskkill /T /F` 级联；Unix: 进程组 `killpg` / 后代遍历终止（`packages/core/src/platform/process-tree.ts`） |
| 标题栏 | macOS 原生红绿灯；Windows `titleBarOverlay` 同步主题色；Linux 自绘窗口控制 |
| 数据隔离 | `TACT_DATA_HOME` 或平台 appData 下的 `tact.db`、`profiles/<account_id>/`、`secrets/`（降级加密文件） |
| 密钥 | Electron `safeStorage`（主进程 host router）；不可用时降级为加密文件 |
| 打包 | `electron-builder.yml` 将 `build/bin` 作为 `extraResources` 打入；`electron-vite` 构建 main/preload/utility/renderer |

## 5. 与原版缺陷的对应修正

| 原版缺陷 | 本实现 |
| --- | --- |
| 发布失败当成功 | 唯一成功依据是 `comment/publish` 响应体的 `status_code === 0`；超时、非 0、缺字段 → `failed` + `skipReason`；`attempted` 与 `confirmed` 分列 |
| `goto` 未 await | `workflow.ts` 中所有导航 `await` 并显式处理超时 → `E_NAVIGATION` |
| 仅配图无文案校验冲突 | 叶子组校验统一为「`fixtures` 非空 或 `attachment` 非空」，前后端共用 `validateSettings` |
| 首屏 3 条丢失 | DOM 抽取 + `__RENDER_DATA__`/内联 JSON 兜底；仍取不到则显式 `untracked`，不静默丢弃 |
| 脆弱选择器 | `dom.ts` 语义定位（`[data-e2e]`/`aria-label`/`role`/`name`/图标类名）多级降级，禁止 `nth-child` 硬编码 |
| 无熔断 | `maxDurationSeconds` + `consecutiveFailureLimit`，触发即 `circuit_open` 收尾 |
| 翻页失败即重复评论同一条 | `workflow.ts` 记录本轮已处理的 `aweme_id`，翻页未推进时只重试翻页；连续 5 次停滞 → `fatal` |
| 验证码超时后继续跑 | 人工接管 60s 未清除 → `verify-timeout` 并终止任务（`fatal`），不再带着失效会话空转 |
| 文案重复 | `fixture_usage` + 冷却窗口 + 最少使用优先 |
| AI 无重试 | 10s 超时、2 次指数退避（400ms/1200ms，`p-retry`）、代码块容错解析、失败即 `shouldWatch:false` 不中断 |
| 历史 10 条 | SQLite 全量 + 游标分页 |
| 运行中可删 | `job_delete` 在宿主校验 `status`，`running` 直接拒绝 |
| 遗留 running | 启动时批量改 `error` + 「应用异常关闭」 |
