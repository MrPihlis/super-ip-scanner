import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, Moon, Scale, Sun, TriangleAlert } from 'lucide-react';
import { api, subscribe, type EngineInfo, type ErrorInfo, type Host, type InfoField, type ScanPhase, type ScanSnapshot } from './api';
import { useI18n } from './i18n';
import { Brand } from './components/Brand';
import { LanguagePicker } from './components/LanguagePicker';
import { ScanPanel, defaultRange } from './components/ScanPanel';
import { StatsBar } from './components/StatsBar';
import { DeviceTable } from './components/DeviceTable';
import { DeviceModal } from './components/DeviceModal';
import { TermsModal } from './components/TermsModal';
import { SavedToast } from './components/Toast';
import type { SaveResult } from './export/save';
import { errorText, FIELD_ORDER } from './ui';
import { useTheme } from './theme';

interface ScanState {
  id: string;
  phase: ScanPhase;
  progress: { done: number; total: number };
  startedAt: number;
  finishedAt?: number;
  fields: InfoField[];
  range: string;
}

const PLATFORM: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
const FIELDS_KEY = 'sip.fields';

export default function App() {
  const { t, n } = useI18n();
  const { theme, toggle: toggleTheme } = useTheme();
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const [fatal, setFatal] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [range, setRange] = useState('');
  const [fields, setFieldsState] = useState<InfoField[]>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(FIELDS_KEY) ?? 'null');
      if (Array.isArray(s)) return s.filter((f) => FIELD_ORDER.includes(f));
    } catch {
      /* ignore */
    }
    return [...FIELD_ORDER];
  });
  const setFields = (f: InfoField[]) => {
    setFieldsState(f);
    localStorage.setItem(FIELDS_KEY, JSON.stringify(f));
  };
  const [hosts, setHosts] = useState<Record<string, Host>>({});
  const [scan, setScan] = useState<ScanState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const unsub = useRef<() => void>(undefined);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    api
      .info()
      .then((i) => {
        setInfo(i);
        setRange(defaultRange(i));
        if (!i.terms.accepted) setShowTerms(true);
      })
      .catch(setFatal);
    return () => unsub.current?.();
  }, []);

  const running = !!scan && !['done', 'cancelled', 'error'].includes(scan.phase);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [running]);

  const applySnapshot = (s: ScanSnapshot) => {
    setHosts(Object.fromEntries(s.hosts.map((h) => [h.ip, h])));
    setScan((sc) => sc && { ...sc, phase: s.phase, progress: s.progress, finishedAt: s.finishedAt });
    if (s.error) setError(s.error satisfies ErrorInfo);
  };

  const start = useCallback(async () => {
    if (!info) return;
    if (!info.terms.accepted) return setShowTerms(true);
    setError(null);
    unsub.current?.();
    try {
      const { id, total } = await api.startScan(range, fields);
      setHosts({});
      setScan({ id, phase: 'starting', progress: { done: 0, total }, startedAt: Date.now(), fields: [...fields], range });
      unsub.current = subscribe(
        `/api/scans/${id}/events`,
        {
          snapshot: applySnapshot,
          host: (h: Host) => setHosts((p) => ({ ...p, [h.ip]: h })),
          progress: (p: ScanState['progress']) => setScan((sc) => sc && { ...sc, progress: p }),
          phase: (d: { phase: ScanPhase; progress: ScanState['progress'] }) => setScan((sc) => sc && { ...sc, phase: d.phase, progress: d.progress }),
          done: applySnapshot,
        },
        setError,
      );
    } catch (e) {
      setError(e);
    }
  }, [info, range, fields]);

  const stop = () => scan && api.cancelScan(scan.id).catch(() => {});

  const list = useMemo(() => Object.values(hosts), [hosts]);
  const elapsed = scan ? (scan.finishedAt ?? (running ? now : scan.startedAt)) - scan.startedAt : 0;
  const selectedHost = selected ? hosts[selected] : undefined;
  const exportMeta = scan && info && !running ? { range: scan.range, startedAt: scan.startedAt, finishedAt: scan.finishedAt, durationMs: elapsed, info } : undefined;

  const topbar = (
    <header className="topbar">
      <Brand tagline={t('app.tagline')} />
      <div className="topbar-right">
        {info && (
          <span className="engine-pill" title={`${info.hostname} · OUI ${n(info.vendorDbEntries)}`}>
            <span className="live-dot" />
            <Cpu size={14} />
            {t('top.engine')} · {PLATFORM[info.platform] ?? info.platform} · v{info.version}
          </span>
        )}
        <LanguagePicker />
        <button
          className="icon-btn theme-btn"
          title={t(theme === 'dark' ? 'theme.light' : 'theme.dark')}
          aria-label={t(theme === 'dark' ? 'theme.light' : 'theme.dark')}
          onClick={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            toggleTheme({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
          }}
        >
          <span className="theme-icons" data-theme-icon={theme}>
            <Sun size={17} className="ti-sun" />
            <Moon size={17} className="ti-moon" />
          </span>
        </button>
        <button className="icon-btn" title={t('top.legal')} aria-label={t('top.legal')} onClick={() => setShowTerms(true)} disabled={!info}>
          <Scale size={17} />
        </button>
      </div>
    </header>
  );

  if (fatal != null)
    return (
      <div className="app">
        <div className="bg-grid" />
        {topbar}
        <div className="fatal modal">
          <TriangleAlert size={28} />
          <h2>{t('fatal.title')}</h2>
          <p className="muted">{errorText(t, fatal)}</p>
        </div>
      </div>
    );

  return (
    <div className="app">
      <div className="bg-grid" />
      <div className="bg-glow" />
      {topbar}

      <main className="content">
        {info ? (
          <ScanPanel info={info} range={range} setRange={setRange} fields={fields} setFields={setFields} running={running} onStart={start} onStop={stop} />
        ) : (
          <section className="panel scan-panel skeleton-panel" />
        )}
        <StatsBar hosts={list} phase={scan?.phase} progress={scan?.progress} elapsedMs={elapsed} running={running} />
        {error != null && (
          <div className="alert">
            <TriangleAlert size={16} /> {errorText(t, error)}
          </div>
        )}
        {saveError && (
          <div className="alert">
            <TriangleAlert size={16} /> {t('export.failed', { msg: saveError })}
          </div>
        )}
        <DeviceTable
          hosts={list}
          fields={scan?.fields ?? fields}
          running={running}
          enriching={running && scan?.phase === 'enrich'}
          hasScanned={!!scan}
          onOpen={setSelected}
          exportMeta={exportMeta}
          onSaved={(r) => (setSaveError(null), setSaved(r))}
          onSaveError={(e) => setSaveError(e instanceof Error ? e.message : String(e))}
        />
      </main>

      <footer className="footer">
        <span title="Mehmet (B1tPhant0m) Pıhlıs">Super IP Scanner © {new Date().getFullYear()}</span>
        <span className="dot-sep" />
        <span>{t('footer.notice')}</span>
        <span className="dot-sep" />
        <button className="link" onClick={() => setShowTerms(true)} disabled={!info}>{t('footer.link')}</button>
      </footer>

      {saved && <SavedToast result={saved} onClose={() => setSaved(null)} />}
      {selectedHost && info && <DeviceModal host={selectedHost} info={info} onClose={() => setSelected(null)} />}
      {showTerms && info && (
        <TermsModal
          info={info}
          onAccepted={(terms) => {
            setInfo({ ...info, terms });
            setShowTerms(false);
          }}
          onClose={() => setShowTerms(false)}
        />
      )}
    </div>
  );
}
