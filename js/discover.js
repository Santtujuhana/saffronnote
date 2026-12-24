(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});
  const API_BASE = 'https://www.themealdb.com/api/json/v1/1';

  const CATEGORY_MAP = {
    breakfast: 'breakfast',
    dessert: 'baking',
    pasta: 'pasta',
    side: 'salad',
    starter: 'soup',
    seafood: 'main',
    chicken: 'main',
    beef: 'main',
    pork: 'main',
    lamb: 'main',
    vegetarian: 'main',
    vegan: 'main',
    miscellaneous: 'main',
    goat: 'main'
  };

  async function fetchJson(path) {
    const res = await fetch(`${API_BASE}/${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`TheMealDB returned HTTP ${res.status}`);
    return res.json();
  }

  const FI_TO_EN = {
    lohikeitto: 'salmon',
    lohi: 'salmon',
    kana: 'chicken',
    broileri: 'chicken',
    keitto: 'soup',
    kala: 'fish',
    peruna: 'potato',
    naudanliha: 'beef',
    nauta: 'beef',
    possu: 'pork',
    porsas: 'pork',
    kakku: 'cake',
    piirakka: 'pie',
    salaatti: 'salad',
    leipä: 'bread',
    porkkana: 'carrot',
    tomaatti: 'tomato',
    sieni: 'mushroom',
    katkarapu: 'prawn',
    riisi: 'rice',
    linssi: 'lentil',
    pinaatti: 'spinach',
    suklaa: 'chocolate',
    omena: 'apple',
    marja: 'berry',
    pannukakku: 'pancake'
  };

  async function searchByName(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const data = await fetchJson(`search.php?s=${encodeURIComponent(q)}`);
    if (Array.isArray(data.meals) && data.meals.length) return data.meals;

    const lower = q.toLowerCase();
    let mapped = FI_TO_EN[lower] || '';
    if (!mapped) {
      for (const [fi, en] of Object.entries(FI_TO_EN)) {
        if (lower.includes(fi)) {
          mapped = en;
          break;
        }
      }
    }
    if (mapped && mapped !== lower) {
      const retry = await fetchJson(`search.php?s=${encodeURIComponent(mapped)}`);
      return Array.isArray(retry.meals) ? retry.meals : [];
    }
    return [];
  }

  async function filterByCategory(category) {
    const data = await fetchJson(`filter.php?c=${encodeURIComponent(category)}`);
    return Array.isArray(data.meals) ? data.meals : [];
  }

  async function filterByIngredient(ingredient) {
    const data = await fetchJson(`filter.php?i=${encodeURIComponent(ingredient)}`);
    return Array.isArray(data.meals) ? data.meals : [];
  }

  async function getMealById(id) {
    const data = await fetchJson(`lookup.php?i=${encodeURIComponent(id)}`);
    return Array.isArray(data.meals) && data.meals.length ? data.meals[0] : null;
  }

  async function getRandomMeal() {
    const data = await fetchJson('random.php');
    return Array.isArray(data.meals) && data.meals.length ? data.meals[0] : null;
  }

  async function getCategories() {
    const data = await fetchJson('list.php?c=list');
    return Array.isArray(data.meals) ? data.meals.map((m) => m.strCategory).filter(Boolean) : [];
  }

  function splitInstructions(raw) {
    const cleaned = String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .trim();
    if (!cleaned) return [];

    // Try line breaks first
    let lines = cleaned
      .split(/\n+/)
      .map((l) => l.replace(/^\s*(?:step\s+\d+:?|\d+[.)])\s*/i, '').trim())
      .filter((l) => l.length > 3);

    if (lines.length === 1 && lines[0].length > 220) {
      lines = lines[0]
        .split(/(?<=[.!?])\s+(?=[A-Z])/)
        .map((s) => s.trim())
        .filter((s) => s.length > 3);
    }
    return lines;
  }

  function mealToRecipe(meal) {
    if (!meal) return null;
    const ingredients = [];
    for (let i = 1; i <= 20; i++) {
      const ing = String(meal[`strIngredient${i}`] || '').trim();
      const meas = String(meal[`strMeasure${i}`] || '').trim();
      if (ing) {
        ingredients.push(meas ? `${meas} ${ing}` : ing);
      }
    }

    const steps = splitInstructions(meal.strInstructions);
    const catKey = String(meal.strCategory || '').toLowerCase();
    const mappedCat = CATEGORY_MAP[catKey] || (/\bsoup\b/i.test(meal.strMeal || '') ? 'soup' : 'main');
    const tags = [];
    if (meal.strArea) tags.push(meal.strArea.toLowerCase());
    if (meal.strCategory) tags.push(meal.strCategory.toLowerCase());
    if (meal.strTags) {
      meal.strTags.split(',').forEach((t) => {
        const clean = t.trim().toLowerCase();
        if (clean && !tags.includes(clean)) tags.push(clean);
      });
    }

    const estCook = Math.min(90, Math.max(15, steps.length * 6));
    return {
      title: String(meal.strMeal || 'Online Recipe').trim(),
      description: [meal.strArea, meal.strCategory].filter(Boolean).join(' • ') + ' dish from TheMealDB.',
      category: mappedCat,
      difficulty: steps.length > 8 ? 'hard' : steps.length > 4 ? 'medium' : 'easy',
      prepTimeMin: 15,
      cookTimeMin: estCook,
      servings: 4,
      ovenTemp: '',
      ingredients,
      steps,
      tags: tags.slice(0, 5),
      notes: meal.strSource ? `Original recipe: ${meal.strSource}` : '',
      source: 'TheMealDB',
      externalId: meal.idMeal ? `themealdb_${meal.idMeal}` : '',
      imageDataUrl: typeof meal.strMealThumb === 'string' && meal.strMealThumb.startsWith('https://') ? meal.strMealThumb : '',
      favorite: false,
      timesCooked: 0
    };
  }

  function matchLocalRecipesByIngredients(recipes, queryCsv) {
    const terms = String(queryCsv || '')
      .toLowerCase()
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (!terms.length) return [];

    const results = [];
    for (const r of recipes || []) {
      const ingText = (r.ingredients || []).join(' ').toLowerCase();
      const titleText = (r.title || '').toLowerCase();
      const matched = [];
      const missingTerms = [];

      for (const term of terms) {
        if (ingText.includes(term) || titleText.includes(term)) {
          matched.push(term);
        } else {
          missingTerms.push(term);
        }
      }

      if (matched.length > 0) {
        results.push({
          recipe: r,
          matched,
          matchCount: matched.length,
          matchPct: Math.round((matched.length / terms.length) * 100)
        });
      }
    }

    return results.sort((a, b) => b.matchCount - a.matchCount || b.matchPct - a.matchPct);
  }

  RecipeForge.Discover = {
    searchByName,
    filterByCategory,
    filterByIngredient,
    getMealById,
    getRandomMeal,
    getCategories,
    mealToRecipe,
    matchLocalRecipesByIngredients
  };
})(window);
