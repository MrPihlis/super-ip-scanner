import ouiData from 'oui-data' with { type: 'json' };

/** Normalizes "AA-BB-CC-DD-EE-FF", "aabb.ccdd.eeff", "a:b:c:d:e:f" → "aa:bb:cc:dd:ee:ff". */
export function normalizeMac(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  let octets: string[];
  if (/^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/.test(s)) octets = s.replace(/\./g, '').match(/../g)!;
  else if (/^[0-9a-f]{12}$/.test(s)) octets = s.match(/../g)!;
  else octets = s.split(/[-:]/);
  if (octets.length !== 6 || octets.some((o) => !/^[0-9a-f]{1,2}$/.test(o))) return undefined;
  const mac = octets.map((o) => o.padStart(2, '0')).join(':');
  if (mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff') return undefined;
  return mac;
}

/** Locally-administered prefixes that belong to virtualization stacks, not privacy randomization. */
const VIRTUAL_LAA: [string, string][] = [
  ['52:54:00', 'QEMU / KVM'],
  ['02:42:', 'Docker'],
  ['0a:00:27', 'VirtualBox Host-Only'],
  ['02:00:4c:4f:4f:50', 'Npcap Loopback'],
];

export interface MacAnalysis {
  /** Bit 1 of the first octet (U/L bit) — address is locally administered, not burned-in. */
  locallyAdministered: boolean;
  multicast: boolean;
  randomized: boolean;
  virtual?: string;
}

/**
 * MAC randomization detection.
 * iOS 14+ ("Private Wi-Fi Address"), Android 10+ ("Randomized MAC"), Windows 10/11
 * ("Random hardware addresses") and modern Linux distributions generate per-network
 * addresses with the locally-administered (U/L) bit set and the multicast (I/G) bit
 * cleared — i.e. the second hex digit is 2, 6, A or E. Such an address has no IEEE
 * vendor, so we report it as randomized unless it matches a known virtualization prefix.
 */
export function analyzeMac(mac: string): MacAnalysis {
  const first = parseInt(mac.slice(0, 2), 16);
  const multicast = (first & 0x01) === 0x01;
  const locallyAdministered = (first & 0x02) === 0x02;
  const virtual = VIRTUAL_LAA.find(([p]) => mac.startsWith(p))?.[1];
  return { locallyAdministered, multicast, virtual, randomized: locallyAdministered && !multicast && !virtual };
}

const ouiDb = ouiData as Record<string, string>;
const db = () => ouiDb;

const SUFFIXES =
  /[,.]?\s+(co\.?,?\s*ltd\.?|corporation|corp\.?|inc\.?|incorporated|limited|ltd\.?|gmbh|s\.?a\.?|ag|llc|b\.?v\.?|oy|ab|a\/s|s\.?p\.?a\.?|pte\.?|pty\.?|technologies|technology|electronics|international|holdings?|company)\b\.?/gi;

export function shortVendor(name: string): string {
  let s = name.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) s = s.replace(SUFFIXES, '').replace(/[,\s]+$/, '').trim();
  s = s.replace(/^(shenzhen|guangdong|hangzhou|beijing|shanghai|zhejiang)\s+/i, '');
  if (s === s.toUpperCase() && s.length > 4) s = s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return s || name;
}

/** IEEE registry lookup (MA-S 36-bit, MA-M 28-bit, then MA-L 24-bit). */
export function lookupVendor(mac: string): { short: string; full: string } | undefined {
  const hex = mac.replace(/:/g, '').toUpperCase();
  const d = db();
  for (const len of [9, 7, 6]) {
    const v = d[hex.slice(0, len)];
    if (v) {
      const full = v.split('\n')[0].trim();
      if (!full || /^private$/i.test(full)) return undefined;
      return { short: shortVendor(full), full };
    }
  }
  return undefined;
}

export function vendorDbSize(): number {
  return Object.keys(db()).length;
}
