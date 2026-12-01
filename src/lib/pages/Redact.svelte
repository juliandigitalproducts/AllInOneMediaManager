<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { toasts } from '../stores/toast.svelte';
  import { download } from '../../web/files';
  import { sampleFiles } from '../services/samples';
  import Icon from '../components/Icon.svelte';
  import { t } from '../i18n/index.svelte';
  import ToolPage from '../components/ToolPage.svelte';
  import {
    analyzePdfDocument,
    reEvaluateDocumentEntities,
    runOcrOnSinglePage,
    buildRedactedPdfBlob,
    getSafeRenderScale,
    terminateOcrWorker,
    DEFAULT_OCR_LANG,
    type RedactFileModel,
    type PageExtractionResult
  } from '../services/pdfRedactor';
  import {
    formatCategoryLabel,
    getCategoryGroup,
    BMD_ENGINE_VERSION,
    type SensitivityLevel,
    type CategoryFilterGroup,
    type MappedEntity
  } from '../services/pii';

  let sensitivity = $state<SensitivityLevel>('balanced');
  let statusText = $state<string>(t('redactUi.ready'));
  let progressPct = $state<number>(0);
  let isProcessing = $state<boolean>(false);
  let files = $state<RedactFileModel[]>([]);
  let activeFileId = $state<string>('');
  let categoryFilter = $state<CategoryFilterGroup>('all');

  // Preview & Navigation State
  let currentPageIndex = $state<number>(0);
  let zoom = $state<number>(1.0);
  let isFitWidth = $state<boolean>(true);
  let isDrawingMode = $state<boolean>(false);
  let forceOcrAll = $state<boolean>(false);
  // OCR language (K16): the bundled Tesseract data covers German and English.
  let ocrLang = $state<string>(DEFAULT_OCR_LANG);
  const OCR_LANG_OPTIONS = [
    { value: 'deu+eng', label: 'redactUi.langDeuEng' },
    { value: 'deu', label: 'redactUi.langDeu' },
    { value: 'eng', label: 'redactUi.langEng' }
  ];

  // Category names in the UI language (pii.ts keeps German labels for its own use).
  const CAT_ALIASES: Record<string, string> = { general_date: 'date', organization: 'org', organizations: 'org', person: 'name', location: 'city' };
  function catLabel(category: string): string {
    const c = (category || '').toLowerCase();
    // Plural category ids: "names" → "name", "addresses" → "address".
    for (const key of [c, c.replace(/es$/, ''), c.replace(/s$/, '')].map((k) => CAT_ALIASES[k] ?? k)) {
      const label = t(`redactUi.cat.${key}`);
      if (label !== `redactUi.cat.${key}`) return label;
    }
    return formatCategoryLabel(category);
  }
  let isPageOcrRunning = $state<boolean>(false);
  let ocrButtonStageText = $state<string>('');
  let renderVersion = $state<number>(0);

  // Canvas & Overlay Elements
  let previewCanvas = $state<HTMLCanvasElement | null>(null);
  let overlayLayer = $state<HTMLDivElement | null>(null);

  // Mouse interaction for manual redaction drawing
  let isDrawing = $state<boolean>(false);
  let drawStart = $state<{ x: number; y: number } | null>(null);
  let drawCurrent = $state<{ x: number; y: number } | null>(null);
  let justFinishedDrawing = false;
  let currentBaseWidth = $state<number>(595);
  let currentBaseHeight = $state<number>(842);
  let renderTask: any = null;
  let isRendering = false;
  let pendingRender = false;

  const activeFile = $derived<RedactFileModel | null>(
    files.find((f) => f.id === activeFileId) ?? files[0] ?? null
  );

  const totalPages = $derived<number>(activeFile?.pageCount ?? 1);

  const currentPage = $derived<PageExtractionResult | null>(
    activeFile?.pages ? activeFile.pages[currentPageIndex] ?? null : null
  );

  const currentPageEntities = $derived<MappedEntity[]>(
    currentPage?.entities ?? []
  );

  const currentPageManualRects = $derived<Array<[number, number, number, number]>>(
    currentPage?.manualRects ?? []
  );

  const allActiveEntities = $derived.by<MappedEntity[]>(() => {
    if (!activeFile?.pages) return [];
    const list: MappedEntity[] = [];
    for (const p of activeFile.pages) {
      for (const ent of p.entities) {
        list.push(ent);
      }
    }
    return list;
  });

  const totalManualCount = $derived.by<number>(() => {
    if (!activeFile?.pages) return 0;
    return activeFile.pages.reduce((acc, p) => acc + (p.manualRects?.length || 0), 0);
  });

  const categoryCounts = $derived.by(() => {
    const counts = {
      all: allActiveEntities.length,
      names: 0,
      ibans: 0,
      addresses: 0,
      emails: 0,
      numbers: 0
    };
    for (const e of allActiveEntities) {
      const grp = getCategoryGroup(e.category);
      counts[grp] = (counts[grp] || 0) + 1;
    }
    return counts;
  });

  const filteredEntities = $derived.by<MappedEntity[]>(() => {
    if (categoryFilter === 'all') return allActiveEntities;
    return allActiveEntities.filter((e) => getCategoryGroup(e.category) === categoryFilter);
  });

  const summaryText = $derived.by<string>(() => {
    const total = allActiveEntities.length;
    if (total === 0 && totalManualCount === 0) {
      return activeFile?.analyzed
        ? t('redactUi.summaryNone')
        : t('redactUi.summaryLoaded');
    }
    const parts: string[] = [];
    if (categoryCounts.names > 0) parts.push(t('redactUi.sumNames', { n: categoryCounts.names }));
    if (categoryCounts.ibans > 0) parts.push(t('redactUi.sumIbans', { n: categoryCounts.ibans }));
    if (categoryCounts.addresses > 0) parts.push(t('redactUi.sumAddresses', { n: categoryCounts.addresses }));
    if (categoryCounts.emails > 0) parts.push(t('redactUi.sumEmails', { n: categoryCounts.emails }));
    if (categoryCounts.numbers > 0) parts.push(t('redactUi.sumNumbers', { n: categoryCounts.numbers }));
    if (totalManualCount > 0) parts.push(t('redactUi.sumManual', { n: totalManualCount }));

    return t('redactUi.summary', { n: total + totalManualCount, parts: parts.join(', ') });
  });

  // Render PDF page to HTML5 Canvas
  async function renderPage() {
    if (!activeFile?.pdfDoc || !previewCanvas) return;
    if (isRendering) {
      pendingRender = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {}
      }
      return;
    }
    isRendering = true;
    try {
      while (true) {
        pendingRender = false;
        if (!activeFile?.pdfDoc || !previewCanvas) break;

        const pageNum = currentPageIndex + 1;
        const page = await activeFile.pdfDoc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1.0 });
        currentBaseWidth = baseViewport.width;
        currentBaseHeight = baseViewport.height;

        const renderScale = getSafeRenderScale(baseViewport.width, baseViewport.height, 1.8, 3000);
        const renderViewport = page.getViewport({ scale: renderScale });

        previewCanvas.width = Math.round(renderViewport.width);
        previewCanvas.height = Math.round(renderViewport.height);

        const ctx = previewCanvas.getContext('2d');
        if (!ctx) break;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);

        renderTask = page.render({
          canvasContext: ctx,
          viewport: renderViewport
        });
        try {
          await renderTask.promise;
        } catch (rErr: any) {
          if (rErr?.name !== 'RenderingCancelledException') {
            console.error('PDF Canvas Render-Fehler:', rErr);
          }
        }
        renderTask = null;
        if (!pendingRender) break;
      }
    } finally {
      isRendering = false;
    }
  }

  // React to page or file changes
  $effect(() => {
    void activeFile?.id;
    void currentPageIndex;
    void renderVersion;
    const canvas = previewCanvas;
    const doc = activeFile?.pdfDoc;

    if (doc && canvas) {
      renderPage();
    }
  });

  onDestroy(() => {
    terminateOcrWorker();
    if (renderTask) {
      try {
        renderTask.cancel();
      } catch {}
    }
  });

  function goToPage(idx: number) {
    if (idx >= 0 && idx < totalPages) {
      currentPageIndex = idx;
      renderVersion++;
    }
  }

  function handleFileDrop(e: DragEvent) {
    e.preventDefault();
    const dropped = e.dataTransfer?.files;
    if (dropped && dropped.length > 0) {
      addFiles(dropped);
    }
  }

  /** The two example letters (digital and scanned) with fictional personal data. */
  async function addSampleLetters() {
    try {
      await addFiles(await sampleFiles((f) => f.kind === 'pdf'));
    } catch (e) {
      toasts.show(t('sources.samplesFailed', { error: String((e as Error)?.message ?? e) }), 'error');
    }
  }

  function handleFileInput(e: Event) {
    const target = e.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      addFiles(target.files);
    }
  }

  async function addFiles(fl: FileList | File[]) {
    const newFiles: RedactFileModel[] = [];
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i];
      if (f.name.toLowerCase().endsWith('.pdf') || f.type.includes('pdf')) {
        newFiles.push({
          id: crypto.randomUUID(),
          file: f,
          name: f.name,
          size: f.size,
          pageCount: 1,
          pages: [],
          analyzed: false,
          isAnalyzing: false,
          knownNames: { first_names: new Set(), last_names: new Set() },
          forceOcr: forceOcrAll
        });
      } else {
        toasts.show(t('redactUi.notPdf', { name: f.name }), 'error');
      }
    }

    if (newFiles.length === 0) return;

    files = [...files, ...newFiles];
    if (!activeFileId || !files.some((f) => f.id === activeFileId)) {
      activeFileId = newFiles[0].id;
      currentPageIndex = 0;
    }

    const filesToProcess = files.filter((item) => newFiles.some((nf) => nf.id === item.id));
    for (const f of filesToProcess) {
      await processFile(f);
    }
  }

  async function processFile(f: RedactFileModel) {
    const targetFile = files.find((item) => item.id === f.id) || f;
    targetFile.isAnalyzing = true;
    isProcessing = true;
    statusText = t('redactUi.analyzing', { name: targetFile.name });
    progressPct = 5;
    try {
      await analyzePdfDocument(
        targetFile,
        sensitivity,
        {},
        {},
        (msg, pct) => {
          statusText = msg;
          progressPct = pct;
        },
        {
          forceOcr: forceOcrAll,
          ocrLang,
          onDocLoaded: async (doc) => {
            targetFile.pdfDoc = doc;
            f.pdfDoc = doc;
            renderVersion++;
            await tick();
            renderPage();
          }
        }
      );
      targetFile.isAnalyzing = false;
      targetFile.analyzed = true;
      files = [...files];
      renderVersion++;
      await tick();
      renderPage();
      const totalFound = targetFile.pages.reduce((acc, p) => acc + p.entities.length, 0);
      const ocrPages = targetFile.pages.filter((p) => p.isOcr).length;
      if (totalFound > 0) {
        toasts.show(
          ocrPages > 0
            ? t('redactUi.analyzedFoundOcr', { name: targetFile.name, n: totalFound, ocr: ocrPages })
            : t('redactUi.analyzedFound', { name: targetFile.name, n: totalFound }),
          'success'
        );
      } else {
        toasts.show(t('redactUi.analyzedNone', { name: targetFile.name }), 'info', undefined, 6000);
      }
      statusText = t('redactUi.analysisDone', { n: totalFound });
    } catch (err: any) {
      targetFile.isAnalyzing = false;
      files = [...files];
      const msg = err?.message || String(err);
      toasts.show(t('redactUi.analysisError', { name: targetFile.name, msg }), 'error', undefined, 8000);
      statusText = t('redactUi.error', { msg });
    } finally {
      isProcessing = false;
    }
  }

  function changeSensitivity(newSens: SensitivityLevel) {
    sensitivity = newSens;
    for (const f of files) {
      if (f.analyzed) {
        reEvaluateDocumentEntities(f, newSens);
      }
    }
    files = [...files];
    toasts.show(t('redactUi.sensSet', { level: t(`redactUi.sens.${newSens}`) }), 'info');
  }

  function selectAllEntities(enable: boolean) {
    for (const ent of filteredEntities) {
      ent.enabled = enable;
    }
    files = [...files];
  }

  function toggleEntity(ent: MappedEntity) {
    ent.enabled = !ent.enabled;
    files = [...files];
  }

  function removeFile(fileId: string) {
    files = files.filter((f) => f.id !== fileId);
    if (activeFileId === fileId) {
      activeFileId = files.length > 0 ? files[0].id : '';
      currentPageIndex = 0;
    }
  }

  // OCR on active page
  async function triggerPageOcr() {
    if (!activeFile || !currentPage || isPageOcrRunning) return;
    isPageOcrRunning = true;
    statusText = t('redactUi.ocrRunningPage', { page: currentPageIndex + 1 });
    progressPct = 10;
    ocrButtonStageText = t('redactUi.ocrLoadingCore');
    try {
      toasts.show(t('redactUi.ocrStart', { page: currentPageIndex + 1 }), 'info', undefined, 3000);
      await runOcrOnSinglePage(
        activeFile,
        currentPageIndex,
        sensitivity,
        {},
        {},
        (msg, pct) => {
          statusText = msg;
          progressPct = pct;
          // "OCR page 3: <stage>" → "<stage>" (the prefix ends with the first ASCII colon in every language)
          ocrButtonStageText = msg.includes(': ') ? msg.slice(msg.indexOf(': ') + 2) : msg;
        },
        ocrLang
      );
      files = [...files];
      renderVersion++;
      await tick();
      renderPage();
      toasts.show(t('redactUi.ocrDone', { n: currentPage.entities.length, page: currentPageIndex + 1 }), 'success');
      statusText = t('redactUi.ocrDoneStatus', { page: currentPageIndex + 1 });
    } catch (err: any) {
      console.error('Page OCR error:', err);
      toasts.show(t('redactUi.ocrError', { msg: err?.message || String(err) }), 'error', undefined, 7000);
      statusText = t('redactUi.error', { msg: err?.message || String(err) });
    } finally {
      isPageOcrRunning = false;
      ocrButtonStageText = '';
    }
  }

  // Manual Redaction Drawing handlers
  // Pointer events (K15): mouse and pen draw directly; a finger draws only in "Manuell schwärzen"
  // mode, so swiping over the page still scrolls on phones and tablets.
  function handlePointerDown(e: PointerEvent) {
    if (e.button !== 0 || !overlayLayer || !currentBaseWidth || !currentBaseHeight) return;
    if (e.pointerType === 'touch' && !isDrawingMode) return;
    const target = e.target as HTMLElement;
    if (target.closest('.manual-box-delete') || target.closest('.manual-redaction-box') || target.closest('.redact-bbox')) {
      return;
    }

    const rect = overlayLayer.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    e.preventDefault();
    try {
      overlayLayer.setPointerCapture(e.pointerId);
    } catch {}
    isDrawing = true;
    const startX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    drawStart = { x: startX, y: startY };
    drawCurrent = { x: startX, y: startY };
  }

  function handlePointerMove(e: PointerEvent) {
    if (!isDrawing || !overlayLayer || !drawStart) return;
    const rect = overlayLayer.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const curX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const curY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    drawCurrent = { x: curX, y: curY };
  }

  function handlePointerUp() {
    if (!isDrawing || !overlayLayer || !drawStart || !drawCurrent) {
      isDrawing = false;
      drawStart = null;
      drawCurrent = null;
      return;
    }

    isDrawing = false;
    justFinishedDrawing = true;
    setTimeout(() => { justFinishedDrawing = false; }, 80);

    const rect = overlayLayer.getBoundingClientRect();
    const x0 = Math.min(drawStart.x, drawCurrent.x);
    const y0 = Math.min(drawStart.y, drawCurrent.y);
    const x1 = Math.max(drawStart.x, drawCurrent.x);
    const y1 = Math.max(drawStart.y, drawCurrent.y);

    if ((x1 - x0) * rect.width > 6 && (y1 - y0) * rect.height > 6) {
      const pdfX0 = Math.round(x0 * currentBaseWidth * 100) / 100;
      const pdfY0 = Math.round(y0 * currentBaseHeight * 100) / 100;
      const pdfX1 = Math.round(x1 * currentBaseWidth * 100) / 100;
      const pdfY1 = Math.round(y1 * currentBaseHeight * 100) / 100;

      if (currentPage) {
        if (!currentPage.manualRects) currentPage.manualRects = [];
        currentPage.manualRects.push([pdfX0, pdfY0, pdfX1, pdfY1]);
        files = [...files];
        toasts.show(t('redactUi.manualAdded'), 'info', undefined, 2000);
      }
    }

    drawStart = null;
    drawCurrent = null;
  }

  function removeManualRect(index: number) {
    if (currentPage?.manualRects) {
      currentPage.manualRects.splice(index, 1);
      files = [...files];
      toasts.show(t('redactUi.manualRemoved'), 'info', undefined, 2000);
    }
  }

  function clearPageManualRects() {
    if (currentPage?.manualRects && currentPage.manualRects.length > 0) {
      currentPage.manualRects = [];
      files = [...files];
      toasts.show(t('redactUi.manualCleared', { page: currentPageIndex + 1 }), 'info', undefined, 2500);
    }
  }

  // Zoom controls
  function zoomIn() {
    zoom = Math.min(3.0, Math.round((zoom + 0.2) * 10) / 10);
    isFitWidth = false;
  }

  function zoomOut() {
    zoom = Math.max(0.4, Math.round((zoom - 0.2) * 10) / 10);
    isFitWidth = false;
  }

  function zoomReset() {
    zoom = 1.0;
    isFitWidth = false;
  }

  function toggleFitWidth() {
    isFitWidth = !isFitWidth;
    if (isFitWidth) zoom = 1.0;
  }

  async function startRedaction() {
    if (!activeFile) {
      toasts.show(t('redactUi.chooseFirst'), 'error');
      return;
    }

    if (!activeFile.analyzed) {
      await processFile(activeFile);
    }

    const enabledEntities = allActiveEntities.filter((e) => e.enabled);
    if (enabledEntities.length === 0 && totalManualCount === 0) {
      toasts.show(t('redactUi.nothingSelected'), 'info');
      return;
    }

    isProcessing = true;
    statusText = t('redactUi.building', { name: activeFile.name });
    progressPct = 5;

    try {
      const { blob, redactedCount } = await buildRedactedPdfBlob(activeFile, 2, (msg, pct) => {
        statusText = msg;
        progressPct = pct;
      });

      const baseName = activeFile.name.replace(/\.pdf$/i, '');
      const downloadName = `${baseName}_geschwaerzt.pdf`;

      await download(downloadName, blob);

      toasts.show(t('redactUi.downloaded', { n: redactedCount }), 'success');
      statusText = t('redactUi.exported', { file: downloadName });
    } catch (err: any) {
      toasts.show(t('redactUi.redactError', { msg: err?.message || String(err) }), 'error', undefined, 8000);
      statusText = t('redactUi.error', { msg: err?.message || String(err) });
    } finally {
      isProcessing = false;
    }
  }
</script>

<svelte:window onpointermove={handlePointerMove} onpointerup={handlePointerUp} onpointercancel={handlePointerUp} />

<ToolPage tool="redact" icon="shield_lock" attribution={`BlackMyData Engine v${BMD_ENGINE_VERSION} & AIOMM v${import.meta.env.VITE_APP_VERSION}`}>
  <div class="bmd-container">
      <!-- Drag & Drop Zone -->
      {#if files.length === 0}
        <div
          class="drop-zone"
          role="region"
          aria-label={t('redactUi.dropAria')}
          ondragover={(e) => e.preventDefault()}
          ondrop={handleFileDrop}
        >
          <Icon name="upload_file" size={56} />
          <h3>{t('redactUi.dropTitle')}</h3>
          <p>{t('redactUi.dropHint')}</p>
          <label class="btn primary">
            <Icon name="add" size={18} />
            <span>{t('redactUi.choosePdf')}</span>
            <input type="file" accept="application/pdf" multiple style="display: none;" onchange={handleFileInput} />
          </label>
          <button type="button" class="btn secondary" data-samples onclick={addSampleLetters}>
            <Icon name="science" size={18} />
            <span>{t('redactUi.samples')}</span>
          </button>
        </div>
      {/if}

      <!-- File List & Switcher -->
      {#if files.length > 0}
        <div class="file-list">
          <div class="file-list-head">
            <h4>{t('redactUi.loadedDocs', { n: files.length })}</h4>
            <label class="btn secondary small">
              <Icon name="add" size={16} />
              <span>{t('redactUi.addPdf')}</span>
              <input type="file" accept="application/pdf" multiple style="display: none;" onchange={handleFileInput} />
            </label>
          </div>
          <div class="files-grid">
            {#each files as f (f.id)}
              <div
                class="file-card"
                class:active-card={activeFile?.id === f.id}
                role="button"
                tabindex="0"
                onclick={() => { activeFileId = f.id; currentPageIndex = 0; renderVersion++; }}
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { activeFileId = f.id; currentPageIndex = 0; renderVersion++; } }}
              >
                <div class="file-icon-wrap">
                  <Icon name="picture_as_pdf" />
                </div>
                <div class="file-info">
                  <strong>{f.name}</strong>
                  <span class="file-meta">
                    {(f.size / 1024 / 1024).toFixed(2)} MB
                    {#if f.analyzed}
                      · {f.pageCount > 1 ? t('redactUi.pagesMany', { n: f.pageCount }) : t('redactUi.pagesOne')} · {t('redactUi.findingsN', { n: f.pages.reduce((a, b) => a + b.entities.length, 0) })}
                    {:else if f.isAnalyzing}
                      · {t('redactUi.analyzingShort')}
                    {/if}
                  </span>
                </div>
                <button
                  class="icon-btn delete-btn"
                  title={t('redactUi.removeDoc')}
                  aria-label={t('redactUi.removeDoc')}
                  onclick={(e) => {
                    e.stopPropagation();
                    removeFile(f.id);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      <!-- Visual PDF Canvas Preview with Interactive Overlays -->
      {#if activeFile}
        <div class="card preview-card">
          <!-- Viewer Toolbar -->
          <div class="viewer-toolbar">
            <div class="toolbar-group nav-group">
              <button
                class="icon-btn"
                disabled={currentPageIndex <= 0}
                onclick={() => goToPage(currentPageIndex - 1)}
                title={t('redactUi.prevPage')}
              >
                <Icon name="chevron_left" size={20} />
              </button>
              <span class="page-indicator">
                {t('redactUi.pageOf', { page: currentPageIndex + 1, total: totalPages })}
              </span>
              <button
                class="icon-btn"
                disabled={currentPageIndex >= totalPages - 1}
                onclick={() => goToPage(currentPageIndex + 1)}
                title={t('redactUi.nextPage')}
              >
                <Icon name="chevron_right" size={20} />
              </button>
            </div>

            <div class="toolbar-group zoom-group">
              <button class="icon-btn" onclick={zoomOut} title={t('redactUi.zoomOut')}>
                <Icon name="zoom_out" size={18} />
              </button>
              <button class="pill-btn zoom-label" onclick={zoomReset} title={t('redactUi.zoomReset')}>
                {Math.round(zoom * 100)}%
              </button>
              <button class="icon-btn" onclick={zoomIn} title={t('redactUi.zoomIn')}>
                <Icon name="zoom_in" size={18} />
              </button>
              <button
                class="pill-btn"
                class:active-pill={isFitWidth}
                onclick={toggleFitWidth}
                title={t('redactUi.fitWidth')}
              >
                <Icon name="fit_screen" size={16} />
                <span>{t('redactUi.width')}</span>
              </button>
            </div>

            <div class="toolbar-group action-group">
              <button
                class="btn small draw-toggle"
                class:active-draw={isDrawingMode}
                onclick={() => {
                  isDrawingMode = !isDrawingMode;
                  toasts.show(
                    isDrawingMode ? t('redactUi.drawOn') : t('redactUi.drawOff'),
                    'info',
                    undefined,
                    2500
                  );
                }}
                title={t('redactUi.drawTitle')}
              >
                <Icon name="draw" size={16} />
                <span>{isDrawingMode ? t('redactUi.drawActive') : t('redactUi.drawButton')}</span>
              </button>

              <button
                class="btn secondary small ocr-page-btn"
                disabled={isPageOcrRunning || isProcessing}
                onclick={triggerPageOcr}
                title={t('redactUi.ocrPageTitle')}
              >
                {#if isPageOcrRunning}
                  <div class="ocr-btn-spinner"></div>
                {:else}
                  <Icon name="document_scanner" size={16} />
                {/if}
                <span>{isPageOcrRunning ? (ocrButtonStageText || t('redactUi.ocrRunning')) : t('redactUi.ocrPageButton')}</span>
              </button>

              {#if currentPageManualRects.length > 0}
                <button
                  class="btn secondary small danger-text"
                  onclick={clearPageManualRects}
                  title={t('redactUi.clearManualTitle')}
                >
                  <Icon name="delete_sweep" size={16} />
                  <span>{t('redactUi.clearManual', { n: currentPageManualRects.length })}</span>
                </button>
              {/if}
            </div>
          </div>

          <!-- Prominent Progress Banner during Analysis or OCR -->
          {#if isProcessing || isPageOcrRunning}
            <div class="viewport-progress-banner">
              <div class="ocr-btn-spinner"></div>
              <span class="progress-msg">{statusText}</span>
              <div class="progress-track">
                <div class="progress-fill" style="width: {Math.max(5, Math.min(100, progressPct))}%"></div>
              </div>
              <span class="progress-pct">{progressPct}%</span>
            </div>
          {/if}

          <!-- Document Canvas Viewport Container -->
          <div class="document-viewport" class:cursor-crosshair={isDrawingMode}>
            <div
              class="canvas-relative-wrapper"
              style="
                width: {isFitWidth ? '100%' : `${Math.round(currentBaseWidth * zoom)}px`};
                max-width: {isFitWidth ? '100%' : 'none'};
              "
            >
              <canvas bind:this={previewCanvas} class="pdf-canvas"></canvas>

              <!-- Interactive Overlays Layer -->
              <div
                bind:this={overlayLayer}
                class="pdf-overlay-layer"
                class:touch-draw={isDrawingMode}
                role="presentation"
                onpointerdown={handlePointerDown}
              >
                <!-- Detected Entity Overlays -->
                {#each currentPageEntities as ent (ent.id)}
                  {#each ent.rects as r}
                    <div
                      class="redact-bbox bbox-{getCategoryGroup(ent.category)}"
                      class:deselected={!ent.enabled}
                      style="
                        left: {(r[0] / currentBaseWidth) * 100}%;
                        top: {(r[1] / currentBaseHeight) * 100}%;
                        width: {Math.max(((r[2] - r[0]) / currentBaseWidth) * 100, 0.4)}%;
                        height: {Math.max(((r[3] - r[1]) / currentBaseHeight) * 100, 0.3)}%;
                      "
                      title={t('redactUi.entityTitle', { cat: catLabel(ent.category), text: ent.text })}
                      role="button"
                      tabindex="0"
                      onclick={(e) => {
                        e.stopPropagation();
                        if (justFinishedDrawing) return;
                        toggleEntity(ent);
                      }}
                      onkeydown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          toggleEntity(ent);
                        }
                      }}
                    ></div>
                  {/each}
                {/each}

                <!-- Manual Redaction Boxes -->
                {#each currentPageManualRects as mr, mIdx}
                  <div
                    class="manual-redaction-box"
                    style="
                      left: {(mr[0] / currentBaseWidth) * 100}%;
                      top: {(mr[1] / currentBaseHeight) * 100}%;
                      width: {Math.max(((mr[2] - mr[0]) / currentBaseWidth) * 100, 0.5)}%;
                      height: {Math.max(((mr[3] - mr[1]) / currentBaseHeight) * 100, 0.4)}%;
                    "
                    title={t('redactUi.manualBoxTitle', { n: mIdx + 1 })}
                    role="button"
                    tabindex="0"
                    onclick={(e) => {
                      e.stopPropagation();
                      if (justFinishedDrawing) return;
                      removeManualRect(mIdx);
                    }}
                    onkeydown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        removeManualRect(mIdx);
                      }
                    }}
                  >
                    <button
                      class="manual-box-delete"
                      title={t('redactUi.removeManual')}
                      aria-label={t('redactUi.removeManual')}
                      onclick={(e) => {
                        e.stopPropagation();
                        removeManualRect(mIdx);
                      }}
                    >
                      ×
                    </button>
                  </div>
                {/each}

                <!-- Dynamic Drawing Box -->
                {#if isDrawing && drawStart && drawCurrent}
                  <div
                    class="drawing-rect"
                    style="
                      left: {Math.min(drawStart.x, drawCurrent.x) * 100}%;
                      top: {Math.min(drawStart.y, drawCurrent.y) * 100}%;
                      width: {Math.abs(drawCurrent.x - drawStart.x) * 100}%;
                      height: {Math.abs(drawCurrent.y - drawStart.y) * 100}%;
                    "
                  ></div>
                {/if}
              </div>
            </div>
          </div>
        </div>
      {/if}

      <!-- Sensitivity Control & OCR Options -->
      <div class="card sensitivity-card">
        <div class="card-title-row">
          <h4>{t('redactUi.sensitivity')}</h4>
          <label class="ocr-checkbox-label" title={t('redactUi.forceOcrTitle')}>
            <input
              type="checkbox"
              bind:checked={forceOcrAll}
              onchange={() => {
                if (activeFile) activeFile.forceOcr = forceOcrAll;
                toasts.show(forceOcrAll ? t('redactUi.forceOcrOn') : t('redactUi.forceOcrOff'), 'info');
              }}
            />
            <span>{t('redactUi.forceOcr')}</span>
          </label>
          <label class="ocr-checkbox-label" title={t('redactUi.ocrLangTitle')}>
            <span>{t('redactUi.ocrLang')}</span>
            <select bind:value={ocrLang}>
              {#each OCR_LANG_OPTIONS as opt (opt.value)}
                <option value={opt.value}>{t(opt.label)}</option>
              {/each}
            </select>
          </label>
        </div>
        <div class="btn-group">
          <button class="pill" class:active={sensitivity === 'minimal'} onclick={() => changeSensitivity('minimal')}>
            {t('redactUi.sens.minimal')}
          </button>
          <button class="pill" class:active={sensitivity === 'low'} onclick={() => changeSensitivity('low')}>
            {t('redactUi.sens.low')}
          </button>
          <button class="pill" class:active={sensitivity === 'balanced'} onclick={() => changeSensitivity('balanced')}>
            {t('redactUi.sens.balanced')}
          </button>
          <button class="pill" class:active={sensitivity === 'high'} onclick={() => changeSensitivity('high')}>
            {t('redactUi.sens.high')}
          </button>
          <button class="pill" class:active={sensitivity === 'maximum'} onclick={() => changeSensitivity('maximum')}>
            {t('redactUi.sens.maximum')}
          </button>
        </div>
        <p class="hint">
          <strong>{t(`redactUi.sensTitle.${sensitivity}`)}</strong> {t(`redactUi.sensHint.${sensitivity}`)}
        </p>
      </div>

      <!-- Fundstellen-Übersicht -->
      {#if activeFile}
        <div class="card findings-card">
          <div class="findings-header">
            <div class="findings-title-col">
              <h4>{t('redactUi.findingsTitle', { name: activeFile.name })}</h4>
              <p class="summary-line">{summaryText}</p>
            </div>
            <div class="quick-actions">
              <button class="btn secondary small" onclick={() => selectAllEntities(true)}>
                <Icon name="check_box" size={16} />
                <span>{t('redactUi.selectAll')}</span>
              </button>
              <button class="btn secondary small" onclick={() => selectAllEntities(false)}>
                <Icon name="check_box_outline_blank" size={16} />
                <span>{t('redactUi.selectNone')}</span>
              </button>
            </div>
          </div>

          <!-- Category Filter Chips -->
          <div class="filter-chips">
            <button
              class="chip"
              class:selected-chip={categoryFilter === 'all'}
              onclick={() => (categoryFilter = 'all')}
            >
              <span>{t('redactUi.chipAll', { n: categoryCounts.all })}</span>
            </button>
            <button
              class="chip"
              class:selected-chip={categoryFilter === 'names'}
              onclick={() => (categoryFilter = 'names')}
            >
              <span class="chip-dot dot-names"></span>
              <span>{t('redactUi.chipNames', { n: categoryCounts.names })}</span>
            </button>
            <button
              class="chip"
              class:selected-chip={categoryFilter === 'ibans'}
              onclick={() => (categoryFilter = 'ibans')}
            >
              <span class="chip-dot dot-ibans"></span>
              <span>{t('redactUi.chipIbans', { n: categoryCounts.ibans })}</span>
            </button>
            <button
              class="chip"
              class:selected-chip={categoryFilter === 'addresses'}
              onclick={() => (categoryFilter = 'addresses')}
            >
              <span class="chip-dot dot-addresses"></span>
              <span>{t('redactUi.chipAddresses', { n: categoryCounts.addresses })}</span>
            </button>
            <button
              class="chip"
              class:selected-chip={categoryFilter === 'emails'}
              onclick={() => (categoryFilter = 'emails')}
            >
              <span class="chip-dot dot-emails"></span>
              <span>{t('redactUi.chipEmails', { n: categoryCounts.emails })}</span>
            </button>
            <button
              class="chip"
              class:selected-chip={categoryFilter === 'numbers'}
              onclick={() => (categoryFilter = 'numbers')}
            >
              <span class="chip-dot dot-numbers"></span>
              <span>{t('redactUi.chipNumbers', { n: categoryCounts.numbers })}</span>
            </button>
          </div>

          <!-- Entities List -->
          {#if filteredEntities.length === 0 && totalManualCount === 0}
            <div class="empty-findings">
              <Icon name="done_all" size={32} />
              <p>{t('redactUi.emptyCat')}</p>
              <span class="body-s muted">{t('redactUi.emptyTip')}</span>
            </div>
          {:else}
            <div class="findings-table-wrap">
              <table class="findings-table">
                <thead>
                  <tr>
                    <th style="width: 48px;">{t('redactUi.colActive')}</th>
                    <th style="width: 140px;">{t('redactUi.colCategory')}</th>
                    <th>{t('redactUi.colValue')}</th>
                    <th style="width: 110px; text-align: right;">{t('redactUi.colPage')}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each filteredEntities as ent (ent.id)}
                    <tr class="finding-row" class:row-disabled={!ent.enabled} onclick={() => toggleEntity(ent)}>
                      <td class="check-col" onclick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          class="finding-check"
                          aria-label={t('redactUi.redactAria', { cat: catLabel(ent.category), text: ent.text })}
                          checked={ent.enabled}
                          onchange={() => toggleEntity(ent)}
                        />
                      </td>
                      <td>
                        <span class="badge cat-badge cat-{getCategoryGroup(ent.category)}">
                          {catLabel(ent.category)}
                        </span>
                      </td>
                      <td class="value-col">
                        <span class="entity-value" class:strike={!ent.enabled}>{ent.text}</span>
                      </td>
                      <td class="page-col">
                        <!-- A real button, so the jump works with the keyboard too (K33). -->
                        <button
                          type="button"
                          class="page-badge clickable-page"
                          title={t('redactUi.jumpToPage')}
                          onclick={(e) => { e.stopPropagation(); goToPage(ent.pageIndex); }}
                        >
                          {t('redactUi.pageLink', { page: ent.pageIndex + 1 })}
                        </button>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      {/if}

      <!-- Action Bar -->
      <div class="action-bar card">
        <div class="status-col">
          <div class="status-row">
            {#if isProcessing || isPageOcrRunning}
              <div class="spinner-dot"></div>
            {:else}
              <Icon name="shield" size={18} />
            {/if}
            <span class="status-msg">{statusText}</span>
          </div>
          {#if (isProcessing || isPageOcrRunning) && progressPct > 0}
            <div class="progress-bar-bg">
              <div class="progress-bar-fill" style="width: {progressPct}%"></div>
            </div>
          {/if}
        </div>

        <button
          class="btn accent primary-action"
          disabled={isProcessing || !activeFile || (allActiveEntities.filter((e) => e.enabled).length === 0 && totalManualCount === 0)}
          onclick={startRedaction}
        >
          <Icon name="download" size={20} />
          <span>{isProcessing ? t('redactUi.processing') : t('redactUi.download')}</span>
        </button>
      </div>

  </div>
</ToolPage>

<style>
  .bmd-container {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding: 0.5rem 0 2rem;
  }

  .drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 3rem 1.5rem;
    border: 2px dashed var(--md-sys-color-outline);
    border-radius: 1.5rem;
    background: var(--md-sys-color-surface-container-low);
    text-align: center;
    gap: 0.75rem;
  }

  .drop-zone h3 {
    margin: 0;
    font-size: 1.25rem;
  }

  .drop-zone p {
    margin: 0;
    color: var(--md-sys-color-on-surface-variant);
    font-size: 0.95rem;
  }

  .card {
    background: var(--md-sys-color-surface-container);
    border-radius: 1.25rem;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  /* Preview Card & Toolbar */
  .preview-card {
    padding: 1rem;
    gap: 0.75rem;
    border: 1px solid var(--md-sys-color-outline-variant, rgba(0, 0, 0, 0.1));
  }

  .viewer-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--md-sys-color-outline-variant, #e0e0e0);
  }

  .toolbar-group {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .page-indicator {
    font-size: 0.88rem;
    padding: 0 0.4rem;
    color: var(--md-sys-color-on-surface);
  }

  .icon-btn {
    all: unset;
    cursor: pointer;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--md-sys-color-surface-container-high);
    color: var(--md-sys-color-on-surface);
    transition: background 120ms ease;
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--md-sys-color-surface-container-highest);
  }

  .icon-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .pill-btn {
    all: unset;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.65rem;
    border-radius: 9999px;
    background: var(--md-sys-color-surface-container-high);
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--md-sys-color-on-surface);
    transition: all 120ms ease;
  }

  .pill-btn:hover {
    background: var(--md-sys-color-surface-container-highest);
  }

  .active-pill {
    background: var(--md-sys-color-primary) !important;
    color: var(--md-sys-color-on-primary) !important;
  }

  .zoom-label {
    min-width: 44px;
    text-align: center;
    justify-content: center;
  }

  .draw-toggle {
    border: 1.5px solid var(--md-sys-color-outline) !important;
  }

  .active-draw {
    background: #f43f5e !important;
    color: #ffffff !important;
    border-color: #f43f5e !important;
    box-shadow: 0 0 10px rgba(244, 63, 94, 0.45);
  }

  .danger-text {
    color: #e11d48 !important;
  }

  /* Document Viewport & Canvas */
  .document-viewport {
    width: 100%;
    min-height: 480px;
    max-height: 720px;
    overflow: auto;
    background: #1b1e22;
    border-radius: 0.85rem;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: 1.5rem;
    box-sizing: border-box;
  }

  .cursor-crosshair {
    cursor: crosshair !important;
  }

  .canvas-relative-wrapper {
    position: relative;
    display: inline-block;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.55);
    border-radius: 4px;
    overflow: hidden;
    background: #ffffff;
    user-select: none;
  }

  .pdf-canvas {
    display: block;
    width: 100%;
    height: auto;
  }

  .pdf-overlay-layer {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: auto;
  }

  /* While drawing by finger the browser must not scroll or zoom the page. */
  .pdf-overlay-layer.touch-draw {
    touch-action: none;
  }

  /* Redaction Bounding Boxes */
  .redact-bbox {
    position: absolute;
    border: 2px solid;
    border-radius: 2px;
    cursor: pointer;
    transition: transform 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease;
    z-index: 12;
    box-sizing: border-box;
  }

  .bbox-names {
    border-color: #38bdf8;
    background-color: rgba(56, 189, 248, 0.28);
  }
  .bbox-addresses {
    border-color: #34d399;
    background-color: rgba(52, 211, 153, 0.28);
  }
  .bbox-ibans {
    border-color: #fbbf24;
    background-color: rgba(251, 191, 36, 0.28);
  }
  .bbox-emails {
    border-color: #a855f7;
    background-color: rgba(168, 85, 247, 0.28);
  }
  .bbox-numbers {
    border-color: #f87171;
    background-color: rgba(248, 113, 113, 0.28);
  }

  .redact-bbox.deselected {
    opacity: 0.35;
    border-style: dashed;
    background-color: transparent !important;
  }

  .redact-bbox:hover {
    transform: scale(1.02);
    z-index: 25;
    box-shadow: 0 0 10px rgba(255, 255, 255, 0.7);
  }

  /* Manual Redaction Boxes */
  .manual-redaction-box {
    position: absolute;
    border: 2px solid #f43f5e;
    background: repeating-linear-gradient(
      -45deg,
      rgba(244, 63, 94, 0.45),
      rgba(244, 63, 94, 0.45) 6px,
      rgba(15, 23, 42, 0.7) 6px,
      rgba(15, 23, 42, 0.7) 12px
    );
    z-index: 15;
    cursor: pointer;
    border-radius: 3px;
    box-sizing: border-box;
  }

  .manual-box-delete {
    position: absolute;
    top: -10px;
    right: -10px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #f43f5e;
    color: #fff;
    font-size: 13px;
    font-weight: 800;
    line-height: 18px;
    text-align: center;
    border: 1.5px solid #fff;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.6);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: auto;
    padding: 0;
  }

  .manual-box-delete:hover {
    transform: scale(1.2);
    background: #e11d48;
  }

  .drawing-rect {
    position: absolute;
    border: 2px dashed #f43f5e;
    background-color: rgba(244, 63, 94, 0.35);
    pointer-events: none;
    z-index: 30;
    box-sizing: border-box;
  }

  .small-spin {
    width: 14px;
    height: 14px;
    border-width: 2px;
  }

  .ocr-checkbox-label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.88rem;
    cursor: pointer;
    font-weight: 500;
    color: var(--md-sys-color-on-surface);
  }

  .card-title-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .card-title-row h4 {
    margin: 0;
    font-size: 1.1rem;
  }

  .file-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .file-list-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .file-list-head h4 {
    margin: 0;
    font-size: 1.05rem;
  }

  .files-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 0.75rem;
  }

  .file-card {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    background: var(--md-sys-color-surface-container-high);
    border: 2px solid transparent;
    border-radius: 0.85rem;
    cursor: pointer;
    transition: border-color 150ms ease, background 150ms ease;
  }

  .file-card:hover {
    background: var(--md-sys-color-surface-container-highest, #ececec);
  }

  .file-card.active-card {
    border-color: var(--md-sys-color-primary);
    background: var(--md-sys-color-primary-container);
  }

  .file-icon-wrap {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 8px;
    background: var(--md-sys-color-surface);
    color: var(--md-sys-color-primary);
    flex-shrink: 0;
  }

  .file-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .file-info strong {
    font-size: 0.92rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .file-meta {
    font-size: 0.78rem;
    color: var(--md-sys-color-on-surface-variant);
  }

  .delete-btn {
    all: unset;
    cursor: pointer;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    color: var(--md-sys-color-on-surface-variant);
  }

  .delete-btn:hover {
    background: rgba(0, 0, 0, 0.08);
    color: var(--md-sys-color-error);
  }

  .btn-group {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .pill {
    padding: 0.5rem 1rem;
    border: 1px solid var(--md-sys-color-outline);
    border-radius: 9999px;
    background: transparent;
    color: var(--md-sys-color-on-surface);
    cursor: pointer;
    font-weight: 500;
    font-size: 0.9rem;
    transition: all 150ms ease;
  }

  .pill.active {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
    border-color: var(--md-sys-color-primary);
  }

  .findings-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .findings-title-col h4 {
    margin: 0;
    font-size: 1.15rem;
  }

  .summary-line {
    margin: 4px 0 0;
    font-size: 0.95rem;
    color: var(--md-sys-color-on-surface-variant);
    font-weight: 500;
  }

  .quick-actions {
    display: flex;
    gap: 0.5rem;
  }

  .btn.small {
    padding: 0.45rem 0.85rem;
    font-size: 0.82rem;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--md-sys-color-outline-variant, #e0e0e0);
  }

  .selected-chip {
    background: var(--md-sys-color-primary) !important;
    color: var(--md-sys-color-on-primary) !important;
    border-color: var(--md-sys-color-primary) !important;
  }

  .chip-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
  }

  .dot-names { background: #7c4dff; }
  .dot-ibans { background: #1e88e5; }
  .dot-addresses { background: #f57c00; }
  .dot-emails { background: #43a047; }
  .dot-numbers { background: #00897b; }

  .empty-findings {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 2rem 1rem;
    color: var(--md-sys-color-on-surface-variant);
    gap: 0.5rem;
  }

  .findings-table-wrap {
    max-height: 380px;
    overflow-y: auto;
    border-radius: 0.75rem;
    border: 1px solid var(--md-sys-color-outline-variant, #e0e0e0);
  }

  .findings-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
    text-align: left;
  }

  .findings-table th {
    background: var(--md-sys-color-surface-container-high);
    padding: 0.65rem 0.85rem;
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
    position: sticky;
    top: 0;
    z-index: 2;
  }

  .findings-table td {
    padding: 0.6rem 0.85rem;
    border-bottom: 1px solid var(--md-sys-color-outline-variant, #ececec);
    vertical-align: middle;
  }

  .finding-row {
    cursor: pointer;
    transition: background 120ms ease;
  }

  .finding-row:hover {
    background: var(--md-sys-color-surface-container-highest, rgba(0, 0, 0, 0.04));
  }

  .row-disabled {
    opacity: 0.55;
  }

  .check-col {
    text-align: center;
  }

  .finding-check {
    width: 18px;
    height: 18px;
    cursor: pointer;
    accent-color: var(--md-sys-color-primary);
  }

  .cat-badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    border: 1px solid transparent;
  }

  .cat-names { background: #ede7f6; color: #512da8; border-color: #d1c4e9; }
  .cat-ibans { background: #e3f2fd; color: #1565c0; border-color: #bbdefb; }
  .cat-addresses { background: #fff3e0; color: #e65100; border-color: #ffe0b2; }
  .cat-emails { background: #e8f5e9; color: #2e7d32; border-color: #c8e6c9; }
  .cat-numbers { background: #e0f2f1; color: #00695c; border-color: #b2dfdb; }

  .value-col {
    word-break: break-all;
  }

  .entity-value {
    font-family: inherit;
    font-weight: 500;
  }

  .entity-value.strike {
    text-decoration: line-through;
    color: var(--md-sys-color-outline);
  }

  .page-col {
    text-align: right;
  }

  .page-badge {
    display: inline-block;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--md-sys-color-surface-container-high);
    font-size: 0.78rem;
    color: var(--md-sys-color-on-surface-variant);
  }

  .clickable-page {
    border: none;
    font: inherit;
    font-size: 0.78rem;
    cursor: pointer;
    transition: background 120ms ease;
  }

  .clickable-page:hover {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .action-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1.5rem;
    flex-wrap: wrap;
  }

  .status-col {
    flex: 1;
    min-width: 220px;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .status-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .status-msg {
    font-size: 0.92rem;
    font-weight: 500;
    color: var(--md-sys-color-on-surface);
  }

  .spinner-dot {
    width: 16px;
    height: 16px;
    border: 2px solid var(--md-sys-color-primary);
    border-top-color: transparent;
    border-radius: 50%;
    animation: spin 700ms linear infinite;
  }

  .ocr-btn-spinner {
    width: 14px;
    height: 14px;
    border: 2px solid currentColor;
    border-top-color: transparent;
    border-radius: 50%;
    animation: spin 600ms linear infinite;
    display: inline-block;
    flex-shrink: 0;
  }

  .viewport-progress-banner {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.65rem 1rem;
    background: rgba(27, 30, 34, 0.95);
    border: 1px solid var(--md-sys-color-primary, #38bdf8);
    border-radius: 0.6rem;
    margin-bottom: 0.75rem;
    color: var(--md-sys-color-on-surface, #f8fafc);
    font-size: 0.85rem;
    box-shadow: 0 4px 15px rgba(0, 0, 0, 0.35);
  }

  .viewport-progress-banner .progress-msg {
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 45%;
  }

  .viewport-progress-banner .progress-track {
    flex: 1;
    height: 7px;
    background: rgba(255, 255, 255, 0.15);
    border-radius: 4px;
    overflow: hidden;
  }

  .viewport-progress-banner .progress-fill {
    height: 100%;
    background: linear-gradient(90deg, #38bdf8, #818cf8);
    transition: width 0.2s ease-out;
  }

  .viewport-progress-banner .progress-pct {
    font-weight: 600;
    min-width: 42px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-primary, #38bdf8);
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .progress-bar-bg {
    width: 100%;
    height: 6px;
    border-radius: 3px;
    background: var(--md-sys-color-outline-variant, #e0e0e0);
    overflow: hidden;
  }

  .progress-bar-fill {
    height: 100%;
    background: var(--md-sys-color-primary);
    transition: width 200ms ease;
  }

  .primary-action {
    padding: 0.85rem 1.75rem;
    font-size: 0.95rem;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1.5rem;
    border-radius: 9999px;
    border: none;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 150ms ease;
  }

  .btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .btn.primary {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .btn.accent {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .btn.secondary {
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }

  .hint {
    font-size: 0.85rem;
    color: var(--md-sys-color-on-surface-variant);
    line-height: 1.45;
  }

  .muted {
    color: var(--md-sys-color-on-surface-variant);
  }
</style>
