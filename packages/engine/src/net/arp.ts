import dgram from 'node:dgram';
import { readFile } from 'node:fs/promises';
import { run } from './exec.js';
import { normalizeMac } from './mac.js';

/** Reads the operating system's neighbour (ARP) cache: ip → mac. */
export async function readArpTable(): Promise<Map<string, string>> {
  const table = new Map<string, string>();
  const put = (ip: string, rawMac: string) => {
    const mac = normalizeMac(rawMac);
    if (!mac) return;
    if (parseInt(mac.slice(0, 2), 16) & 1) return; // multicast
    table.set(ip, mac);
  };

  if (process.platform === 'win32') {
    const { stdout } = await run('arp', ['-a'], 8000);
    for (const m of stdout.matchAll(/(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f]{2}(?:-[0-9a-f]{2}){5})/gi)) put(m[1], m[2]);
  } else if (process.platform === 'linux') {
    try {
      const txt = await readFile('/proc/net/arp', 'utf8');
      for (const line of txt.split('\n').slice(1)) {
        const c = line.trim().split(/\s+/);
        if (c.length >= 4 && c[2] !== '0x0') put(c[0], c[3]);
      }
    } catch {
      const { stdout } = await run('ip', ['neigh', 'show'], 5000);
      for (const m of stdout.matchAll(/^(\d+\.\d+\.\d+\.\d+)\s.*?lladdr\s+([0-9a-f:]{11,17})/gim)) put(m[1], m[2]);
    }
  } else {
    const { stdout } = await run('arp', ['-an'], 8000);
    for (const m of stdout.matchAll(/\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-f]{1,2}(?::[0-9a-f]{1,2}){5})/gi)) put(m[1], m[2]);
  }
  return table;
}

/**
 * Sends a single harmless UDP datagram to the discard port (9). The packet itself is
 * irrelevant: the OS has to resolve the target's MAC first, which fills the ARP cache
 * even for hosts whose firewall drops ping.
 */
export class ArpNudger {
  private sock = dgram.createSocket('udp4');
  constructor() {
    this.sock.on('error', () => {});
  }
  nudge(ip: string) {
    try {
      this.sock.send(Buffer.from([0]), 9, ip, () => {});
    } catch {
      /* ignore */
    }
  }
  close() {
    try {
      this.sock.close();
    } catch {
      /* ignore */
    }
  }
}
