// Run with: node --test tests/*.test.mjs
// Runs content/content.js on a tiny fake YouTube page (made-up placeholder lyrics only) and checks
// the pause fixes end to end: the \ key, "Sung now", jumping to a line, nudges, Undo, Remove,
// Reset, saving, and loading timing saved by older versions.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const listeners = {};
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.parentNode = null; this.className = ''; this.textContent = ''; this.isConnected = true;
    this.style = { setProperty() {}, position: '' }; this.attrs = {}; this.clientWidth = 640; this.offsetWidth = 640; }
  get classList() { const self = this; const set = () => new Set(self.className.split(/\s+/).filter(Boolean));
    return { add: (...c) => { const s = set(); c.forEach((x) => s.add(x)); self.className = [...s].join(' '); },
      remove: (...c) => { const s = set(); c.forEach((x) => s.delete(x)); self.className = [...s].join(' '); },
      toggle: (c, f) => { const s = set(); const on = f === undefined ? !s.has(c) : !!f; if (on) s.add(c); else s.delete(c); self.className = [...s].join(' '); return on; },
      contains: (c) => set().has(c) }; }
  append(...k) { k.forEach((c) => { c.parentNode = this; this.children.push(c); }); }
  appendChild(c) { this.append(c); return c; }
  remove() {} setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k]; }
  addEventListener() {} removeEventListener() {} querySelector(s) { return s === 'video' ? video : null; }
}
const player = new El('div');
const video = { currentTime: 0, paused: false, ended: false, duration: 200, isConnected: true, addEventListener() {}, removeEventListener() {} };
const document = {
  hidden: false,
  getElementById: (id) => (id === 'movie_player' ? player : null),
  querySelector: (s) => (s === 'video' ? video : null),
  createElement: (t) => new El(t),
  addEventListener: (t, f) => { (listeners[t] ||= []).push(f); },
  removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); },
  dispatchEvent: (e) => {
    if (e.type === 'dl2:get-player-data') {
      setTimeout(() => document.dispatchEvent(new CustomEvent('dl2:player-data', { detail: JSON.stringify({ videoId: 'abcdefghijk', title: 'Placeholder Artist - Placeholder Song (Official Video)', author: 'Placeholder Artist', duration: 200, music: [{ song: 'Placeholder Song', artist: 'Placeholder Artist' }] }) })), 1);
    }
    if (e.type === 'dl2:seek') video.currentTime = Number(e.detail);
    for (const f of [...(listeners[e.type] || [])]) f(e);
    return true;
  }
};
class CustomEvent { constructor(type, o) { this.type = type; this.detail = o && o.detail; } }
const store = {};
const mk = () => { const fns = []; return { addListener: (f) => fns.push(f), removeListener() {}, fns }; };
const onMessage = mk(), onConnect = mk(), onChanged = mk();
const LRC = Array.from({ length: 24 }, (_, i) => { const t = 10 + i * 5; return '[' + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0') + '.00]Placeholder line ' + (i + 1); }).join('\n');
const chrome = {
  runtime: { id: 'x', lastError: null, onMessage, onConnect,
    sendMessage(msg, cb) {
      let r = {};
      if (msg.type === 'findLyrics') r = { lyrics: { id: 777, trackName: 'Placeholder Song', artistName: 'Placeholder Artist', duration: 180, syncedLyrics: LRC }, kind: 'synced', confidence: 'high' };
      else if (msg.type === 'translate') r = { error: 'test: no translation' };
      setTimeout(() => cb(r), 1);
    } },
  storage: {
    sync: { get: async (d) => ({}) },
    local: { get: async (k) => { if (k === null) return { ...store }; const ks = Array.isArray(k) ? k : [k]; const o = {}; ks.forEach((x) => { if (x in store) o[x] = store[x]; }); return o; },
      set: async (o) => { Object.assign(store, JSON.parse(JSON.stringify(o))); }, remove: async (k) => { [].concat(k).forEach((x) => delete store[x]); } },
    session: { get: async () => ({}), set: async () => {} },
    onChanged
  }
};
const ctx = { console, document, chrome, CustomEvent, location: { hostname: 'www.youtube.com', pathname: '/watch', search: '?v=abcdefghijk' },
  // The page's own timers don't keep the test running once it is done.
  window: {}, setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout, setInterval: (f, ms) => setInterval(f, ms).unref(), clearInterval,
  requestAnimationFrame: (f) => setTimeout(() => f(Date.now()), 16).unref(), cancelAnimationFrame: clearTimeout,
  getComputedStyle: () => ({ position: 'relative' }), URLSearchParams, Promise, JSON, Math, Date, Number, String, Array, Object, Map, Set, isFinite, RegExp, Error };
ctx.globalThis = ctx; ctx.window = ctx; ctx.addEventListener = () => {}; ctx.removeEventListener = () => {};
test('pause fixes on a fake YouTube page', async () => {
vm.createContext(ctx);
for (const f of ['lib/core.js', 'content/content.js']) vm.runInContext(fs.readFileSync(ROOT + '/' + f, 'utf8'), ctx, { filename: f });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ask = (msg) => new Promise((res) => { for (const f of onMessage.fns) f(msg, {}, res); });
const overlayText = () => { const ov = player.children[0]; return ov ? ov.children[0].children[0].textContent : ''; };
const at = async (t) => { video.currentTime = t; await sleep(60); return { line: overlayText(), st: await ask({ type: 'status' }) }; };
const key = (code, k) => { for (const f of listeners.keydown || []) f({ code, key: k, repeat: false, preventDefault() {}, stopPropagation() {}, composedPath: () => [{ tagName: 'DIV' }] }); };

await sleep(200);
for (let i = 0; i < 60; i++) { const st = await ask({ type: 'status' }); if (st.phase === 'ready') break; await sleep(50); }
let r = await at(31);
assert.equal(r.st.kind, 'synced'); assert.equal(r.st.lineCount, 24);
assert.equal(r.line, 'Placeholder line 5'); console.log('playing normally: line', r.st.idx + 1);

// The video stops for a scene at 52 s. Press \ then, and again at 72 s when singing returns.
video.currentTime = 52; key('Backslash', '\\'); await sleep(40);
r = await at(60); assert.equal(r.st.holding, true); assert.equal(r.line, ''); console.log('holding at 60 s: no line, panel line', r.st.idx + 1);
video.currentTime = 72; key('Backslash', '\\'); await sleep(40);
r = await at(72.1); assert.equal(r.st.holding, false); assert.equal(r.st.pauses.length, 1);
console.log('pause fix', JSON.stringify(r.st.pauses), 'line now', r.line);
assert.equal(r.line, 'Placeholder line 9'); // song time 52 -> line 9 (50 s) still on
r = await at(75.5); assert.equal(r.line, 'Placeholder line 10');
r = await at(40); assert.equal(r.line, 'Placeholder line 7'); // before the scene, unchanged
assert.equal(JSON.stringify(store['v:abcdefghijk'].pauses), '[[52,20]]'); console.log('saved for the video:', JSON.stringify(store['v:abcdefghijk']));
assert.ok(Object.keys(store).some((k) => k.startsWith('t:777:') && store[k].pauses));

// A second scene fixed with "Sung now": line 18 (95 s) actually sung at 130 s.
video.currentTime = 130; await ask({ type: 'syncLine', i: 17 }); await sleep(40);
r = await at(118); assert.equal(r.line, ''); // in the second pause
r = await at(130.2); assert.equal(r.line, 'Placeholder line 18');
assert.equal(r.st.pauses.length, 2); console.log('two pauses:', JSON.stringify(r.st.pauses));
// Clicking a line jumps to its place in the video, counting the pauses.
await ask({ type: 'seek', i: 9 }); assert.ok(Math.abs(video.currentTime - 75.02) < 0.01, String(video.currentTime));
// Nudge in the middle part moves it and the later part, not the start.
video.currentTime = 80; await ask({ type: 'nudge', delta: 0.25 }); await sleep(20);
r = await at(80); assert.equal(r.st.offset, 0); assert.equal(JSON.stringify(r.st.pauses.map((p) => p.shift)), '[20.25,35.25]');
// Undo twice: back to one pause.
await ask({ type: 'undoTiming' }); await ask({ type: 'undoTiming' }); r = await at(80);
assert.equal(JSON.stringify(r.st.pauses), '[{"at":52,"shift":20}]'); assert.equal(r.st.canUndo, true);
// Remove the pause, then Reset.
await ask({ type: 'removePause', i: 0 }); r = await at(80); assert.equal(r.st.pauses.length, 0);
assert.equal(store['v:abcdefghijk'].pauses, undefined);
await ask({ type: 'hold' }); await ask({ type: 'resetOffset' }); r = await at(80); assert.equal(r.st.holding, false); assert.equal(r.st.offset, 0);
// Seeking while holding cancels the hold.
video.currentTime = 52; await ask({ type: 'hold' }); r = await at(55); assert.equal(r.st.holding, true);
const reload = async () => { await ask({ type: 'retry' }); for (let i = 0; i < 60; i++) { await sleep(50); const st = await ask({ type: 'status' }); if (st.phase === 'ready') return st; } throw new Error('no reload'); };
// Timing saved by 2.4 (one offset, no pauses) still loads.
for (const k of Object.keys(store)) delete store[k];
store['v:abcdefghijk'] = { offset: 1.5, offsetFor: 777 };
let st = await reload(); assert.equal(st.offset, 1.5); assert.equal(st.pauses.length, 0);
r = await at(32.6); assert.equal(r.line, 'Placeholder line 5'); console.log('old saved timing loads:', r.st.offset);
// Saved pause fixes load next time.
store['v:abcdefghijk'] = { offset: 0, offsetFor: 777, pauses: [[52, 20]] };
st = await reload(); assert.equal(JSON.stringify(st.pauses), '[{"at":52,"shift":20}]'); assert.equal(st.timingFrom, 'video');
r = await at(60); assert.equal(r.line, ''); r = await at(72.1); assert.equal(r.line, 'Placeholder line 9');
console.log('saved pause fix loads');
document.dispatchEvent(new CustomEvent('dl2:shutdown'));
});
