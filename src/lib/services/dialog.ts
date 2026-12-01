// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { invoke } from '@tauri-apps/api/core';
import { open as pluginOpen, save as pluginSave } from '@tauri-apps/plugin-dialog';

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export interface OpenDialogOptions {
  directory?: boolean;
  multiple?: boolean;
  title?: string;
  defaultPath?: string;
  filters?: DialogFilter[];
}

export interface SaveDialogOptions {
  defaultPath?: string;
  title?: string;
  filters?: DialogFilter[];
}

/**
 * Native file picker that registers chosen paths directly in native Rust state.
 * Fallbacks to web plugin shim in browser mode.
 */
export async function openDialog(options: OpenDialogOptions = {}): Promise<string | string[] | null> {
  if (import.meta.env.VITE_WEB) {
    return pluginOpen(options as any);
  }
  try {
    const res = await invoke<string[] | null>('dialog_pick', { options });
    if (!res || !res.length) return null;
    return options.multiple ? res : res[0];
  } catch (e) {
    return pluginOpen(options as any);
  }
}

/**
 * Native save picker that registers the chosen output path directly in native Rust state.
 * Fallbacks to web plugin shim in browser mode.
 */
export async function saveDialog(options: SaveDialogOptions = {}): Promise<string | null> {
  if (import.meta.env.VITE_WEB) {
    return pluginSave(options as any);
  }
  try {
    const res = await invoke<string | null>('dialog_save', { options });
    return res ?? null;
  } catch (e) {
    return pluginSave(options as any);
  }
}
