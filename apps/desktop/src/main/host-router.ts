import { os } from '@orpc/server';
import { AI_KEYRING_KEY, type SecretStore } from '@tact/core';
import { z } from 'zod';

/**
 * Main-process host RPC consumed by the utility process over MessageChannelMain.
 * Only capabilities that require Electron/OS access live here: keychain secrets
 * and the native Chrome file picker.
 */
export interface MainHostContext {
  secrets: SecretStore;
  chromeSelect: () => Promise<string | null>;
}

const base = os.$context<MainHostContext>();

export const mainHostRouter = base.router({
  secrets: {
    get: base.input(z.object({ key: z.string() })).handler(async ({ input, context }) => {
      return await context.secrets.get(input.key);
    }),
    set: base.input(z.object({ key: z.string(), value: z.string() })).handler(async ({ input, context }) => {
      await context.secrets.set(input.key, input.value);
      return { ok: true };
    }),
    delete: base.input(z.object({ key: z.string() })).handler(async ({ input, context }) => {
      await context.secrets.delete(input.key);
      return { ok: true };
    }),
    exists: base.input(z.object({ key: z.string() })).handler(async ({ input, context }) => {
      return await context.secrets.exists(input.key);
    }),
    hasKey: base.handler(async ({ context }) => {
      return Boolean(await context.secrets.get(AI_KEYRING_KEY));
    }),
  },
  chrome: {
    select: base.handler(async ({ context }) => {
      return await context.chromeSelect();
    }),
  },
});

export type MainHostRouter = typeof mainHostRouter;
