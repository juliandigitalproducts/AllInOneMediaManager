// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** `[path, error]` per file a batch (files_apply) could not move, trash or rename. */
export type Failed = [string, string][];

/**
 * Ids of the files a batch really removed: everything that was sent minus the files reported as failed – those stay
 * in the list so the user still sees (and can retry) them.
 */
export function removedIds<T>(sent: T[], failed: Failed, path: (x: T) => string, id: (x: T) => number): Set<number> {
  const bad = new Set(failed.map(([p]) => p));
  return new Set(sent.filter((x) => !bad.has(path(x))).map(id));
}
