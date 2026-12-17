import { contextBridge, ipcRenderer } from 'electron';

/**
 * Sandboxed preload cannot import workspace packages, so channel names stay
 * hardcoded here and must match `RPC_CHANNELS` in `@tact/contracts`.
 */
const BRIDGE_CONNECT_CHANNEL = 'tact:bridge:connect';
const BRIDGE_STATUS_CHANNEL = 'tact:bridge:status';
const WINDOW_CHROME_CHANNEL = 'tact:window:chrome';
const DIALOG_PICK_CHANNEL = 'tact:dialog:pick';
const DIALOG_SAVE_TEXT_CHANNEL = 'tact:dialog:saveText';
const DIALOG_OPEN_TEXT_CHANNEL = 'tact:dialog:openText';
const DEBUG_OPEN_DOUYIN_CHANNEL = 'tact:debug:openDouyin';

const uiFlags = ipcRenderer.sendSync('tact:desktop:uiFlags') ?? null;

contextBridge.exposeInMainWorld('tactDesktop', {
  platform: process.platform,
  uiFlags,
  minimize: () => ipcRenderer.invoke('tact:window:minimize'),
  maximize: () => ipcRenderer.invoke('tact:window:maximize'),
  close: () => ipcRenderer.invoke('tact:window:close'),
  hasKey: () => ipcRenderer.invoke('tact:secrets:hasKey'),
  setWindowChrome: (chrome: { overlayColor: string; overlaySymbolColor: string; backgroundColor: string }) =>
    ipcRenderer.send(WINDOW_CHROME_CHANNEL, chrome),
  copyText: (text: string) => ipcRenderer.invoke('tact:clipboard:writeText', text),
  pickPath: (kind: 'file' | 'folder') => ipcRenderer.invoke(DIALOG_PICK_CHANNEL, kind),
  saveTextFile: (defaultName: string, content: string) =>
    ipcRenderer.invoke(DIALOG_SAVE_TEXT_CHANNEL, { defaultName, content }),
  openTextFile: () => ipcRenderer.invoke(DIALOG_OPEN_TEXT_CHANNEL),
  openDouyinDebug: (params: { accountId: string; chromePath: string; url?: string }) =>
    ipcRenderer.invoke(DEBUG_OPEN_DOUYIN_CHANNEL, params),
});

ipcRenderer.on('tact:menu', (_event, action: string) => {
  window.dispatchEvent(new CustomEvent('tact:menu', { detail: action }));
});

ipcRenderer.on('tact:events', (_event, payload: { name: string; payload: unknown } | null) => {
  if (!payload || typeof payload.name !== 'string') return;
  window.dispatchEvent(new CustomEvent('tact:event', { detail: payload }));
});

ipcRenderer.on(BRIDGE_STATUS_CHANNEL, (_event, payload: { status?: string } | null) => {
  const status = payload?.status ?? 'unknown';
  window.dispatchEvent(new CustomEvent('tact:bridge:status', { detail: status }));
});

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (event.data?.type === 'tact:orpc:connect' && event.ports?.[0]) {
    ipcRenderer.postMessage(BRIDGE_CONNECT_CHANNEL, null, [event.ports[0]]);
  }
});
