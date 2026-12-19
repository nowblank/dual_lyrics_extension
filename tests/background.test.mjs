// Run with: node --test tests/
// Loads background.js with stand-ins for the browser and for the online services,
// and checks lyrics lookup and the free translation fallbacks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');

function makeStore() {
  const data = {};
  return {
    data,
    async get(keys) {
      if (keys == null) return { ...data };
      if (typeof keys === 'string') return keys in data ? { [keys]: data[keys] } : {};
      if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]));
      return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in data ? data[k] : d]));
    },
    async set(obj) { Object.assign(data, JSON.parse(JSON.stringify(obj))); },
    async remove(keys) { for (const k of [].concat(keys)) delete data[k]; },
    async getBytesInUse() { return JSON.stringify(data).length; }
  };
}

const reply = (body, init = {}) => ({
  status: init.status ?? 200,
  ok: (init.status ?? 200) >= 200 && (init.status ?? 200) < 300,
  type: init.type || 'basic',
  async json() { return typeof body === 'string' ? JSON.parse(body) : body; },
  async text() { return typeof body === 'string' ? body : JSON.stringify(body); }
});
const SORRY = () => reply('', { status: 0, type: 'opaqueredirect' });

/** Loads the background worker. `net(url, opts)` answers its requests. */
function load(net, { deviceAnswer } = {}) {
  const noop = { addListener() {} };
  const calls = [];
  const chrome = {
    runtime: { onInstalled: noop, onStartup: noop, onMessage: noop, getURL: (p) => 'ext://' + p },
    commands: { onCommand: noop },
    storage: { sync: makeStore(), local: makeStore(), session: makeStore() },
    tabs: {
      async query() { return []; },
      async create() {},
      async sendMessage(tabId, msg) { return deviceAnswer ? deviceAnswer(msg) : { error: 'this browser has no built-in translator' }; }
    },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} },
    scripting: {}
  };
  const ctx = {
    chrome, console, URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    async fetch(url, opts) { calls.push(String(url)); return net(String(url), opts || {}); }
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('lib/core.js'), ctx, { filename: 'core.js' });
  vm.runInContext(read('background.js'), ctx, { filename: 'background.js' });
  ctx.calls = calls;
  return ctx;
}

const bodyQ = (opts) => new URLSearchParams(opts.body || '').getAll('q');

/** Google's "single" reply for lines joined by line breaks. */
function googleSingle(lines, tr, roman, detected = 'en') {
  const segs = lines.map((l, i) => [tr(l) + (i < lines.length - 1 ? '\n' : ''), l + (i < lines.length - 1 ? '\n' : ''), null, null, 3]);
  if (roman) segs.push([null, null, lines.map(roman).join('\n')]);
  return [segs, null, detected];
}

const toHindi = (l) => 'हिंदी:' + l;
const LINES = ['Every window holds a different song', 'I love you'];

test('Google: uses the "at" address, with English letters when asked', async () => {
  const bg = load((url, opts) => {
    if (url.includes('/translate_a/single') && opts.body.includes('client=at')) {
      return reply(googleSingle(bodyQ(opts)[0].split('\n'), toHindi, (l) => 'roman:' + l));
    }
    throw new Error('unexpected ' + url);
  });
  const r = await bg.translate({ texts: LINES, to: 'hi', alt: 'en', script: 'both', stage: 'first' }, {});
  assert.deepEqual(r.out, LINES.map(toHindi));
  assert.deepEqual(r.roman, LINES.map((l) => 'roman:' + l));
  assert.equal(r.engine, 'Google');
  assert.equal(r.lang, 'hi');
});

test('Google: a "sorry" redirect moves on to the next address instead of failing', async () => {
  const bg = load((url, opts) => {
    if (url.includes('/translate_a/single')) return SORRY();
    if (url.includes('/translate_a/t')) return reply(bodyQ(opts).map((q) => [toHindi(q), 'en']));
    throw new Error('unexpected ' + url);
  });
  const r = await bg.translate({ texts: LINES, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, {});
  assert.deepEqual(r.out, LINES.map(toHindi));
  assert.equal(r.engine, 'Google');
});

test('a song already in Hindi gets English instead', async () => {
  const lines = ['placeholder line one', 'placeholder line two'];
  const bg = load((url, opts) => {
    const tl = new URLSearchParams(opts.body).get('tl');
    const q = bodyQ(opts)[0].split('\n');
    return reply(googleSingle(q, tl === 'en' ? (l) => 'EN:' + l : (l) => l, null, 'hi'));
  });
  const r = await bg.translate({ texts: lines, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, {});
  assert.equal(r.lang, 'en');
  assert.deepEqual(r.out, lines.map((l) => 'EN:' + l));
});

test('Google refusing everything falls back to Bing, and Bing is tried first next time', async () => {
  let bingCalls = 0;
  const bing = (url, opts) => {
    if (url.startsWith('https://www.bing.com/translator')) {
      return reply('<div data-iid="translator.5023"></div><script>var params_AbusePreventionHelper = [1700000000000,"tok",3600000];IG:"ABC123"</script>');
    }
    if (url.startsWith('https://www.bing.com/ttranslatev3')) {
      bingCalls++;
      const text = new URLSearchParams(opts.body).get('text');
      return reply([{ detectedLanguage: { language: 'en' }, translations: [{ text: text.split('\n').map(toHindi).join('\n'), transliteration: { text: text } }] }]);
    }
    return null;
  };
  const bg = load((url, opts) => bing(url, opts) || (url.includes('translate.googleapis.com') ? reply('', { status: 429 }) : null));
  const r = await bg.translate({ texts: LINES, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, {});
  assert.equal(r.engine, 'Bing');
  assert.deepEqual(r.out, LINES.map(toHindi));

  bg.calls.length = 0;
  const r2 = await bg.translate({ texts: ['Another song'], to: 'hi', alt: 'en', script: 'native', stage: 'first' }, {});
  assert.equal(r2.engine, 'Bing');
  assert.ok(!bg.calls.some((u) => u.includes('googleapis')), 'Google is resting after refusing');
  assert.equal(bingCalls, 2);
});

test('when every service fails, the error names each one', async () => {
  const bg = load(() => { throw new Error('offline'); });
  await assert.rejects(
    bg.translate({ texts: LINES, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, { tab: { id: 7 } }),
    (e) => /Translation services unavailable/.test(e.message) && /Google/.test(e.message) && /Bing/.test(e.message) && /offline/.test(e.message)
  );
});

test('the offline translator is used when the online services fail', async () => {
  const bg = load(() => { throw new Error('offline'); }, {
    deviceAnswer: (msg) => ({ out: msg.texts.map(toHindi), detected: 'en' })
  });
  const r = await bg.translate({ texts: LINES, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, { tab: { id: 7 } });
  assert.equal(r.engine, 'your browser (offline)');
  assert.deepEqual(r.out, LINES.map(toHindi));
});

test('translations are saved and reused', async () => {
  let n = 0;
  const bg = load((url, opts) => { n++; return reply(googleSingle(bodyQ(opts)[0].split('\n'), toHindi)); });
  await bg.translate({ texts: LINES, lyricsId: 5, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, {});
  const again = await bg.translate({ texts: LINES, lyricsId: 5, to: 'hi', alt: 'en', script: 'native', stage: 'first' }, {});
  assert.equal(n, 1);
  assert.deepEqual(again.out, LINES.map(toHindi));
});

test('finds lyrics on LRCLIB and stops searching once it has a clear match', async () => {
  const studio = { id: 2, trackName: 'The Sound of Silence', artistName: 'Disturbed', albumName: 'Immortalized', duration: 248, syncedLyrics: '[00:01.00]Placeholder line', plainLyrics: 'Placeholder line' };
  const live = { ...studio, id: 1, trackName: 'The Sound of Silence (Live)', albumName: 'Live' };
  const bg = load((url) => {
    if (url.startsWith('https://lrclib.net/api/search')) return reply([live, studio]);
    throw new Error('unexpected ' + url);
  });
  const r = await bg.findLyrics({ title: 'Disturbed - The Sound Of Silence [Official Music Video]', author: 'Disturbed', duration: 260, music: [], site: 'youtube' });
  assert.equal(r.lyrics.id, 2);
  assert.equal(r.kind, 'synced');
  assert.equal(bg.calls.length, 1, 'one search was enough');
});

test('an unreachable lyrics service gives a clear message', async () => {
  const bg = load(() => { throw new Error('Failed to fetch'); });
  await assert.rejects(
    bg.findLyrics({ title: 'Adele - Hello', author: 'Adele', duration: 300, music: [], site: 'youtube' }),
    /Could not reach the lyrics service/
  );
});
