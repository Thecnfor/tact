import type { SetupState } from '@tact/contracts';
import { create } from 'zustand';
import { setupState } from '../lib/api';
import { errorMessage } from '../lib/utils';

interface SetupStore {
  state: SetupState | null;
  loading: boolean;
  error: string | null;
  load: () => Promise<SetupState | null>;
}

export const useSetupStore = create<SetupStore>((set) => ({
  state: null,
  loading: false,
  error: null,
  load: async () => {
    set({ loading: true, error: null });
    try {
      const state = await setupState();
      set({ state, loading: false });
      return state;
    } catch (err) {
      set({ loading: false, error: errorMessage(err) });
      return null;
    }
  },
}));
