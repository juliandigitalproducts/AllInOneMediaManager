// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Typed wrappers around the Rust commands. */
import { invoke } from '@tauri-apps/api/core';

export interface MediaItem {
  id: number;
  path: string;
  kind: 'image' | 'video' | 'audio';
  ext: string;
  size: number;
  mtime: number;
  qhash?: string;
  width?: number;
  height?: number;
  duration?: number;
  takenAt?: number;
  camera?: string;
  make?: string;
  model?: string;
  lensModel?: string;
  lens?: string;
  software?: string;
  artist?: string;
  creator?: string;
  copyright?: string;
  iso?: number;
  focalLength?: number;
  fNumber?: number;
  exposureTime?: string;
  flash?: number;
  meta?: Record<string, any>;
  gpsLat?: number;
  gpsLon?: number;
  persons?: string[];
  hasSig: boolean;
  sharpness?: number;
  luma?: number;
  caption?: string;
  tags: string[];
  ocr?: string;
  category?: string;
  /** The category was set by hand (wins over automatic categorizing). */
  categoryManual?: boolean;
  place?: string;
  transcript?: string;
  decodeError?: string;
}

export interface Pending {
  id: number;
  path: string;
  kind: string;
  frames: number;
}

export interface ScanResult {
  found: number;
  indexed: number;
  unchanged: number;
  pending: Pending[];
  errors: [string, string][];
  ids: number[];
}

export interface Usage {
  tokensIn: number;
  tokensOut: number;
  requests: number;
  cached: number;
  providers: string[];
}

export interface ImageInput {
  b64: string;
  w: number;
  h: number;
}

export interface Planned {
  id: number;
  src: string;
  dst: string;
  /** Rename: the new name already exists outside the batch – the file is skipped (dst = src). */
  conflict?: boolean;
}

export interface BatchResult {
  batch: string;
  ok: number;
  failed: [string, string][];
}

export interface PlanItem {
  id: number;
  path: string;
  kind: string;
  start: number;
  end: number;
  caption: string;
}

export interface PlatformInfo {
  os: string;
  arch: string;
  mobile: boolean;
  ffmpeg: { ffmpeg: string; ffprobe: string; version: string } | null;
  dataDir: string;
  roots: { label: string; path: string }[];
  aiHint: 'apple-silicon' | 'arm64' | 'x86_64' | 'mobile';
  memoryGb?: number;
}

export const api = {
  call: <T>(cmd: string, args?: Record<string, unknown>) => invoke<T>(cmd, args),
  revokePath: (path: string) => invoke<void>('revoke_path', { path }),
  settingsGet: () => invoke<Record<string, any>>('settings_get'),
  /** Returns the permissions actually in effect (switching one on needs a native confirmation, review M1). */
  settingsSet: (settings: unknown) => invoke<Record<string, boolean> | null>('settings_set', { settings }),
  platform: () => invoke<PlatformInfo>('platform_info'),
  fsList: (path: string, showHidden: boolean, extensions?: string[]) =>
    invoke<{ name: string; path: string; isDir: boolean; size: number; kind?: string }[]>('fs_list', { path, showHidden, extensions }),
  fsParent: (path: string) => invoke<string | null>('fs_parent', { path }),
  cancel: (job: string) => invoke<void>('job_cancel', { job }),
  scan: (job: string, options: Record<string, unknown>) => invoke<ScanResult>('scan_sources', { job, options }),
  submitFrames: (a: { id: number; duration?: number; width?: number; height?: number; frames: { t: number; rgb: string }[]; error?: string }) =>
    invoke<void>('media_submit_frames', a),
  mediaList: (q: Record<string, unknown>) => invoke<MediaItem[]>('media_list', { q }),
  mediaPrune: () => invoke<number>('media_prune'),
  indexClear: (includeAiCache: boolean, includeLog: boolean) => invoke<void>('index_clear', { includeAiCache, includeLog }),
  filesApply: (actions: { op: 'trash' | 'move' | 'copy' | 'rename'; src: string; dst?: string }[]) =>
    invoke<BatchResult>('files_apply', { actions }),
  journal: () => invoke<{ batch: string; ts: number; count: number; ops: string; undoable: boolean }[]>('journal_batches'),
  undo: (batch: string) => invoke<BatchResult>('journal_undo', { batch }),
  overview: () =>
    invoke<{ media: number; images: number; videos: number; persons: number; analysed: number; categories: Record<string, number> }>('library_overview'),
};
