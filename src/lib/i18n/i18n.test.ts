// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_DEFS, PERMISSIONS } from '../settings/schema';
import { TOURS } from '../tour/steps';
import en from './en.json';
import de from './de.json';
import es from './es.json';
import fr from './fr.json';
import pt from './pt.json';
import zh from './zh.json';
import ar from './ar.json';

function flatten(o: any, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') Object.assign(out, flatten(v, key));
    else out[key] = String(v);
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.(svelte|ts)$/.test(f) && !f.endsWith('.test.ts') && f !== 'schema.ts' ? [p] : [];
  });
}

const EN = flatten(en);
const PLURAL = /_(zero|one|two|few|many)$/;

function requiredKeys(): string[] {
  const keys = new Set<string>();
  for (const d of ALL_DEFS) {
    keys.add(`set.${d.id}.label`);
    keys.add(`set.${d.id}.help`);
    for (const o of d.options ?? []) keys.add(o.label ?? `opt.${o.value}`);
  }
  for (const p of PERMISSIONS) keys.add(`perm.${p}.label`).add(`perm.${p}.help`);
  for (const [page, steps] of Object.entries(TOURS)) for (const s of steps) keys.add(`tour.${page}.${s}.title`).add(`tour.${page}.${s}.text`);
  for (const tool of ['duplicates', 'sort', 'persons', 'intro', 'montage', 'maintenance', 'quality', 'rename', 'privacy', 'storage', 'library', 'bgremove', 'upscale', 'img2video', 'editor', 'cover'])
    for (const k of ['title', 'short', 'how']) keys.add(`tools.${tool}.${k}`);
  // literal keys used in source
  const root = join(__dirname, '..', '..');
  for (const f of sourceFiles(root)) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g)) keys.add(m[1]);
    for (const m of src.matchAll(/\bt\(\s*`([a-zA-Z0-9_.-]+)`/g)) keys.add(m[1]);
  }
  return [...keys];
}

describe('i18n', () => {
  it('English contains every key the app uses', () => {
    const missing = requiredKeys().filter((k) => !(k in EN));
    expect(missing).toEqual([]);
  });

  for (const [lang, dict] of Object.entries({ de, es, fr, pt, zh, ar })) {
    it(`${lang} is complete and has no extra keys`, () => {
      // Plural forms (key_one, key_few …) depend on the language; only their base key is required.
      const d = flatten(dict);
      const plural = (k: string) => PLURAL.test(k);
      expect(Object.keys(EN).filter((k) => !plural(k) && !(k in d))).toEqual([]);
      expect(Object.keys(d).filter((k) => !(k in EN) && !(plural(k) && k.replace(PLURAL, '') in EN))).toEqual([]);
    });
    it(`${lang} keeps all {placeholders}`, () => {
      const d = flatten(dict);
      const bad = Object.keys(EN).filter((k) => {
        const ph = (s: string) => (s.match(/\{[a-z]+\}/gi) ?? []).sort().join();
        return k in d && ph(EN[k]) !== ph(d[k]) && !k.startsWith('set.sort_template') && !k.startsWith('set.rename_');
      });
      expect(bad).toEqual([]);
    });
  }
});

describe('plural forms', () => {
  it('picks key_one for one and the plain key otherwise', async () => {
    const { i18n } = await import('./index.svelte');
    i18n.lang = 'de';
    expect(i18n.t('persons.assignedN', { n: 1 })).toBe('1 Gesicht zugeordnet');
    expect(i18n.t('persons.assignedN', { n: 3 })).toBe('3 Gesichter zugeordnet');
    i18n.lang = 'en';
    expect(i18n.t('persons.counts', { faces: i18n.t('persons.facesN', { n: 1 }), media: i18n.t('persons.filesN', { n: 2 }) })).toBe('1 face · 2 files');
    i18n.lang = 'zh';
    expect(i18n.t('persons.assignedN', { n: 1 })).toBe('已分配 1 张面孔');
  });

  it('every *_one key has its base key, and no text keeps a "(s)"-style plural', () => {
    for (const [lang, dict] of Object.entries({ en, de, es, fr, pt, zh, ar })) {
      const d = flatten(dict);
      for (const k of Object.keys(d).filter((k) => PLURAL.test(k))) expect(d[k.replace(PLURAL, '')], `${lang} ${k}`).toBeTypeOf('string');
      const paren = Object.entries(d).filter(([k, v]) => /\{n\}/.test(v) && /\p{L}\((s|es|er|en|e|n|a|as)\)/u.test(v)).map(([k]) => `${lang} ${k}`);
      expect(paren).toEqual([]);
    }
  });
});

describe('page titles', () => {
  it('no page title repeats the AI badge shown next to it in the menu (emulator report A2)', () => {
    for (const [lang, dict] of Object.entries({ en, de, es, fr, pt, zh, ar })) {
      const d = dict as any;
      const tags = Object.values(d.ui.aiTag as Record<string, string>).map((s) => s.replace(/[()（）]/g, '').trim().toLowerCase());
      const dup = Object.entries(d.page as Record<string, string>).filter(([, v]) => tags.some((tg) => tg && v.toLowerCase().includes(tg)));
      expect(dup, lang).toEqual([]);
    }
  });
});
