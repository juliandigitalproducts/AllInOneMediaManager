// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Web build: the whole local index lives in IndexedDB of this browser profile.
 * Nothing is sent to the web server that hosts the page.
 */
export interface WebMedia {
  id: number;
  path: string;
  kind: 'image' | 'video' | 'audio';
  ext: string;
  size: number;
  mtime: number;
  qhash?: string;
  width?: number;
  height?: number;
  duration?: number;
  takenAt?: number;
  camera?: string;
  make?: string;
  model?: string;
  lensModel?: string;
  lens?: string;
  software?: string;
  artist?: string;
  creator?: string;
  copyright?: string;
  iso?: number;
  focalLength?: number;
  fNumber?: number;
  exposureTime?: string;
  flash?: number;
  meta?: Record<string, any>;
  gpsLat?: number;
  gpsLon?: number;
  sig?: any;
  vsig?: any;
  sharpness?: number;
  luma?: number;
  caption?: string;
  tags: string[];
  ocr?: string;
  category?: string;
  /** Set by hand – automatic categorizing leaves it alone. */
  categoryManual?: boolean;
  place?: string;
  transcript?: string;
  decodeError?: string;
  facesScanned?: boolean;
}

export interface WebFace {
  id: number;
  mediaId: number;
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  descriptor: number[];
  personId: number | null;
  /** Assigned by hand – re-clustering and re-analysis keep it. */
  manual?: boolean;
}

export interface WebDb {
  nextId: number;
  media: Record<number, WebMedia>;
  faces: WebFace[];
  persons: { id: number; name: string | null; source: string; created: number }[];
  cache: Record<string, string>;
  log: any[];
  journal: { id: number; batch: string; ts: number; op: string; src: string; dst: string | null; undone: boolean }[];
}

const DB_NAME = 'aiomm';
const empty = (): WebDb => ({ nextId: 1, media: {}, faces: [], persons: [], cache: {}, log: [], journal: [] });

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const q = db.transaction('kv').objectStore('kv').get(key);
    q.onsuccess = () => resolve(q.result as T | undefined);
    q.onerror = () => reject(q.error);
  });
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export let db: WebDb = empty();
let loaded: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function loadDb() {
  loaded ??= kvGet<WebDb>('db').then((d) => {
    if (d) db = { ...empty(), ...d };
  });
  return loaded;
}

/** Debounced persistence after every change. */
export function saveDb() {
  clearTimeout(timer);
  timer = setTimeout(() => kvSet('db', db).catch((e) => console.error('IndexedDB save failed', e)), 400);
}

export function resetDb(keepCache: boolean, keepLog: boolean) {
  db = { ...empty(), nextId: db.nextId, cache: keepCache ? db.cache : {}, log: keepLog ? db.log : [] };
  saveDb();
}

export const now = () => Math.floor(Date.now() / 1000);
