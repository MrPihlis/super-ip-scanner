import { Activity, EyeOff, Radar as RadarIcon, Timer, WifiOff } from 'lucide-react';
import type { Host, ScanPhase } from '../api';
import { useI18n } from '../i18n';

interface Props {
  hosts: Host[];
  phase?: ScanPhase;
  progress?: { done: number; total: number };
  elapsedMs: number;
  running: boolean;
}

export function StatsBar({ hosts, phase, progress, elapsedMs, running }: Props) {
  const { t, n } = useI18n();
  const online = hosts.filter((h) => h.status === 'online').length;
  const rand = hosts.filter((h) => h.macRandomized).length;
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : phase === 'done' ? 100 : 0;
  return (
    <section className="stats">
      <Stat icon={<RadarIcon size={18} />} label={t('stats.found')} value={n(hosts.length)} tone="accent" />
      <Stat icon={<Activity size={18} />} label={t('stats.online')} value={n(online)} tone="ok" />
      <Stat icon={<WifiOff size={18} />} label={t('stats.offline')} value={n(hosts.length - online)} tone="off" />
      <Stat icon={<EyeOff size={18} />} label={t('stats.random')} value={n(rand)} tone="rand" />
      <Stat icon={<Timer size={18} />} label={t('stats.elapsed')} value={t('stats.seconds', { n: n(elapsedMs / 1000, 1) })} tone="muted" />
      <div className={`stat progress-tile ${running ? 'running' : ''}`}>
        <div className="pt-head">
          <span className="eyebrow">{phase ? t(`phase.${phase}`) : t('stats.idle')}</span>
          <span className="mono">{progress ? `${n(progress.done)}/${n(progress.total)}` : '—'}</span>
        </div>
        <div className="bar">
          <div className="bar-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </section>
  );
}

function Stat({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: string }) {
  return (
    <div className={`stat tone-${tone}`}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-text">
        <div className="stat-value">{value}</div>
        <div className="stat-label" title={label}>{label}</div>
      </div>
    </div>
  );
}
