import type { JobEvent, JobSummary, SidecarState } from '@tact/contracts';

export const EVENT_JOB_EVENT = 'job:event';
export const EVENT_JOB_ENDED = 'job:ended';
export const EVENT_SIDECAR_STATE = 'sidecar:state';

export type CoreEventName = typeof EVENT_JOB_EVENT | typeof EVENT_JOB_ENDED | typeof EVENT_SIDECAR_STATE;

export interface CoreEventPayloads {
  [EVENT_JOB_EVENT]: JobEvent;
  [EVENT_JOB_ENDED]: JobSummary;
  [EVENT_SIDECAR_STATE]: SidecarState;
}

export type EventSubscriber = <K extends CoreEventName>(name: K, payload: CoreEventPayloads[K]) => void;

/** Event hub: emits are no-ops until a subscriber (the desktop bridge) is attached. */
export class EventHub {
  private readonly subscribers = new Set<EventSubscriber>();

  subscribe(subscriber: EventSubscriber): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  emit<K extends CoreEventName>(name: K, payload: CoreEventPayloads[K]): void {
    for (const subscriber of this.subscribers) {
      try {
        subscriber(name, payload);
      } catch (err) {
        console.warn(`[tact] emit ${name} failed:`, err instanceof Error ? err.message : String(err));
      }
    }
  }

  jobEvent(event: JobEvent): void {
    this.emit(EVENT_JOB_EVENT, event);
  }

  jobEnded(summary: JobSummary): void {
    this.emit(EVENT_JOB_ENDED, summary);
  }

  sidecarState(state: SidecarState['state'], message: string): void {
    console.info(`[tact] sidecar state=${state} ${message}`);
    this.emit(EVENT_SIDECAR_STATE, { state, message });
  }
}
