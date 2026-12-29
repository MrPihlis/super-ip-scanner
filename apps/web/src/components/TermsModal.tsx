import { useEffect, useState } from 'react';
import { FileText, ScrollText, ShieldCheck, X } from 'lucide-react';
import { api, type EngineInfo } from '../api';
import { useI18n, type MsgKey } from '../i18n';
import { errorText } from '../ui';

interface Props {
  info: EngineInfo;
  onAccepted: (t: EngineInfo['terms']) => void;
  onClose: () => void;
}

const ITEMS = [1, 2, 3, 4, 5, 6, 7] as const;

export function TermsModal({ info, onAccepted, onClose }: Props) {
  const { t, n, lang, meta } = useI18n();
  const [tab, setTab] = useState<'terms' | 'audit'>('terms');
  const [agree, setAgree] = useState(false);
  const [audit, setAudit] = useState<Record<string, unknown>[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const accepted = info.terms.accepted;

  useEffect(() => {
    if (tab === 'audit') api.audit().then(setAudit).catch(setError);
  }, [tab]);
  useEffect(() => {
    if (!accepted) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.lang-pop') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [accepted, onClose]);

  const accept = async () => {
    try {
      onAccepted(await api.acceptTerms(info.terms.version, lang));
    } catch (e) {
      setError(e);
    }
  };
  const date = (s: string) => new Date(s).toLocaleString(meta.locale);

  return (
    <div className="backdrop">
      <div className="modal terms-modal" role="dialog" aria-modal="true" aria-label={t('terms.title')}>
        <header className="tm-head">
          <ShieldCheck size={22} />
          <div>
            <span className="eyebrow">{t('terms.version', { v: info.terms.version })}</span>
            <h2>{t('terms.title')}</h2>
          </div>
          {accepted && (
            <button className="icon-btn" onClick={onClose} aria-label={t('dm.close')}>
              <X size={18} />
            </button>
          )}
        </header>
        {accepted && (
          <div className="segmented tabs">
            <button className={tab === 'terms' ? 'on' : ''} onClick={() => setTab('terms')}><FileText size={14} /> {t('terms.tabTerms')}</button>
            <button className={tab === 'audit' ? 'on' : ''} onClick={() => setTab('audit')}><ScrollText size={14} /> {t('terms.tabAudit')}</button>
          </div>
        )}
        {tab === 'terms' ? (
          <div className="terms-body">
            <p>{t('terms.intro')}</p>
            <ol>
              {ITEMS.map((i) => (
                <li key={i}>
                  <b>{t(`terms.t${i}` as MsgKey)}</b> {t(`terms.b${i}` as MsgKey, { c: n(info.limits.concurrency), r: n(info.limits.rate) })}
                </li>
              ))}
            </ol>
            <p className="fine">{t('terms.note')}</p>
            {!accepted && (
              <>
                <label className="check">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  <span className="box" />
                  <span>{t('terms.agree')}</span>
                </label>
                {error != null && <div className="alert">{errorText(t, error)}</div>}
                <div className="tm-foot">
                  <button className="btn primary" disabled={!agree} onClick={accept}>
                    {t('terms.accept')}
                  </button>
                </div>
              </>
            )}
            {accepted && info.terms.acceptedAt && <p className="fine">{t('terms.acceptedAt', { d: date(info.terms.acceptedAt) })}</p>}
          </div>
        ) : (
          <div className="audit-body">
            {error != null && <div className="alert">{errorText(t, error)}</div>}
            {!audit ? (
              <div className="dim center pad">{t('audit.loading')}</div>
            ) : audit.length === 0 ? (
              <div className="dim center pad">{t('audit.empty')}</div>
            ) : (
              <table className="audit">
                <thead>
                  <tr><th>{t('audit.time')}</th><th>{t('audit.action')}</th><th>{t('audit.details')}</th></tr>
                </thead>
                <tbody>
                  {audit.map((e, i) => {
                    const { ts, action, user: _u, host: _h, statement: _s, ...rest } = e as Record<string, unknown>;
                    return (
                      <tr key={i}>
                        <td className="mono">{date(String(ts))}</td>
                        <td><span className="chip-s">{String(action)}</span></td>
                        <td className="mono dim" dir="ltr">{Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(',') : String(v)}`).join('  ')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
