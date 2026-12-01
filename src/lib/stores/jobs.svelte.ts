// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Progress of long-running backend jobs (scan, compare, AI batches …). */
import { listen } from '@tauri-apps/api/event';
import { api } from '../services/api';
import { toasts } from './toast.svelte';
import { t } from '../i18n/index.svelte';

export interface Progress {
  job: string;
  phase: string;
  done: number;
  total: number;
  message: string;
  /** Live preview of the item being processed (object/data URL or canvas). */
  preview?: string | HTMLCanvasElement;
  /** Thumbnail path of the current input file. */
  current?: string;
  /** When the job was first seen (ms) – basis for elapsed time and estimate. */
  started?: number;
}

class Jobs {
  progress = $state<Record<string, Progress>>({});
  #listening = false;

  /** Subscribes to backend progress events (called once from App on mount). */
  async start() {
    if (this.#listening) return;
    this.#listening = true;
    await listen<Progress>('job-progress', (e) => {
      const prev = this.progress[e.payload.job];
      this.progress[e.payload.job] = { ...e.payload, current: prev?.current, preview: prev?.preview, started: prev?.started ?? Date.now() };
    });
  }

  /** Reports progress produced in the web view (frame extraction, face detection …). */
  local(job: string, phase: string, done: number, total: number, message = '', current?: string) {
    const prev = this.progress[job];
    this.progress[job] = {
      job,
      phase,
      done,
      total,
      message,
      current: current ?? prev?.current,
      preview: current && current !== prev?.current ? undefined : prev?.preview,
      started: prev?.started ?? Date.now(),
    };
  }

  /** Shows an intermediate result in the progress card (e.g. upscaled tiles as they finish). */
  preview(job: string, preview: string | HTMLCanvasElement) {
    const p = this.progress[job];
    if (p) this.progress[job] = { ...p, preview };
  }

  clear(job: string) {
    delete this.progress[job];
  }

  cancel(job: string) {
    cancelled.add(job);
    toasts.show(t('job.cancelled'), 'info');
    return api.cancel(job);
  }
}

/** Jobs cancelled by the user – checked by front-end loops. */
export const cancelled = new Set<string>();

export const jobs = new Jobs();

export function newJob(prefix: string) {
  const id = `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  cancelled.delete(id);
  return id;
}
