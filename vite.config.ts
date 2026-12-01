// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const host = process.env.TAURI_DEV_HOST;
const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

/** Copies the on-device face models (MIT, @vladmandic/face-api) into the bundle. */
function faceModels() {
  return {
    name: 'allinonemediamanager-face-models',
    buildStart() {
      const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
      const src = here('./node_modules/@vladmandic/face-api/model');
      const dst = here('./public/models');
      mkdirSync(dst, { recursive: true });
      for (const m of ['tiny_face_detector_model', 'ssd_mobilenetv1_model', 'face_landmark_68_model', 'face_recognition_model']) {
        cpSync(`${src}/${m}-weights_manifest.json`, `${dst}/${m}-weights_manifest.json`);
        cpSync(`${src}/${m}.bin`, `${dst}/${m}.bin`);
      }
      // Bundled ONNX models (background removal, upscaling) – see models/README.md.
      for (const f of ['u2netp.onnx', 'realesr-general-x4v3.onnx']) cpSync(here(`./models/${f}`), `${dst}/${f}`);
      // Licence texts travel with the binaries (BSD-3-Clause requires it).
      cpSync(here('./models/README.md'), `${dst}/MODELS-LICENSES.md`);
      const ort = here('./node_modules/onnxruntime-web/dist');
      mkdirSync(here('./public/ort'), { recursive: true });
      for (const f of ['ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.jsep.mjs']) {
        try {
          cpSync(`${ort}/${f}`, here(`./public/ort/${f}`));
        } catch {
          /* variant not shipped in this onnxruntime-web version */
        }
      }
    },
  };
}

const shim = (f: string) => fileURLToPath(new URL(`./src/web/shims/${f}`, import.meta.url));
/**
 * ONNX Runtime without an embedded/asset-referenced WASM: the runtime files are
 * served once from /ort (copied by the plugin above) instead of twice.
 */
const ortAlias = { find: /^onnxruntime-web$/, replacement: fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort.min.mjs', import.meta.url)) };

/**
 * `vite build --mode web` produces the browser version (dist-web/): the Tauri
 * APIs are replaced by in-browser implementations and all paths are relative,
 * so the folder can be uploaded to any static web space (e.g. STRATO).
 */
export default defineConfig(({ mode }) => ({
  base: mode === 'web' ? './' : '/',
  define: { 'import.meta.env.VITE_WEB': JSON.stringify(mode === 'web' ? '1' : ''), 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  resolve: {
    alias: [
      ortAlias,
      ...(mode === 'web'
        ? [
            { find: '@tauri-apps/api/core', replacement: shim('core.ts') },
            { find: '@tauri-apps/api/event', replacement: shim('event.ts') },
            { find: '@tauri-apps/api/webview', replacement: shim('webview.ts') },
            { find: '@tauri-apps/plugin-dialog', replacement: shim('dialog.ts') },
            { find: '@tauri-apps/plugin-opener', replacement: shim('opener.ts') },
          ]
        : []),
    ],
  },
  plugins: [svelte(), faceModels()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    target: ['es2022', 'safari15', 'chrome105'],
    chunkSizeWarningLimit: 4000,
    outDir: mode === 'web' ? 'dist-web' : 'dist',
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
}));
