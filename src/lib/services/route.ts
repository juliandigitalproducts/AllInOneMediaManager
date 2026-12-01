// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Mirrors the backend's provider routing so the UI can show where data goes *before* it is sent. */
import type { ProviderConfig } from '../settings/schema';

export type Stage = 'vision' | 'reason' | 'verify' | 'stt';
export type Reach = 'device' | 'lan' | 'internet';

export function reachOf(baseUrl: string): Reach {
  if (baseUrl.startsWith('ondevice:')) return 'device';
  let host = '';
  try {
    host = new URL(baseUrl).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return 'internet';
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host)) return 'device';
  if (/\.(local|lan|home\.arpa)$/.test(host) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host) || /^f[cd]|^fe80/i.test(host))
    return 'lan';
  return 'internet';
}

export function routeFor(ai: any, stage: Stage): ProviderConfig[] {
  const find = (id: string) => (ai.providers as ProviderConfig[]).find((p) => p.id === id);
  if (stage === 'stt') return [find(ai.sttProvider)].filter(Boolean) as ProviderConfig[];
  const local = find(ai.localProvider);
  const local2 = find(ai.localProvider2);
  const remote = find(ai.remoteProvider);
  const pick = (w: string) =>
    (w === 'remote' ? [remote] : w === 'cascade' ? [local, remote] : w === 'local2' ? [local2] : w === 'both' ? [local, local2] : [local]).filter(Boolean) as ProviderConfig[];
  if (ai.mode === 'remote') return pick('remote');
  if (ai.mode === 'double') {
    const d = ai.double ?? {};
    const w = stage === 'vision' ? d.vision ?? 'local' : stage === 'reason' ? d.reason ?? 'remote' : d.verify ?? 'cascade';
    const list = pick(w);
    if (stage === 'vision' && d.escalateImages && remote && !list.includes(remote)) list.push(remote);
    return list;
  }
  return pick('local');
}

/**
 * Concurrent requests for a stage: in double-power mode with "both local AIs"
 * the work is spread over two servers (e.g. two GPUs), each one gets its share.
 */
export function aiWorkers(ai: any, stage: Stage): number {
  if (ai.mode !== 'double') return 1;
  const d = ai.double ?? {};
  const w = stage === 'vision' ? d.vision : stage === 'reason' ? d.reason : d.verify;
  if (w !== 'both' || !ai.localProvider2 || ai.localProvider2 === ai.localProvider) return 1;
  return Math.max(2, Number(d.parallel) || 2);
}

/** Runs `fn` over `items` with at most `n` in flight; stops taking new items once `stop()` is true. */
export async function runPool<T>(items: T[], n: number, fn: (item: T, index: number) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}

/** Permissions an AI step will need, derived from where its providers run. */
export function aiPermissions(ai: any, stages: { stage: Stage; images?: boolean; filenames?: boolean }[]): string[] {
  const out = new Set<string>();
  for (const s of stages) {
    for (const p of routeFor(ai, s.stage)) {
      const r = reachOf(p.baseUrl);
      if (r === 'device') continue;
      out.add('network');
      if (r === 'internet') out.add('remoteAi');
      if (s.images) out.add('sendImages');
      if (s.stage === 'stt') out.add('sendAudio');
      if (s.filenames) out.add('sendFilenames');
    }
  }
  return [...out];
}
