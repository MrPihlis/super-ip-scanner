import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, type Dict, type MsgKey } from './locales/en';
import { de } from './locales/de';
import { fr } from './locales/fr';
import { es } from './locales/es';
import { it } from './locales/it';
import { pt } from './locales/pt';
import { ptBR } from './locales/pt-BR';
import { nl } from './locales/nl';
import { pl } from './locales/pl';
import { ru } from './locales/ru';
import { tr } from './locales/tr';
import { ar } from './locales/ar';
import { fa } from './locales/fa';
import { zh } from './locales/zh';
import { ja } from './locales/ja';
import { ko } from './locales/ko';

export type Lang = 'en' | 'de' | 'fr' | 'es' | 'it' | 'pt' | 'pt-BR' | 'nl' | 'pl' | 'ru' | 'tr' | 'ar' | 'fa' | 'zh' | 'ja' | 'ko';

export interface LangMeta {
  code: Lang;
  /** Name in the language itself. */
  native: string;
  /** English name, shown as a secondary label. */
  english: string;
  /** Monogram for the selector badge, written in the language's own script. */
  glyph: string;
  /** Badge hue (deg). */
  hue: number;
  /** BCP-47 locale for numbers/dates (Latin digits everywhere to match the monospace UI). */
  locale: string;
  rtl?: boolean;
}

export const LANGS: LangMeta[] = [
  { code: 'en', native: 'English', english: 'English', glyph: 'En', hue: 200, locale: 'en-US' },
  { code: 'de', native: 'Deutsch', english: 'German', glyph: 'De', hue: 45, locale: 'de-DE' },
  { code: 'fr', native: 'Français', english: 'French', glyph: 'Fr', hue: 225, locale: 'fr-FR' },
  { code: 'es', native: 'Español', english: 'Spanish', glyph: 'Es', hue: 15, locale: 'es-ES' },
  { code: 'it', native: 'Italiano', english: 'Italian', glyph: 'It', hue: 140, locale: 'it-IT' },
  { code: 'pt', native: 'Português', english: 'Portuguese', glyph: 'Pt', hue: 120, locale: 'pt-PT' },
  { code: 'pt-BR', native: 'Português (Brasil)', english: 'Brazilian Portuguese', glyph: 'Br', hue: 85, locale: 'pt-BR' },
  { code: 'nl', native: 'Nederlands', english: 'Dutch', glyph: 'Nl', hue: 28, locale: 'nl-NL' },
  { code: 'pl', native: 'Polski', english: 'Polish', glyph: 'Pl', hue: 350, locale: 'pl-PL' },
  { code: 'ru', native: 'Русский', english: 'Russian', glyph: 'Ру', hue: 255, locale: 'ru-RU' },
  { code: 'tr', native: 'Türkçe', english: 'Turkish', glyph: 'Tr', hue: 0, locale: 'tr-TR' },
  { code: 'ar', native: 'العربية', english: 'Arabic', glyph: 'ع', hue: 160, locale: 'ar-u-nu-latn', rtl: true },
  { code: 'fa', native: 'فارسی', english: 'Persian', glyph: 'ف', hue: 175, locale: 'fa-u-nu-latn', rtl: true },
  { code: 'zh', native: '简体中文', english: 'Chinese (Simplified)', glyph: '中', hue: 5, locale: 'zh-CN' },
  { code: 'ja', native: '日本語', english: 'Japanese', glyph: 'あ', hue: 330, locale: 'ja-JP' },
  { code: 'ko', native: '한국어', english: 'Korean', glyph: '한', hue: 285, locale: 'ko-KR' },
];

const DICTS: Record<Lang, Dict> = { en, de, fr, es, it, pt, 'pt-BR': ptBR, nl, pl, ru, tr, ar, fa, zh, ja, ko };
const STORE = 'sip.lang';

function detect(): Lang {
  const saved = localStorage.getItem(STORE) as Lang | null;
  if (saved && saved in DICTS) return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    if (/^pt-br/i.test(l)) return 'pt-BR';
    const base = l.slice(0, 2).toLowerCase() as Lang;
    if (base in DICTS) return base;
  }
  return 'en';
}

export type TFunc = (key: MsgKey, params?: Record<string, string | number | undefined>) => string;

interface Ctx {
  lang: Lang;
  meta: LangMeta;
  setLang: (l: Lang) => void;
  t: TFunc;
  /** Formats a number with the current locale. */
  n: (v: number, digits?: number) => string;
}

const I18n = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detect);
  const meta = LANGS.find((l) => l.code === lang)!;

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = meta.rtl ? 'rtl' : 'ltr';
    localStorage.setItem(STORE, lang);
  }, [lang, meta.rtl]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    // soft cross-fade so the switch feels deliberate rather than jarring
    document.querySelector('.app')?.animate([{ opacity: 0.55, filter: 'blur(2px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' });
  }, []);

  const value = useMemo<Ctx>(() => {
    const dict = DICTS[lang];
    const nf = new Map<number, Intl.NumberFormat>();
    const n = (v: number, digits = 0) => {
      if (!nf.has(digits)) nf.set(digits, new Intl.NumberFormat(meta.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }));
      return nf.get(digits)!.format(v);
    };
    const t: TFunc = (key, params) => {
      let s: string = dict[key] ?? en[key] ?? key;
      if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v ?? ''));
      return s;
    };
    return { lang, meta, setLang, t, n };
  }, [lang, meta, setLang]);

  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}

export function useI18n() {
  const c = useContext(I18n);
  if (!c) throw new Error('I18nProvider missing');
  return c;
}

export type { MsgKey };
