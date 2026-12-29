import type { TFunc } from '../i18n';
import { fileName, type ExportCtx, type ExportFormat } from './model';
import { reportHtml, toCsv, toJson, toXlsx } from './formats';

export interface SaveResult {
  file: string;
  /** Full path when saved by the desktop shell (enables "Show in folder"). */
  path?: string;
}

interface DesktopBridge {
  save(req: { name: string; kind: ExportFormat; filterName: string; data: string | Uint8Array }): Promise<{ path?: string; canceled?: boolean }>;
  showInFolder(path: string): Promise<void>;
  openShares(ip: string): Promise<{ ok: boolean; code?: 'no-smb' | 'failed'; msg?: string }>;
  probeWeb(ip: string): Promise<{ http: boolean; https: boolean }>;
  openWeb(ip: string, scheme: 'http' | 'https'): Promise<void>;
}

export const desktop = (window as unknown as { sipDesktop?: DesktopBridge }).sipDesktop;

const MIME: Record<ExportFormat, string> = {
  csv: 'text/csv;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  json: 'application/json',
  html: 'text/html;charset=utf-8',
  pdf: 'application/pdf',
};

export function formatLabel(t: TFunc, f: ExportFormat) {
  return { csv: 'CSV', xlsx: t('export.xlsx'), json: 'JSON', html: t('export.html'), pdf: t('export.pdf') }[f];
}

/** Builds the file for `format` and saves it. Returns null when the user cancels the dialog. */
export async function exportScan(format: ExportFormat, c: ExportCtx): Promise<SaveResult | null> {
  const name = fileName(c.meta, format, c.createdAt);
  // For PDF the shell receives the report HTML and renders it with Chromium's print engine.
  const data = format === 'csv' ? toCsv(c) : format === 'json' ? toJson(c) : format === 'xlsx' ? toXlsx(c) : reportHtml(c);

  if (desktop) {
    const res = await desktop.save({ name, kind: format, filterName: formatLabel(c.t, format), data });
    if (res.canceled || !res.path) return null;
    return { file: res.path.split(/[\\/]/).pop() ?? name, path: res.path };
  }

  // Browser (development) fallback.
  if (format === 'pdf') {
    const w = window.open('', '_blank');
    if (!w) throw new Error('popup blocked');
    w.document.write(data as string);
    w.document.close();
    w.addEventListener('load', () => w.print());
    return { file: name };
  }
  const blob = new Blob([data as BlobPart], { type: MIME[format] });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return { file: name };
}
