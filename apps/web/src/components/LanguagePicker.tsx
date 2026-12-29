import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { LANGS, useI18n, type LangMeta } from '../i18n';

function Badge({ meta, small }: { meta: LangMeta; small?: boolean }) {
  return (
    <span className={`lang-badge ${small ? 'sm' : ''}`} style={{ '--h': meta.hue } as CSSProperties} lang={meta.code} aria-hidden>
      {meta.glyph}
    </span>
  );
}

/** Always-visible language combobox in the title bar; switching is instant (no reload). */
export function LanguagePicker() {
  const { lang, meta, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => LANGS.findIndex((l) => l.code === lang));
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setActive(LANGS.findIndex((l) => l.code === lang));
    requestAnimationFrame(() => list.current?.focus());
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open, lang]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (i: number) => {
    setLang(LANGS[i].code);
    setOpen(false);
    root.current?.querySelector<HTMLButtonElement>('.lang-btn')?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    const cols = 2;
    const rtl = document.documentElement.dir === 'rtl';
    const moves: Record<string, number> = { ArrowDown: cols, ArrowUp: -cols, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
    if (e.key in moves) {
      e.preventDefault();
      setActive((a) => Math.min(LANGS.length - 1, Math.max(0, a + moves[e.key])));
    } else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(LANGS.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false);
  };

  return (
    <div className="lang" ref={root}>
      <button
        className={`lang-btn ${open ? 'open' : ''}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('lang.label')}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => (e.key === 'ArrowDown' ? (e.preventDefault(), setOpen(true)) : undefined)}
      >
        <Languages size={15} className="lang-ico" />
        <Badge meta={meta} small />
        <span className="lang-native">{meta.native}</span>
        <ChevronDown size={14} className="lang-chev" />
      </button>
      {open && (
        <div className="lang-pop">
          <div className="lang-pop-head">
            <span className="eyebrow">{t('lang.label')}</span>
            <span className="mono dim">{LANGS.length}</span>
          </div>
          <div
            className="lang-grid"
            role="listbox"
            ref={list}
            tabIndex={-1}
            aria-label={t('lang.label')}
            aria-activedescendant={`lang-opt-${active}`}
            onKeyDown={onKey}
          >
            {LANGS.map((l, i) => (
              <div
                key={l.code}
                id={`lang-opt-${i}`}
                data-i={i}
                role="option"
                aria-selected={l.code === lang}
                className={`lang-opt ${l.code === lang ? 'on' : ''} ${i === active ? 'active' : ''}`}
                style={{ '--d': `${i * 14}ms` } as CSSProperties}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(i)}
              >
                <Badge meta={l} />
                <span className="lo-text">
                  <b lang={l.code} dir={l.rtl ? "rtl" : "ltr"}>{l.native}</b>
                  <small>{l.english}</small>
                </span>
                {l.code === lang && <Check size={15} className="lo-check" />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
