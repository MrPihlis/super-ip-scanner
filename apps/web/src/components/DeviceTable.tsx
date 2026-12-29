import { useCallback, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, EyeOff, MousePointerClick, Search, Shuffle } from 'lucide-react';
import type { Host, InfoField } from '../api';
import { useI18n } from '../i18n';
import { fieldLabel, fmtMs, ipNum, kindLabel, KindIcon, osLabel, statusLabel } from '../ui';
import { ExportMenu } from './ExportMenu';
import type { ExportMeta } from '../export/model';
import type { SaveResult } from '../export/save';
import { Radar } from './Brand';

type Col = 'ip' | 'mac' | InfoField;
type Filter = 'all' | 'online' | 'offline';

interface Props {
  hosts: Host[];
  fields: InfoField[];
  running: boolean;
  enriching: boolean;
  hasScanned: boolean;
  onOpen: (ip: string) => void;
  exportMeta?: ExportMeta;
  onSaved: (r: SaveResult) => void;
  onSaveError: (e: unknown) => void;
}

const ORDER: Col[] = ['ip', 'mac', 'hostname', 'vendor', 'type', 'os', 'status'];
// Starting column widths (px). Columns are resizable; a border double-click auto-fits to content.
const DEFAULT_W: Record<Col, number> = { ip: 232, mac: 168, hostname: 174, vendor: 210, type: 152, os: 182, status: 142 };
const MIN_W = 70;
const MAX_W = 560;
const clampW = (w: number) => Math.max(MIN_W, Math.min(MAX_W, Math.round(w)));

export function DeviceTable({ hosts, fields, running, enriching, hasScanned, onOpen, exportMeta, onSaved, onSaveError }: Props) {
  const { t, n } = useI18n();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<{ col: Col; dir: 1 | -1 }>({ col: 'ip', dir: 1 });
  const cols = ORDER.filter((c) => c === 'ip' || c === 'mac' || fields.includes(c));

  // Resizable columns (Excel-like): drag a header border to resize, double-click it to auto-fit.
  const tableRef = useRef<HTMLTableElement>(null);
  const [widths, setWidths] = useState<Record<string, number>>(() => ({ ...DEFAULT_W }));
  const drag = useRef<{ col: Col; x: number; w: number; rtl: boolean } | null>(null);

  const onMove = useCallback((e: MouseEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) * (d.rtl ? -1 : 1);
    setWidths((p) => ({ ...p, [d.col]: clampW(d.w + dx) }));
  }, []);
  const onUp = useCallback(() => {
    drag.current = null;
    document.body.classList.remove('col-resizing');
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  }, [onMove]);
  const startResize = (c: Col) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).closest('th');
    if (!th) return;
    drag.current = { col: c, x: e.clientX, w: th.getBoundingClientRect().width, rtl: document.dir === 'rtl' };
    document.body.classList.add('col-resizing');
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  // Measure the widest content in a column (header + every cell) and snap the column to it.
  const autofit = (c: Col) => {
    const table = tableRef.current;
    const idx = cols.indexOf(c);
    if (!table || idx < 0) return;
    const th = table.querySelector<HTMLElement>(`thead th:nth-child(${idx + 1})`);
    let max = th ? th.scrollWidth + 22 : 0; // header text + room for the sort arrow
    table.querySelectorAll<HTMLElement>(`tbody td:nth-child(${idx + 1})`).forEach((td) => {
      let inner = 0;
      td.querySelectorAll<HTMLElement>(':scope > *').forEach((el) => {
        inner = Math.max(inner, el.scrollWidth);
      });
      if (!inner) inner = td.scrollWidth - 28;
      max = Math.max(max, inner + 30); // + cell padding (28) + buffer
    });
    setWidths((p) => ({ ...p, [c]: clampW(max) }));
  };
  const total = useMemo(() => cols.reduce((s, c) => s + (widths[c] ?? DEFAULT_W[c]), 0) + 44, [cols, widths]);

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const list = hosts.filter((h) => {
      if (filter === 'online' && h.status !== 'online') return false;
      if (filter === 'offline' && h.status === 'online') return false;
      if (!needle) return true;
      return [h.ip, h.mac, h.hostname, h.vendor, h.os && osLabel(t, h.os.value), h.type && kindLabel(t, h.type.value)]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase().includes(needle));
    });
    const key = (h: Host): string | number => {
      switch (sort.col) {
        case 'ip': return ipNum(h.ip);
        case 'mac': return h.mac ?? '~';
        case 'hostname': return (h.hostname ?? '~').toLowerCase();
        case 'vendor': return (h.macRandomized ? '~0' : h.vendor ?? '~').toLowerCase();
        case 'type': return h.type ? kindLabel(t, h.type.value) : '~';
        case 'os': return h.os ? osLabel(t, h.os.value) : '~';
        case 'status': return h.status === 'online' ? (h.latencyMs ?? 9999) : 99999;
      }
    };
    return list.sort((a, b) => {
      const x = key(a), y = key(b);
      return (typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [hosts, q, filter, sort, t]);

  const pending = (h: Host, has: unknown) => enriching && !has && h.status === 'online';

  return (
    <section className="panel table-panel">
      <div className="table-toolbar">
        <label className="search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('table.search')} />
        </label>
        <div className="segmented" role="tablist">
          {(['all', 'online', 'offline'] as Filter[]).map((k) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)} role="tab" aria-selected={filter === k}>
              {t(`table.${k}`)}
            </button>
          ))}
        </div>
        <ExportMenu hosts={rows} fields={fields} meta={exportMeta} onSaved={onSaved} onError={onSaveError} />
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          <Radar active={running} size={170} />
          <h3>{running ? t('table.emptyScanning') : hasScanned ? t('table.emptyNone') : t('table.emptyReady')}</h3>
          <p>{running ? t('table.emptyScanningText') : t('table.emptyReadyText')}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="devices" ref={tableRef} style={{ width: total, minWidth: '100%' }}>
            <colgroup>
              {cols.map((c) => (
                <col key={c} style={{ width: widths[c] ?? DEFAULT_W[c] }} />
              ))}
              <col style={{ width: 44 }} />
            </colgroup>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c} onClick={() => setSort((s) => ({ col: c, dir: s.col === c ? ((-s.dir) as 1 | -1) : 1 }))} className={sort.col === c ? 'sorted' : ''} aria-sort={sort.col === c ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <span className="th-label">{fieldLabel(t, c)}</span>
                    {sort.col === c && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    <span
                      className="col-resize"
                      title={t('table.resize')}
                      onMouseDown={startResize(c)}
                      onDoubleClick={() => autofit(c)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </th>
                ))}
                <th aria-hidden />
              </tr>
            </thead>
            <tbody>
              {rows.map((h, i) => (
                <tr
                  key={h.ip}
                  tabIndex={0}
                  style={{ ['--i' as string]: Math.min(i, 30) }}
                  className={`${h.status} ${h.isSelf ? 'self' : ''}`}
                  onDoubleClick={() => onOpen(h.ip)}
                  onKeyDown={(e) => e.key === 'Enter' && onOpen(h.ip)}
                >
                  {cols.map((c) => (
                    <td key={c} className={`col-${c}`}>
                      {c === 'ip' && (
                        <span className="cell-ip">
                          <span className={`status-dot ${h.status}`} />
                          <span className="mono">{h.ip}</span>
                          {h.isGateway && <span className="tag gw">{t('tag.gateway')}</span>}
                          {h.isSelf && <span className="tag self">{t('tag.self')}</span>}
                        </span>
                      )}
                      {c === 'mac' &&
                        (h.mac ? (
                          <span className="cell-mac">
                            <span className="mono">{h.mac.toUpperCase()}</span>
                            {h.macRandomized && (
                              <span className="tag rand" title={t('vendor.random')}>
                                <Shuffle size={11} />
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="dim">—</span>
                        ))}
                      {c === 'hostname' && (h.hostname ? <span className="cell-strong">{h.hostname}</span> : pending(h, h.hostname) ? <Skel /> : <span className="dim">—</span>)}
                      {c === 'vendor' &&
                        (h.macRandomized ? (
                          <span className="vendor-rand">
                            <EyeOff size={13} /> {t('vendor.random')} <em>{t('vendor.private')}</em>
                          </span>
                        ) : h.vendorSource === 'virtual' ? (
                          <span className="vendor-virtual">{t('vendor.virtual')} · {h.vendor}</span>
                        ) : h.vendor ? (
                          <span title={h.vendorFull}>{h.vendor}</span>
                        ) : (
                          <span className="dim">{h.mac ? t('vendor.unknown') : '—'}</span>
                        ))}
                      {c === 'type' &&
                        (h.type ? (
                          <span className={`kind kind-${h.type.value}`}>
                            <KindIcon kind={h.type.value} size={15} />
                            {kindLabel(t, h.type.value)}
                          </span>
                        ) : pending(h, h.type) ? <Skel /> : <span className="dim">—</span>)}
                      {c === 'os' &&
                        (h.os ? (
                          <span className="cell-os">
                            {osLabel(t, h.os.value)}
                            <Confidence v={h.os.confidence} />
                          </span>
                        ) : pending(h, h.os) ? <Skel /> : <span className="dim">—</span>)}
                      {c === 'status' && (
                        <span className={`pill ${h.status}`}>
                          {statusLabel(t, h)}
                          {h.status === 'online' && <span className="mono">{fmtMs(h.latencyMs)}</span>}
                        </span>
                      )}
                    </td>
                  ))}
                  <td className="row-open">
                    <button className="row-open-btn" onClick={(e) => (e.stopPropagation(), onOpen(h.ip))} aria-label={t('table.details', { ip: h.ip })}>
                      <ChevronRight size={16} className="flip-rtl" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="table-foot">
        <MousePointerClick size={14} />
        {t('table.hint')}
        <span className="spacer" />
        <span className="mono dim">{n(rows.length)} / {n(hosts.length)}</span>
      </div>
    </section>
  );
}

const Skel = () => <span className="skel" />;

export function Confidence({ v }: { v: number }) {
  const { t } = useI18n();
  const level = v >= 70 ? 'high' : v >= 40 ? 'mid' : 'low';
  return (
    <span className={`conf conf-${level}`} title={t('confidence', { n: v })}>
      <i /><i /><i />
    </span>
  );
}
