// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { expect, it, vi } from 'vitest';
import { addDirectoryHandle, dirFor, moveFile, removeFile, walk, writeFile } from './files';

vi.mock('./store', () => ({ kvSet: async () => {} }));

function folder(methods: Record<string, unknown>) {
  return addDirectoryHandle({ name: 'Test', queryPermission: async () => 'granted', ...methods } as unknown as FileSystemDirectoryHandle);
}

it('stops at a denied folder instead of continuing with a writable handle', async () => {
  const root = await folder({ queryPermission: async () => 'denied', requestPermission: async () => 'denied' });
  await expect(dirFor(root, true)).rejects.toMatchObject({ name: 'NotAllowedError' });
});

it('does not interpret a failed file lookup as a free filename', async () => {
  const getFileHandle = vi.fn(async () => { throw new DOMException('Denied', 'NotAllowedError'); });
  const root = await folder({ getFileHandle });
  await expect(writeFile(root + '/a.jpg', 'image')).rejects.toMatchObject({ name: 'NotAllowedError' });
  expect(getFileHandle).toHaveBeenCalledTimes(1);
});

it('reports when the browser could not remove the original', async () => {
  const root = await folder({ removeEntry: async () => { throw new DOMException('Locked', 'NoModificationAllowedError'); } });
  await expect(removeFile(root + '/a.jpg')).rejects.toMatchObject({ name: 'NoModificationAllowedError' });
});

it('does not scan subfolders unless recursion is enabled', async () => {
  const item = { kind: 'file', getFile: async () => new File(['image'], 'a.jpg') };
  const sub = { kind: 'directory', entries: async function* () { yield ['b.jpg', item]; } };
  const root = await folder({ entries: async function* () { yield ['a.jpg', item]; yield ['nested', sub]; } });
  const paths = async (recurse: boolean) => {
    const found = [];
    for await (const entry of walk(root, recurse, false)) found.push(entry.path);
    return found;
  };
  expect(await paths(false)).toEqual([root + '/a.jpg']);
  expect(await paths(true)).toEqual([root + '/a.jpg', root + '/nested/b.jpg']);
});

it('never removes a managed original when the destination only supports browser downloads', async () => {
  const removeEntry = vi.fn();
  const source = await folder({ removeEntry, getFileHandle: async () => ({ getFile: async () => new File(['original'], 'a.jpg') }) });
  const click = vi.fn();
  vi.stubGlobal('document', { createElement: () => ({ click }) });
  try {
    await expect(moveFile(source + '/a.jpg', '/missing/renamed.jpg')).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(removeEntry).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('does not retry a refused native rename as a copy followed by deletion', async () => {
  const removeEntry = vi.fn();
  const move = vi.fn(async () => { throw new DOMException('Denied', 'NotAllowedError'); });
  const item = { kind: 'file', getFile: async () => new File(['photo'], 'a.jpg'), move };
  const getFileHandle = vi.fn(async () => { throw new DOMException('Free', 'NotFoundError'); });
  const root = await folder({ removeEntry, getFileHandle, entries: async function* () { yield ['a.jpg', item]; } });
  for await (const entry of walk(root, false, false)) {
    await expect(moveFile(entry.path, root + '/b.jpg')).rejects.toMatchObject({ name: 'NotAllowedError' });
  }
  expect(move).toHaveBeenCalledOnce();
  expect(getFileHandle).toHaveBeenCalledOnce();
  expect(removeEntry).not.toHaveBeenCalled();
});

it('aborts an unfinished write without hiding the original error', async () => {
  const problem = new DOMException('Full', 'QuotaExceededError');
  const abort = vi.fn(async () => { throw new Error('Already closed'); });
  const stream = { write: async () => { throw problem; }, abort };
  const root = await folder({ getFileHandle: async (_: string, opts?: {create: boolean}) => {
    if (!opts?.create) throw new DOMException('Free', 'NotFoundError');
    return { createWritable: async () => stream };
  } });
  await expect(writeFile(root + '/a.jpg', 'photo')).rejects.toBe(problem);
  expect(abort).toHaveBeenCalledOnce();
});
