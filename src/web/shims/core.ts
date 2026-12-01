// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Web replacement for @tauri-apps/api/core. */
import { dispatch } from '../backend';
import { mediaUrl } from '../files';

export function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return dispatch(cmd, args ?? {}) as Promise<T>;
}

export function convertFileSrc(path: string, _protocol?: string): string {
  return mediaUrl(path);
}
