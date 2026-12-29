import net from 'node:net';

export type PortState = 'open' | 'closed' | 'filtered';

/**
 * Plain TCP connect() — the operating system completes a normal three-way handshake.
 * No raw packets, no SYN/stealth/fragmentation techniques.
 */
export function probeTcp(ip: string, port: number, timeoutMs = 800): Promise<{ state: PortState; timeMs: number }> {
  return new Promise((resolve) => {
    const started = performance.now();
    const sock = new net.Socket();
    let settled = false;
    const done = (state: PortState) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve({ state, timeMs: Math.round((performance.now() - started) * 10) / 10 });
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done('open'));
    sock.once('timeout', () => done('filtered'));
    sock.once('error', (err: NodeJS.ErrnoException) => done(err.code === 'ECONNREFUSED' || err.code === 'ECONNRESET' ? 'closed' : 'filtered'));
    sock.connect(port, ip);
  });
}
