// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import type { Planned } from './api';

/** The rename table shows at most this many rows; the batch itself always covers the whole plan. */
export const PREVIEW_LIMIT = 500;

const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

/**
 * V4/V6: what the confirm dialog and the banner say – always the files that are really affected.
 * Files whose name stays the same and conflicts (name exists already, skipped) are not renamed.
 */
export function renameSummary(plan: Planned[]) {
  const changed = plan.filter((p) => p.src !== p.dst);
  return {
    total: plan.length,
    /** Files that get renamed. */
    n: changed.length,
    changed,
    conflicts: plan.filter((p) => p.conflict).length,
    sample: changed.slice(0, 3).map((p) => ({ from: base(p.src), to: base(p.dst) })),
    rest: Math.max(0, changed.length - 3),
    shown: Math.min(plan.length, PREVIEW_LIMIT),
    truncated: plan.length > PREVIEW_LIMIT,
  };
}
