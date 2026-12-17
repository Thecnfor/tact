import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { desktopBridge } from '../lib/desktop';

export type Theme = 'dark' | 'light';
export type ThemePreference = Theme | 'system';

function systemTheme(): Theme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  const fromDom = document.documentElement.dataset.theme;
  if (fromDom === 'dark' || fromDom === 'light') return fromDom;
  return systemTheme();
}

/**
 * Windows title-bar overlay and window backdrop are painted by the OS, so CSS
 * tokens cannot reach them. Re-send the resolved token colours on every theme
 * change; browser previews simply skip this.
 */
function syncWindowChrome() {
  const bridge = desktopBridge();
  if (!bridge?.setWindowChrome || typeof getComputedStyle !== 'function') return;
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  const chrome = {
    overlayColor: read('--surface-base'),
    overlaySymbolColor: read('--text-primary'),
    backgroundColor: read('--surface-sunken'),
  };
  if (chrome.overlayColor && chrome.overlaySymbolColor && chrome.backgroundColor) {
    bridge.setWindowChrome(chrome);
  }
}

export function applyTheme(theme: Theme) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    syncWindowChrome();
  }
}

interface UiState {
  theme: Theme;
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: initialTheme(),
      themePreference: 'system',
      setThemePreference: (pref) => {
        const theme = pref === 'system' ? systemTheme() : pref;
        applyTheme(theme);
        set({ theme, themePreference: pref });
      },
      toggleTheme: () =>
        set((s) => {
          const next: Theme = s.theme === 'dark' ? 'light' : 'dark';
          applyTheme(next);
          return { theme: next, themePreference: next };
        }),
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    }),
    {
      name: 'tact_ui_prefs_v1',
      partialize: (s) => ({
        theme: s.theme,
        themePreference: s.themePreference,
        sidebarCollapsed: s.sidebarCollapsed,
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.theme) applyTheme(state.theme);
      },
    },
  ),
);
