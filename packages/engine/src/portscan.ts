import { Job } from './job.js';
import { probeTcp } from './net/tcp.js';
import { ping } from './net/ping.js';
import { pool } from './net/exec.js';
import { detectService, PRESETS } from './services.js';
import type { PortPreset, ServiceInfo } from './types.js';

/** Fixed safety limits (also stated in the Terms). */
export const PORTSCAN_MAX_CONCURRENCY = 256;
export const PORTSCAN_MAX_RATE = 2000; // connection attempts per second

/**
 * Rate-limited TCP connect() scan of ONE host. The per-port timeout adapts to the measured
 * round-trip time, so a LAN scan does not waste time waiting on filtered ports.
 */
export class PortScanJob extends Job {
  readonly ports: number[];
  open: ServiceInfo[] = [];
  progress = { done: 0, total: 0 };
  closed = 0;
  filtered = 0;
  finishedAt?: number;
  status: 'running' | 'done' | 'cancelled' = 'running';

  constructor(readonly ip: string, readonly preset: PortPreset) {
    super();
    this.ports = PRESETS[preset].ports();
    this.progress.total = this.ports.length;
  }

  snapshot() {
    return {
      id: this.id, ip: this.ip, preset: this.preset, status: this.status, progress: this.progress,
      closed: this.closed, filtered: this.filtered, open: [...this.open].sort((a, b) => a.port - b.port),
      startedAt: this.createdAt, finishedAt: this.finishedAt,
    };
  }

  async run() {
    const rtt = (await ping(this.ip, 800)).timeMs;
    const timeout = rtt === undefined ? 800 : Math.min(900, Math.max(250, Math.round(rtt * 6 + 200)));
    const gapMs = 1000 / PORTSCAN_MAX_RATE;
    let nextSlot = Date.now();
    let lastTick = 0;
    const detections: Promise<void>[] = [];
    await pool(
      this.ports,
      PORTSCAN_MAX_CONCURRENCY,
      async (port) => {
        const now = Date.now();
        nextSlot = Math.max(nextSlot + gapMs, now);
        const wait = nextSlot - now;
        if (wait >= 1) await new Promise((r) => setTimeout(r, wait));
        const r = await probeTcp(this.ip, port, timeout);
        if (r.state === 'open') {
          detections.push(
            detectService(this.ip, port, r.timeMs).then((svc) => {
              this.open.push(svc);
              this.send('port', svc);
            }),
          );
        } else if (r.state === 'closed') this.closed++;
        else this.filtered++;
        this.progress.done++;
        if (Date.now() - lastTick > 100 || this.progress.done === this.progress.total) {
          lastTick = Date.now();
          this.send('progress', { ...this.progress, closed: this.closed, filtered: this.filtered });
        }
      },
      this.signal,
    );
    await Promise.all(detections);
    this.status = this.signal.aborted ? 'cancelled' : 'done';
    this.finished = true;
    this.finishedAt = Date.now();
    this.send('done', this.snapshot());
    this.emit('finished');
  }
}
