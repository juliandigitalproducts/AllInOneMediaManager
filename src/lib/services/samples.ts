// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Example files for every tool ("Use example files"). They ship with the app in public/samples/ and are made by
 * scripts/make-samples.py (own drawings, own videos and music, a letter with fictional data – no third-party rights).
 *
 * Web: the files are fetched and registered as a virtual, in-memory folder – renaming, moving or deleting them
 * changes nothing on disk and starts no downloads. Desktop/mobile: they are copied once into
 * <app data>/AIOMM-Beispiele, a normal folder every tool can read and change.
 */
import { api } from './api';
import { platform } from '../stores/platform.svelte';
import { withPermission } from '../stores/dialog.svelte';

export interface SampleFile {
  file: string;
  kind: 'image' | 'video' | 'audio' | 'pdf';
  mtime: number;
  tags: string[];
}

export const SAMPLE_FOLDER = 'AIOMM-Beispiele';

/** Which examples a tool starts with (default: all photos and videos). */
const TOOL_SAMPLES: Record<string, (f: SampleFile) => boolean> = {
  bgremove: (f) => ['Blume.jpg', 'IMG_2041.JPG'].includes(f.file),
  upscale: (f) => ['Vorschaubild.jpg', 'Strand_klein.jpg'].includes(f.file),
  img2video: (f) => ['IMG_2041.JPG', 'DSC_0815.jpg'].includes(f.file),
  editor: (f) => ['Blume.jpg', 'Stadt_bei_Nacht.jpg'].includes(f.file),
  intro: (f) => f.kind === 'video',
  cover: (f) => f.kind === 'video',
  montage: (f) => f.kind === 'video' || ['IMG_2041.JPG', 'DSC_0815.jpg', 'Blume.jpg', 'Stadt_bei_Nacht.jpg'].includes(f.file),
  quality: (f) => f.kind === 'image',
  privacy: (f) => f.kind === 'image',
  persons: (f) => f.tags.includes('person') || f.kind === 'video' || ['IMG_2041.JPG', 'QR-Code.png'].includes(f.file),
};

const base = () => new URL('samples/', document.baseURI).href;

let manifestCache: Promise<SampleFile[]> | null = null;
export function sampleManifest(): Promise<SampleFile[]> {
  manifestCache ??= fetch(base() + 'manifest.json', { cache: 'no-cache' })
    .then((r) => {
      if (!r.ok) throw new Error(`samples: HTTP ${r.status}`);
      return r.json();
    })
    .then((m) => m.files as SampleFile[])
    .catch((e) => {
      manifestCache = null;
      throw e;
    });
  return manifestCache;
}

export async function sampleFiles(filter: (f: SampleFile) => boolean): Promise<File[]> {
  const list = (await sampleManifest()).filter(filter);
  return Promise.all(
    list.map(async (f) => {
      const r = await fetch(base() + encodeURIComponent(f.file));
      if (!r.ok) throw new Error(`${f.file}: HTTP ${r.status}`);
      const blob = await r.blob();
      return new File([blob], f.file, { type: blob.type, lastModified: f.mtime });
    }),
  );
}

const forTool = (tool?: string) => (tool && TOOL_SAMPLES[tool]) || ((f: SampleFile) => f.kind === 'image' || f.kind === 'video');

/** Makes the examples for `tool` available as a source and returns its path. */
export async function loadSamples(tool?: string): Promise<{ path: string; count: number }> {
  const files = await sampleFiles(forTool(tool));
  if (platform.info?.os === 'web' || !platform.info) {
    const { addVirtualFiles } = await import('../../web/files');
    return { path: addVirtualFiles(files, SAMPLE_FOLDER), count: files.length };
  }
  const dir = `${platform.info.dataDir.replace(/[\\/]+$/, '')}/${SAMPLE_FOLDER}`;
  const existing = new Set((await api.fsList(dir, false).catch(() => [])).map((e) => e.name));
  await withPermission(async () => {
    for (const f of files) {
      if (existing.has(f.name)) continue;
      const b64 = await blobToB64(f);
      await api.call<string>('save_bytes', { path: `${dir}/${f.name}`, b64 });
    }
  });
  return { path: dir, count: files.length };
}

function blobToB64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}
