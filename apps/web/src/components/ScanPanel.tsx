import { Check, Crosshair, Lock, Plus, Square, Zap } from 'lucide-react';
import type { EngineInfo, InfoField, NetInterface } from '../api';
import { useI18n } from '../i18n';
import { FIELD_ORDER, fieldLabel } from '../ui';

export function scanCidr(i: NetInterface) {
  if (i.prefix >= 24) return i.cidr;
  return i.address.split('.').slice(0, 3).join('.') + '.0/24';
}

export function defaultRange(info: EngineInfo) {
  const sameNet = (i: NetInterface, ip?: string) => !!ip && ip.split('.').slice(0, 3).join('.') === i.address.split('.').slice(0, 3).join('.');
  const ifs = info.interfaces;
  const best = ifs.find((i) => !i.virtual && sameNet(i, info.gateway)) ?? ifs.find((i) => !i.virtual) ?? ifs[0];
  return best ? scanCidr(best) : '192.168.1.0/24';
}

interface Props {
  info: EngineInfo;
  range: string;
  setRange: (r: string) => void;
  fields: InfoField[];
  setFields: (f: InfoField[]) => void;
  running: boolean;
  onStart: () => void;
  onStop: () => void;
}

export function ScanPanel({ info, range, setRange, fields, setFields, running, onStart, onStop }: Props) {
  const { t } = useI18n();
  const toggle = (f: InfoField) => setFields(fields.includes(f) ? fields.filter((x) => x !== f) : [...fields, f]);
  return (
    <section className="panel scan-panel">
      <div className="sp-block sp-target">
        <span className="eyebrow">{t('scan.target')}</span>
        <label className="target-input">
          <Crosshair size={18} />
          <input
            value={range}
            onChange={(e) => setRange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !running && onStart()}
            spellCheck={false}
            dir="ltr"
            placeholder="192.168.1.0/24  ·  192.168.1.10-80"
            disabled={running}
            aria-label={t('scan.rangeLabel')}
          />
        </label>
        <div className="iface-chips">
          {info.interfaces.map((i) => {
            const c = scanCidr(i);
            return (
              <button key={i.name + i.address} className={`chip iface ${range === c ? 'on' : ''}`} onClick={() => setRange(c)} disabled={running} title={`${i.address} / ${i.netmask}`}>
                <span className="chip-dot" />
                {i.name}
                <span className="mono dim">{c}</span>
                {i.virtual && <span className="mini-tag">{t('scan.virtual')}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="sp-block sp-fields">
        <span className="eyebrow">{t('scan.collect')}</span>
        <div className="field-chips">
          <span className="chip locked" title={t('scan.always')}>
            <Lock size={13} /> {fieldLabel(t, 'ip')}
          </span>
          <span className="chip locked" title={t('scan.always')}>
            <Lock size={13} /> {fieldLabel(t, 'mac')}
          </span>
          {FIELD_ORDER.map((f) => {
            const on = fields.includes(f);
            return (
              <button key={f} className={`chip toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(f)} disabled={running}>
                {on ? <Check size={14} /> : <Plus size={14} />}
                {fieldLabel(t, f)}
              </button>
            );
          })}
        </div>
        <p className="hint">{t('scan.hint')}</p>
      </div>

      <div className="sp-action">
        {running ? (
          <button className="btn-scan stop" onClick={onStop}>
            <Square size={18} fill="currentColor" /> {t('scan.stop')}
          </button>
        ) : (
          <button className="btn-scan" onClick={onStart} disabled={!range.trim()}>
            <span className="btn-scan-shine" />
            <Zap size={19} fill="currentColor" /> {t('scan.start')}
          </button>
        )}
      </div>
    </section>
  );
}
