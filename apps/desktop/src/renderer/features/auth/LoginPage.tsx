import type { ChromeCandidate, LaunchTestResult, LoginResult } from '@tact/contracts';
import {
  Alert,
  Badge,
  Button,
  cn,
  Divider,
  Field,
  Label,
  PageHeader,
  Spinner,
  Surface,
} from '@tact/design-system';
import { useNavigate } from '@tanstack/react-router';
import { Check, CircleAlert, LogIn, MonitorCheck, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { accountCreate, chromeDetect, chromeSelect, setupLogin, setupTestChrome } from '../../lib/api';
import { errorMessage } from '../../lib/utils';
import { useSetupStore } from '../../store/setup';

const STEPS = [
  { title: '设置Chrome浏览器路径', description: '选择或输入Chrome路径' },
  { title: '登录抖音', description: '启动浏览器完成登录' },
  { title: '设置完成，进入系统', description: undefined },
] as const;

export function LoginPage() {
  const navigate = useNavigate();
  const { state, load, loading } = useSetupStore();
  const [step, setStep] = useState(0);

  const [chromePath, setChromePath] = useState('');
  const [candidates, setCandidates] = useState<ChromeCandidate[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LaunchTestResult | null>(null);

  const [origin, setOrigin] = useState('https://www.douyin.com');
  const [label, setLabel] = useState('默认账号');

  const [loggingIn, setLoggingIn] = useState(false);
  const [loginResult, setLoginResult] = useState<LoginResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    void load();
  }, [load]);

  // Seed the chrome path/candidates once when setup state first arrives. Do
  // not re-run when the user clears the field, otherwise the empty-path
  // validation error is impossible to reach.
  useEffect(() => {
    if (!state || initializedRef.current) return;
    initializedRef.current = true;
    setCandidates(state.chromeCandidates);
    const preferred =
      state.chromePath ?? state.chromeCandidates.find((candidate) => candidate.exists)?.path ?? '';
    if (preferred) setChromePath(preferred);
  }, [state]);

  const account = state?.account ?? null;

  async function detectChrome() {
    setDetecting(true);
    setError(null);
    try {
      const found = await chromeDetect();
      setCandidates(found);
      if (!chromePath) {
        const preferred = found.find((candidate) => candidate.exists) ?? found[0];
        if (preferred) setChromePath(preferred.path);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDetecting(false);
    }
  }

  async function pickChrome() {
    setError(null);
    try {
      const selected = await chromeSelect();
      if (selected) {
        setChromePath(selected);
        setTestResult(null);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function verifyAndAdvance(advance: boolean): Promise<boolean> {
    const trimmed = chromePath.trim();
    if (!trimmed) {
      setError('请选择或输入Chrome可执行文件路径');
      return false;
    }
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const result = await setupTestChrome(trimmed);
      setTestResult(result);
      if (!result.ok) {
        setError(`拉起失败，请检查路径: ${result.message}`);
        return false;
      }
      await load();
      if (advance) setStep(1);
      return true;
    } catch (err) {
      setError(`路径异常：${errorMessage(err)}`);
      return false;
    } finally {
      setTesting(false);
    }
  }

  async function nextFromChrome() {
    const ok = await verifyAndAdvance(false);
    if (!ok) return;
    const accountId = await ensureAccount();
    if (!accountId) return;
    setStep(1);
  }

  async function ensureAccount(): Promise<string | null> {
    if (account) return account.id;
    const trimmedOrigin = origin.trim();
    if (!trimmedOrigin) {
      setError('请填写抖音站点地址');
      return null;
    }
    try {
      const created = await accountCreate({
        label: label.trim() || '默认账号',
        targetOrigin: trimmedOrigin,
        proxy: null,
      });
      await load();
      return created.id;
    } catch (err) {
      setError(errorMessage(err));
      return null;
    }
  }

  async function beginLogin() {
    const accountId = account?.id ?? (await ensureAccount());
    if (!accountId) return;
    setLoggingIn(true);
    setError(null);
    setLoginResult(null);
    try {
      const result = await setupLogin(accountId);
      setLoginResult(result);
      if (result.ok) {
        await load();
        setStep(2);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoggingIn(false);
    }
  }

  return (
    <div className="@container flex h-full min-h-0 justify-center overflow-y-auto bg-[var(--surface-sunken)] p-6">
      <div className="my-auto flex w-full max-w-[600px] flex-col gap-4">
        <PageHeader
          title="初始化设置"
          description="连接本机 Chrome，登录你的抖音账号，之后所有任务复用该登录态。"
          badges={<Badge tone="neutral">首次启动向导</Badge>}
        />

        <ol className="flex items-start gap-2">
          {STEPS.map((item, index) => (
            <li key={item.title} className="flex flex-1 items-start gap-2">
              <span
                className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-full border text-meta font-semibold',
                  index < step && 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]',
                  index === step &&
                    'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]',
                  index > step &&
                    'border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-tertiary)]',
                )}
              >
                {index < step ? <Check className="size-3.5" strokeWidth={2.2} /> : index + 1}
              </span>
              <span className="flex min-w-0 flex-col">
                <span
                  className={cn(
                    'truncate text-dense',
                    index === step ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]',
                  )}
                >
                  {item.title}
                </span>
                {item.description ? (
                  <span className="truncate text-meta text-[var(--text-tertiary)]">{item.description}</span>
                ) : null}
              </span>
              {index < STEPS.length - 1 ? (
                <span className="mt-3 h-px flex-1 bg-[var(--border-subtle)]" aria-hidden="true" />
              ) : null}
            </li>
          ))}
        </ol>

        <Surface className="flex flex-col gap-4">
          {step === 0 ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="chrome-path">Chrome安装路径：</Label>
                <div className="flex flex-col gap-2 @md:flex-row">
                  <Field
                    id="chrome-path"
                    value={chromePath}
                    spellCheck={false}
                    placeholder="请选择或输入Chrome可执行文件路径"
                    onChange={(event) => {
                      setChromePath(event.target.value);
                      setTestResult(null);
                    }}
                  />
                  <div className="flex shrink-0 gap-2">
                    <Button variant="secondary" onClick={() => void pickChrome()}>
                      选择
                    </Button>
                    <Button variant="ghost" loading={detecting} onClick={() => void detectChrome()}>
                      {!detecting ? <RefreshCw className="size-3.5" strokeWidth={1.8} /> : null}
                      {detecting ? '检测中…' : '自动检测'}
                    </Button>
                  </div>
                </div>
                {candidates.length > 0 ? (
                  <div className="mt-1 flex flex-col gap-1">
                    {candidates.map((candidate) => (
                      <button
                        key={candidate.path}
                        type="button"
                        onClick={() => {
                          setChromePath(candidate.path);
                          setTestResult(null);
                        }}
                        className={cn(
                          'flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-dense transition-colors duration-[var(--dur-fast)]',
                          candidate.path === chromePath
                            ? 'border-[var(--border-strong)] bg-[var(--surface-elevated)]'
                            : 'border-[var(--border-subtle)] hover:bg-[var(--surface-inset)]',
                          !candidate.exists && 'opacity-60',
                        )}
                      >
                        <span className="shrink-0 font-medium text-[var(--text-primary)]">
                          {candidate.label}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono-code text-meta text-[var(--text-tertiary)]">
                          {candidate.path}
                        </span>
                        <Badge tone={candidate.exists ? 'ok' : 'neutral'}>
                          {candidate.exists ? '存在' : '缺失'}
                        </Badge>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="text-dense leading-6 text-[var(--text-tertiary)]">
                <div>Mac 默认：/Applications/Google Chrome.app/Contents/MacOS/Google Chrome</div>
                <div>Windows：请选择 chrome.exe 或手动输入</div>
              </div>

              <Divider />

              <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="target-origin">抖音站点地址</Label>
                  <Field
                    id="target-origin"
                    value={origin}
                    spellCheck={false}
                    disabled={Boolean(account)}
                    placeholder="https://www.douyin.com"
                    onChange={(event) => setOrigin(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="account-label">账号名称</Label>
                  <Field
                    id="account-label"
                    value={label}
                    disabled={Boolean(account)}
                    onChange={(event) => setLabel(event.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  loading={testing}
                  onClick={() => void verifyAndAdvance(false)}
                >
                  {testing ? '验证中…' : '测试启动'}
                </Button>
                {testResult ? (
                  <Badge tone={testResult.ok ? 'ok' : 'danger'}>
                    {testResult.ok
                      ? `Chrome ${testResult.browserVersion ?? ''} · ${testResult.elapsedMs}ms`
                      : testResult.message}
                  </Badge>
                ) : null}
                <Button
                  variant="primary"
                  className="ml-auto"
                  loading={testing}
                  onClick={() => void nextFromChrome()}
                >
                  <MonitorCheck className="size-4" strokeWidth={1.8} />
                  下一步
                </Button>
              </div>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-subtitle font-semibold text-[var(--text-primary)]">
                  当前未登录，请先登录抖音账号
                </h2>
                <p className="text-dense leading-relaxed text-[var(--text-tertiary)]">
                  浏览器会以有头模式打开抖音推荐页并等待登录面板消失，最长 180
                  秒。请扫码或输入验证码完成登录，系统会在{' '}
                  <code className="font-mono-code">HasUserLogin</code> 写入后保存完整登录态。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" loading={loggingIn} onClick={() => void beginLogin()}>
                  <LogIn className="size-4" strokeWidth={1.8} />
                  {loggingIn ? '等待登录中…' : '抖音账号登录'}
                </Button>
                {loggingIn ? (
                  <span className="flex items-center gap-1.5 text-dense text-[var(--text-tertiary)]">
                    <Spinner className="size-3" />
                    正在等待登录完成（最多 180s）
                  </span>
                ) : null}
                {loginResult && !loggingIn ? (
                  <Badge tone={loginResult.ok ? 'ok' : 'danger'}>
                    {loginResult.message} · {Math.round(loginResult.elapsedMs / 1000)}s
                  </Badge>
                ) : null}
              </div>

              <Divider />

              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setStep(0)}>
                  返回上一步
                </Button>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-subtitle font-semibold text-[var(--text-primary)]">欢迎使用“来赞”</h2>
                <p className="text-dense leading-relaxed text-[var(--text-tertiary)]">
                  登录态已安全保存。设置完成，进入系统后配置规则组并开始第一个任务。
                </p>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2.5 text-dense">
                <span>
                  账号：
                  <span className="font-medium text-[var(--text-primary)]">{account?.label ?? label}</span>
                </span>
                <span>
                  目标：
                  <span className="font-medium text-[var(--text-primary)]">
                    {account?.targetOrigin ?? origin}
                  </span>
                </span>
                <span>
                  Chrome：
                  <span className="font-mono-code text-meta text-[var(--text-secondary)]">{chromePath}</span>
                </span>
              </div>
              <Button variant="primary" onClick={() => void navigate({ to: '/tools/web-qa/config' })}>
                开始使用
              </Button>
            </div>
          ) : null}

          {error ? (
            <Alert tone="danger" icon={<CircleAlert className="size-4" strokeWidth={1.8} />} title="操作失败">
              {error}
            </Alert>
          ) : null}
          {loading && !state ? <p className="text-dense text-[var(--text-tertiary)]">读取环境信息…</p> : null}
        </Surface>

        <p className="text-center text-meta text-[var(--text-tertiary)]">
          仅用于你本机/预发布环境的自动化验证
        </p>
      </div>
    </div>
  );
}
