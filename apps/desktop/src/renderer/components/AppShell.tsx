import {
  Alert,
  Badge,
  Button,
  cn,
  IconButton,
  notify,
  StatusDot,
  Toaster,
  Tooltip,
} from '@tact/design-system';
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router';
import {
  BookOpen,
  FlaskConical,
  History,
  LogOut,
  MessageCircle,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { setupLogout } from '../lib/api';
import { desktopBridge } from '../lib/desktop';
import { onJobEnded, onSidecarState, type SidecarStatePayload } from '../lib/events';
import { errorMessage } from '../lib/utils';
import { useJobsStore } from '../store/jobs';
import { useSetupStore } from '../store/setup';
import { applyTheme, useUiStore } from '../store/ui';
import { ConfirmDialog } from './ConfirmDialog';
import { WindowControls } from './WindowControls';

function pageLabel(pathname: string): string {
  if (pathname === '/login') return '初始化';
  if (pathname.startsWith('/tools/web-qa/config')) return '自动评论引流';
  if (pathname.startsWith('/tools/web-qa/history')) return '历史任务';
  if (pathname.startsWith('/tools/web-qa/detail/')) return '任务详情';
  if (pathname.startsWith('/settings')) return '全局设置';
  return '抖音自动评论';
}

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const bridge = desktopBridge();

  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);

  const load = useSetupStore((s) => s.load);
  const state = useSetupStore((s) => s.state);
  const current = useJobsStore((s) => s.current);
  const loadCurrent = useJobsStore((s) => s.loadCurrent);

  const [sidecar, setSidecar] = useState<SidecarStatePayload | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<'ready' | 'starting' | 'restarting' | null>(() =>
    desktopBridge() ? 'ready' : null,
  );
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const running = current?.status === 'running';
  const bare = location.pathname === '/login';
  const label = pageLabel(location.pathname);

  useEffect(() => {
    void load();
    void loadCurrent();
  }, [load, loadCurrent]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Sidecar 懒启动，崩溃/重启必须显式提示而不是静默失败。
  useEffect(() => {
    const offSidecar = onSidecarState((payload) => setSidecar(payload));
    const offEnded = onJobEnded(() => {
      void loadCurrent();
    });
    return () => {
      offSidecar();
      offEnded();
    };
  }, [loadCurrent]);

  useEffect(() => {
    if (!desktopBridge()) return;
    const onStatus = (event: Event) => {
      const status = (event as CustomEvent<string>).detail;
      if (status === 'ready' || status === 'restarting' || status === 'starting') {
        setBridgeStatus(status);
      }
    };
    window.addEventListener('tact:bridge:status', onStatus);
    return () => window.removeEventListener('tact:bridge:status', onStatus);
  }, []);

  // 原生菜单经 preload 转发为 DOM 事件，渲染进程只负责路由跳转。
  useEffect(() => {
    const onMenu = (event: Event) => {
      const action = (event as CustomEvent<string>).detail;
      if (action === 'nav:login') void navigate({ to: '/login' });
      else if (action === 'nav:config') void navigate({ to: '/tools/web-qa/config' });
      else if (action === 'nav:history') void navigate({ to: '/tools/web-qa/history' });
      else if (action === 'nav:settings') void navigate({ to: '/settings' });
    };
    window.addEventListener('tact:menu', onMenu);
    return () => window.removeEventListener('tact:menu', onMenu);
  }, [navigate]);

  async function handleLogout() {
    const accountId = state?.account?.id;
    if (!accountId) return;
    setLoggingOut(true);
    try {
      await setupLogout(accountId);
      setLogoutOpen(false);
      await load();
      void navigate({ to: '/login', replace: true });
    } catch (err) {
      notify('退出登录失败', { description: errorMessage(err), tone: 'danger' });
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--surface-sunken)] text-body text-[var(--text-primary)]">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 标题栏双击最大化是桌面惯例，键盘用户走窗口菜单 */}
      <header
        onDoubleClick={(event) => {
          if (
            (event.target as HTMLElement).closest(
              'button, a, input, kbd, select, textarea, [role="button"], [role="menuitem"]',
            )
          ) {
            return;
          }
          bridge?.maximize();
        }}
        className={cn(
          'flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] [-webkit-app-region:drag]',
          bridge?.platform === 'darwin' ? 'pr-2' : 'pr-0',
        )}
      >
        <div
          className={cn('flex min-w-0 items-center gap-2', bridge?.platform === 'darwin' ? 'pl-20' : 'pl-2')}
        >
          {bare ? null : (
            <Tooltip content={sidebarCollapsed ? '展开侧栏' : '收起侧栏'} side="bottom">
              <IconButton
                label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="[-webkit-app-region:no-drag]"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="size-4" strokeWidth={1.6} />
                ) : (
                  <PanelLeftClose className="size-4" strokeWidth={1.6} />
                )}
              </IconButton>
            </Tooltip>
          )}
          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-[var(--accent-primary)] text-meta font-bold text-[var(--accent-ink)]">
            t
          </span>
          <span className="shrink-0 text-body font-semibold tracking-[-0.01em]">tact</span>
          <span className="mx-0.5 h-3 w-px shrink-0 bg-[var(--border-default)]" aria-hidden />
          <span className="truncate text-dense text-[var(--text-secondary)]">{label}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
          <Tooltip content={theme === 'dark' ? '切换到浅色' : '切换到深色'} side="bottom">
            <IconButton label={theme === 'dark' ? '切换到浅色' : '切换到深色'} onClick={toggleTheme}>
              {theme === 'dark' ? (
                <Sun className="size-4" strokeWidth={1.6} />
              ) : (
                <Moon className="size-4" strokeWidth={1.6} />
              )}
            </IconButton>
          </Tooltip>
          <WindowControls className="ml-0.5" />
        </div>
      </header>

      {bridgeStatus && bridgeStatus !== 'ready' ? (
        <div
          role="status"
          aria-live="polite"
          className="flex h-7 shrink-0 items-center justify-center border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-dense text-[var(--text-secondary)]"
        >
          后台服务{bridgeStatus === 'restarting' ? '重启中' : '启动中'}，就绪后会自动继续。
        </div>
      ) : null}

      {bare ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside
            aria-label="主导航"
            className={cn(
              'flex shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-base)] transition-[width] duration-[var(--dur-slow)] ease-[var(--ease-out)]',
              sidebarCollapsed ? 'w-14' : 'w-[228px]',
            )}
          >
            <nav className="flex flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-2 pb-2 pt-3">
              <section className="flex flex-col gap-1">
                {!sidebarCollapsed ? (
                  <h2 className="px-2.5 pb-1 text-meta font-medium text-[var(--text-tertiary)]">营销工具</h2>
                ) : null}
                {!sidebarCollapsed ? (
                  <span className="px-2.5 pt-0.5 text-meta text-[var(--text-tertiary)]">抖音</span>
                ) : null}
                <NavLink
                  to="/tools/web-qa/config"
                  label="自动评论引流"
                  icon={<MessageSquare className="size-4 shrink-0" strokeWidth={1.7} />}
                  active={location.pathname.startsWith('/tools/web-qa/config')}
                  collapsed={sidebarCollapsed}
                />
                {!sidebarCollapsed ? (
                  <span className="px-2.5 pt-1 text-meta text-[var(--text-tertiary)]">小红书</span>
                ) : null}
                <DisabledNav
                  label="自动评论引流（开发中）"
                  icon={<BookOpen className="size-4 shrink-0" strokeWidth={1.6} />}
                  collapsed={sidebarCollapsed}
                />
              </section>

              <section className="flex flex-col gap-1">
                {!sidebarCollapsed ? (
                  <h2 className="px-2.5 pb-1 text-meta font-medium text-[var(--text-tertiary)]">
                    自动化工具
                  </h2>
                ) : null}
                <DisabledNav
                  label="API 回归"
                  icon={<FlaskConical className="size-4 shrink-0" strokeWidth={1.6} />}
                  collapsed={sidebarCollapsed}
                />
                <DisabledNav
                  label="视觉回归"
                  icon={<FlaskConical className="size-4 shrink-0" strokeWidth={1.6} />}
                  collapsed={sidebarCollapsed}
                />
              </section>

              <section className="flex flex-col gap-1">
                {!sidebarCollapsed ? (
                  <h2 className="px-2.5 pb-1 text-meta font-medium text-[var(--text-tertiary)]">任务</h2>
                ) : null}
                <NavLink
                  to="/tools/web-qa/history"
                  label="历史任务"
                  icon={<History className="size-4 shrink-0" strokeWidth={1.7} />}
                  active={location.pathname.startsWith('/tools/web-qa/history')}
                  collapsed={sidebarCollapsed}
                />
                {running ? (
                  <span className="flex items-center gap-1.5 px-2.5 text-meta text-[var(--ok-ink)]">
                    <StatusDot tone="ok" pulse />
                    {!sidebarCollapsed ? <span>任务运行中</span> : null}
                  </span>
                ) : null}
              </section>

              <section className="mt-auto flex flex-col gap-1">
                <a
                  href="https://github.com/GHkmmm/laizan/issues/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={sidebarCollapsed ? '建议与反馈' : undefined}
                  title={sidebarCollapsed ? '建议与反馈' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-dense font-medium text-[var(--text-secondary)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]',
                    sidebarCollapsed && 'justify-center px-0',
                  )}
                >
                  <MessageCircle className="size-4 shrink-0" strokeWidth={1.7} />
                  {!sidebarCollapsed ? <span className="min-w-0 flex-1 truncate">建议与反馈</span> : null}
                </a>
                <NavLink
                  to="/settings"
                  label="全局设置"
                  icon={<Settings className="size-4 shrink-0" strokeWidth={1.7} />}
                  active={location.pathname === '/settings'}
                  collapsed={sidebarCollapsed}
                />
              </section>
            </nav>

            {sidecar && sidecar.state !== 'ready' && sidecar.state !== 'stopped' ? (
              <div className="px-2 pb-2">
                {sidebarCollapsed ? (
                  <Tooltip content={`Sidecar ${sidecar.state}：${sidecar.message}`} side="right">
                    <span className="flex justify-center py-1">
                      <StatusDot tone={sidecar.state === 'crashed' ? 'danger' : 'warn'} pulse />
                    </span>
                  </Tooltip>
                ) : (
                  <Alert
                    tone={sidecar.state === 'crashed' ? 'danger' : 'warn'}
                    title={`Sidecar ${sidecar.state}`}
                    className="px-2 py-1.5"
                  >
                    <span className="block truncate text-meta" title={sidecar.message}>
                      {sidecar.message}
                    </span>
                  </Alert>
                )}
              </div>
            ) : null}

            <div className="flex flex-col gap-1 border-t border-[var(--border-subtle)] px-2 py-2">
              {!sidebarCollapsed ? (
                <div className="flex flex-col gap-0.5 px-2.5 py-1">
                  <span className="truncate text-dense font-medium">{state?.account?.label ?? '未登录'}</span>
                  <span className="truncate text-meta text-[var(--text-tertiary)]">
                    {state?.account?.targetOrigin ?? '尚未初始化'}
                  </span>
                </div>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  'justify-start text-[var(--text-tertiary)] hover:text-[var(--danger-ink)]',
                  sidebarCollapsed && 'px-0',
                )}
                disabled={!state?.account?.id}
                aria-label="退出登录"
                title={sidebarCollapsed ? '退出登录' : undefined}
                onClick={() => setLogoutOpen(true)}
              >
                <LogOut className="size-3.5 shrink-0" strokeWidth={1.7} />
                {!sidebarCollapsed ? <span>退出登录</span> : null}
              </Button>
            </div>
          </aside>

          <main className="@container min-w-0 flex-1 overflow-hidden">
            <Outlet />
          </main>
        </div>
      )}

      <ConfirmDialog
        open={logoutOpen}
        title="退出登录"
        description="退出后将删除本机保存的登录态并回到初始化向导；账号与历史任务会保留。"
        confirmLabel="退出登录"
        tone="danger"
        busy={loggingOut}
        onOpenChange={setLogoutOpen}
        onConfirm={handleLogout}
      />
      <Toaster />
    </div>
  );
}

function NavLink({
  to,
  label,
  icon,
  active,
  collapsed,
}: {
  to: '/tools/web-qa/config' | '/tools/web-qa/history' | '/settings';
  label: string;
  icon: React.ReactNode;
  active: boolean;
  collapsed: boolean;
}) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-dense font-medium transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]',
        collapsed && 'justify-center px-0',
        active
          ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]',
      )}
    >
      {icon}
      {!collapsed ? <span className="min-w-0 flex-1 truncate">{label}</span> : null}
    </Link>
  );
}

function DisabledNav({
  label,
  icon,
  collapsed,
}: {
  label: string;
  icon: React.ReactNode;
  collapsed: boolean;
}) {
  return (
    <span
      aria-disabled="true"
      title={`${label} · 后续版本开放`}
      className={cn(
        'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-dense font-medium text-[var(--text-tertiary)] opacity-55',
        collapsed && 'justify-center px-0',
      )}
    >
      {icon}
      {!collapsed ? (
        <>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <Badge tone="neutral">待开放</Badge>
        </>
      ) : null}
    </span>
  );
}
