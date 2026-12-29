import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, LoaderCircle } from 'lucide-react';
import type { Host, InfoField } from '../api';
import { useI18n, type MsgKey } from '../i18n';
import type { ExportFormat, ExportMeta } from '../export/model';
import { exportScan, formatLabel, type SaveResult } from '../export/save';

const FORMATS: { f: ExportFormat; desc: MsgKey; hue: number }[] = [
  { f: 'xlsx', desc: 'export.xlsxDesc', hue: 150 },
  { f: 'pdf', desc: 'export.pdfDesc', hue: 350 },
  { f: 'html', desc: 'export.htmlDesc', hue: 25 },
  { f: 'csv', desc: 'export.csvDesc', hue: 195 },
  { f: 'json', desc: 'export.jsonDesc', hue: 265 },
];

interface Props {
  hosts: Host[];
  fields: InfoField[];
  meta?: ExportMeta;
  onSaved: (r: SaveResult) => void;
  onError: (e: unknown) => void;
}

export function ExportMenu({ hosts, fields, meta, onSaved, onError }: Props) {
  const { t, n, lang, meta: lm } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const run = async (f: ExportFormat) => {
    if (!meta) return;
    setBusy(f);
    try {
      const res = await exportScan(f, { t, n, lang, locale: lm.locale, rtl: !!lm.rtl, hosts, fields, meta, createdAt: new Date() });
      setOpen(false);
      if (res) onSaved(res);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="export" ref={root}>
      <button className={`ghost-btn export-btn ${open ? 'open' : ''}`} onClick={() => setOpen((o) => !o)} disabled={!hosts.length || !meta} aria-haspopup="menu" aria-expanded={open}>
        <Download size={15} /> {t('export.button')} <ChevronDown size={14} className="export-chev" />
      </button>
      {open && (
        <div className="export-pop" role="menu">
          <div className="export-head">
            <span className="eyebrow">{t('export.title')}</span>
            <span className="mono dim">{n(hosts.length)}</span>
          </div>
          {FORMATS.map(({ f, desc, hue }) => (
            <button key={f} role="menuitem" className="export-item" onClick={() => run(f)} disabled={!!busy}>
              <span className="fmt-badge" style={{ ['--h' as string]: hue }}>{busy === f ? <LoaderCircle size={15} className="spin" /> : f.toUpperCase()}</span>
              <span className="ei-text">
                <b>{formatLabel(t, f)}</b>
                <small>{t(desc)}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
