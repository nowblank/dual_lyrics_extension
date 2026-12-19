/* Dual Lyrics - helpers shared by the popup, lyrics panel and settings page. */
(function () {
  'use strict';
  const DLS = window.DLS;

  const $ = (id) => document.getElementById(id);

  /** Small DOM builder. Text is always set as text, never as HTML. */
  function el(tag, props, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children) if (c !== null && c !== undefined && c !== false) e.append(c);
    return e;
  }

  function fillLanguages(select, value, opts) {
    select.textContent = '';
    const groups = [['india', 'Languages of India'], ['world', 'Other languages']];
    for (const [g, label] of groups) {
      const og = el('optgroup', { label });
      for (const [code, name, own, , group] of DLS.LANGUAGES) {
        if (group !== g) continue;
        if (opts && opts.exclude === code) continue;
        og.append(el('option', { value: code, text: own && own !== name ? name + ' (' + own + ')' : name }));
      }
      select.append(og);
    }
    select.value = value;
  }

  function debounce(fn, ms) {
    let t = 0;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  async function settings() {
    try { return { ...DLS.DEFAULTS, ...(await chrome.storage.sync.get(DLS.DEFAULTS)) }; } catch (e) { return { ...DLS.DEFAULTS }; }
  }
  function save(patch) { return chrome.storage.sync.set(patch); }

  // Sliders fire many events; sync storage only allows a limited number of writes.
  let pending = {};
  const flush = debounce(() => { const p = pending; pending = {}; save(p); }, 250);
  function saveSoon(patch) { Object.assign(pending, patch); flush(); }
  /** Saves now, including anything a slider was about to save. */
  function saveNow(patch) { const p = { ...pending, ...patch }; pending = {}; return save(p); }

  /** Changes the second language; if it now equals the fallback language, the two swap. */
  async function setTargetLang(code) {
    const s = await settings();
    const patch = { targetLang: code };
    if (DLS.sameLang(code, s.altLang)) patch.altLang = DLS.sameLang(s.targetLang, code) ? (code === 'en' ? 'hi' : 'en') : s.targetLang;
    await save(patch);
    return patch;
  }

  /** The tab this page works with (a ?tab= link is used when testing). */
  async function targetTab() {
    const q = new URLSearchParams(location.search).get('tab');
    if (q) {
      try { return await chrome.tabs.get(Number(q)); } catch (e) { return null; }
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab || null;
  }

  function isYouTube(url) { return /^https:\/\/(www|music)\.youtube\.com\//.test(String(url || '')); }

  function askTab(tabId, msg) {
    return new Promise((resolve) => {
      if (tabId == null) return resolve(null);
      try {
        chrome.tabs.sendMessage(tabId, msg, (resp) => {
          void chrome.runtime.lastError; // no lyrics script in that tab
          resolve(resp || null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  /** One sentence describing what the extension is doing on the video. */
  function describe(st, tabUrl, where) {
    if (!st) {
      if (isYouTube(tabUrl)) return { text: 'Refresh this YouTube tab once so Dual Lyrics can start here.', tone: 'warn' };
      return { text: 'Open a song on YouTube or YouTube Music.', tone: '' };
    }
    if (!st.onWatch) return { text: 'Play a song to see its lyrics.', tone: '' };
    if (!st.enabled) return { text: 'Lyrics are turned off.', tone: '' };
    switch (st.phase) {
      case 'waiting': return { text: 'Waiting for the video to start (ads can delay this).', tone: '' };
      case 'searching': return { text: 'Looking for lyrics…', tone: '' };
      case 'notmusic': return { text: st.message || "This doesn't look like a music video.", tone: '' };
      case 'notfound': return { text: 'No lyrics found for this video. Search by song name below.', tone: 'warn' };
      case 'error': return { text: st.message || 'Something went wrong.', tone: 'warn' };
      case 'ready': break;
      default: return { text: '', tone: '' };
    }
    if (st.kind === 'instrumental') return { text: 'This is an instrumental, so there are no lyrics to show.', tone: '' };
    const parts = [];
    if (st.kind === 'plain') parts.push(where === 'panel' ? 'Lyrics without timing' : 'Lyrics without timing, shown in the lyrics panel only');
    else parts.push(st.lineCount + ' timed lines' + (st.manual ? ', chosen by you' : st.confidence === 'medium' ? ', best match' : ''));
    if (st.translation === 'pending') parts.push('translating…');
    else if (st.translation === 'failed') parts.push('translation failed (All settings, Check translation services shows which services work)');
    else if (st.translation === 'off') parts.push('translation off');
    else if (st.translation === 'ready' && st.trLang) {
      parts.push('translated to ' + DLS.langName(st.trLang) + (st.trEngine ? ' by ' + st.trEngine : ''));
    }
    if (st.upgrading) parts.push('improving it with Claude…');
    const tone = st.translation === 'failed' ? 'warn' : '';
    return { text: parts.join(', ') + '.', tone };
  }

  /** Song name and artist to show at the top. */
  function nowPlaying(st) {
    if (st && st.lyrics) return { song: st.lyrics.trackName, artist: st.lyrics.artistName + (st.lyrics.albumName ? ', from ' + st.lyrics.albumName : '') };
    if (st && st.detected) return { song: st.detected.title, artist: st.detected.author };
    return { song: '', artist: '' };
  }

  /** Text for the "video is longer than the song" timing hint, or null. */
  function introHint(st) {
    if (!st || st.kind !== 'synced' || Math.abs(st.offset) > 0.01 || (st.pauses && st.pauses.length) || st.holding) return null;
    if (Math.abs(st.durDiff) < 4) return null;
    if (st.durDiff > 0) {
      return {
        text: 'This video is ' + st.durDiff + ' s longer than the song. If it has an intro, the lyrics will run early. ' +
          'If it stops for a scene in the middle, use Pause lyrics when the music stops and again when it comes back.',
        button: 'Delay lyrics ' + st.durDiff + ' s',
        value: st.durDiff
      };
    }
    return null;
  }

  /** The timing in words: "As published", "0.5 s later, 2 pauses fixed". */
  function timingLabel(st) {
    if (!st) return DLS.formatOffset(0);
    const n = (st.pauses || []).length;
    const base = DLS.formatOffset(st.offset);
    if (!n) return base;
    return (st.offset ? base : 'Start as published') + ', ' + n + (n === 1 ? ' pause' : ' pauses') + ' fixed';
  }

  /** Whether the current timing fix is saved for next time. */
  function timingNote(st) {
    if (!st || st.kind !== 'synced') return '';
    if (st.holding) return 'Lyrics are waiting for the scene to end. Press Singing is back (or \\ on the video) when the singing returns.';
    if (!st.offset && !(st.pauses && st.pauses.length)) return '';
    if (!st.remember) return 'Not saved: remembering timing is turned off in Settings.';
    if (st.timingFrom === 'song') return 'Using the timing you saved for this song.';
    return 'Saved. It will be used next time you play this song.';
  }

  /** How long the lyrics wait at each pause fix: [{i, at, wait}] (wait < 0: the video skips ahead). */
  function pauseList(st) {
    const out = [];
    let prev = st ? Number(st.offset) || 0 : 0;
    (st && st.pauses ? st.pauses : []).forEach((p, i) => {
      out.push({ i, at: p.at, wait: Math.round((p.shift - prev) * 10) / 10 });
      prev = p.shift;
    });
    return out;
  }

  function pauseText(p) {
    const n = Math.abs(p.wait);
    const secs = (n >= 10 ? Math.round(n) : n) + ' s';
    return p.wait >= 0 ? 'Video pauses here: lyrics wait ' + secs : 'Video skips ahead here by ' + secs;
  }

  async function search(q) {
    try {
      return (await chrome.runtime.sendMessage({ type: 'search', q })) || { error: 'no reply' };
    } catch (e) {
      return { error: e.message };
    }
  }

  function renderResults(list, results, currentId, onPick) {
    list.textContent = '';
    for (const r of results) {
      const meta = [r.albumName, DLS.formatTime(r.duration),
        r.kind === 'synced' ? 'timed' : r.kind === 'plain' ? 'no timing' : 'instrumental'].filter(Boolean).join(', ');
      const b = el('button', { type: 'button', class: r.id === currentId ? 'current' : '', onclick: () => onPick(r) },
        el('span', { class: 't', text: r.trackName + ', ' + r.artistName }),
        el('span', { class: 'm', text: meta }));
      list.append(el('li', null, b));
    }
  }


  // ---------------------------------------------------------------------------
  // Which browser this is, and things that differ between browsers
  // ---------------------------------------------------------------------------
  /** 'firefox' | 'safari' | 'edge' | 'opera' | 'brave' | 'vivaldi' | 'chrome' */
  function browserKind() {
    const ua = navigator.userAgent || '';
    if (typeof browser !== 'undefined' && browser.runtime && typeof browser.runtime.getBrowserInfo === 'function') return 'firefox';
    if (/Firefox\//.test(ua)) return 'firefox';
    if (/Safari\//.test(ua) && !/(Chrome|Chromium|CriOS|Edg)\//.test(ua)) return 'safari';
    if (/Edg\//.test(ua)) return 'edge';
    if (/OPR\//.test(ua)) return 'opera';
    if (/Vivaldi\//.test(ua)) return 'vivaldi';
    if (navigator.brave) return 'brave';
    return 'chrome';
  }
  const BROWSER_NAMES = { firefox: 'Firefox', safari: 'Safari', edge: 'Edge', opera: 'Opera', brave: 'Brave', vivaldi: 'Vivaldi', chrome: 'Chrome' };
  function browserName() { return BROWSER_NAMES[browserKind()]; }

  /** Where the keyboard shortcuts are changed, as text for the user. */
  function shortcutsHint() {
    switch (browserKind()) {
      case 'firefox': return 'Open about:addons, click the gear button, and choose Manage Extension Shortcuts.';
      case 'safari': return 'Safari has no page for changing extension shortcuts, so these keys stay as they are.';
      case 'edge': return 'Open edge://extensions/shortcuts in the address bar.';
      case 'opera': return 'Open opera://extensions/shortcuts in the address bar.';
      case 'vivaldi': return 'Open vivaldi://extensions/shortcuts in the address bar.';
      case 'brave': return 'Open brave://extensions/shortcuts in the address bar.';
      default: return 'Open chrome://extensions/shortcuts in the address bar.';
    }
  }

  /** Sites Dual Lyrics needs. Firefox and Safari let people switch these off. */
  const REQUIRED_ORIGINS = ['https://www.youtube.com/*', 'https://music.youtube.com/*', 'https://lrclib.net/*'];
  async function hasSiteAccess() {
    try {
      if (!chrome.permissions || !chrome.permissions.contains) return true;
      return await chrome.permissions.contains({ origins: REQUIRED_ORIGINS });
    } catch (e) {
      return true; // can't tell: assume yes rather than nag
    }
  }
  /** Must be called straight from a click (browsers only show the prompt then). */
  function requestSiteAccess() {
    try {
      // The translation sites are asked for too, but lyrics work without them.
      const all = (chrome.runtime.getManifest().host_permissions || REQUIRED_ORIGINS).slice();
      return Promise.resolve(chrome.permissions.request({ origins: all })).catch(() => false);
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  /**
   * Opens the lyrics panel for a tab: the browser's sidebar where there is one
   * (Edge, Chrome and Brave side panel, Firefox sidebar), otherwise a small window
   * next to the video, or a new tab on phones. Call it straight from a click.
   * Resolves to where it opened: 'sidebar' | 'window' | 'tab'.
   */
  function openPanel(tab) {
    const url = chrome.runtime.getURL('panel/panel.html' + (tab && tab.id != null ? '?tab=' + tab.id : ''));
    // Firefox: must be the very first thing in the click, before anything is awaited.
    const fxSidebar = typeof browser !== 'undefined' && browser.sidebarAction && browser.sidebarAction.open;
    if (fxSidebar) {
      return browser.sidebarAction.open().then(() => 'sidebar', () => openWindowOrTab(url));
    }
    if (chrome.sidePanel && typeof chrome.sidePanel.open === 'function') {
      return (async () => {
        try {
          const windowId = tab ? tab.windowId : (await chrome.windows.getCurrent()).id;
          await chrome.sidePanel.open({ windowId });
          return 'sidebar';
        } catch (e) {
          return openWindowOrTab(url);
        }
      })();
    }
    return openWindowOrTab(url);
  }
  async function openWindowOrTab(url) {
    if (chrome.windows && typeof chrome.windows.create === 'function') {
      try {
        let left, top;
        try {
          const w = await chrome.windows.getCurrent();
          if (w && w.left != null && w.width) { left = Math.max(0, w.left + w.width - 440); top = (w.top || 0) + 80; }
        } catch (e) { /* place it where the browser likes */ }
        await chrome.windows.create({ url, type: 'popup', width: 420, height: 720, left, top });
        return 'window';
      } catch (e) { /* no windows here (phones): use a tab */ }
    }
    await chrome.tabs.create({ url });
    return 'tab';
  }

  window.UI = { $, el, fillLanguages, debounce, settings, save, saveSoon, saveNow, setTargetLang, targetTab, isYouTube, askTab, describe, nowPlaying, introHint, timingLabel, timingNote, pauseList, pauseText, search, renderResults,
    browserKind, browserName, shortcutsHint, hasSiteAccess, requestSiteAccess, openPanel };
})();
