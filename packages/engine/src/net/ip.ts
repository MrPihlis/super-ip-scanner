import { AppError } from '../errors.js';

export function isValidIPv4(ip: string): boolean {
  const p = ip.trim().split('.');
  return p.length === 4 && p.every((s) => /^\d{1,3}$/.test(s) && Number(s) <= 255);
}

export function ipToInt(ip: string): number {
  if (!isValidIPv4(ip)) throw new AppError('invalidIp', { ip });
  const p = ip.trim().split('.').map(Number);
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

export function intToIp(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function maskToPrefix(mask: string): number {
  return ipToInt(mask).toString(2).split('').filter((b) => b === '1').length;
}

export function prefixToMask(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

export function subnetOf(ip: string, prefix: number) {
  const mask = prefixToMask(prefix);
  const network = (ipToInt(ip) & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  return { network, broadcast };
}

export function inSubnet(ip: string, cidrIp: string, prefix: number): boolean {
  const mask = prefixToMask(prefix);
  return ((ipToInt(ip) & mask) >>> 0) === ((ipToInt(cidrIp) & mask) >>> 0);
}

/** RFC 1918 private, RFC 3927 link-local and loopback. Public addresses are never scanned. */
export function isPrivateIPv4(ip: string): boolean {
  if (!isValidIPv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    a === 127
  );
}

export const MAX_SCAN_HOSTS = 4096;

/**
 * Parses a target expression into a sorted, de-duplicated list of IPv4 integers.
 * Accepts comma/space separated: CIDR (192.168.1.0/24), ranges (192.168.1.10-50 or
 * 192.168.1.10-192.168.1.60) and single addresses.
 */
export function parseTargets(input: string): number[] {
  const out = new Set<number>();
  const parts = input.split(/[,\s;]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new AppError('emptyRange');
  const add = (start: number, end: number) => {
    if (end < start) [start, end] = [end, start];
    if (end - start + 1 + out.size > MAX_SCAN_HOSTS)
      throw new AppError('rangeTooLarge', { max: MAX_SCAN_HOSTS });
    for (let i = start; i <= end; i++) out.add(i >>> 0);
  };
  for (const part of parts) {
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/))) {
      const prefix = Number(m[2]);
      if (prefix < 20 || prefix > 32) throw new AppError('prefixRange', { part });
      const { network, broadcast } = subnetOf(m[1], prefix);
      if (prefix >= 31) add(network, broadcast);
      else add(network + 1, broadcast - 1);
    } else if ((m = part.match(/^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/))) {
      add(ipToInt(m[1]), ipToInt(m[2]));
    } else if ((m = part.match(/^(\d+\.\d+\.\d+)\.(\d+)-(\d+)$/))) {
      const end = Number(m[3]);
      if (end > 255) throw new AppError('invalidRange', { part });
      add(ipToInt(`${m[1]}.${m[2]}`), ipToInt(`${m[1]}.${end}`));
    } else if (isValidIPv4(part)) {
      add(ipToInt(part), ipToInt(part));
    } else {
      throw new AppError('badTarget', { part });
    }
  }
  const list = [...out].sort((a, b) => a - b);
  const bad = list.find((n) => !isPrivateIPv4(intToIp(n)));
  if (bad !== undefined)
    throw new AppError('notPrivate', { ip: intToIp(bad) });
  return list;
}

export function compareIp(a: string, b: string): number {
  return ipToInt(a) - ipToInt(b);
}
