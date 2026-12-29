import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Lock, ScanSearch, ShieldCheck, Square, TriangleAlert } from 'lucide-react';
import { api, subscribe, type EngineInfo, type PortPreset, type PortScanSnapshot, type ServiceInfo } from '../api';
import { useI18n } from '../i18n';
import { errorText } from '../ui';

type Stage = 'consent' | 'running' | 'done' | 'cancelled';
const PRESETS: PortPreset[] = ['quick', 'standard', 'full'];

export function PortScanPanel({ ip, info }: { ip: string; info: EngineInfo }) {
  const { t, n, lang } = useI18n();
  const [stage, setStage] = useState<Stage>('consent');
  const [agree, setAgree] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [preset, setPreset] = useState<PortPreset>('quick');
  const [fullOk, setFullOk] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, closed: 0, filtered: 0 });
  const [open, setOpen] = useState<ServiceInfo[]>([]);
  const unsub = useRef<() => void>(undefined);
  useEffect(() => () => unsub.current?.(), []);

  const start = async () => {
    setError(null);
    try {
      // The statement is recorded verbatim, in the language the user actually read.
      const { consentId } = await api.consent(ip, t('ports.statement'), lang, purpose || undefined);
      const { id, total } = await api.startPortScan(ip, preset, consentId, preset === 'full' && fullOk);
      setJobId(id);
      setOpen([]);
      setProgress({ done: 0, total, closed: 0, filtered: 0 });
      setStage('running');
      unsub.current = subscribe(`/api/portscans/${id}/events`, {
        snapshot: (s: PortScanSnapshot) => {
          setOpen(s.open);
          setProgress({ ...s.progress, closed: s.closed, filtered: s.filtered });
        },
        port: (p: ServiceInfo) => setOpen((o) => [...o.filter((x) => x.port !== p.port), p].sort((a, b) => a.port - b.port)),
        progress: (p: typeof progress) => setProgress(p),
        done: (s: PortScanSnapshot) => {
          setOpen(s.open);
          setProgress({ ...s.progress, closed: s.closed, filtered: s.filtered });
          setStage(s.status === 'cancelled' ? 'cancelled' : 'done');
        },
      }, setError);
    } catch (e) {
      setError(e);
    }
  };

  const pct = progress.total ? (progress.done / progress.total) * 100 : 0;
  const head = (title: string) => (
    <div>
      <span className="eyebrow">TCP Connect · <span className="mono">{ip}</span></span>
      <h3>{title}</h3>
    </div>
  );

  if (stage === 'consent') {
    return (
      <div className="tool-panel">
        <div className="tool-head">{head(t('ports.title'))}</div>
        <div className="consent">
          <div className="consent-head">
            <ShieldCheck size={22} />
            <div>
              <b>{t('ports.authTitle')}</b>
              <p>{t('ports.authText')}</p>
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span className="box" />
            <span>{t('ports.statement')}</span>
          </label>
          <input className="text-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={t('ports.purpose')} maxLength={200} />

          <div className="presets">
            {PRESETS.map((k) => (
              <button key={k} className={`preset ${preset === k ? 'on' : ''}`} onClick={() => setPreset(k)}>
                <b>{t(`ports.${k}`)}</b>
                <span>{t(`ports.${k}Desc`)}</span>
                <span className="mono">{t('ports.count', { n: n(info.presets[k].count) })}</span>
              </button>
            ))}
          </div>
          {preset === 'full' && (
            <label className="check warn">
              <input type="checkbox" checked={fullOk} onChange={(e) => setFullOk(e.target.checked)} />
              <span className="box" />
              <span>
                <TriangleAlert size={14} /> {t('ports.fullWarn')}
              </span>
            </label>
          )}
          {error != null && <div className="alert">{errorText(t, error)}</div>}
          <div className="consent-foot">
            <span className="fine">
              <Lock size={12} /> {t('ports.fine', { c: info.limits.concurrency })}
            </span>
            <button className="btn primary" disabled={!agree || (preset === 'full' && !fullOk)} onClick={start}>
              <ScanSearch size={15} /> {t('ports.start')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="tool-panel">
      <div className="tool-head">
        {head(stage === 'running' ? t('ports.scanning') : stage === 'cancelled' ? t('ports.cancelled') : t('ports.done'))}
        <div className="tool-controls">
          {stage === 'running' ? (
            <button className="btn danger" onClick={() => jobId && api.cancelPortScan(jobId)}>
              <Square size={14} fill="currentColor" /> {t('scan.stop')}
            </button>
          ) : (
            <button className="btn" onClick={() => (setStage('consent'), setAgree(false), setFullOk(false))}>
              {t('ports.new')}
            </button>
          )}
        </div>
      </div>
      <div className="bar big">
        <div className={`bar-fill ${stage === 'running' ? 'live' : ''}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="kpis">
        <div className="kpi good"><span>{t('ports.open')}</span><b className="mono">{n(open.length)}</b></div>
        <div className="kpi"><span>{t('ports.closed')}</span><b className="mono">{n(progress.closed)}</b></div>
        <div className="kpi"><span>{t('ports.filtered')}</span><b className="mono">{n(progress.filtered)}</b></div>
        <div className="kpi"><span>{t('ports.progress')}</span><b className="mono">{n(progress.done)}/{n(progress.total)}</b></div>
      </div>
      {error != null && <div className="alert">{errorText(t, error)}</div>}
      <div className="ports">
        {open.length === 0 && <div className="dim center pad">{stage === 'running' ? t('ports.searching') : t('ports.none')}</div>}
        {open.map((p) => {
          const web = p.http ? `${p.tls || p.service === 'https' ? 'https' : 'http'}://${ip}:${p.port}/` : undefined;
          const expired = p.tls?.validTo && new Date(p.tls.validTo) < new Date();
          return (
            <div className="port-row" key={p.port}>
              <div className="port-num mono" dir="ltr">{p.port}<small>/tcp</small></div>
              <div className="port-main">
                <div className="port-svc">
                  <b className="mono">{p.service}</b>
                  {p.product && <span className="chip-s">{p.product}</span>}
                  {p.http?.status && <span className="chip-s mono">HTTP {p.http.status}</span>}
                  {p.tls?.protocol && <span className="chip-s mono">{p.tls.protocol}</span>}
                </div>
                {p.http?.title && <div className="port-detail">“{p.http.title}”</div>}
                {p.tls && (
                  <div className="port-detail">
                    {t('ports.cert')}: <span className="mono">{p.tls.subject ?? '?'}</span> · {t('ports.issuer')}: <span className="mono">{p.tls.issuer ?? '?'}</span>
                    {p.tls.validTo && <> · {t('ports.expires')}: <span className="mono">{new Date(p.tls.validTo).toLocaleDateString(lang)}</span></>}
                    {expired && <span className="expired"> {t('ports.expired')}</span>}
                  </div>
                )}
                {p.banner && <div className="port-banner mono" dir="ltr">{p.banner}</div>}
              </div>
              {web && (
                <a className="icon-btn" href={web} target="_blank" rel="noreferrer noopener" title={t('ports.openBrowser')}>
                  <ExternalLink size={15} />
                </a>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
