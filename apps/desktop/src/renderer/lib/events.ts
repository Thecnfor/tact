import type { JobEvent, JobSummary } from '@tact/contracts';

export interface SidecarStatePayload {
  state: 'starting' | 'ready' | 'crashed' | 'stopped';
  message: string;
}

export interface TactEventDetail {
  name: string;
  payload: unknown;
}

type TactEventName = 'job:event' | 'job:ended' | 'sidecar:state';

function subscribe(name: TactEventName, handler: (payload: unknown) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<TactEventDetail>).detail;
    if (!detail || detail.name !== name) return;
    handler(detail.payload);
  };
  window.addEventListener('tact:event', listener);
  return () => window.removeEventListener('tact:event', listener);
}

export function onJobEvent(handler: (payload: JobEvent) => void): () => void {
  return subscribe('job:event', (payload) => handler(payload as JobEvent));
}

export function onJobEnded(handler: (payload: JobSummary) => void): () => void {
  return subscribe('job:ended', (payload) => handler(payload as JobSummary));
}

export function onSidecarState(handler: (payload: SidecarStatePayload) => void): () => void {
  return subscribe('sidecar:state', (payload) => handler(payload as SidecarStatePayload));
}
