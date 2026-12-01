// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// UI text belongs in i18n/*.json (7 languages). This catches German strings with umlauts
// that were typed straight into components or services again.
const ALLOWED = [
  'i18n/',
  '.test.ts',
  'services/pii.ts', // German detection rules and labels (data, not UI)
  'services/ocr', // comments only
  'dev/',
  'pages/Legal.svelte', // third-party author names
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(svelte|ts)$/.test(f) ? [p] : [];
  });
}

describe('no hard-coded German UI text', () => {
  it('string literals and text nodes outside i18n contain no umlauts', () => {
    const hits: string[] = [];
    for (const p of files('src')) {
      if (ALLOWED.some((a) => p.includes(a))) continue;
      let src = readFileSync(p, 'utf8');
      if (src.includes('<style')) src = src.slice(0, src.indexOf('<style'));
      src.split('\n').forEach((line, i) => {
        const s = line.trim();
        if (s.startsWith('//') || s.startsWith('*') || s.startsWith('/*') || s.startsWith('<!--') || line.includes('console.')) return;
        const literals = [...line.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`|>([^<>\n]+)</g)].map((m) => m.slice(1).join(''));
        if (literals.some((l) => /[äöüÄÖÜß]/.test(l))) hits.push(`${p}:${i + 1}: ${s.slice(0, 120)}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
