import type { AiPlatform, AiSettings, ChromeCandidate, LaunchTestResult, RuntimeInfo } from '@tact/contracts';
import {
  Alert,
  Badge,
  Button,
  Divider,
  Field,
  Label,
  notify,
  PageHeader,
  Select,
  Skeleton,
  Surface,
} from '@tact/design-system';
import { Check, CircleAlert, Copy, Monitor, RefreshCw, Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  aiSettingsGet,
  aiSettingsSave,
  chromeDetect,
  chromeSelect,
  runtimeInfo,
  setupTestChrome,
} from '../../lib/api';
import { desktopBridge } from '../../lib/desktop';
import { errorMessage } from '../../lib/utils';
import { useSetupStore } from '../../store/setup';

const PLATFORMS: { value: AiPlatform; label: string; models: string[] }[] = [
  { value: 'deepseek', label: 'DeepSeek', models: ['deepseek-chat', 'deepseek-reasoner'] },
  {
    value: 'ark',
    label: '火山引擎',
    models: ['doubao-seed-1.6-250615', 'doubao-1.5-pro-32k-250115'],
  },
  { value: 'openai_compatible', label: 'OpenAI 兼容', models: [] },
];

const PLATFORM_OPTIONS: Array<{ value: string; label: string; disabled?: boolean }> = [
  ...PLATFORMS.map((item) => ({ value: item.value as string, label: item.label })),
  { value: 'bailian', label: '阿里百炼（暂未开放）', disabled: true },
  { value: 'openai', label: 'OpenAI（暂未开放）', disabled: true },
];

const DEFAULT_BASE_URL: Partial<Record<AiPlatform, string>> = {
  deepseek: 'https://api.deepseek.com',
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
};

export function SettingsPage() {
  const { state, load } = useSetupStore();
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [savingAi, setSavingAi] = useState(false);
  const [clearAiOpen, setClearAiOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [chromePath, setChromePath] = useState('');
  const [candidates, setCandidates] = useState<ChromeCandidate[]>([]);
  const [testResult, setTestResult] = useState<LaunchTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [settings, info] = await Promise.all([aiSettingsGet(), runtimeInfo()]);
        setAi(settings);
        setModel(settings.model);
        setBaseUrl(settings.baseUrl ?? DEFAULT_BASE_URL[settings.platform] ?? '');
        setRuntime(info);
        setChromePath(state?.chromePath ?? '');
        setCandidates(state?.chromeCandidates ?? []);
      } catch (err) {
        setLoadError(errorMessage(err));
      }
    })();
  }, [state]);

  const platformModels = PLATFORMS.find((item) => item.value === ai?.platform)?.models ?? [];
  const needsBaseUrl = ai?.platform === 'openai_compatible';
  const modelOptions = platformModels.map((item) => ({ value: item, label: item }));

  async function saveAi() {
    if (!ai) return;
    if (!model.trim()) {
      notify('请选择或填写模型', { tone: 'danger' });
      return;
    }
    if (platformModels.length > 0 && !platformModels.includes(model.trim())) {
      notify('所选模型与平台不匹配', { tone: 'danger' });
      return;
    }
    if (needsBaseUrl && !baseUrl.trim()) {
      notify('OpenAI 兼容平台需要填写 Base URL', { tone: 'danger' });
      return;
    }
    setSavingAi(true);
    try {
      const saved = await aiSettingsSave({
        platform: ai.platform,
        model: model.trim(),
        baseUrl: baseUrl.trim() || null,
        apiKey: apiKey.trim() ? apiKey.trim() : null,
      });
      setAi(saved);
      setApiKey('');
      notify('已保存', {
        description: saved.hasApiKey ? 'API Key 已写入系统钥匙串' : '尚未配置 API Key',
        tone: 'ok',
      });
    } catch (err) {
      notify('保存失败', { description: errorMessage(err), tone: 'danger' });
    } finally {
      setSavingAi(false);
    }
  }

  async function clearAiSettings() {
    try {
      const saved = await aiSettingsSave({
        platform: 'deepseek',
        model: 'deepseek-chat',
        baseUrl: null,
        apiKey: '',
      });
      setAi(saved);
      setModel(saved.model);
      setBaseUrl('');
      setApiKey('');
      setClearAiOpen(false);
      notify('已清空模型配置', { tone: 'ok' });
    } catch (err) {
      notify('清空失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  async function detectChrome() {
    try {
      const found = await chromeDetect();
      setCandidates(found);
      const preferred = found.find((candidate) => candidate.exists);
      if (preferred && !chromePath) setChromePath(preferred.path);
      if (found.length === 0) notify('未找到 Chrome', { tone: 'warn' });
    } catch (err) {
      notify('检测失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  async function pickChrome() {
    try {
      const selected = await chromeSelect();
      if (selected) {
        setChromePath(selected);
        setTestResult(null);
      }
    } catch (err) {
      notify('选择 Chrome 失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  async function testChrome() {
    if (!chromePath.trim()) {
      notify('请先选择 Chrome 路径', { tone: 'danger' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const result = await setupTestChrome(chromePath.trim());
      setTestResult(result);
      if (result.ok) {
        await load();
        notify('已保存Chrome浏览器路径', { tone: 'ok' });
      } else {
        notify(`路径错误：${result.message || '无法启动，请检查路径'}`, { tone: 'danger' });
      }
    } catch (err) {
      notify(`路径检测异常：${errorMessage(err)}`, { tone: 'danger' });
    } finally {
      setTesting(false);
    }
  }

  async function openDouyinDebug() {
    const bridge = desktopBridge();
    const accountId = state?.account?.id;
    const executable = chromePath.trim() || state?.chromePath || '';
    if (!bridge?.openDouyinDebug) {
      notify('打开抖音首页失败', { description: '当前环境不支持桌面调试浏览器', tone: 'danger' });
      return;
    }
    if (!accountId) {
      notify('打开抖音首页失败', { description: '尚未初始化账号', tone: 'danger' });
      return;
    }
    if (!executable) {
      notify('打开抖音首页失败', { description: '请先保存 Chrome 浏览器路径', tone: 'danger' });
      return;
    }
    try {
      const result = await bridge.openDouyinDebug({
        accountId,
        chromePath: executable,
        url: state?.account?.targetOrigin || 'https://www.douyin.com/?recommend=1',
      });
      if (result.ok) notify(result.message || '已成功打开抖音首页', { tone: 'ok' });
      else notify(result.message || '打开抖音首页失败', { tone: 'danger' });
    } catch (err) {
      notify(`打开抖音首页异常：${errorMessage(err)}`, { tone: 'danger' });
    }
  }

  async function copyPath(path: string) {
    const bridge = desktopBridge();
    if (!bridge?.copyText) return;
    const ok = await bridge.copyText(path);
    notify(ok ? '路径已复制' : '复制失败', { tone: ok ? 'ok' : 'danger' });
  }

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-5 py-3">
        <PageHeader title="全局设置" description="AI 判定模型、Chrome 路径与本地运行环境。" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4">
          {loadError ? (
            <Alert
              tone="danger"
              icon={<CircleAlert className="size-4" strokeWidth={1.8} />}
              title="读取设置失败"
            >
              {loadError}
            </Alert>
          ) : null}

          <Surface className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-subtitle font-semibold text-[var(--text-primary)]">模型设置</h2>
                <p className="mt-1 text-dense text-[var(--text-tertiary)]">
                  仅 AI 规则组会调用模型；请求失败按「不处理」处理，不中断任务。
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {ai?.hasApiKey ? <Badge tone="ok">已配置密钥</Badge> : <Badge tone="neutral">无密钥</Badge>}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!ai || savingAi}
                  onClick={() => setClearAiOpen(true)}
                >
                  清空配置
                </Button>
                <Button variant="primary" size="sm" loading={savingAi} onClick={() => void saveAi()}>
                  {savingAi ? '保存中…' : '保存'}
                </Button>
              </div>
            </div>

            {!ai ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ai-platform">平台</Label>
                    <Select
                      ariaLabel="选择平台"
                      className="w-full"
                      value={ai.platform}
                      placeholder="选择平台"
                      options={PLATFORM_OPTIONS}
                      onValueChange={(value) => {
                        const platform = value as AiPlatform;
                        const models = PLATFORMS.find((item) => item.value === platform)?.models ?? [];
                        setAi((current) => (current ? { ...current, platform } : current));
                        setModel(models[0] ?? '');
                        setBaseUrl(DEFAULT_BASE_URL[platform] ?? '');
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="ai-model">选择模型</Label>
                    {platformModels.length > 0 ? (
                      <Select
                        ariaLabel="选择模型"
                        className="w-full"
                        value={model}
                        placeholder="选择模型"
                        options={modelOptions}
                        onValueChange={setModel}
                      />
                    ) : (
                      <Field
                        id="ai-model"
                        value={model}
                        placeholder="模型名称，例如 gpt-4o-mini"
                        onChange={(event) => setModel(event.target.value)}
                      />
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-base">Base URL{needsBaseUrl ? '（必填）' : '（可选覆盖）'}</Label>
                  <Field
                    id="ai-base"
                    value={baseUrl}
                    spellCheck={false}
                    placeholder={DEFAULT_BASE_URL[ai.platform] ?? 'https://…/v1'}
                    onChange={(event) => setBaseUrl(event.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-key">API Key</Label>
                  <Field
                    id="ai-key"
                    type="password"
                    value={apiKey}
                    autoComplete="off"
                    placeholder="请输入当前平台的 API Key"
                    onChange={(event) => setApiKey(event.target.value)}
                  />
                  <span className="text-meta text-[var(--text-tertiary)]">
                    {ai.hasApiKey
                      ? '钥匙串中已有密钥；填写新值会覆盖，留空则保留原值。'
                      : '密钥保存在系统钥匙串，不落数据库。'}
                  </span>
                </div>
              </>
            )}
          </Surface>

          <Surface className="flex flex-col gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-subtitle font-semibold text-[var(--text-primary)]">
                <Monitor className="size-4 text-[var(--text-tertiary)]" strokeWidth={1.7} />
                Chrome浏览器路径
              </h2>
              <p className="mt-1 text-dense text-[var(--text-tertiary)]">
                任务与登录都复用该可执行文件；验证通过后会自动保存路径。
              </p>
            </div>

            <div className="flex flex-col gap-2 @md:flex-row">
              <Field
                aria-label="Chrome 可执行文件路径"
                value={chromePath}
                spellCheck={false}
                placeholder="/usr/bin/google-chrome-stable"
                onChange={(event) => {
                  setChromePath(event.target.value);
                  setTestResult(null);
                }}
              />
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void pickChrome()}>
                  选择
                </Button>
                <Button variant="secondary" onClick={() => void detectChrome()}>
                  <RefreshCw className="size-3.5" strokeWidth={1.8} />
                  重新检测
                </Button>
                <Button variant="primary" loading={testing} onClick={() => void testChrome()}>
                  {testing ? '正在验证路径...' : '保存'}
                </Button>
              </div>
            </div>

            <div className="text-dense leading-6 text-[var(--text-tertiary)]">
              <div>Mac：默认/Applications/Google Chrome.app/Contents/MacOS/Google Chrome</div>
              <div>Windows：请选择 chrome.exe 或手动输入</div>
            </div>

            {testResult ? (
              <Alert
                tone={testResult.ok ? 'ok' : 'danger'}
                icon={
                  testResult.ok ? (
                    <Check className="size-4" strokeWidth={1.9} />
                  ) : (
                    <CircleAlert className="size-4" strokeWidth={1.9} />
                  )
                }
              >
                {testResult.ok
                  ? `Chrome ${testResult.browserVersion ?? ''} · ${testResult.elapsedMs}ms`
                  : testResult.message}
              </Alert>
            ) : null}

            {candidates.length > 0 ? (
              <div className="flex flex-col gap-1">
                {candidates.map((candidate) => (
                  <button
                    key={candidate.path}
                    type="button"
                    onClick={() => {
                      setChromePath(candidate.path);
                      setTestResult(null);
                    }}
                    className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] px-2.5 py-1.5 text-left text-dense transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-inset)]"
                  >
                    <span className="shrink-0 font-medium text-[var(--text-primary)]">{candidate.label}</span>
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
          </Surface>

          <Surface className="flex flex-col gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-subtitle font-semibold text-[var(--text-primary)]">
                <Terminal className="size-4 text-[var(--text-tertiary)]" strokeWidth={1.7} />
                运行环境
              </h2>
              <p className="mt-1 text-dense text-[var(--text-tertiary)]">用于排查 sidecar 与数据目录问题。</p>
            </div>

            <div className="flex flex-col gap-2 text-dense">
              <InfoRow label="版本" value={runtime?.version ?? '—'} />
              <InfoRow label="系统" value={runtime ? `${runtime.os} / ${runtime.arch}` : '—'} />
              <InfoRow
                label="Sidecar"
                value={runtime ? (runtime.sidecarPresent ? (runtime.sidecarPath ?? '已就绪') : '缺失') : '—'}
                tone={runtime ? (runtime.sidecarPresent ? 'ok' : 'danger') : undefined}
              />
              <InfoRow
                label="数据目录"
                value={runtime?.dataDir ?? '—'}
                mono
                action={
                  runtime ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="复制数据目录"
                      onClick={() => void copyPath(runtime.dataDir)}
                    >
                      <Copy className="size-3.5" strokeWidth={1.7} />
                    </Button>
                  ) : null
                }
              />
              <InfoRow label="数据库" value={runtime?.dbPath ?? '—'} mono />
            </div>

            {runtime?.debug ? (
              <>
                <Divider />
                <div className="flex flex-col gap-2">
                  <span className="text-subtitle font-semibold text-[var(--text-primary)]">调试</span>
                  <span className="text-dense text-[var(--text-tertiary)]">
                    此模块仅在开发模式下可见，用于调试功能。
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void openDouyinDebug()}>
                      抖音首页调试
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void copyPath(runtime.dataDir)}>
                      <Copy className="size-3.5" strokeWidth={1.8} />
                      复制数据目录路径
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
          </Surface>
        </div>
      </div>

      <ConfirmDialog
        open={clearAiOpen}
        title="确认清空模型配置"
        description="此操作将恢复模型设置为默认值，是否继续？"
        confirmLabel="继续"
        cancelLabel="取消"
        onOpenChange={setClearAiOpen}
        onConfirm={clearAiSettings}
      />
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
  tone,
  action,
}: {
  label: string;
  value: string;
  mono?: boolean;
  tone?: 'ok' | 'danger';
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-20 shrink-0 text-[var(--text-tertiary)]">{label}</span>
      <span
        className={
          tone === 'ok'
            ? 'min-w-0 flex-1 truncate text-[var(--ok-ink)]'
            : tone === 'danger'
              ? 'min-w-0 flex-1 truncate text-[var(--danger-ink)]'
              : mono
                ? 'min-w-0 flex-1 truncate font-mono-code text-[var(--text-secondary)]'
                : 'min-w-0 flex-1 truncate text-[var(--text-secondary)]'
        }
        title={value}
      >
        {value}
      </span>
      {action}
    </div>
  );
}
