// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Web file access. Folders chosen via the File System Access API keep their
 * handles (read + write in Chromium browsers). Browsers without it fall back to
 * a read-only <input webkitdirectory> selection that lives for the session.
 *
 * Paths are virtual: "/<RootName>~<rootId>/<relative/path>".
 */
import { kvGet, kvSet } from './store';

interface Entry {
  file?: File;
  handle?: FileSystemFileHandle;
  parent?: FileSystemDirectoryHandle;
}

const files = new Map<string, Entry>();
const roots = new Map<string, FileSystemDirectoryHandle | null>();
const blobUrls = new Map<string, string>();
/** In-memory folders (the example files): changes stay in memory and never trigger downloads. */
const virtualRoots = new Set<string>();
const isVirtual = (path: string) => virtualRoots.has(rootKey(path));

export const supportsFsAccess = () => 'showDirectoryPicker' in window;

export const rootKey = (path: string) => path.split('/')[1] ?? '';
export const isLoose = (path: string) => !roots.get(rootKey(path));

export function rootPath(name: string, id: string) {
  return `/${name.replace(/[~/]/g, '_')}~${id}`;
}

export async function restoreRoots() {
  const saved = (await kvGet<Record<string, FileSystemDirectoryHandle>>('roots')) ?? {};
  for (const [k, h] of Object.entries(saved)) roots.set(k, h);
}

export function listRoots() {
  return [...roots.keys()].map((k) => ({ label: 'drive', path: `/${k}` }));
}

export async function addDirectoryHandle(h: FileSystemDirectoryHandle): Promise<string> {
  const id = crypto.randomUUID().slice(0, 6);
  const path = rootPath(h.name, id);
  roots.set(rootKey(path), h);
  const persist: Record<string, FileSystemDirectoryHandle> = {};
  for (const [k, v] of roots) if (v) persist[k] = v;
  await kvSet('roots', persist);
  return path;
}

/** Registers files that have no directory handle (single picks, webkitdirectory, drops). */
export function addLooseFiles(list: { file: File; rel?: string; handle?: FileSystemFileHandle }[], label: string): string {
  const id = crypto.randomUUID().slice(0, 6);
  const base = rootPath(label, id);
  roots.set(rootKey(base), null);
  for (const f of list) files.set(`${base}/${f.rel ?? f.file.name}`, { file: f.file, handle: f.handle });
  return base;
}

/** Registers in-memory files (e.g. the examples) as a folder of their own; returns its path. */
export function addVirtualFiles(list: File[], label: string): string {
  const base = addLooseFiles(list.map((file) => ({ file })), label);
  virtualRoots.add(rootKey(base));
  return base;
}

async function ensurePermission(h: FileSystemHandle, write = false) {
  const opts = { mode: write ? 'readwrite' : 'read' } as any;
  if ((await (h as any).queryPermission?.(opts)) === 'granted') return true;
  return (await (h as any).requestPermission?.(opts)) === 'granted';
}

export async function dirFor(
  path: string,
  createOrOpts: boolean | { create?: boolean; soft?: boolean } = false,
  softFlag = false,
): Promise<FileSystemDirectoryHandle | null> {
  const create = typeof createOrOpts === 'boolean' ? createOrOpts : (createOrOpts?.create ?? false);
  const soft = typeof createOrOpts === 'boolean' ? softFlag : (createOrOpts?.soft ?? false);
  const parts = path.split('/').filter(Boolean);
  const root = roots.get(parts[0]);
  if (!root) {
    if (soft) return null;
    throw new Error('This folder is read-only in this browser (no File System Access API)');
  }
  await ensurePermission(root, create);
  let d = root;
  for (const p of parts.slice(1)) {
    try {
      d = await d.getDirectoryHandle(p, { create });
    } catch (e) {
      if (soft) return null;
      throw e;
    }
  }
  return d;
}

/** Walks a selected source (folder or file path) and yields every file. */
export async function* walk(source: string, recursive: boolean, includeHidden: boolean): AsyncGenerator<{ path: string; file: File }> {
  const loose = [...files.keys()].filter((k) => k === source || k.startsWith(source + '/'));
  if (!roots.get(rootKey(source))) {
    for (const k of loose) {
      const e = files.get(k)!;
      yield { path: k, file: e.file ?? (await e.handle!.getFile()) };
    }
    return;
  }
  const start = await dirFor(source);
  if (!start) return;
  async function* rec(d: FileSystemDirectoryHandle, base: string, depth: number): AsyncGenerator<{ path: string; file: File }> {
    for await (const [name, h] of (d as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
      if (!includeHidden && name.startsWith('.')) continue;
      const p = `${base}/${name}`;
      if (h.kind === 'file') {
        const file = await (h as FileSystemFileHandle).getFile();
        files.set(p, { file, handle: h as FileSystemFileHandle, parent: d });
        yield { path: p, file };
      } else if (recursive || depth === 0) {
        if (depth === 0 || recursive) yield* rec(h as FileSystemDirectoryHandle, p, depth + 1);
      }
    }
  }
  yield* rec(start, source, 0);
}

export function fileFor(path: string): File | undefined {
  return files.get(path)?.file;
}

/** Synchronous object URL for media elements (files must have been scanned in this session). */
export function mediaUrl(path: string): string {
  const f = files.get(path)?.file;
  if (!f) return '';
  let u = blobUrls.get(path);
  if (!u) {
    u = URL.createObjectURL(f);
    blobUrls.set(path, u);
  }
  return u;
}

export async function listDir(path: string) {
  if (!roots.get(rootKey(path))) {
    const prefix = path.endsWith('/') ? path : path + '/';
    const subEntries = new Map<string, { name: string; path: string; isDir: boolean; size: number }>();
    for (const [k, v] of files.entries()) {
      if (k.startsWith(prefix)) {
        const rel = k.slice(prefix.length);
        const nextSlash = rel.indexOf('/');
        if (nextSlash === -1) {
          subEntries.set(rel, { name: rel, path: k, isDir: false, size: v.file?.size ?? 0 });
        } else {
          const dirName = rel.slice(0, nextSlash);
          subEntries.set(dirName, { name: dirName, path: `${path}/${dirName}`, isDir: true, size: 0 });
        }
      }
    }
    return [...subEntries.values()];
  }
  const d = await dirFor(path, false, true);
  if (!d) return [];
  const out: { name: string; path: string; isDir: boolean; size: number }[] = [];
  for await (const [name, h] of (d as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    out.push({ name, path: `${path}/${name}`, isDir: h.kind === 'directory', size: 0 });
  }
  return out;
}

const split = (p: string) => {
  const i = p.lastIndexOf('/');
  return [p.slice(0, i), p.slice(i + 1)] as const;
};

export async function writeFile(path: string, data: Blob | string): Promise<string> {
  const [dir, name] = split(path);
  let finalName = name;
  const blob = typeof data === 'string' ? new Blob([data], { type: 'text/plain' }) : data;
  if (!roots.get(rootKey(path))) {
    for (let n = 2; ; n++) {
      if (files.has(`${dir}/${finalName}`)) {
        finalName = name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
      } else {
        break;
      }
    }
    const out = `${dir}/${finalName}`;
    const file = new File([blob], finalName, { type: blob.type });
    files.set(out, { file });
    download(finalName, blob);
    return out;
  }
  const d = (await dirFor(dir, true))!;
  for (let n = 2; ; n++) {
    try {
      await d.getFileHandle(finalName);
      finalName = name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
    } catch {
      break;
    }
  }
  const h = await d.getFileHandle(finalName, { create: true });
  const w = await (h as any).createWritable();
  await w.write(data);
  await w.close();
  const out = `${dir}/${finalName}`;
  files.set(out, { file: await h.getFile(), handle: h, parent: d });
  return out;
}

/**
 * Replaces the content of an existing file. The browser writes into a swap file
 * and swaps it in only on close(), so a failed write never leaves a broken file.
 */
export async function overwriteFile(path: string, data: Blob): Promise<string> {
  const [dir, name] = split(path);
  if (!roots.get(rootKey(path))) {
    const existing = files.get(path);
    if (existing?.handle && 'createWritable' in (existing.handle as any)) {
      try {
        const w = await (existing.handle as any).createWritable({ keepExistingData: false });
        await w.write(data);
        await w.close();
        files.set(path, { file: await existing.handle.getFile(), handle: existing.handle, parent: existing.parent });
        const u = blobUrls.get(path);
        if (u) URL.revokeObjectURL(u), blobUrls.delete(path);
        return path;
      } catch {
        // Fall back to in-memory + download
      }
    }
    const newFile = new File([data], name, { type: data.type });
    files.set(path, { file: newFile, handle: existing?.handle, parent: existing?.parent });
    const u = blobUrls.get(path);
    if (u) URL.revokeObjectURL(u), blobUrls.delete(path);
    download(name, data);
    return path;
  }
  const d = (await dirFor(dir, true))!;
  const h = await d.getFileHandle(name);
  const w = await (h as any).createWritable({ keepExistingData: false });
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort?.();
    throw e;
  }
  files.set(path, { file: await h.getFile(), handle: h, parent: d });
  const u = blobUrls.get(path);
  if (u) URL.revokeObjectURL(u), blobUrls.delete(path);
  return path;
}

export async function moveFile(src: string, dst: string): Promise<string> {
  // Same folder: rename in place (keeps the file's date and is instant); copy + delete only as a fallback.
  const entry = files.get(src);
  if (!isLoose(src) && entry?.handle && typeof (entry.handle as any).move === 'function' && split(src)[0] === split(dst)[0]) {
    try {
      const [dir, name] = split(dst);
      const d = (await dirFor(dir, true))!;
      let finalName = name;
      for (let n = 2; ; n++) {
        try {
          await d.getFileHandle(finalName);
          finalName = name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
        } catch {
          break;
        }
      }
      await (entry.handle as any).move(finalName);
      const out = `${dir}/${finalName}`;
      files.delete(src);
      const u = blobUrls.get(src);
      if (u) URL.revokeObjectURL(u), blobUrls.delete(src);
      files.set(out, { file: await entry.handle.getFile(), handle: entry.handle, parent: d });
      return out;
    } catch {
      /* browser without move() for this file – copy + delete below */
    }
  }
  if (isVirtual(src) && isVirtual(dst)) {
    const entry = files.get(src);
    if (!entry?.file) throw new Error(`not found: ${src}`);
    const [dir, name] = split(dst);
    let finalName = name;
    for (let n = 2; files.has(`${dir}/${finalName}`) && `${dir}/${finalName}` !== src; n++) finalName = name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
    const out = `${dir}/${finalName}`;
    files.delete(src);
    const u = blobUrls.get(src);
    if (u) URL.revokeObjectURL(u), blobUrls.delete(src);
    files.set(out, { file: new File([entry.file], finalName, { type: entry.file.type, lastModified: entry.file.lastModified }) });
    return out;
  }
  const file: File =
    files.get(src)?.file ??
    (await (await (await dirFor(split(src)[0], false, true))?.getFileHandle(split(src)[1]))?.getFile())!;
  const out = await writeFile(dst, file);
  await removeFile(src);
  return out;
}

export async function removeFile(path: string) {
  if (!roots.get(rootKey(path))) {
    files.delete(path);
    const u = blobUrls.get(path);
    if (u) URL.revokeObjectURL(u), blobUrls.delete(path);
    return;
  }
  const [dir, name] = split(path);
  const d = await dirFor(dir, true, true);
  if (d) {
    try {
      await d.removeEntry(name);
    } catch {
      /* ignore if already gone */
    }
  }
  files.delete(path);
  const u = blobUrls.get(path);
  if (u) URL.revokeObjectURL(u), blobUrls.delete(path);
}

export function trashPath(path: string) {
  const root = '/' + path.split('/')[1];
  return `${root}/.aiomm-papierkorb/${new Date().toISOString().slice(0, 10)}${path.slice(root.length)}`;
}

export async function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
