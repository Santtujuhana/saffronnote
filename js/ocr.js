(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});
  const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

  let tesseractLoadPromise = null;

  function loadTesseract() {
    if (global.Tesseract && typeof global.Tesseract.recognize === 'function') {
      return Promise.resolve(global.Tesseract);
    }
    if (tesseractLoadPromise) return tesseractLoadPromise;

    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TESSERACT_CDN;
      script.async = true;
      script.onload = () => {
        if (global.Tesseract && typeof global.Tesseract.recognize === 'function') {
          resolve(global.Tesseract);
        } else {
          tesseractLoadPromise = null;
          reject(new Error('OCR engine loaded unexpectedly.'));
        }
      };
      script.onerror = () => {
        tesseractLoadPromise = null;
        reject(new Error('OCR requires an internet connection on first use to load Tesseract.js.'));
      };
      document.head.appendChild(script);
    });
    return tesseractLoadPromise;
  }

  function loadImageEl(source) {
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
        reject(err || new Error('Failed to load image for OCR.'));
      };
      if (typeof source === 'string') {
        img.src = source;
      } else if (source instanceof Blob || source instanceof File) {
        revokeUrl = URL.createObjectURL(source);
        img.src = revokeUrl;
      } else {
        reject(new Error('Unsupported OCR image source.'));
      }
    });
  }

  async function preprocessImageToCanvas(source, options) {
    const opts = options || {};
    const maxDim = opts.maxDim || 1800;
    const rotation = ((opts.rotation || 0) % 360 + 360) % 360;
    const enhanceContrast = Boolean(opts.enhanceContrast);

    const img = await loadImageEl(source);
    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));

    const swap = rotation === 90 || rotation === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? drawH : drawW;
    canvas.height = swap ? drawW : drawH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    if (enhanceContrast) {
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      let minL = 255;
      let maxL = 0;
      const sampleStep = Math.max(4, Math.floor(data.length / 40000) * 4);
      for (let i = 0; i < data.length; i += sampleStep) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (lum < minL) minL = lum;
        if (lum > maxL) maxL = lum;
      }
      const range = Math.max(20, maxL - minL);
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        let norm = ((lum - minL) / range) * 255;
        // Mild S-curve contrast boost for crisp printed text
        norm = norm < 128 ? Math.max(0, norm * 0.85) : Math.min(255, 255 - (255 - norm) * 0.78);
        data[i] = norm;
        data[i + 1] = norm;
        data[i + 2] = norm;
      }
      ctx.putImageData(imageData, 0, 0);
    }

    return canvas;
  }

  async function runOcrOnImages(pages, ocrLang, onProgress) {
    if (!Array.isArray(pages) || !pages.length) {
      throw new Error('No images provided for OCR.');
    }

    const lang = ocrLang || 'eng+fin';
    if (onProgress) onProgress(8, `Loading OCR engine (${lang.toUpperCase()})...`);
    const Tesseract = await loadTesseract();

    const texts = [];
    let confSum = 0;

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const basePct = Math.round((i / pages.length) * 85) + 10;
      if (onProgress) onProgress(basePct, `Scanning page ${i + 1} of ${pages.length}...`);

      const canvas = await preprocessImageToCanvas(page.dataUrl || page.file, {
        maxDim: 1800,
        rotation: page.rotation || 0,
        enhanceContrast: page.enhanceContrast !== false
      });

      const result = await Tesseract.recognize(canvas, lang, {
        logger: (m) => {
          if (m && m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
            const pageSpan = 85 / pages.length;
            const pct = Math.min(96, Math.round(10 + i * pageSpan + m.progress * pageSpan));
            onProgress(pct, `Reading page ${i + 1} of ${pages.length} (${Math.round(m.progress * 100)}%)...`);
          }
        }
      });

      const raw = (result && result.data && result.data.text) || '';
      const conf = (result && result.data && typeof result.data.confidence === 'number') ? result.data.confidence : 0;
      confSum += conf;
      if (raw.trim()) {
        texts.push(raw.trim());
      }
    }

    if (onProgress) onProgress(100, 'OCR complete!');
    return {
      text: texts.join('\n\n'),
      confidence: Math.round(confSum / pages.length),
      pageCount: pages.length
    };
  }

  RecipeForge.Ocr = {
    preprocessImageToCanvas,
    runOcrOnImages
  };
})(window);
