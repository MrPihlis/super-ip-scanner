import { isValidIPv4 } from './ip.js';
import { run } from './exec.js';

export interface PingResult {
  alive: boolean;
  ttl?: number;
  timeMs?: number;
}

/**
 * Single ICMP echo using the operating system's own `ping` binary, so no raw-socket or
 * administrator privileges are required. Output parsing is locale-independent
 * (works with e.g. Turkish Windows: "süre<1ms TTL=64").
 */
export async function ping(ip: string, timeoutMs = 1000): Promise<PingResult> {
  if (!isValidIPv4(ip)) return { alive: false };
  let args: string[];
  if (process.platform === 'win32') args = ['-n', '1', '-w', String(timeoutMs), ip];
  else if (process.platform === 'darwin') args = ['-c', '1', '-W', String(timeoutMs), ip];
  else args = ['-c', '1', '-W', String(Math.max(1, Math.ceil(timeoutMs / 1000))), ip];
  const started = performance.now();
  const { stdout } = await run('ping', args, timeoutMs + 2000);
  const line = stdout.split(/\r?\n/).find((l) => /\bttl[=:]\s*\d+/i.test(l));
  if (!line) return { alive: false };
  const ttl = Number(line.match(/\bttl[=:]\s*(\d+)/i)![1]);
  const t = line.match(/[=<]\s*([\d.,]+)\s*ms/i);
  const timeMs = t ? parseFloat(t[1].replace(',', '.')) : Math.round(performance.now() - started);
  return { alive: true, ttl, timeMs };
}
