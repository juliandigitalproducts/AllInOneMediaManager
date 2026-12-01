// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Web replacement for @tauri-apps/plugin-dialog. */
import { addDirectoryHandle, addLooseFiles, download, supportsFsAccess } from '../files';
import { t } from '../../lib/i18n/index.svelte';

const MEDIA = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'heic', 'mp4', 'm4v', 'mov', 'webm', 'mkv'];

function inputPick(directory: boolean, multiple: boolean = true): Promise<string | string[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    if (directory) (input as any).webkitdirectory = true;
    input.onchange = () => {
      const list = [...(input.files ?? [])].map((file) => ({
        file,
        rel: (file as any).webkitRelativePath?.split('/').slice(1).join('/') || file.name,
      }));
      if (!list.length) return resolve(null);
      const label = directory ? ((input.files?.[0] as any)?.webkitRelativePath?.split('/')[0] ?? 'Ordner') : 'Dateien';
      const base = addLooseFiles(list, label);
      if (directory) {
        resolve(base);
      } else {
        const filePaths = list.map((item) => `${base}/${item.rel || item.file.name}`);
        resolve(multiple || filePaths.length > 1 ? filePaths : filePaths[0] ?? null);
      }
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function open(o: { directory?: boolean; multiple?: boolean; filters?: any[] } = {}): Promise<string | string[] | null> {
  try {
    if (o.directory) {
      if (!supportsFsAccess()) return inputPick(true, o.multiple ?? false);
      const h = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      return addDirectoryHandle(h);
    }
    if (!('showOpenFilePicker' in window)) return inputPick(false, o.multiple ?? true);
    const hs: FileSystemFileHandle[] = await (window as any).showOpenFilePicker({
      multiple: o.multiple ?? false,
      types: [{ description: 'Media', accept: { 'image/*': MEDIA.slice(0, 8).map((e) => '.' + e), 'video/*': MEDIA.slice(8).map((e) => '.' + e) } }],
    });
    if (!hs.length) return null;
    const list = await Promise.all(hs.map(async (handle) => ({ file: await handle.getFile(), handle })));
    const base = addLooseFiles(list, t('ui.misc.files'));
    const filePaths = list.map((item) => `${base}/${item.file.name}`);
    return o.multiple || filePaths.length > 1 ? filePaths : (filePaths[0] ?? null);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return null;
    throw e;
  }
}

/** In the browser a "save path" is a download name; the file is offered as a download. */
export async function save(o: { defaultPath?: string } = {}): Promise<string | null> {
  return `/~download/${o.defaultPath ?? 'AIOMM.mp4'}`;
}

export { download };

export async function ask(message: string) {
  return confirm(message);
}

export async function message(text: string) {
  alert(text);
}
