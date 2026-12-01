// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Web replacement for @tauri-apps/api/webview: folder/file drag & drop into the page. */
import { addDirectoryHandle, addLooseFiles } from '../files';
import { t } from '../../lib/i18n/index.svelte';

type DragEvt = { payload: { type: 'enter' | 'over' | 'drop' | 'leave'; paths: string[] } };

export function getCurrentWebview() {
  return {
    async onDragDropEvent(cb: (e: DragEvt) => void) {
      const over = (e: DragEvent) => (e.preventDefault(), cb({ payload: { type: 'over', paths: [] } }));
      const leave = () => cb({ payload: { type: 'leave', paths: [] } });
      const drop = async (e: DragEvent) => {
        e.preventDefault();
        const paths: string[] = [];
        const loose: { file: File; handle?: FileSystemFileHandle }[] = [];
        for (const item of [...(e.dataTransfer?.items ?? [])]) {
          const h = await (item as any).getAsFileSystemHandle?.();
          if (h?.kind === 'directory') paths.push(await addDirectoryHandle(h));
          else if (h?.kind === 'file') loose.push({ file: await h.getFile(), handle: h });
          else if (item.kind === 'file') loose.push({ file: item.getAsFile()! });
        }
        if (loose.length) paths.push(addLooseFiles(loose, t('ui.misc.files')));
        cb({ payload: { type: 'drop', paths } });
      };
      window.addEventListener('dragover', over);
      window.addEventListener('dragleave', leave);
      window.addEventListener('drop', drop);
      return () => {
        window.removeEventListener('dragover', over);
        window.removeEventListener('dragleave', leave);
        window.removeEventListener('drop', drop);
      };
    },
  };
}
