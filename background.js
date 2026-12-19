/*
 * Dual Lyrics for YouTube - background worker.
 * Finds lyrics on LRCLIB, translates them (Microsoft or Google for free, or
 * Claude with the user's own key), caches everything, and handles shortcuts.
 */
// Chromium and Safari run this file as a service worker and load the shared
// helpers here. Firefox runs it as a background page that already loaded them.
if (typeof importScripts === 'function' && !self.DLS) importScripts('lib/core.js');
const DLS = self.DLS;

const LRCLIB = 'https://lrclib.net/api';
const LRCLIB_HEADERS = { 'Lrclib-Client': 'Dual Lyrics for YouTube ' + DLS.VERSION + ' (personal browser extension)' };
const BING_PAGE = 'https://www.bing.com/translator';
const BING_URL = 'https://www.bing.com/ttranslatev3';
const GT_SINGLE = 'https://translate.googleapis.com/translate_a/single';
const GT_BATCH = 'https://translate.googleapis.com/translate_a/t';
const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';
const YT_MATCHES = ['https://www.youtube.com/*', 'https://music.youtube.com/*'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (e) => String((e && e.message) || e || 'unknown error');

// -----------------------------------------------------------------------------
// Install / update
// -----------------------------------------------------------------------------
chrome.runtime.onInstalled.addListener((details) => {
  injectIntoOpenTabs();
  pruneStorage();
  const major = (v) => Number(String(v || '0').split('.')[0]) || 0;
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html?welcome=install') });
  } else if (details.reason === 'update' && major(details.previousVersion) < major(DLS.VERSION)) {
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html?welcome=update') });
  }
});
chrome.runtime.onStartup.addListener(pruneStorage);

/** Starts the lyrics script in YouTube tabs that were open before the extension was installed or updated. */
async function injectIntoOpenTabs() {
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: YT_MATCHES }); } catch (e) { return; }
  for (const tab of tabs) {
    if (tab.discarded || tab.id == null) continue;
    try {
      const target = { tabId: tab.id };
      await chrome.scripting.insertCSS({ target, files: ['content/content.css'] });
      await chrome.scripting.executeScript({ target, files: ['content/bridge.js'], world: 'MAIN' });
      await chrome.scripting.executeScript({ target, files: ['lib/core.js', 'content/content.js'] });
    } catch (e) { /* tab not ready or not allowed: it picks the script up on its next load */ }
  }
}

// -----------------------------------------------------------------------------
// Keyboard shortcuts (changed on the browser's extension shortcuts page)
// -----------------------------------------------------------------------------
chrome.commands.onCommand.addListener(async (command) => {
  const s = await getSettings();
  if (command === 'toggle-lyrics') await chrome.storage.sync.set({ enabled: !s.enabled });
  else if (command === 'toggle-translation') await chrome.storage.sync.set({ showTranslation: !s.showTranslation });
});

// -----------------------------------------------------------------------------
// Messages
// -----------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && HANDLERS[msg.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then((r) => sendResponse(r || {}))
    .catch((err) => sendResponse({ error: errText(err) }));
  return true; // reply comes later
});

const HANDLERS = {
  findLyrics,
  translate,

  /** Manual search from the popup or the lyrics panel. */
  async search({ q }) {
    const list = (await lrclib('/search', { q: String(q || '').trim() })) || [];
    const results = list
      .filter((r) => r && r.id != null)
      .map((r) => ({
        id: r.id,
        trackName: r.trackName || '',
        artistName: r.artistName || '',
        albumName: r.albumName || '',
        duration: r.duration || 0,
        kind: r.syncedLyrics ? 'synced' : r.plainLyrics ? 'plain' : r.instrumental ? 'instrumental' : 'none'
      }))
      .filter((r) => r.kind !== 'none')
      .sort((a, b) => rank(a.kind) - rank(b.kind));
    for (const r of list) if (r && (r.syncedLyrics || r.plainLyrics)) cacheRecord(slim(r));
    return { results: results.slice(0, 20) };
  },

  async badge({ state }, sender) {
    const tabId = sender && sender.tab && sender.tab.id;
    if (tabId == null) return {};
    const look = { synced: ['♪', '#2f6f4f'], plain: ['♪', '#5b6078'], instrumental: ['♪', '#5b6078'] }[state];
    try {
      await chrome.action.setBadgeText({ tabId, text: look ? look[0] : '' });
      if (look) await chrome.action.setBadgeBackgroundColor({ tabId, color: look[1] });
    } catch (e) { /* tab closed */ }
    return {};
  },

  async testClaude({ key, model }) {
    key = String(key || '').trim();
    if (!key) throw new Error('Paste your API key first.');
    const r = await fetchWithTimeout(CLAUDE_URL, {
      method: 'POST',
      headers: claudeHeaders(key),
      body: JSON.stringify({ model: model || DLS.DEFAULTS.claudeModel, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with the single word OK.' }] })
    }, 30000);
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(claudeError(r.status, data));
    return { ok: true, model: (data && data.model) || model };
  },

  /** Settings page: tries the online services with one line. */
  async testTranslation({ to }) {
    const line = ['Every window holds a different song'];
    to = DLS.baseLang(to) || 'hi';
    const out = [];
    for (const [name, fn] of [['Google', googleTranslate], ['Bing', bingTranslate]]) {
      try {
        const r = await fn(line, to, DLS.isNonLatin(to));
        out.push({ name, ok: !!r.out[0], text: r.out[0], roman: r.roman ? r.roman[0] : '' });
      } catch (e) {
        out.push({ name, ok: false, error: errText(e) });
      }
    }
    return { results: out };
  },

  async storageInfo() {
    const all = await chrome.storage.local.get(null);
    let songs = 0, translations = 0, videos = 0;
    for (const k of Object.keys(all)) {
      if (k.startsWith('lrc:')) songs++;
      else if (k.startsWith('tr:')) translations++;
      else if (k.startsWith('v:')) videos++;
    }
    let bytes = 0;
    try { bytes = await chrome.storage.local.getBytesInUse(null); } catch (e) { bytes = JSON.stringify(all).length; }
    return { songs, translations, videos, bytes };
  },

  async clearCache() {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith('lrc:') || k.startsWith('tr:'));
    if (keys.length) await chrome.storage.local.remove(keys);
    return { removed: keys.length };
  }
};

function rank(kind) { return { synced: 0, plain: 1, instrumental: 2 }[kind] ?? 3; }

async function getSettings() {
  try { return { ...DLS.DEFAULTS, ...(await chrome.storage.sync.get(DLS.DEFAULTS)) }; } catch (e) { return { ...DLS.DEFAULTS }; }
}
async function getClaudeKey() {
  try { return String((await chrome.storage.local.get('claudeKey')).claudeKey || '').trim(); } catch (e) { return ''; }
}

// -----------------------------------------------------------------------------
// Network helpers
// -----------------------------------------------------------------------------
async function fetchWithTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 12000);
  try {
    return await fetch(url, { ...(opts || {}), signal: ctrl.signal });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('no answer in time');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// -----------------------------------------------------------------------------
// Lyrics (LRCLIB)
// -----------------------------------------------------------------------------
async function lrclib(path, params) {
  const url = new URL(LRCLIB + path);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetchWithTimeout(url.toString(), { headers: LRCLIB_HEADERS }, 10000);
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
      lastErr = new Error('LRCLIB replied ' + r.status);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) {
      lastErr = new Error('LRCLIB: ' + errText(e));
    }
    await sleep(500 + attempt * 700);
  }
  throw lastErr || new Error('LRCLIB is unavailable');
}

function slim(r) {
  return {
    id: r.id,
    trackName: r.trackName || '',
    artistName: r.artistName || '',
    albumName: r.albumName || '',
    duration: r.duration || 0,
    instrumental: !!r.instrumental,
    syncedLyrics: r.syncedLyrics || '',
    plainLyrics: r.syncedLyrics ? '' : (r.plainLyrics || '')
  };
}
function kindOf(rec) {
  if (!rec) return 'none';
  if (rec.syncedLyrics) return 'synced';
  if (rec.plainLyrics) return 'plain';
  if (rec.instrumental) return 'instrumental';
  return 'none';
}

async function cacheRecord(rec) {
  if (!rec || rec.id == null || kindOf(rec) === 'none') return;
  try { await chrome.storage.local.set({ ['lrc:' + rec.id]: { ...rec, at: Date.now() } }); } catch (e) { /* storage full */ }
}

async function getRecord(id) {
  const key = 'lrc:' + id;
  const stored = (await chrome.storage.local.get(key))[key];
  if (stored && kindOf(stored) !== 'none') return stored;
  const data = await lrclib('/get/' + encodeURIComponent(id));
  if (!data) return null;
  const rec = slim(data);
  await cacheRecord(rec);
  return rec;
}

/** Finds the best lyrics for a video, or loads a specific LRCLIB record. */
async function findLyrics({ title, author, duration, music, site, lyricsId }) {
  if (lyricsId != null && lyricsId !== '') {
    try {
      const rec = await getRecord(lyricsId);
      if (rec && kindOf(rec) !== 'none') return { lyrics: rec, kind: kindOf(rec), confidence: 'chosen' };
    } catch (e) { /* fall through to a fresh search */ }
  }

  const analysis = DLS.analyzeTitle(title, author, music);
  const pool = new Map();
  let best = null, attempts = 0, failures = 0, lastError = null;
  const addAll = (list) => { for (const r of list || []) if (r && r.id != null && !pool.has(r.id)) pool.set(r.id, r); };

  // YouTube Music songs carry exact names and length: try LRCLIB's exact lookup first.
  const strong = analysis.guesses.find((g) => g.strong);
  if (site === 'music' && strong && strong.artist && duration) {
    attempts++;
    try {
      const r = await lrclib('/get', {
        track_name: strong.track, artist_name: strong.artist,
        album_name: strong.album || undefined, duration: Math.round(duration)
      });
      if (r) addAll([r]);
    } catch (e) { failures++; lastError = e; }
    best = DLS.pickBest([...pool.values()], analysis, duration);
  }

  if (!best || best.score < DLS.GREAT_SCORE) {
    for (const q of DLS.buildQueries(analysis)) {
      attempts++;
      try {
        addAll(await lrclib('/search', q));
      } catch (e) {
        failures++;
        lastError = e;
        continue;
      }
      best = DLS.pickBest([...pool.values()], analysis, duration);
      if (best && best.score >= DLS.GREAT_SCORE) break;
    }
  }
  if (!pool.size && attempts && failures === attempts) {
    throw new Error('Could not reach the lyrics service (LRCLIB). Check your internet connection. (' + errText(lastError) + ')');
  }
  if (!best) best = DLS.pickBest([...pool.values()], analysis, duration, { allowPlain: true });
  if (!best) return { lyrics: null };
  const rec = slim(best.result);
  await cacheRecord(rec);
  return { lyrics: rec, kind: kindOf(rec), confidence: best.confidence };
}

// -----------------------------------------------------------------------------
// Translation
// -----------------------------------------------------------------------------
/*
 * stage 'first'  : fast answer. Cached Claude translation if there is one,
 *                  otherwise the free translation (and upgrade: true when Claude is set up).
 * stage 'upgrade': the Claude translation (slower, much better for song lyrics).
 */
async function translate({ texts, lyricsId, to, alt, script, stage }, sender) {
  const tabId = sender && sender.tab ? sender.tab.id : null;
  texts = (Array.isArray(texts) ? texts : []).filter((t) => typeof t === 'string' && t);
  if (!texts.length) return { out: [], roman: null, lang: to, engine: '' };
  to = DLS.baseLang(to) || DLS.DEFAULTS.targetLang;
  alt = DLS.baseLang(alt) || DLS.DEFAULTS.altLang;
  const wantRoman = script === 'latin' || script === 'both';
  const s = await getSettings();
  const key = await getClaudeKey();
  const claudeOn = s.engine === 'claude' && !!key;
  const id = lyricsId != null ? String(lyricsId) : 'h' + hash(texts.join('\n'));
  const cacheKey = (engine) => ['tr', id, engine, to, alt, wantRoman ? 'l' : 'n'].join(':');

  if (stage === 'upgrade') {
    if (!claudeOn) throw new Error('Claude translation is not set up.');
    const model = s.claudeModel || DLS.DEFAULTS.claudeModel;
    const res = await translateClaude(texts, { to, alt, wantRoman, model, key });
    await saveTranslation(cacheKey('claude:' + model), texts, res);
    return pack(texts, res);
  }

  if (claudeOn) {
    const cached = await loadTranslation(cacheKey('claude:' + (s.claudeModel || DLS.DEFAULTS.claudeModel)), texts);
    if (cached) return cached;
  }
  let res = await loadTranslation(cacheKey('free'), texts);
  if (!res) {
    let fresh;
    try {
      fresh = await translateFree(texts, { to, alt, wantRoman, tabId });
    } catch (e) {
      if (claudeOn) return { error: errText(e), upgrade: true }; // Claude can still do it
      throw e;
    }
    await saveTranslation(cacheKey('free'), texts, fresh);
    res = pack(texts, fresh);
  }
  return { ...res, upgrade: claudeOn };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

function pack(texts, res) {
  return {
    out: texts.map((_, i) => (res.out && res.out[i]) || ''),
    roman: res.roman ? texts.map((_, i) => res.roman[i] || '') : null,
    lang: res.lang,
    engine: res.engine
  };
}

async function saveTranslation(key, texts, res) {
  const map = {};
  texts.forEach((t, i) => { map[t] = [(res.out && res.out[i]) || '', (res.roman && res.roman[i]) || '']; });
  try {
    await chrome.storage.local.set({ [key]: { map, lang: res.lang, engine: res.engine, roman: !!res.roman, at: Date.now() } });
  } catch (e) { /* storage full */ }
}

async function loadTranslation(key, texts) {
  const stored = (await chrome.storage.local.get(key))[key];
  if (!stored || !stored.map || !texts.every((t) => Array.isArray(stored.map[t]))) return null;
  return {
    out: texts.map((t) => stored.map[t][0]),
    roman: stored.roman ? texts.map((t) => stored.map[t][1]) : null,
    lang: stored.lang,
    engine: stored.engine,
    cached: true
  };
}

/*
 * Free translation. Three services, tried in turn:
 *   Google (handles songs written in English letters, like Hinglish, best),
 *   Bing (Microsoft), and the browser's built-in offline translator (Edge and
 *   Chrome have one; it runs in the YouTube tab and needs no internet).
 * The one that worked last time is tried first, and a service that just refused
 * ("too many requests") waits a while before it is asked again. When the song
 * is already in `to`, the lyrics go into `alt` instead.
 */
const FREE_ENGINES = [
  { id: 'google', name: 'Google', fn: (...a) => googleTranslate(...a), romanizes: true },
  { id: 'bing', name: 'Bing', fn: (...a) => bingTranslate(...a), romanizes: true },
  { id: 'device', name: 'your browser (offline)', fn: (...a) => deviceTranslate(...a), romanizes: false }
];
const COOLDOWN_LIMITED = 15 * 60 * 1000; // after "too many requests"
const COOLDOWN_FAILED = 2 * 60 * 1000;   // after any other failure

/** Which free services worked or failed lately. Kept for the browser session. */
async function engineHealth() {
  try {
    const area = chrome.storage.session || chrome.storage.local;
    return (await area.get('trHealth')).trHealth || {};
  } catch (e) {
    return {};
  }
}
async function noteEngine(id, ok, err) {
  const health = await engineHealth();
  const now = Date.now();
  if (ok) health[id] = { okAt: now, waitUntil: 0 };
  else {
    const limited = !!(err && (err.status === 429 || err.status === 403 || err.limited));
    health[id] = { ...(health[id] || {}), waitUntil: now + (limited ? COOLDOWN_LIMITED : COOLDOWN_FAILED), error: errText(err) };
  }
  try { await (chrome.storage.session || chrome.storage.local).set({ trHealth: health }); } catch (e) { /* not remembered */ }
}

/** The free services in the order to try them now. */
function engineOrder(health, now) {
  const resting = (e) => ((health[e.id] && health[e.id].waitUntil) || 0) > now;
  // The offline translator stays last: it is weaker with song lyrics, and with songs written in English letters.
  const lastOk = (e) => (e.id !== 'device' && health[e.id] && health[e.id].okAt) || 0;
  return FREE_ENGINES
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (resting(a.e) - resting(b.e)) || (lastOk(b.e) - lastOk(a.e)) || (a.i - b.i))
    .map((x) => x.e);
}

async function translateFree(texts, { to, alt, wantRoman, tabId }) {
  const errors = [];
  const order = engineOrder(await engineHealth(), Date.now());
  for (const engine of order) {
    if (wantRoman && !engine.romanizes && DLS.isNonLatin(to) && errors.length < order.length - 1) {
      // The offline translator can't write in Latin letters: use it only if nothing else works.
      errors.push(engine.name + ': skipped (can\'t write in English letters)');
      continue;
    }
    try {
      let lang = to;
      let r = await engine.fn(texts, lang, wantRoman && DLS.isNonLatin(lang), { tabId });
      if (alt && !DLS.sameLang(alt, to) && r.detected && DLS.sameLang(r.detected, to)) {
        lang = alt; // the song is already in the chosen language
        r = await engine.fn(texts, lang, wantRoman && DLS.isNonLatin(lang), { tabId });
      }
      if (!r.out.some(Boolean)) throw new Error('empty reply');
      await noteEngine(engine.id, true);
      return { out: r.out, roman: r.roman, lang, engine: engine.name };
    } catch (e) {
      if (engine.id !== 'device') await noteEngine(engine.id, false, e);
      errors.push(engine.name + ': ' + errText(e));
    }
  }
  throw new Error('Translation services unavailable (' + errors.join('; ') + ')');
}

function* chunked(items, maxCount, maxChars) {
  let chunk = [], chars = 0;
  for (const it of items) {
    if (chunk.length && (chunk.length >= maxCount || chars + it.length > maxChars)) {
      yield chunk;
      chunk = [];
      chars = 0;
    }
    chunk.push(it);
    chars += it.length + 1;
  }
  if (chunk.length) yield chunk;
}

function topVote(votes) {
  let best = '', n = 0;
  for (const [k, v] of Object.entries(votes)) if (v > n) { best = k; n = v; }
  return best;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

function httpError(status) {
  const e = new Error(status === 429 ? 'too many requests (429)' : 'replied ' + status);
  e.status = status;
  return e;
}

// --- The browser's built-in offline translator (asked through the YouTube tab) -----
async function deviceTranslate(texts, to, wantRoman, ctx) {
  if (!ctx || ctx.tabId == null) throw new Error('only available from a YouTube tab');
  let r;
  try {
    r = await Promise.race([
      chrome.tabs.sendMessage(ctx.tabId, { type: 'deviceTranslate', texts, to }),
      sleep(90000).then(() => ({ error: 'took too long' }))
    ]);
  } catch (e) {
    throw new Error('the YouTube tab did not answer');
  }
  if (!r || r.error || !Array.isArray(r.out)) throw new Error((r && r.error) || 'no answer');
  return { out: r.out.map((x) => String(x || '').trim()), roman: null, detected: r.detected || '' };
}

// --- Bing (the service behind bing.com/translator) ---------------------------------
let bingSession = null;
async function bingSessionGet(fresh) {
  if (!fresh && bingSession && Date.now() < bingSession.exp) return bingSession;
  if (!fresh && !bingSession) {
    // The background worker restarts often; keep the session for the browser session.
    try {
      const saved = chrome.storage.session && (await chrome.storage.session.get('bingSession')).bingSession;
      if (saved && Date.now() < saved.exp) return (bingSession = saved);
    } catch (e) { /* not available */ }
  }
  bingSession = null;
  const r = await fetchWithTimeout(BING_PAGE, { credentials: 'include' }, 15000);
  if (r.status === 429) throw httpError(429);
  if (!r.ok) throw httpError(r.status);
  const html = await r.text();
  const abuse = /params_AbusePreventionHelper\s*=\s*\[([^\]]+)\]/.exec(html);
  const ig = /IG:"([^"]+)"/.exec(html);
  if (!abuse || !ig) throw new Error('the Bing page has changed');
  const parts = abuse[1].split(',');
  const iid = /data-iid="(translator\.\d+)"/.exec(html);
  const ttl = Number(parts[2]) || 3600000;
  bingSession = {
    key: parts[0].trim(),
    token: String(parts[1] || '').trim().replace(/"/g, ''),
    ig: ig[1],
    iid: iid ? iid[1] : 'translator.5024',
    exp: Date.now() + Math.max(60000, Math.min(ttl, 3600000) - 600000)
  };
  try { if (chrome.storage.session) await chrome.storage.session.set({ bingSession }); } catch (e) { /* not kept */ }
  return bingSession;
}

async function bingCall(text, to, retry) {
  const ses = await bingSessionGet(!!retry);
  const url = BING_URL + '?isVertical=1&IG=' + encodeURIComponent(ses.ig) + '&IID=' + encodeURIComponent(ses.iid);
  const body = new URLSearchParams({ fromLang: 'auto-detect', to, text, token: ses.token, key: ses.key, tryFetchingGenderDebiasedTranslations: 'true' });
  const r = await fetchWithTimeout(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  }, 15000);
  if (r.status === 429) throw httpError(429);
  const data = r.ok ? await r.json().catch(() => null) : null;
  const item = Array.isArray(data) ? data[0] : null;
  if (!item || !Array.isArray(item.translations)) {
    // An expired session is answered with an error object; get a new one once.
    if (!retry) { bingSession = null; return bingCall(text, to, true); }
    if (data && data.statusCode === 429) throw httpError(429);
    throw r.ok ? new Error('unexpected reply' + (data && data.statusCode ? ' (' + data.statusCode + ')' : '')) : httpError(r.status);
  }
  const t = item.translations[0] || {};
  return {
    tr: String(t.text || ''),
    ro: String((t.transliteration && t.transliteration.text) || ''),
    detected: (item.detectedLanguage && item.detectedLanguage.language) || ''
  };
}

async function bingTranslate(texts, to, wantRoman) {
  const code = DLS.engineCode('bing', to);
  const out = [], roman = [], votes = {};
  for (const chunk of chunked(texts, 40, 900)) {
    let tr = null, ro = null;
    const res = await bingCall(chunk.join('\n'), code);
    if (res.detected) votes[res.detected] = (votes[res.detected] || 0) + chunk.join('').length;
    const a = res.tr.split(/\r?\n/), b = res.ro ? res.ro.split(/\r?\n/) : [];
    if (a.length === chunk.length) {
      tr = a;
      ro = b.length === chunk.length ? b : null;
    }
    if (!tr || (wantRoman && !ro)) {
      // Line breaks got merged: one line at a time, gently.
      const each = await mapLimit(chunk, 2, async (t) => { await sleep(120); return bingCall(t, code); });
      tr = each.map((x) => x.tr);
      ro = each.map((x) => x.ro);
    }
    out.push(...tr.map((x) => x.trim()));
    roman.push(...(ro || chunk.map(() => '')).map((x) => String(x || '').trim()));
  }
  return { out, roman: wantRoman && roman.some(Boolean) ? roman : null, detected: topVote(votes) };
}

// --- Google ---------------------------------------------------------------------
// Google's free addresses come and go: "client=at" usually answers and can also
// write Hindi in English letters; the "dict-chrome-ex" address (used by Google's
// own dictionary extension) translates many lines in one go but without English
// letters; "gtx" is the old address, often refused now. A refusal sends the
// browser to a "sorry" page, which is treated like "too many requests".
const GOOGLE_METHODS = [
  { id: 'at', roman: true },
  { id: 'dict', roman: false },
  { id: 'gtx', roman: true }
];
const googleResting = {}; // method id -> time it may be used again

function limitedError(what) {
  const e = new Error(what + ' is refusing requests right now (too many requests)');
  e.limited = true;
  e.status = 429;
  return e;
}

async function googleFetch(url, params) {
  const body = new URLSearchParams();
  for (const [k, v] of params) body.append(k, v);
  const r = await fetchWithTimeout(url, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: body.toString()
  }, 15000);
  if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400) || r.status === 429 || r.status === 403) {
    throw limitedError('Google');
  }
  if (!r.ok) throw httpError(r.status);
  const data = await r.json().catch(() => null);
  if (!data) throw new Error('unexpected reply');
  return data;
}

/** One request with the "single" address: many lines joined by line breaks. */
async function googleSingle(client, lines, tl, wantRoman) {
  const params = [['client', client], ['sl', 'auto'], ['tl', tl], ['dt', 't']];
  if (wantRoman) params.push(['dt', 'rm']);
  params.push(['q', lines.join('\n')]);
  const data = await googleFetch(GT_SINGLE, params);
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('unexpected reply');
  let tr = '', ro = '';
  for (const seg of data[0]) {
    if (!Array.isArray(seg)) continue;
    if (typeof seg[0] === 'string') tr += seg[0];
    else if (seg[0] == null && typeof seg[2] === 'string') ro += seg[2];
  }
  const a = tr.replace(/\n$/, '').split('\n');
  const b = ro ? ro.replace(/\n$/, '').split('\n') : [];
  return {
    out: a.length === lines.length ? a : null,
    roman: b.length === lines.length ? b : null,
    detected: typeof data[2] === 'string' ? data[2] : ''
  };
}

/** One request with the "dict-chrome-ex" address: each line sent separately in the same request. */
async function googleDict(lines, tl) {
  const params = [['client', 'dict-chrome-ex'], ['sl', 'auto'], ['tl', tl]];
  for (const l of lines) params.push(['q', l]);
  let data = await googleFetch(GT_BATCH, params);
  if (lines.length === 1 && Array.isArray(data) && typeof data[0] === 'string') data = [data];
  if (!Array.isArray(data) || data.length !== lines.length) throw new Error('unexpected reply');
  const votes = {};
  const out = data.map((x, i) => {
    const pair = Array.isArray(x) ? x : [x];
    if (typeof pair[1] === 'string') votes[pair[1]] = (votes[pair[1]] || 0) + lines[i].length;
    return String(pair[0] == null ? '' : pair[0]);
  });
  return { out, roman: null, detected: topVote(votes) };
}

/** Translates one chunk of lines, trying Google's addresses in turn. */
async function googleChunk(lines, tl, wantRoman) {
  const now = Date.now();
  // Addresses that can write English letters first when those are wanted; resting ones last.
  const methods = GOOGLE_METHODS
    .map((m, i) => ({ m, i }))
    .sort((a, b) => ((googleResting[a.m.id] || 0) > now) - ((googleResting[b.m.id] || 0) > now) ||
      (wantRoman ? b.m.roman - a.m.roman : 0) || a.i - b.i)
    .map((x) => x.m);
  let last = null;
  for (const m of methods) {
    try {
      let r = m.id === 'dict' ? await googleDict(lines, tl) : await googleSingle(m.id, lines, tl, wantRoman);
      if (!r.out) {
        // Line breaks got merged: ask line by line through the address that keeps lines apart.
        const each = await googleDict(lines, tl).catch(() => null);
        if (!each) throw new Error('lines did not line up');
        r = { ...each, roman: r.roman, detected: r.detected || each.detected };
      }
      googleResting[m.id] = 0;
      return r;
    } catch (e) {
      last = e;
      googleResting[m.id] = Date.now() + (e.limited ? COOLDOWN_LIMITED : COOLDOWN_FAILED);
    }
  }
  throw last || new Error('no answer');
}

async function googleTranslate(texts, to, wantRoman) {
  const code = DLS.engineCode('google', to);
  const out = [], roman = [], votes = {};
  for (const chunk of chunked(texts, 80, 4000)) {
    const res = await googleChunk(chunk, code, wantRoman);
    if (res.detected) votes[res.detected] = (votes[res.detected] || 0) + chunk.join('').length;
    out.push(...res.out.map((x) => String(x || '').trim()));
    roman.push(...(res.roman || chunk.map(() => '')).map((x) => String(x || '').trim()));
  }
  return { out, roman: wantRoman && roman.some(Boolean) ? roman : null, detected: topVote(votes) };
}

// --- Claude (optional, user's own API key) ----------------------------------------
function claudeHeaders(key) {
  return {
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-access': 'true'
  };
}

function claudeError(status, data) {
  const m = String((data && data.error && data.error.message) || '');
  if (status === 401) return 'The Claude API key was not accepted. Check it in Settings.';
  if (status === 403) return 'This Claude API key is not allowed to use that model.';
  if (status === 404) return 'That Claude model is not available to your account. Pick another in Settings.';
  if (status === 429) return 'Claude is limiting requests right now. It will try again on the next song.';
  if (status === 529 || /overloaded/i.test(m)) return 'Claude is overloaded right now. Try again later.';
  if (/credit|balance|billing/i.test(m)) return 'Your Claude account is out of credit.';
  return m || ('Claude replied ' + status);
}

const CLAUDE_SYSTEM = [
  'You translate song lyrics for bilingual subtitles that appear under the original lines while the song plays.',
  '',
  'You receive JSON with "target_language", "fallback_language", "romanize" and "lines" (the lyric lines in order; repeated lines appear once).',
  '',
  'Rules:',
  '- Translate every line into the target language. Read the whole song first and use it as context, so that meaning, tone, imagery and who is speaking stay consistent, but keep each translation matched to its own line.',
  '- Write natural, expressive, everyday language rather than word-for-word translation, short enough to read in a few seconds.',
  '- Keep names, places and brands as they are. Keep sounds and fillers such as "oh", "yeah" or "la la" as they are.',
  '- If most of the lyrics are already in the target language, translate them into the fallback language instead.',
  '- If "romanize" is true and the language you translate into is not written in Latin letters, also write each translated line in simple Latin letters the way people casually type it (for Hindi, everyday Hinglish spelling). Otherwise leave "r" empty.',
  '- Reply with JSON only, no commentary and no code fences:',
  '{"language": "<ISO 639-1 code of the language you translated into>", "lines": [{"t": "<translation>", "r": "<Latin letters or empty>"}]}',
  'with exactly one entry per input line, in the same order.'
].join('\n');

function parseJSONLoose(text) {
  const s = String(text || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

async function translateClaude(texts, { to, alt, wantRoman, model, key }) {
  const payload = {
    target_language: DLS.langName(to),
    fallback_language: DLS.langName(alt),
    romanize: !!wantRoman,
    lines: texts
  };
  const perLine = wantRoman ? 220 : 120;
  const body = {
    model,
    max_tokens: Math.min(32000, 1200 + texts.length * perLine),
    system: CLAUDE_SYSTEM,
    messages: [{ role: 'user', content: JSON.stringify(payload) }]
  };
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetchWithTimeout(CLAUDE_URL, { method: 'POST', headers: claudeHeaders(key), body: JSON.stringify(body) }, 150000);
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error(claudeError(r.status, data));
      if (r.status === 529 && attempt === 0) { lastErr = e; await sleep(3000); continue; }
      throw e;
    }
    if (data && data.stop_reason === 'max_tokens') { lastErr = new Error('the reply was cut short'); continue; }
    const text = ((data && data.content) || []).filter((c) => c && c.type === 'text').map((c) => c.text).join('');
    const parsed = parseJSONLoose(text);
    if (!parsed || !Array.isArray(parsed.lines) || parsed.lines.length !== texts.length) {
      lastErr = new Error('the reply did not line up with the lyrics');
      continue;
    }
    const lang = DLS.isKnownLang(parsed.language) ? DLS.baseLang(parsed.language) : to;
    const line = (x, k) => String((x && typeof x === 'object' ? x[k] : (k === 't' ? x : '')) || '').trim();
    const out = parsed.lines.map((x) => line(x, 't'));
    const roman = wantRoman && DLS.isNonLatin(lang) ? parsed.lines.map((x) => line(x, 'r')) : null;
    return { out, roman: roman && roman.some(Boolean) ? roman : null, lang, engine: 'Claude' };
  }
  throw lastErr || new Error('Claude did not answer');
}

// -----------------------------------------------------------------------------
// Keep saved data from growing forever
// -----------------------------------------------------------------------------
async function pruneStorage() {
  try {
    const used = await chrome.storage.local.getBytesInUse(null);
    if (used < 80 * 1024 * 1024) return;
    const all = await chrome.storage.local.get(null);
    const entries = Object.entries(all)
      .filter(([k]) => k.startsWith('lrc:') || k.startsWith('tr:'))
      .sort((a, b) => ((a[1] && a[1].at) || 0) - ((b[1] && b[1].at) || 0));
    await chrome.storage.local.remove(entries.slice(0, Math.ceil(entries.length / 2)).map(([k]) => k));
  } catch (e) { /* ignore */ }
}
