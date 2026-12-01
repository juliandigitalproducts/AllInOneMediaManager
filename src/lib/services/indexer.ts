// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Shared "index the selected sources" step used by every tool. */
import { api, type ScanResult } from './api';
import { processPending } from './media';
import { settings } from '../stores/settings.svelte';
import { platform } from '../stores/platform.svelte';

export interface IndexOptions {
  kinds?: string[];
  signatures?: boolean;
  frames?: number;
  skipStart?: number;
  skipEnd?: number;
  recursive?: boolean;
}

export async function indexSources(job: string, sources: string[], o: IndexOptions = {}): Promise<ScanResult> {
  const s = settings.value;
  const frames = o.frames ?? s.video.frames;
  const skipStart = o.skipStart ?? s.video.skipStart;
  const skipEnd = o.skipEnd ?? s.video.skipEnd;
  const decoder = platform.hasFfmpeg ? s.video.decoder : 'webview';
  const res = await api.scan(job, {
    sources,
    recursive: o.recursive ?? s.scan.recursive,
    includeHidden: s.scan.includeHidden,
    followSymlinks: s.scan.followSymlinks,
    minSize: (s.scan.minSizeKb ?? 0) * 1024,
    maxSize: (s.scan.maxSizeMb ?? 0) * 1024 * 1024,
    kinds: o.kinds ?? ['image', 'video'],
    exclude: s.scan.exclude,
    signatures: o.signatures ?? true,
    videoFrames: frames,
    skipStart: skipStart / 100,
    skipEnd: skipEnd / 100,
    decoder,
    threads: s.scan.threads,
  });
  if (res.pending.length) await processPending(res.pending, job, skipStart, skipEnd);
  return res;
}
