import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  isRedirect,
  redirect,
} from '@tanstack/react-router';
import { AppShell } from './components/AppShell';
import { LoginPage } from './features/auth/LoginPage';
import { ConfigPage } from './features/config/ConfigPage';
import { JobDetailPage } from './features/detail/JobDetailPage';
import { HistoryPage } from './features/history/HistoryPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { setupState } from './lib/api';

const rootRoute = createRootRoute({
  component: AppShell,
  notFoundComponent: () => (
    <div className="grid h-full place-items-center text-dense text-[var(--text-tertiary)]">页面不存在。</div>
  ),
});

/** Gate: anything except `/login` needs an authenticated account with a stored session. */
async function requireSetup() {
  try {
    const state = await setupState();
    if (!state.account || !state.hasStorage) {
      throw redirect({ to: '/login', replace: true });
    }
  } catch (err) {
    if (isRedirect(err)) throw err;
    throw redirect({ to: '/login', replace: true });
  }
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/tools/web-qa/config', replace: true });
  },
});

/** Authenticated users skip the wizard entirely. */
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: async () => {
    try {
      const state = await setupState();
      if (state.account && state.hasStorage) {
        throw redirect({ to: '/tools/web-qa/config', replace: true });
      }
    } catch (err) {
      if (isRedirect(err)) throw err;
      // A failing probe must not trap the user: let the wizard render.
    }
  },
  component: LoginPage,
});

const configRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tools/web-qa/config',
  beforeLoad: requireSetup,
  component: ConfigPage,
});

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tools/web-qa/history',
  beforeLoad: requireSetup,
  component: HistoryPage,
});

const detailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tools/web-qa/detail/$jobId',
  beforeLoad: requireSetup,
  component: JobDetailPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  beforeLoad: requireSetup,
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  configRoute,
  historyRoute,
  detailRoute,
  settingsRoute,
]);

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: 'intent',
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
