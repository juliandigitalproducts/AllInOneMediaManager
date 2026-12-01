// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Minimal, dependency-free i18n with English fallback and RTL support. */
import en from './en.json';
import de from './de.json';
import es from './es.json';
import fr from './fr.json';
import pt from './pt.json';
import zh from './zh.json';
import ar from './ar.json';

export const LANGUAGES = {
  de: 'Deutsch',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  pt: 'Português',
  zh: '中文',
  ar: 'العربية',
} as const;
export type Lang = keyof typeof LANGUAGES;

const DICTS: Record<Lang, Record<string, unknown>> = { en, de, es, fr, pt, zh, ar };
const RTL: Lang[] = ['ar'];

function lookup(dict: Record<string, unknown>, key: string): string | undefined {
  const v = key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), dict);
  return typeof v === 'string' ? v : undefined;
}

export function resolveLang(setting: string): Lang {
  if (setting && setting !== 'auto' && setting in DICTS) return setting as Lang;
  const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return (nav in DICTS ? nav : 'en') as Lang;
}

class I18n {
  lang = $state<Lang>('en');

  setLang(setting: string) {
    this.lang = resolveLang(setting);
    document.documentElement.lang = this.lang;
    document.documentElement.dir = RTL.includes(this.lang) ? 'rtl' : 'ltr';
  }

  /**
   * A numeric `n` parameter picks the plural form: `key_one` etc. (Intl.PluralRules) when the language has it, else
   * `key` (the "other" form).
   */
  t = (key: string, params?: Record<string, string | number>): string => {
    const form = typeof params?.n === 'number' ? `${key}_${new Intl.PluralRules(this.lang).select(params.n)}` : null;
    let s =
      (form && lookup(DICTS[this.lang], form)) ??
      lookup(DICTS[this.lang], key) ??
      (form && lookup(DICTS.en, form)) ??
      lookup(DICTS.en, key) ??
      key;
    if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };

  has = (key: string) => lookup(DICTS[this.lang], key) !== undefined || lookup(DICTS.en, key) !== undefined;

  number = (n: number, digits = 0) => new Intl.NumberFormat(this.lang, { maximumFractionDigits: digits }).format(n);

  bytes = (n: number) => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let v = Math.abs(n);
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return `${n < 0 ? '−' : ''}${this.number(v, i ? 1 : 0)} ${units[i]}`;
  };

  date = (unix?: number) => (unix ? new Intl.DateTimeFormat(this.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(unix * 1000) : '–');
  /** Capture dates are the camera's wall clock stored as UTC (like EXIF) – shown without time-zone shift. */
  takenDate = (unix?: number) => (unix ? new Intl.DateTimeFormat(this.lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(unix * 1000) : '–');

  duration = (s?: number) => {
    if (s == null) return '–';
    const m = Math.floor(s / 60);
    const sec = Math.round(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };
}

export const i18n = new I18n();
export const t = i18n.t;
