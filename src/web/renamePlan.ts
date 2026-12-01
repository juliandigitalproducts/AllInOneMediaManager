// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Rename plan of the browser version – the same rules as `rename_plan` in src-tauri/src/tools/library.rs:
 * a name that exists outside the batch is skipped (`conflict`, dst = src), two files of the batch that would get the
 * same name are numbered (`_2`, `_3`, …), and files of the batch that get a new name free their current one.
 */
export interface RenameItem {
  id: number;
  path: string;
  ext: string;
}

export interface RenamePlanned {
  id: number;
  src: string;
  dst: string;
  conflict?: true;
}

const nameOf = (p: string) => p.split('/').pop() ?? p;
const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/'));

/** `stems[i]` is the rendered new name of `items[i]` (without extension); `existing` holds all known paths. */
export function planRenames(items: RenameItem[], stems: string[], existing: Set<string>): RenamePlanned[] {
  const moving = new Set(items.filter((m, i) => nameOf(m.path) !== `${stems[i]}.${m.ext}`).map((m) => m.path));
  // A skipped file keeps its name, so it does not free it after all: plan again without it until nothing changes.
  for (;;) {
    const out = planOnce(items, stems, existing, moving);
    const before = moving.size;
    for (const p of out) if (p.conflict) moving.delete(p.src);
    if (moving.size === before) return out;
  }
}

function planOnce(items: RenameItem[], stems: string[], existing: Set<string>, moving: Set<string>): RenamePlanned[] {
  const taken = new Set<string>();
  return items.map((m, i) => {
    const blocked = (p: string) => p !== m.path && existing.has(p) && !moving.has(p);
    let dst = `${dirOf(m.path)}/${stems[i]}.${m.ext}`;
    if (blocked(dst)) {
      taken.add(m.path);
      return { id: m.id, src: m.path, dst: m.path, conflict: true };
    }
    for (let n = 2; taken.has(dst) || blocked(dst); n++) dst = `${dirOf(m.path)}/${stems[i]}_${n}.${m.ext}`;
    taken.add(dst);
    return { id: m.id, src: m.path, dst };
  });
}
