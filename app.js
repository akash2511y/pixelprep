(() => {
  'use strict';

  const ALLOWED_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/bmp',
    'image/x-ms-bmp',
  ]);

  const ALLOWED_EXT_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;

  const FORMAT_META = {
    'image/jpeg': { ext: 'jpg', label: 'JPEG', supportsQuality: true, supportsAlpha: false },
    'image/png': { ext: 'png', label: 'PNG', supportsQuality: false, supportsAlpha: true },
    'image/webp': { ext: 'webp', label: 'WebP', supportsQuality: true, supportsAlpha: true },
  };

  const DEFAULT_SETTINGS = {
    mode: 'dimensions', // 'dimensions' | 'scale' | 'presets'
    width: 1280,
    height: 720,
    lockAspect: true,
    lastEditedAxis: 'width', // 'width' | 'height'
    scale: 50,
    presetId: 'ig-square',
    presetWidth: 1080,
    presetHeight: 1080,
    presetFit: 'cover', // 'cover' | 'contain' | 'stretch'
    noUpscale: false,
    format: 'image/webp',
    quality: 85,
    bgColor: '#ffffff',
  };

  const state = {
    items: [],
    settings: { ...DEFAULT_SETTINGS },
    nextId: 1,
    jobId: 0,
    reprocessTimer: null,
    dragDepth: 0,
    activeModalId: null,
    isZipping: false,
    webpSupported: true,
  };

  // DOM References
  const el = {
    fileInput: document.getElementById('file-input'),
    dropzone: document.getElementById('dropzone'),
    dragOverlay: document.getElementById('drag-overlay'),
    queueToolbar: document.getElementById('queue-toolbar'),
    queueHeading: document.getElementById('queue-heading'),
    processingIndicator: document.getElementById('processing-indicator'),
    imageList: document.getElementById('image-list'),

    modeButtons: document.querySelectorAll('.seg-btn[data-mode]'),
    panelDimensions: document.getElementById('panel-dimensions'),
    panelScale: document.getElementById('panel-scale'),
    panelPresets: document.getElementById('panel-presets'),

    inputWidth: document.getElementById('input-width'),
    inputHeight: document.getElementById('input-height'),
    btnLockAspect: document.getElementById('btn-lock-aspect'),
    aspectStatus: document.getElementById('aspect-status'),

    scaleChips: document.querySelectorAll('.chip-btn[data-scale]'),
    inputScale: document.getElementById('input-scale'),
    rangeScale: document.getElementById('range-scale'),

    presetButtons: document.querySelectorAll('.preset-btn[data-preset]'),
    fitButtons: document.querySelectorAll('.mini-seg-btn[data-fit]'),

    chkNoUpscale: document.getElementById('chk-no-upscale'),

    formatButtons: document.querySelectorAll('.format-btn[data-format]'),
    qualityControl: document.getElementById('quality-control'),
    rangeQuality: document.getElementById('range-quality'),
    qualityValue: document.getElementById('quality-value'),
    pngNote: document.getElementById('png-note'),
    bgColorControl: document.getElementById('bg-color-control'),
    swatchButtons: document.querySelectorAll('.swatch-btn[data-bg]'),

    btnReset: document.getElementById('btn-reset-settings'),
    btnAddMore: document.getElementById('btn-add-more'),
    btnClearAll: document.getElementById('btn-clear-all'),
    btnClearMobile: document.getElementById('btn-clear-mobile'),

    summaryCount: document.getElementById('summary-count'),
    summaryOriginal: document.getElementById('summary-original'),
    summaryNew: document.getElementById('summary-new'),
    summaryDelta: document.getElementById('summary-delta'),
    btnDownloadZip: document.getElementById('btn-download-zip'),
    btnDownloadZipLabel: document.getElementById('btn-download-zip-label'),

    mobileExportBar: document.getElementById('mobile-export-bar'),
    mobileSummaryCount: document.getElementById('mobile-summary-count'),
    mobileSummarySizes: document.getElementById('mobile-summary-sizes'),
    btnDownloadZipMobile: document.getElementById('btn-download-zip-mobile'),
    btnDownloadZipMobileLabel: document.getElementById('btn-download-zip-mobile-label'),

    modal: document.getElementById('preview-modal'),
    modalBackdrop: document.getElementById('modal-backdrop'),
    btnCloseModal: document.getElementById('btn-close-modal'),
    modalTitle: document.getElementById('modal-title'),
    modalSubtitle: document.getElementById('modal-subtitle'),
    modalStats: document.getElementById('modal-stats'),
    btnModalDownload: document.getElementById('btn-modal-download'),
    compareStage: document.getElementById('compare-stage'),
    compareBefore: document.getElementById('compare-before'),
    compareAfter: document.getElementById('compare-after'),
    compareAfterClip: document.getElementById('compare-after-clip'),
    compareDivider: document.getElementById('compare-divider'),
    compareSlider: document.getElementById('compare-slider'),

    toastContainer: document.getElementById('toast-container'),
  };

  // =========================================================================
  // Utilities
  // =========================================================================

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const val = bytes / Math.pow(1024, i);
    return `${val >= 100 || i === 0 ? Math.round(val) : val.toFixed(1)} ${units[i]}`;
  }

  function formatDelta(origBytes, newBytes) {
    if (!origBytes || !Number.isFinite(newBytes)) {
      return { text: '—', cls: 'neutral' };
    }
    const rawPct = ((newBytes - origBytes) / origBytes) * 100;
    const diffPct = Math.round(rawPct);
    if (diffPct <= -100 && newBytes > 0) return { text: '-99.9%', cls: 'savings' };
    if (diffPct < 0) return { text: `${diffPct}%`, cls: 'savings' };
    if (diffPct > 0) return { text: `+${diffPct}%`, cls: 'increase' };
    return { text: '0%', cls: 'neutral' };
  }

  function clampInt(val, min, max, fallback) {
    const num = Math.round(Number(val));
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function getBaseName(filename) {
    const dot = filename.lastIndexOf('.');
    return dot > 0 ? filename.slice(0, dot) : filename;
  }

  function getSourceExt(item) {
    const dot = item.name.lastIndexOf('.');
    if (dot > 0) return item.name.slice(dot + 1).toUpperCase().replace('JPEG', 'JPG');
    if (item.type && item.type.includes('/')) {
      return item.type.split('/')[1].toUpperCase().replace('JPEG', 'JPG');
    }
    return 'IMG';
  }

  function getOutputFilename(item, mimeType) {
    const base = getBaseName(item.name).replace(/[^\w\- .()]/g, '_').trim() || 'image';
    const ext = FORMAT_META[mimeType]?.ext || 'webp';
    const dims = item.outWidth && item.outHeight ? `-${item.outWidth}x${item.outHeight}` : '';
    return `${base}${dims}.${ext}`;
  }

  function isSupportedImageFile(file) {
    if (!file) return false;
    if (file.type && ALLOWED_TYPES.has(file.type.toLowerCase())) return true;
    return ALLOWED_EXT_RE.test(file.name || '');
  }

  function isGifFile(file) {
    return file.type === 'image/gif' || /\.gif$/i.test(file.name || '');
  }

  function showToast(message, type = 'info', duration = 3200) {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    window.setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 180ms ease';
      window.setTimeout(() => toast.remove(), 200);
    }, duration);
  }

  function updateSliderTrack(input) {
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const val = Number(input.value);
    const pct = ((val - min) / (max - min)) * 100;
    input.style.background = `linear-gradient(to right, var(--accent) 0%, var(--accent) ${pct}%, #23272f ${pct}%, #23272f 100%)`;
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Delay revocation slightly so mobile browsers start downloading cleanly
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // Detect browser WebP encoding capability
  function detectWebpSupport() {
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      return c.toDataURL('image/webp').startsWith('data:image/webp');
    } catch {
      return false;
    }
  }

  // =========================================================================
  // Image Loading & Canvas Processing
  // =========================================================================

  async function decodeImage(file) {
    // Prefer createImageBitmap with EXIF orientation support for phone photos
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return {
          width: bitmap.width,
          height: bitmap.height,
          source: bitmap,
          isBitmap: true,
        };
      } catch {
        // Fallback below for browsers that reject options or BMP/GIF edge cases
      }
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not decode image file'));
        image.src = url;
      });
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        source: img,
        isBitmap: false,
        objectUrl: url,
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  function releaseDecoded(decoded) {
    if (!decoded) return;
    if (decoded.isBitmap && typeof decoded.source.close === 'function') {
      decoded.source.close();
    }
    if (decoded.objectUrl) {
      URL.revokeObjectURL(decoded.objectUrl);
    }
  }

  function computeRenderPlan(origW, origH, settings) {
    const aspect = origW / origH;
    let outW = origW;
    let outH = origH;
    let fit = 'stretch';

    if (settings.mode === 'scale') {
      const factor = Math.max(0.05, Math.min(4, settings.scale / 100));
      outW = Math.max(1, Math.round(origW * factor));
      outH = Math.max(1, Math.round(origH * factor));
    } else if (settings.mode === 'presets') {
      outW = clampInt(settings.presetWidth, 1, 16384, 1080);
      outH = clampInt(settings.presetHeight, 1, 16384, 1080);
      fit = settings.presetFit;
    } else {
      // Exact pixel dimensions mode
      const targetW = clampInt(settings.width, 1, 16384, origW);
      const targetH = clampInt(settings.height, 1, 16384, origH);

      if (settings.lockAspect) {
        if (settings.lastEditedAxis === 'height') {
          outH = targetH;
          outW = Math.max(1, Math.round(targetH * aspect));
        } else {
          outW = targetW;
          outH = Math.max(1, Math.round(targetW / aspect));
        }
      } else {
        outW = targetW;
        outH = targetH;
      }
    }

    // Optional: prevent upscaling smaller images
    if (settings.noUpscale && (outW > origW || outH > origH)) {
      if (settings.mode === 'presets' && fit !== 'stretch') {
        const shrink = Math.min(origW / outW, origH / outH);
        if (shrink < 1) {
          outW = Math.max(1, Math.round(outW * shrink));
          outH = Math.max(1, Math.round(outH * shrink));
        }
      } else {
        const scale = Math.min(origW / outW, origH / outH, 1);
        outW = Math.max(1, Math.round(outW * scale));
        outH = Math.max(1, Math.round(outH * scale));
      }
    }

    return { outW, outH, fit };
  }

  function canvasToBlobAsync(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Image encoding failed (try smaller dimensions)'));
              return;
            }
            resolve(blob);
          },
          mimeType,
          quality
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  async function processSingleItem(item, settings) {
    const plan = computeRenderPlan(item.origWidth, item.origHeight, settings);
    const { outW, outH, fit } = plan;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: FORMAT_META[settings.format].supportsAlpha });
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Fill background for JPEG (no alpha channel) so transparent PNG/WebP/GIF stay clean
    if (!FORMAT_META[settings.format].supportsAlpha) {
      ctx.fillStyle = settings.bgColor || '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
    }

    const src = item.decoded.source;
    const sw = item.origWidth;
    const sh = item.origHeight;

    if (fit === 'cover') {
      const targetRatio = outW / outH;
      const srcRatio = sw / sh;
      let sx = 0;
      let sy = 0;
      let cropW = sw;
      let cropH = sh;

      if (srcRatio > targetRatio) {
        cropW = sh * targetRatio;
        sx = (sw - cropW) / 2;
      } else if (srcRatio < targetRatio) {
        cropH = sw / targetRatio;
        sy = (sh - cropH) / 2;
      }

      ctx.drawImage(src, sx, sy, cropW, cropH, 0, 0, outW, outH);
    } else if (fit === 'contain') {
      const scale = Math.min(outW / sw, outH / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      const dx = (outW - dw) / 2;
      const dy = (outH - dh) / 2;
      ctx.drawImage(src, 0, 0, sw, sh, dx, dy, dw, dh);
    } else {
      ctx.drawImage(src, 0, 0, sw, sh, 0, 0, outW, outH);
    }

    const quality = FORMAT_META[settings.format].supportsQuality
      ? Math.max(0.1, Math.min(1, settings.quality / 100))
      : undefined;

    const blob = await canvasToBlobAsync(canvas, settings.format, quality);

    // Free canvas backing store promptly for large mobile batches
    canvas.width = 0;
    canvas.height = 0;

    return {
      blob,
      mimeType: blob.type || settings.format,
      outWidth: outW,
      outHeight: outH,
      fit,
    };
  }

  function scheduleReprocess(delay = 110) {
    window.clearTimeout(state.reprocessTimer);
    if (state.items.length === 0) {
      updateSummary();
      return;
    }
    el.processingIndicator.classList.remove('hidden');
    state.reprocessTimer = window.setTimeout(() => {
      runBatchProcess();
    }, delay);
  }

  async function runBatchProcess() {
    const jobId = ++state.jobId;
    const settingsSnapshot = { ...state.settings };
    el.processingIndicator.classList.toggle('hidden', state.items.length === 0);

    for (const item of state.items) {
      if (jobId !== state.jobId) return;
      if (item.loadError || !item.decoded) continue;

      try {
        const result = await processSingleItem(item, settingsSnapshot);
        if (jobId !== state.jobId) return;

        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        item.outBlob = result.blob;
        item.outMime = result.mimeType;
        item.outSize = result.blob.size;
        item.outWidth = result.outWidth;
        item.outHeight = result.outHeight;
        item.outFit = result.fit;
        item.processError = null;
        item.previewUrl = URL.createObjectURL(result.blob);

        updateCardUI(item);
        if (state.activeModalId === item.id) {
          refreshModalContent(item);
        }
      } catch (err) {
        if (jobId !== state.jobId) return;
        item.processError = err.message || 'Processing failed';
        updateCardUI(item);
      }
    }

    if (jobId === state.jobId) {
      el.processingIndicator.classList.add('hidden');
      updateSummary();
    }
  }

  // =========================================================================
  // Adding / Removing Images
  // =========================================================================

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const valid = [];
    let rejected = 0;

    for (const f of files) {
      if (isSupportedImageFile(f)) {
        valid.push(f);
      } else {
        rejected++;
      }
    }

    if (rejected > 0) {
      showToast(
        `${rejected} unsupported file${rejected > 1 ? 's' : ''} skipped. Use JPG, PNG, WebP, GIF, or BMP.`,
        'error'
      );
    }

    if (valid.length === 0) return;

    const isFirstBatch = state.items.length === 0;
    const added = [];

    for (const file of valid) {
      const id = state.nextId++;
      const origPreviewUrl = URL.createObjectURL(file);
      const item = {
        id,
        file,
        name: file.name || `image-${id}`,
        type: file.type || '',
        origSize: file.size,
        origWidth: 0,
        origHeight: 0,
        origPreviewUrl,
        isGif: isGifFile(file),
        decoded: null,
        outBlob: null,
        outMime: state.settings.format,
        outSize: null,
        outWidth: 0,
        outHeight: 0,
        outFit: 'stretch',
        previewUrl: null,
        loadError: null,
        processError: null,
      };

      try {
        const decoded = await decodeImage(file);
        item.decoded = decoded;
        item.origWidth = decoded.width;
        item.origHeight = decoded.height;
      } catch (err) {
        item.loadError = err.message || 'Unreadable image';
      }

      state.items.push(item);
      added.push(item);
    }

    // Seed width/height aspect reference from the first successfully decoded image
    if (isFirstBatch) {
      const firstValid = added.find((it) => it.decoded);
      if (firstValid && state.settings.lockAspect) {
        const aspect = firstValid.origWidth / firstValid.origHeight;
        state.settings.height = Math.max(1, Math.round(state.settings.width / aspect));
        el.inputHeight.value = String(state.settings.height);
      }
    }

    renderQueueStructure();
    added.forEach((item) => {
      const card = createCardElement(item);
      el.imageList.appendChild(card);
    });

    updateSummary();
    runBatchProcess();
  }

  function removeItem(id) {
    const idx = state.items.findIndex((it) => it.id === id);
    if (idx === -1) return;
    const [item] = state.items.splice(idx, 1);
    cleanupItemResources(item);

    const card = el.imageList.querySelector(`[data-item-id="${id}"]`);
    if (card) card.remove();

    if (state.activeModalId === id) {
      closeModal();
    }

    renderQueueStructure();
    updateSummary();
  }

  function clearAll() {
    state.jobId++;
    window.clearTimeout(state.reprocessTimer);
    for (const item of state.items) {
      cleanupItemResources(item);
    }
    state.items = [];
    el.imageList.innerHTML = '';
    el.processingIndicator.classList.add('hidden');
    closeModal();
    renderQueueStructure();
    updateSummary();
  }

  function cleanupItemResources(item) {
    if (item.origPreviewUrl) URL.revokeObjectURL(item.origPreviewUrl);
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    releaseDecoded(item.decoded);
  }

  // =========================================================================
  // UI Rendering
  // =========================================================================

  function renderQueueStructure() {
    const hasItems = state.items.length > 0;
    el.dropzone.classList.toggle('is-compact', hasItems);
    el.queueToolbar.classList.toggle('hidden', !hasItems);
    el.btnClearAll.classList.toggle('hidden', !hasItems);
    el.mobileExportBar.classList.toggle('hidden', !hasItems);
    el.queueHeading.textContent = hasItems
      ? `Queue (${state.items.length})`
      : 'Queue';
    updateAspectHelperText();
  }

  function createCardElement(item) {
    const card = document.createElement('article');
    card.className = 'image-card';
    card.dataset.itemId = String(item.id);

    card.innerHTML = `
      <button type="button" class="thumb-btn" data-action="preview" aria-label="Compare original and output for ${escapeAttr(item.name)}">
        <img src="${item.origPreviewUrl}" alt="${escapeAttr(item.name)}">
        <span class="thumb-zoom-hint" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8"/>
            <line x1="21" y1="21" x2="16.65" y2="16.65"/>
            <line x1="11" y1="8" x2="11" y2="14"/>
            <line x1="8" y1="11" x2="14" y2="11"/>
          </svg>
        </span>
      </button>
      <div class="card-body">
        <div class="card-top">
          <div class="card-name-wrap">
            <p class="card-filename" title="${escapeAttr(item.name)}">${escapeHtml(item.name)}</p>
            <div class="card-meta-tags">
              <span class="format-tag" data-role="format-tag"></span>
              ${item.isGif ? '<span class="gif-note" title="GIF animation is flattened to its first frame">Static frame</span>' : ''}
            </div>
          </div>
          <button type="button" class="remove-btn" data-action="remove" aria-label="Remove ${escapeAttr(item.name)}" title="Remove">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
        <div class="card-metrics" data-role="metrics">
          <div class="metric-pair-group">
            <span class="metric-item" data-role="dims"></span>
            <span class="metric-item" data-role="sizes"></span>
            <span class="delta-badge neutral" data-role="delta">…</span>
          </div>
          <div class="card-actions">
            <button type="button" class="dl-btn" data-action="download" disabled>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span>Download</span>
            </button>
          </div>
        </div>
      </div>
    `;

    card.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      if (action === 'remove') removeItem(item.id);
      if (action === 'download' && item.outBlob) {
        triggerDownloadBlob(item.outBlob, getOutputFilename(item, item.outMime));
      }
      if (action === 'preview' && !item.loadError) {
        openModal(item.id);
      }
    });

    updateCardElement(card, item);
    return card;
  }

  function updateCardUI(item) {
    const card = el.imageList.querySelector(`[data-item-id="${item.id}"]`);
    if (card) updateCardElement(card, item);
  }

  function updateCardElement(card, item) {
    const img = card.querySelector('.thumb-btn img');
    const formatTag = card.querySelector('[data-role="format-tag"]');
    const dimsEl = card.querySelector('[data-role="dims"]');
    const sizesEl = card.querySelector('[data-role="sizes"]');
    const deltaEl = card.querySelector('[data-role="delta"]');
    const dlBtn = card.querySelector('[data-action="download"]');

    const targetExt = (FORMAT_META[item.outMime || state.settings.format]?.ext || 'webp').toUpperCase();
    formatTag.innerHTML = `${getSourceExt(item)} → <strong>${targetExt}</strong>`;

    if (item.loadError) {
      dimsEl.textContent = item.loadError;
      dimsEl.classList.add('card-error');
      sizesEl.textContent = formatBytes(item.origSize);
      deltaEl.classList.add('hidden');
      dlBtn.disabled = true;
      return;
    }

    if (item.previewUrl) {
      img.src = item.previewUrl;
    }

    if (item.processError) {
      dimsEl.textContent = item.processError;
      dimsEl.classList.add('card-error');
      sizesEl.textContent = '';
      deltaEl.classList.add('hidden');
      dlBtn.disabled = true;
      return;
    }

    dimsEl.classList.remove('card-error');
    const origDims = `${item.origWidth}×${item.origHeight}`;
    const newDims = item.outWidth && item.outHeight ? `${item.outWidth}×${item.outHeight}` : '…';
    dimsEl.innerHTML = `<span>${origDims}</span><span class="metric-arrow">→</span><span class="metric-new">${newDims}</span>`;

    const origSize = formatBytes(item.origSize);
    const newSize = item.outSize != null ? formatBytes(item.outSize) : '…';
    sizesEl.innerHTML = `<span>${origSize}</span><span class="metric-arrow">→</span><span class="metric-new">${newSize}</span>`;

    if (item.outSize != null) {
      const delta = formatDelta(item.origSize, item.outSize);
      deltaEl.textContent = delta.text;
      deltaEl.className = `delta-badge ${delta.cls}`;
      deltaEl.classList.remove('hidden');
      dlBtn.disabled = false;
    } else {
      deltaEl.textContent = '…';
      deltaEl.className = 'delta-badge neutral';
      dlBtn.disabled = true;
    }
  }

  function updateSummary() {
    const validItems = state.items.filter((it) => !it.loadError);
    const readyItems = validItems.filter((it) => it.outBlob != null);
    const count = validItems.length;

    const origTotal = validItems.reduce((sum, it) => sum + (it.origSize || 0), 0);
    const newTotal = readyItems.reduce((sum, it) => sum + (it.outSize || 0), 0);
    const allReady = count > 0 && readyItems.length === count;

    el.summaryCount.textContent = String(count);
    el.summaryOriginal.textContent = count > 0 ? formatBytes(origTotal) : '—';
    el.summaryNew.textContent = readyItems.length > 0 ? formatBytes(newTotal) : '—';

    if (allReady) {
      const delta = formatDelta(origTotal, newTotal);
      el.summaryDelta.textContent = delta.text;
      el.summaryDelta.className = `delta-badge ${delta.cls}`;
    } else {
      el.summaryDelta.textContent = '—';
      el.summaryDelta.className = 'delta-badge neutral';
    }

    const canExport = readyItems.length > 0 && !state.isZipping;
    el.btnDownloadZip.disabled = !canExport;
    el.btnDownloadZipMobile.disabled = !canExport;

    // Mobile bar copy
    el.mobileSummaryCount.textContent = `${count} image${count === 1 ? '' : 's'}`;
    if (readyItems.length > 0) {
      const delta = allReady ? ` (${formatDelta(origTotal, newTotal).text})` : '';
      el.mobileSummarySizes.textContent = `${formatBytes(origTotal)} → ${formatBytes(newTotal)}${delta}`;
    } else {
      el.mobileSummarySizes.textContent = 'Calculating…';
    }
  }

  function updateAspectHelperText() {
    if (!state.settings.lockAspect) {
      el.aspectStatus.textContent = 'Aspect ratio unlocked — images stretch to exact W × H.';
      return;
    }

    const valid = state.items.filter((it) => it.decoded);
    if (valid.length > 1) {
      const refRatio = valid[0].origWidth / valid[0].origHeight;
      const mixed = valid.some((it) => Math.abs(it.origWidth / it.origHeight - refRatio) > 0.02);
      if (mixed) {
        const axis = state.settings.lastEditedAxis === 'height' ? 'height' : 'width';
        el.aspectStatus.textContent = `Locked to ${axis} — each image keeps its own aspect ratio.`;
        return;
      }
    }

    el.aspectStatus.textContent = 'Aspect ratio locked — edits keep each image proportional.';
  }

  function syncControlsFromSettings() {
    const s = state.settings;

    // Mode tabs & panels
    el.modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === s.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    el.panelDimensions.classList.toggle('hidden', s.mode !== 'dimensions');
    el.panelScale.classList.toggle('hidden', s.mode !== 'scale');
    el.panelPresets.classList.toggle('hidden', s.mode !== 'presets');

    // Dimensions
    el.inputWidth.value = String(s.width);
    el.inputHeight.value = String(s.height);
    el.btnLockAspect.classList.toggle('locked', s.lockAspect);
    el.btnLockAspect.setAttribute('aria-pressed', String(s.lockAspect));
    el.btnLockAspect.title = s.lockAspect
      ? 'Aspect ratio locked (click to unlock)'
      : 'Aspect ratio unlocked (click to lock)';
    updateAspectHelperText();

    // Scale
    el.inputScale.value = String(s.scale);
    el.rangeScale.value = String(Math.min(200, Math.max(5, s.scale)));
    updateSliderTrack(el.rangeScale);
    el.scaleChips.forEach((chip) => {
      chip.classList.toggle('active', Number(chip.dataset.scale) === s.scale);
    });

    // Presets
    el.presetButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === s.presetId);
    });
    el.fitButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.fit === s.presetFit);
    });

    el.chkNoUpscale.checked = s.noUpscale;

    // Format
    el.formatButtons.forEach((btn) => {
      const active = btn.dataset.format === s.format;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    const meta = FORMAT_META[s.format];
    el.qualityControl.classList.toggle('hidden', !meta.supportsQuality);
    el.pngNote.classList.toggle('hidden', meta.supportsQuality);
    el.bgColorControl.classList.toggle('hidden', meta.supportsAlpha);

    el.rangeQuality.value = String(s.quality);
    el.qualityValue.textContent = `${s.quality}%`;
    updateSliderTrack(el.rangeQuality);

    el.swatchButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bg === s.bgColor);
    });
  }

  // =========================================================================
  // Batch ZIP Export (JSZip)
  // =========================================================================

  async function downloadAllAsZip() {
    if (state.isZipping) return;

    if (typeof window.JSZip !== 'function') {
      showToast('ZIP library failed to load. Try downloading images individually.', 'error');
      return;
    }

    const ready = state.items.filter((it) => !it.loadError && it.outBlob);
    if (ready.length === 0) return;

    state.isZipping = true;
    updateSummary();
    el.btnDownloadZipLabel.textContent = `Packing ZIP…`;
    el.btnDownloadZipMobileLabel.textContent = `…`;

    try {
      const zip = new window.JSZip();
      const usedNames = new Map();

      for (let i = 0; i < ready.length; i++) {
        const item = ready[i];
        let name = getOutputFilename(item, item.outMime);
        const lower = name.toLowerCase();
        const count = usedNames.get(lower) || 0;
        usedNames.set(lower, count + 1);
        if (count > 0) {
          const dot = name.lastIndexOf('.');
          name = dot > 0
            ? `${name.slice(0, dot)} (${count + 1})${name.slice(dot)}`
            : `${name} (${count + 1})`;
        }

        zip.file(name, item.outBlob);
        el.btnDownloadZipLabel.textContent = `Packing ${i + 1}/${ready.length}…`;
      }

      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' },
        (meta) => {
          const pct = Math.round(meta.percent);
          el.btnDownloadZipLabel.textContent = `Creating ZIP… ${pct}%`;
          el.btnDownloadZipMobileLabel.textContent = `${pct}%`;
        }
      );

      const stamp = new Date().toISOString().slice(0, 10);
      triggerDownloadBlob(zipBlob, `pixelprep-${ready.length}-images-${stamp}.zip`);
      showToast(`ZIP ready (${ready.length} image${ready.length === 1 ? '' : 's'}).`, 'success');
    } catch (err) {
      showToast(`ZIP creation failed: ${err.message || 'Unknown error'}`, 'error');
    } finally {
      state.isZipping = false;
      el.btnDownloadZipLabel.textContent = 'Download All as ZIP';
      el.btnDownloadZipMobileLabel.textContent = 'ZIP';
      updateSummary();
    }
  }

  // =========================================================================
  // Before / After Comparison Modal
  // =========================================================================

  function openModal(itemId) {
    const item = state.items.find((it) => it.id === itemId);
    if (!item || item.loadError) return;

    state.activeModalId = item.id;
    el.compareSlider.value = '50';
    applyCompareSplit(50);
    refreshModalContent(item);
    el.modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    el.btnCloseModal.focus();
  }

  function refreshModalContent(item) {
    el.modalTitle.textContent = item.name;
    el.compareBefore.src = item.origPreviewUrl;
    el.compareAfter.src = item.previewUrl || item.origPreviewUrl;

    const targetExt = (FORMAT_META[item.outMime || state.settings.format]?.ext || 'webp').toUpperCase();
    const outDims = item.outWidth && item.outHeight ? `${item.outWidth}×${item.outHeight}` : '…';
    el.modalSubtitle.textContent = `${item.origWidth}×${item.origHeight} (${getSourceExt(item)}) → ${outDims} (${targetExt})`;

    if (item.outSize != null) {
      const delta = formatDelta(item.origSize, item.outSize);
      el.modalStats.textContent = `${formatBytes(item.origSize)} → ${formatBytes(item.outSize)} (${delta.text})`;
      el.btnModalDownload.disabled = false;
    } else {
      el.modalStats.textContent = 'Processing…';
      el.btnModalDownload.disabled = true;
    }

    if (item.origWidth && item.origHeight) {
      const ratio = item.origWidth / item.origHeight;
      el.compareStage.style.aspectRatio = `${Math.max(0.5, Math.min(2.6, ratio))}`;
    }
  }

  function applyCompareSplit(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct)));
    el.compareAfterClip.style.clipPath = `inset(0 0 0 ${clamped}%)`;
    el.compareDivider.style.left = `${clamped}%`;
  }

  function closeModal() {
    state.activeModalId = null;
    el.modal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  // =========================================================================
  // Escaping helpers
  // =========================================================================

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/"/g, '&quot;');
  }

  // =========================================================================
  // Event Wiring
  // =========================================================================

  function getReferenceAspect() {
    const first = state.items.find((it) => it.decoded);
    if (first && first.origWidth > 0 && first.origHeight > 0) {
      return first.origWidth / first.origHeight;
    }
    const w = Number(state.settings.width) || 16;
    const h = Number(state.settings.height) || 9;
    return w / h;
  }

  function bindEvents() {
    // File picker triggers
    el.dropzone.addEventListener('click', () => el.fileInput.click());
    el.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileInput.click();
      }
    });
    el.btnAddMore.addEventListener('click', () => el.fileInput.click());

    el.fileInput.addEventListener('change', () => {
      if (el.fileInput.files?.length) {
        handleFiles(el.fileInput.files);
      }
      // Reset value so picking the same file again still triggers 'change'
      el.fileInput.value = '';
    });

    // Dropzone drag feedback
    el.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.dropzone.classList.add('is-dragover');
    });
    el.dropzone.addEventListener('dragleave', () => {
      el.dropzone.classList.remove('is-dragover');
    });
    el.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.dropzone.classList.remove('is-dragover');
      el.dragOverlay.classList.remove('visible');
      state.dragDepth = 0;
      if (e.dataTransfer?.files?.length) {
        handleFiles(e.dataTransfer.files);
      }
    });

    // Global window drag & drop overlay
    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      state.dragDepth++;
      el.dragOverlay.classList.add('visible');
    });
    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
    });
    window.addEventListener('dragleave', () => {
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) {
        el.dragOverlay.classList.remove('visible');
      }
    });
    window.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      state.dragDepth = 0;
      el.dragOverlay.classList.remove('visible');
      handleFiles(e.dataTransfer.files);
    });

    // Resize mode tabs
    el.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.mode = btn.dataset.mode;
        syncControlsFromSettings();
        scheduleReprocess(40);
      });
    });

    // Dimensions inputs + aspect lock
    el.inputWidth.addEventListener('input', () => {
      const val = clampInt(el.inputWidth.value, 1, 16384, null);
      if (val === null) return;
      const prevAspect = getReferenceAspect();
      state.settings.width = val;
      state.settings.lastEditedAxis = 'width';
      if (state.settings.lockAspect && prevAspect > 0) {
        state.settings.height = Math.max(1, Math.round(val / prevAspect));
        el.inputHeight.value = String(state.settings.height);
      }
      updateAspectHelperText();
      scheduleReprocess(130);
    });

    el.inputHeight.addEventListener('input', () => {
      const val = clampInt(el.inputHeight.value, 1, 16384, null);
      if (val === null) return;
      const prevAspect = getReferenceAspect();
      state.settings.height = val;
      state.settings.lastEditedAxis = 'height';
      if (state.settings.lockAspect && prevAspect > 0) {
        state.settings.width = Math.max(1, Math.round(val * prevAspect));
        el.inputWidth.value = String(state.settings.width);
      }
      updateAspectHelperText();
      scheduleReprocess(130);
    });

    el.btnLockAspect.addEventListener('click', () => {
      state.settings.lockAspect = !state.settings.lockAspect;
      if (state.settings.lockAspect) {
        const aspect = getReferenceAspect();
        state.settings.height = Math.max(1, Math.round(state.settings.width / aspect));
        el.inputHeight.value = String(state.settings.height);
      }
      syncControlsFromSettings();
      scheduleReprocess(40);
    });

    // Scale mode
    el.scaleChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        state.settings.scale = Number(chip.dataset.scale);
        syncControlsFromSettings();
        scheduleReprocess(40);
      });
    });

    el.rangeScale.addEventListener('input', () => {
      state.settings.scale = Number(el.rangeScale.value);
      el.inputScale.value = String(state.settings.scale);
      updateSliderTrack(el.rangeScale);
      el.scaleChips.forEach((c) => {
        c.classList.toggle('active', Number(c.dataset.scale) === state.settings.scale);
      });
      scheduleReprocess(110);
    });

    el.inputScale.addEventListener('input', () => {
      const val = clampInt(el.inputScale.value, 5, 400, null);
      if (val === null) return;
      state.settings.scale = val;
      el.rangeScale.value = String(Math.min(200, Math.max(5, val)));
      updateSliderTrack(el.rangeScale);
      el.scaleChips.forEach((c) => {
        c.classList.toggle('active', Number(c.dataset.scale) === val);
      });
      scheduleReprocess(130);
    });

    // Presets
    el.presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.presetId = btn.dataset.preset;
        state.settings.presetWidth = Number(btn.dataset.width);
        state.settings.presetHeight = Number(btn.dataset.height);
        syncControlsFromSettings();
        scheduleReprocess(40);
      });
    });

    el.fitButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.presetFit = btn.dataset.fit;
        syncControlsFromSettings();
        scheduleReprocess(40);
      });
    });

    // No upscale toggle
    el.chkNoUpscale.addEventListener('change', () => {
      state.settings.noUpscale = el.chkNoUpscale.checked;
      scheduleReprocess(40);
    });

    // Format buttons
    el.formatButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const format = btn.dataset.format;
        if (format === 'image/webp' && !state.webpSupported) {
          showToast('WebP encoding is not supported in this browser; using JPEG instead.', 'error');
          state.settings.format = 'image/jpeg';
        } else {
          state.settings.format = format;
        }
        syncControlsFromSettings();
        scheduleReprocess(40);
      });
    });

    // Quality slider
    el.rangeQuality.addEventListener('input', () => {
      state.settings.quality = clampInt(el.rangeQuality.value, 10, 100, 85);
      el.qualityValue.textContent = `${state.settings.quality}%`;
      updateSliderTrack(el.rangeQuality);
      scheduleReprocess(100);
    });

    // Transparency background fill swatches (JPEG)
    el.swatchButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.bgColor = btn.dataset.bg;
        syncControlsFromSettings();
        scheduleReprocess(40);
      });
    });

    // Reset settings
    el.btnReset.addEventListener('click', () => {
      state.settings = { ...DEFAULT_SETTINGS };
      if (!state.webpSupported) state.settings.format = 'image/jpeg';
      const first = state.items.find((it) => it.decoded);
      if (first) {
        const aspect = first.origWidth / first.origHeight;
        state.settings.height = Math.max(1, Math.round(state.settings.width / aspect));
      }
      syncControlsFromSettings();
      scheduleReprocess(40);
      showToast('Settings reset to defaults.', 'info', 2000);
    });

    // Clear queue
    el.btnClearAll.addEventListener('click', clearAll);
    el.btnClearMobile.addEventListener('click', clearAll);

    // ZIP Export
    el.btnDownloadZip.addEventListener('click', downloadAllAsZip);
    el.btnDownloadZipMobile.addEventListener('click', downloadAllAsZip);

    // Modal events
    el.btnCloseModal.addEventListener('click', closeModal);
    el.modalBackdrop.addEventListener('click', closeModal);
    el.compareSlider.addEventListener('input', () => applyCompareSplit(el.compareSlider.value));
    el.btnModalDownload.addEventListener('click', () => {
      const item = state.items.find((it) => it.id === state.activeModalId);
      if (item?.outBlob) {
        triggerDownloadBlob(item.outBlob, getOutputFilename(item, item.outMime));
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.modal.classList.contains('hidden')) {
        closeModal();
      }
    });
  }

  // Initialize
  state.webpSupported = detectWebpSupport();
  if (!state.webpSupported) {
    state.settings.format = 'image/jpeg';
  }
  syncControlsFromSettings();
  renderQueueStructure();
  bindEvents();
})();
