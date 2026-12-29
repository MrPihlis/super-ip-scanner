/** Information fields the user can choose to collect (IP + MAC are always collected). */
export type InfoField = 'hostname' | 'vendor' | 'type' | 'status' | 'os';
export const ALL_FIELDS: InfoField[] = ['hostname', 'vendor', 'type', 'status', 'os'];

export type OsKey = 'windows' | 'linux' | 'macos' | 'ios' | 'android' | 'mobile' | 'embedded' | 'netos' | 'tizen' | 'webos';

/** Evidence is either language-neutral text ("TTL 64", "Port 3389 (RDP)") or a translatable key. */
export type Evidence = string | { k: string; p?: Record<string, string | number> };

export type DeviceKind =
  | 'router' | 'network' | 'computer' | 'server' | 'phone' | 'tablet' | 'tv' | 'speaker'
  | 'printer' | 'camera' | 'nas' | 'iot' | 'console' | 'virtual' | 'unknown';

export interface Guess<T = string> {
  value: T;
  /** 0..100 */
  confidence: number;
  /** Human-readable evidence used for the guess. */
  basis: Evidence[];
}

export interface UpnpInfo {
  server?: string;
  friendlyName?: string;
  manufacturer?: string;
  modelName?: string;
  deviceType?: string;
}

export interface Host {
  ip: string;
  mac?: string;
  /** Locally-administered unicast MAC that is not a known virtualization prefix. */
  macRandomized?: boolean;
  /** Display vendor (short). For randomized MACs this explains the randomization. */
  vendor?: string;
  vendorFull?: string;
  vendorSource?: 'oui' | 'randomized' | 'virtual' | 'upnp' | 'unknown';
  hostname?: string;
  hostnameSource?: 'dns' | 'netbios' | 'mdns' | 'upnp' | 'self';
  names?: { dns?: string; netbios?: string; mdns?: string; workgroup?: string };
  /** online = answered ICMP/TCP, arp-only = only seen at layer 2 (usually firewalled). */
  status: 'online' | 'arp-only';
  latencyMs?: number;
  ttl?: number;
  os?: Guess<OsKey>;
  type?: Guess<DeviceKind>;
  /** Ports found open by the light fingerprint probe (only when type/os is requested). */
  hintPorts?: number[];
  upnp?: UpnpInfo;
  isGateway?: boolean;
  isSelf?: boolean;
  firstSeen: number;
  lastSeen: number;
}

export interface NetInterface {
  name: string;
  address: string;
  netmask: string;
  prefix: number;
  cidr: string;
  mac?: string;
  network: string;
  broadcast: string;
  virtual: boolean;
}

export interface ScanRequest {
  /** e.g. "192.168.1.0/24", "192.168.1.10-80", "10.0.0.5, 10.0.0.9" */
  range: string;
  fields: InfoField[];
}

export type PortPreset = 'quick' | 'standard' | 'full';

export interface ServiceInfo {
  port: number;
  protocol: 'tcp';
  state: 'open';
  service: string;
  product?: string;
  banner?: string;
  http?: { status?: number; server?: string; title?: string; poweredBy?: string };
  tls?: { subject?: string; issuer?: string; validTo?: string; protocol?: string; alpn?: string };
  latencyMs?: number;
}
