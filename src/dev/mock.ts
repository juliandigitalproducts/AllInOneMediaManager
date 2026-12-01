// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Development-only IPC mock so the UI can be previewed in a plain browser
 * (`npm run dev` → http://localhost:1420). Never included in production builds.
 */
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';

let stored: Record<string, unknown> = {};

export function installMock() {
  mockWindows('main');
  mockIPC(
    (cmd, args: any) => {
      switch (cmd) {
        case 'settings_get':
          return stored;
        case 'settings_set':
          stored = args.settings;
          return null;
        case 'platform_info':
          return { os: 'macos', arch: 'aarch64', mobile: false, ffmpeg: { ffmpeg: '/opt/homebrew/bin/ffmpeg', ffprobe: '', version: 'ffmpeg 8.0' }, dataDir: '~/Library/Application Support/de.juliandigitalproducts.allinonemediamanager', roots: [{ label: 'home', path: '/Users/demo' }], aiHint: 'apple-silicon' };
        case 'library_overview':
          return { media: 12840, images: 11230, videos: 1610, persons: 23, analysed: 4210, categories: { Reisen: 1200, Familie: 3400 } };
        case 'persons_list':
        case 'transfer_log':
        case 'journal_batches':
        case 'media_list':
          return [];
        case 'key_status':
          return false;
        case 'ai_discover':
          return [{ name: 'LM Studio', kind: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', models: ['qwen2.5-vl-7b-instruct-mlx', 'gemma-3-4b-it'], reach: 'device', engine: 'mlx' }];
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
}
