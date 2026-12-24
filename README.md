# SaffronNote — Recipe Book & Camera Scanner

SaffronNote is a fast, private, installable mobile-first **recipe book and camera scanner PWA** built with zero dependencies (vanilla HTML/CSS/JS). Search your saved recipes, scan printed cookbooks or handwritten notes with your camera, discover new meals online, scale servings, run kitchen timers in Cook Mode, and manage your grocery list — all stored locally in your browser.

## Run Locally on Windows

1. Double-click `Start-SaffronNote.bat` (starts a local server via `server.ps1` at `http://localhost:8765/`).
2. Or run in PowerShell:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1
   ```

## Install on Your Phone (PWA)

**Live URL:** https://santtujuhana.github.io/saffronnote/

When served over HTTPS (e.g. GitHub Pages) or `localhost`:
- **iPhone / iPad (Safari):** Tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Tap **Install App** on the banner (or **⋮** → **Add to Home screen**).

## Key Features

- **My Recipes:** Search by title, ingredient, or tag; filter by category or favorites; sort by newest, title, cook time, or most cooked; 8 starter recipes seeded automatically on first visit.
- **Scan & Add (Camera / Photos / Paste / Manual):**
  - Live rear-camera viewfinder with framing guides, front/rear switch, and multi-page capture queue.
  - Native phone camera & photo gallery fallback (`accept="image/*" capture="environment" multiple`).
  - Rotate pages, enhance contrast for crisp text reading, and set any photo as the dish cover.
  - **Built-in Local OCR (Tesseract.js, EN/FI/SV)** + smart bilingual recipe parser — works free with no API key.
  - **Optional AI Vision Mode:** Connect Google Gemini, OpenAI, or a local Ollama / OpenAI-compatible endpoint in **AI & Settings** for ultra-accurate photo-to-recipe extraction.
- **Discover Online Recipes:** Search **TheMealDB** by name or ingredient, browse category chips, tap **Surprise Me**, or match **"What's in My Fridge?"** against your saved local recipes.
- **Cook Mode:** Servings scaler (`-` / `+` / Reset) with smart fraction & metric scaling, Focus Step Mode, Keep Screen Awake (Wake Lock), interactive ingredient checklist, one-tap **Add Missing to Groceries**, and auto-detected countdown timers with Web Audio chime.
- **Grocery List:** Flat or recipe-grouped checklist, check-off, clear checked, copy to clipboard, and live unchecked badge.
- **Share, Print & Sync:** Share recipes via compressed `#recipe=...` URLs or plain text, print clean recipe cards, export/import `.json` backups, and optionally sync across devices via private GitHub Gist.
- **100% Private Storage:** Your recipes and groceries live in your browser's IndexedDB.
- **Languages & Themes:** English, Finnish, and Swedish UI with Warm Amber & Ink Light/Dark modes.
