(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});
  const SYNC_KEY = 'recipeforge_cloud_sync';
  const GIST_FILENAME = 'saffronnote-sync.json';
  const API_ROOT = 'https://api.github.com';
  const TOMBSTONE_TTL_MS = 90 * 24 * 3600 * 1000;

  let inFlightPromise = null;

  function getConfig() {
    try {
      const raw = global.localStorage.getItem(SYNC_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  function saveConfig(cfg) {
    try {
      if (!cfg) global.localStorage.removeItem(SYNC_KEY);
      else global.localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
    } catch (_err) {}
    return cfg;
  }

  function isSignedIn() {
    const cfg = getConfig();
    return Boolean(cfg && cfg.token && cfg.username);
  }

  async function ghRequest(path, token, options) {
    const opts = options || {};
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`
    };
    if (opts.body) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${API_ROOT}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body || undefined,
      cache: 'no-store'
    });

    if (!res.ok) {
      let msg = '';
      try {
        const j = await res.json();
        msg = j && j.message ? j.message : '';
      } catch (_e) {}
      if (res.status === 401) throw new Error('Invalid or expired GitHub token. Create one with the "gist" scope.');
      if (res.status === 403) throw new Error(msg || 'GitHub rejected the request (check "gist" permission).');
      const err = new Error(msg ? `GitHub (${res.status}): ${msg}` : `GitHub request failed (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  function recordTimestamp(item, tsField) {
    return Number(item && (item[tsField] || item.updatedAt || item.createdAt)) || 0;
  }

  function mergeTombstoneBuckets(localTombs, remoteTombs) {
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    const out = { recipes: {}, groceries: {} };
    ['recipes', 'groceries'].forEach((bucket) => {
      const a = (localTombs && typeof localTombs[bucket] === 'object' && localTombs[bucket]) || {};
      const b = (remoteTombs && typeof remoteTombs[bucket] === 'object' && remoteTombs[bucket]) || {};
      new Set([...Object.keys(a), ...Object.keys(b)]).forEach((id) => {
        const ts = Math.max(Number(a[id]) || 0, Number(b[id]) || 0);
        if (ts > cutoff) out[bucket][id] = ts;
      });
    });
    return out;
  }

  function mergeCollection(localList, remoteList, tsField, tombMap) {
    const byId = new Map();
    const tombs = tombMap || {};

    const consider = (item) => {
      if (!item || !item.id) return;
      const ts = recordTimestamp(item, tsField);
      const deletedAt = Number(tombs[item.id]) || 0;
      if (deletedAt > 0 && deletedAt >= ts) return;

      const prev = byId.get(item.id);
      if (!prev || ts >= recordTimestamp(prev, tsField)) {
        byId.set(item.id, item);
      }
    };

    (Array.isArray(remoteList) ? remoteList : []).forEach(consider);
    (Array.isArray(localList) ? localList : []).forEach(consider);
    return Array.from(byId.values());
  }

  async function readGistPayload(gist, token) {
    const fileObj = gist && gist.files && gist.files[GIST_FILENAME];
    if (!fileObj) return null;

    let rawContent = fileObj.content || '';
    if (fileObj.truncated && fileObj.raw_url) {
      const rawRes = await fetch(fileObj.raw_url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store'
      });
      if (rawRes.ok) {
        rawContent = await rawRes.text();
      }
    }
    if (!rawContent) return null;
    try {
      return JSON.parse(rawContent);
    } catch (_err) {
      return null;
    }
  }

  async function findOrCreateGist(token, existingGistId, payload) {
    if (existingGistId) {
      try {
        return await ghRequest(`/gists/${existingGistId}`, token);
      } catch (err) {
        if (err.status !== 404) throw err;
      }
    }

    const gists = await ghRequest('/gists?per_page=100', token);
    const match = Array.isArray(gists)
      ? gists.find((g) => g && g.files && g.files[GIST_FILENAME])
      : null;
    if (match) {
      return ghRequest(`/gists/${match.id}`, token);
    }

    return ghRequest('/gists', token, {
      method: 'POST',
      body: JSON.stringify({
        description: 'SaffronNote Private Cloud Sync',
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload)
          }
        }
      })
    });
  }

  async function runSyncCycle(cfg) {
    const [localRecipes, localGroceries] = await Promise.all([
      RecipeForge.Storage.getAll('recipes'),
      RecipeForge.Storage.getAll('groceries')
    ]);
    const localTombs = RecipeForge.Storage.getTombstones();

    const initialPayload = {
      app: 'SaffronNote',
      version: 2,
      updatedAt: Date.now(),
      recipes: localRecipes,
      groceries: localGroceries,
      tombstones: localTombs
    };

    const gist = await findOrCreateGist(cfg.token, cfg.gistId, initialPayload);
    const remoteData = (await readGistPayload(gist, cfg.token)) || {};

    const mergedTombs = mergeTombstoneBuckets(localTombs, remoteData.tombstones);
    const mergedRecipes = mergeCollection(localRecipes, remoteData.recipes, 'updatedAt', mergedTombs.recipes)
      .map((r) => RecipeForge.Storage.normalizeRecipe(r));
    const mergedGroceries = mergeCollection(localGroceries, remoteData.groceries, 'createdAt', mergedTombs.groceries);

    const nextPayload = {
      app: 'SaffronNote',
      version: 2,
      updatedAt: Date.now(),
      recipes: mergedRecipes,
      groceries: mergedGroceries,
      tombstones: mergedTombs
    };

    await RecipeForge.Storage.replaceFromSyncSnapshot(nextPayload);

    const updatedGist = await ghRequest(`/gists/${gist.id}`, cfg.token, {
      method: 'PATCH',
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(nextPayload)
          }
        }
      })
    });

    const updatedCfg = saveConfig(Object.assign({}, cfg, {
      gistId: gist.id,
      gistUrl: (updatedGist && updatedGist.html_url) || gist.html_url || '',
      lastSyncedAt: Date.now(),
      lastError: ''
    }));

    return {
      config: updatedCfg,
      recipeCount: mergedRecipes.length,
      groceryCount: mergedGroceries.length
    };
  }

  async function syncNow() {
    if (inFlightPromise) return inFlightPromise;
    const cfg = getConfig();
    if (!cfg || !cfg.token) throw new Error('Not signed in to GitHub Cloud Sync.');

    inFlightPromise = (async () => {
      try {
        return await runSyncCycle(cfg);
      } catch (err) {
        saveConfig(Object.assign({}, cfg, {
          lastError: err && err.message ? err.message : 'Sync failed.'
        }));
        throw err;
      } finally {
        inFlightPromise = null;
      }
    })();

    return inFlightPromise;
  }

  async function signIn(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) throw new Error('Please paste your GitHub token.');
    const user = await ghRequest('/user', cleanToken);
    saveConfig({
      token: cleanToken,
      username: user.login || 'GitHub User',
      avatarUrl: user.avatar_url || '',
      gistId: '',
      gistUrl: '',
      lastSyncedAt: null,
      lastError: ''
    });
    return syncNow();
  }

  function signOut() {
    saveConfig(null);
  }

  RecipeForge.CloudSync = {
    getConfig,
    isSignedIn,
    signIn,
    signOut,
    syncNow
  };
})(window);
