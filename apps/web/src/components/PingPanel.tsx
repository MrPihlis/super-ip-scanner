import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { subscribe } from '../api';
import { useI18n } from '../i18n';

interface Reply {
  seq: number;
  alive: boolean;
  timeMs?: number;
  ttl?: number;
}

export function PingPanel({ ip }: { ip: string }) {
  const { t, n } = useI18n();
  const [count, setCount] = useState(10);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [running, setRunning] = useState(false);
  const stop = useRef<() => void>(undefined);

  const start = (cnt = count) => {
    stop.current?.();
    setReplies([]);
    setRunning(true);
    stop.current = subscribe(`/api/ping?ip=${ip}&count=${cnt}`, {
      reply: (r: Reply) => setReplies((p) => [...p, r]),
      done: () => setRunning(false),
    }, () => setRunning(false));
  };
  useEffect(() => {
    start(10);
    return () => stop.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ip]);

  const ok = replies.filter((r) => r.alive && r.timeMs !== undefined).map((r) => r.timeMs!);
  const loss = replies.length ? Math.round(((replies.length - ok.length) / replies.length) * 100) : 0;
  const avg = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : undefined;
  const jitter = ok.length > 1 ? ok.slice(1).reduce((a, v, i) => a + Math.abs(v - ok[i]), 0) / (ok.length - 1) : undefined;
  const max = Math.max(5, ...ok);
  const f = (v?: number) => (v === undefined ? '—' : v < 1 ? '<1' : n(v, v < 10 ? 1 : 0));
  const slots = Math.max(count, replies.length);

  return (
    <div className="tool-panel">
      <div className="tool-head">
        <div>
          <span className="eyebrow">ICMP Echo · <span className="mono">{ip}</span></span>
          <h3>{t('ping.title')}</h3>
        </div>
        <div className="tool-controls">
          <div className="segmented small">
            {[4, 10, 30, 100].map((c) => (
              <button key={c} className={count === c ? 'on' : ''} onClick={() => setCount(c)} disabled={running}>
                {c}
              </button>
            ))}
          </div>
          {running ? (
            <button className="btn danger" onClick={() => (stop.current?.(), setRunning(false))}>
              <Square size={14} fill="currentColor" /> {t('ping.stop')}
            </button>
          ) : (
            <button className="btn primary" onClick={() => start()}>
              <Play size={14} fill="currentColor" className="flip-rtl" /> {t('ping.start')}
            </button>
          )}
        </div>
      </div>

      <div className="ping-chart" dir="ltr">
        {Array.from({ length: slots }, (_, i) => {
          const r = replies[i];
          const hgt = r?.alive && r.timeMs !== undefined ? Math.max(6, (r.timeMs / max) * 100) : 0;
          return (
            <div key={i} className={`pc-slot ${!r ? 'empty' : r.alive ? 'ok' : 'lost'}`} title={r ? (r.alive ? `#${r.seq}: ${r.timeMs} ms · TTL ${r.ttl}` : `#${r.seq}: ${t('ping.timeout')}`) : ''}>
              {r && r.alive && <div className="pc-bar" style={{ height: `${hgt}%` }} />}
              {r && !r.alive && <div className="pc-x">×</div>}
            </div>
          );
        })}
      </div>

      <div className="kpis">
        <Kpi label={t('ping.sent')} value={n(replies.length)} />
        <Kpi label={t('ping.received')} value={n(ok.length)} />
        <Kpi label={t('ping.loss')} value={`${n(loss)}%`} tone={loss > 0 ? 'bad' : 'good'} />
        <Kpi label={t('ping.min')} value={`${f(ok.length ? Math.min(...ok) : undefined)} ms`} />
        <Kpi label={t('ping.avg')} value={`${f(avg)} ms`} />
        <Kpi label={t('ping.max')} value={`${f(ok.length ? Math.max(...ok) : undefined)} ms`} />
        <Kpi label={t('ping.jitter')} value={`${f(jitter)} ms`} />
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className={`kpi ${tone ?? ''}`}>
      <span>{label}</span>
      <b className="mono">{value}</b>
    </div>
  );
}
