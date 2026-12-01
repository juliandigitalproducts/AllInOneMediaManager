// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Curated local-model recommendations. Sizes are the 4-bit (Q4_K_M / MLX 4-bit)
 * downloads; `ram` is the memory the model needs to run comfortably next to
 * the OS and AIOMM. `score` ranks quality within a purpose (higher is better).
 */
export type Purpose = 'vision' | 'text' | 'stt';

export interface CatalogModel {
  id: string;
  purpose: Purpose;
  /** Ollama tag (empty when the model is not distributed via Ollama). */
  ollama: string;
  /** MLX repository on Hugging Face for Apple-Silicon servers (LM Studio, mlx-vlm, mlx_lm). */
  mlx?: string;
  sizeGb: number;
  ram: number;
  score: number;
  /** Relative speed on the same hardware, 1–5 stars (halves allowed; MoE models are fast for their size). */
  speed: number;
  licence: string;
}

/** Star ratings shown in the advisor: speed as stored, quality from the 0–10 score. */
export function stars(m: CatalogModel): { speed: number; quality: number } {
  return { speed: m.speed, quality: Math.max(0.5, Math.round(m.score) / 2) };
}

export const CATALOG: CatalogModel[] = [
  // Vision (describe, categorise, duplicates check, cover choice)
  { id: 'moondream', purpose: 'vision', ollama: 'moondream:1.8b', sizeGb: 1.7, ram: 4, score: 2, speed: 5, licence: 'Apache-2.0' },
  { id: 'qwen2.5vl-3b', purpose: 'vision', ollama: 'qwen2.5vl:3b', mlx: 'mlx-community/Qwen2.5-VL-3B-Instruct-4bit', sizeGb: 3.2, ram: 6, score: 4, speed: 4.5, licence: 'Qwen Research' },
  { id: 'gemma3-4b', purpose: 'vision', ollama: 'gemma3:4b', mlx: 'mlx-community/gemma-3-4b-it-4bit', sizeGb: 3.3, ram: 8, score: 5, speed: 4, licence: 'Gemma' },
  { id: 'qwen2.5vl-7b', purpose: 'vision', ollama: 'qwen2.5vl:7b', mlx: 'mlx-community/Qwen2.5-VL-7B-Instruct-4bit', sizeGb: 6, ram: 12, score: 7, speed: 3.5, licence: 'Apache-2.0' },
  { id: 'minicpm-v', purpose: 'vision', ollama: 'minicpm-v:8b', sizeGb: 5.5, ram: 12, score: 6, speed: 3.5, licence: 'MiniCPM' },
  { id: 'gemma3-12b', purpose: 'vision', ollama: 'gemma3:12b', mlx: 'mlx-community/gemma-3-12b-it-4bit', sizeGb: 8.1, ram: 16, score: 8, speed: 2.5, licence: 'Gemma' },
  { id: 'gemma3-27b', purpose: 'vision', ollama: 'gemma3:27b', mlx: 'mlx-community/gemma-3-27b-it-4bit', sizeGb: 17, ram: 32, score: 9, speed: 1.5, licence: 'Gemma' },
  { id: 'qwen2.5vl-32b', purpose: 'vision', ollama: 'qwen2.5vl:32b', mlx: 'mlx-community/Qwen2.5-VL-32B-Instruct-4bit', sizeGb: 21, ram: 32, score: 9.5, speed: 1.5, licence: 'Apache-2.0' },
  { id: 'qwen2.5vl-72b', purpose: 'vision', ollama: 'qwen2.5vl:72b', mlx: 'mlx-community/Qwen2.5-VL-72B-Instruct-4bit', sizeGb: 49, ram: 64, score: 10, speed: 1, licence: 'Qwen' },
  // Text / reasoning (categories, montage planning, names from speech)
  { id: 'qwen3-1.7b', purpose: 'text', ollama: 'qwen3:1.7b', mlx: 'mlx-community/Qwen3-1.7B-4bit', sizeGb: 1.4, ram: 4, score: 3, speed: 5, licence: 'Apache-2.0' },
  { id: 'llama3.2-3b', purpose: 'text', ollama: 'llama3.2:3b', mlx: 'mlx-community/Llama-3.2-3B-Instruct-4bit', sizeGb: 2, ram: 6, score: 4, speed: 4.5, licence: 'Llama 3.2' },
  { id: 'qwen3-4b', purpose: 'text', ollama: 'qwen3:4b', mlx: 'mlx-community/Qwen3-4B-4bit', sizeGb: 2.6, ram: 8, score: 5, speed: 4, licence: 'Apache-2.0' },
  { id: 'qwen3-8b', purpose: 'text', ollama: 'qwen3:8b', mlx: 'mlx-community/Qwen3-8B-4bit', sizeGb: 5.2, ram: 12, score: 7, speed: 3.5, licence: 'Apache-2.0' },
  { id: 'qwen3-14b', purpose: 'text', ollama: 'qwen3:14b', mlx: 'mlx-community/Qwen3-14B-4bit', sizeGb: 9.3, ram: 16, score: 8, speed: 2.5, licence: 'Apache-2.0' },
  { id: 'gpt-oss-20b', purpose: 'text', ollama: 'gpt-oss:20b', mlx: 'mlx-community/gpt-oss-20b-MXFP4-Q8', sizeGb: 14, ram: 24, score: 8.5, speed: 3, licence: 'Apache-2.0' },
  { id: 'qwen3-30b', purpose: 'text', ollama: 'qwen3:30b', mlx: 'mlx-community/Qwen3-30B-A3B-4bit', sizeGb: 19, ram: 32, score: 9, speed: 3, licence: 'Apache-2.0' },
  { id: 'llama3.3-70b', purpose: 'text', ollama: 'llama3.3:70b', mlx: 'mlx-community/Llama-3.3-70B-Instruct-4bit', sizeGb: 43, ram: 64, score: 9.5, speed: 1, licence: 'Llama 3.3' },
  // Speech-to-text (whisper.cpp server, LM Studio / speaches)
  { id: 'whisper-base', purpose: 'stt', ollama: '', mlx: 'mlx-community/whisper-base-mlx', sizeGb: 0.15, ram: 2, score: 3, speed: 5, licence: 'MIT' },
  { id: 'whisper-small', purpose: 'stt', ollama: '', mlx: 'mlx-community/whisper-small-mlx', sizeGb: 0.5, ram: 4, score: 5, speed: 4, licence: 'MIT' },
  { id: 'whisper-large-v3-turbo', purpose: 'stt', ollama: '', mlx: 'mlx-community/whisper-large-v3-turbo', sizeGb: 1.6, ram: 8, score: 8, speed: 3, licence: 'MIT' },
];

export type Fit = 'good' | 'tight' | 'tooBig';

export function fit(m: CatalogModel, ramGb: number): Fit {
  if (m.ram <= ramGb * 0.75) return 'good';
  if (m.ram <= ramGb) return 'tight';
  return 'tooBig';
}

/** Best models for a device: the strongest that fits well, plus a faster and a stronger alternative. */
export function recommend(purpose: Purpose, ramGb: number): { pick: CatalogModel; fast?: CatalogModel; strong?: CatalogModel } | null {
  const list = CATALOG.filter((m) => m.purpose === purpose).sort((a, b) => a.score - b.score);
  const good = list.filter((m) => fit(m, ramGb) === 'good');
  const pick = good.at(-1) ?? list[0];
  if (!pick) return null;
  const fast = good.filter((m) => m.speed > pick.speed).at(-1);
  const strong = list.find((m) => m.score > pick.score && fit(m, ramGb) === 'tight');
  return { pick, fast, strong };
}

/** Quality rank of an installed model name (Ollama tag or server id); 0 when unknown. */
export function rank(name: string, purpose: Purpose): number {
  const n = name.toLowerCase();
  const hit = CATALOG.filter((m) => m.purpose === purpose).find((m) => (m.ollama && n.startsWith(m.ollama.toLowerCase())) || (m.mlx && n.includes(m.mlx.split('/')[1].toLowerCase())));
  return hit?.score ?? 0;
}

/**
 * On-device models for the Android app (Google MediaPipe LLM Inference, `.task`
 * files from Hugging Face). Gemma models need the user's Hugging Face token with
 * the accepted Gemma licence; Gemma 3n can also look at images.
 */
export interface PhoneModel {
  id: string;
  name: string;
  url: string;
  sizeGb: number;
  ram: number;
  /** Stars 1–5 on a mid-range phone. */
  speed: number;
  quality: number;
  vision: boolean;
  needsToken: boolean;
  licence: string;
}

const HF = 'https://huggingface.co';
export const PHONE_MODELS: PhoneModel[] = [
  { id: 'qwen2.5-0.5b', name: 'Qwen 2.5 · 0.5B', url: `${HF}/litert-community/Qwen2.5-0.5B-Instruct/resolve/main/Qwen2.5-0.5B-Instruct_multi-prefill-seq_q8_ekv1280.task`, sizeGb: 0.5, ram: 3, speed: 5, quality: 2, vision: false, needsToken: false, licence: 'Apache-2.0' },
  { id: 'gemma3-1b', name: 'Gemma 3 · 1B', url: `${HF}/litert-community/Gemma3-1B-IT/resolve/main/Gemma3-1B-IT_multi-prefill-seq_q4_ekv2048.task`, sizeGb: 0.5, ram: 3, speed: 4.5, quality: 2.5, vision: false, needsToken: true, licence: 'Gemma' },
  { id: 'qwen2.5-1.5b', name: 'Qwen 2.5 · 1.5B', url: `${HF}/litert-community/Qwen2.5-1.5B-Instruct/resolve/main/Qwen2.5-1.5B-Instruct_multi-prefill-seq_q8_ekv1280.task`, sizeGb: 1.5, ram: 4, speed: 3.5, quality: 3.5, vision: false, needsToken: false, licence: 'Apache-2.0' },
  { id: 'phi4-mini', name: 'Phi-4 mini · 3.8B', url: `${HF}/litert-community/Phi-4-mini-instruct/resolve/main/Phi-4-mini-instruct_multi-prefill-seq_q8_ekv1280.task`, sizeGb: 3.8, ram: 8, speed: 1.5, quality: 4, vision: false, needsToken: false, licence: 'MIT' },
  { id: 'gemma3n-e2b', name: 'Gemma 3n · E2B', url: `${HF}/google/gemma-3n-E2B-it-litert-preview/resolve/main/gemma-3n-E2B-it-int4.task`, sizeGb: 3, ram: 6, speed: 2.5, quality: 4, vision: true, needsToken: true, licence: 'Gemma' },
  { id: 'gemma3n-e4b', name: 'Gemma 3n · E4B', url: `${HF}/google/gemma-3n-E4B-it-litert-preview/resolve/main/gemma-3n-E4B-it-int4.task`, sizeGb: 4.2, ram: 8, speed: 1.5, quality: 5, vision: true, needsToken: true, licence: 'Gemma' },
];

export const phoneFile = (m: PhoneModel) => m.url.split('/').pop()!;

/** Recommended phone models: best text and best vision model that fit comfortably. */
export function recommendPhone(ramGb: number): { text?: PhoneModel; vision?: PhoneModel } {
  const fits = PHONE_MODELS.filter((m) => m.ram <= ramGb);
  const best = (l: PhoneModel[]) => l.sort((a, b) => b.quality - a.quality || b.speed - a.speed)[0];
  // Text: prefer quick models – the larger ones are slow for batch work on a phone.
  return { text: best(fits.filter((m) => !m.vision && m.speed >= 3.5)), vision: best(fits.filter((m) => m.vision)) };
}
