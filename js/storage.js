(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});

  const DB_NAME = 'RecipeForgeDB';
  const DB_VERSION = 1;
  const STORES = ['recipes', 'groceries'];
  const SETTINGS_KEY = 'recipeforge_settings';
  const FALLBACK_PREFIX = 'recipeforge_store_';

  const DEFAULT_SETTINGS = {
    theme: 'light',
    uiLanguage: 'en',
    ocrLanguage: 'eng+fin',
    soundEnabled: true,
    aiProvider: 'none',
    apiKey: '',
    aiModel: 'gemini-2.5-flash',
    customBaseUrl: 'http://localhost:11434/v1'
  };

  let dbPromise = null;
  let useLocalFallback = false;

  function uid(prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix || 'id'}_${Date.now().toString(36)}_${rand}`;
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!global.indexedDB) {
        useLocalFallback = true;
        resolve(null);
        return;
      }
      try {
        const req = global.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          STORES.forEach((storeName) => {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName, { keyPath: 'id' });
            }
          });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          useLocalFallback = true;
          resolve(null);
        };
      } catch (_err) {
        useLocalFallback = true;
        resolve(null);
      }
    });
    return dbPromise;
  }

  function readFallback(storeName) {
    try {
      const raw = global.localStorage.getItem(FALLBACK_PREFIX + storeName);
      return raw ? JSON.parse(raw) : [];
    } catch (_err) {
      return [];
    }
  }

  function writeFallback(storeName, items) {
    try {
      global.localStorage.setItem(FALLBACK_PREFIX + storeName, JSON.stringify(items));
    } catch (_err) {
      // Ignore quota errors in fallback mode
    }
  }

  async function getAll(storeName) {
    const db = await openDb();
    if (!db || useLocalFallback) {
      return readFallback(storeName);
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getById(storeName, id) {
    const db = await openDb();
    if (!db || useLocalFallback) {
      return readFallback(storeName).find((item) => item.id === id) || null;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function put(storeName, record) {
    const item = Object.assign({ id: uid(storeName.slice(0, 3)) }, record);
    const db = await openDb();
    if (!db || useLocalFallback) {
      const items = readFallback(storeName);
      const idx = items.findIndex((x) => x.id === item.id);
      if (idx >= 0) items[idx] = item;
      else items.push(item);
      writeFallback(storeName, items);
      return item;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(item);
      req.onsuccess = () => resolve(item);
      req.onerror = () => reject(req.error);
    });
  }

  async function remove(storeName, id) {
    const db = await openDb();
    if (!db || useLocalFallback) {
      const items = readFallback(storeName).filter((x) => x.id !== id);
      writeFallback(storeName, items);
      return true;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function clearStore(storeName) {
    const db = await openDb();
    if (!db || useLocalFallback) {
      writeFallback(storeName, []);
      return true;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  function detectBrowserLanguage() {
    const navLang = (global.navigator && (global.navigator.language || (global.navigator.languages && global.navigator.languages[0]))) || 'en';
    const lower = String(navLang).toLowerCase();
    if (lower.startsWith('fi')) return 'fi';
    if (lower.startsWith('sv')) return 'sv';
    return 'en';
  }

  function getSettings() {
    try {
      const raw = global.localStorage.getItem(SETTINGS_KEY);
      if (!raw) {
        return Object.assign({}, DEFAULT_SETTINGS, { uiLanguage: detectBrowserLanguage() });
      }
      return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    } catch (_err) {
      return Object.assign({}, DEFAULT_SETTINGS, { uiLanguage: detectBrowserLanguage() });
    }
  }

  function saveSettings(partial) {
    const merged = Object.assign({}, getSettings(), partial);
    try {
      global.localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    } catch (_err) {}
    return merged;
  }

  function normalizeStepImages(rawStepImages, stepCount) {
    const out = [];
    const src = Array.isArray(rawStepImages) ? rawStepImages : [];
    const isValidImg = (u) => typeof u === 'string' && (u.startsWith('data:image/') || u.startsWith('https://') || u.startsWith('http://'));
    for (let i = 0; i < stepCount; i++) {
      const entry = src[i];
      if (Array.isArray(entry)) {
        out.push(entry.filter(isValidImg));
      } else if (isValidImg(entry)) {
        out.push([entry]);
      } else {
        out.push([]);
      }
    }
    return out;
  }

  function normalizeRecipe(raw) {
    const now = Date.now();
    const list = (arr) => (Array.isArray(arr) ? arr.map((x) => String(x || '').trim()).filter(Boolean) : []);
    const steps = list(raw.steps);
    return {
      id: raw.id || uid('rec'),
      title: String(raw.title || 'Untitled Recipe').trim(),
      description: String(raw.description || '').trim(),
      category: String(raw.category || 'main').toLowerCase().trim() || 'main',
      difficulty: ['easy', 'medium', 'hard'].includes(raw.difficulty) ? raw.difficulty : 'medium',
      prepTimeMin: Math.max(0, Number(raw.prepTimeMin) || 0),
      cookTimeMin: Math.max(0, Number(raw.cookTimeMin) || 0),
      servings: Math.max(1, Math.min(100, Number(raw.servings) || 4)),
      ovenTemp: String(raw.ovenTemp || '').trim(),
      ingredients: list(raw.ingredients),
      steps,
      stepImages: normalizeStepImages(raw.stepImages, steps.length),
      tags: list(raw.tags),
      notes: String(raw.notes || '').trim(),
      source: String(raw.source || 'Custom').trim(),
      imageDataUrl: typeof raw.imageDataUrl === 'string' ? raw.imageDataUrl : '',
      favorite: Boolean(raw.favorite),
      timesCooked: Math.max(0, Number(raw.timesCooked) || 0),
      lastCookedAt: raw.lastCookedAt ? Number(raw.lastCookedAt) : null,
      createdAt: raw.createdAt ? Number(raw.createdAt) : now,
      updatedAt: raw.updatedAt ? Number(raw.updatedAt) : now
    };
  }

  function loadImageFromSource(source) {
    return new Promise((resolve, reject) => {
      if (source instanceof HTMLCanvasElement) {
        resolve(source);
        return;
      }
      const img = new Image();
      let revokeUrl = null;
      img.onload = () => {
        if (revokeUrl) URL.revokeObjectURL(revokeUrl);
        resolve(img);
      };
      img.onerror = (err) => {
        if (revokeUrl) URL.revokeObjectURL(revokeUrl);
        reject(err || new Error('Could not load image'));
      };
      if (typeof source === 'string') {
        img.crossOrigin = 'anonymous';
        img.src = source;
      } else if (source instanceof Blob || source instanceof File) {
        revokeUrl = URL.createObjectURL(source);
        img.src = revokeUrl;
      } else {
        reject(new Error('Unsupported image source'));
      }
    });
  }

  async function compressImageDataUrl(source, maxDim, quality) {
    const limit = maxDim || 900;
    const q = typeof quality === 'number' ? quality : 0.78;
    const el = await loadImageFromSource(source);
    const srcW = el.naturalWidth || el.width || 1;
    const srcH = el.naturalHeight || el.height || 1;
    const scale = Math.min(1, limit / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(el, 0, 0, dstW, dstH);
    return canvas.toDataURL('image/jpeg', q);
  }

  async function exportBackup() {
    const [recipes, groceries] = await Promise.all([getAll('recipes'), getAll('groceries')]);
    return {
      app: 'SaffronNote',
      version: 1,
      exportedAt: new Date().toISOString(),
      recipes,
      groceries,
      settings: Object.assign({}, getSettings(), { apiKey: '' })
    };
  }

  async function importBackup(jsonText) {
    const data = JSON.parse(jsonText);
    if (!data || (data.app !== 'SaffronNote' && data.app !== 'RecipeForge' && !Array.isArray(data.recipes))) {
      throw new Error('This file is not a valid SaffronNote backup.');
    }
    let importedRecipes = 0;
    let importedGroceries = 0;

    if (Array.isArray(data.recipes)) {
      for (const r of data.recipes) {
        if (!r || !r.title) continue;
        await put('recipes', normalizeRecipe(r));
        importedRecipes++;
      }
    }
    if (Array.isArray(data.groceries)) {
      for (const g of data.groceries) {
        if (!g || !g.text) continue;
        await put('groceries', {
          id: g.id || uid('gro'),
          text: String(g.text).trim(),
          recipeTitle: String(g.recipeTitle || '').trim(),
          checked: Boolean(g.checked),
          createdAt: Number(g.createdAt) || Date.now()
        });
        importedGroceries++;
      }
    }
    return { importedRecipes, importedGroceries };
  }

  async function clearAll() {
    await Promise.all([clearStore('recipes'), clearStore('groceries')]);
  }

  RecipeForge.Storage = {
    DEFAULT_SETTINGS,
    uid,
    getAll,
    getById,
    put,
    remove,
    clearStore,
    getSettings,
    saveSettings,
    normalizeRecipe,
    compressImageDataUrl,
    exportBackup,
    importBackup,
    clearAll
  };
})(window);
