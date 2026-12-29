import dgram from 'node:dgram';
import dns from 'node:dns';
import { randomInt } from 'node:crypto';

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

/** Reverse DNS (PTR) using the system resolver — usually answered by the router's DHCP/DNS. */
export async function reverseDns(ip: string, timeoutMs = 1500): Promise<string | undefined> {
  const names = await withTimeout(dns.promises.reverse(ip), timeoutMs);
  const n = names?.find((x) => x && !/^\d+-\d+-\d+-\d+/.test(x));
  return n?.replace(/\.$/, '');
}

/* ---------------------------------------------------------------- DNS wire helpers */

export function encodeName(name: string): Buffer {
  const parts = name.split('.').filter(Boolean);
  const bufs = parts.map((p) => {
    const b = Buffer.from(p, 'utf8');
    return Buffer.concat([Buffer.from([b.length]), b]);
  });
  return Buffer.concat([...bufs, Buffer.from([0])]);
}

export function readName(buf: Buffer, offset: number): { name: string; next: number } {
  const labels: string[] = [];
  let pos = offset;
  let next = -1;
  for (let guard = 0; guard < 128; guard++) {
    if (pos >= buf.length) throw new Error('truncated');
    const len = buf[pos];
    if (len === 0) {
      if (next < 0) next = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (next < 0) next = pos + 2;
      pos = ((len & 0x3f) << 8) | buf[pos + 1];
      continue;
    }
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  return { name: labels.join('.'), next };
}

/** Sends one UDP datagram and waits for the first reply that comes from `ip`. */
function udpQuery(ip: string, port: number, payload: Buffer, timeoutMs: number): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let done = false;
    const finish = (b?: Buffer) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        sock.close();
      } catch {
        /* ignore */
      }
      resolve(b);
    };
    const timer = setTimeout(() => finish(), timeoutMs);
    sock.on('error', () => finish());
    sock.on('message', (msg, rinfo) => {
      if (rinfo.address === ip) finish(msg);
    });
    sock.send(payload, port, ip, (err) => err && finish());
  });
}

/* ---------------------------------------------------------------- NetBIOS (UDP 137) */

export interface NetbiosResult {
  name?: string;
  workgroup?: string;
  mac?: string;
}

/** NBSTAT node-status query — answered by Windows PCs, Samba servers and many NAS devices. */
export async function netbiosQuery(ip: string, timeoutMs = 1200): Promise<NetbiosResult | undefined> {
  const id = randomInt(0, 0xffff);
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(0x0000, 2);
  header.writeUInt16BE(1, 4);
  // "*" padded with NULs, first-level encoded (each nibble + 'A')
  const raw = Buffer.alloc(16, 0);
  raw[0] = 0x2a;
  let enc = '';
  for (const b of raw) enc += String.fromCharCode(0x41 + (b >> 4)) + String.fromCharCode(0x41 + (b & 0x0f));
  const qname = Buffer.concat([Buffer.from([32]), Buffer.from(enc, 'ascii'), Buffer.from([0])]);
  const tail = Buffer.from([0x00, 0x21, 0x00, 0x01]); // NBSTAT, IN
  const res = await udpQuery(ip, 137, Buffer.concat([header, qname, tail]), timeoutMs);
  if (!res || res.length < 57) return undefined;
  try {
    let pos = readName(res, 12).next;
    pos += 2 + 2 + 4; // type, class, ttl
    const rdlen = res.readUInt16BE(pos);
    pos += 2;
    const end = Math.min(res.length, pos + rdlen);
    const count = res[pos++];
    const out: NetbiosResult = {};
    for (let i = 0; i < count && pos + 18 <= end; i++) {
      const name = res.toString('latin1', pos, pos + 15).replace(/\s+$/, '').replace(/\0/g, '');
      const suffix = res[pos + 15];
      const flags = res.readUInt16BE(pos + 16);
      const group = (flags & 0x8000) !== 0;
      if (suffix === 0x00 && !group && !out.name) out.name = name;
      if (suffix === 0x00 && group && !out.workgroup) out.workgroup = name;
      pos += 18;
    }
    if (pos + 6 <= res.length) {
      const mac = [...res.subarray(pos, pos + 6)].map((b) => b.toString(16).padStart(2, '0')).join(':');
      if (mac !== '00:00:00:00:00:00') out.mac = mac;
    }
    return out.name ? out : undefined;
  } catch {
    return undefined;
  }
}

/* ---------------------------------------------------------------- mDNS (UDP 5353) */

/**
 * Unicast mDNS reverse lookup (RFC 6762 §5.5 "legacy unicast"): ask the device itself
 * for the PTR of its own address. Apple devices, Android, Chromecast, printers and
 * most Linux machines running Avahi answer with "<name>.local".
 */
export async function mdnsReverse(ip: string, timeoutMs = 1200): Promise<string | undefined> {
  const rev = ip.split('.').reverse().join('.') + '.in-addr.arpa';
  const header = Buffer.alloc(12);
  header.writeUInt16BE(randomInt(0, 0xffff), 0);
  header.writeUInt16BE(1, 4);
  const q = Buffer.concat([header, encodeName(rev), Buffer.from([0x00, 0x0c, 0x80, 0x01])]); // PTR, QU|IN
  const res = await udpQuery(ip, 5353, q, timeoutMs);
  if (!res || res.length < 12) return undefined;
  try {
    const qd = res.readUInt16BE(4);
    const an = res.readUInt16BE(6) + res.readUInt16BE(8) + res.readUInt16BE(10);
    let pos = 12;
    for (let i = 0; i < qd; i++) pos = readName(res, pos).next + 4;
    for (let i = 0; i < an; i++) {
      const rn = readName(res, pos);
      pos = rn.next;
      const type = res.readUInt16BE(pos);
      const rdlen = res.readUInt16BE(pos + 8);
      const rdata = pos + 10;
      if (type === 12) {
        const n = readName(res, rdata).name;
        if (n) return n.replace(/\.$/, '');
      }
      pos = rdata + rdlen;
    }
  } catch {
    /* ignore malformed */
  }
  return undefined;
}

export function cleanHostname(n: string): string {
  return n.replace(/\.(local|lan|home|localdomain|home\.arpa|fritz\.box)\.?$/i, '').replace(/\.$/, '');
}
