// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Transparent token/cost estimates shown before any AI job starts.
 * Image token formulas follow the providers' published rules of thumb.
 */
import type { ProviderConfig } from '../settings/schema';

export function imageTokens(kind: ProviderConfig['kind'] | undefined, w: number, h: number, detail = 'low'): number {
  switch (kind) {
    case 'anthropic':
      return Math.ceil((w * h) / 750);
    case 'ollama':
    case 'whispercpp':
      return 0; // local: no billing; context use depends on the model
    default:
      if (detail === 'low') return 85;
      return 85 + 170 * Math.ceil(Math.min(w, 2048) / 512) * Math.ceil(Math.min(h, 2048) / 512);
  }
}

export interface Estimate {
  requests: number;
  tokensIn: number;
  tokensOut: number;
  cost: number;
}

export function estimateDescribe(n: number, maxSide: number, p?: ProviderConfig): Estimate {
  const side = Math.min(maxSide, 2048);
  const perImage = imageTokens(p?.kind, side, Math.round(side * 0.75), p?.imageDetail) + 120;
  const tokensIn = n * perImage;
  const tokensOut = n * 60;
  return { requests: n, tokensIn, tokensOut, cost: cost(p, tokensIn, tokensOut) };
}

export function estimateCategorize(n: number, batch: number, categories: number, p?: ProviderConfig): Estimate {
  const requests = Math.ceil(n / Math.max(1, batch));
  const tokensIn = requests * (80 + categories * 6) + n * 28;
  const tokensOut = n * 3 + requests * 6;
  return { requests, tokensIn, tokensOut, cost: cost(p, tokensIn, tokensOut) };
}

export function cost(p: ProviderConfig | undefined, tin: number, tout: number) {
  if (!p) return 0;
  return (tin * (p.priceIn || 0) + tout * (p.priceOut || 0)) / 1_000_000;
}
