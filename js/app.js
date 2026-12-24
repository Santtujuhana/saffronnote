(function (global) {
  'use strict';

  const RF = global.RecipeForge;
  const Storage = RF.Storage;
  const I18n = RF.I18n;
  const Ocr = RF.Ocr;
  const Parser = RF.Parser;
  const AiScanner = RF.AiScanner;
  const Discover = RF.Discover;
  const Share = RF.Share;
  const CloudSync = RF.CloudSync;

  const CATEGORIES = ['all', 'breakfast', 'main', 'pasta', 'soup', 'salad', 'baking', 'snack', 'drink'];
  const CATEGORY_EMOJI = {
    breakfast: '🥞',
    main: '🍗',
    pasta: '🍝',
    soup: '🍲',
    salad: '🥗',
    baking: '🥐',
    snack: '🥨',
    drink: '🥤'
  };

  const state = {
    view: 'recipes',
    settings: Storage.getSettings(),
    recipes: [],
    groceries: [],
    searchQuery: '',
    categoryFilter: 'all',
    favoritesOnly: false,
    sortBy: 'newest',

    // Scan & Add
    scanMode: 'camera',
    cameraStream: null,
    facingMode: 'environment',
    capturedPages: [], // { id, dataUrl, rotation, isCover }
    editorCoverDataUrl: '',
    editorStepImages: new Map(), // rowId -> [dataUrl, ...]
    stepCameraStream: null,
    stepCameraFacing: 'environment',
    activePhotoRowId: null,
    editingRecipeId: null,

    // Discover
    discoverMeals: [],
    previewRecipe: null,

    // Cook Mode
    activeRecipeId: null,
    cookServings: 4,
    checkedIngredients: new Set(),
    completedSteps: new Set(),
    focusMode: false,
    focusStepIdx: 0,
    wakeLock: null,

    // Timers
    timers: [], // { id, label, totalSec, remainingSec, running, finished }
    timerInterval: null,

    // Share & PWA
    pendingSharedRecipe: null,
    deferredInstallPrompt: null,
    waitingSw: null,
    swRegistration: null,
    swRefreshing: false,
    cloudSyncTimer: null,
    lastAutoSyncAt: 0
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeImageUrl(url) {
    const s = String(url || '').trim();
    if (s.startsWith('data:image/') || s.startsWith('https://') || s.startsWith('http://')) {
      return s;
    }
    return '';
  }

  function showToast(message, type) {
    const container = $('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type || ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function playTimerChime() {
    if (!state.settings.soundEnabled) return;
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.16;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.46);
      });
    } catch (_err) {}
  }

  function catLabel(cat) {
    const key = `cat${cat.charAt(0).toUpperCase()}${cat.slice(1)}`;
    return I18n.t(key);
  }

  function diffLabel(diff) {
    const key = `diff${diff.charAt(0).toUpperCase()}${diff.slice(1)}`;
    return I18n.t(key);
  }

  function applyTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    const meta = $('meta-theme-color');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#14110F' : '#FFFFFF');
    const lbl = $('theme-toggle-label');
    if (lbl) lbl.textContent = I18n.t(next === 'dark' ? 'lightMode' : 'darkMode');
  }

  function isAiActive() {
    const p = state.settings.aiProvider;
    if (!p || p === 'none') return false;
    if (p === 'custom') return true;
    return Boolean((state.settings.apiKey || '').trim());
  }

  function updateEngineUi() {
    const dot = $('engine-status-dot');
    const txt = $('engine-status-text');
    const scanBadge = $('scan-engine-badge');
    const pasteBadge = $('paste-engine-badge');
    const active = isAiActive();
    if (dot) {
      dot.classList.toggle('ai', active);
      dot.classList.toggle('local', !active);
    }
    if (active) {
      const label = state.settings.aiProvider === 'gemini'
        ? 'Gemini'
        : state.settings.aiProvider === 'openai' ? 'OpenAI' : 'Custom AI';
      const full = I18n.t('engineAiReady', { label });
      if (txt) txt.textContent = full;
      if (scanBadge) scanBadge.textContent = `✨ ${full}`;
      if (pasteBadge) pasteBadge.textContent = `✨ ${label}`;
    } else {
      if (txt) txt.textContent = I18n.t('engineLocalShort');
      if (scanBadge) scanBadge.textContent = I18n.t('engineLocalShort');
      if (pasteBadge) pasteBadge.textContent = I18n.t('localParserShort');
    }
  }

  function updateBadges() {
    const br = $('badge-recipes');
    if (br) br.textContent = String(state.recipes.length);
    const unchecked = state.groceries.filter((g) => !g.checked).length;
    const bg = $('badge-groceries');
    if (bg) bg.textContent = String(unchecked);
  }

  function updateCloudSyncUi() {
    if (!CloudSync) return;
    const cfg = CloudSync.getConfig();
    const signedIn = CloudSync.isSignedIn();
    const sideDot = $('sidebar-sync-dot');
    const mobDot = $('mobile-sync-dot');
    const sideLbl = $('sidebar-sync-label');
    if (sideDot) sideDot.classList.toggle('hidden', !signedIn);
    if (mobDot) mobDot.classList.toggle('hidden', !signedIn);
    if (sideLbl) {
      sideLbl.textContent = signedIn && cfg && cfg.username ? `@${cfg.username}` : I18n.t('cloudSyncBtn');
    }
  }

  async function runCloudSync(opts) {
    const quiet = Boolean(opts && opts.quiet);
    if (!CloudSync || !CloudSync.isSignedIn()) return null;
    try {
      const res = await CloudSync.syncNow();
      await loadData();
      updateCloudSyncUi();
      if (!quiet) {
        refreshCloudModal();
        showToast(I18n.t('toastCloudSynced'), 'success');
      }
      state.lastAutoSyncAt = Date.now();
      return res;
    } catch (err) {
      updateCloudSyncUi();
      if (!quiet) throw err;
      return null;
    }
  }

  function scheduleCloudSync(delayMs) {
    if (!CloudSync || !CloudSync.isSignedIn()) return;
    if (state.cloudSyncTimer) clearTimeout(state.cloudSyncTimer);
    state.cloudSyncTimer = setTimeout(() => {
      state.cloudSyncTimer = null;
      runCloudSync({ quiet: true });
    }, typeof delayMs === 'number' ? delayMs : 2500);
  }

  function switchView(viewName) {
    if (state.view === 'scan' && viewName !== 'scan') {
      stopCamera();
    }
    if (state.view === 'cook' && viewName !== 'cook') {
      releaseWakeLock();
    }
    state.view = viewName;

    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${viewName}`);
    });
    document.querySelectorAll('.nav-item, .mob-nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });

    if (viewName === 'recipes') renderRecipes();
    if (viewName === 'cook') renderCookView();
    if (viewName === 'groceries') renderGroceries();
    if (viewName === 'discover' && !state.discoverMeals.length) {
      runDiscoverCategory('Chicken');
    }
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openModal(id) {
    const el = $(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModal(id) {
    if (id === 'modal-step-camera') stopStepCamera();
    const el = $(id);
    if (el) el.classList.add('hidden');
  }

  function openPhotoLightbox(src, caption) {
    const valid = safeImageUrl(src);
    if (!valid) return;
    $('lightbox-img').src = valid;
    $('lightbox-caption').textContent = caption || I18n.t('photoPreviewTitle');
    openModal('modal-photo-lightbox');
  }

  /* ==================== DATA LOADING ==================== */
  async function loadData() {
    const [recipes, groceries] = await Promise.all([
      Storage.getAll('recipes'),
      Storage.getAll('groceries')
    ]);
    state.recipes = recipes.map((r) => Storage.normalizeRecipe(r));
    state.groceries = groceries;

    // Clean up any previously seeded built-in example recipes
    const sampleIds = state.recipes
      .filter((r) => r.id && r.id.startsWith('sample_'))
      .map((r) => r.id);
    if (sampleIds.length) {
      for (const id of sampleIds) {
        await Storage.remove('recipes', id);
      }
      state.recipes = state.recipes.filter((r) => !(r.id && r.id.startsWith('sample_')));
    }

    updateBadges();
    renderCategoryChips();
    renderRecipes();
    renderGroceries();
    checkWelcomeBanner();
  }

  function checkWelcomeBanner() {
    const card = $('welcome-guide-card');
    if (!card) return;
    try {
      const dismissed = global.localStorage.getItem('recipeforge_welcome_dismissed') === '1';
      card.classList.toggle('hidden', dismissed);
    } catch (_err) {
      card.classList.add('hidden');
    }
  }

  /* ==================== VIEW 1: MY RECIPES ==================== */
  function renderCategoryChips() {
    const row = $('recipe-category-chips');
    if (!row) return;
    row.innerHTML = CATEGORIES.map((cat) => `
      <button type="button" class="chip ${state.categoryFilter === cat ? 'active' : ''}" data-cat="${cat}">
        ${cat === 'all' ? escapeHtml(I18n.t('catAll')) : `${CATEGORY_EMOJI[cat] || ''} ${escapeHtml(catLabel(cat))}`}
      </button>
    `).join('');
  }

  function getFilteredRecipes() {
    const q = state.searchQuery.trim().toLowerCase();
    let list = state.recipes.filter((r) => {
      if (state.favoritesOnly && !r.favorite) return false;
      if (state.categoryFilter !== 'all' && r.category !== state.categoryFilter) return false;
      if (!q) return true;
      const hay = [
        r.title,
        r.description,
        r.category,
        (r.tags || []).join(' '),
        (r.ingredients || []).join(' ')
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });

    if (state.sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (state.sortBy === 'time') {
      list.sort((a, b) => (a.prepTimeMin + a.cookTimeMin) - (b.prepTimeMin + b.cookTimeMin));
    } else if (state.sortBy === 'cooked') {
      list.sort((a, b) => (b.timesCooked || 0) - (a.timesCooked || 0));
    } else {
      list.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    }
    return list;
  }

  function renderRecipeMedia(recipe, cssClass) {
    const src = safeImageUrl(recipe.imageDataUrl);
    if (src) {
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(recipe.title)}" loading="lazy" />`;
    }
    return `<span class="${cssClass || 'recipe-cover-emoji'}">${CATEGORY_EMOJI[recipe.category] || '🍽️'}</span>`;
  }

  function renderRecipes() {
    const grid = $('recipes-grid');
    const empty = $('recipes-empty-state');
    if (!grid || !empty) return;
    const list = getFilteredRecipes();

    if (!list.length) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    grid.innerHTML = list.map((r) => {
      const totalMin = (r.prepTimeMin || 0) + (r.cookTimeMin || 0);
      return `
        <article class="recipe-card" data-recipe-id="${escapeHtml(r.id)}">
          <div class="recipe-cover cover-cat-${escapeHtml(r.category)}" data-action="cook">
            ${renderRecipeMedia(r)}
            <button type="button" class="cover-fav-btn ${r.favorite ? 'active' : ''}" data-action="fav" aria-label="Toggle favorite">${r.favorite ? '★' : '☆'}</button>
            <span class="cover-cat-pill">${escapeHtml(catLabel(r.category))}</span>
          </div>
          <div class="recipe-card-body">
            <h3 class="recipe-card-title" data-action="cook">${escapeHtml(r.title)}</h3>
            ${r.description ? `<p class="recipe-card-desc">${escapeHtml(r.description)}</p>` : ''}
            <div class="recipe-card-meta">
              ${totalMin ? `<span>⏱ ${totalMin} ${escapeHtml(I18n.t('minUnit'))}</span>` : ''}
              <span>👥 ${r.servings} ${escapeHtml(I18n.t('servingsUnit'))}</span>
              <span>${escapeHtml(diffLabel(r.difficulty))}</span>
              ${r.timesCooked ? `<span>🔥 ${escapeHtml(I18n.t('cookedCount', { n: r.timesCooked }))}</span>` : ''}
            </div>
          </div>
          <div class="recipe-card-actions">
            <button type="button" class="btn btn-primary btn-sm" data-action="cook">${escapeHtml(I18n.t('cookBtn'))}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit">${escapeHtml(I18n.t('editBtn'))}</button>
            <div class="spacer"></div>
            <button type="button" class="icon-btn" data-action="delete" aria-label="Delete" title="${escapeHtml(I18n.t('deleteBtn'))}">🗑</button>
          </div>
        </article>
      `;
    }).join('');
  }

  async function toggleFavorite(id) {
    const r = state.recipes.find((x) => x.id === id);
    if (!r) return;
    r.favorite = !r.favorite;
    r.updatedAt = Date.now();
    await Storage.put('recipes', r);
    scheduleCloudSync();
    renderRecipes();
    if (state.activeRecipeId === id) {
      const btn = $('btn-cook-fav');
      if (btn) {
        btn.textContent = r.favorite ? '★' : '☆';
        btn.classList.toggle('active', r.favorite);
      }
    }
  }

  async function deleteRecipe(id) {
    const r = state.recipes.find((x) => x.id === id);
    if (!r) return;
    if (!global.confirm(I18n.t('confirmDeleteRecipe', { title: r.title }))) return;
    await Storage.remove('recipes', id);
    state.recipes = state.recipes.filter((x) => x.id !== id);
    if (state.activeRecipeId === id) state.activeRecipeId = null;
    updateBadges();
    renderRecipes();
    showToast(I18n.t('toastDeletedRecipe'));
    scheduleCloudSync();
  }

  /* ==================== VIEW 2: SCAN & ADD ==================== */
  function setScanMode(mode) {
    state.scanMode = mode;
    document.querySelectorAll('[data-scan-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-scan-mode') === mode);
    });
    $('scan-panel-camera').classList.toggle('hidden', mode !== 'camera');
    $('scan-panel-paste').classList.toggle('hidden', mode !== 'paste');

    if (mode !== 'camera') stopCamera();

    if (mode === 'manual') {
      openEditorWithRecipe({
        title: '',
        description: '',
        category: 'main',
        difficulty: 'easy',
        prepTimeMin: 10,
        cookTimeMin: 20,
        servings: 4,
        ovenTemp: '',
        ingredients: [''],
        steps: [''],
        tags: [],
        notes: '',
        source: 'Manual Entry',
        imageDataUrl: ''
      }, null, '', '');
    }
  }

  async function startCamera() {
    const errEl = $('camera-error-msg');
    errEl.classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      errEl.textContent = I18n.t('cameraErrorDenied');
      errEl.classList.remove('hidden');
      return;
    }
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: state.facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });
      state.cameraStream = stream;
      const video = $('camera-video');
      video.srcObject = stream;
      video.classList.remove('hidden');
      $('camera-frame-overlay').classList.remove('hidden');
      $('camera-placeholder').classList.add('hidden');
      $('btn-start-camera').classList.add('hidden');
      $('btn-stop-camera').classList.remove('hidden');
      $('btn-switch-camera').classList.remove('hidden');
      $('btn-capture-page').classList.remove('hidden');
    } catch (_err) {
      errEl.textContent = I18n.t('cameraErrorDenied');
      errEl.classList.remove('hidden');
    }
  }

  function stopCamera() {
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((t) => t.stop());
      state.cameraStream = null;
    }
    const video = $('camera-video');
    if (video) {
      video.srcObject = null;
      video.classList.add('hidden');
    }
    const overlay = $('camera-frame-overlay');
    if (overlay) overlay.classList.add('hidden');
    const ph = $('camera-placeholder');
    if (ph) ph.classList.remove('hidden');
    const s = $('btn-start-camera');
    if (s) s.classList.remove('hidden');
    const st = $('btn-stop-camera');
    if (st) st.classList.add('hidden');
    const sw = $('btn-switch-camera');
    if (sw) sw.classList.add('hidden');
    const cap = $('btn-capture-page');
    if (cap) cap.classList.add('hidden');
  }

  function captureCameraFrame() {
    const video = $('camera-video');
    if (!video || !state.cameraStream || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    state.capturedPages.push({
      id: Storage.uid('pg'),
      dataUrl,
      rotation: 0,
      isCover: state.capturedPages.length === 0
    });
    renderCapturedPages();
    showToast(I18n.t('toastCapturedPage', { n: state.capturedPages.length }));
  }

  async function handleFileImages(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (!files.length) return;
    for (const file of files) {
      const dataUrl = await Storage.compressImageDataUrl(file, 1600, 0.86);
      state.capturedPages.push({
        id: Storage.uid('pg'),
        dataUrl,
        rotation: 0,
        isCover: state.capturedPages.length === 0
      });
    }
    renderCapturedPages();
  }

  function renderCapturedPages() {
    const queue = $('captured-queue');
    const strip = $('pages-strip');
    const heading = $('captured-pages-heading');
    if (!state.capturedPages.length) {
      queue.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }
    queue.classList.remove('hidden');
    heading.textContent = I18n.t('capturedPagesTitle', { n: state.capturedPages.length });
    strip.innerHTML = state.capturedPages.map((p, idx) => `
      <div class="page-thumb-card ${p.isCover ? 'is-cover' : ''}" data-page-id="${escapeHtml(p.id)}">
        <div class="page-thumb-img-wrap">
          <img src="${escapeHtml(p.dataUrl)}" alt="Page ${idx + 1}" style="transform: rotate(${p.rotation}deg);" />
        </div>
        <div class="page-thumb-actions">
          <button type="button" data-page-action="cover" class="${p.isCover ? 'active' : ''}" title="${escapeHtml(I18n.t('useAsCoverLabel'))}">★</button>
          <button type="button" data-page-action="rotate" title="${escapeHtml(I18n.t('rotateBtn'))}">↻</button>
          <button type="button" data-page-action="remove" title="${escapeHtml(I18n.t('removeBtn'))}">✕</button>
        </div>
      </div>
    `).join('');
  }

  async function runScanExtraction() {
    if (!state.capturedPages.length) {
      showToast(I18n.t('toastNoPages'), 'error');
      return;
    }
    const btn = $('btn-extract-recipe');
    const progWrap = $('ocr-progress-wrap');
    const progFill = $('ocr-progress-fill');
    const progLabel = $('ocr-progress-label');
    const enhance = $('chk-enhance-contrast').checked;
    const ocrLang = $('scan-ocr-lang').value || state.settings.ocrLanguage || 'eng+fin';

    btn.disabled = true;
    progWrap.classList.remove('hidden');
    const setProgress = (pct, msg) => {
      progFill.style.width = `${pct}%`;
      progLabel.textContent = msg;
    };

    try {
      const coverPage = state.capturedPages.find((p) => p.isCover) || state.capturedPages[0];
      const coverCompressed = coverPage
        ? await Storage.compressImageDataUrl(coverPage.dataUrl, 900, 0.78)
        : '';

      if (isAiActive()) {
        setProgress(25, I18n.t('ocrSendingAi'));
        const imageUrls = [];
        for (const p of state.capturedPages) {
          const canvas = await Ocr.preprocessImageToCanvas(p.dataUrl, {
            maxDim: 1400,
            rotation: p.rotation,
            enhanceContrast: false
          });
          imageUrls.push(canvas.toDataURL('image/jpeg', 0.82));
        }
        const parsed = await AiScanner.extractRecipeFromImages(imageUrls, state.settings);
        setProgress(100, I18n.t('ocrDoneLabel'));
        parsed.imageDataUrl = coverCompressed;
        openEditorWithRecipe(parsed, null, '', coverPage.dataUrl);
      } else {
        const res = await Ocr.runOcrOnImages(
          state.capturedPages.map((p) => ({
            dataUrl: p.dataUrl,
            rotation: p.rotation,
            enhanceContrast: enhance
          })),
          ocrLang,
          setProgress
        );
        const parsed = Parser.parseRecipeText(res.text, 'Scanned Photo');
        parsed.imageDataUrl = coverCompressed;
        openEditorWithRecipe(parsed, null, res.text, coverPage.dataUrl);
      }
      stopCamera();
      showToast(I18n.t('toastExtracted'), 'success');
    } catch (err) {
      showToast(err.message || I18n.t('toastScanFailed'), 'error');
    } finally {
      btn.disabled = false;
    }
  }

  async function runPasteParse() {
    const raw = $('paste-recipe-textarea').value.trim();
    if (!raw) {
      showToast(I18n.t('toastPasteFirst'), 'error');
      return;
    }
    const btn = $('btn-parse-pasted');
    btn.disabled = true;
    try {
      let parsed;
      if (isAiActive()) {
        parsed = await AiScanner.extractRecipeFromText(raw, state.settings);
      } else {
        parsed = Parser.parseRecipeText(raw, 'Pasted Text');
      }
      openEditorWithRecipe(parsed, null, raw, '');
      showToast(I18n.t('toastParsed'), 'success');
    } catch (err) {
      const fallback = Parser.parseRecipeText(raw, 'Pasted Text');
      openEditorWithRecipe(fallback, null, raw, '');
      showToast(`AI failed (${err.message}); used Local Parser instead.`);
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- Structured Recipe Editor ---------- */
  function openEditorWithRecipe(recipe, editId, rawOcrText, previewDataUrl) {
    state.editingRecipeId = editId || null;
    state.editorCoverDataUrl = recipe.imageDataUrl || '';

    $('editor-heading').textContent = I18n.t(editId ? 'editorTitleEdit' : 'editorTitleNew');
    $('edit-recipe-id').value = editId || '';
    $('edit-title').value = recipe.title || '';
    $('edit-description').value = recipe.description || '';
    $('edit-category').value = recipe.category || 'main';
    $('edit-difficulty').value = recipe.difficulty || 'medium';
    $('edit-prep').value = recipe.prepTimeMin || 0;
    $('edit-cook').value = recipe.cookTimeMin || 0;
    $('edit-servings').value = recipe.servings || 4;
    $('edit-oven').value = recipe.ovenTemp || '';
    $('edit-tags').value = Array.isArray(recipe.tags) ? recipe.tags.join(', ') : '';
    $('edit-source').value = recipe.source || '';
    $('edit-notes').value = recipe.notes || '';

    updateEditorCoverPreview();

    const drawer = $('raw-source-drawer');
    const pre = $('editor-raw-ocr-text');
    const img = $('editor-source-preview');
    if (rawOcrText || previewDataUrl) {
      drawer.classList.remove('hidden');
      pre.textContent = rawOcrText || I18n.t('ocrRawAiNote');
      if (previewDataUrl) {
        img.src = previewDataUrl;
        img.classList.remove('hidden');
      } else {
        img.classList.add('hidden');
      }
    } else {
      drawer.classList.add('hidden');
    }

    renderDynamicIngredients(recipe.ingredients && recipe.ingredients.length ? recipe.ingredients : ['']);
    renderDynamicSteps(
      recipe.steps && recipe.steps.length ? recipe.steps : [''],
      Array.isArray(recipe.stepImages) ? recipe.stepImages : []
    );

    const card = $('recipe-editor-card');
    card.classList.remove('hidden');
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateEditorCoverPreview() {
    const img = $('editor-cover-img');
    const ph = document.querySelector('#editor-cover-box .cover-thumb-placeholder');
    const rmBtn = $('btn-remove-cover');
    const src = safeImageUrl(state.editorCoverDataUrl);
    if (src) {
      img.src = src;
      img.classList.remove('hidden');
      if (ph) ph.classList.add('hidden');
      rmBtn.classList.remove('hidden');
    } else {
      img.classList.add('hidden');
      if (ph) ph.classList.remove('hidden');
      rmBtn.classList.add('hidden');
    }
  }

  function renderDynamicIngredients(list) {
    const wrap = $('editor-ingredients-list');
    wrap.innerHTML = list.map((item) => `
      <div class="dyn-row">
        <input type="text" class="input dyn-ing-input" value="${escapeHtml(item)}" placeholder="${escapeHtml(I18n.t('ingredientPlaceholder'))}" />
        <button type="button" class="icon-btn" data-dyn-remove aria-label="Remove">&times;</button>
      </div>
    `).join('');
  }

  function renderStepPhotosStrip(rowEl, rowId) {
    const strip = rowEl.querySelector('.step-photos-strip');
    if (!strip) return;
    const imgs = state.editorStepImages.get(rowId) || [];
    if (!imgs.length) {
      strip.innerHTML = '';
      strip.classList.add('hidden');
      return;
    }
    strip.classList.remove('hidden');
    strip.innerHTML = imgs.map((url, idx) => `
      <div class="step-photo-thumb">
        <img src="${escapeHtml(url)}" alt="Step photo ${idx + 1}" data-step-photo-view="${idx}" />
        <button type="button" class="step-photo-remove" data-step-photo-remove="${idx}" aria-label="Remove photo">&times;</button>
      </div>
    `).join('');
  }

  function createStepRowElement(stepNum, text, images) {
    const rowId = Storage.uid('stp');
    const cleanImgs = Array.isArray(images) ? images.filter((u) => Boolean(safeImageUrl(u))) : [];
    state.editorStepImages.set(rowId, cleanImgs);

    const card = document.createElement('div');
    card.className = 'dyn-row dyn-step-card';
    card.setAttribute('data-step-row-id', rowId);
    card.innerHTML = `
      <div class="dyn-step-top">
        <span class="dyn-num">${stepNum}</span>
        <textarea class="input dyn-step-input" rows="2" placeholder="${escapeHtml(I18n.t('stepPlaceholder'))}">${escapeHtml(text || '')}</textarea>
        <button type="button" class="icon-btn" data-dyn-remove aria-label="Remove">&times;</button>
      </div>
      <div class="step-photo-toolbar">
        <button type="button" class="btn btn-secondary btn-xs" data-step-camera>${escapeHtml(I18n.t('stepCameraBtn'))}</button>
        <button type="button" class="btn btn-ghost btn-xs" data-step-gallery>${escapeHtml(I18n.t('stepGalleryBtn'))}</button>
      </div>
      <div class="step-photos-strip ${cleanImgs.length ? '' : 'hidden'}"></div>
    `;
    renderStepPhotosStrip(card, rowId);
    return card;
  }

  function renderDynamicSteps(list, stepImages) {
    state.editorStepImages = new Map();
    const wrap = $('editor-steps-list');
    wrap.innerHTML = '';
    list.forEach((item, idx) => {
      const imgs = Array.isArray(stepImages) && Array.isArray(stepImages[idx]) ? stepImages[idx] : [];
      wrap.appendChild(createStepRowElement(idx + 1, item, imgs));
    });
  }

  function renumberSteps() {
    document.querySelectorAll('#editor-steps-list .dyn-num').forEach((el, i) => {
      el.textContent = String(i + 1);
    });
  }

  async function startStepCamera() {
    const errEl = $('step-camera-error');
    const video = $('step-camera-video');
    const overlay = $('step-camera-overlay');
    const ph = $('step-camera-placeholder');
    const flipBtn = $('btn-step-cam-flip');
    const capBtn = $('btn-step-cam-capture');

    errEl.classList.add('hidden');
    stopStepCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      errEl.textContent = I18n.t('cameraErrorDenied');
      errEl.classList.remove('hidden');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: state.stepCameraFacing },
          width: { ideal: 1280 },
          height: { ideal: 960 }
        },
        audio: false
      });
      state.stepCameraStream = stream;
      video.srcObject = stream;
      video.classList.remove('hidden');
      overlay.classList.remove('hidden');
      ph.classList.add('hidden');
      flipBtn.classList.remove('hidden');
      capBtn.classList.remove('hidden');
    } catch (_err) {
      errEl.textContent = I18n.t('cameraErrorDenied');
      errEl.classList.remove('hidden');
    }
  }

  function stopStepCamera() {
    if (state.stepCameraStream) {
      state.stepCameraStream.getTracks().forEach((t) => t.stop());
      state.stepCameraStream = null;
    }
    const video = $('step-camera-video');
    if (video) {
      video.srcObject = null;
      video.classList.add('hidden');
    }
    if ($('step-camera-overlay')) $('step-camera-overlay').classList.add('hidden');
    if ($('step-camera-placeholder')) $('step-camera-placeholder').classList.remove('hidden');
    if ($('btn-step-cam-flip')) $('btn-step-cam-flip').classList.add('hidden');
    if ($('btn-step-cam-capture')) $('btn-step-cam-capture').classList.add('hidden');
  }

  function getStepNumberForRow(rowId) {
    const cards = Array.from(document.querySelectorAll('#editor-steps-list .dyn-step-card'));
    const idx = cards.findIndex((c) => c.getAttribute('data-step-row-id') === rowId);
    return idx >= 0 ? idx + 1 : 1;
  }

  function addDataUrlToStepRow(rowId, dataUrl) {
    if (!rowId || !dataUrl) return;
    const list = state.editorStepImages.get(rowId) || [];
    list.push(dataUrl);
    state.editorStepImages.set(rowId, list);
    const rowEl = document.querySelector(`.dyn-step-card[data-step-row-id="${CSS.escape(rowId)}"]`);
    if (rowEl) renderStepPhotosStrip(rowEl, rowId);
    showToast(I18n.t('stepPhotoAddedToast', { n: getStepNumberForRow(rowId) }), 'success');
  }

  async function handleStepPhotoFiles(fileList) {
    const rowId = state.activePhotoRowId;
    if (!rowId) return;
    const files = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (!files.length) return;
    for (const file of files) {
      const dataUrl = await Storage.compressImageDataUrl(file, 800, 0.76);
      addDataUrlToStepRow(rowId, dataUrl);
    }
    closeModal('modal-step-camera');
  }

  async function saveEditorRecipe(event) {
    event.preventDefault();
    const title = $('edit-title').value.trim();
    if (!title) return;

    const existing = state.editingRecipeId
      ? state.recipes.find((r) => r.id === state.editingRecipeId)
      : null;

    const ingredients = Array.from(document.querySelectorAll('.dyn-ing-input'))
      .map((el) => el.value.trim())
      .filter(Boolean);
    const stepCards = Array.from(document.querySelectorAll('#editor-steps-list .dyn-step-card'));
    const steps = [];
    const stepImages = [];
    stepCards.forEach((card) => {
      const text = card.querySelector('.dyn-step-input').value.trim();
      const rowId = card.getAttribute('data-step-row-id');
      const imgs = (state.editorStepImages.get(rowId) || []).filter((u) => Boolean(safeImageUrl(u)));
      if (!text && !imgs.length) return;
      steps.push(text || I18n.t('stepTimerPrefix', { n: steps.length + 1 }));
      stepImages.push(imgs);
    });
    const tags = $('edit-tags').value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const record = Storage.normalizeRecipe({
      id: existing ? existing.id : Storage.uid('rec'),
      title,
      description: $('edit-description').value.trim(),
      category: $('edit-category').value,
      difficulty: $('edit-difficulty').value,
      prepTimeMin: Number($('edit-prep').value) || 0,
      cookTimeMin: Number($('edit-cook').value) || 0,
      servings: Number($('edit-servings').value) || 4,
      ovenTemp: $('edit-oven').value.trim(),
      ingredients,
      steps,
      stepImages,
      tags,
      notes: $('edit-notes').value.trim(),
      source: $('edit-source').value.trim() || 'Custom',
      imageDataUrl: state.editorCoverDataUrl || '',
      favorite: existing ? existing.favorite : false,
      timesCooked: existing ? existing.timesCooked : 0,
      lastCookedAt: existing ? existing.lastCookedAt : null,
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    });

    await Storage.put('recipes', record);
    if (existing) {
      const idx = state.recipes.findIndex((r) => r.id === record.id);
      if (idx >= 0) state.recipes[idx] = record;
    } else {
      state.recipes.unshift(record);
    }

    $('recipe-editor-card').classList.add('hidden');
    state.capturedPages = [];
    renderCapturedPages();
    updateBadges();
    showToast(I18n.t('toastSavedRecipe', { title: record.title }), 'success');
    scheduleCloudSync();
    openCookMode(record.id);
  }

  /* ==================== VIEW 3: DISCOVER ==================== */
  function setDiscoverStatus(msg) {
    const el = $('discover-status');
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
    } else {
      el.textContent = msg;
      el.classList.remove('hidden');
    }
  }

  function renderDiscoverGrid(meals) {
    const grid = $('discover-grid');
    if (!meals.length) {
      grid.innerHTML = '';
      return;
    }
    grid.innerHTML = meals.map((m) => `
      <article class="recipe-card" data-meal-id="${escapeHtml(m.idMeal)}">
        <div class="recipe-cover">
          ${safeImageUrl(m.strMealThumb) ? `<img src="${escapeHtml(m.strMealThumb)}" alt="${escapeHtml(m.strMeal)}" loading="lazy" />` : '<span class="recipe-cover-emoji">🍽️</span>'}
          ${m.strCategory ? `<span class="cover-cat-pill">${escapeHtml(m.strCategory)}</span>` : ''}
        </div>
        <div class="recipe-card-body">
          <h3 class="recipe-card-title">${escapeHtml(m.strMeal)}</h3>
          <div class="recipe-card-meta">
            ${m.strArea ? `<span>🌍 ${escapeHtml(m.strArea)}</span>` : ''}
            <span>TheMealDB</span>
          </div>
        </div>
        <div class="recipe-card-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-block" data-open-meal>${escapeHtml(I18n.t('previewAndSaveBtn'))}</button>
        </div>
      </article>
    `).join('');
  }

  async function runDiscoverSearch(query) {
    setDiscoverStatus(I18n.t('searchingOnline'));
    document.querySelectorAll('[data-discover-cat]').forEach((c) => c.classList.remove('active'));
    try {
      const meals = await Discover.searchByName(query);
      state.discoverMeals = meals;
      renderDiscoverGrid(meals);
      setDiscoverStatus(meals.length ? '' : I18n.t('discoverNoResults'));
    } catch (_err) {
      renderDiscoverGrid([]);
      setDiscoverStatus(I18n.t('discoverError'));
    }
  }

  async function runDiscoverCategory(cat) {
    const labelKey = `discCat${cat}`;
    const catName = I18n.t(labelKey) !== labelKey ? I18n.t(labelKey) : cat;
    setDiscoverStatus(I18n.t('loadingCategory', { cat: catName }));
    document.querySelectorAll('[data-discover-cat]').forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-discover-cat') === cat);
    });
    try {
      const meals = await Discover.filterByCategory(cat);
      state.discoverMeals = meals.slice(0, 12);
      renderDiscoverGrid(state.discoverMeals);
      setDiscoverStatus(state.discoverMeals.length ? '' : I18n.t('discoverNoResults'));
    } catch (_err) {
      renderDiscoverGrid([]);
      setDiscoverStatus(I18n.t('discoverError'));
    }
  }

  async function openMealPreview(mealId, preloadedMeal) {
    try {
      const meal = preloadedMeal || await Discover.getMealById(mealId);
      if (!meal) return;
      const recipe = Discover.mealToRecipe(meal);
      state.previewRecipe = recipe;
      $('discover-preview-title').textContent = recipe.title;
      const src = safeImageUrl(recipe.imageDataUrl);
      $('discover-preview-body').innerHTML = `
        ${src ? `<img src="${escapeHtml(src)}" class="preview-cover" alt="${escapeHtml(recipe.title)}" />` : ''}
        <p class="subtitle">${escapeHtml(recipe.description)}</p>
        <h4>${escapeHtml(I18n.t('ingredientsHeading'))}</h4>
        <ul class="preview-list">${recipe.ingredients.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>
        <h4>${escapeHtml(I18n.t('stepsHeading'))}</h4>
        <ol class="preview-list">${recipe.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
      `;
      openModal('modal-discover-preview');
    } catch (_err) {
      showToast(I18n.t('discoverError'), 'error');
    }
  }

  async function saveDiscoveredRecipe() {
    if (!state.previewRecipe) return;
    const saved = Storage.normalizeRecipe(Object.assign({}, state.previewRecipe, {
      id: Storage.uid('rec'),
      createdAt: Date.now(),
      updatedAt: Date.now()
    }));
    await Storage.put('recipes', saved);
    state.recipes.unshift(saved);
    updateBadges();
    closeModal('modal-discover-preview');
    showToast(I18n.t('toastSavedRecipe', { title: saved.title }), 'success');
    scheduleCloudSync();
  }

  function runFridgeMatch(event) {
    event.preventDefault();
    const q = $('fridge-input').value.trim();
    const wrap = $('fridge-results');
    if (!q) {
      wrap.classList.add('hidden');
      return;
    }
    const matches = Discover.matchLocalRecipesByIngredients(state.recipes, q);
    wrap.classList.remove('hidden');
    if (!matches.length) {
      wrap.innerHTML = `<div class="muted-small">${escapeHtml(I18n.t('fridgeNoMatch'))}</div>`;
      return;
    }
    wrap.innerHTML = matches.map((m) => `
      <div class="fridge-match-row">
        <div>
          <strong>${escapeHtml(m.recipe.title)}</strong>
          <div class="muted-small">${escapeHtml(I18n.t('fridgeMatchedLabel'))} ${escapeHtml(m.matched.join(', '))}</div>
        </div>
        <div class="inline-actions">
          <span class="match-pct-badge">${m.matchPct}%</span>
          <button type="button" class="btn btn-primary btn-xs" data-fridge-open="${escapeHtml(m.recipe.id)}">${escapeHtml(I18n.t('cookBtn'))}</button>
        </div>
      </div>
    `).join('');
  }

  /* ==================== VIEW 4: COOK MODE ==================== */
  function openCookMode(recipeId) {
    const r = state.recipes.find((x) => x.id === recipeId);
    if (!r) return;
    state.activeRecipeId = r.id;
    state.cookServings = r.servings || 4;
    state.checkedIngredients = new Set();
    state.completedSteps = new Set();
    state.focusMode = false;
    state.focusStepIdx = 0;
    switchView('cook');
  }

  function renderCookView() {
    const empty = $('cook-empty-state');
    const content = $('cook-content');
    const r = state.recipes.find((x) => x.id === state.activeRecipeId);
    if (!r) {
      empty.classList.remove('hidden');
      content.classList.add('hidden');
      return;
    }
    empty.classList.add('hidden');
    content.classList.remove('hidden');

    $('cook-hero-media').innerHTML = renderRecipeMedia(r, 'recipe-cover-emoji');
    $('cook-cat-badge').textContent = catLabel(r.category);
    $('cook-diff-badge').textContent = diffLabel(r.difficulty);
    const favBtn = $('btn-cook-fav');
    favBtn.textContent = r.favorite ? '★' : '☆';
    favBtn.classList.toggle('active', r.favorite);

    $('cook-recipe-title').textContent = r.title;
    $('cook-recipe-desc').textContent = r.description || '';

    const meta = [];
    if (r.prepTimeMin) meta.push(`🔪 ${I18n.t('prepLabel')}: ${r.prepTimeMin} ${I18n.t('minUnit')}`);
    if (r.cookTimeMin) meta.push(`🔥 ${I18n.t('cookLabel')}: ${r.cookTimeMin} ${I18n.t('minUnit')}`);
    if (r.ovenTemp) meta.push(`🌡 ${I18n.t('ovenLabel')}: ${r.ovenTemp}`);
    if (r.source) meta.push(`📖 ${I18n.t('sourceLabel')}: ${r.source}`);
    if (r.timesCooked) meta.push(`✓ ${I18n.t('cookedCount', { n: r.timesCooked })}`);
    $('cook-meta-pills').innerHTML = meta.map((m) => `<span class="meta-pill">${escapeHtml(m)}</span>`).join('');

    renderCookIngredientsAndSteps(r);
    renderTimers();
  }

  function renderCookIngredientsAndSteps(r) {
    const baseServings = r.servings || 4;
    const ratio = state.cookServings / baseServings;
    $('cook-servings-display').textContent = String(state.cookServings);
    $('btn-scale-reset').classList.toggle('hidden', state.cookServings === baseServings);

    const ingList = $('cook-ingredients-list');
    ingList.innerHTML = (r.ingredients || []).map((line, i) => {
      const scaled = Parser.scaleIngredientLine(line, ratio);
      const checked = state.checkedIngredients.has(i);
      return `
        <li class="cook-ing-item ${checked ? 'checked' : ''}" data-ing-idx="${i}">
          <input type="checkbox" ${checked ? 'checked' : ''} />
          <span>${escapeHtml(scaled)}</span>
        </li>
      `;
    }).join('');

    const stepsList = $('cook-steps-list');
    stepsList.innerHTML = (r.steps || []).map((step, i) => {
      const done = state.completedSteps.has(i);
      const timers = Parser.extractTimersFromStep(step);
      const stepImgs = (r.stepImages && Array.isArray(r.stepImages[i])) ? r.stepImages[i].map(safeImageUrl).filter(Boolean) : [];
      const caption = `${I18n.t('stepTimerPrefix', { n: i + 1 })}: ${step.slice(0, 60)}`;
      return `
        <li class="cook-step-item ${done ? 'done' : ''}" data-step-idx="${i}">
          <button type="button" class="cook-step-num" data-toggle-step="${i}">${done ? '✓' : i + 1}</button>
          <div class="cook-step-body">
            <p class="cook-step-text">${escapeHtml(step)}</p>
            ${stepImgs.length ? `
              <div class="cook-step-photos">
                ${stepImgs.map((u, pi) => `<img src="${escapeHtml(u)}" alt="${escapeHtml(caption)}" data-lightbox-src="${escapeHtml(u)}" data-lightbox-caption="${escapeHtml(I18n.t('stepTimerPrefix', { n: i + 1 }))} (${pi + 1}/${stepImgs.length})" loading="lazy" />`).join('')}
              </div>
            ` : ''}
            ${timers.length ? `
              <div class="step-timer-chips no-print">
                ${timers.map((tm) => `<button type="button" class="timer-chip" data-start-timer="${tm.seconds}" data-timer-label="${escapeHtml(I18n.t('stepTimerPrefix', { n: i + 1 }))} (${escapeHtml(tm.label)})">⏱ ${escapeHtml(tm.label)}</button>`).join('')}
              </div>
            ` : ''}
          </div>
        </li>
      `;
    }).join('');

    const notesBox = $('cook-notes-box');
    if (r.notes) {
      notesBox.classList.remove('hidden');
      $('cook-notes-text').textContent = r.notes;
    } else {
      notesBox.classList.add('hidden');
    }

    // Focus Step Card
    const focusCard = $('cook-focus-card');
    const cols = $('cook-columns');
    $('btn-focus-mode').textContent = I18n.t(state.focusMode ? 'exitFocusBtn' : 'focusModeBtn');
    if (state.focusMode && r.steps && r.steps.length) {
      focusCard.classList.remove('hidden');
      cols.classList.add('hidden');
      const idx = Math.max(0, Math.min(r.steps.length - 1, state.focusStepIdx));
      state.focusStepIdx = idx;
      const stepText = r.steps[idx];
      $('focus-step-counter').textContent = I18n.t('stepCounter', { i: idx + 1, n: r.steps.length });
      $('focus-step-text').textContent = stepText;
      const focusPhotosEl = $('focus-step-photos');
      const focusImgs = (r.stepImages && Array.isArray(r.stepImages[idx])) ? r.stepImages[idx].map(safeImageUrl).filter(Boolean) : [];
      if (focusImgs.length) {
        focusPhotosEl.classList.remove('hidden');
        focusPhotosEl.innerHTML = focusImgs.map((u, pi) => `<img src="${escapeHtml(u)}" alt="${escapeHtml(I18n.t('stepTimerPrefix', { n: idx + 1 }))}" data-lightbox-src="${escapeHtml(u)}" data-lightbox-caption="${escapeHtml(I18n.t('stepTimerPrefix', { n: idx + 1 }))} (${pi + 1}/${focusImgs.length})" />`).join('');
      } else {
        focusPhotosEl.classList.add('hidden');
        focusPhotosEl.innerHTML = '';
      }
      const timers = Parser.extractTimersFromStep(stepText);
      $('focus-step-timers').innerHTML = timers
        .map((tm) => `<button type="button" class="timer-chip" data-start-timer="${tm.seconds}" data-timer-label="${escapeHtml(I18n.t('stepTimerPrefix', { n: idx + 1 }))} (${escapeHtml(tm.label)})">⏱ ${escapeHtml(tm.label)}</button>`)
        .join('');
      $('btn-focus-prev').disabled = idx === 0;
      $('btn-focus-next').disabled = idx === r.steps.length - 1;
    } else {
      focusCard.classList.add('hidden');
      cols.classList.remove('hidden');
    }
  }

  async function toggleWakeLock() {
    if (!('wakeLock' in navigator)) {
      showToast(I18n.t('toastWakeUnsupported'));
      return;
    }
    if (state.wakeLock) {
      await releaseWakeLock();
      return;
    }
    try {
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', () => {
        state.wakeLock = null;
        $('btn-wake-lock').textContent = I18n.t('wakeLockBtn');
      });
      $('btn-wake-lock').textContent = `☀ ${I18n.t('wakeLockOnBtn')}`;
    } catch (_err) {
      showToast(I18n.t('toastWakeUnsupported'));
    }
  }

  async function releaseWakeLock() {
    if (state.wakeLock) {
      try { await state.wakeLock.release(); } catch (_err) {}
      state.wakeLock = null;
    }
    const btn = $('btn-wake-lock');
    if (btn) btn.textContent = I18n.t('wakeLockBtn');
  }

  /* ---------- Kitchen Timers ---------- */
  function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
  }

  function startTimer(seconds, label) {
    state.timers.push({
      id: Storage.uid('tmr'),
      label: label || formatClock(seconds),
      totalSec: seconds,
      remainingSec: seconds,
      running: true,
      finished: false
    });
    ensureTimerLoop();
    renderTimers();
    showToast(I18n.t('timerStartedToast', { label: label || formatClock(seconds) }));
  }

  function ensureTimerLoop() {
    const activeDot = $('cook-timer-dot');
    const anyRunning = state.timers.some((t) => t.running);
    if (activeDot) activeDot.classList.toggle('hidden', !anyRunning);

    if (anyRunning && !state.timerInterval) {
      state.timerInterval = setInterval(() => {
        let changed = false;
        state.timers.forEach((t) => {
          if (!t.running || t.finished) return;
          t.remainingSec = Math.max(0, t.remainingSec - 1);
          changed = true;
          if (t.remainingSec === 0) {
            t.running = false;
            t.finished = true;
            playTimerChime();
            showToast(I18n.t('timerDoneToast', { label: t.label }), 'success');
          }
        });
        if (changed) renderTimers();
        if (!state.timers.some((t) => t.running)) {
          clearInterval(state.timerInterval);
          state.timerInterval = null;
          if (activeDot) activeDot.classList.add('hidden');
        }
      }, 1000);
    }
  }

  function renderTimers() {
    const list = $('timers-list');
    if (!list) return;
    if (!state.timers.length) {
      list.innerHTML = `<div class="muted-small">${escapeHtml(I18n.t('timerHintEmpty'))}</div>`;
      return;
    }
    list.innerHTML = state.timers.map((t) => `
      <div class="timer-card ${t.finished ? 'finished' : ''}" data-timer-id="${escapeHtml(t.id)}">
        <div>
          <div class="timer-label">${escapeHtml(t.label)}</div>
          <div class="timer-display">${t.finished ? escapeHtml(I18n.t('timerDoneLabel')) : formatClock(t.remainingSec)}</div>
        </div>
        <div class="inline-actions">
          ${!t.finished ? `<button type="button" class="btn btn-secondary btn-xs" data-timer-action="toggle">${escapeHtml(I18n.t(t.running ? 'pauseBtn' : 'resumeBtn'))}</button>` : ''}
          <button type="button" class="btn btn-ghost btn-xs" data-timer-action="add60">+1m</button>
          <button type="button" class="icon-btn" data-timer-action="delete" aria-label="Delete timer">&times;</button>
        </div>
      </div>
    `).join('');
  }

  async function addMissingIngredientsToGroceries() {
    const r = state.recipes.find((x) => x.id === state.activeRecipeId);
    if (!r) return;
    const ratio = state.cookServings / (r.servings || 4);
    let added = 0;
    for (let i = 0; i < (r.ingredients || []).length; i++) {
      if (state.checkedIngredients.has(i)) continue;
      const text = Parser.scaleIngredientLine(r.ingredients[i], ratio);
      const item = {
        id: Storage.uid('gro'),
        text,
        recipeTitle: r.title,
        checked: false,
        createdAt: Date.now() + i
      };
      await Storage.put('groceries', item);
      state.groceries.push(item);
      added++;
    }
    updateBadges();
    showToast(I18n.t('toastAddedGroceries', { n: added }), 'success');
    scheduleCloudSync();
  }

  /* ==================== VIEW 5: GROCERIES ==================== */
  function renderGroceries() {
    const wrap = $('groceries-list-wrap');
    const empty = $('groceries-empty-state');
    if (!wrap || !empty) return;
    if (!state.groceries.length) {
      wrap.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');
    const groupMode = $('chk-group-groceries').checked;

    const renderRow = (g) => `
      <div class="grocery-row ${g.checked ? 'checked' : ''}" data-gro-id="${escapeHtml(g.id)}">
        <label>
          <input type="checkbox" ${g.checked ? 'checked' : ''} data-gro-toggle />
          <span>${escapeHtml(g.text)}</span>
        </label>
        <button type="button" class="icon-btn" data-gro-delete aria-label="Delete">&times;</button>
      </div>
    `;

    if (!groupMode) {
      wrap.innerHTML = `<div class="grocery-group">${state.groceries.map(renderRow).join('')}</div>`;
      return;
    }

    const groups = new Map();
    state.groceries.forEach((g) => {
      const key = g.recipeTitle || I18n.t('groceryGeneralGroup');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(g);
    });

    wrap.innerHTML = Array.from(groups.entries()).map(([title, items]) => `
      <div class="grocery-group">
        <div class="grocery-group-head">${escapeHtml(title)}</div>
        ${items.map(renderRow).join('')}
      </div>
    `).join('');
  }

  /* ==================== SETTINGS & CLOUD SYNC ==================== */
  async function changeUiLanguage(lang) {
    const valid = ['fi', 'en', 'sv'].includes(lang) ? lang : 'en';
    state.settings = Storage.saveSettings({ uiLanguage: valid });
    I18n.setLang(valid);

    const langSel = $('set-ui-lang');
    if (langSel) langSel.value = valid;
    applyTheme(state.settings.theme);
    updateEngineUi();
    updateBadges();
    updateCloudSyncUi();
    renderCategoryChips();
    renderRecipes();
    if (state.discoverMeals.length) renderDiscoverGrid(state.discoverMeals);
    updateDiscoverShortcuts();
    if (state.view === 'cook') renderCookView();
    renderGroceries();
  }

  function openSettingsModal() {
    const s = state.settings;
    if ($('set-ui-lang')) $('set-ui-lang').value = s.uiLanguage || I18n.getLang();
    $('set-ai-provider').value = s.aiProvider || 'none';
    $('set-api-key').value = s.apiKey || '';
    $('set-ai-model').value = s.aiModel || 'gemini-2.5-flash';
    $('set-base-url').value = s.customBaseUrl || 'http://localhost:11434/v1';
    $('set-ocr-lang').value = s.ocrLanguage || 'eng+fin';
    $('set-sound-enabled').checked = s.soundEnabled !== false;
    $('test-ai-status').textContent = '';
    syncSettingsProviderFields();
    openModal('modal-settings');
  }

  function syncSettingsProviderFields() {
    const p = $('set-ai-provider').value;
    $('set-ai-fields').classList.toggle('hidden', p === 'none');
    $('set-base-url-group').classList.toggle('hidden', p !== 'custom');
    const modelInput = $('set-ai-model');
    if (p === 'gemini' && (!modelInput.value || modelInput.value.startsWith('gpt'))) {
      modelInput.value = 'gemini-2.5-flash';
    } else if (p === 'openai' && (!modelInput.value || modelInput.value.startsWith('gemini'))) {
      modelInput.value = 'gpt-4o-mini';
    } else if (p === 'custom' && (!modelInput.value || modelInput.value.startsWith('gemini'))) {
      modelInput.value = 'llama3.2-vision';
    }
  }

  async function saveSettingsFromModal() {
    const chosenLang = $('set-ui-lang') ? $('set-ui-lang').value : state.settings.uiLanguage;
    state.settings = Storage.saveSettings({
      uiLanguage: chosenLang,
      aiProvider: $('set-ai-provider').value,
      apiKey: $('set-api-key').value.trim(),
      aiModel: $('set-ai-model').value.trim(),
      customBaseUrl: $('set-base-url').value.trim(),
      ocrLanguage: $('set-ocr-lang').value,
      soundEnabled: $('set-sound-enabled').checked
    });
    if (chosenLang !== I18n.getLang()) {
      await changeUiLanguage(chosenLang);
    }
    $('scan-ocr-lang').value = state.settings.ocrLanguage;
    updateEngineUi();
    closeModal('modal-settings');
    showToast(I18n.t('toastSettingsSaved'), 'success');
  }

  function refreshCloudModal() {
    const cfg = CloudSync.getConfig();
    const signedIn = Boolean(cfg && cfg.token);
    $('cloud-signed-out').classList.toggle('hidden', signedIn);
    $('cloud-footer-signed-out').classList.toggle('hidden', signedIn);
    $('cloud-signed-in').classList.toggle('hidden', !signedIn);
    $('cloud-footer-signed-in').classList.toggle('hidden', !signedIn);
    $('cloud-sync-error').classList.add('hidden');
    $('cloud-signed-in-error').classList.add('hidden');

    if (signedIn) {
      $('cloud-connected-user').textContent = cfg.username || 'GitHub User';
      $('cloud-last-synced').textContent = cfg.lastSyncedAt
        ? I18n.t('cloudLastSynced', { time: new Date(cfg.lastSyncedAt).toLocaleString() })
        : I18n.t('cloudNotSynced');
      const avatar = $('cloud-avatar-img');
      if (safeImageUrl(cfg.avatarUrl)) {
        avatar.src = cfg.avatarUrl;
        avatar.classList.remove('hidden');
      } else {
        avatar.classList.add('hidden');
      }
      const link = $('cloud-gist-link');
      if (safeImageUrl(cfg.gistUrl) || (cfg.gistUrl && cfg.gistUrl.startsWith('https://'))) {
        link.href = cfg.gistUrl;
        link.classList.remove('hidden');
      } else {
        link.classList.add('hidden');
      }
      $('cloud-sync-stats').textContent = I18n.t('cloudStats', { r: state.recipes.length, g: state.groceries.length });
    }
  }

  /* ==================== SHARE ==================== */
  async function openShareModalForActive() {
    const r = state.recipes.find((x) => x.id === state.activeRecipeId);
    if (!r) return;
    const url = await Share.buildShareUrl(r);
    $('share-url-input').value = url;
    openModal('modal-share');
  }

  async function checkIncomingShareLink() {
    const shared = await Share.parseShareHash();
    if (!shared) return;
    state.pendingSharedRecipe = shared;
    $('shared-recipe-banner-title').textContent = `${I18n.t('sharedRecipeFoundTitle')} "${shared.title}"`;
    $('shared-recipe-banner-meta').textContent = I18n.t('sharedMeta', { i: shared.ingredients.length, s: shared.steps.length });
    $('shared-recipe-banner').classList.remove('hidden');
  }

  /* ==================== PWA INSTALL & SW ==================== */
  function showUpdateBanner(worker) {
    state.waitingSw = worker || null;
    const banner = $('update-banner');
    if (banner) banner.classList.remove('hidden');
  }

  function setupPwa() {
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!state.swRefreshing) {
          state.swRefreshing = true;
          global.location.reload();
        }
      });

      navigator.serviceWorker.register('./sw.js').then((reg) => {
        state.swRegistration = reg;
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateBanner(nw);
            }
          });
        });
      }).catch(() => {});

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && state.swRegistration) {
          state.swRegistration.update().catch(() => {});
        }
      });
    }

    global.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $('btn-install-app').classList.remove('hidden');
      $('install-banner').classList.remove('hidden');
    });

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = global.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (isIos && !isStandalone) {
      $('install-banner-text').textContent = I18n.t('installIosText');
      $('install-banner').classList.remove('hidden');
    }
  }

  /* ==================== EVENT WIRING ==================== */
  function bindEvents() {
    // Navigation
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });

    // Language switch (desktop sidebar & compact mobile header both use [data-ui-lang])
    document.querySelectorAll('[data-ui-lang]').forEach((btn) => {
      btn.addEventListener('click', () => changeUiLanguage(btn.getAttribute('data-ui-lang')));
    });

    // Theme toggle
    const toggleTheme = () => {
      const next = state.settings.theme === 'dark' ? 'light' : 'dark';
      state.settings = Storage.saveSettings({ theme: next });
      applyTheme(next);
    };
    $('btn-theme-toggle').addEventListener('click', toggleTheme);
    $('mob-theme-btn').addEventListener('click', toggleTheme);

    // Modals
    $('btn-open-settings').addEventListener('click', openSettingsModal);
    $('mob-settings-btn').addEventListener('click', openSettingsModal);
    $('sidebar-engine-pill').addEventListener('click', openSettingsModal);
    const openCloud = () => { refreshCloudModal(); openModal('modal-cloud-sync'); };
    $('btn-open-cloud').addEventListener('click', openCloud);
    if ($('mob-cloud-btn')) $('mob-cloud-btn').addEventListener('click', openCloud);

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg && bg.id) closeModal(bg.id);
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((bg) => {
        if (bg.id) closeModal(bg.id);
      });
    });

    // PWA & banners
    $('btn-install-app').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $('install-banner').classList.add('hidden');
    });
    $('btn-dismiss-install').addEventListener('click', () => $('install-banner').classList.add('hidden'));
    $('btn-apply-update').addEventListener('click', () => {
      if (state.waitingSw) {
        state.waitingSw.postMessage({ type: 'SKIP_WAITING' });
      } else {
        global.location.reload();
      }
    });
    $('btn-dismiss-update').addEventListener('click', () => $('update-banner').classList.add('hidden'));
    if ($('btn-settings-cloud-sync')) {
      $('btn-settings-cloud-sync').addEventListener('click', () => {
        closeModal('modal-settings');
        refreshCloudModal();
        openModal('modal-cloud-sync');
      });
    }
    if ($('btn-check-updates')) {
      $('btn-check-updates').addEventListener('click', async () => {
        if (!state.swRegistration) {
          showToast(I18n.t('toastUpToDate'), 'success');
          return;
        }
        showToast(I18n.t('toastCheckingUpdates'), '');
        try {
          await state.swRegistration.update();
          if (state.swRegistration.waiting) {
            showUpdateBanner(state.swRegistration.waiting);
            closeModal('modal-settings');
            showToast(I18n.t('toastUpdateFound'), 'success');
          } else if (state.swRegistration.installing) {
            closeModal('modal-settings');
            showToast(I18n.t('toastUpdateFound'), 'success');
          } else {
            showToast(I18n.t('toastUpToDate'), 'success');
          }
        } catch (_err) {
          showToast(I18n.t('toastUpToDate'), '');
        }
      });
    }
    $('btn-dismiss-welcome').addEventListener('click', () => {
      try { global.localStorage.setItem('recipeforge_welcome_dismissed', '1'); } catch (_err) {}
      $('welcome-guide-card').classList.add('hidden');
    });

    // Shared recipe banner
    $('btn-save-shared-recipe').addEventListener('click', async () => {
      if (!state.pendingSharedRecipe) return;
      const saved = Storage.normalizeRecipe(Object.assign({}, state.pendingSharedRecipe, {
        id: Storage.uid('rec'),
        createdAt: Date.now(),
        updatedAt: Date.now()
      }));
      await Storage.put('recipes', saved);
      state.recipes.unshift(saved);
      updateBadges();
      renderRecipes();
      $('shared-recipe-banner').classList.add('hidden');
      history.replaceState(null, '', location.pathname + location.search);
      showToast(I18n.t('toastSavedRecipe', { title: saved.title }), 'success');
      openCookMode(saved.id);
    });
    $('btn-dismiss-shared').addEventListener('click', () => {
      $('shared-recipe-banner').classList.add('hidden');
      history.replaceState(null, '', location.pathname + location.search);
    });

    // View 1: My Recipes
    $('btn-quick-scan').addEventListener('click', () => { switchView('scan'); setScanMode('camera'); });
    $('btn-empty-scan').addEventListener('click', () => { switchView('scan'); setScanMode('camera'); });
    $('btn-quick-add-manual').addEventListener('click', () => { switchView('scan'); setScanMode('manual'); });
    $('btn-empty-add').addEventListener('click', () => { switchView('scan'); setScanMode('manual'); });

    $('recipe-search-input').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderRecipes();
    });
    $('btn-filter-favorites').addEventListener('click', (e) => {
      state.favoritesOnly = !state.favoritesOnly;
      e.currentTarget.classList.toggle('active', state.favoritesOnly);
      renderRecipes();
    });
    $('recipe-sort-select').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderRecipes();
    });
    $('recipe-category-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      state.categoryFilter = btn.getAttribute('data-cat');
      renderCategoryChips();
      renderRecipes();
    });
    $('recipes-grid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-recipe-id]');
      if (!card) return;
      const id = card.getAttribute('data-recipe-id');
      const actionEl = e.target.closest('[data-action]');
      const action = actionEl ? actionEl.getAttribute('data-action') : null;
      if (action === 'fav') toggleFavorite(id);
      else if (action === 'delete') deleteRecipe(id);
      else if (action === 'edit') {
        const r = state.recipes.find((x) => x.id === id);
        if (r) {
          switchView('scan');
          openEditorWithRecipe(r, r.id, '', '');
        }
      } else if (action === 'cook') {
        openCookMode(id);
      }
    });

    // View 2: Scan & Add
    document.querySelectorAll('[data-scan-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setScanMode(btn.getAttribute('data-scan-mode')));
    });
    $('btn-start-camera').addEventListener('click', startCamera);
    $('btn-stop-camera').addEventListener('click', stopCamera);
    $('btn-switch-camera').addEventListener('click', () => {
      state.facingMode = state.facingMode === 'environment' ? 'user' : 'environment';
      startCamera();
    });
    $('btn-capture-page').addEventListener('click', captureCameraFrame);
    $('scan-file-input').addEventListener('change', async (e) => {
      await handleFileImages(e.target.files);
      e.target.value = '';
    });
    $('btn-clear-pages').addEventListener('click', () => {
      state.capturedPages = [];
      renderCapturedPages();
    });
    $('pages-strip').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page-action]');
      if (!btn) return;
      const card = btn.closest('[data-page-id]');
      const id = card.getAttribute('data-page-id');
      const action = btn.getAttribute('data-page-action');
      const page = state.capturedPages.find((p) => p.id === id);
      if (!page) return;
      if (action === 'rotate') page.rotation = (page.rotation + 90) % 360;
      else if (action === 'cover') state.capturedPages.forEach((p) => { p.isCover = p.id === id; });
      else if (action === 'remove') state.capturedPages = state.capturedPages.filter((p) => p.id !== id);
      renderCapturedPages();
    });
    $('btn-extract-recipe').addEventListener('click', runScanExtraction);
    $('btn-parse-pasted').addEventListener('click', runPasteParse);

    // Editor controls
    $('btn-cancel-editor').addEventListener('click', () => $('recipe-editor-card').classList.add('hidden'));
    $('btn-cancel-editor-bottom').addEventListener('click', () => $('recipe-editor-card').classList.add('hidden'));
    $('editor-cover-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      state.editorCoverDataUrl = await Storage.compressImageDataUrl(file, 900, 0.78);
      updateEditorCoverPreview();
      e.target.value = '';
    });
    $('btn-remove-cover').addEventListener('click', () => {
      state.editorCoverDataUrl = '';
      updateEditorCoverPreview();
    });
    $('btn-add-ingredient').addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'dyn-row';
      row.innerHTML = `<input type="text" class="input dyn-ing-input" placeholder="${escapeHtml(I18n.t('ingredientPlaceholder'))}" /><button type="button" class="icon-btn" data-dyn-remove>&times;</button>`;
      $('editor-ingredients-list').appendChild(row);
      row.querySelector('input').focus();
    });
    $('btn-bulk-ingredients').addEventListener('click', () => {
      const pasted = global.prompt(I18n.t('promptBulkIngredients'));
      if (!pasted) return;
      const lines = pasted.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const current = Array.from(document.querySelectorAll('.dyn-ing-input')).map((i) => i.value.trim()).filter(Boolean);
      renderDynamicIngredients(current.concat(lines));
    });
    $('btn-add-step').addEventListener('click', () => {
      const wrap = $('editor-steps-list');
      const idx = wrap.children.length + 1;
      const row = createStepRowElement(idx, '', []);
      wrap.appendChild(row);
      row.querySelector('textarea').focus();
    });
    $('recipe-editor-form').addEventListener('click', (e) => {
      const camBtn = e.target.closest('[data-step-camera]');
      if (camBtn) {
        const card = camBtn.closest('.dyn-step-card');
        if (!card) return;
        state.activePhotoRowId = card.getAttribute('data-step-row-id');
        openModal('modal-step-camera');
        startStepCamera();
        return;
      }
      const galBtn = e.target.closest('[data-step-gallery]');
      if (galBtn) {
        const card = galBtn.closest('.dyn-step-card');
        if (!card) return;
        state.activePhotoRowId = card.getAttribute('data-step-row-id');
        $('step-photo-file-input').click();
        return;
      }
      const rmPhoto = e.target.closest('[data-step-photo-remove]');
      if (rmPhoto) {
        const card = rmPhoto.closest('.dyn-step-card');
        if (!card) return;
        const rowId = card.getAttribute('data-step-row-id');
        const idx = parseInt(rmPhoto.getAttribute('data-step-photo-remove'), 10);
        const imgs = state.editorStepImages.get(rowId) || [];
        imgs.splice(idx, 1);
        state.editorStepImages.set(rowId, imgs);
        renderStepPhotosStrip(card, rowId);
        return;
      }
      const viewPhoto = e.target.closest('[data-step-photo-view]');
      if (viewPhoto) {
        const card = viewPhoto.closest('.dyn-step-card');
        if (!card) return;
        const rowId = card.getAttribute('data-step-row-id');
        openPhotoLightbox(viewPhoto.getAttribute('src'), `${I18n.t('stepTimerPrefix', { n: getStepNumberForRow(rowId) })}`);
        return;
      }
      const rm = e.target.closest('[data-dyn-remove]');
      if (!rm) return;
      const row = rm.closest('.dyn-row');
      if (row) {
        const rowId = row.getAttribute('data-step-row-id');
        if (rowId) state.editorStepImages.delete(rowId);
        row.remove();
      }
      renumberSteps();
    });
    $('step-photo-file-input').addEventListener('change', async (e) => {
      await handleStepPhotoFiles(e.target.files);
      e.target.value = '';
    });
    $('step-cam-file-fallback').addEventListener('change', async (e) => {
      await handleStepPhotoFiles(e.target.files);
      e.target.value = '';
    });
    $('btn-step-cam-flip').addEventListener('click', () => {
      state.stepCameraFacing = state.stepCameraFacing === 'environment' ? 'user' : 'environment';
      startStepCamera();
    });
    $('btn-step-cam-capture').addEventListener('click', async () => {
      const video = $('step-camera-video');
      if (!video || !state.stepCameraStream || !video.videoWidth || !state.activePhotoRowId) return;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      const dataUrl = await Storage.compressImageDataUrl(canvas, 800, 0.76);
      addDataUrlToStepRow(state.activePhotoRowId, dataUrl);
      closeModal('modal-step-camera');
    });
    $('cook-steps-list').addEventListener('click', (e) => {
      const img = e.target.closest('[data-lightbox-src]');
      if (img) {
        openPhotoLightbox(img.getAttribute('data-lightbox-src'), img.getAttribute('data-lightbox-caption'));
      }
    });
    $('focus-step-photos').addEventListener('click', (e) => {
      const img = e.target.closest('[data-lightbox-src]');
      if (img) {
        openPhotoLightbox(img.getAttribute('data-lightbox-src'), img.getAttribute('data-lightbox-caption'));
      }
    });
    $('recipe-editor-form').addEventListener('submit', saveEditorRecipe);

    // View 3: Discover
    $('discover-search-input').addEventListener('input', updateDiscoverShortcuts);
    $('discover-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      updateDiscoverShortcuts();
      const q = $('discover-search-input').value.trim();
      if (q) runDiscoverSearch(q);
    });
    $('discover-category-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-discover-cat]');
      if (btn) runDiscoverCategory(btn.getAttribute('data-discover-cat'));
    });
    $('btn-surprise-me').addEventListener('click', async () => {
      try {
        const meal = await Discover.getRandomMeal();
        if (meal) openMealPreview(meal.idMeal, meal);
      } catch (_err) {
        showToast(I18n.t('discoverError'), 'error');
      }
    });
    $('discover-grid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-meal-id]');
      if (card) openMealPreview(card.getAttribute('data-meal-id'));
    });
    $('btn-save-discovered').addEventListener('click', saveDiscoveredRecipe);
    $('fridge-match-form').addEventListener('submit', runFridgeMatch);
    $('fridge-results').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-fridge-open]');
      if (btn) openCookMode(btn.getAttribute('data-fridge-open'));
    });

    // View 4: Cook Mode
    $('btn-cook-browse').addEventListener('click', () => switchView('recipes'));
    $('btn-cook-fav').addEventListener('click', () => { if (state.activeRecipeId) toggleFavorite(state.activeRecipeId); });
    $('btn-cook-edit').addEventListener('click', () => {
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) { switchView('scan'); openEditorWithRecipe(r, r.id, '', ''); }
    });
    $('btn-cook-share').addEventListener('click', openShareModalForActive);
    $('btn-cook-print').addEventListener('click', () => global.print());
    $('btn-mark-cooked').addEventListener('click', async () => {
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (!r) return;
      r.timesCooked = (r.timesCooked || 0) + 1;
      r.lastCookedAt = Date.now();
      r.updatedAt = Date.now();
      await Storage.put('recipes', r);
      renderCookView();
      showToast(I18n.t('toastMarkedCooked', { title: r.title }), 'success');
      scheduleCloudSync();
    });

    $('btn-scale-down').addEventListener('click', () => {
      if (state.cookServings > 1) {
        state.cookServings -= 1;
        const r = state.recipes.find((x) => x.id === state.activeRecipeId);
        if (r) renderCookIngredientsAndSteps(r);
      }
    });
    $('btn-scale-up').addEventListener('click', () => {
      if (state.cookServings < 60) {
        state.cookServings += 1;
        const r = state.recipes.find((x) => x.id === state.activeRecipeId);
        if (r) renderCookIngredientsAndSteps(r);
      }
    });
    $('btn-scale-reset').addEventListener('click', () => {
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) {
        state.cookServings = r.servings || 4;
        renderCookIngredientsAndSteps(r);
      }
    });

    $('btn-focus-mode').addEventListener('click', () => {
      state.focusMode = !state.focusMode;
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) renderCookIngredientsAndSteps(r);
    });
    $('btn-exit-focus').addEventListener('click', () => {
      state.focusMode = false;
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) renderCookIngredientsAndSteps(r);
    });
    $('btn-focus-prev').addEventListener('click', () => {
      state.focusStepIdx = Math.max(0, state.focusStepIdx - 1);
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) renderCookIngredientsAndSteps(r);
    });
    $('btn-focus-next').addEventListener('click', () => {
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (!r) return;
      state.focusStepIdx = Math.min(r.steps.length - 1, state.focusStepIdx + 1);
      renderCookIngredientsAndSteps(r);
    });
    $('btn-wake-lock').addEventListener('click', toggleWakeLock);

    $('cook-ingredients-list').addEventListener('click', (e) => {
      const li = e.target.closest('[data-ing-idx]');
      if (!li) return;
      const idx = parseInt(li.getAttribute('data-ing-idx'), 10);
      if (state.checkedIngredients.has(idx)) state.checkedIngredients.delete(idx);
      else state.checkedIngredients.add(idx);
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) renderCookIngredientsAndSteps(r);
    });
    $('btn-reset-ing-checks').addEventListener('click', () => {
      state.checkedIngredients.clear();
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) renderCookIngredientsAndSteps(r);
    });
    $('btn-add-missing-groceries').addEventListener('click', addMissingIngredientsToGroceries);

    const handleCookTimerClick = (e) => {
      const chip = e.target.closest('[data-start-timer]');
      if (chip) {
        startTimer(parseInt(chip.getAttribute('data-start-timer'), 10), chip.getAttribute('data-timer-label'));
        return true;
      }
      return false;
    };
    $('cook-steps-list').addEventListener('click', (e) => {
      if (handleCookTimerClick(e)) return;
      const btn = e.target.closest('[data-toggle-step]');
      if (!btn) return;
      const idx = parseInt(btn.getAttribute('data-toggle-step'), 10);
      if (state.completedSteps.has(idx)) state.completedSteps.delete(idx);
      else state.completedSteps.add(idx);
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (r) renderCookIngredientsAndSteps(r);
    });
    $('focus-step-timers').addEventListener('click', handleCookTimerClick);

    $('quick-timer-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const mins = Math.max(1, Math.min(240, parseInt($('quick-timer-min').value, 10) || 5));
      startTimer(mins * 60, I18n.t('quickTimerLabel', { n: mins }));
    });
    $('timers-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-timer-action]');
      if (!btn) return;
      const card = btn.closest('[data-timer-id]');
      const t = state.timers.find((x) => x.id === card.getAttribute('data-timer-id'));
      if (!t) return;
      const act = btn.getAttribute('data-timer-action');
      if (act === 'toggle') {
        t.running = !t.running;
        ensureTimerLoop();
      } else if (act === 'add60') {
        t.remainingSec += 60;
        t.finished = false;
      } else if (act === 'delete') {
        state.timers = state.timers.filter((x) => x.id !== t.id);
      }
      renderTimers();
    });

    // View 5: Groceries
    $('add-grocery-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = $('add-grocery-input').value.trim();
      if (!text) return;
      const item = {
        id: Storage.uid('gro'),
        text,
        recipeTitle: '',
        checked: false,
        createdAt: Date.now()
      };
      await Storage.put('groceries', item);
      state.groceries.push(item);
      $('add-grocery-input').value = '';
      updateBadges();
      renderGroceries();
      scheduleCloudSync();
    });
    $('chk-group-groceries').addEventListener('change', renderGroceries);
    $('groceries-list-wrap').addEventListener('click', async (e) => {
      const row = e.target.closest('[data-gro-id]');
      if (!row) return;
      const id = row.getAttribute('data-gro-id');
      const item = state.groceries.find((g) => g.id === id);
      if (!item) return;
      if (e.target.closest('[data-gro-delete]')) {
        await Storage.remove('groceries', id);
        state.groceries = state.groceries.filter((g) => g.id !== id);
        scheduleCloudSync();
      } else if (e.target.closest('[data-gro-toggle]') || e.target.closest('label')) {
        item.checked = !item.checked;
        await Storage.put('groceries', item);
        scheduleCloudSync();
      }
      updateBadges();
      renderGroceries();
    });
    $('btn-clear-checked-groceries').addEventListener('click', async () => {
      const toRemove = state.groceries.filter((g) => g.checked);
      for (const g of toRemove) await Storage.remove('groceries', g.id);
      state.groceries = state.groceries.filter((g) => !g.checked);
      updateBadges();
      renderGroceries();
      if (toRemove.length) scheduleCloudSync();
    });
    $('btn-copy-groceries').addEventListener('click', async () => {
      const txt = state.groceries.map((g) => `${g.checked ? '[x]' : '[ ]'} ${g.text}`).join('\n');
      try {
        await navigator.clipboard.writeText(txt);
        showToast(I18n.t('toastCopied'), 'success');
      } catch (_err) {}
    });

    // Settings modal actions
    $('set-ai-provider').addEventListener('change', syncSettingsProviderFields);
    $('btn-toggle-api-key').addEventListener('click', (e) => {
      const inp = $('set-api-key');
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      e.currentTarget.textContent = I18n.t(show ? 'hideBtn' : 'showBtn');
    });
    $('btn-test-ai').addEventListener('click', async () => {
      const status = $('test-ai-status');
      status.textContent = I18n.t('toastAiTesting');
      try {
        await AiScanner.testConnection({
          aiProvider: $('set-ai-provider').value,
          apiKey: $('set-api-key').value.trim(),
          aiModel: $('set-ai-model').value.trim(),
          customBaseUrl: $('set-base-url').value.trim()
        });
        status.textContent = I18n.t('toastAiConnected');
      } catch (err) {
        status.textContent = `✕ ${err.message}`;
      }
    });
    $('btn-save-settings').addEventListener('click', saveSettingsFromModal);
    $('btn-export-backup').addEventListener('click', async () => {
      const data = await Storage.exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `saffronnote-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast(I18n.t('toastBackupExported'), 'success');
    });
    $('import-backup-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = await Storage.importBackup(text);
        await loadData();
        showToast(I18n.t('toastBackupImported', { r: res.importedRecipes, g: res.importedGroceries }), 'success');
        scheduleCloudSync();
      } catch (err) {
        showToast(err.message || 'Import failed', 'error');
      }
      e.target.value = '';
    });
    $('btn-clear-all-data').addEventListener('click', async () => {
      if (!global.confirm(I18n.t('confirmClearAll'))) return;
      await Storage.clearAll();
      state.recipes = [];
      state.groceries = [];
      state.activeRecipeId = null;
      updateBadges();
      renderRecipes();
      renderGroceries();
      closeModal('modal-settings');
      showToast(I18n.t('toastAllDeleted'));
    });

    // Share modal actions
    $('btn-copy-share-link').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('share-url-input').value);
        showToast(I18n.t('toastCopied'), 'success');
      } catch (_err) {}
    });
    $('btn-copy-share-text').addEventListener('click', async () => {
      const r = state.recipes.find((x) => x.id === state.activeRecipeId);
      if (!r) return;
      try {
        await navigator.clipboard.writeText(Share.formatPlainText(r));
        showToast(I18n.t('toastCopied'), 'success');
      } catch (_err) {}
    });

    // Cloud Sync actions
    if ($('btn-toggle-cloud-token')) {
      $('btn-toggle-cloud-token').addEventListener('click', (e) => {
        const inp = $('cloud-token-input');
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        e.currentTarget.textContent = I18n.t(show ? 'hideBtn' : 'showBtn');
      });
    }
    $('btn-cloud-signin').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const errEl = $('cloud-sync-error');
      errEl.classList.add('hidden');
      btn.disabled = true;
      try {
        await CloudSync.signIn($('cloud-token-input').value);
        $('cloud-token-input').value = '';
        await loadData();
        updateCloudSyncUi();
        refreshCloudModal();
        showToast(I18n.t('toastCloudSynced'), 'success');
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
      }
    });
    $('btn-cloud-sync-now').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const errEl = $('cloud-signed-in-error');
      errEl.classList.add('hidden');
      btn.disabled = true;
      try {
        await runCloudSync({ quiet: false });
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
      }
    });
    $('btn-cloud-signout').addEventListener('click', () => {
      CloudSync.signOut();
      updateCloudSyncUi();
      refreshCloudModal();
      showToast(I18n.t('toastCloudSignedOut'));
    });

    // Auto-sync when returning online or refocusing tab (throttled to 30s)
    const maybeAutoSync = () => {
      if (!CloudSync.isSignedIn()) return;
      if (Date.now() - state.lastAutoSyncAt < 30000) return;
      runCloudSync({ quiet: true });
    };
    global.addEventListener('online', maybeAutoSync);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') maybeAutoSync();
    });
  }

  function updateDiscoverShortcuts() {
    const input = $('discover-search-input');
    const q = input ? input.value.trim() : '';
    const w = I18n.t('recipeSearchWord');
    const fullQ = q ? `${q} ${w}` : w;

    const ddg = $('link-ddg');
    if (ddg) ddg.href = `https://duckduckgo.com/?q=${encodeURIComponent(fullQ)}&kp=1`;
    const google = $('link-google');
    if (google) google.href = `https://www.google.com/search?q=${encodeURIComponent(fullQ)}&safe=active`;

    const setSiteLink = (id, siteFilter, fallbackUrl) => {
      const el = $(id);
      if (!el) return;
      el.href = q
        ? `https://duckduckgo.com/?q=${encodeURIComponent(`site:${siteFilter} ${q}`)}&kp=1`
        : fallbackUrl;
    };
    setSiteLink('link-valio', 'valio.fi/reseptit', 'https://www.valio.fi/reseptit/');
    setSiteLink('link-kruoka', 'k-ruoka.fi/reseptit', 'https://www.k-ruoka.fi/reseptit');
    setSiteLink('link-kotikokki', 'kotikokki.net/reseptit', 'https://www.kotikokki.net/reseptit/');
    setSiteLink('link-martat', 'martat.fi/reseptit', 'https://www.martat.fi/ruoka/reseptit/');
  }

  /* ==================== INIT ==================== */
  async function init() {
    I18n.setLang(state.settings.uiLanguage || 'en');
    applyTheme(state.settings.theme || 'light');
    $('scan-ocr-lang').value = state.settings.ocrLanguage || 'eng+fin';
    updateEngineUi();
    updateCloudSyncUi();
    updateDiscoverShortcuts();
    bindEvents();
    setupPwa();
    await loadData();
    await checkIncomingShareLink();
    if (CloudSync.isSignedIn()) {
      runCloudSync({ quiet: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
