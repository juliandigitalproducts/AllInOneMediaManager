// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * PDF Loading, Text Extraction, Tesseract OCR and Physical Raster Redaction Service
 * Integrates Mozilla PDF.js, Tesseract.js & pdf-lib for 100% Client-Side In-Memory Redaction.
 */

import { findDocumentBounds, findTextGapRows } from './ocrLayout';
import { t } from '../i18n/index.svelte';
import { prepareCanvasForOcr, rotateBoxToAABB } from './ocrPreprocess';
import {
  detectPiiRules,
  mapEntitiesToWordRects,
  type PageWord,
  type MappedEntity,
  type SensitivityLevel,
  type PiiCategories,
  type PiiExceptions,
  type KnownNames
} from './pii';

export interface PageExtractionResult {
  pageIndex: number;
  width: number;
  height: number;
  text: string;
  words: PageWord[];
  entities: MappedEntity[];
  manualRects?: [number, number, number, number][];
  isOcr?: boolean;
}

export interface RedactFileModel {
  id: string;
  file: File;
  name: string;
  size: number;
  arrayBuffer?: ArrayBuffer;
  pageCount: number;
  pdfDoc?: any;
  pages: PageExtractionResult[];
  analyzed: boolean;
  isAnalyzing: boolean;
  knownNames: KnownNames;
  forceOcr?: boolean;
}

export interface ExtractPageOptions {
  forceOcr?: boolean;
  ocrLang?: string;
  onProgress?: (msg: string, pct: number) => void;
}

export function getBaseUrl(): string {
  if (typeof window === 'undefined') return './';
  try {
    const loc = window.location.href.split('?')[0].split('#')[0];
    if (loc.endsWith('/')) return loc;
    const lastSlash = loc.lastIndexOf('/');
    const schemeIndex = loc.indexOf('://');
    if (schemeIndex !== -1 && lastSlash <= schemeIndex + 2) {
      return loc + '/';
    }
    return loc.substring(0, lastSlash + 1);
  } catch {
    return './';
  }
}

export function getVendorUrl(filename: string): string {
  try {
    const baseUrl = getBaseUrl();
    return new URL('vendor/' + filename, baseUrl).href;
  } catch {
    return './vendor/' + filename;
  }
}

// One promise per script (K28): a second caller (e.g. a second dropped file) waits for the same
// load instead of being told "loaded" while the script is still downloading.
const _scriptLoads = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const pending = _scriptLoads.get(src);
  if (pending) return pending;
  const p = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      // Fallback: try relative vendor/ path if absolute URL failed (e.g. in custom app scheme)
      const baseFilename = src.substring(src.lastIndexOf('/') + 1);
      if (!src.startsWith('./vendor/')) {
        const fallbackScript = document.createElement('script');
        fallbackScript.src = `./vendor/${baseFilename}`;
        fallbackScript.async = true;
        fallbackScript.onload = () => resolve();
        fallbackScript.onerror = () => reject(new Error(t('ui.script.loadFailed', { src })));
        document.head.appendChild(fallbackScript);
        return;
      }
      reject(new Error(t('ui.script.loadFailed', { src })));
    };
    document.head.appendChild(script);
  });
  // A failed load may be retried later.
  p.catch(() => _scriptLoads.delete(src));
  _scriptLoads.set(src, p);
  return p;
}

export async function loadPdfJs(): Promise<any> {
  if (typeof window === 'undefined') return null;
  const workerSrc = getVendorUrl('pdf.worker.min.js');
  if ((window as any).pdfjsLib) {
    (window as any).pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
    return (window as any).pdfjsLib;
  }
  await loadScript(getVendorUrl('pdf.min.js'));
  const pdfjsLib = (window as any).pdfjsLib;
  if (pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;
  }
  return pdfjsLib;
}

export async function loadTesseractJs(): Promise<any> {
  if (typeof window === 'undefined') return null;
  if ((window as any).Tesseract) {
    return (window as any).Tesseract;
  }
  await loadScript(getVendorUrl('tesseract.min.js'));
  return (window as any).Tesseract;
}

/**
 * Robust WebAssembly SIMD runtime detection across Safari, Chrome, and Firefox
 */
export function checkSimdSupport(): boolean {
  try {
    return (
      typeof WebAssembly === 'object' &&
      typeof WebAssembly.validate === 'function' &&
      WebAssembly.validate(
        new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 127, 0, 253, 15, 26, 11])
      )
    );
  } catch {
    return false;
  }
}

/** Intersection over union of two [x0, y0, x1, y1] rectangles. */
export function rectIoU(a: [number, number, number, number], b: [number, number, number, number]): number {
  const iw = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const ih = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  return inter / (areaA + areaB - inter);
}

export function getSafeRenderScale(baseWidth: number, baseHeight: number, targetScale = 2.0, maxDimension = 3200): number {
  let scale = targetScale;
  const w = Number(baseWidth) || 595;
  const h = Number(baseHeight) || 842;
  if (w * scale > maxDimension || h * scale > maxDimension) {
    scale = Math.min(maxDimension / w, maxDimension / h);
  }
  return Math.max(0.75, scale);
}

export const DEFAULT_OCR_LANG = 'deu+eng';

/**
 * Android/iOS WebViews and devices with little memory (K4): a 300-dpi page is ~14 MP and the
 * preprocessing keeps several copies of it, so they get a smaller render size and 2 workers.
 */
export const IS_CONSTRAINED_DEVICE =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
    (typeof (navigator as any).deviceMemory === 'number' && (navigator as any).deviceMemory <= 4));

// Parallel OCR: the page is cut into horizontal stripes, one Tesseract worker per stripe.
// Each worker holds its own copy of the language data: 2 on constrained devices, otherwise 2–4 by CPU.
const OCR_POOL_SIZE = IS_CONSTRAINED_DEVICE
  ? 2
  : Math.max(2, Math.min(4, Math.floor(((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) / 2)));
let _bmdWorkerPool: any[] = [];
let _bmdWorkerPoolLang: string | null = null;
// A pool that failed to start for a language is not retried on every page; the single worker is used.
let _bmdPoolFailedLang: string | null = null;
let _bmdActiveProgressCallback: ((status: string, pct: number) => void) | null = null;
// One OCR job at a time (K29): parallel analyses would share the pool and its progress callback.
let _ocrQueue: Promise<unknown> = Promise.resolve();

export async function terminateOcrWorker(): Promise<void> {
  if (_bmdWorkerPool.length > 0) {
    for (const w of _bmdWorkerPool) {
      try {
        await w.terminate();
      } catch {}
    }
    _bmdWorkerPool = [];
    _bmdWorkerPoolLang = null;
  }
}

/**
 * Executes Tesseract OCR on a canvas element, entirely from the bundled vendor files (no CDN).
 * Utilizes a 2–4 worker parallel striped pool on multi-core systems (like Apple Silicon M1/M2/M3).
 * Calls are queued, so two analyses never use the pool at the same time.
 */
export function runTesseractOcrOnCanvas(
  canvas: HTMLCanvasElement,
  lang = 'deu',
  progressCallback?: (status: string, pct: number) => void
): Promise<any> {
  const job = _ocrQueue.then(() => runTesseractOcrNow(canvas, lang, progressCallback));
  _ocrQueue = job.catch(() => {});
  return job;
}

async function runTesseractOcrNow(
  canvas: HTMLCanvasElement,
  lang: string,
  progressCallback?: (status: string, pct: number) => void
): Promise<any> {
  const Tesseract = await loadTesseractJs();
  if (!Tesseract) {
    throw new Error(t('redactUi.prog.tesseractMissing'));
  }

  _bmdActiveProgressCallback = progressCallback || null;
  const baseUrl = getBaseUrl();
  const hasSimd = checkSimdSupport();
  const selectedCore = hasSimd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';

  const workerOpts = {
    workerPath: new URL('vendor/worker.min.js', baseUrl).href,
    corePath: new URL('vendor/' + selectedCore, baseUrl).href,
    langPath: new URL('vendor', baseUrl).href,
    workerBlobURL: false,
    cacheMethod: 'none',
    gzip: true,
    logger: (m: any) => {
      if (_bmdActiveProgressCallback && m && m.status) {
        const p = typeof m.progress === 'number' ? m.progress : 0;
        let label = t('redactUi.prog.ocrBusy');
        if (m.status === 'loading tesseract core') label = t('redactUi.prog.loadingCore');
        else if (m.status === 'initializing tesseract') label = t('redactUi.prog.initOcr');
        else if (m.status === 'loading language traineddata') label = t('redactUi.prog.loadingLang');
        else if (m.status === 'initializing api') label = t('redactUi.prog.prepOcr');
        else if (m.status === 'recognizing text') label = t('redactUi.prog.recognizing', { pct: Math.round(p * 100) });
        _bmdActiveProgressCallback(label, p);
      }
    }
  };

  // Ensure worker pool is initialized (not again after it failed for this language)
  const poolReady = _bmdWorkerPool.length === OCR_POOL_SIZE && _bmdWorkerPoolLang === lang;
  if (!poolReady && _bmdPoolFailedLang !== lang) {
    await terminateOcrWorker();
    try {
      progressCallback?.(t('redactUi.prog.initPool'), 0.15);
      // Warm up worker 0 first so local browser disk cache guarantees 0 duplicate network traffic
      const w0 = await Tesseract.createWorker(lang, 1, workerOpts);
      const rest = await Promise.all(
        Array.from({ length: OCR_POOL_SIZE - 1 }, () => Tesseract.createWorker(lang, 1, workerOpts))
      );
      _bmdWorkerPool = [w0, ...rest];
      _bmdWorkerPoolLang = lang;
      // Keep the spacing between columns: the address rules rely on it to tell the columns of a
      // two-column layout apart ("Musteringen, 54321      Musteringen, 54321").
      await Promise.all(
        _bmdWorkerPool.map((w) => w.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' }).catch(() => {}))
      );
    } catch (poolInitErr) {
      console.warn('[OCR Worker Pool fehlgeschlagen, versuche Fallback auf Einzel-Worker]:', poolInitErr);
      await terminateOcrWorker();
      _bmdPoolFailedLang = lang;
    }
  }

  // If pool is available and canvas has sufficient height, execute parallel striped recognition.
  // Stripes are cut in the whitespace between text lines, so no line is split and none is read twice.
  const numStripes = Math.min(OCR_POOL_SIZE, Math.floor(canvas.height / 350));
  if (_bmdWorkerPool.length === OCR_POOL_SIZE && numStripes >= 2) {
    try {
      progressCallback?.(t('redactUi.prog.parallel', { n: numStripes }), 0.35);
      const px = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      const dark = new Float32Array(canvas.height);
      for (let y = 0; y < canvas.height; y++) {
        let n = 0;
        for (let x = 0, p = y * canvas.width * 4; x < canvas.width; x += 2, p += 8) {
          if (px[p] + px[p + 1] + px[p + 2] < 384) n++;
        }
        dark[y] = n;
      }
      const stripeHeight = canvas.height / numStripes;
      const targets = Array.from({ length: numStripes - 1 }, (_, i) => Math.round((i + 1) * stripeHeight));
      const bounds = [0, ...findTextGapRows(dark, targets, Math.round(stripeHeight * 0.2)), canvas.height];

      const stripes: Array<{ canvas: HTMLCanvasElement; y0: number; y1: number }> = [];
      for (let i = 0; i < numStripes; i++) {
        const y0 = bounds[i];
        const y1 = bounds[i + 1];
        const h = y1 - y0;
        const sCanvas = document.createElement('canvas');
        sCanvas.width = canvas.width;
        sCanvas.height = h;
        const sCtx = sCanvas.getContext('2d');
        if (sCtx) {
          sCtx.fillStyle = '#ffffff';
          sCtx.fillRect(0, 0, canvas.width, h);
          sCtx.drawImage(canvas, 0, y0, canvas.width, h, 0, 0, canvas.width, h);
        }
        stripes.push({ canvas: sCanvas, y0, y1 });
      }

      const results = await Promise.all(
        stripes.map((s, idx) => _bmdWorkerPool[idx].recognize(s.canvas))
      );

      // Remap words to page coordinates. Stripes are cut between text lines, so no word is read twice.
      const combinedWords: any[] = [];
      const textParts: string[] = [];

      for (let i = 0; i < results.length; i++) {
        const res = results[i];
        const s = stripes[i];
        if (res.data?.text) textParts.push(res.data.text);
        const words = res.data?.words || [];
        for (const w of words) {
          if (!w.text || !w.text.trim() || !w.bbox) continue;
          combinedWords.push({
            ...w,
            bbox: { x0: w.bbox.x0, y0: w.bbox.y0 + s.y0, x1: w.bbox.x1, y1: w.bbox.y1 + s.y0 }
          });
        }
        // Free the stripe's pixels right away (memory on mobile WebViews).
        s.canvas.width = 0;
        s.canvas.height = 0;
      }

      progressCallback?.(t('redactUi.prog.recognized'), 1.0);
      return {
        data: {
          text: textParts.join('\n'),
          words: combinedWords
        }
      };
    } catch (parallelErr) {
      console.warn('[OCR Parallel Striped Recognition fehlgeschlagen, wechsle auf Single-Worker Fallback]:', parallelErr);
    }
  }

  // Single Worker fallback (if pool failed or canvas is small)
  if (_bmdWorkerPool.length > 0 && _bmdWorkerPoolLang === lang) {
    try {
      return await _bmdWorkerPool[0].recognize(canvas);
    } catch (e) {
      console.warn('[OCR Worker 0 fallback fehlgeschlagen]:', e);
    }
  }

  // Single reusable worker
  try {
    await terminateOcrWorker();
    const worker = await Tesseract.createWorker(lang, 1, workerOpts);
    await worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' }).catch(() => {});
    _bmdWorkerPool = [worker];
    _bmdWorkerPoolLang = lang;
    return await worker.recognize(canvas);
  } catch (createErr) {
    console.warn('[OCR createWorker fehlgeschlagen, letzter Versuch mit Nicht-SIMD-Kern]:', createErr);
  }

  // Last resort (K10): one-shot recognition with the non-SIMD core and an inline worker, still
  // from the bundled files only – a CDN would break "100 % local" and its path was wrong anyway.
  return Tesseract.recognize(canvas, lang, {
    ...workerOpts,
    corePath: new URL('vendor/tesseract-core-lstm.wasm.js', baseUrl).href,
    workerBlobURL: true
  });
}

export async function extractPageWordsAndText(
  pdfDoc: any,
  pageIndex: number,
  options?: ExtractPageOptions
): Promise<{ width: number; height: number; text: string; words: PageWord[]; isOcr: boolean }> {
  const page = await pdfDoc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1.0 });
  const textContent = await page.getTextContent();

  const words: PageWord[] = [];
  const textLines: string[] = [];
  // Word boxes inside a text item: split the item's width by the measured width of the text
  // before/through each word. Splitting by character count put boxes one letter too far right in
  // proportional fonts ("C|hristian Weber"), so the first letter stayed visible after redaction.
  const measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const styles: Record<string, { fontFamily?: string }> = textContent.styles || {};
  let lastY: number | null = null;
  let currentLine: string[] = [];

  for (const item of textContent.items) {
    const str = item.str || '';
    if (!str.trim()) continue;

    const tx = item.transform[4];
    const ty = item.transform[5];
    const fontHeight = Math.max(8, Math.hypot(item.transform[2], item.transform[3]) || item.height || 11);
    const itemWidth = item.width && item.width > 0 ? item.width : str.length * (fontHeight * 0.52);

    const boxX0 = Math.max(0, tx);
    const boxY0 = Math.max(0, viewport.height - ty - fontHeight * 0.88);
    const boxX1 = Math.min(viewport.width, tx + itemWidth);
    const boxY1 = Math.min(viewport.height, viewport.height - ty + fontHeight * 0.22);

    if (lastY !== null && Math.abs(ty - lastY) > fontHeight * 0.65) {
      if (currentLine.length > 0) {
        textLines.push(currentLine.join(' '));
        currentLine = [];
      }
    }
    lastY = ty;
    currentLine.push(str);

    const totalLen = Math.max(1, str.length);
    let widthOf: ((end: number) => number) | null = null;
    if (measureCtx) {
      measureCtx.font = `${Math.round(fontHeight)}px ${styles[item.fontName]?.fontFamily || 'sans-serif'}`;
      const full = measureCtx.measureText(str).width;
      if (full > 0) widthOf = (end: number) => measureCtx.measureText(str.slice(0, end)).width / full;
    }
    const tokenRegex = /\S+/g;
    let tokMatch: RegExpExecArray | null;
    while ((tokMatch = tokenRegex.exec(str)) !== null) {
      const tokStr = tokMatch[0];
      const startRatio = widthOf ? widthOf(tokMatch.index) : tokMatch.index / totalLen;
      const endRatio = widthOf ? widthOf(tokMatch.index + tokStr.length) : (tokMatch.index + tokStr.length) / totalLen;
      const wX0 = boxX0 + (boxX1 - boxX0) * startRatio;
      const wX1 = boxX0 + (boxX1 - boxX0) * endRatio;
      words.push({
        text: tokStr,
        clean: tokStr.replace(/^[.,;:!?"'()[\]{}<>«»„“”]+|[.,;:!?"'()[\]{}<>«»„“”]+$/g, ''),
        rect: [
          Math.round(wX0 * 100) / 100,
          Math.round(boxY0 * 100) / 100,
          Math.round(wX1 * 100) / 100,
          Math.round(boxY1 * 100) / 100
        ]
      });
    }
  }

  if (currentLine.length > 0) {
    textLines.push(currentLine.join(' '));
  }

  let fullText = textLines.join('\n');
  let isOcr = false;

  // Intelligent Scan Detection: check if page contains raster images (scanned PDF / photos)
  let hasScanImage = false;
  try {
    const ops = await page.getOperatorList();
    const pdfjsLib = (window as any).pdfjsLib;
    if (ops && ops.fnArray && pdfjsLib?.OPS) {
      hasScanImage = ops.fnArray.some(
        (fn: number) =>
          fn === pdfjsLib.OPS.paintImageXObject ||
          fn === pdfjsLib.OPS.paintInlineImageXObject ||
          fn === pdfjsLib.OPS.paintImageMaskXObject
      );
    }
  } catch (opErr) {
    console.debug('OperatorList check:', opErr);
  }

  // Intelligent scan determination:
  // - Low text (< 350 chars)
  // - Hybrid scan: raster image and < 500 chars
  const isLowText = fullText.trim().length < 350;
  const isHybridScan = hasScanImage && fullText.trim().length < 500;
  const isScanOrNeedsOcr = isLowText || isHybridScan;

  // Real OCR text recognition via Tesseract.js:
  const shouldRunOcr = (options?.forceOcr || isScanOrNeedsOcr) && typeof window !== 'undefined';
  if (shouldRunOcr) {
    try {
      options?.onProgress?.(t('redactUi.prog.ocrForPage', { page: pageIndex + 1 }), 30);
      // 300 dpi like BlackMyData's precise mode: small print on photographed receipts needs it.
      // Constrained devices (mobile WebViews) render at most 2800 px to stay clear of OOM (K4).
      const ocrScale = getSafeRenderScale(viewport.width, viewport.height, 300 / 72, IS_CONSTRAINED_DEVICE ? 2800 : 4400);
      const ocrViewport = page.getViewport({ scale: ocrScale });
      const offCanvas = document.createElement('canvas');
      offCanvas.width = Math.round(ocrViewport.width);
      offCanvas.height = Math.round(ocrViewport.height);
      const offCtx = offCanvas.getContext('2d');
      if (offCtx) {
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);
        await page.render({ canvasContext: offCtx, viewport: ocrViewport }).promise;

        // Photographed pages: OCR only the sheet of paper, not the background around it.
        // Word boxes are shifted back by (cropX, cropY) below.
        let ocrCanvas = offCanvas;
        let cropX = 0;
        let cropY = 0;
        if (hasScanImage) {
          try {
            const b = findDocumentBounds(offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height).data, offCanvas.width, offCanvas.height);
            if (b) {
              const cropped = document.createElement('canvas');
              cropped.width = b.x1 - b.x0;
              cropped.height = b.y1 - b.y0;
              cropped.getContext('2d')!.drawImage(offCanvas, b.x0, b.y0, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
              ocrCanvas = cropped;
              cropX = b.x0;
              cropY = b.y0;
            }
          } catch (cropErr) {
            // Out of memory etc.: OCR the whole page instead (K4).
            console.debug('[OCR] document crop skipped:', cropErr);
          }
        }

        // Contrast stretch + Sauvola binarization + deskew, as in BlackMyData's precise mode – only for
        // scanned/photographed pages; a forced OCR of a digital page is already crisp (K34). If the
        // preprocessing runs out of memory, the raw canvas is used (K4).
        let prep: { canvas: HTMLCanvasElement; angleRad: number; cx: number; cy: number } = {
          canvas: ocrCanvas,
          angleRad: 0,
          cx: ocrCanvas.width / 2,
          cy: ocrCanvas.height / 2
        };
        if (hasScanImage) {
          try {
            prep = prepareCanvasForOcr(ocrCanvas);
          } catch (prepErr) {
            console.warn('[OCR] preprocessing failed, using the raw page image:', prepErr);
          }
        }

        const ocrW = ocrCanvas.width;
        const ocrH = ocrCanvas.height;
        const lang = options?.ocrLang || DEFAULT_OCR_LANG;
        // A failing Tesseract worker can leave the promise pending forever; give up after 4 minutes
        // and terminate the workers, otherwise the hung ones stay in the pool for the next page (K3).
        let ocrTimer: ReturnType<typeof setTimeout> | undefined;
        const ocrTimeout = new Promise<never>((_, reject) => {
          ocrTimer = setTimeout(() => {
            void terminateOcrWorker();
            reject(new Error(t('redactUi.prog.timeout')));
          }, 240000);
        });
        const res = await Promise.race([
          ocrTimeout,
          runTesseractOcrOnCanvas(prep.canvas, lang, (status, pct) => {
            options?.onProgress?.(t('redactUi.prog.ocrPage', { page: pageIndex + 1, status }), Math.round(30 + pct * 55));
          })
        ]).finally(() => clearTimeout(ocrTimer));

        // Free the large page bitmaps as soon as OCR is done (memory on mobile WebViews).
        for (const c of new Set([offCanvas, ocrCanvas, prep.canvas])) {
          c.width = 0;
          c.height = 0;
        }

        if (res && res.data) {
          const ocrWords = res.data.words || [];
          const acceptedOcrWords: PageWord[] = [];
          // Hybrid pages (K8): words the digital text layer already has must not be added a second time.
          const digitalWords = isLowText || options?.forceOcr ? [] : words.slice();

          for (const w of ocrWords) {
            if (!w.text || !w.text.trim() || !w.bbox) continue;
            const conf = typeof w.confidence === 'number' ? w.confidence : 80;
            // Detection runs on the full OCR text, so an uncertain word (digits on a fold, a smudged
            // name) can still be found as PII. Dropping its box below the sensitivity threshold
            // would silently leave that finding unredacted; only single-character noise is dropped.
            if (conf < 15 && w.text.trim().length <= 1) continue;

            // Undo the deskew rotation, then the crop offset.
            const box = rotateBoxToAABB([w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1], -prep.angleRad, prep.cx, prep.cy, ocrW, ocrH);
            const rect: [number, number, number, number] = [
              Math.round(((box[0] + cropX) / ocrScale) * 100) / 100,
              Math.round(((box[1] + cropY) / ocrScale) * 100) / 100,
              Math.round(((box[2] + cropX) / ocrScale) * 100) / 100,
              Math.round(((box[3] + cropY) / ocrScale) * 100) / 100
            ];
            if (digitalWords.some((dw) => rectIoU(dw.rect, rect) > 0.45)) continue;
            acceptedOcrWords.push({
              text: w.text.trim(),
              clean: w.text.trim().replace(/^[.,;:!?"'()[\]{}<>«»„“”]+|[.,;:!?"'()[\]{}<>«»„“”]+$/g, ''),
              confidence: conf,
              rect
            });
          }

          if (acceptedOcrWords.length > 0) {
            isOcr = true;
            if (isLowText || options?.forceOcr) {
              fullText = res.data.text || acceptedOcrWords.map((w) => w.text).join(' ');
              words.length = 0;
              words.push(...acceptedOcrWords);
            } else {
              words.push(...acceptedOcrWords);
              fullText += '\n' + (res.data.text || '');
            }
          }
        }
      }
    } catch (ocrErr: any) {
      console.warn(`[OCR] OCR auf Seite ${pageIndex + 1} fehlgeschlagen:`, ocrErr);
      throw new Error(t('redactUi.prog.ocrFailed', { page: pageIndex + 1, msg: ocrErr?.message || String(ocrErr) }));
    }
  }

  return {
    width: viewport.width,
    height: viewport.height,
    text: fullText,
    words,
    isOcr
  };
}

/**
 * Analyzes a PDF document: loads with PDF.js, extracts words, runs two-pass PII detection
 */
export async function analyzePdfDocument(
  fileModel: RedactFileModel,
  sensitivity: SensitivityLevel = 'balanced',
  categories: PiiCategories = {},
  exceptions: PiiExceptions = {},
  onProgress?: (msg: string, pct: number) => void,
  options?: { forceOcr?: boolean; ocrLang?: string; onDocLoaded?: (doc: any) => void }
): Promise<RedactFileModel> {
  const pdfjsLib = await loadPdfJs();
  if (!pdfjsLib) throw new Error(t('redactUi.prog.pdfjsMissing'));

  onProgress?.(t('redactUi.prog.reading'), 10);
  if (!fileModel.arrayBuffer) {
    fileModel.arrayBuffer = await fileModel.file.arrayBuffer();
  }

  // Clone buffer so PDF.js doesn't detach the original
  const bufferCopy = fileModel.arrayBuffer.slice(0);
  // isEvalSupported:false closes CVE-2024-4367 (code execution via crafted fonts) in pdf.js 3.11 (K1).
  const pdfDoc = await pdfjsLib.getDocument({ data: bufferCopy, isEvalSupported: false }).promise;
  fileModel.pdfDoc = pdfDoc;
  fileModel.pageCount = pdfDoc.numPages;

  // Immediately notify UI so page 1 can render without waiting for full analysis
  try {
    options?.onDocLoaded?.(pdfDoc);
  } catch (loadCbErr) {
    console.warn('onDocLoaded callback error:', loadCbErr);
  }

  const rawPages: Array<{ pageIndex: number; width: number; height: number; text: string; words: PageWord[]; isOcr: boolean }> = [];
  const knownNames: KnownNames = { first_names: new Set(), last_names: new Set() };
  const forceOcr = options?.forceOcr ?? fileModel.forceOcr ?? false;

  // Pass 1: Extract words, OCR if needed, and discover document-wide person names
  for (let p = 0; p < pdfDoc.numPages; p++) {
    onProgress?.(t('redactUi.prog.analyzePage', { page: p + 1, total: pdfDoc.numPages }), Math.round(15 + ((p + 1) / pdfDoc.numPages) * 35));
    const pageData = await extractPageWordsAndText(pdfDoc, p, {
      forceOcr,
      ocrLang: options?.ocrLang || DEFAULT_OCR_LANG,
      onProgress: (msg, pct) => {
        onProgress?.(msg, Math.round(15 + ((p + pct / 100) / pdfDoc.numPages) * 35));
      }
    });
    rawPages.push({ pageIndex: p, ...pageData });
    // Run rule detection to populate knownNames
    detectPiiRules(pageData.text, categories, exceptions, knownNames, sensitivity);
  }

  fileModel.knownNames = knownNames;
  const pages: PageExtractionResult[] = [];

  // Pass 2: Detect entities with full document-wide known names context and map to coordinates
  for (let p = 0; p < rawPages.length; p++) {
    onProgress?.(t('redactUi.prog.detectPage', { page: p + 1 }), Math.round(50 + ((p + 1) / rawPages.length) * 45));
    const pageData = rawPages[p];
    const matches = detectPiiRules(pageData.text, categories, exceptions, knownNames, sensitivity);
    const mappedEntities = mapEntitiesToWordRects(matches, pageData.words, p);

    pages.push({
      pageIndex: p,
      width: pageData.width,
      height: pageData.height,
      text: pageData.text,
      words: pageData.words,
      entities: mappedEntities,
      manualRects: [],
      isOcr: pageData.isOcr
    });
  }

  fileModel.pages = pages;
  fileModel.analyzed = true;
  onProgress?.(t('redactUi.prog.done'), 100);
  return fileModel;
}

/**
 * Triggers OCR on a single page of a loaded document and updates its entities and words
 */
export async function runOcrOnSinglePage(
  fileModel: RedactFileModel,
  pageIndex: number,
  sensitivity: SensitivityLevel = 'balanced',
  categories: PiiCategories = {},
  exceptions: PiiExceptions = {},
  onProgress?: (msg: string, pct: number) => void,
  ocrLang: string = DEFAULT_OCR_LANG
): Promise<PageExtractionResult> {
  if (!fileModel.pdfDoc) {
    throw new Error(t('redactUi.prog.notLoaded'));
  }
  const pageResult = fileModel.pages[pageIndex];
  if (!pageResult) {
    throw new Error(t('redactUi.prog.pageMissing', { page: pageIndex + 1 }));
  }

  onProgress?.(t('redactUi.prog.ocrStart', { page: pageIndex + 1 }), 20);
  const pageData = await extractPageWordsAndText(fileModel.pdfDoc, pageIndex, {
    forceOcr: true,
    ocrLang,
    onProgress
  });

  pageResult.text = pageData.text;
  pageResult.words = pageData.words;
  pageResult.isOcr = true;

  if (!fileModel.knownNames) {
    fileModel.knownNames = { first_names: new Set(), last_names: new Set() };
  }
  detectPiiRules(pageData.text, categories, exceptions, fileModel.knownNames, sensitivity);

  const matches = detectPiiRules(pageData.text, categories, exceptions, fileModel.knownNames, sensitivity);
  pageResult.entities = mapEntitiesToWordRects(matches, pageData.words, pageIndex);

  onProgress?.(t('redactUi.prog.ocrPageDone', { page: pageIndex + 1, n: pageResult.entities.length }), 100);
  return pageResult;
}

/**
 * Re-evaluates detected entities when sensitivity or category changes, without reloading PDF from disk
 */
export function reEvaluateDocumentEntities(
  fileModel: RedactFileModel,
  sensitivity: SensitivityLevel,
  categories: PiiCategories = {},
  exceptions: PiiExceptions = {}
): void {
  if (!fileModel.pages || fileModel.pages.length === 0) return;

  const knownNames: KnownNames = { first_names: new Set(), last_names: new Set() };
  // Pass 1: refresh discovered names
  for (const page of fileModel.pages) {
    detectPiiRules(page.text, categories, exceptions, knownNames, sensitivity);
  }
  fileModel.knownNames = knownNames;

  // Pass 2: update page entities while preserving toggle state
  for (const page of fileModel.pages) {
    const disabledTokens = new Set(page.entities.filter((e) => !e.enabled).map((e) => e.text + ':' + e.category));
    const matches = detectPiiRules(page.text, categories, exceptions, knownNames, sensitivity);
    page.entities = mapEntitiesToWordRects(matches, page.words, page.pageIndex);
    for (const ent of page.entities) {
      if (disabledTokens.has(ent.text + ':' + ent.category)) {
        ent.enabled = false;
      }
    }
  }
}

/**
 * Builds a physically redacted PDF by rendering each page to canvas, burning black boxes,
 * and creating a brand new PDF via pdf-lib.
 * Burns BOTH active detected entities AND all manual redactions.
 */
export async function buildRedactedPdfBlob(
  fileModel: RedactFileModel,
  paddingPt = 2,
  onProgress?: (msg: string, pct: number) => void
): Promise<{ blob: Blob; redactedCount: number }> {
  if (!fileModel.pdfDoc || !fileModel.pages || fileModel.pages.length === 0) {
    throw new Error(t('redactUi.prog.notAnalyzed'));
  }

  const { PDFDocument, PDFName } = await import('pdf-lib');
  const pdfOut = await PDFDocument.create();
  let totalRedactedBoxes = 0;

  for (let p = 0; p < fileModel.pages.length; p++) {
    onProgress?.(t('redactUi.prog.burnPage', { page: p + 1, total: fileModel.pages.length }), Math.round(10 + ((p + 1) / fileModel.pages.length) * 85));

    const page = await fileModel.pdfDoc.getPage(p + 1);
    const ptViewport = page.getViewport({ scale: 1.0 });
    const burnScale = getSafeRenderScale(ptViewport.width, ptViewport.height, 2.0, 3200);
    const burnViewport = page.getViewport({ scale: burnScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(burnViewport.width);
    canvas.height = Math.round(burnViewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('redactUi.prog.canvasFailed'));

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: burnViewport }).promise;

    const pageResult = fileModel.pages[p];
    const activeEntities = pageResult.entities.filter((e) => e.enabled);

    // 1. Burn active detected entity bounding boxes
    for (const ent of activeEntities) {
      for (const r of ent.rects) {
        const [x0, y0, x1, y1] = r;
        const rx = Math.max(0, (x0 - paddingPt) * burnScale);
        const ry = Math.max(0, (y0 - paddingPt) * burnScale);
        const rw = Math.min(canvas.width - rx, (x1 - x0 + paddingPt * 2) * burnScale);
        const rh = Math.min(canvas.height - ry, (y1 - y0 + paddingPt * 2) * burnScale);

        ctx.fillStyle = '#000000';
        ctx.fillRect(rx, ry, rw, rh);
        totalRedactedBoxes++;
      }
    }

    // 2. Burn manual redaction rectangles
    if (pageResult.manualRects && pageResult.manualRects.length > 0) {
      for (const mr of pageResult.manualRects) {
        const [x0, y0, x1, y1] = mr;
        const rx = Math.max(0, (x0 - paddingPt) * burnScale);
        const ry = Math.max(0, (y0 - paddingPt) * burnScale);
        const rw = Math.min(canvas.width - rx, (x1 - x0 + paddingPt * 2) * burnScale);
        const rh = Math.min(canvas.height - ry, (y1 - y0 + paddingPt * 2) * burnScale);

        ctx.fillStyle = '#000000';
        ctx.fillRect(rx, ry, rw, rh);
        totalRedactedBoxes++;
      }
    }

    const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
    const img = await pdfOut.embedJpg(jpegBytes);
    const outPage = pdfOut.addPage([ptViewport.width, ptViewport.height]);
    outPage.drawImage(img, { x: 0, y: 0, width: ptViewport.width, height: ptViewport.height });
    // pdf-lib starts every page with an empty /Annots array; the output carries no annotations at all.
    outPage.node.delete(PDFName.of('Annots'));
  }

  onProgress?.(t('redactUi.prog.building'), 98);
  const bytes = await pdfOut.save();
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  onProgress?.(t('redactUi.prog.finished'), 100);
  return { blob, redactedCount: totalRedactedBoxes };
}

/** JPEG-encodes a canvas and returns the raw bytes (for pdf-lib's embedJpg). */
async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (blob) return new Uint8Array(await blob.arrayBuffer());
  // Fallback for environments without toBlob: decode the data URL.
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
