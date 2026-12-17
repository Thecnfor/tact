import type { JobEvent, JobSummary } from '@tact/contracts';
import { create } from 'zustand';
import * as api from '../lib/api';
import { errorMessage } from '../lib/utils';

interface JobsStore {
  items: JobSummary[];
  total: number;
  nextCursor: string | null;
  loading: boolean;
  current: JobSummary | null;
  events: JobEvent[];
  eventJobId: string | null;
  error: string | null;

  loadPage: (reset?: boolean) => Promise<void>;
  loadCurrent: () => Promise<void>;
  deleteOne: (jobId: string) => Promise<void>;
  deleteAll: () => Promise<void>;
  stop: (jobId: string) => Promise<void>;

  beginEvents: (jobId: string) => void;
  appendEvent: (event: JobEvent) => void;
  setEvents: (events: JobEvent[]) => void;
  clearEvents: () => void;
  mergeSummary: (summary: JobSummary) => void;
}

export const useJobsStore = create<JobsStore>((set, get) => ({
  items: [],
  total: 0,
  nextCursor: null,
  loading: false,
  current: null,
  events: [],
  eventJobId: null,
  error: null,

  loadPage: async (reset = false) => {
    const { nextCursor, loading } = get();
    if (loading) return;
    if (!reset && nextCursor === null && get().items.length > 0) return;
    set({ loading: true, error: null });
    try {
      const page = await api.jobPage(reset ? null : nextCursor, 20);
      set((state) => ({
        items: reset ? page.items : [...state.items, ...page.items],
        total: page.total,
        nextCursor: page.nextCursor,
        loading: false,
      }));
    } catch (err) {
      set({ loading: false, error: errorMessage(err) });
    }
  },

  loadCurrent: async () => {
    try {
      set({ current: await api.jobCurrent() });
    } catch {
      set({ current: null });
    }
  },

  deleteOne: async (jobId) => {
    await api.jobDelete(jobId);
    set((state) => ({
      items: state.items.filter((job) => job.id !== jobId),
      total: Math.max(0, state.total - 1),
    }));
  },

  deleteAll: async () => {
    await api.jobDeleteAll();
    // Running rows survive the backend sweep, so refetch instead of assuming empty.
    set({ items: [], total: 0, nextCursor: null });
    const page = await api.jobPage(null, 20);
    set({ items: page.items, total: page.total, nextCursor: page.nextCursor });
  },

  stop: async (jobId) => {
    await api.jobStop(jobId);
  },

  beginEvents: (jobId) => {
    if (get().eventJobId === jobId) return;
    set({ eventJobId: jobId, events: [] });
  },

  appendEvent: (event) => {
    if (get().eventJobId !== event.jobId) return;
    set((state) =>
      state.events.some((existing) => existing.seq === event.seq)
        ? state
        : { events: [...state.events, event] },
    );
  },

  setEvents: (events) => set({ events }),

  clearEvents: () => set({ events: [], eventJobId: null }),

  mergeSummary: (summary) =>
    set((state) => ({
      current: state.current?.id === summary.id ? summary : state.current,
      items: state.items.map((job) => (job.id === summary.id ? summary : job)),
    })),
}));
