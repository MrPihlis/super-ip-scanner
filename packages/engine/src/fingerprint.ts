import type { DeviceKind, Evidence, Guess, Host, OsKey } from './types.js';

/** Ports probed (TCP connect) to improve type/OS detection when the user asks for it. */
export const FINGERPRINT_PORTS = [22, 80, 135, 139, 443, 445, 548, 554, 631, 3389, 5000, 8009, 8080, 9100, 62078];

class Scorer<T extends string> {
  private s = new Map<T, { score: number; basis: Evidence[] }>();
  add(k: T, score: number, why: Evidence) {
    const e = this.s.get(k) ?? { score: 0, basis: [] };
    e.score += score;
    e.basis.push(why);
    this.s.set(k, e);
  }
  best(): Guess<T> | undefined {
    const all = [...this.s.entries()].sort((a, b) => b[1].score - a[1].score);
    if (!all.length) return undefined;
    const [value, { score, basis }] = all[0];
    const second = all[1]?.[1].score ?? 0;
    const confidence = Math.max(15, Math.min(97, Math.round(score - second * 0.5)));
    return { value, confidence, basis };
  }
}

const has = (h: Host, p: number) => h.hintPorts?.includes(p) ?? false;
const K = (k: string, p?: Record<string, string | number>): Evidence => (p ? { k, p } : { k });

/* ----------------------------------------------------------------- OS detection */

export function guessOS(h: Host): Guess<OsKey> | undefined {
  const sc = new Scorer<OsKey>();
  const name = `${h.hostname ?? ''} ${h.names?.mdns ?? ''} ${h.names?.netbios ?? ''}`.toLowerCase();
  const vendor = (h.vendorFull ?? h.vendor ?? '').toLowerCase();
  const server = (h.upnp?.server ?? '').toLowerCase();

  if (h.isSelf) {
    const map: Record<string, OsKey> = { win32: 'windows', darwin: 'macos', linux: 'linux' };
    sc.add(map[process.platform] ?? 'linux', 100, K('self'));
    return sc.best();
  }

  // TTL families on the LAN (0 hops): 64 → Unix-like, 128 → Windows, 255 → network OS
  if (h.ttl) {
    if (h.ttl <= 64) sc.add('linux', 18, `TTL ${h.ttl}`);
    else if (h.ttl <= 128) sc.add('windows', 35, `TTL ${h.ttl}`);
    else sc.add('netos', 35, `TTL ${h.ttl}`);
  }
  if (/windows/.test(server)) sc.add('windows', 40, 'UPnP Server');
  if (/linux/.test(server)) sc.add('linux', 30, 'UPnP Server');
  if (/darwin|mac os/.test(server)) sc.add('macos', 40, 'UPnP Server');
  if (/tizen/.test(server)) sc.add('tizen', 50, 'UPnP Server');
  if (/webos/.test(server)) sc.add('webos', 50, 'UPnP Server');

  if (has(h, 62078)) sc.add('ios', 70, 'Port 62078 (Apple lockdownd)');
  if (has(h, 3389)) sc.add('windows', 35, 'Port 3389 (RDP)');
  if (has(h, 135)) sc.add('windows', 35, 'Port 135 (MS-RPC)');
  if (has(h, 445) && h.ttl && h.ttl > 64 && h.ttl <= 128) sc.add('windows', 15, 'SMB + TTL 128');
  if (has(h, 548)) sc.add('macos', 30, 'Port 548 (AFP)');
  if (has(h, 22) && h.ttl && h.ttl <= 64) sc.add('linux', 15, 'SSH + TTL 64');
  if (h.names?.netbios && h.ttl && h.ttl <= 64) sc.add('linux', 10, 'NetBIOS + TTL 64 (Samba)');

  if (/iphone|ipad|ipod/.test(name)) sc.add('ios', 60, K('name'));
  if (/android|galaxy|pixel|redmi|xiaomi|oneplus|huawei|oppo|vivo|realme|poco|sm-[a-z]\d/.test(name)) sc.add('android', 55, K('name'));
  if (/^desktop-|^laptop-|^win-|\bdesktop-|\blaptop-/.test(name)) sc.add('windows', 55, K('winDefaultName'));
  if (/macbook|imac|mac-mini|macmini|mbp|mac-pro|mac-studio/.test(name)) sc.add('macos', 60, K('name'));
  if (/raspberry|raspberrypi|ubuntu|debian|fedora|arch/.test(name)) sc.add('linux', 45, K('name'));

  if (/raspberry pi/.test(vendor)) sc.add('linux', 40, 'Raspberry Pi');
  if (/espressif|tuya|shelly/.test(vendor)) sc.add('embedded', 50, K('embeddedChip'));
  if (/apple/.test(vendor) && h.ttl && h.ttl <= 64 && !has(h, 62078)) sc.add('macos', 12, 'Apple + TTL 64');
  if (/apple/.test(vendor) && !has(h, 62078) && !h.ttl) sc.add('ios', 10, 'Apple');
  if (h.macRandomized && h.ttl && h.ttl <= 64) sc.add('mobile', 25, K('randomMacTtl', { ttl: h.ttl }));
  if (h.isGateway) sc.add('netos', 10, K('gateway'));

  return sc.best();
}

/* ----------------------------------------------------------------- Device type */

const VENDOR_RULES: [RegExp, DeviceKind, number][] = [
  [/tp-?link|netgear|ubiquiti|mikrotik|routerboard|cisco|juniper|aruba|zyxel|zte|linksys|d-link|avm|technicolor|sagemcom|arcadyan|ruckus|fortinet|keenetic|tenda|mercusys|airties|askey|sercomm|draytek|eero|cambium|h3c|ruijie/i, 'network', 22],
  [/hewlett packard|hp inc|canon|seiko epson|epson|brother|lexmark|kyocera|xerox|ricoh|konica|sharp corp|oki electric|pantum/i, 'printer', 22],
  [/hikvision|dahua|axis comm|reolink|uniview|hanwha|amcrest|wyze|ezviz|imou|foscam|vivotek/i, 'camera', 40],
  [/synology|qnap|western digital|seagate|buffalo|asustor|terramaster|netapp/i, 'nas', 40],
  [/espressif|tuya|shelly|itead|sonoff|signify|philips lighting|broadlink|particle|silicon lab|nest labs|ecobee|ring llc|meross|lifx|wiz|govee|beken|texas instruments|nordic semi|murata/i, 'iot', 32],
  [/sonos|bose|harman|denon|yamaha|bang & olufsen|marshall|devialet/i, 'speaker', 38],
  [/roku|vizio|hisense|tcl|vestel|arcelik|skyworth|amlogic|nvidia/i, 'tv', 25],
  [/samsung electronics|lg electronics|sony corp|panasonic|philips|sharp/i, 'tv', 10],
  [/nintendo|sony interactive|valve/i, 'console', 45],
  [/vmware|virtualbox|oracle|parallels|xensource|qemu|red hat|microsoft corporation/i, 'virtual', 18],
  [/raspberry pi/i, 'computer', 20],
  [/dell|lenovo|micro-star|msi|gigabyte|asrock|elitegroup|acer|framework|intel corporate|intel\b|liteon|azurewave|hon hai|foxconn|quanta|wistron|compal|pegatron|clevo|killer|rivet|qualcomm atheros/i, 'computer', 28],
  [/apple/i, 'computer', 8],
  [/oneplus|oppo|vivo|realme|xiaomi|huawei device|honor|motorola|nokia|fairphone|google/i, 'phone', 18],
];

const NAME_RULES: [RegExp, DeviceKind, number][] = [
  [/iphone|android|galaxy|pixel|redmi|oneplus|oppo|vivo|realme|poco|huawei-|honor-|moto/, 'phone', 55],
  [/ipad|tab[-_ ]?s\d|galaxy-tab|mipad|matepad|kindle/, 'tablet', 60],
  [/\btv\b|-tv|tv-|bravia|roku|firetv|fire-tv|chromecast|appletv|apple-tv|shield|androidtv|smarttv|webos|tizen/, 'tv', 55],
  [/printer|\bprn|^hp[0-9a-f]{6}|epson|brother|canon|laserjet|officejet|deskjet|mfc-/, 'printer', 55],
  [/desktop|laptop|-pc\b|^pc-|macbook|imac|mac-mini|workstation|thinkpad|surface/, 'computer', 50],
  [/\bnas\b|diskstation|synology|qnap|truenas|unraid|freenas/, 'nas', 60],
  [/\bcam|ipcam|doorbell|camera|nvr|dvr/, 'camera', 50],
  [/esp[-_]?\w*|tasmota|shelly|tuya|sonoff|wled|homeassistant|hue-bridge|plug|bulb|thermostat/, 'iot', 45],
  [/xbox|playstation|ps4|ps5|nintendo|switch-console|steamdeck/, 'console', 60],
  [/router|gateway|modem|fritz|\bap\b|access-point|mesh|unifi|switch\b|deco/, 'network', 45],
  [/sonos|homepod|echo|alexa|google-home|nest-mini|nest-audio/, 'speaker', 55],
  [/server|srv|proxmox|esxi|docker|k8s|ubuntu-server/, 'server', 40],
];

export function guessType(h: Host): Guess<DeviceKind> | undefined {
  const sc = new Scorer<DeviceKind>();
  if (h.isGateway) sc.add('router', 90, K('gateway'));
  if (h.isSelf) sc.add('computer', 95, K('self'));

  const vendor = h.vendorFull ?? h.vendor ?? '';
  for (const [re, kind, w] of VENDOR_RULES) if (re.test(vendor)) sc.add(kind, w, K('vendor', { v: h.vendor ?? vendor }));
  if (h.vendorSource === 'virtual') sc.add('virtual', 60, K('virtualPrefix'));
  if (h.macRandomized) sc.add('phone', 30, K('randomMac'));

  const name = `${h.hostname ?? ''} ${h.names?.mdns ?? ''} ${h.names?.netbios ?? ''} ${h.upnp?.friendlyName ?? ''}`.toLowerCase();
  for (const [re, kind, w] of NAME_RULES) if (re.test(name)) sc.add(kind, w, K('name'));

  const dt = (h.upnp?.deviceType ?? '').toLowerCase();
  if (dt.includes('internetgatewaydevice') || dt.includes('wanconnection')) sc.add('router', 50, 'UPnP IGD');
  if (dt.includes('mediarenderer')) sc.add('tv', 30, 'UPnP MediaRenderer');
  if (dt.includes('mediaserver')) sc.add('nas', 20, 'UPnP MediaServer');
  if (dt.includes('printer')) sc.add('printer', 60, 'UPnP Printer');
  if (dt.includes('camera') || dt.includes('securitydevice')) sc.add('camera', 50, 'UPnP Camera');
  if (dt.includes('zoneplayer')) sc.add('speaker', 60, 'UPnP ZonePlayer');

  if (has(h, 62078)) sc.add(/ipad/.test(name) ? 'tablet' : 'phone', 60, 'Port 62078 (iPhone/iPad)');
  if (has(h, 9100) || has(h, 631)) sc.add('printer', 45, 'Port 9100/631 (IPP/JetDirect)');
  if (has(h, 554)) sc.add('camera', 30, 'Port 554 (RTSP)');
  if (has(h, 8009)) sc.add('tv', 40, 'Port 8009 (Google Cast)');
  if (has(h, 3389)) sc.add('computer', 35, 'Port 3389 (RDP)');
  if (has(h, 135) || has(h, 139) || has(h, 445)) sc.add('computer', 15, K('fileSharing'));
  if (has(h, 5000) && /synology/i.test(vendor)) sc.add('nas', 40, 'Port 5000 (Synology DSM)');
  if (has(h, 548)) sc.add('computer', 15, 'Port 548 (AFP)');
  if (has(h, 22) && !has(h, 80) && h.ttl && h.ttl <= 64) sc.add('server', 12, K('onlySsh'));
  if ((has(h, 80) || has(h, 443)) && h.hintPorts && h.hintPorts.length <= 2 && !h.macRandomized) sc.add('iot', 8, K('onlyWeb'));

  if (h.ttl && h.ttl > 128) sc.add('network', 25, `TTL ${h.ttl}`);
  return sc.best() ?? { value: 'unknown', confidence: 0, basis: [] };
}
