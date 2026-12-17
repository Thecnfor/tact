import type { Settings, SettingsValidation, TemplateSummary } from '@tact/contracts';
import { create } from 'zustand';
import * as api from '../lib/api';
import { errorMessage } from '../lib/utils';

interface ConfigStore {
  accountId: string | null;
  draft: Settings | null;
  saved: Settings | null;
  validation: SettingsValidation | null;
  templates: TemplateSummary[];
  loading: boolean;
  saving: boolean;
  error: string | null;
  load: (accountId: string) => Promise<void>;
  loadTemplates: () => Promise<void>;
  update: (updater: (draft: Settings) => Settings) => void;
  resetDraft: () => void;
  save: () => Promise<boolean>;
  validate: () => Promise<SettingsValidation | null>;
  applyTemplate: (templateId: string) => Promise<void>;
  importJson: (json: string) => Promise<SettingsValidation>;
  exportJson: () => Promise<string>;
  clear: () => Promise<void>;
}

export const useConfigStore = create<ConfigStore>((set, get) => ({
  accountId: null,
  draft: null,
  saved: null,
  validation: null,
  templates: [],
  loading: false,
  saving: false,
  error: null,

  load: async (accountId) => {
    set({ loading: true, error: null, accountId });
    try {
      const settings = await api.settingsGet(accountId);
      set({ draft: settings, saved: settings, loading: false, validation: null });
    } catch (err) {
      set({ loading: false, error: errorMessage(err) });
    }
  },

  loadTemplates: async () => {
    try {
      set({ templates: await api.templateList() });
    } catch {
      set({ templates: [] });
    }
  },

  update: (updater) => {
    const draft = get().draft;
    if (!draft) return;
    set({ draft: updater(draft) });
  },

  resetDraft: () => {
    const saved = get().saved;
    if (saved) set({ draft: saved, validation: null });
  },

  save: async () => {
    const { accountId, draft } = get();
    if (!accountId || !draft) return false;
    set({ saving: true, error: null });
    try {
      const validation = await api.settingsSave(accountId, draft);
      set({ saving: false, validation });
      if (validation.ok) {
        const persisted = await api.settingsGet(accountId);
        set({ saved: persisted, draft: persisted });
        return true;
      }
      return false;
    } catch (err) {
      set({ saving: false, error: errorMessage(err) });
      return false;
    }
  },

  validate: async () => {
    const { accountId, draft } = get();
    if (!accountId || !draft) return null;
    const validation = await api.settingsValidate(accountId, draft);
    set({ validation });
    return validation;
  },

  applyTemplate: async (templateId) => {
    const { accountId } = get();
    if (!accountId) return;
    const settings = await api.templateApply(accountId, templateId);
    set({ draft: settings, saved: settings, validation: null });
  },

  importJson: async (json) => {
    const { accountId } = get();
    if (!accountId) throw new api.ApiError('E_INVALID', '尚未初始化账号');
    const validation = await api.settingsImport(accountId, json);
    set({ validation });
    if (validation.ok) {
      const settings = await api.settingsGet(accountId);
      set({ draft: settings, saved: settings });
    }
    return validation;
  },

  exportJson: async () => {
    const { accountId } = get();
    if (!accountId) throw new api.ApiError('E_INVALID', '尚未初始化账号');
    return api.settingsExport(accountId);
  },

  clear: async () => {
    const { accountId } = get();
    if (!accountId) return;
    const settings = await api.settingsReset(accountId);
    set({ draft: settings, saved: settings, validation: null });
  },
}));
