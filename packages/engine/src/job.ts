import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';

export interface JobEvent {
  event: string;
  data: unknown;
}

/** Base for long-running jobs streamed to clients over Server-Sent Events. */
export abstract class Job extends EventEmitter {
  readonly id = randomUUID();
  readonly createdAt = Date.now();
  protected abort = new AbortController();
  finished = false;
  error?: string;

  get signal() {
    return this.abort.signal;
  }
  cancel() {
    this.abort.abort();
  }
  protected send(event: string, data: unknown) {
    this.emit('event', { event, data } satisfies JobEvent);
  }
  /** State replayed to a client that subscribes late (or reconnects). */
  abstract snapshot(): unknown;
}

export class JobRegistry<T extends Job> {
  private jobs = new Map<string, T>();
  add(job: T) {
    this.jobs.set(job.id, job);
    // keep finished jobs around for 30 minutes so clients can reconnect
    const sweep = () => {
      for (const [id, j] of this.jobs) if (j.finished && Date.now() - j.createdAt > 30 * 60_000) this.jobs.delete(id);
    };
    sweep();
    return job;
  }
  get(id: string) {
    return this.jobs.get(id);
  }
}
