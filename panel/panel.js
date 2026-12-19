/*
 * Dual Lyrics for YouTube - the lyrics panel. Shown in the browser's sidebar
 * where there is one, otherwise in a small window (with ?tab= naming the video's tab).
 */
(() => {
  'use strict';
  const DLS = window.DLS;
  const UI = window.UI;
  const { $, el } = UI;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let settings = { ...DLS.DEFAULTS };
  let myWindowId = null, fixedTab = null;
  let tabId = null, tabUrl = '', port = null, retryTimer = 0;
  let st = null, lines = [], idx = -1, rows = [];
  let follow = true, autoScrollUntil = 0;
  let findOpen = false, typed = false, lastPhase = '', lastVideo = null;

  // ---------------------------------------------------------------------------
  // Connection to the YouTube tab
  // ---------------------------------------------------------------------------
  async function attachActive() {
    if (fixedTab != null) {
      let url = '';
      try { url = (await chrome.tabs.get(fixedTab)).url || ''; } catch (e) { /* closed */ }
      return attach(fixedTab, url);
    }
    const [tab] = await chrome.tabs.query({ active: true, windowId: myWindowId });
    attach(tab ? tab.id : null, tab ? tab.url : '');
  }

  function attach(id, url) {
    tabUrl = url || '';
    if (id === tabId && port) return;
    disconnect();
    tabId = id;
    st = null; lines = []; idx = -1; follow = true; findOpen = false; typed = false;
    $('q').value = '';
    render(true);
    if (id != null) connect();
  }

  function connect() {
    clearTimeout(retryTimer);
    if (tabId == null || port) return;
    let p;
    try { p = chrome.tabs.connect(tabId, { name: 'dl2-panel' }); } catch (e) { scheduleRetry(); return; }
    port = p;
    p.onMessage.addListener(onPortMessage);
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError; // no lyrics script in that tab
      if (port !== p) return;
      port = null;
      st = null; lines = []; idx = -1;
      render(true);
      scheduleRetry();
    });
  }

  function disconnect() {
    clearTimeout(retryTimer);
    if (port) { try { port.disconnect(); } catch (e) { /* ignore */ } }
    port = null;
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(async () => {
      if (port || tabId == null) return;
      try { tabUrl = (await chrome.tabs.get(tabId)).url || tabUrl; } catch (e) { return; }
      connect();
    }, 2000);
  }

  function send(msg) {
    if (!port) return;
    try { port.postMessage(msg); } catch (e) { /* tab went away */ }
  }

  function onPortMessage(msg) {
    if (!msg) return;
    switch (msg.type) {
      case 'snapshot':
        st = msg.status; lines = msg.lines || []; idx = msg.idx;
        render(true);
        break;
      case 'lines':
        st = msg.status; lines = msg.lines || [];
        render(true);
        break;
      case 'status': {
        const before = st;
        st = msg.status;
        const sheetChanged = !before || before.phase !== st.phase || before.kind !== st.kind ||
          before.enabled !== st.enabled || before.trLang !== st.trLang ||
          JSON.stringify(before.pauses || []) !== JSON.stringify(st.pauses || []) || before.offset !== st.offset;
        render(sheetChanged);
        break;
      }
      case 'idx':
        applyIdx(msg.idx, false);
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------
  function showingLyrics() {
    return !!(st && st.enabled && st.phase === 'ready' && (st.kind === 'synced' || st.kind === 'plain') && lines.length);
  }

  function render(withSheet) {
    const np = UI.nowPlaying(st);
    $('song').textContent = np.song || 'Dual Lyrics';
    $('artist').textContent = np.artist || '';

    const videoNow = st ? st.videoId : null;
    if (videoNow !== lastVideo) {
      // A different video: start the search box afresh.
      lastVideo = videoNow;
      findOpen = false;
      typed = false;
      $('q').value = '';
      $('results').textContent = '';
      $('searchMsg').textContent = '';
    }
    const d = UI.describe(st, tabUrl, 'panel');
    const lyricsShown = showingLyrics();
    const synced = lyricsShown && st.kind === 'synced';

    $('status').textContent = lyricsShown ? d.text : '';
    $('status').classList.toggle('warn', d.tone === 'warn');

    $('empty').hidden = lyricsShown;
    $('emptyMsg').textContent = lyricsShown ? '' : d.text;
    $('findAnyway').hidden = !(st && st.enabled && st.phase === 'notmusic');
    $('retry').hidden = !(st && st.enabled && st.phase === 'error');

    $('tools').hidden = !lyricsShown;
    $('tools').querySelector('.timing').hidden = !synced;
    if (st) $('offset').textContent = DLS.formatOffset(st.offset);
    $('pauseTools').hidden = !synced;
    const holding = !!(st && st.holding);
    $('holdBtn').textContent = holding ? 'Singing is back' : 'Pause lyrics';
    $('holdBtn').classList.toggle('holding', holding);
    $('holdBtn').setAttribute('aria-pressed', String(holding));
    $('undoTiming').hidden = !(st && st.canUndo);
    const nPauses = st && st.pauses ? st.pauses.length : 0;
    $('pauseCount').textContent = nPauses ? nPauses + (nPauses === 1 ? ' pause fixed' : ' pauses fixed') : '';
    $('showTranslation').checked = !!settings.showTranslation;

    const tn = synced ? UI.timingNote(st) : '';
    $('timingNote').hidden = !tn;
    $('timingNote').textContent = tn;
    const hint = UI.introHint(st);
    $('introHint').hidden = !hint;
    if (hint) {
      $('introText').textContent = hint.text;
      $('introBtn').textContent = hint.button;
      $('introBtn').dataset.value = String(hint.value);
    }
    $('trFail').hidden = !(st && st.trNote && lyricsShown);
    $('trNote').textContent = (st && st.trNote) || '';
    $('retryTr').hidden = !(st && st.translation === 'failed' && lyricsShown);

    const phase = st ? st.phase : '';
    if (phase !== lastPhase) {
      if (phase === 'notfound') findOpen = true;
      lastPhase = phase;
    }
    const canFind = !!(st && st.onWatch && st.enabled && phase !== 'waiting' && phase !== 'idle' && phase !== 'searching');
    $('find').hidden = !(canFind && findOpen);
    $('autoMatch').hidden = !(st && st.manual);
    if (!typed && document.activeElement !== $('q')) {
      const prefill = st && st.lyrics ? st.lyrics.artistName + ' ' + st.lyrics.trackName : (st && st.guess) || '';
      $('q').value = prefill;
    }

    $('foot').hidden = !(st && st.onWatch && st.enabled && phase === 'ready');
    $('footTip').textContent = synced ? 'Click a line to jump to it' : (st && st.kind === 'plain' ? 'These lyrics have no timing' : '');
    $('wrongSong').textContent = findOpen ? 'Hide search' : 'Wrong song?';
    $('follow').hidden = follow || !synced;

    if (withSheet) renderSheet();
  }

  function renderSheet() {
    const sheet = $('sheet');
    const keepTop = sheet.scrollTop;
    sheet.textContent = '';
    rows = [];
    const show = showingLyrics();
    const synced = show && st.kind === 'synced';
    sheet.classList.toggle('synced', synced);
    if (!show) return;
    const nonLatin = DLS.isNonLatin(st.trLang || settings.targetLang);
    const frag = document.createDocumentFragment();
    // Marks where the video stops for a scene, just before the first line after the pause.
    const marks = synced ? UI.pauseList(st) : [];
    let m = 0;
    const markBefore = (t) => {
      while (m < marks.length && (t == null || marks[m].at <= t + 0.001)) {
        const p = marks[m++];
        frag.append(el('div', { class: 'pause-mark' },
          el('span', { text: UI.pauseText(p) }),
          el('button', { type: 'button', class: 'quiet', 'data-rmpause': p.i, title: 'Remove this pause fix', text: 'Remove' })));
      }
    };
    lines.forEach((l, i) => {
      if (synced && l.text && l.t != null) markBefore(l.t);
      if (!l.text) {
        frag.append(el('div', { class: 'gap', 'aria-hidden': 'true' }));
        rows.push(null);
        return;
      }
      const p = DLS.lineParts(l, settings, nonLatin);
      const row = el('div', { class: 'ln', 'data-i': i, tabindex: synced ? '0' : null },
        el('p', { class: 'o', text: p.orig }),
        p.trans ? el('p', { class: 't', text: p.trans }) : null,
        p.roman ? el('p', { class: 'r', text: p.roman }) : null,
        synced ? el('button', {
          type: 'button', class: 'now quiet', 'data-now': i,
          title: 'The singer is on this line right now: sync the lyrics to it (after a pause in the video, from this line on)', text: 'Sung now'
        }) : null);
      rows.push(row);
      frag.append(row);
    });
    if (synced) markBefore(null);
    sheet.append(frag);
    if (synced && follow) applyIdx(idx, true);
    else {
      if (synced) applyIdx(idx, true);
      sheet.scrollTop = keepTop;
    }
  }

  function applyIdx(i, instant) {
    idx = i;
    if (!rows.length || !st || st.kind !== 'synced') return;
    const cur = i >= 0 && i < rows.length && rows[i] ? i : -1;
    rows.forEach((r, k) => {
      if (!r) return;
      r.classList.toggle('cur', k === cur);
      if (k === cur) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
      r.classList.toggle('past', i >= 0 && k < i && k !== cur);
    });
    if (!follow) return;
    let target = cur >= 0 ? rows[cur] : null;
    if (!target) for (let k = Math.max(0, i + 1); k < rows.length; k++) if (rows[k]) { target = rows[k]; break; }
    if (target) scrollToRow(target, instant);
  }

  function scrollToRow(row, instant) {
    const sheet = $('sheet');
    const top = Math.max(0, row.offsetTop - sheet.clientHeight * 0.3);
    if (Math.abs(sheet.scrollTop - top) < 2) return;
    autoScrollUntil = Date.now() + (instant || reducedMotion ? 120 : 900);
    sheet.scrollTo({ top, behavior: instant || reducedMotion ? 'auto' : 'smooth' });
  }

  // ---------------------------------------------------------------------------
  // Interaction
  // ---------------------------------------------------------------------------
  function stopFollowing() {
    if (!follow || !st || st.kind !== 'synced') return;
    follow = false;
    autoScrollUntil = 0;
    $('follow').hidden = false;
  }
  // Scrolling by hand pauses the automatic scrolling until "Back to the current line".
  $('sheet').addEventListener('wheel', stopFollowing, { passive: true });
  $('sheet').addEventListener('touchmove', stopFollowing, { passive: true });
  $('sheet').addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) stopFollowing();
  });
  $('sheet').addEventListener('scroll', () => {
    if (Date.now() < autoScrollUntil) return; // our own scrolling
    stopFollowing();
  }, { passive: true });

  $('follow').addEventListener('click', () => {
    follow = true;
    $('follow').hidden = true;
    applyIdx(idx, false);
  });

  $('sheet').addEventListener('click', (e) => {
    if (!st || st.kind !== 'synced') return;
    const rm = e.target.closest('[data-rmpause]');
    if (rm) { send({ type: 'removePause', i: Number(rm.dataset.rmpause) }); return; }
    const now = e.target.closest('[data-now]');
    if (now) {
      send({ type: 'syncLine', i: Number(now.dataset.now) });
      follow = true;
      $('follow').hidden = true;
      return;
    }
    const row = e.target.closest('.ln');
    if (!row) return;
    if (String(window.getSelection ? window.getSelection() : '').length) return; // selecting text
    follow = true;
    $('follow').hidden = true;
    send({ type: 'seek', i: Number(row.dataset.i) });
  });
  $('sheet').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest && e.target.closest('.ln');
    if (!row || e.target.closest('[data-now]') || !st || st.kind !== 'synced') return;
    e.preventDefault();
    follow = true;
    send({ type: 'seek', i: Number(row.dataset.i) });
  });

  document.querySelectorAll('[data-delta]').forEach((b) => {
    b.addEventListener('click', () => send({ type: 'nudge', delta: Number(b.dataset.delta) }));
  });
  $('resetOffset').addEventListener('click', () => send({ type: 'resetOffset' }));
  $('holdBtn').addEventListener('click', () => send({ type: 'hold' }));
  $('undoTiming').addEventListener('click', () => send({ type: 'undoTiming' }));
  $('introBtn').addEventListener('click', (e) => send({ type: 'setOffset', value: Number(e.currentTarget.dataset.value) }));
  $('showTranslation').addEventListener('change', (e) => UI.save({ showTranslation: e.target.checked }));
  $('findAnyway').addEventListener('click', () => send({ type: 'findAnyway' }));
  $('retry').addEventListener('click', () => send({ type: 'retry' }));
  $('retryTr').addEventListener('click', () => send({ type: 'retranslate' }));
  $('settingsBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('wrongSong').addEventListener('click', () => {
    findOpen = !findOpen;
    render(false);
    if (findOpen) $('q').focus();
  });
  $('autoMatch').addEventListener('click', () => {
    $('results').textContent = '';
    $('searchMsg').textContent = '';
    send({ type: 'autoMatch' });
  });

  $('q').addEventListener('input', () => { typed = true; });
  $('searchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('q').value.trim();
    const list = $('results');
    const msg = $('searchMsg');
    list.textContent = '';
    msg.classList.remove('warn');
    if (!q) return;
    msg.textContent = 'Searching…';
    const res = await UI.search(q);
    if (!res || res.error) {
      msg.textContent = 'Search failed: ' + ((res && res.error) || 'no reply');
      msg.classList.add('warn');
      return;
    }
    const results = res.results || [];
    msg.textContent = results.length
      ? 'Pick the right version. Timed ones follow the song.'
      : 'Nothing found. Try fewer words, for example just the song name.';
    UI.renderResults(list, results, st && st.lyrics ? st.lyrics.id : null, (r) => {
      list.textContent = '';
      msg.textContent = 'Loading ' + r.trackName + '…';
      findOpen = false;
      typed = false;
      send({ type: 'useLyrics', id: r.id });
      setTimeout(() => { msg.textContent = ''; }, 1500);
    });
  });

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------
  (async () => {
    settings = await UI.settings();
    const q = new URLSearchParams(location.search).get('tab');
    if (q) fixedTab = Number(q);
    try { myWindowId = (await chrome.windows.getCurrent()).id; } catch (e) { myWindowId = null; }

    chrome.tabs.onActivated.addListener((info) => {
      if (fixedTab == null && info.windowId === myWindowId) attachActive();
    });
    chrome.tabs.onUpdated.addListener((id, info) => {
      if (id !== tabId) return;
      if (info.url) { tabUrl = info.url; render(false); }
      if (!port && (info.status === 'complete' || info.url)) scheduleRetry();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      for (const [k, c] of Object.entries(changes)) {
        if (k in DLS.DEFAULTS) settings[k] = c.newValue === undefined ? DLS.DEFAULTS[k] : c.newValue;
      }
      if (['showTranslation', 'script', 'targetLang'].some((k) => k in changes)) render(true);
    });
    await attachActive();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('loading')));
  })();
})();
