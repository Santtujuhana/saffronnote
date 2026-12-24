(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});

  function bytesToBase64Url(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function base64UrlToBytes(b64) {
    let norm = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (norm.length % 4) norm += '=';
    const bin = atob(norm);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function compressBytes(bytes) {
    if (typeof CompressionStream !== 'function') return null;
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return new Uint8Array(buf);
    } catch (_err) {
      return null;
    }
  }

  async function decompressBytes(bytes) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('This browser does not support compressed share links.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  function compactRecipe(recipe) {
    return {
      v: 1,
      t: recipe.title || 'Shared Recipe',
      d: recipe.description || '',
      c: recipe.category || 'main',
      df: recipe.difficulty || 'medium',
      pt: recipe.prepTimeMin || 0,
      ct: recipe.cookTimeMin || 0,
      s: recipe.servings || 4,
      o: recipe.ovenTemp || '',
      i: Array.isArray(recipe.ingredients) ? recipe.ingredients : [],
      st: Array.isArray(recipe.steps) ? recipe.steps : [],
      tg: Array.isArray(recipe.tags) ? recipe.tags : [],
      n: recipe.notes || '',
      sr: recipe.source || 'Shared Link'
    };
  }

  function inflateRecipe(payload) {
    if (!payload || !payload.t) throw new Error('Invalid shared recipe link.');
    return {
      title: String(payload.t),
      description: String(payload.d || ''),
      category: String(payload.c || 'main'),
      difficulty: ['easy', 'medium', 'hard'].includes(payload.df) ? payload.df : 'medium',
      prepTimeMin: Number(payload.pt) || 0,
      cookTimeMin: Number(payload.ct) || 0,
      servings: Number(payload.s) || 4,
      ovenTemp: String(payload.o || ''),
      ingredients: Array.isArray(payload.i) ? payload.i.map(String) : [],
      steps: Array.isArray(payload.st) ? payload.st.map(String) : [],
      tags: Array.isArray(payload.tg) ? payload.tg.map(String) : [],
      notes: String(payload.n || ''),
      source: String(payload.sr || 'Shared Link'),
      imageDataUrl: ''
    };
  }

  async function buildShareUrl(recipe) {
    const json = JSON.stringify(compactRecipe(recipe));
    const rawBytes = new TextEncoder().encode(json);
    const compressed = await compressBytes(rawBytes);
    const baseUrl = `${global.location.origin}${global.location.pathname}`;
    if (compressed) {
      return `${baseUrl}#recipe=z_${bytesToBase64Url(compressed)}`;
    }
    return `${baseUrl}#recipe=r_${bytesToBase64Url(rawBytes)}`;
  }

  async function parseShareHash() {
    const hash = global.location.hash || '';
    if (!hash.startsWith('#recipe=')) return null;
    const encoded = hash.slice('#recipe='.length);
    try {
      let bytes;
      if (encoded.startsWith('z_')) {
        bytes = await decompressBytes(base64UrlToBytes(encoded.slice(2)));
      } else if (encoded.startsWith('r_')) {
        bytes = base64UrlToBytes(encoded.slice(2));
      } else {
        return null;
      }
      const json = new TextDecoder().decode(bytes);
      return inflateRecipe(JSON.parse(json));
    } catch (_err) {
      return null;
    }
  }

  function formatPlainText(recipe) {
    const lines = [recipe.title];
    const meta = [];
    if (recipe.servings) meta.push(`Servings: ${recipe.servings}`);
    if (recipe.prepTimeMin) meta.push(`Prep: ${recipe.prepTimeMin} min`);
    if (recipe.cookTimeMin) meta.push(`Cook: ${recipe.cookTimeMin} min`);
    if (recipe.ovenTemp) meta.push(`Oven: ${recipe.ovenTemp}`);
    if (meta.length) lines.push(meta.join(' • '));
    const tr = (k, fallback) => (RecipeForge.I18n && typeof RecipeForge.I18n.t === 'function' ? RecipeForge.I18n.t(k) : fallback);
    lines.push('');
    lines.push(tr('sharePlainIngredients', 'INGREDIENTS'));
    (recipe.ingredients || []).forEach((ing) => lines.push(`- ${ing}`));
    lines.push('');
    lines.push(tr('sharePlainSteps', 'INSTRUCTIONS'));
    (recipe.steps || []).forEach((step, idx) => lines.push(`${idx + 1}. ${step}`));
    if (recipe.notes) {
      lines.push('');
      lines.push(`${tr('sharePlainNotes', 'NOTES')}: ${recipe.notes}`);
    }
    return lines.join('\n');
  }

  RecipeForge.Share = {
    buildShareUrl,
    parseShareHash,
    formatPlainText
  };
})(window);
