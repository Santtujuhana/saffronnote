(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});

  const RECIPE_JSON_PROMPT = `Extract the recipe from the provided input and return ONLY a single valid JSON object with this exact schema (no markdown fences, no commentary). Keep the recipe in its original language (e.g. Finnish stays Finnish, English stays English). Fix any OCR typos cleanly.
{
  "title": "Recipe name",
  "description": "1 concise appetizing sentence describing the dish",
  "category": "one of: breakfast, main, pasta, soup, salad, baking, snack, drink",
  "difficulty": "one of: easy, medium, hard",
  "prepTimeMin": 15,
  "cookTimeMin": 30,
  "servings": 4,
  "ovenTemp": "e.g. 200 °C or empty string",
  "ingredients": ["500 g salmon fillet, cubed", "2 dl cream"],
  "steps": ["Clear step 1 with any time durations intact.", "Clear step 2."],
  "tags": ["weeknight", "fish"],
  "notes": "Any tips, variations, or notes from the recipe"
}`;

  function extractJsonFromResponse(raw) {
    const text = String(raw || '').trim();
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const cleaned = fence ? fence[1].trim() : text;
    try {
      return JSON.parse(cleaned);
    } catch (_err) {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start >= 0 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error('AI returned invalid JSON. Try again or use Local OCR.');
    }
  }

  function parseDataUrlParts(dataUrl) {
    const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return null;
    return { mimeType: m[1], base64: m[2] };
  }

  async function callGemini(parts, settings) {
    const apiKey = (settings.apiKey || '').trim();
    if (!apiKey) throw new Error('Please add your Gemini API key in AI & Settings.');
    const model = (settings.aiModel || 'gemini-2.5-flash').trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${body.slice(0, 220)}`);
    }
    const data = await res.json();
    const text = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
      ? data.candidates[0].content.parts.map((p) => p.text || '').join('')
      : '';
    if (!text) throw new Error('Gemini returned an empty response.');
    return text;
  }

  async function callOpenAiCompat(contentParts, settings) {
    const provider = settings.aiProvider;
    const apiKey = (settings.apiKey || '').trim();
    if (provider === 'openai' && !apiKey) {
      throw new Error('Please add your OpenAI API key in AI & Settings.');
    }
    const base = provider === 'openai'
      ? 'https://api.openai.com/v1'
      : (settings.customBaseUrl || 'http://localhost:11434/v1').replace(/\/+$/, '');
    const model = (settings.aiModel || (provider === 'openai' ? 'gpt-4o-mini' : 'llama3.2-vision')).trim();
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: 'You are an expert cookbook assistant that returns strictly valid JSON with no extra text.' },
          { role: 'user', content: contentParts }
        ]
      })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`AI API error (${res.status}): ${body.slice(0, 220)}`);
    }
    const data = await res.json();
    const text = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
    if (!text) throw new Error('AI provider returned an empty response.');
    return text;
  }

  function normalizeAiRecipe(parsed, sourceLabel) {
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('AI response did not contain a recipe object.');
    }
    const validCats = ['breakfast', 'main', 'pasta', 'soup', 'salad', 'baking', 'snack', 'drink'];
    const validDiff = ['easy', 'medium', 'hard'];
    const toList = (v) => (Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean) : []);
    return {
      title: String(parsed.title || 'Scanned Recipe').trim(),
      description: String(parsed.description || '').trim(),
      category: validCats.includes(parsed.category) ? parsed.category : 'main',
      difficulty: validDiff.includes(parsed.difficulty) ? parsed.difficulty : 'medium',
      prepTimeMin: Math.max(0, Number(parsed.prepTimeMin) || 0),
      cookTimeMin: Math.max(0, Number(parsed.cookTimeMin) || 0),
      servings: Math.max(1, Math.min(100, Number(parsed.servings) || 4)),
      ovenTemp: String(parsed.ovenTemp || '').trim(),
      ingredients: toList(parsed.ingredients),
      steps: toList(parsed.steps),
      tags: toList(parsed.tags),
      notes: String(parsed.notes || '').trim(),
      source: sourceLabel || 'AI Camera Scan'
    };
  }

  async function extractRecipeFromImages(imageDataUrls, settings) {
    if (!settings || !settings.aiProvider || settings.aiProvider === 'none') {
      throw new Error('AI Provider is set to Off.');
    }
    let raw;
    if (settings.aiProvider === 'gemini') {
      const parts = [{ text: RECIPE_JSON_PROMPT }];
      imageDataUrls.forEach((url) => {
        const parsed = parseDataUrlParts(url);
        if (parsed) {
          parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
        }
      });
      raw = await callGemini(parts, settings);
    } else {
      const content = [{ type: 'text', text: RECIPE_JSON_PROMPT }];
      imageDataUrls.forEach((url) => {
        content.push({ type: 'image_url', image_url: { url } });
      });
      raw = await callOpenAiCompat(content, settings);
    }
    return normalizeAiRecipe(extractJsonFromResponse(raw), 'AI Camera Scan');
  }

  async function extractRecipeFromText(rawText, settings) {
    if (!settings || !settings.aiProvider || settings.aiProvider === 'none') {
      throw new Error('AI Provider is set to Off.');
    }
    const prompt = `${RECIPE_JSON_PROMPT}\n\nRecipe text:\n${String(rawText || '').slice(0, 18000)}`;
    const raw = settings.aiProvider === 'gemini'
      ? await callGemini([{ text: prompt }], settings)
      : await callOpenAiCompat(prompt, settings);
    return normalizeAiRecipe(extractJsonFromResponse(raw), 'AI Text Parse');
  }

  async function testConnection(settings) {
    const prompt = 'Reply ONLY with JSON: {"ok": true}';
    const raw = settings.aiProvider === 'gemini'
      ? await callGemini([{ text: prompt }], settings)
      : await callOpenAiCompat(prompt, settings);
    const parsed = extractJsonFromResponse(raw);
    return parsed && parsed.ok !== false;
  }

  RecipeForge.AiScanner = {
    extractRecipeFromImages,
    extractRecipeFromText,
    testConnection
  };
})(window);
