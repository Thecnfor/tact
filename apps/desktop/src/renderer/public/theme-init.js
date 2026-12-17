// Apply the persisted theme before the first paint to avoid a flash.
// This must stay an external script: production CSP only allows 'self'.
(() => {
  try {
    let saved = null;
    const rawPrefs = localStorage.getItem('tact_ui_prefs_v1');
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed?.state?.theme === 'dark' || parsed?.state?.theme === 'light') {
        saved = parsed.state.theme;
      }
    }
    if (!saved) {
      saved = localStorage.getItem('tact_theme');
    }
    const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'dark';
  }
})();
