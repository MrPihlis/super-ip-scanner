import {
  Boxes, Cctv, CircleHelp, Cpu, Gamepad2, HardDrive, Monitor, Network, Printer, Router, Server, Smartphone,
  Speaker, Tablet, Tv, type LucideIcon,
} from 'lucide-react';
import { ApiError, type DeviceKind, type ErrorInfo, type Evidence, type Host, type InfoField, type OsKey } from './api';
import type { MsgKey, TFunc } from './i18n';

export const KIND_ICON: Record<DeviceKind, LucideIcon> = {
  router: Router, network: Network, computer: Monitor, server: Server, phone: Smartphone, tablet: Tablet,
  tv: Tv, speaker: Speaker, printer: Printer, camera: Cctv, nas: HardDrive, iot: Cpu, console: Gamepad2,
  virtual: Boxes, unknown: CircleHelp,
};

export const kindLabel = (t: TFunc, k?: DeviceKind) => t(`kind.${k ?? 'unknown'}` as MsgKey);

const OS_NAMES: Partial<Record<OsKey, string>> = {
  windows: 'Windows', linux: 'Linux / Unix', macos: 'macOS', ios: 'iOS / iPadOS', android: 'Android',
  tizen: 'Tizen (Samsung)', webos: 'webOS (LG)',
};
export const osLabel = (t: TFunc, k: OsKey) => OS_NAMES[k] ?? t(`os.${k}` as MsgKey);

export const evidenceText = (t: TFunc, e: Evidence) => (typeof e === 'string' ? e : t(`ev.${e.k}` as MsgKey, e.p));

export function errorText(t: TFunc, e: unknown): string {
  const info: ErrorInfo | undefined =
    e instanceof ApiError ? { code: e.code, params: e.params } : e && typeof e === 'object' && 'code' in e ? (e as ErrorInfo) : undefined;
  if (!info) return t('err.generic', { msg: String((e as Error)?.message ?? e) });
  const key = `err.${info.code}` as MsgKey;
  const s = t(key, info.params);
  return s === key ? t('err.generic', { msg: info.code }) : s;
}

export const FIELD_ORDER: InfoField[] = ['hostname', 'vendor', 'type', 'os', 'status'];
export const fieldLabel = (t: TFunc, f: InfoField | 'ip' | 'mac') => t(`field.${f}` as MsgKey);

export const ipNum = (ip: string) => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);
export const fmtMs = (ms?: number) => (ms === undefined ? '—' : ms < 1 ? '<1 ms' : `${Math.round(ms)} ms`);
export const statusLabel = (t: TFunc, h: Host) => t(h.status === 'online' ? 'status.online' : 'status.offline');

/** Vendor text as shown in tables/CSV (randomized and virtual MACs are explained, not just blank). */
export function vendorLabel(t: TFunc, h: Host): string | undefined {
  if (h.macRandomized) return `${t('vendor.random')} ${t('vendor.private')}`;
  if (h.vendorSource === 'virtual') return `${t('vendor.virtual')} · ${h.vendor}`;
  return h.vendor ?? (h.mac ? t('vendor.unknown') : undefined);
}

export function KindIcon({ kind, size = 16 }: { kind?: DeviceKind; size?: number }) {
  const Icon = KIND_ICON[kind ?? 'unknown'];
  return <Icon size={size} strokeWidth={1.75} />;
}

