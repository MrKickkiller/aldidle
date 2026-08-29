// UI localization: resolves which locale to show and looks up its strings.
//
// All UI text lives in locales/<code>.json (flat key → string maps). Adding a
// language is just dropping a new locales/<code>.json file — no code changes
// needed, since the available locales are discovered from disk.
//
// This is independent from the per-market content-language dropdown (nl/fr/de)
// in the game, which only controls which language the *scraped product* comes
// back in — that stays as-is.
const fs   = require('fs');
const path = require('path');

const LOCALES_DIR    = path.join(__dirname, '..', 'locales');
const DEFAULT_LOCALE = 'nl';

const AVAILABLE_LOCALES = fs.readdirSync(LOCALES_DIR)
  .filter(f => f.endsWith('.json'))
  .map(f => f.replace(/\.json$/, ''))
  .sort();

const DICTS = Object.fromEntries(
  AVAILABLE_LOCALES.map(code => [
    code,
    JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8')),
  ])
);

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

// "en-US,en;q=0.9,nl;q=0.8" → [{tag:'en',q:0.9}, {tag:'nl',q:0.8}], best first.
function parseAcceptLanguage(header) {
  if (!header) return [];
  return header.split(',')
    .map(part => {
      const [tag, qPart] = part.trim().split(';q=');
      return { tag: tag.split('-')[0].toLowerCase(), q: qPart ? parseFloat(qPart) : 1 };
    })
    .sort((a, b) => b.q - a.q);
}

// Priority: ?uiLang= query override (remembered via cookie) > ui_lang cookie > Accept-Language > default.
// Named `uiLang` (not `lang`) to avoid colliding with the existing `lang` query
// param used across the app for the scraped-content language (e.g. /api/product?lang=fr).
function resolveLocale(req) {
  if (typeof req.query.uiLang === 'string' && AVAILABLE_LOCALES.includes(req.query.uiLang)) {
    return { locale: req.query.uiLang, fromQuery: true };
  }
  const cookieLocale = parseCookies(req.headers.cookie).ui_lang;
  if (cookieLocale && AVAILABLE_LOCALES.includes(cookieLocale)) {
    return { locale: cookieLocale, fromQuery: false };
  }
  for (const { tag } of parseAcceptLanguage(req.headers['accept-language'])) {
    if (AVAILABLE_LOCALES.includes(tag)) return { locale: tag, fromQuery: false };
  }
  return { locale: DEFAULT_LOCALE, fromQuery: false };
}

// Returns a t(key) bound to `locale`, falling back to the default locale and
// then to the key itself so a missing translation never breaks a page.
function translator(locale) {
  const dict     = DICTS[locale] || {};
  const fallback = DICTS[DEFAULT_LOCALE] || {};
  return key => dict[key] ?? fallback[key] ?? key;
}

module.exports = { AVAILABLE_LOCALES, DEFAULT_LOCALE, DICTS, resolveLocale, translator };
