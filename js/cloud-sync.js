(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});
  const SYNC_KEY = 'recipeforge_cloud_sync';
  const GIST_FILENAME = 'recipeforge-sync.json';
  const API_ROOT = 'https://api.github.com';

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
  }

  function isSignedIn() {
    const cfg = getConfig();
    return Boolean(cfg && cfg.token);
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

  function mergeByTimestamp(localList, remoteList, tsField) {
    const map = new Map();
    const field = tsField || 'updatedAt';
    (remoteList || []).forEach((item) => {
      if (item && item.id) map.set(item.id, item);
    });
    (localList || []).forEach((item) => {
      if (!item || !item.id) return;
      const existing = map.get(item.id);
      if (!existing || (Number(item[field]) || 0) >= (Number(existing[field]) || 0)) {
        map.set(item.id, item);
      }
    });
    return Array.from(map.values());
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
        description: 'RecipeForge Private Cloud Sync',
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload)
          }
        }
      })
    });
  }

  async function signIn(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) throw new Error('Please paste your GitHub token.');
    const user = await ghRequest('/user', cleanToken);
    const cfg = {
      token: cleanToken,
      username: user.login || 'GitHub User',
      avatarUrl: user.avatar_url || '',
      gistId: null,
      gistUrl: '',
      lastSyncedAt: null
    };
    saveConfig(cfg);
    return syncNow();
  }

  function signOut() {
    saveConfig(null);
  }

  async function syncNow() {
    const cfg = getConfig();
    if (!cfg || !cfg.token) throw new Error('Not signed in to GitHub Cloud Sync.');

    const [localRecipes, localGroceries] = await Promise.all([
      RecipeForge.Storage.getAll('recipes'),
      RecipeForge.Storage.getAll('groceries')
    ]);

    const initialPayload = {
      app: 'RecipeForge',
      version: 1,
      updatedAt: Date.now(),
      recipes: localRecipes,
      groceries: localGroceries
    };

    const gist = await findOrCreateGist(cfg.token, cfg.gistId, initialPayload);
    let remoteData = { recipes: [], groceries: [] };
    const fileObj = gist.files && gist.files[GIST_FILENAME];
    if (fileObj && fileObj.content) {
      try {
        remoteData = JSON.parse(fileObj.content);
      } catch (_err) {}
    }

    const mergedRecipes = mergeByTimestamp(localRecipes, remoteData.recipes, 'updatedAt');
    const mergedGroceries = mergeByTimestamp(localGroceries, remoteData.groceries, 'createdAt');

    for (const r of mergedRecipes) {
      await RecipeForge.Storage.put('recipes', RecipeForge.Storage.normalizeRecipe(r));
    }
    for (const g of mergedGroceries) {
      await RecipeForge.Storage.put('groceries', g);
    }

    const nextPayload = {
      app: 'RecipeForge',
      version: 1,
      updatedAt: Date.now(),
      recipes: mergedRecipes,
      groceries: mergedGroceries
    };

    await ghRequest(`/gists/${gist.id}`, cfg.token, {
      method: 'PATCH',
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(nextPayload)
          }
        }
      })
    });

    const updatedCfg = Object.assign({}, cfg, {
      gistId: gist.id,
      gistUrl: gist.html_url || '',
      lastSyncedAt: Date.now()
    });
    saveConfig(updatedCfg);

    return {
      config: updatedCfg,
      recipeCount: mergedRecipes.length,
      groceryCount: mergedGroceries.length
    };
  }

  RecipeForge.CloudSync = {
    getConfig,
    isSignedIn,
    signIn,
    signOut,
    syncNow
  };
})(window);
