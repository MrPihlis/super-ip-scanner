import os from 'node:os';
import { run } from './exec.js';
import { intToIp, isValidIPv4, maskToPrefix, subnetOf } from './ip.js';
import { analyzeMac, normalizeMac } from './mac.js';
import type { NetInterface } from '../types.js';

const VIRTUAL_RE = /vethernet|vmware|virtualbox|vbox|hyper-v|docker|^br-|^veth|vmnet|utun|tailscale|zerotier|wsl|npcap|loopback|^tun|^tap|wireguard|hamachi/i;

export function listInterfaces(): NetInterface[] {
  const out: NetInterface[] = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      const prefix = maskToPrefix(a.netmask);
      const { network, broadcast } = subnetOf(a.address, prefix);
      out.push({
        name,
        address: a.address,
        netmask: a.netmask,
        prefix,
        cidr: `${intToIp(network)}/${prefix}`,
        mac: normalizeMac(a.mac),
        network: intToIp(network),
        broadcast: intToIp(broadcast),
        virtual: VIRTUAL_RE.test(name) || isVirtualMac(normalizeMac(a.mac)),
      });
    }
  }
  return out.sort((x, y) => Number(x.virtual) - Number(y.virtual));
}

export async function getDefaultGateway(): Promise<string | undefined> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('route', ['print', '-4', '0.0.0.0'], 5000);
      let best: { gw: string; metric: number } | undefined;
      for (const m of stdout.matchAll(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+\d+\.\d+\.\d+\.\d+\s+(\d+)/gm)) {
        const metric = Number(m[2]);
        if (!best || metric < best.metric) best = { gw: m[1], metric };
      }
      return best?.gw;
    }
    if (process.platform === 'darwin') {
      const { stdout } = await run('route', ['-n', 'get', 'default'], 5000);
      const m = stdout.match(/gateway:\s*(\d+\.\d+\.\d+\.\d+)/);
      return m?.[1];
    }
    const { stdout } = await run('ip', ['-4', 'route', 'show', 'default'], 5000);
    const m = stdout.match(/default via (\d+\.\d+\.\d+\.\d+)/);
    if (m && isValidIPv4(m[1])) return m[1];
  } catch {
    /* fallthrough */
  }
  return undefined;
}

const VM_OUIS = ['08:00:27', '00:50:56', '00:0c:29', '00:05:69', '00:1c:14', '00:15:5d', '00:16:3e', '00:1c:42'];
function isVirtualMac(mac?: string): boolean {
  if (!mac) return false;
  return !!analyzeMac(mac).virtual || VM_OUIS.some((p) => mac.startsWith(p));
}
