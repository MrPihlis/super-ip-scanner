import dgram from 'node:dgram';
import http from 'node:http';
import { isPrivateIPv4 } from './ip.js';
import type { UpnpInfo } from '../types.js';

interface SsdpHit {
  server?: string;
  location?: string;
  rank?: number;
}

/**
 * Standard UPnP discovery (M-SEARCH to 239.255.255.250:1900). Routers, smart TVs,
 * media players, printers and NAS devices announce themselves here.
 */
export function ssdpDiscover(localAddresses: string[], durationMs = 1500): Promise<Map<string, SsdpHit>> {
  const hits = new Map<string, SsdpHit>();
  const msg = Buffer.from(
    'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ssdp:all\r\nUSER-AGENT: SuperIPScanner/1.0 UPnP/1.1\r\n\r\n',
  );
  const sockets: dgram.Socket[] = [];
  return new Promise((resolve) => {
    for (const addr of localAddresses.length ? localAddresses : ['0.0.0.0']) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sockets.push(s);
      s.on('error', () => {});
      s.on('message', (buf, rinfo) => {
        const text = buf.toString('utf8');
        const header = (h: string) => text.match(new RegExp(`^${h}:\\s*(.+)$`, 'im'))?.[1]?.trim();
        const prev = hits.get(rinfo.address) ?? {};
        // Prefer the description that names the device itself: gateway (IGD) > root device > any service.
        const st = header('st') ?? header('nt') ?? '';
        const rank = /internetgatewaydevice/i.test(st) ? 3 : /rootdevice|mediarenderer|printer|basic/i.test(st) ? 2 : 1;
        const loc = header('location');
        const better = loc && rank > (prev.rank ?? 0);
        hits.set(rinfo.address, {
          server: prev.server ?? header('server'),
          location: better ? loc : prev.location,
          rank: better ? rank : prev.rank,
        });
      });
      s.bind(0, addr === '0.0.0.0' ? undefined : addr, () => {
        try {
          if (addr !== '0.0.0.0') s.setMulticastInterface(addr);
          s.send(msg, 1900, '239.255.255.250');
          setTimeout(() => s.send(msg, 1900, '239.255.255.250', () => {}), 400);
        } catch {
          /* ignore */
        }
      });
    }
    setTimeout(() => {
      sockets.forEach((s) => {
        try {
          s.close();
        } catch {
          /* ignore */
        }
      });
      resolve(hits);
    }, durationMs);
  });
}

/** Reads the device-description XML a device itself advertised (only on the same LAN host). */
export function fetchUpnpDescription(ip: string, location: string, timeoutMs = 2500): Promise<UpnpInfo | undefined> {
  return new Promise((resolve) => {
    let url: URL;
    try {
      url = new URL(location);
    } catch {
      return resolve(undefined);
    }
    if (url.protocol !== 'http:' || url.hostname !== ip || !isPrivateIPv4(ip)) return resolve(undefined);
    const req = http.get(url, { timeout: timeoutMs, headers: { 'User-Agent': 'SuperIPScanner/1.0' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => {
        body += c;
        if (body.length > 65536) req.destroy();
      });
      res.on('end', () => {
        const tag = (t: string) =>
          body.match(new RegExp(`<${t}>\\s*([^<]{1,200})\\s*</${t}>`, 'i'))?.[1]?.trim().replace(/&amp;/g, '&');
        resolve({
          friendlyName: tag('friendlyName'),
          manufacturer: tag('manufacturer'),
          modelName: tag('modelName'),
          deviceType: tag('deviceType'),
        });
      });
      res.on('error', () => resolve(undefined));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(undefined));
  });
}
