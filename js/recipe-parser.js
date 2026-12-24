(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});

  const UNICODE_FRACTIONS = {
    '½': 0.5,
    '⅓': 1 / 3,
    '⅔': 2 / 3,
    '¼': 0.25,
    '¾': 0.75,
    '⅕': 0.2,
    '⅖': 0.4,
    '⅗': 0.6,
    '⅘': 0.8,
    '⅙': 1 / 6,
    '⅚': 5 / 6,
    '⅛': 0.125,
    '⅜': 0.375,
    '⅝': 0.625,
    '⅞': 0.875
  };

  const NICE_FRACTIONS = [
    [0.125, '⅛'],
    [0.25, '¼'],
    [1 / 3, '⅓'],
    [0.5, '½'],
    [2 / 3, '⅔'],
    [0.75, '¾']
  ];

  const INGREDIENT_HEADER_RE = /^(ingredients?|what you(?:'ll)? need|for the (?:sauce|filling|dough|topping|marinade|glaze)|ainekset|ainesosat|tarvitset|täyte|taikina|kastike|kuorrute|ingredienser|du behöver|fyllning|deg|sås)\s*:?$/i;
  const STEP_HEADER_RE = /^(instructions?|directions?|method|preparation|steps?|how to make|valmistus(?:ohje)?|ohje(?:et)?|tee näin|gör så här|tillagning|instruktioner|beredning)\s*:?$/i;
  const NOTES_HEADER_RE = /^(notes?|tips?|vinkit|vinkki|huom|muistiinpanot|tips & råd|servering)\s*:?$/i;
  const SUBHEADING_RE = /^[A-Za-zÅÄÖåäö\s&-]{2,32}:$/;

  const UNIT_RE = /\b(dl|ml|l|cl|g|kg|mg|oz|lb|lbs|tbsp|tablespoons?|tsp|teaspoons?|cups?|rkl|tl|kpl|pcs?|cloves?|pinch(?:es)?|ripaus(?:ta)?|prk|tölkki|pss|pkt|ruukku|nippu|oksaa|msk|tsk|st|krm|port|annos(?:ta)?|slices?|viipale(?:tta)?|cans?|bunch(?:es)?|sprigs?)\b/i;

  function normalizeOcrText(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/ﬁ/g, 'fi')
      .replace(/ﬂ/g, 'fl')
      .replace(/[•·▪◦●‣⁃■□◆◇★☆]+/g, '- ')
      .replace(/[–—]/g, '-')
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/\t+/g, ' ')
      .replace(/ {2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function stripLeadingBullet(line) {
    return line.replace(/^\s*(?:[-*+]|\[[ xX]?\])\s*/, '').trim();
  }

  function stripLeadingStepNumber(line) {
    return line.replace(/^\s*(?:\d+[.)]|step\s+\d+:?|vaihe\s+\d+:?)\s*/i, '').trim();
  }

  function extractServings(text) {
    const m = text.match(/(?:serves|servings?|portions?|yields?|makes|annoksia|annosta|hlö|henkilölle|port(?:ioner)?)\s*:?\s*(\d{1,2})/i)
      || text.match(/\b(\d{1,2})\s*(?:servings?|portions?|annosta|annoksia|hlö|personer|port(?:ioner)?)\b/i);
    return m ? Math.max(1, Math.min(100, parseInt(m[1], 10))) : 4;
  }

  function parseDurationMinutes(str) {
    if (!str) return 0;
    let total = 0;
    const hMatch = str.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hour|hours|t|tunti|tuntia|tim|timmar)\b/i);
    const mMatch = str.match(/(\d+)\s*(?:min|mins|minute|minutes|minuutti|minuuttia|m)\b/i);
    if (hMatch) total += Math.round(parseFloat(hMatch[1].replace(',', '.')) * 60);
    if (mMatch) total += parseInt(mMatch[1], 10);
    return total;
  }

  function extractTimes(text) {
    let prepTimeMin = 0;
    let cookTimeMin = 0;
    const prepRe = /(?:prep(?:\s*time)?|esivalmistelu|valmistelu|förberedelse)\s*:?\s*([^\n,|;]{1,28})/i;
    const cookRe = /(?:cook(?:\s*time)?|bake(?:\s*time)?|kypsennys|paistoaika|tillagning|koktid)\s*:?\s*([^\n,|;]{1,28})/i;
    const totalRe = /(?:total(?:\s*time)?|kokonaisaika|valmistusaika|total\s*tid)\s*:?\s*([^\n,|;]{1,28})/i;

    const pm = text.match(prepRe);
    if (pm) prepTimeMin = parseDurationMinutes(pm[1]);
    const cm = text.match(cookRe);
    if (cm) cookTimeMin = parseDurationMinutes(cm[1]);

    if (!prepTimeMin && !cookTimeMin) {
      const tm = text.match(totalRe);
      if (tm) cookTimeMin = parseDurationMinutes(tm[1]);
    }
    if (!cookTimeMin && !prepTimeMin) {
      const anyTime = text.match(/\b(\d{1,3}\s*(?:min|mins|minute|minutes|minuuttia|h|hr|hours|tuntia))\b/i);
      if (anyTime) cookTimeMin = parseDurationMinutes(anyTime[1]);
    }
    return { prepTimeMin, cookTimeMin };
  }

  function extractOvenTemp(text) {
    const m = text.match(/\b(1[2-9]\d|2[0-6]\d|3[0-9]{2}|4[0-9]{2}|500)\s*(?:°\s*([CF])|degrees?\s*(celsius|fahrenheit)?|([CF])\b|aste(?:tta)?\b)/i);
    if (!m) return '';
    const num = parseInt(m[1], 10);
    let unit = (m[2] || m[4] || '').toUpperCase();
    if (!unit && m[3]) unit = m[3].toLowerCase().startsWith('f') ? 'F' : 'C';
    if (!unit) unit = num > 275 ? 'F' : 'C';
    return `${num} °${unit}`;
  }

  function looksLikeIngredient(line) {
    const clean = stripLeadingBullet(line);
    if (!clean || clean.length > 95) return false;
    if (/^\d+[.)]\s/.test(line) && clean.length > 48) return false;
    if (/^[\d½⅓⅔¼¾⅛⅜⅝⅞]/.test(clean) && (UNIT_RE.test(clean) || clean.length < 48)) return true;
    if (UNIT_RE.test(clean) && clean.length < 55) return true;
    if (/^[a-zäöåA-ZÄÖÅ\s,-]{3,28}$/.test(clean) && !/[.!?]$/.test(clean)) return true;
    return false;
  }

  function looksLikeMetadataLine(line) {
    if (line.length >= 56) return false;
    if (/^(?:serves|servings?|prep|cook|bake|total|yield|makes|difficulty|author|source|annoksia|annosta|valmistusaika|kypsennys|paistoaika|esivalmistelu|vaikeus|portioner|tillagning|förberedelse|koktid|ugn|uuni|oven)\b/i.test(line)) {
      return true;
    }
    if (/^\d{1,2}\s*(?:servings?|portions?|annosta|annoksia|hlö|personer|port(?:ioner)?)\.?$/i.test(line)) {
      return true;
    }
    return false;
  }

  function inferCategory(title, ingredients, steps) {
    const hay = `${title} ${ingredients.join(' ')} ${steps.join(' ')}`.toLowerCase();
    if (/\b(cake|cookie|bread|muffin|roll|bun|pastry|pie|tart|crumble|brownie|pulla|kakku|piirakka|leipä|sämpylä|bak|kaka|bulle)\b/.test(hay)) return 'baking';
    if (/\b(soup|broth|stew|chowder|ramen|keitto|soppa)\b/.test(hay)) return 'soup';
    if (/\b(pasta|spaghetti|penne|lasagna|risotto|noodle|tagliatelle|makaroni)\b/.test(hay)) return 'pasta';
    if (/\b(pancake|waffle|oatmeal|porridge|smoothie|omelet|granola|aamiainen|puuro|lettu|frukost|gröt)\b/.test(hay)) return 'breakfast';
    if (/\b(salad|slaw|vinaigrette|salaatti|sallad)\b/.test(hay)) return 'salad';
    if (/\b(drink|cocktail|mocktail|tea|coffee|lemonade|juice|juoma|dryck)\b/.test(hay)) return 'drink';
    if (/\b(dip|hummus|snack|bite|energy ball|välipala|mellanmål)\b/.test(hay)) return 'snack';
    return 'main';
  }

  function inferTags(title, ingredients) {
    const hay = `${title} ${ingredients.join(' ')}`.toLowerCase();
    const tags = [];
    if (/\b(salmon|cod|tuna|shrimp|fish|lohi|kala|lax|fisk)\b/.test(hay)) tags.push('seafood');
    if (/\b(chicken|turkey|kana|broiler|kyckling)\b/.test(hay)) tags.push('chicken');
    if (/\b(tofu|lentil|chickpea|bean|linssi|papu)\b/.test(hay)) tags.push('plant-based');
    if (/\b(garlic|valkosipuli|vitlök)\b/.test(hay)) tags.push('garlicky');
    if (/\b(quick|15 min|20 min|nopea|snabb)\b/.test(hay)) tags.push('quick');
    return tags.slice(0, 4);
  }

  function parseRecipeText(rawText, sourceLabel) {
    const text = normalizeOcrText(rawText);
    const rawLines = text.split('\n').map((l) => l.trim()).filter(Boolean);

    if (!rawLines.length) {
      return {
        title: '',
        description: '',
        category: 'main',
        difficulty: 'medium',
        prepTimeMin: 0,
        cookTimeMin: 0,
        servings: 4,
        ovenTemp: '',
        ingredients: [],
        steps: [],
        tags: [],
        notes: '',
        source: sourceLabel || 'Scanned Recipe'
      };
    }

    const servings = extractServings(text);
    const times = extractTimes(text);
    const ovenTemp = extractOvenTemp(text);

    let title = '';
    let startIdx = 0;
    for (let i = 0; i < Math.min(4, rawLines.length); i++) {
      const candidate = stripLeadingBullet(rawLines[i]);
      if (
        candidate.length >= 3 &&
        candidate.length <= 85 &&
        !INGREDIENT_HEADER_RE.test(candidate) &&
        !STEP_HEADER_RE.test(candidate) &&
        !looksLikeMetadataLine(candidate)
      ) {
        title = candidate;
        startIdx = i + 1;
        break;
      }
    }

    const ingredients = [];
    const steps = [];
    const notesLines = [];
    let section = 'unknown';

    for (let i = startIdx; i < rawLines.length; i++) {
      const rawLine = rawLines[i];
      const cleanLine = stripLeadingBullet(rawLine);
      if (!cleanLine) continue;

      if (INGREDIENT_HEADER_RE.test(cleanLine)) {
        section = 'ingredients';
        continue;
      }
      if (STEP_HEADER_RE.test(cleanLine)) {
        section = 'steps';
        continue;
      }
      if (NOTES_HEADER_RE.test(cleanLine)) {
        section = 'notes';
        continue;
      }
      if (looksLikeMetadataLine(cleanLine) && section === 'unknown') {
        continue;
      }

      if (section === 'ingredients') {
        if (SUBHEADING_RE.test(cleanLine)) {
          ingredients.push(cleanLine);
        } else {
          ingredients.push(cleanLine);
        }
      } else if (section === 'steps') {
        const stepClean = stripLeadingStepNumber(cleanLine);
        if (stepClean) {
          // Merge wrapped OCR continuation lines that don't start with a capital/number
          if (
            steps.length > 0 &&
            !/^\d+[.)]/.test(rawLine) &&
            !/^[-*+]/.test(rawLine) &&
            /^[a-zäöå]/.test(stepClean) &&
            !/[.!?]$/.test(steps[steps.length - 1])
          ) {
            steps[steps.length - 1] += ' ' + stepClean;
          } else {
            steps.push(stepClean);
          }
        }
      } else if (section === 'notes') {
        notesLines.push(cleanLine);
      } else {
        // Auto-classify when headings are missing
        if (/^\d+[.)]\s+/.test(rawLine) || cleanLine.length > 68 || (cleanLine.includes('.') && !UNIT_RE.test(cleanLine.slice(0, 12)))) {
          steps.push(stripLeadingStepNumber(cleanLine));
        } else if (looksLikeIngredient(rawLine)) {
          ingredients.push(cleanLine);
        } else {
          steps.push(stripLeadingStepNumber(cleanLine));
        }
      }
    }

    const category = inferCategory(title, ingredients, steps);
    const tags = inferTags(title, ingredients);
    const totalMin = times.prepTimeMin + times.cookTimeMin;
    const difficulty = totalMin > 0 && totalMin <= 25 ? 'easy' : totalMin > 75 ? 'hard' : 'medium';

    return {
      title: title || 'Scanned Recipe',
      description: '',
      category,
      difficulty,
      prepTimeMin: times.prepTimeMin,
      cookTimeMin: times.cookTimeMin,
      servings,
      ovenTemp,
      ingredients,
      steps,
      tags,
      notes: notesLines.join(' '),
      source: sourceLabel || 'Scanned Recipe'
    };
  }

  function parseQuantityToken(token) {
    const t = token.trim();
    if (!t) return NaN;
    if (UNICODE_FRACTIONS[t] !== undefined) return UNICODE_FRACTIONS[t];

    // Mixed number with unicode fraction e.g. "1½" or "1 ½"
    const mixedUni = t.match(/^(\d+)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])$/);
    if (mixedUni) {
      return parseInt(mixedUni[1], 10) + UNICODE_FRACTIONS[mixedUni[2]];
    }

    // Mixed number with slash fraction e.g. "1 1/2"
    const mixedSlash = t.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
    if (mixedSlash) {
      const den = parseInt(mixedSlash[3], 10);
      return den ? parseInt(mixedSlash[1], 10) + parseInt(mixedSlash[2], 10) / den : NaN;
    }

    // Simple slash fraction e.g. "1/2"
    const slash = t.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (slash) {
      const den = parseInt(slash[2], 10);
      return den ? parseInt(slash[1], 10) / den : NaN;
    }

    // Decimal (dot or European comma) or integer
    const num = parseFloat(t.replace(',', '.'));
    return Number.isFinite(num) ? num : NaN;
  }

  function formatQuantity(val, preferComma) {
    if (!Number.isFinite(val) || val <= 0) return String(val);
    const whole = Math.floor(val + 1e-6);
    const frac = val - whole;

    if (frac < 0.04) return String(whole);
    if (frac > 0.96) return String(whole + 1);

    for (const [fVal, fChar] of NICE_FRACTIONS) {
      if (Math.abs(frac - fVal) < 0.045) {
        return whole > 0 ? `${whole} ${fChar}` : fChar;
      }
    }

    const rounded = Math.round(val * 10) / 10;
    const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
    return preferComma ? str.replace('.', ',') : str;
  }

  function scaleIngredientLine(line, ratio) {
    const raw = String(line || '');
    if (!ratio || Math.abs(ratio - 1) < 0.001) return raw;

    // Match optional range like "2-3", mixed number "1 1/2", slash fraction "1/2", unicode fraction "½", or decimal "1,5"
    const leadRe = /^(\s*)(\d+\s+\d+\s*\/\s*\d+|\d+\s*[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+\s*\/\s*\d+|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*(\d+\s*\/\s*\d+|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+(?:[.,]\d+)?))?(?=\s|$|[a-zA-ZäöåÄÖÅ])/;
    const match = raw.match(leadRe);
    if (!match) return raw;

    const indent = match[1];
    const firstStr = match[2];
    const secondStr = match[3];
    const preferComma = firstStr.includes(',') || (secondStr ? secondStr.includes(',') : false);

    const firstVal = parseQuantityToken(firstStr);
    if (!Number.isFinite(firstVal)) return raw;

    let scaled = formatQuantity(firstVal * ratio, preferComma);
    if (secondStr) {
      const secondVal = parseQuantityToken(secondStr);
      if (Number.isFinite(secondVal)) {
        scaled += `-${formatQuantity(secondVal * ratio, preferComma)}`;
      }
    }
    return indent + scaled + raw.slice(match[0].length);
  }

  function extractTimersFromStep(stepText) {
    const text = String(stepText || '');
    const timers = [];
    const seen = new Set();

    // Combined hour + min e.g. "1 h 30 min"
    const comboRe = /\b(\d+)\s*(?:h|hr|hrs|hour|hours|t|tuntia|timmar)\s*(\d+)\s*(?:min|mins|minute|minutes|minuuttia|minuter)\b/gi;
    let m;
    while ((m = comboRe.exec(text)) !== null) {
      const sec = parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60;
      const label = `${m[1]}h ${m[2]}m`;
      if (sec > 0 && !seen.has(sec)) {
        seen.add(sec);
        timers.push({ label, seconds: sec });
      }
    }

    // Single ranges or durations e.g. "12 min", "20-25 minutes", "45 minuuttia", "30 sec", "2 hours"
    const singleRe = /\b(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*\d+(?:[.,]\d+)?)?\s*(hours?|hrs?|h|tuntia|tunti|timmar|minutes?|mins?|minuuttia|minuutti|minuter|min|seconds?|secs?|sekuntia|sekunti|sekunder|sek)\b/gi;
    while ((m = singleRe.exec(text)) !== null) {
      const num = parseFloat(m[1].replace(',', '.'));
      const unit = m[2].toLowerCase();
      if (!Number.isFinite(num) || num <= 0) continue;

      let sec = 0;
      let label = '';
      if (/^(h|hr|hrs|hour|hours|tunti|tuntia|timmar)/.test(unit)) {
        sec = Math.round(num * 3600);
        label = `${m[1]} h`;
      } else if (/^(sec|secs|second|seconds|sek)/.test(unit)) {
        sec = Math.round(num);
        label = `${m[1]} s`;
      } else {
        sec = Math.round(num * 60);
        label = `${m[1]} min`;
      }

      if (sec >= 10 && sec <= 12 * 3600 && !seen.has(sec)) {
        seen.add(sec);
        timers.push({ label, seconds: sec });
      }
    }

    return timers.slice(0, 3);
  }

  RecipeForge.Parser = {
    normalizeOcrText,
    parseRecipeText,
    scaleIngredientLine,
    extractTimersFromStep
  };
})(window);
