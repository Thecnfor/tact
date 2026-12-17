import type { TemplateSummary } from '@tact/contracts';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Label,
  notify,
  PageHeader,
  StatusDot,
  Surface,
  Tooltip,
} from '@tact/design-system';
import { Link, useNavigate } from '@tanstack/react-router';
import { CircleAlert, History, Play, Save, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { RuleTree } from '../../components/RuleTree';
import { jobStart } from '../../lib/api';
import { desktopBridge } from '../../lib/desktop';
import { errorMessage } from '../../lib/utils';
import { leafIsConfigured, validateSettings } from '../../lib/validation';
import { useConfigStore } from '../../store/config';
import { useJobsStore } from '../../store/jobs';
import {
  DOUYIN_LIMIT_DIALOG_DISMISSED_KEY,
  readStoredFlag,
  TEMPLATE_ALERT_DISMISSED_KEY,
  writeStoredFlag,
} from '../../store/persist';
import { useSetupStore } from '../../store/setup';
import { type ConfigManagerAction, ConfigManagerMenu } from './ConfigManagerMenu';
import { RunSettingsCard } from './RunSettingsCard';
import { TemplateQuickStart } from './TemplateQuickStart';
import { TransferDialog } from './TransferDialog';

interface PendingImport {
  text: string;
  needMigration: boolean;
}

function detectLegacyImport(
  text: string,
): { ok: true; needMigration: boolean } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'JSON 解析失败' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: '文件结构异常' };
  }
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).length === 0) return { ok: false, reason: '文件结构异常' };
  const needMigration = !('version' in record) && Array.isArray(record.rules);
  return { ok: true, needMigration };
}

export function ConfigPage() {
  const navigate = useNavigate();
  const account = useSetupStore((s) => s.state?.account ?? null);
  const currentJob = useJobsStore((s) => s.current);
  const loadCurrent = useJobsStore((s) => s.loadCurrent);

  const {
    draft,
    templates,
    loading,
    saving,
    validation,
    error,
    load,
    loadTemplates,
    update,
    save,
    applyTemplate,
    importJson,
    exportJson,
    clear,
  } = useConfigStore();

  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [transfer, setTransfer] = useState<{ mode: 'export' | 'import'; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [runUrl, setRunUrl] = useState('');
  const [templateTarget, setTemplateTarget] = useState<TemplateSummary | null>(null);
  const [templateDismissed, setTemplateDismissed] = useState(() =>
    readStoredFlag(TEMPLATE_ALERT_DISMISSED_KEY),
  );
  const [clearOpen, setClearOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [limitDialogOpen, setLimitDialogOpen] = useState(false);
  const [limitDontShowAgain, setLimitDontShowAgain] = useState(false);

  useEffect(() => {
    if (account) {
      void load(account.id);
      void loadTemplates();
      void loadCurrent();
    }
  }, [account, load, loadTemplates, loadCurrent]);

  useEffect(() => {
    if (account && !runUrl) setRunUrl(account.targetOrigin);
  }, [account, runUrl]);

  const running = currentJob?.status === 'running';
  const clientValidation = draft ? validateSettings(draft) : null;
  const errors = clientValidation?.errors ?? [];
  const warnings = clientValidation?.warnings ?? [];
  const showTemplateBanner = templates.length > 0 && !templateDismissed;

  async function handleSave(): Promise<boolean> {
    if (!draft) return false;
    const local = validateSettings(draft);
    if (!local.ok) {
      notify('配置未通过校验', { description: local.errors[0], tone: 'danger' });
      return false;
    }
    const ok = await save();
    notify(ok ? '配置已保存' : '保存失败', {
      description: ok ? undefined : (useConfigStore.getState().validation?.errors[0] ?? error ?? undefined),
      tone: ok ? 'ok' : 'danger',
    });
    return ok;
  }

  async function startTask() {
    if (!account || !draft) return;
    if (startingRef.current) return;
    const saved = await handleSave();
    if (!saved) return;
    startingRef.current = true;
    setStarting(true);
    try {
      const job = await jobStart({
        accountId: account.id,
        url: runUrl.trim(),
        settings: draft,
      });
      await loadCurrent();
      void navigate({ to: '/tools/web-qa/detail/$jobId', params: { jobId: job.id } });
    } catch (err) {
      notify('启动任务失败', { description: errorMessage(err), tone: 'danger' });
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  function handleStartClick() {
    if (!account || !draft) return;
    if (running) {
      notify('任务正在运行，请等待前一个任务结束', { tone: 'warn' });
      return;
    }
    if (draft.ruleGroups.length === 0) {
      notify('请至少配置一个规则组', { tone: 'danger' });
      return;
    }
    const hasUnconfigured = (groups: typeof draft.ruleGroups): boolean =>
      groups.some((group) =>
        group.children.length > 0 ? hasUnconfigured(group.children) : !leafIsConfigured(group),
      );
    if (hasUnconfigured(draft.ruleGroups)) {
      notify('还有未配置评论内容的规则组，请完善配置', { tone: 'danger' });
      return;
    }
    if (!readStoredFlag(DOUYIN_LIMIT_DIALOG_DISMISSED_KEY)) {
      setLimitDontShowAgain(false);
      setLimitDialogOpen(true);
      return;
    }
    void startTask();
  }

  async function confirmApplyTemplate() {
    const template = templateTarget;
    if (!template) return;
    try {
      await applyTemplate(template.id);
      setTemplateTarget(null);
      setTransfer(null);
      notify(`模板"${template.name}"导入成功`, { tone: 'ok' });
    } catch (err) {
      notify('导入失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  async function handleExport() {
    try {
      const json = await exportJson();
      const bridge = desktopBridge();
      if (!bridge?.saveTextFile) {
        setTransfer({ mode: 'export', text: json });
        return;
      }
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const result = await bridge.saveTextFile(`feed-ac-settings-v2-${stamp}.json`, json);
      if ('canceled' in result) return;
      if ('error' in result) {
        notify(result.error, { tone: 'danger' });
        return;
      }
      notify(`已导出到：${result.path}`, { tone: 'ok' });
    } catch (err) {
      notify('导出失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  function inspectImportText(text: string) {
    const inspected = detectLegacyImport(text);
    if (!inspected.ok) {
      notify('文件内容不合法', { description: inspected.reason, tone: 'danger' });
      return;
    }
    setPendingImport({ text, needMigration: inspected.needMigration });
  }

  async function handleImportPick() {
    const bridge = desktopBridge();
    if (!bridge?.openTextFile) {
      setTransfer({ mode: 'import', text: '' });
      return;
    }
    try {
      const result = await bridge.openTextFile();
      if ('canceled' in result) return;
      if ('error' in result) {
        notify('文件内容不合法', { description: result.error, tone: 'danger' });
        return;
      }
      inspectImportText(result.content);
    } catch (err) {
      notify('导入失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  async function confirmImport() {
    const pending = pendingImport;
    if (!pending) return;
    setImporting(true);
    try {
      const result = await importJson(pending.text);
      if (!result.ok) {
        notify('配置数据无效', { description: result.errors[0], tone: 'danger' });
        return;
      }
      setPendingImport(null);
      setTransfer(null);
      notify(pending.needMigration ? '配置已升级并导入成功' : '已导入配置并覆盖当前配置', {
        tone: 'ok',
      });
    } catch (err) {
      notify('配置数据无效', { description: errorMessage(err), tone: 'danger' });
    } finally {
      setImporting(false);
    }
  }

  async function confirmClear() {
    try {
      await clear();
      setClearOpen(false);
      notify('已清空配置', { tone: 'ok' });
    } catch (err) {
      notify('清空失败', { description: errorMessage(err), tone: 'danger' });
    }
  }

  function handleConfigAction(action: ConfigManagerAction) {
    if (action === 'import') void handleImportPick();
    else if (action === 'export') void handleExport();
    else if (action === 'clear') setClearOpen(true);
    else {
      writeStoredFlag(TEMPLATE_ALERT_DISMISSED_KEY, false);
      setTemplateDismissed(false);
      void loadTemplates();
    }
  }

  if (!account) {
    return (
      <div className="grid h-full place-items-center text-dense text-[var(--text-tertiary)]">
        正在读取账号信息…
      </div>
    );
  }

  if (loading || !draft) {
    return (
      <div className="grid h-full place-items-center text-dense text-[var(--text-tertiary)]">配置加载中</div>
    );
  }

  const startButton = (
    <Button
      variant="primary"
      size="sm"
      loading={starting}
      disabled={starting || running}
      onClick={handleStartClick}
    >
      <Play className="size-3.5" strokeWidth={1.8} />
      {starting ? '启动中...' : '开始任务'}
    </Button>
  );

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-5 py-3">
        <PageHeader
          title="抖音自动评论配置"
          description="规则组、运行规模与入口地址；保存后即可启动任务。"
          badges={
            <>
              <Badge tone="neutral">{account.targetOrigin}</Badge>
              {running ? <StatusDot tone="ok" pulse label="任务运行中" /> : null}
            </>
          }
          actions={
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/tools/web-qa/history">
                  <History className="size-3.5" strokeWidth={1.7} />
                  历史任务
                </Link>
              </Button>
              <ConfigManagerMenu disabled={running || starting || saving} onAction={handleConfigAction} />
              <Button variant="secondary" size="sm" loading={saving} onClick={() => void handleSave()}>
                {!saving ? <Save className="size-3.5" strokeWidth={1.7} /> : null}
                {saving ? '保存中…' : '保存'}
              </Button>
              {running ? (
                <Tooltip content="任务正在运行，请等待前一个任务结束">{startButton}</Tooltip>
              ) : (
                startButton
              )}
            </>
          }
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-4 p-5">
          {showTemplateBanner ? (
            <TemplateQuickStart
              templates={templates}
              disabled={saving || starting}
              onPick={setTemplateTarget}
              onDismiss={() => {
                writeStoredFlag(TEMPLATE_ALERT_DISMISSED_KEY, true);
                setTemplateDismissed(true);
              }}
            />
          ) : null}

          {errors.length > 0 ? (
            <Alert
              tone="danger"
              icon={<CircleAlert className="size-4" strokeWidth={1.8} />}
              title="配置校验未通过"
            >
              <ul className="list-inside list-disc">
                {errors.slice(0, 5).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {validation && !validation.ok && validation.errors.length > 0 && errors.length === 0 ? (
            <Alert tone="danger" title="后端校验未通过">
              {validation.errors.join('；')}
            </Alert>
          ) : null}

          {warnings.length > 0 ? (
            <Alert tone="warn" icon={<TriangleAlert className="size-4" strokeWidth={1.8} />} title="配置提醒">
              {warnings.join('；')}
            </Alert>
          ) : null}

          <Surface className="flex flex-col gap-3">
            <div>
              <h2 className="text-subtitle font-semibold text-[var(--text-primary)]">运行目标</h2>
              <p className="mt-1 text-dense text-[var(--text-tertiary)]">
                留空即抖音推荐页（https://www.douyin.com/?recommend=1）。
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="run-url">入口地址</Label>
              <Field
                id="run-url"
                value={runUrl}
                spellCheck={false}
                disabled={saving || starting}
                onChange={(event) => setRunUrl(event.target.value)}
              />
            </div>
          </Surface>

          <Surface className="flex flex-col gap-3">
            <RuleTree
              accountId={account.id}
              groups={draft.ruleGroups}
              disabled={saving}
              onChange={(ruleGroups) => update((current) => ({ ...current, ruleGroups }))}
            />
          </Surface>

          <RunSettingsCard draft={draft} disabled={saving} update={update} />

          {running && currentJob ? (
            <Link
              to="/tools/web-qa/detail/$jobId"
              params={{ jobId: currentJob.id }}
              className="self-start text-dense text-[var(--info-ink)] hover:underline"
            >
              当前任务运行中，查看实时日志 →
            </Link>
          ) : null}
        </div>
      </div>

      {transfer ? (
        <TransferDialog
          mode={transfer.mode}
          text={transfer.text}
          busy={importing}
          onClose={() => setTransfer(null)}
          onImport={(text) => inspectImportText(text)}
        />
      ) : null}

      <ConfirmDialog
        open={templateTarget !== null}
        title="确认导入模板"
        description={
          templateTarget ? `即将导入"${templateTarget.name}"模板，这将覆盖当前配置，是否继续？` : ''
        }
        confirmLabel="继续"
        cancelLabel="取消"
        onOpenChange={(open) => {
          if (!open) setTemplateTarget(null);
        }}
        onConfirm={confirmApplyTemplate}
      />

      <ConfirmDialog
        open={pendingImport !== null}
        title={pendingImport?.needMigration ? '配置文件升级' : '确认导入配置'}
        description={
          pendingImport?.needMigration
            ? '检测到旧版本配置文件，系统将自动升级配置格式。升级后原配置将作为默认规则组保存。'
            : '导入将覆盖当前配置，是否继续？'
        }
        confirmLabel={pendingImport?.needMigration ? '确认升级' : '继续'}
        cancelLabel="取消"
        busy={importing}
        onOpenChange={(open) => {
          if (!open && !importing) setPendingImport(null);
        }}
        onConfirm={confirmImport}
      />

      <ConfirmDialog
        open={clearOpen}
        title="确认清空配置"
        description="此操作将恢复任务配置为默认值，是否继续？"
        confirmLabel="继续"
        cancelLabel="取消"
        onOpenChange={setClearOpen}
        onConfirm={confirmClear}
      />

      <Dialog open={limitDialogOpen} onOpenChange={setLimitDialogOpen}>
        <DialogContent width="max-w-md" ariaLabel="提示">
          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5">
              <DialogTitle>提示</DialogTitle>
              <DialogDescription>
                由于抖音限制，无法获取前三条视频的数据，系统将会跳过前三条视频的处理
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2 text-dense text-[var(--text-secondary)]">
              <Checkbox
                id="douyin-limit-dont-show-again"
                checked={limitDontShowAgain}
                onChange={(event) => setLimitDontShowAgain(event.target.checked)}
              />
              <Label htmlFor="douyin-limit-dont-show-again" className="font-normal">
                不再提示
              </Label>
            </div>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="ghost">取消</Button>
              </DialogClose>
              <Button
                variant="primary"
                onClick={() => {
                  if (limitDontShowAgain) writeStoredFlag(DOUYIN_LIMIT_DIALOG_DISMISSED_KEY, true);
                  setLimitDialogOpen(false);
                  void startTask();
                }}
              >
                确认
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
