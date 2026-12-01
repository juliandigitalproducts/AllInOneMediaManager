// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Interactive Capability & Environment Checker for AIOMM Web.
 * Checks browser APIs and server accessibility.
 */
import { settings } from '../stores/settings.svelte';
import { localAiProbePorts } from './aiProbe';
import { platform } from '../stores/platform.svelte';
import { t } from '../i18n/index.svelte';

export interface CapabilityItem {
  id: string;
  name: string;
  available: boolean;
  status: 'ok' | 'warn' | 'error';
  message: string;
  recommendation: string;
}

export interface CapabilityCheckResult {
  fsa: CapabilityItem;
  canvas: CapabilityItem;
  webgl: CapabilityItem;
  webcodecs: CapabilityItem;
  indexedDB: CapabilityItem;
  aiServer: CapabilityItem;
  allOk: boolean;
}

/** Raw feature detection – the one source for the status line and the full check (K26). */
export function detectFeatures() {
  const w = typeof window !== 'undefined' ? window : undefined;
  let webgl = false;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {}
  return {
    /** Running inside the Tauri app (desktop/mobile): files are read natively, not via the browser. */
    nativeApp: !!w && '__TAURI_INTERNALS__' in w,
    fsa: !!w && 'showDirectoryPicker' in w,
    videoDecoder: !!w && 'VideoDecoder' in w,
    mediaRecorder: !!w && 'MediaRecorder' in w,
    webgpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
    webgl,
  };
}

class Capabilities {
  #tested = false;
  results = $state<CapabilityCheckResult | null>(null);
  checking = $state(false);

  missingModalOpen = $state(false);
  missingTool = $state<string | null>(null);
  missingCapability = $state<CapabilityItem | null>(null);

  /**
   * Platform-aware summary for status displays (no full check needed): i18n keys of
   * `setup.*` for files, video and graphics.
   */
  summary(): { files: string; video: string; graphics: string } {
    const f = detectFeatures();
    return {
      files: f.nativeApp ? 'setup.filesNative' : f.fsa ? 'setup.filesFolder' : 'setup.filesUpload',
      video: platform.hasFfmpeg ? 'setup.videoFfmpeg' : f.videoDecoder ? 'setup.videoWebcodecs' : 'setup.videoCpu',
      graphics: f.webgpu ? 'setup.graphicsWebgpu' : 'setup.graphicsWebgl',
    };
  }

  /** Run the full capability test suite */
  async runCheck(): Promise<CapabilityCheckResult> {
    this.checking = true;

    const f = detectFeatures();

    // 1. File System Access API
    const hasFsa = f.fsa;
    const fsa: CapabilityItem = {
      id: 'fsa',
      name: t('ui.caps.fsaName'),
      available: hasFsa,
      status: hasFsa ? 'ok' : 'warn',
      message: hasFsa ? t('ui.caps.fsaOk') : t('ui.caps.fsaWarn'),
      recommendation: t('ui.caps.fsaRec'),
    };

    // 2. Canvas & 2D Context
    const hasCanvas = typeof window !== 'undefined' && !!document.createElement('canvas').getContext('2d');
    const canvas: CapabilityItem = {
      id: 'canvas',
      name: t('ui.caps.canvasName'),
      available: hasCanvas,
      status: hasCanvas ? 'ok' : 'error',
      message: hasCanvas ? t('ui.caps.canvasOk') : t('ui.caps.canvasErr'),
      recommendation: t('ui.caps.canvasRec'),
    };

    // 3. WebGL / WebGPU
    const hasWebgl = f.webgl;
    const hasWebgpu = f.webgpu;
    const webgl: CapabilityItem = {
      id: 'webgl',
      name: t('ui.caps.webglName'),
      available: hasWebgl,
      status: hasWebgl ? 'ok' : 'warn',
      message: hasWebgl ? t('ui.caps.webglOk', { api: hasWebgpu ? 'WebGPU + WebGL' : 'WebGL' }) : t('ui.caps.webglWarn'),
      recommendation: t('ui.caps.webglRec'),
    };

    // 4. WebCodecs / MediaRecorder
    const hasWebCodecs = f.videoDecoder || f.mediaRecorder;
    const webcodecs: CapabilityItem = {
      id: 'webcodecs',
      name: t('ui.caps.codecsName'),
      available: hasWebCodecs || !!platform.hasFfmpeg,
      status: hasWebCodecs || !!platform.hasFfmpeg ? 'ok' : 'warn',
      message: hasWebCodecs ? t('ui.caps.codecsOk') : platform.hasFfmpeg ? t('ui.caps.codecsFfmpeg') : t('ui.caps.codecsWarn'),
      recommendation: t('ui.caps.codecsRec'),
    };

    // 5. IndexedDB Storage
    let hasIdb = false;
    try {
      hasIdb = typeof window !== 'undefined' && 'indexedDB' in window;
    } catch {
      hasIdb = false;
    }
    const indexedDB: CapabilityItem = {
      id: 'indexedDB',
      name: t('ui.caps.idbName'),
      available: hasIdb,
      status: hasIdb ? 'ok' : 'error',
      message: hasIdb ? t('ui.caps.idbOk') : t('ui.caps.idbErr'),
      recommendation: t('ui.caps.idbRec'),
    };

    // 6. KI-Server Erreichbarkeit (Localhost / Ollama / oMLX / LM Studio)
    let aiServerOk = false;
    let aiMsg = t('ui.caps.aiNone');
    const aiMode = settings.value?.ai?.mode ?? 'local';

    if (aiMode === 'off') {
      aiServerOk = true;
      aiMsg = t('ui.caps.aiOff');
    } else {
      // Probe common local ports with a short timeout (see localAiProbePorts for when). no-cors: a local server without
      // CORS headers still counts as reachable.
      const ports = localAiProbePorts(!!f.nativeApp, settings.value?.permissions?.network);
      for (const p of ports) {
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 800);
          const res = await fetch(`http://127.0.0.1:${p}/`, { method: 'HEAD', mode: 'no-cors', signal: ctl.signal }).catch(() => null);
          clearTimeout(timer);
          if (res) {
            aiServerOk = true;
            aiMsg = t('ui.caps.aiPort', { port: p });
            break;
          }
        } catch {
          // ignore
        }
      }
      if (!aiServerOk && (settings.value?.ai?.providers?.length ?? 0) > 0) {
        aiMsg = t('ui.caps.aiConfigured');
        aiServerOk = true;
      }
    }

    const aiServer: CapabilityItem = {
      id: 'aiServer',
      name: t('ui.caps.aiName'),
      available: aiServerOk,
      status: aiServerOk ? 'ok' : 'warn',
      message: aiMsg,
      recommendation: t('ui.caps.aiRec'),
    };

    const res: CapabilityCheckResult = {
      fsa,
      canvas,
      webgl,
      webcodecs,
      indexedDB,
      aiServer,
      allOk: fsa.available && canvas.available && indexedDB.available,
    };

    this.results = res;
    this.#tested = true;
    this.checking = false;
    return res;
  }

  /**
   * Verify if a clicked tool has missing required capabilities.
   * If something critical is missing, sets state to open the popup modal.
   * Returns true if clear to proceed, false if modal was triggered.
   */
  async verifyToolAccess(tool: string): Promise<boolean> {
    if (!this.#tested || !this.results) {
      await this.runCheck();
    }
    const r = this.results;
    if (!r) return true;

    // KI-Bildeditor requires AI mode not 'off'
    if (tool === 'editor') {
      if (settings.value?.ai?.mode === 'off') {
        this.missingTool = tool;
        this.missingCapability = {
          id: 'aiRequired',
          name: t('ui.caps.reqName'),
          available: false,
          status: 'error',
          message: t('ui.caps.reqMsg'),
          recommendation: t('ui.caps.reqRec'),
        };
        this.missingModalOpen = true;
        return false;
      }
    }

    // Video tools require WebCodecs or MediaRecorder if not native
    if (['intro', 'img2video', 'montage'].includes(tool)) {
      if (!r.webcodecs.available && !platform.hasFfmpeg) {
        this.missingTool = tool;
        this.missingCapability = r.webcodecs;
        this.missingModalOpen = true;
        return false;
      }
    }

    // Heavy GPU tools require WebGL
    if (['upscale', 'bgremove'].includes(tool)) {
      if (!r.webgl.available) {
        this.missingTool = tool;
        this.missingCapability = r.webgl;
        this.missingModalOpen = true;
        return false;
      }
    }

    return true;
  }
}

export const capabilities = new Capabilities();
