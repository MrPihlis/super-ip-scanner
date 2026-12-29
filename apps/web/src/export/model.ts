import type { EngineInfo, Host, InfoField } from '../api';
import type { TFunc } from '../i18n';
import { fieldLabel, kindLabel, osLabel, statusLabel, vendorLabel } from '../ui';

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'html' | 'pdf';

export interface ExportMeta {
  range: string;
  startedAt: number;
  finishedAt?: number;
  durationMs: number;
  info: EngineInfo;
}

export interface ExportCtx {
  t: TFunc;
  n: (v: number, digits?: number) => string;
  lang: string;
  locale: string;
  rtl: boolean;
  hosts: Host[];
  fields: InfoField[];
  meta: ExportMeta;
  createdAt: Date;
}

export interface Col {
  key: string;
  label: string;
  get: (h: Host) => string | number | undefined;
  num?: boolean;
  mono?: boolean;
  width: number;
}

/** The columns shared by CSV, Excel and the HTML/PDF report: only what the user chose to collect. */
export function columns(t: TFunc, fields: InfoField[]): Col[] {
  const cols: Col[] = [
    { key: 'ip', label: fieldLabel(t, 'ip'), get: (h) => h.ip, mono: true, width: 16 },
    { key: 'mac', label: fieldLabel(t, 'mac'), get: (h) => h.mac?.toUpperCase(), mono: true, width: 20 },
    { key: 'random', label: t('stats.random'), get: (h) => (h.macRandomized ? t('common.yes') : t('common.no')), width: 14 },
  ];
  if (fields.includes('hostname')) cols.push({ key: 'hostname', label: fieldLabel(t, 'hostname'), get: (h) => h.hostname, width: 24 });
  if (fields.includes('vendor')) cols.push({ key: 'vendor', label: fieldLabel(t, 'vendor'), get: (h) => vendorLabel(t, h), width: 28 });
  if (fields.includes('type')) cols.push({ key: 'type', label: fieldLabel(t, 'type'), get: (h) => (h.type ? kindLabel(t, h.type.value) : undefined), width: 22 });
  if (fields.includes('os')) cols.push({ key: 'os', label: fieldLabel(t, 'os'), get: (h) => (h.os ? osLabel(t, h.os.value) : undefined), width: 22 });
  if (fields.includes('status')) {
    cols.push({ key: 'status', label: fieldLabel(t, 'status'), get: (h) => statusLabel(t, h), width: 14 });
    cols.push({ key: 'latency', label: t('csv.latency'), get: (h) => (h.status === 'online' ? h.latencyMs : undefined), num: true, width: 13 });
  }
  return cols;
}

export function summary(hosts: Host[]) {
  const online = hosts.filter((h) => h.status === 'online').length;
  return { devices: hosts.length, online, offline: hosts.length - online, randomMac: hosts.filter((h) => h.macRandomized).length };
}

export function metaRows(c: ExportCtx): [string, string][] {
  const s = summary(c.hosts);
  return [
    [c.t('report.created'), c.createdAt.toLocaleString(c.locale)],
    [c.t('report.range'), c.meta.range],
    [c.t('report.duration'), c.t('stats.seconds', { n: c.n(c.meta.durationMs / 1000, 1) })],
    [c.t('report.computer'), c.meta.info.hostname],
    [c.t('stats.found'), c.n(s.devices)],
    [c.t('stats.online'), c.n(s.online)],
    [c.t('stats.offline'), c.n(s.offline)],
    [c.t('stats.random'), c.n(s.randomMac)],
  ];
}

export function fileName(meta: ExportMeta, ext: string, now = new Date()) {
  const p = (v: number) => String(v).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}`;
  const range = meta.range.trim().replace(/\//g, '-').replace(/[^\w.\-]+/g, '_').slice(0, 60);
  return `super-ip-scanner_${range}_${stamp}.${ext}`;
}
