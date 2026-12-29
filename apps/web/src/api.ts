import type { Evidence, Host, InfoField, NetInterface, OsKey, PortPreset, ServiceInfo, DeviceKind, Guess } from '../../../packages/engine/src/types';
export type { Evidence, Host, InfoField, NetInterface, OsKey, PortPreset, ServiceInfo, DeviceKind, Guess };

export interface EngineInfo {
  version: string;
  platform: string;
  hostname: string;
  interfaces: NetInterface[];
  gateway?: string;
  vendorDbEntries: number;
  terms: { version: string; accepted: boolean; acceptedAt?: string };
  presets: Record<PortPreset, { count: number }>;
  limits: { concurrency: number; rate: number };
}

export type ScanPhase = 'starting' | 'discovery' | 'arp' | 'enrich' | 'done' | 'cancelled' | 'error';
export interface ErrorInfo {
  code: string;
  params?: Record<string, string | number>;
}

export interface ScanSnapshot {
  id: string;
  range: string;
  fields: InfoField[];
  phase: ScanPhase;
  progress: { done: number; total: number };
  startedAt: number;
  finishedAt?: number;
  error?: ErrorInfo;
  hosts: Host[];
}

export interface PortScanSnapshot {
  id: string;
  ip: string;
  preset: PortPreset;
  status: 'running' | 'done' | 'cancelled';
  progress: { done: number; total: number };
  closed: number;
  filtered: number;
  open: ServiceInfo[];
  startedAt: number;
  finishedAt?: number;
}

/** Error carrying the engine's language-neutral code; the UI translates it. */
export class ApiError extends Error {
  constructor(public code: string, public params: Record<string, string | number> = {}) {
    super(code);
  }
}

declare global {
  interface Window {
    __SIP__?: { token: string };
  }
}

// The desktop shell injects a per-launch token; during development Vite provides "dev".
const token = window.__SIP__?.token ?? (import.meta.env.VITE_SIP_TOKEN as string | undefined) ?? '';

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', 'x-sip-token': token, ...(init.headers ?? {}) } });
  } catch {
    throw new ApiError('connectionLost');
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(body.code ?? 'generic', body.params ?? { msg: `HTTP ${r.status}` });
  return body as T;
}
const post = <T>(path: string, body: unknown = {}) => req<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const api = {
  info: () => req<EngineInfo>('/api/info'),
  acceptTerms: (version: string, lang: string) => post<EngineInfo['terms']>('/api/terms/accept', { version, lang }),
  audit: () => req<Record<string, unknown>[]>('/api/audit'),
  startScan: (range: string, fields: InfoField[]) => post<{ id: string; total: number }>('/api/scans', { range, fields }),
  cancelScan: (id: string) => post(`/api/scans/${id}/cancel`),
  consent: (ip: string, statement: string, lang: string, purpose?: string) =>
    post<{ consentId: string; expiresAt: number }>('/api/consent', { ip, acknowledged: true, statement, lang, purpose }),
  startPortScan: (ip: string, preset: PortPreset, consentId: string, confirmFull = false) =>
    post<{ id: string; total: number }>('/api/portscans', { ip, preset, consentId, confirmFull }),
  cancelPortScan: (id: string) => post(`/api/portscans/${id}/cancel`),
};

/** Subscribes to a Server-Sent-Events stream. Closes automatically after the "done" event. */
export function subscribe(path: string, handlers: Record<string, (data: any) => void>, onError?: (e: ApiError) => void): () => void {
  const sep = path.includes('?') ? '&' : '?';
  const es = new EventSource(`${path}${sep}token=${encodeURIComponent(token)}`);
  let closed = false;
  const close = () => {
    closed = true;
    es.close();
  };
  for (const [name, fn] of Object.entries(handlers)) {
    es.addEventListener(name, (e) => {
      fn(JSON.parse((e as MessageEvent).data));
      if (name === 'done') close();
    });
  }
  let errors = 0;
  es.onerror = () => {
    if (closed) return;
    if (++errors > 5) {
      close();
      onError?.(new ApiError('connectionLost'));
    }
  };
  es.onopen = () => (errors = 0);
  return close;
}
