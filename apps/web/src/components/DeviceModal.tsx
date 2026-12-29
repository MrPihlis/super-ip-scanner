import { useEffect, useState } from 'react';
import { Activity, Check, CheckCircle2, ChevronDown, Copy, EyeOff, FolderOpen, Globe, Lock, LockOpen, LoaderCircle, ScanSearch, TriangleAlert, X } from 'lucide-react';
import type { EngineInfo, Host } from '../api';
import { useI18n } from '../i18n';
import { evidenceText, fmtMs, kindLabel, KindIcon, osLabel, statusLabel, vendorLabel } from '../ui';
import { Confidence } from './DeviceTable';
import { PingPanel } from './PingPanel';
import { PortScanPanel } from './PortScanPanel';
import { desktop } from '../export/save';

type Tool = 'ping' | 'ports' | null;

export function DeviceModal({ host: h, info, onClose }: { host: Host; info: EngineInfo; onClose: () => void }) {
  const [smb, setSmb] = useState<{ busy?: boolean; ok?: boolean; text?: string }>({});
  const [web, setWeb] = useState<{ busy?: boolean; ok?: boolean; text?: string; choose?: boolean }>({});
  const openWeb = async (scheme: 'http' | 'https') => {
    try {
      await desktop!.openWeb(h.ip, scheme);
      setWeb({ ok: true, text: t('web.opened', { url: `${scheme}://${h.ip}` }) });
    } catch (e) {
      setWeb({ ok: false, text: t('web.failed', { msg: e instanceof Error ? e.message : String(e) }) });
    }
  };
  const checkWeb = async () => {
    setWeb({ busy: true });
    try {
      const { http, https } = await desktop!.probeWeb(h.ip);
      if (http && https) setWeb({ choose: true });
      else if (http || https) await openWeb(https ? 'https' : 'http');
      else setWeb({ ok: false, text: t('web.none', { ip: h.ip }) });
    } catch (e) {
      setWeb({ ok: false, text: t('web.failed', { msg: e instanceof Error ? e.message : String(e) }) });
    }
  };
  const { t } = useI18n();
  const [tool, setTool] = useState<Tool>(null);
  const [why, setWhy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.lang-pop')) return;
      // Escape closes the HTTP/HTTPS chooser first, then the device window.
      if (web.choose) setWeb({});
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, web.choose]);

  const kind = h.type?.value ?? 'unknown';
  const names = [
    h.names?.mdns && `mDNS: ${h.names.mdns}`,
    h.names?.netbios && `NetBIOS: ${h.names.netbios}${h.names.workgroup ? ` (${h.names.workgroup})` : ''}`,
    h.names?.dns && `DNS: ${h.names.dns}`,
  ].filter(Boolean) as string[];

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal device-modal" role="dialog" aria-modal="true" aria-label={t('table.details', { ip: h.ip })}>
        <div className="modal-scan-line" />
        <header className="dm-head">
          <div className={`dm-icon kind-${kind}`}>
            <KindIcon kind={kind} size={30} />
          </div>
          <div className="dm-title">
            <span className="eyebrow">{kindLabel(t, kind)}</span>
            <h2>{h.hostname ?? <span className="mono">{h.ip}</span>}</h2>
            <div className="dm-tags">
              <span className={`pill ${h.status}`}>
                {statusLabel(t, h)}
                {h.status === 'online' && <span className="mono">{fmtMs(h.latencyMs)}</span>}
              </span>
              {h.isGateway && <span className="tag gw">{t('tag.gateway')}</span>}
              {h.isSelf && <span className="tag self">{t('tag.self')}</span>}
              {h.macRandomized && (
                <span className="tag rand">
                  <EyeOff size={11} /> {t('tag.random')}
                </span>
              )}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={t('dm.close')}>
            <X size={18} />
          </button>
        </header>

        <div className="dm-body">
          <div className="dm-grid">
            <Field label={t('field.ip')} value={h.ip} mono copy />
            <Field label={t('field.mac')} value={h.mac?.toUpperCase()} mono copy sub={h.mac ? t(h.macRandomized ? 'dm.macRandom' : 'dm.macUniversal') : t('dm.macNone')} />
            <Field
              label={t('field.vendor')}
              value={vendorLabel(t, h)}
              sub={h.macRandomized ? (h.upnp?.manufacturer ? t('dm.vendorUpnp', { v: h.upnp.manufacturer }) : t('dm.vendorHidden')) : h.vendorFull !== h.vendor ? h.vendorFull : undefined}
              tone={h.macRandomized ? 'rand' : undefined}
            />
            <Field label={t('field.type')} value={h.type ? kindLabel(t, h.type.value) : undefined} conf={h.type?.confidence} />
            <Field label={t('field.os')} value={h.os ? osLabel(t, h.os.value) : undefined} conf={h.os?.confidence} />
            <Field label={t('field.hostname')} value={h.hostname} sub={names.length ? names.join(' · ') : undefined} />
            <Field
              label={t('dm.response')}
              value={h.status === 'online' ? fmtMs(h.latencyMs) : t('dm.noResponse')}
              sub={h.ttl ? `TTL ${h.ttl}` : h.status === 'arp-only' ? t('dm.arpOnly') : undefined}
              mono={h.status === 'online'}
            />
            {h.upnp && (h.upnp.friendlyName || h.upnp.modelName || h.upnp.server) && (
              <Field label="UPnP" value={h.upnp.friendlyName ?? h.upnp.modelName} sub={[h.upnp.manufacturer, h.upnp.modelName, h.upnp.server].filter(Boolean).join(' · ')} />
            )}
            {!!h.hintPorts?.length && <Field label={t('dm.fpPorts')} value={h.hintPorts.join(', ')} mono />}
          </div>

          {h.macRandomized && (
            <div className="callout rand">
              <EyeOff size={18} />
              <div>
                <b>{t('dm.randomTitle')}</b> {t('dm.randomText')}
              </div>
            </div>
          )}

          {h.type?.basis.length || h.os?.basis.length ? (
            <button className={`why ${why ? 'open' : ''}`} onClick={() => setWhy(!why)}>
              <ChevronDown size={14} /> {t('dm.evidence')}
            </button>
          ) : null}
          {why && (
            <div className="why-body">
              {h.type && (
                <div>
                  <span className="eyebrow">{t('field.type')}</span>
                  <ul>{h.type.basis.map((b, i) => <li key={i}>{evidenceText(t, b)}</li>)}</ul>
                </div>
              )}
              {h.os && (
                <div>
                  <span className="eyebrow">{t('field.os')}</span>
                  <ul>{h.os.basis.map((b, i) => <li key={i}>{evidenceText(t, b)}</li>)}</ul>
                </div>
              )}
            </div>
          )}

          <div className="dm-actions">
            <button className={`action ${tool === 'ping' ? 'on' : ''}`} onClick={() => setTool(tool === 'ping' ? null : 'ping')}>
              <span className="action-icon"><Activity size={20} /></span>
              <span>
                <b>{t('ping.title')}</b>
                <small>{t('ping.sub')}</small>
              </span>
            </button>
            <button className={`action ${tool === 'ports' ? 'on' : ''}`} onClick={() => setTool(tool === 'ports' ? null : 'ports')}>
              <span className="action-icon"><ScanSearch size={20} /></span>
              <span>
                <b>{t('ports.title')}</b>
                <small>{t('ports.sub')}</small>
              </span>
            </button>
            <button
              className="action"
              disabled={!desktop || smb.busy}
              title={desktop ? undefined : t('smb.desktopOnly')}
              onClick={async () => {
                setSmb({ busy: true });
                try {
                  const res = await desktop!.openShares(h.ip);
                  setSmb(
                    res.ok
                      ? { ok: true, text: t('smb.opened', { ip: h.ip }) }
                      : { ok: false, text: res.code === 'no-smb' ? t('smb.noSmb', { ip: h.ip }) : t('smb.failed', { msg: res.msg ?? '' }) },
                  );
                } catch (e) {
                  setSmb({ ok: false, text: t('smb.failed', { msg: e instanceof Error ? e.message : String(e) }) });
                }
              }}
            >
              <span className="action-icon">{smb.busy ? <LoaderCircle size={20} className="spin" /> : <FolderOpen size={20} />}</span>
              <span>
                <b>{t('smb.title')}</b>
                <small>{!desktop ? t('smb.desktopOnly') : info.platform === 'win32' ? t('smb.sub.win') : info.platform === 'darwin' ? t('smb.sub.mac') : t('smb.sub.linux')}</small>
              </span>
            </button>
            <button className={`action ${web.choose ? 'on' : ''}`} disabled={!desktop || web.busy} title={desktop ? undefined : t('smb.desktopOnly')} onClick={checkWeb}>
              <span className="action-icon">{web.busy ? <LoaderCircle size={20} className="spin" /> : <Globe size={20} />}</span>
              <span>
                <b>{t('web.title')}</b>
                <small>{desktop ? t('web.sub') : t('smb.desktopOnly')}</small>
              </span>
            </button>
          </div>
          {web.text && (
            <div className={`smb-note ${web.ok ? 'ok' : 'err'}`} role="status">
              {web.ok ? <CheckCircle2 size={16} /> : <TriangleAlert size={16} />} <span>{web.text}</span>
            </div>
          )}
          {smb.text && (
            <div className={`smb-note ${smb.ok ? 'ok' : 'err'}`} role="status">
              {smb.ok ? <CheckCircle2 size={16} /> : <TriangleAlert size={16} />} <span>{smb.text}</span>
            </div>
          )}

          {tool === 'ping' && <PingPanel ip={h.ip} />}
          {tool === 'ports' && <PortScanPanel ip={h.ip} info={info} />}
          {web.choose && (
            <div className="web-choice-layer" onClick={() => setWeb({})}>
              <div className="web-choice" role="dialog" aria-modal="true" aria-labelledby="web-choice-title" onClick={(e) => e.stopPropagation()}>
                <div className="wc-head">
                  <span className="action-icon"><Globe size={20} /></span>
                  <div>
                    <b id="web-choice-title">{t('web.chooseTitle')}</b>
                    <small>{t('web.chooseText', { ip: h.ip })}</small>
                  </div>
                  <button className="icon-btn" onClick={() => setWeb({})} aria-label={t('dm.close')}>
                    <X size={16} />
                  </button>
                </div>
                <button className="wc-opt secure" autoFocus onClick={() => openWeb('https')}>
                  <Lock size={18} />
                  <span>
                    <b>{t('web.https')}</b>
                    <small><span className="mono">https://{h.ip}</span> · {t('web.httpsNote')}</small>
                  </span>
                </button>
                <button className="wc-opt" onClick={() => openWeb('http')}>
                  <LockOpen size={18} />
                  <span>
                    <b>{t('web.http')}</b>
                    <small><span className="mono">http://{h.ip}</span> · {t('web.httpNote')}</small>
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, sub, mono, copy, conf, tone }: { label: string; value?: string; sub?: string; mono?: boolean; copy?: boolean; conf?: number; tone?: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <div className={`field ${tone ? `tone-${tone}` : ''}`}>
      <span className="eyebrow">{label}</span>
      <div className="field-value">
        {value ? <span className={mono ? 'mono' : undefined}>{value}</span> : <span className="dim">—</span>}
        {conf !== undefined && value && <Confidence v={conf} />}
        {copy && value && (
          <button
            className="copy"
            onClick={() => {
              void navigator.clipboard?.writeText(value);
              setDone(true);
              setTimeout(() => setDone(false), 1200);
            }}
            aria-label={t('dm.copy')}
            title={t('dm.copy')}
          >
            {done ? <Check size={13} /> : <Copy size={13} />}
          </button>
        )}
      </div>
      {sub && <div className="field-sub">{sub}</div>}
    </div>
  );
}
