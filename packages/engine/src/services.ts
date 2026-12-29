import net from 'node:net';
import tls from 'node:tls';
import type { PortPreset, ServiceInfo } from './types.js';

export const SERVICE_NAMES: Record<number, string> = {
  20: 'ftp-data', 21: 'ftp', 22: 'ssh', 23: 'telnet', 25: 'smtp', 53: 'dns', 67: 'dhcp', 69: 'tftp', 80: 'http',
  81: 'http-alt', 88: 'kerberos', 110: 'pop3', 111: 'rpcbind', 119: 'nntp', 123: 'ntp', 135: 'msrpc',
  137: 'netbios-ns', 139: 'netbios-ssn', 143: 'imap', 161: 'snmp', 179: 'bgp', 389: 'ldap', 427: 'svrloc',
  443: 'https', 445: 'microsoft-ds (SMB)', 465: 'smtps', 500: 'isakmp', 515: 'printer (LPD)', 520: 'rip',
  548: 'afp', 554: 'rtsp', 587: 'submission', 593: 'http-rpc-epmap', 623: 'ipmi', 631: 'ipp (CUPS)',
  636: 'ldaps', 873: 'rsync', 902: 'vmware-auth', 990: 'ftps', 993: 'imaps', 995: 'pop3s', 1080: 'socks',
  1194: 'openvpn', 1433: 'mssql', 1521: 'oracle', 1723: 'pptp', 1883: 'mqtt', 1900: 'upnp', 2000: 'cisco-sccp',
  2049: 'nfs', 2082: 'cpanel', 2083: 'cpanel-ssl', 2375: 'docker', 2376: 'docker-tls', 2869: 'upnp-http',
  3000: 'http-dev', 3128: 'squid-proxy', 3260: 'iscsi', 3306: 'mysql', 3389: 'ms-wbt (RDP)', 3478: 'stun',
  3689: 'daap (iTunes)', 4443: 'https-alt', 4840: 'opc-ua', 5000: 'upnp / synology-dsm', 5001: 'synology-dsm-ssl',
  5060: 'sip', 5061: 'sips', 5222: 'xmpp', 5353: 'mdns', 5357: 'wsdapi', 5432: 'postgresql', 5555: 'adb',
  5601: 'kibana', 5672: 'amqp', 5683: 'coap', 5900: 'vnc', 5985: 'winrm', 5986: 'winrm-ssl', 6379: 'redis',
  6443: 'kubernetes-api', 6667: 'irc', 7000: 'airplay', 7070: 'realserver', 7100: 'airplay-alt', 7547: 'cwmp (TR-069)',
  8000: 'http-alt', 8008: 'http (cast)', 8009: 'google-cast', 8080: 'http-proxy', 8081: 'http-alt',
  8083: 'http-alt', 8086: 'influxdb', 8088: 'http-alt', 8123: 'home-assistant', 8181: 'http-alt',
  8291: 'mikrotik-winbox', 8443: 'https-alt', 8554: 'rtsp-alt', 8728: 'mikrotik-api', 8883: 'mqtt-tls',
  8888: 'http-alt', 9000: 'http (portainer/php-fpm)', 9001: 'tor-orport', 9090: 'http (cockpit/prometheus)',
  9100: 'jetdirect (raw print)', 9200: 'elasticsearch', 9443: 'https-alt', 10000: 'webmin',
  11211: 'memcached', 27017: 'mongodb', 32400: 'plex', 37777: 'dahua-dvr', 49152: 'upnp-dyn',
  49153: 'upnp-dyn', 51820: 'wireguard', 62078: 'iphone-sync (lockdownd)',
};

const QUICK = [
  21, 22, 23, 25, 53, 80, 81, 110, 111, 135, 139, 143, 389, 443, 445, 465, 515, 548, 554, 587, 631, 636, 873,
  902, 990, 993, 995, 1080, 1433, 1521, 1723, 1883, 2049, 2375, 2869, 3000, 3128, 3260, 3306, 3389, 3689, 4443,
  5000, 5001, 5060, 5222, 5357, 5432, 5555, 5601, 5672, 5900, 5985, 5986, 6379, 6443, 7000, 7100, 7547, 8000,
  8008, 8009, 8080, 8081, 8083, 8086, 8088, 8123, 8181, 8291, 8443, 8554, 8728, 8883, 8888, 9000, 9090, 9100,
  9200, 9443, 10000, 11211, 27017, 32400, 37777, 49152, 49153, 62078,
];

export const PRESETS: Record<PortPreset, { ports: () => number[] }> = {
  quick: { ports: () => QUICK },
  standard: {
    ports: () => [...new Set([...Array.from({ length: 1024 }, (_, i) => i + 1), ...QUICK])].sort((a, b) => a - b),
  },
  full: { ports: () => Array.from({ length: 65535 }, (_, i) => i + 1) },
};

const TLS_PORTS = new Set([443, 465, 636, 853, 990, 993, 995, 4443, 5001, 5061, 5986, 6443, 8443, 8883, 9443]);
const HTTP_PORTS = new Set([80, 81, 591, 2869, 3000, 5000, 5357, 7000, 8000, 8008, 8080, 8081, 8083, 8086, 8088, 8123, 8181, 8888, 9000, 9090, 10000, 32400, 49152, 49153]);
const HTTPS_PORTS = new Set([443, 4443, 5001, 6443, 8443, 9443]);
/**
 * Ports where ANY bytes we send would have a side effect (e.g. raw-print ports print
 * whatever they receive). We never send a single byte to these — only connect.
 */
const NEVER_SEND = new Set([515, 631, 9100, 9101, 9102, 9103, 9104, 9105, 9106, 9107]);

const MAX_READ = 8192;
const printable = (s: string) => s.replace(/[^\x20-\x7e\n]/g, '').replace(/\n+/g, ' ').trim().slice(0, 240);

function readBanner(sock: net.Socket | tls.TLSSocket, waitMs: number): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = () => {
      sock.removeAllListeners('data');
      resolve(Buffer.concat(chunks));
    };
    const t = setTimeout(finish, waitMs);
    sock.on('data', (c: Buffer) => {
      chunks.push(c);
      size += c.length;
      if (size >= MAX_READ) {
        clearTimeout(t);
        finish();
      }
    });
    sock.once('end', () => {
      clearTimeout(t);
      finish();
    });
    sock.once('error', () => {
      clearTimeout(t);
      finish();
    });
  });
}

function parseHttp(buf: Buffer): ServiceInfo['http'] | undefined {
  const text = buf.toString('latin1');
  const m = text.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/);
  if (!m) return undefined;
  const header = (h: string) => text.match(new RegExp(`^${h}:\\s*(.+)$`, 'im'))?.[1]?.trim().slice(0, 120);
  const title = text.match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1]?.trim();
  return { status: Number(m[1]), server: header('server'), poweredBy: header('x-powered-by'), title };
}

function identify(port: number, banner: string): { service?: string; product?: string } {
  let m: RegExpMatchArray | null;
  if ((m = banner.match(/^SSH-[\d.]+-(\S+)/))) return { service: 'ssh', product: m[1].replace(/_/g, ' ') };
  if (/^RFB \d{3}\.\d{3}/.test(banner)) return { service: 'vnc', product: banner.slice(0, 11) };
  if (/^220.*ftp/i.test(banner) || (port === 21 && /^220/.test(banner))) return { service: 'ftp', product: banner.replace(/^220[- ]/, '').slice(0, 80) };
  if (/^220.*(smtp|esmtp|postfix|exim|mail)/i.test(banner)) return { service: 'smtp', product: banner.replace(/^220[- ]/, '').slice(0, 80) };
  if (/^\+OK/.test(banner)) return { service: 'pop3' };
  if (/^\* OK/.test(banner)) return { service: 'imap' };
  if (/mysql|mariadb/i.test(banner) || (port === 3306 && banner.length > 5)) {
    const v = banner.match(/(\d+\.\d+\.\d+[\w.-]*)/)?.[1];
    return { service: 'mysql', product: v ? `MySQL/MariaDB ${v}` : undefined };
  }
  if (/^-ERR|^\$\d/.test(banner) && port === 6379) return { service: 'redis' };
  if (/^AMQP/.test(banner)) return { service: 'amqp' };
  return {};
}

/**
 * Non-intrusive service identification:
 *  • reads the greeting that "server-speaks-first" protocols send on their own (SSH, FTP, SMTP…),
 *  • for HTTP(S) ports sends exactly one `GET / HTTP/1.0` and reads response headers + <title>,
 *  • for TLS ports reads the certificate the server presents.
 * No credentials, no exploits, no vulnerability probes, no fuzzing.
 */
export async function detectService(ip: string, port: number, latencyMs?: number): Promise<ServiceInfo> {
  const info: ServiceInfo = { port, protocol: 'tcp', state: 'open', service: SERVICE_NAMES[port] ?? 'unknown', latencyMs };
  if (NEVER_SEND.has(port)) return info;
  try {
    if (TLS_PORTS.has(port)) {
      const sock = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const s = tls.connect({ host: ip, port, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'], timeout: 3000 }, () => resolve(s));
        s.once('error', reject);
        s.once('timeout', () => reject(new Error('timeout')));
      });
      const cert = sock.getPeerCertificate();
      const cn = (o: unknown) => {
        if (!o || typeof o !== 'object') return undefined;
        const r = o as Record<string, string | string[]>;
        const v = r.CN ?? r.O;
        return Array.isArray(v) ? v[0] : v;
      };
      info.tls = {
        subject: cn(cert?.subject),
        issuer: cn(cert?.issuer),
        validTo: cert?.valid_to,
        protocol: sock.getProtocol() ?? undefined,
        alpn: sock.alpnProtocol || undefined,
      };
      if (HTTPS_PORTS.has(port)) {
        sock.write(`GET / HTTP/1.0\r\nHost: ${ip}\r\nUser-Agent: SuperIPScanner/1.0\r\nConnection: close\r\n\r\n`);
        const http = parseHttp(await readBanner(sock, 2500));
        if (http) {
          info.http = http;
          info.service = 'https';
          info.product = http.server;
        }
      } else {
        const b = printable((await readBanner(sock, 1200)).toString('latin1'));
        if (b) {
          info.banner = b;
          Object.assign(info, identify(port, b));
        }
      }
      sock.destroy();
      return info;
    }

    const sock = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.connect({ host: ip, port, timeout: 2500 }, () => resolve(s));
      s.once('error', reject);
      s.once('timeout', () => reject(new Error('timeout')));
    });
    const greeting = await readBanner(sock, HTTP_PORTS.has(port) ? 400 : 1500);
    if (greeting.length) {
      const b = printable(greeting.toString('latin1'));
      info.banner = b || undefined;
      const id = identify(port, b);
      if (id.service) info.service = id.service;
      if (id.product) info.product = id.product;
    } else if (HTTP_PORTS.has(port)) {
      sock.write(`GET / HTTP/1.0\r\nHost: ${ip}\r\nUser-Agent: SuperIPScanner/1.0\r\nConnection: close\r\n\r\n`);
      const http = parseHttp(await readBanner(sock, 2500));
      if (http) {
        info.http = http;
        if (info.service === 'unknown' || !/http/.test(info.service)) info.service = 'http';
        info.product = http.server;
      }
    }
    sock.destroy();
  } catch {
    /* port is open but service did not identify itself — fine */
  }
  return info;
}
