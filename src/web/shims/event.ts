// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Web replacement for @tauri-apps/api/event (in-page event bus). */
type Handler = (e: { payload: any }) => void;
const handlers = new Map<string, Set<Handler>>();

export async function listen<T>(name: string, fn: (e: { payload: T }) => void): Promise<() => void> {
  const set = handlers.get(name) ?? new Set();
  set.add(fn as Handler);
  handlers.set(name, set);
  return () => set.delete(fn as Handler);
}

export function emit(name: string, payload: unknown) {
  for (const h of handlers.get(name) ?? []) h({ payload });
}
