import fs from 'node:fs';
import path from 'node:path';
import { RPC_CHANNELS } from '@tact/contracts';
import { AI_KEYRING_KEY, extractUiFlags, getTactEnv, loadDotEnv, resolveDataHome } from '@tact/core';
import type { MenuItemConstructorOptions, OpenDialogOptions, WebContents } from 'electron';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  protocol,
  screen,
  session,
  shell,
} from 'electron';
import { type DesktopBridge, startDesktopBridge } from './bridge.js';
import { DebugDouyinController } from './debug-browser.js';
import { SafeStorageSecretStore } from './secure-store.js';
import { acquireSingleInstance } from './single-instance.js';
import { parseWindowChrome, WINDOW_CHROME_CHANNEL } from './window-chrome.js';
import {
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  type PersistedWindowState,
  saveWindowState,
} from './window-state.js';

/**
 * Packaged renderer only loads same-origin assets and never executes inline
 * scripts. Theme bootstrap lives in `public/theme-init.js` for that reason.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tact-app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

let mainWin: BrowserWindow | null = null;
let bridge: DesktopBridge | null = null;
let allowQuit = false;
let secretsStore: SafeStorageSecretStore | null = null;
const debugDouyin = new DebugDouyinController(() => secretsStore);

const DIALOG_SAVE_TEXT_CHANNEL = 'tact:dialog:saveText';
const DIALOG_OPEN_TEXT_CHANNEL = 'tact:dialog:openText';
const DEBUG_OPEN_DOUYIN_CHANNEL = 'tact:debug:openDouyin';

if (!acquireSingleInstance(app, () => mainWin)) {
  app.exit(0);
}

/**
 * Packaged resources ship `build/bin` (sidecar); dev checkout is identified by
 * the workspace markers. Electron 45 can report `isPackaged` true under
 * bundled-main dev runs, so probe real markers before trusting that flag.
 */
function resolveResourceRoot(): string {
  const isDev = Boolean(getTactEnv().ELECTRON_RENDERER_URL);
  const candidates = [
    isDev ? path.resolve(app.getAppPath(), '../..') : process.resourcesPath,
    process.resourcesPath,
    path.resolve(app.getAppPath(), '../..'),
    path.resolve(import.meta.dirname, '../../../..'),
  ];
  const hasMarker = (dir: string): boolean =>
    fs.existsSync(path.join(dir, 'build', 'bin')) ||
    fs.existsSync(path.join(dir, 'sidecar', 'package.json')) ||
    fs.existsSync(path.join(dir, 'packages', 'core', 'package.json'));
  for (const dir of candidates) {
    if (hasMarker(dir)) return dir;
  }
  return app.isPackaged ? process.resourcesPath : path.resolve(app.getAppPath(), '../..');
}

function createWindow(dataHome: string, resourceHome: string) {
  const windowStatePath = path.join(dataHome, 'window-state.json');
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const initialState = loadWindowState(windowStatePath, displays);
  const iconPath = path.join(resourceHome, 'assets', 'icon.png');

  mainWin = new BrowserWindow({
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    width: initialState.width,
    height: initialState.height,
    x: initialState.x,
    y: initialState.y,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    // macOS keeps native traffic lights; Windows/Linux use hidden chrome with
    // overlay/custom controls whose colours are synced from design tokens.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 14 } : undefined,
    titleBarOverlay:
      process.platform === 'win32' ? { color: '#0a0a0a', symbolColor: '#fafafa', height: 48 } : undefined,
    backgroundColor: '#000000',
    show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  void mainWin.webContents.setVisualZoomLevelLimits(1, 1).catch(() => undefined);
  mainWin.webContents.on('did-finish-load', () => {
    try {
      mainWin?.webContents.setZoomFactor(1);
    } catch {
      /* window closed or frame disposed */
    }
  });

  let lastNormalBounds = mainWin.getNormalBounds();
  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  const snapshotState = (): PersistedWindowState | null => {
    if (!mainWin || mainWin.isDestroyed()) return null;
    const maximized = mainWin.isMaximized();
    if (!maximized && !mainWin.isMinimized()) {
      lastNormalBounds = mainWin.getNormalBounds();
    }
    return {
      width: lastNormalBounds.width,
      height: lastNormalBounds.height,
      x: lastNormalBounds.x,
      y: lastNormalBounds.y,
      isMaximized: maximized,
    };
  };

  const flushWindowState = () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    const state = snapshotState();
    if (state) saveWindowState(windowStatePath, state);
  };

  const scheduleWindowStateSave = () => {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(flushWindowState, 250);
  };

  mainWin.on('resize', scheduleWindowStateSave);
  mainWin.on('move', scheduleWindowStateSave);
  mainWin.on('maximize', scheduleWindowStateSave);
  mainWin.on('unmaximize', scheduleWindowStateSave);
  mainWin.on('close', flushWindowState);

  mainWin.on('closed', () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    mainWin = null;
  });

  mainWin.once('ready-to-show', () => {
    if (mainWin && !mainWin.isDestroyed()) {
      if (initialState.isMaximized) mainWin.maximize();
      mainWin.show();
      if (getTactEnv().TACT_DEVTOOLS === '1') {
        mainWin.webContents.openDevTools({ mode: 'detach' });
      }
    }
  });

  const devUrl = getTactEnv().ELECTRON_RENDERER_URL;
  const loading = devUrl ? mainWin.loadURL(devUrl) : mainWin.loadURL('tact-app://local/');
  void loading.catch((err) => {
    console.error('[tact] 页面加载失败：', err instanceof Error ? err.message : String(err));
  });
}

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  const resourceHome = resolveResourceRoot();
  if (!app.isPackaged) {
    loadDotEnv(resourceHome);
  }
  const env = getTactEnv();
  const uiFlags = extractUiFlags(env);
  const dataHome = resolveDataHome(env.TACT_DATA_HOME);
  fs.mkdirSync(dataHome, { recursive: true });

  ipcMain.on(RPC_CHANNELS.desktopUiFlags, (event) => {
    event.returnValue = uiFlags;
  });

  app.setName('tact');
  if (process.platform === 'win32') app.setAppUserModelId('com.tact.desktop');

  // Local desktop app needs no camera/mic/location/notification permissions.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const secrets = new SafeStorageSecretStore(dataHome);
  secretsStore = secrets;
  bridge = startDesktopBridge({
    repoRoot: resourceHome,
    dataHome,
    secrets,
    chromeSelect: async () => {
      const result =
        mainWin && !mainWin.isDestroyed()
          ? await dialog.showOpenDialog(mainWin, {
              title: '选择 Chrome 可执行文件',
              properties: ['openFile'],
            })
          : await dialog.showOpenDialog({
              title: '选择 Chrome 可执行文件',
              properties: ['openFile'],
            });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  });

  const webDist = path.join(import.meta.dirname, '../renderer');
  const webRoot = fs.existsSync(webDist) ? fs.realpathSync(webDist) : path.resolve(webDist);
  const insideRoot = (candidate: string) => candidate === webRoot || candidate.startsWith(webRoot + path.sep);
  protocol.handle('tact-app', async (request) => {
    const url = new URL(request.url);
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const resolved = path.resolve(webRoot, rel);
    if (!insideRoot(resolved)) {
      return new Response('Forbidden', { status: 403 });
    }
    let filePath = resolved;
    try {
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(webRoot, 'index.html');
      }
      filePath = fs.realpathSync(filePath);
    } catch {
      return new Response('Not Found', { status: 404 });
    }
    if (!insideRoot(filePath)) {
      return new Response('Forbidden', { status: 403 });
    }
    const ext = path.extname(filePath).toLowerCase();
    const buf = fs.readFileSync(filePath);
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  // Dev HMR needs ws; production injects the strict CSP above.
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (getTactEnv().ELECTRON_RENDERER_URL) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] },
    });
  });

  ipcMain.on(RPC_CHANNELS.bridgeConnect, (event) => {
    const [port] = event.ports ?? [];
    if (port) bridge?.connectRendererPort(event.sender, port);
  });

  ipcMain.handle(RPC_CHANNELS.windowMinimize, () => mainWin?.minimize());
  ipcMain.handle(RPC_CHANNELS.windowMaximize, () => {
    if (mainWin?.isMaximized()) mainWin.unmaximize();
    else mainWin?.maximize();
  });
  ipcMain.handle(RPC_CHANNELS.windowClose, () => mainWin?.close());

  ipcMain.on(WINDOW_CHROME_CHANNEL, (event, payload: unknown) => {
    if (!mainWin || mainWin.isDestroyed() || event.sender !== mainWin.webContents) return;
    const chrome = parseWindowChrome(payload);
    if (!chrome) return;
    mainWin.setBackgroundColor(chrome.backgroundColor);
    if (process.platform === 'win32') {
      mainWin.setTitleBarOverlay({
        color: chrome.overlayColor,
        symbolColor: chrome.overlaySymbolColor,
        height: 48,
      });
    }
  });
  ipcMain.handle(RPC_CHANNELS.secretsHasKey, async () => Boolean(await secrets.get(AI_KEYRING_KEY)));
  // Default session denies clipboard permissions; copy goes through main.
  ipcMain.handle(RPC_CHANNELS.clipboardWriteText, (_event, text: unknown) => {
    if (typeof text !== 'string') return false;
    clipboard.writeText(text);
    return true;
  });
  // Attachment / folder picker for rule-group editors. Only own renderer may ask.
  ipcMain.handle(RPC_CHANNELS.dialogPick, async (event, kind: unknown) => {
    if (!mainWin || mainWin.isDestroyed() || event.sender !== mainWin.webContents) return null;
    const folder = kind === 'folder';
    const options: OpenDialogOptions = {
      title: folder ? '选择附件文件夹' : '选择附件文件',
      properties: folder ? ['openDirectory'] : ['openFile'],
    };
    const result =
      mainWin && !mainWin.isDestroyed()
        ? await dialog.showOpenDialog(mainWin, options)
        : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(DIALOG_SAVE_TEXT_CHANNEL, async (event, raw: unknown) => {
    if (!mainWin || mainWin.isDestroyed() || event.sender !== mainWin.webContents) {
      return { error: '窗口不可用' };
    }
    const payload = (raw && typeof raw === 'object' ? raw : {}) as {
      defaultName?: unknown;
      content?: unknown;
    };
    const content = typeof payload.content === 'string' ? payload.content : '';
    const defaultName =
      typeof payload.defaultName === 'string' && payload.defaultName.trim()
        ? payload.defaultName.trim()
        : 'feed-ac-settings-v2.json';
    const options = {
      title: '导出配置',
      defaultPath: defaultName,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const result =
      mainWin && !mainWin.isDestroyed()
        ? await dialog.showSaveDialog(mainWin, options)
        : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { canceled: true as const };
    try {
      fs.writeFileSync(result.filePath, content, 'utf8');
      return { path: result.filePath };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(DIALOG_OPEN_TEXT_CHANNEL, async (event) => {
    if (!mainWin || mainWin.isDestroyed() || event.sender !== mainWin.webContents) {
      return { error: '窗口不可用' };
    }
    const options: OpenDialogOptions = {
      title: '选择配置文件',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const result =
      mainWin && !mainWin.isDestroyed()
        ? await dialog.showOpenDialog(mainWin, options)
        : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return { canceled: true as const };
    const filePath = result.filePaths[0] ?? '';
    try {
      return { path: filePath, content: fs.readFileSync(filePath, 'utf8') };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(DEBUG_OPEN_DOUYIN_CHANNEL, async (event, raw: unknown) => {
    if (!mainWin || mainWin.isDestroyed() || event.sender !== mainWin.webContents) {
      return { ok: false, message: '窗口不可用' };
    }
    return await debugDouyin.open(dataHome, resourceHome, raw);
  });

  createWindow(dataHome, resourceHome);
  installMenu();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Global navigation guard: no in-app popups, no webviews, no leaving app origin.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  installContextMenu(contents);
});

/** Compare parsed URL origins so `tact-app://local.evil` cannot prefix-bypass. */
function isAppUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const dev = getTactEnv().ELECTRON_RENDERER_URL;
    if (dev) return url.origin === new URL(dev).origin;
    return url.protocol === 'tact-app:' && url.host === 'local';
  } catch {
    return false;
  }
}

/** Native app menu forwards tact navigation commands to the renderer. */
function installMenu() {
  const isMac = process.platform === 'darwin';
  const isDev = Boolean(getTactEnv().ELECTRON_RENDERER_URL);
  const send = (action: string) => mainWin?.webContents.send(RPC_CHANNELS.menu, action);

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    {
      label: '文件',
      submenu: [isMac ? { role: 'close' } : { role: 'quit', label: '退出' }],
    },
    { role: 'editMenu', label: '编辑' },
    {
      label: '导航',
      submenu: [
        { label: '登录与账号', accelerator: 'CmdOrCtrl+1', click: () => send('nav:login') },
        { label: '任务配置', accelerator: 'CmdOrCtrl+2', click: () => send('nav:config') },
        { label: '历史任务', accelerator: 'CmdOrCtrl+3', click: () => send('nav:history') },
        { label: '全局设置', accelerator: 'CmdOrCtrl+,', click: () => send('nav:settings') },
        ...(isDev
          ? ([
              { type: 'separator' },
              { role: 'reload' },
              { role: 'toggleDevTools' },
            ] as MenuItemConstructorOptions[])
          : []),
      ],
    },
    { role: 'windowMenu', label: '窗口' },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Context menu only offers editing + https external links. */
function installContextMenu(contents: WebContents) {
  contents.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      items.push(
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { type: 'separator' },
        { role: 'selectAll', label: '全选' },
      );
    } else if (params.selectionText.trim()) {
      items.push({ role: 'copy', label: '复制' });
    }
    if (params.linkURL && /^https:\/\//i.test(params.linkURL)) {
      items.push(
        { type: 'separator' },
        {
          label: '在浏览器中打开链接',
          click: () => void shell.openExternal(params.linkURL),
        },
      );
    }
    if (items.length === 0) return;
    Menu.buildFromTemplate(items).popup({ window: mainWin ?? undefined });
  });
}

app.on('before-quit', (event) => {
  if (allowQuit) return;
  event.preventDefault();
  allowQuit = true;
  const shutdown = Promise.all([debugDouyin.close(), bridge ? bridge.shutdown() : Promise.resolve()]);
  void shutdown
    .catch((error: unknown) => {
      console.error('[tact] 关闭后台服务失败：', error instanceof Error ? error.message : String(error));
    })
    .finally(() => app.exit(0));
});
