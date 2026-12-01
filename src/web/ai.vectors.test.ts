// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import vectors from '../../test-fixtures/ai-reply-vectors.json';
import { stripThink, extractJson, ollamaReplyText, cacheable, readCacheEntry } from './ai';

// Same vectors as the Rust tests in src-tauri/src/ai/client.rs (K20).
describe('AI reply handling (shared vectors)', () => {
  it.each(vectors.stripThink as [string, string][])('stripThink(%j)', (input, out) => {
    expect(stripThink(input)).toBe(out);
  });

  it.each(vectors.extractJson as [string, unknown][])('extractJson(%j)', (input, out) => {
    if (out === null) expect(() => extractJson(input)).toThrow();
    else expect(extractJson(input)).toEqual(out);
  });

  it.each(vectors.ollamaReply as [unknown, string, boolean][])('ollamaReplyText(%j)', (v, text, fromThinking) => {
    expect(ollamaReplyText(v)).toEqual([text, fromThinking]);
  });

  it.each(vectors.cacheable as [string, boolean, boolean][])('cacheable(%j, json=%j)', (text, json, ok) => {
    expect(cacheable(text, json)).toBe(ok);
  });
});

describe('chat cache entries (K27)', () => {
  it('returns a valid entry', () => {
    const cache = { k: JSON.stringify({ text: 'hi', provider: 'x' }) };
    expect(readCacheEntry(cache, 'k')?.text).toBe('hi');
  });
  it('drops a damaged entry instead of throwing', () => {
    const cache: Record<string, string> = { k: '{not json' };
    expect(readCacheEntry(cache, 'k')).toBeNull();
    expect('k' in cache).toBe(false);
  });
  it('drops an empty reply', () => {
    const cache: Record<string, string> = { k: JSON.stringify({ text: '  ' }) };
    expect(readCacheEntry(cache, 'k')).toBeNull();
    expect('k' in cache).toBe(false);
  });
});
