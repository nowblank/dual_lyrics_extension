/*
 * Dual Lyrics for YouTube - the part that runs on YouTube and YouTube Music.
 * Finds the song, draws the lyric lines over the video, keeps them in time
 * with the music, and feeds the lyrics panel.
 */
(() => {
  'use strict';
  const DLS = globalThis.DLS;
  if (!DLS || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;

  // An extension update leaves the previous copy of this script running: ask it to stop.
  document.dispatchEvent(new CustomEvent('dl2:shutdown'));

  const SITE = location.hostname === 'music.youtube.com' ? 'music' : 'youtube';
  const HOLD_MAX = 12;   // hide a line after this many seconds on screen
  const TICK_MS = 30;    // how often the lyrics are checked against the music while it plays

  const S = {
    settings: { ...DLS.DEFAULTS },
    videoId: null,
    token: 0,
    phase: 'idle',       // idle | waiting | searching | ready | notfound | notmusic | error
    message: '',
    kind: '',            // synced | plain | instrumental
    detected: null,
    guess: '',
    lyrics: null,
    confidence: '',
    lines: [],           // [{t, text, tr, ro}]
    idx: -1,             // line shown on the video
    rawIdx: -1,          // line currently being sung (for the panel)
    translation: 'none', // none | pending | ready | failed | off
    trEngine: '',
    trLang: '',
    trNote: '',
    upgrading: false,
    offset: 0,           // seconds; positive = lyrics later
    pauses: [],          // pause fixes for videos that stop for a scene: [{at, shift}] (see core.js)
    hold: null,          // {v, t} while the lyrics wait during a scene (\ key or the Pause button)
    undo: [],            // earlier timings, for Undo
    timingFrom: '',      // '' | 'video' (saved for this video) | 'song' (saved for this song)
    playDuration: 0,     // video length, used to recognise the same recording later
    manualId: null,
    durDiff: 0,
    musicWhy: '',
    renderVersion: 0
  };

  let dead = false;
  const cleanups = [];
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  }
  function every(ms, fn) {
    const id = setInterval(fn, ms);
    cleanups.push(() => clearInterval(id));
  }
  function listen(event, fn) {
    event.addListener(fn);
    cleanups.push(() => { try { event.removeListener(fn); } catch (e) { /* extension gone */ } });
  }
  const alive = () => !dead && !!(chrome.runtime && chrome.runtime.id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------------------------------------------------------------------------
  // Overlay
  // ---------------------------------------------------------------------------
  let overlay = null, linesEl = null, origEl = null, transEl = null, romanEl = null, toastEl = null;
  let host = null, hostPatched = false, video = null, timedVideo = null, resizeObs = null;
  let lastKey = '', toastTimer = 0, rafId = 0, lastTick = 0;

  function findPlayer() { return document.getElementById('movie_player'); }
  function findHost() {
    if (SITE === 'music') {
      return document.querySelector('ytmusic-player#player') || document.querySelector('ytmusic-player') || findPlayer();
    }
    return findPlayer();
  }

  function lineEl(cls) {
    const d = document.createElement('div');
    d.className = 'dl2-line ' + cls + ' dl2-empty';
    return d;
  }

  function buildOverlay() {
    overlay = document.createElement('div');
    overlay.className = 'dl2-overlay';
    linesEl = document.createElement('div');
    linesEl.className = 'dl2-lines';
    origEl = lineEl('dl2-orig');
    transEl = lineEl('dl2-trans');
    romanEl = lineEl('dl2-roman');
    linesEl.append(origEl, transEl, romanEl);
    toastEl = document.createElement('div');
    toastEl.className = 'dl2-toast';
    toastEl.setAttribute('role', 'status');
    overlay.append(linesEl, toastEl);
    setupDrag();
  }

  function ensureOverlay() {
    const h = findHost();
    if (!h) return false;
    if (!overlay) buildOverlay();
    if (overlay.parentNode !== h) {
      if (host && hostPatched) { host.style.position = ''; hostPatched = false; }
      h.appendChild(overlay);
      host = h;
      if (SITE === 'music' && getComputedStyle(h).position === 'static') {
        h.style.position = 'relative';
        hostPatched = true;
      }
      video = null;
      if (resizeObs) resizeObs.disconnect();
      if (typeof ResizeObserver === 'function') {
        resizeObs = new ResizeObserver(updateSize);
        resizeObs.observe(h);
      }
      updateSize();
      lastKey = '';
    }
    applySettings();
    return true;
  }

  function updateSize() {
    if (!overlay || !host) return;
    const w = host.clientWidth || 640;
    overlay.style.setProperty('--dl2-base', Math.max(13, Math.min(46, w * 0.027)).toFixed(1) + 'px');
  }

  function applySettings() {
    if (!overlay) return;
    const s = S.settings;
    const st = overlay.style;
    const color = (v, d) => (DLS.isHexColor(v) ? v : d);
    st.setProperty('--dl2-scale', String(clamp(Number(s.fontScale), 50, 250) / 100));
    st.setProperty('--dl2-c1', color(s.colorOrig, DLS.DEFAULTS.colorOrig));
    st.setProperty('--dl2-c2', color(s.colorTrans, DLS.DEFAULTS.colorTrans));
    st.setProperty('--dl2-c3', color(s.colorRoman, DLS.DEFAULTS.colorRoman));
    st.setProperty('--dl2-bg', 'rgba(8, 10, 22, ' + (clamp(Number(s.boxOpacity), 0, 100) / 100) + ')');
    if (!drag) {
      st.setProperty('--dl2-x', clamp(Number(s.posX), 3, 97) + '%');
      st.setProperty('--dl2-y', clamp(Number(s.posY), 3, 97) + '%');
      const pos = s.position === 'top' || s.position === 'custom' ? s.position : 'bottom';
      for (const p of ['top', 'bottom', 'custom']) overlay.classList.toggle('dl2-pos-' + p, p === pos);
      // Keep notices away from lyrics placed near the top.
      overlay.classList.toggle('dl2-toast-low', pos === 'top' || (pos === 'custom' && clamp(Number(s.posY), 3, 97) < 35));
    }
    overlay.classList.toggle('dl2-style-outline', s.boxStyle === 'outline');
    overlay.classList.toggle('dl2-style-box', s.boxStyle !== 'outline');
    overlay.classList.toggle('dl2-off', !s.enabled);
    overlay.classList.toggle('dl2-drag', !!s.draggable);
  }

  // Animation frames pause in hidden tabs (and while the video is paused nothing moves),
  // so these video events keep the lyrics right in those cases.
  function onTime() { if (document.hidden) render(); }
  function onPlay() { startTicking(); }
  function onJump() { render(); }
  function onSeeked() {
    // Jumping around the video while the lyrics wait for a scene makes the length of the pause unknown.
    if (S.hold) { S.hold = null; toast('Pause cancelled because the video jumped. Press \\ again when the music stops.', 3500); pushStatus(); }
    render();
  }
  const VIDEO_EVENTS = [['timeupdate', onTime], ['play', onPlay], ['playing', onPlay], ['pause', onJump], ['seeked', onSeeked], ['loadeddata', onJump]];

  function getVideo() {
    if (!video || !video.isConnected) {
      const p = findPlayer();
      video = (p && p.querySelector('video')) || document.querySelector('video');
      if (video !== timedVideo) {
        if (timedVideo) for (const [t, f] of VIDEO_EVENTS) timedVideo.removeEventListener(t, f);
        if (video) for (const [t, f] of VIDEO_EVENTS) video.addEventListener(t, f);
        timedVideo = video;
      }
    }
    return video;
  }

  function nonLatinNow() { return DLS.isNonLatin(S.trLang || S.settings.targetLang); }

  function fill(el, text) {
    el.textContent = text;
    el.classList.toggle('dl2-empty', !text);
  }

  function setLine(idx) {
    if (!overlay) return;
    const key = idx + ':' + S.renderVersion;
    if (key === lastKey) return;
    const changed = lastKey.split(':')[0] !== String(idx);
    lastKey = key;
    const line = idx >= 0 ? S.lines[idx] : null;
    const parts = line ? DLS.lineParts(line, S.settings, nonLatinNow()) : { orig: '', trans: '', roman: '' };
    fill(origEl, parts.orig);
    fill(transEl, parts.trans);
    fill(romanEl, parts.roman);
    if (changed && parts.orig) {
      linesEl.classList.remove('dl2-pop');
      void linesEl.offsetWidth; // restart the fade-in
      linesEl.classList.add('dl2-pop');
    }
  }

  function render() {
    if (dead) return;
    if (!overlay || !overlay.isConnected || overlay.parentNode !== findHost()) {
      if (!ensureOverlay()) return;
    }
    const p = findPlayer();
    overlay.classList.toggle('dl2-ad', !!(p && p.classList.contains('ad-showing')));
    let idx = -1, raw = -1;
    if (S.kind === 'synced' && S.phase === 'ready' && S.lines.length) {
      const v = getVideo();
      if (v) {
        const at = S.hold ? { t: S.hold.t, gap: true } : DLS.songTimeAt(v.currentTime, S.offset, S.pauses);
        raw = DLS.lineIndexAt(S.lines, at.t);
        // During a pause in the video the lyrics wait, with no line on screen.
        idx = raw >= 0 && !at.gap && at.t - S.lines[raw].t <= HOLD_MAX ? raw : -1;
      }
    }
    S.idx = idx;
    setLine(idx);
    if (raw !== S.rawIdx) {
      S.rawIdx = raw;
      broadcast({ type: 'idx', idx: raw });
    }
    if (p) {
      const hide = !!(S.settings.enabled && S.settings.hideYtCaptions && S.kind === 'synced' && S.phase === 'ready');
      if (p.classList.contains('dl2-hide-cc') !== hide) p.classList.toggle('dl2-hide-cc', hide);
    }
  }

  /** Lyrics only need checking many times a second while timed lyrics are showing and the video plays. */
  function needsTicking() {
    return S.kind === 'synced' && S.phase === 'ready' && !!S.settings.enabled && S.lines.length > 0;
  }
  function loop(now) {
    rafId = 0;
    if (dead) return;
    if (!needsTicking()) { if (overlay) render(); return; }
    if (now - lastTick >= TICK_MS) { lastTick = now; render(); }
    const v = getVideo();
    if (v && (v.paused || v.ended)) { render(); return; } // the "play" event starts it again
    rafId = requestAnimationFrame(loop);
  }
  function startTicking() { if (!rafId && !dead) rafId = requestAnimationFrame(loop); }
  function stopTicking() { if (rafId) cancelAnimationFrame(rafId); rafId = 0; }

  function toast(msg, ms) {
    if (!ensureOverlay()) return;
    toastEl.textContent = msg;
    toastEl.classList.add('dl2-show');
    clearTimeout(toastTimer);
    const wait = ms === undefined ? 2500 : ms;
    if (wait > 0) toastTimer = setTimeout(hideToast, wait);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    if (toastEl) toastEl.classList.remove('dl2-show');
  }

  // ---------------------------------------------------------------------------
  // Dragging the lyrics to another spot on the video
  // ---------------------------------------------------------------------------
  let drag = null, suppressClick = false;
  function setupDrag() {
    linesEl.addEventListener('pointerdown', (e) => {
      if (!S.settings.draggable || e.button !== 0 || !host) return;
      const r = linesEl.getBoundingClientRect(), hr = host.getBoundingClientRect();
      if (!hr.width || !hr.height) return;
      drag = {
        id: e.pointerId, sx: e.clientX, sy: e.clientY,
        cx: r.left + r.width / 2 - hr.left, cy: r.top + r.height / 2 - hr.top,
        w: hr.width, h: hr.height, moved: false, x: 50, y: 80
      };
      try { linesEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.stopPropagation();
    });
    linesEl.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      drag.x = clamp(((drag.cx + dx) / drag.w) * 100, 3, 97);
      drag.y = clamp(((drag.cy + dy) / drag.h) * 100, 3, 97);
      overlay.classList.add('dl2-dragging');
      overlay.classList.remove('dl2-pos-top', 'dl2-pos-bottom');
      overlay.classList.add('dl2-pos-custom');
      overlay.style.setProperty('--dl2-x', drag.x + '%');
      overlay.style.setProperty('--dl2-y', drag.y + '%');
      e.preventDefault();
      e.stopPropagation();
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      overlay.classList.remove('dl2-dragging');
      try { linesEl.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (d.moved) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        const x = Math.round(d.x * 10) / 10, y = Math.round(d.y * 10) / 10;
        Object.assign(S.settings, { position: 'custom', posX: x, posY: y });
        try { chrome.storage.sync.set({ position: 'custom', posX: x, posY: y }); } catch (err) { /* extension gone */ }
        toast('Lyrics moved. To put them back, choose a position in the Dual Lyrics popup.', 3500);
      }
      e.stopPropagation();
    };
    linesEl.addEventListener('pointerup', end);
    linesEl.addEventListener('pointercancel', end);
    linesEl.addEventListener('click', (e) => {
      if (suppressClick) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  // ---------------------------------------------------------------------------
  // Talking to the rest of the extension
  // ---------------------------------------------------------------------------
  function friendly(err) {
    const m = String((err && err.message) || err || 'Unknown error');
    if (/context invalidated|Receiving end does not exist|Extension context/i.test(m)) {
      return 'The extension was updated. Refresh this page.';
    }
    return m;
  }

  function send(msg) {
    return new Promise((resolve) => {
      if (!alive()) return resolve({ error: 'The extension was updated. Refresh this page.' });
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          const err = chrome.runtime.lastError;
          resolve(err ? { error: friendly(err) } : (resp || {}));
        });
      } catch (e) {
        resolve({ error: friendly(e) });
      }
    });
  }

  let lastBadge = '';
  function badge(state) {
    if (state === lastBadge) return;
    lastBadge = state;
    send({ type: 'badge', state });
  }

  async function getVideoPrefs(id) {
    try {
      const key = 'v:' + id;
      return (await chrome.storage.local.get(key))[key] || {};
    } catch (e) {
      return {};
    }
  }
  async function saveVideoPrefs(id, patch) {
    try {
      const cur = await getVideoPrefs(id);
      const next = { ...cur, ...patch };
      for (const k of Object.keys(next)) if (next[k] === null || next[k] === undefined) delete next[k];
      await chrome.storage.local.set({ ['v:' + id]: next });
    } catch (e) { /* not remembered */ }
  }

  // ---------------------------------------------------------------------------
  // Which video is playing? (asked of the page bridge)
  // ---------------------------------------------------------------------------
  let bridgeSeen = false;
  function askBridge() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        document.removeEventListener('dl2:player-data', onRes);
        resolve(val);
      };
      const onRes = (e) => {
        bridgeSeen = true;
        try { finish(JSON.parse(e.detail)); } catch (err) { finish(null); }
      };
      document.addEventListener('dl2:player-data', onRes);
      document.dispatchEvent(new CustomEvent('dl2:get-player-data'));
      setTimeout(() => finish(null), 400);
    });
  }

  function seekVideo(t) {
    if (bridgeSeen) document.dispatchEvent(new CustomEvent('dl2:seek', { detail: String(t) }));
    else { const v = getVideo(); if (v) v.currentTime = Math.max(0, t); }
  }

  function readFromPage(id) {
    const v = getVideo();
    const duration = v && isFinite(v.duration) ? v.duration : 0;
    if (SITE === 'music') {
      const bar = document.querySelector('ytmusic-player-bar');
      const t = bar && bar.querySelector('.title');
      const b = bar && bar.querySelector('.byline');
      if (!t || !t.textContent.trim()) return null;
      const parts = b ? b.textContent.split(/\s*•\s*/).map((x) => x.trim()).filter(Boolean) : [];
      return {
        title: t.textContent.trim(), author: parts[0] || '', duration, isLive: false, category: '',
        music: [{ song: t.textContent.trim(), artist: parts[0] || '', album: parts.length >= 3 ? parts[1] : '', weak: false }]
      };
    }
    const flexy = document.querySelector('ytd-watch-flexy');
    if (!flexy || flexy.getAttribute('video-id') !== id) return null;
    const h1 = document.querySelector('ytd-watch-metadata h1');
    const ch = document.querySelector('ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a');
    const title = h1 && h1.textContent.trim();
    if (!title) return null;
    return { title, author: (ch && ch.textContent.trim()) || '', duration, isLive: false, category: '', music: [] };
  }

  async function waitForPlayerData(id, ok) {
    const started = Date.now();
    while (ok()) {
      const p = findPlayer();
      if (p && !p.classList.contains('ad-showing')) {
        const d = await askBridge();
        if (!ok()) return null;
        if (d && d.videoId === id && d.title && !d.ad) {
          return {
            title: d.title, author: d.author || '', duration: d.duration || 0, isLive: !!d.isLive,
            category: d.category || '', music: Array.isArray(d.music) ? d.music : []
          };
        }
        if (Date.now() - started > 4000) {
          const page = readFromPage(id);
          if (page) return page;
        }
      }
      if (Date.now() - started > 180000) return null;
      await sleep(400);
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Loading lyrics for the current video
  // ---------------------------------------------------------------------------
  function currentWatchId() {
    if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v');
    // YouTube keeps playing in the small player while you browse.
    if (S.videoId && document.querySelector('ytd-miniplayer[active], ytd-app[miniplayer-is-active]')) return S.videoId;
    return null;
  }

  function setPhase(phase, message) {
    S.phase = phase;
    S.message = message || '';
    pushStatus();
  }

  function reset() {
    S.token++;
    Object.assign(S, {
      phase: 'idle', message: '', kind: '', detected: null, guess: '', lyrics: null, confidence: '',
      lines: [], idx: -1, rawIdx: -1, translation: 'none', trEngine: '', trLang: '', trNote: '',
      upgrading: false, offset: 0, pauses: [], hold: null, undo: [], timingFrom: '', playDuration: 0, manualId: null, durDiff: 0, musicWhy: ''
    });
    S.renderVersion++;
    startTicking(); // draws at once, even while paused
    setLine(-1);
    hideToast();
    broadcast(snapshot());
  }

  function restart(force) {
    const id = S.videoId;
    reset();
    S.videoId = id;
    if (id && S.settings.enabled) load(!!force);
  }

  let navBusy = false;
  async function checkNav() {
    if (dead || navBusy) return;
    let id;
    if (SITE === 'music') {
      // YouTube Music keeps playing while you browse, so ask the player.
      navBusy = true;
      try {
        const d = await askBridge();
        if (d && d.ad) return;
        id = (d && d.videoId) || (location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null);
      } finally {
        navBusy = false;
      }
      if (dead) return;
    } else {
      id = currentWatchId();
    }
    if (id === S.videoId) return;
    reset();
    S.videoId = id;
    badge('none');
    if (id && S.settings.enabled) load(false);
  }

  async function load(force) {
    const token = ++S.token;
    const id = S.videoId;
    const ok = () => alive() && token === S.token && id === S.videoId;

    setPhase('waiting', '');
    ensureOverlay();
    startTicking();

    const prefs = await getVideoPrefs(id);
    if (!ok()) return;
    S.offset = 0; // saved timing is applied once we know which lyrics are used
    S.pauses = [];
    S.hold = null;
    S.undo = [];
    S.manualId = prefs.manualId != null ? prefs.manualId : null;

    let det = await waitForPlayerData(id, ok);
    if (!ok()) return;
    if (!det) {
      setPhase('error', 'Could not read the video details. Refresh the page and try again.');
      return;
    }
    if (SITE === 'youtube' && !det.music.length) {
      // The description's song details can arrive a moment after the video starts.
      await sleep(900);
      if (!ok()) return;
      const again = await askBridge();
      if (again && again.videoId === id && Array.isArray(again.music) && again.music.length) {
        det = { ...det, music: again.music, category: again.category || det.category };
      }
    }
    S.detected = det;
    S.guess = DLS.analyzeTitle(det.title, det.author, det.music).display;

    const likely = DLS.musicLikelihood({ ...det, site: SITE });
    S.musicWhy = likely.why;
    if (det.isLive && !force && S.manualId == null) {
      setPhase('notmusic', 'Live streams have no timed lyrics.');
      return;
    }
    if (!force && S.manualId == null && prefs.autoId == null && S.settings.autoSearch !== 'all' && !likely.likely) {
      setPhase('notmusic', "This doesn't look like a music video, so lyrics weren't searched.");
      return;
    }

    setPhase('searching', '');
    toast('♪ Looking for lyrics…', 0);

    const res = await send({
      type: 'findLyrics',
      title: det.title,
      author: det.author,
      duration: det.duration,
      music: det.music,
      site: SITE,
      lyricsId: S.manualId != null ? S.manualId : (prefs.autoId != null ? prefs.autoId : null)
    });
    if (!ok()) return;

    if (res.error) {
      setPhase('error', res.error);
      toast('Lyrics: ' + res.error, 6000);
      return;
    }
    const rec = res.lyrics;
    if (!rec) {
      setPhase('notfound', 'No lyrics found for this video.');
      toast('No lyrics found. Click the Dual Lyrics icon to search by song name.', 6000);
      return;
    }
    if (S.manualId == null && prefs.autoId !== rec.id) saveVideoPrefs(id, { autoId: rec.id });

    const { syncedLyrics, plainLyrics, ...info } = rec;
    S.lyrics = info;
    S.confidence = res.confidence || '';
    S.durDiff = det.duration && rec.duration ? Math.round(det.duration - rec.duration) : 0;
    const name = info.artistName + ' – ' + info.trackName;

    if (res.kind === 'instrumental') {
      S.kind = 'instrumental';
      setPhase('ready', '');
      toast('♪ ' + name + ' is an instrumental', 4000);
      badge('instrumental');
      broadcast(snapshot());
      return;
    }
    const parsed = res.kind === 'synced' ? DLS.parseLRC(syncedLyrics) : DLS.parsePlain(plainLyrics);
    if (!parsed.length) {
      setPhase('notfound', 'No lyrics found for this video.');
      return;
    }
    S.kind = res.kind === 'synced' ? 'synced' : 'plain';
    S.lines = parsed.map((l) => ({ t: l.t, text: l.text, tr: '', ro: '' }));
    S.playDuration = det.duration || 0;
    let restored = null;
    if (S.kind === 'synced' && S.settings.rememberTiming) {
      restored = await savedTiming(id, rec.id, S.playDuration, prefs);
      if (!ok()) return;
      if (restored) { S.offset = restored.offset; S.pauses = restored.pauses; S.timingFrom = restored.from; }
    }
    S.renderVersion++;
    startTicking(); // draws at once, even while paused
    setPhase('ready', '');
    if (S.kind === 'synced' && restored && (restored.offset || restored.pauses.length)) {
      toast('♪ ' + name + ', with your saved timing (' + timingWords() + ')', 4000);
    } else if (S.kind === 'synced') {
      toast('♪ ' + name + (S.confidence === 'medium' ? ' (best match, change it in the Dual Lyrics popup)' : ''), 4000);
    } else {
      toast('Found lyrics without timing for ' + name + '. Open the lyrics panel to read them.', 6000);
    }
    badge(S.kind);
    broadcast(snapshot());
    startTicking();
    translateLines();
  }

  // ---------------------------------------------------------------------------
  // Translation
  // ---------------------------------------------------------------------------
  function trWanted() {
    const s = S.settings;
    return [s.targetLang, s.altLang, s.script, s.engine, s.claudeModel].join('|');
  }

  function applyTranslation(texts, res) {
    const roman = Array.isArray(res.roman) ? res.roman : null;
    const map = new Map(texts.map((t, i) => [t, [String((res.out && res.out[i]) || ''), roman ? String(roman[i] || '') : '']]));
    for (const l of S.lines) {
      const m = map.get(l.text);
      if (m) { l.tr = m[0]; l.ro = m[1]; }
    }
    S.trLang = res.lang || S.settings.targetLang;
    S.trEngine = res.engine || '';
    S.translation = 'ready';
    S.renderVersion++;
    startTicking(); // draws at once, even while paused
    pushLines();
  }

  async function translateLines(retried) {
    const token = S.token;
    const want = trWanted();
    const stale = () => !alive() || token !== S.token || want !== trWanted();
    if (!S.lyrics || !S.lines.length) return;
    if (!S.settings.showTranslation) { S.translation = 'off'; pushStatus(); return; }

    const texts = [...new Set(S.lines.map((l) => l.text).filter(DLS.isTranslatable))];
    if (!texts.length) { S.translation = 'ready'; pushStatus(); return; }
    S.translation = 'pending';
    S.trNote = '';
    pushStatus();

    const s = S.settings;
    const base = { type: 'translate', texts, lyricsId: S.lyrics.id, to: s.targetLang, alt: s.altLang, script: s.script };
    const res = await send({ ...base, stage: 'first' });
    if (stale()) return;
    if (res.error && res.upgrade) {
      // The free services failed, but Claude is set up: use it directly.
      S.trNote = 'Free translation failed (' + res.error + '). Using Claude instead.';
    } else if (res.error || !Array.isArray(res.out)) {
      S.translation = 'failed';
      S.trNote = res.error || 'Translation failed.';
      pushStatus();
      if (!retried) {
        // Often a service is only busy for a moment: try once more, quietly.
        setTimeout(() => { if (!stale() && S.translation === 'failed') translateLines(true); }, 20000);
      } else {
        toast('Translation failed. The Dual Lyrics popup can try again.', 5000);
      }
      return;
    }
    if (Array.isArray(res.out)) applyTranslation(texts, res);

    if (res.upgrade) {
      S.upgrading = true;
      pushStatus();
      const up = await send({ ...base, stage: 'upgrade' });
      if (stale()) return;
      S.upgrading = false;
      if (up.error || !Array.isArray(up.out)) {
        const freeOk = S.translation === 'ready';
        S.trNote = 'Claude translation failed: ' + (up.error || 'no reply') + (freeOk ? ' Showing the free translation.' : '');
        if (!freeOk) S.translation = 'failed';
        toast(S.trNote, 6000);
        pushStatus();
      } else {
        S.trNote = '';
        applyTranslation(texts, up);
      }
    }
  }

  function retranslate() {
    for (const l of S.lines) { l.tr = ''; l.ro = ''; }
    S.trLang = '';
    S.trEngine = '';
    S.renderVersion++;
    startTicking(); // draws at once, even while paused
    pushLines();
    translateLines();
  }

  // ---------------------------------------------------------------------------
  // Timing
  // ---------------------------------------------------------------------------
  function songKey(lyricsId, duration) { return 't:' + lyricsId + ':' + Math.round(Number(duration) || 0); }

  /**
   * Timing saved earlier: first for this exact video (if it used the same lyrics),
   * then for the same song at the same length (another upload of the same recording).
   */
  async function savedTiming(videoId, lyricsId, duration, prefs) {
    if (typeof prefs.offset === 'number' && (prefs.offsetFor == null || String(prefs.offsetFor) === String(lyricsId))) {
      return { offset: prefs.offset, pauses: DLS.cleanPauses(prefs.pauses, prefs.offset), from: 'video' };
    }
    try {
      const key = songKey(lyricsId, duration);
      const t = (await chrome.storage.local.get(key))[key];
      if (t && typeof t.offset === 'number') return { offset: t.offset, pauses: DLS.cleanPauses(t.pauses, t.offset), from: 'song' };
    } catch (e) { /* storage unavailable */ }
    return null;
  }

  function saveTiming() {
    if (!S.settings.rememberTiming || !S.videoId || !S.lyrics) return;
    const pauses = S.pauses.length ? DLS.packPauses(S.pauses) : null; // null removes them
    saveVideoPrefs(S.videoId, { offset: S.offset, offsetFor: S.lyrics.id, pauses });
    try {
      const rec = { offset: S.offset, at: Date.now() };
      if (pauses) rec.pauses = pauses;
      chrome.storage.local.set({ [songKey(S.lyrics.id, S.playDuration)]: rec });
    } catch (e) { /* not remembered */ }
    S.timingFrom = 'video';
  }

  /** Short description of the timing, for messages: "0.5 s later, 2 pauses fixed". */
  function timingWords() {
    const n = S.pauses.length;
    const base = S.offset ? DLS.formatOffset(S.offset).toLowerCase() : '';
    const pauses = n ? n + (n === 1 ? ' pause' : ' pauses') + ' fixed' : '';
    return [base, pauses].filter(Boolean).join(', ') || 'as published';
  }

  /** The one place timing changes: keeps an Undo step, redraws, saves and tells the panel. */
  function setTiming(offset, pauses, msg, isUndo) {
    const next = Math.round((Number(offset) || 0) * 100) / 100;
    const list = DLS.cleanPauses(pauses, next);
    const same = next === S.offset && JSON.stringify(list) === JSON.stringify(S.pauses);
    if (!same && !isUndo) {
      S.undo.push({ offset: S.offset, pauses: S.pauses });
      if (S.undo.length > 30) S.undo.shift();
    }
    S.offset = next;
    S.pauses = list;
    S.renderVersion++;
    startTicking(); // draws at once, even while paused
    saveTiming();
    if (msg) toast(msg, 2400);
    pushStatus();
  }

  /** The song time playing now (frozen while the lyrics wait for a scene). */
  function songNow() {
    const v = getVideo();
    if (S.hold) return S.hold.t;
    return v ? DLS.songTimeAt(v.currentTime, S.offset, S.pauses).t : 0;
  }

  function setOffset(value, quiet) {
    // Sets the starting offset for the whole song (keeps pause fixes, which are counted from the song).
    const v = Math.round((Number(value) || 0) * 100) / 100;
    setTiming(v, S.pauses, quiet ? '' : (v ? 'Lyrics timing: ' + DLS.formatOffset(v).toLowerCase() : 'Lyrics timing: as published'));
  }

  function nudge(delta) {
    // Moves the part of the song playing now and everything after it, so earlier pause fixes stay right.
    const r = DLS.nudgeTiming(S.offset, S.pauses, songNow(), Number(delta) || 0);
    const d = Number(delta) || 0;
    setTiming(r.offset, r.pauses, 'Lyrics ' + Math.abs(d) + ' s ' + (d > 0 ? 'later' : 'earlier') + (S.pauses.length ? ' from here on' : ''));
  }

  function resetTiming() {
    S.hold = null;
    setTiming(0, [], 'Lyrics timing reset to as published');
  }

  function undoTiming() {
    const prev = S.undo.pop();
    if (!prev) return;
    S.hold = null;
    setTiming(prev.offset, prev.pauses, 'Timing change undone', true);
  }

  function removePause(i) {
    const p = S.pauses[i];
    if (!p) return;
    setTiming(S.offset, S.pauses.filter((x, k) => k !== i), 'Pause fix removed');
  }

  /** First press: the music stopped for a scene, so the lyrics wait. Second press: it's back. */
  function toggleHold() {
    const v = getVideo();
    if (!v || S.kind !== 'synced' || !S.lines.length) return;
    if (!S.hold) {
      S.hold = { v: v.currentTime, t: songNow() };
      S.renderVersion++;
      render();
      toast('⏸ Lyrics are waiting. Press \\ again when the singing comes back.', 0);
      pushStatus();
      return;
    }
    const h = S.hold;
    S.hold = null;
    const waited = v.currentTime - h.v;
    if (waited < 0.5) {
      S.renderVersion++;
      render();
      toast('Pause cancelled', 1800);
      pushStatus();
      return;
    }
    const pauses = DLS.addPause(S.offset, S.pauses, h.t, v.currentTime - h.t);
    setTiming(S.offset, pauses, 'Pause fixed: the lyrics wait ' + Math.round(waited) + ' s here' + (S.settings.rememberTiming ? ', saved for this video' : ''));
  }

  function syncLine(i) {
    const v = getVideo();
    const l = S.lines[i];
    if (!v || !l || l.t == null || S.kind !== 'synced') return;
    S.hold = null;
    const r = DLS.syncTiming(S.offset, S.pauses, S.lines, i, v.currentTime);
    if (!r) return;
    setTiming(r.offset, r.pauses, r.whole
      ? 'Synced: this line starts now (' + DLS.formatOffset(r.offset).toLowerCase() + ')'
      : 'Synced from this line on. Earlier lines keep their timing.');
  }

  function seekToLine(i) {
    const l = S.lines[i];
    if (!l || l.t == null) return;
    if (S.hold) { S.hold = null; pushStatus(); }
    seekVideo(DLS.videoTimeAt(l.t, S.offset, S.pauses) + 0.02);
  }

  function isTyping(e) {
    const el = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!el || !el.tagName) return false;
    return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  }

  function onKey(e) {
    const pauseKey = e.code === 'Backslash' || e.code === 'IntlBackslash' || e.key === '\\';
    if (e.code !== 'BracketLeft' && e.code !== 'BracketRight' && !pauseKey) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.kind !== 'synced' || !S.lines.length || !S.settings.enabled || isTyping(e)) return;
    if (pauseKey) {
      if (!e.repeat) toggleHold();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const step = e.shiftKey ? 2 : 0.25;
    nudge(e.code === 'BracketRight' ? step : -step);
    e.preventDefault();
    e.stopPropagation();
  }

  // ---------------------------------------------------------------------------
  // Popup (messages) and lyrics panel (port)
  // ---------------------------------------------------------------------------
  function status() {
    return {
      ok: true,
      site: SITE,
      onWatch: !!S.videoId,
      videoId: S.videoId,
      enabled: !!S.settings.enabled,
      phase: S.phase,
      message: S.message,
      kind: S.kind,
      detected: S.detected ? { title: S.detected.title, author: S.detected.author } : null,
      guess: S.guess,
      lyrics: S.lyrics,
      manual: S.manualId != null,
      confidence: S.confidence,
      offset: S.offset,
      pauses: S.pauses,
      holding: !!S.hold,
      canUndo: S.undo.length > 0,
      timingFrom: S.timingFrom,
      remember: !!S.settings.rememberTiming,
      durDiff: S.durDiff,
      translation: S.translation,
      trEngine: S.trEngine,
      trLang: S.trLang,
      trNote: S.trNote,
      upgrading: S.upgrading,
      lineCount: S.lines.length,
      musicWhy: S.musicWhy,
      idx: S.rawIdx
    };
  }
  function panelLines() { return S.lines.map((l) => ({ t: l.t, text: l.text, tr: l.tr, ro: l.ro })); }
  function snapshot() { return { type: 'snapshot', status: status(), lines: panelLines(), idx: S.rawIdx }; }

  const ports = new Set();
  function broadcast(msg) {
    for (const p of ports) {
      try { p.postMessage(msg); } catch (e) { ports.delete(p); }
    }
  }
  function pushStatus() { if (ports.size) broadcast({ type: 'status', status: status() }); }
  function pushLines() { if (ports.size) broadcast({ type: 'lines', lines: panelLines(), status: status() }); }

  function handleCommand(msg) {
    switch (msg && msg.type) {
      case 'status': return status();
      case 'snapshot': return snapshot();
      case 'nudge': if (S.kind === 'synced') nudge(msg.delta); return status();
      case 'setOffset': if (S.kind === 'synced') setOffset(msg.value); return status();
      case 'resetOffset': resetTiming(); return status();
      case 'hold': if (S.kind === 'synced') toggleHold(); return status();
      case 'undoTiming': undoTiming(); return status();
      case 'removePause': removePause(Number(msg.i)); return status();
      case 'syncLine': syncLine(Number(msg.i)); return status();
      case 'seek': seekToLine(Number(msg.i)); return status();
      case 'useLyrics':
        if (S.videoId && msg.id != null) saveVideoPrefs(S.videoId, { manualId: msg.id }).then(() => restart(true));
        return { ok: true };
      case 'autoMatch':
        if (S.videoId) saveVideoPrefs(S.videoId, { manualId: null, autoId: null }).then(() => restart(true));
        return { ok: true };
      case 'findAnyway':
        if (S.videoId) restart(true);
        return { ok: true };
      case 'retry':
        if (S.videoId) restart(false);
        return { ok: true };
      case 'retranslate':
        if (S.lines.length) retranslate();
        return status();
      default:
        return null;
    }
  }

  /** Asks the page bridge to use the browser's built-in offline translator. */
  let deviceSeq = 0;
  function deviceTranslate(texts, to) {
    return new Promise((resolve) => {
      const id = 'd' + (++deviceSeq) + Date.now();
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        document.removeEventListener('dl2:device-result', onRes);
        resolve(val);
      };
      const onRes = (e) => {
        let r = null;
        try { r = JSON.parse(e.detail); } catch (err) { return; }
        if (r && r.id === id) finish(r);
      };
      document.addEventListener('dl2:device-result', onRes);
      document.dispatchEvent(new CustomEvent('dl2:device-translate', { detail: JSON.stringify({ id, texts, to }) }));
      setTimeout(() => finish({ error: bridgeSeen ? 'took too long' : 'not ready on this page' }), 80000);
    });
  }

  function onRuntimeMessage(msg, sender, sendResponse) {
    if (msg && msg.type === 'deviceTranslate') {
      deviceTranslate(msg.texts || [], msg.to).then(sendResponse);
      return true; // answer comes later
    }
    const r = handleCommand(msg);
    if (r !== null && r !== undefined) sendResponse(r);
    return false;
  }

  function onConnect(port) {
    if (port.name !== 'dl2-panel') return;
    ports.add(port);
    port.onMessage.addListener((msg) => {
      const r = handleCommand(msg);
      if (r && msg && msg.type !== 'snapshot') { try { port.postMessage({ type: 'status', status: status() }); } catch (e) { /* closed */ } }
      if (msg && msg.type === 'snapshot') { try { port.postMessage(snapshot()); } catch (e) { /* closed */ } }
    });
    port.onDisconnect.addListener(() => { void chrome.runtime.lastError; ports.delete(port); });
    try { port.postMessage(snapshot()); } catch (e) { ports.delete(port); }
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  function onStorageChanged(changes, area) {
    if (dead) return;
    if (area === 'local') {
      if ('claudeKey' in changes && S.settings.engine === 'claude' && S.lines.length) retranslate();
      return;
    }
    if (area !== 'sync') return;
    const before = { ...S.settings };
    for (const [k, c] of Object.entries(changes)) {
      if (k in DLS.DEFAULTS) S.settings[k] = c.newValue === undefined ? DLS.DEFAULTS[k] : c.newValue;
    }
    applySettings();
    S.renderVersion++;
    startTicking(); // draws at once, even while paused
    pushStatus();

    if (before.enabled !== S.settings.enabled) {
      toast(S.settings.enabled ? 'Lyrics on' : 'Lyrics off', 1500);
      if (S.settings.enabled && S.videoId && S.phase === 'idle') load(false);
      else if (S.settings.enabled) checkNav();
    }
    if (before.showTranslation !== S.settings.showTranslation) {
      toast(S.settings.showTranslation ? 'Translation on' : 'Translation off', 1500);
    }
    const trChanged = ['targetLang', 'altLang', 'script', 'engine', 'claudeModel'].some((k) => before[k] !== S.settings[k]);
    const trTurnedOn = S.settings.showTranslation && !before.showTranslation && S.translation !== 'ready';
    if (S.lines.length && (trChanged || trTurnedOn)) retranslate();
    if (before.autoSearch !== S.settings.autoSearch && S.settings.autoSearch === 'all' && S.phase === 'notmusic') restart(false);
  }

  // ---------------------------------------------------------------------------
  // Start and stop
  // ---------------------------------------------------------------------------
  function teardown() {
    if (dead) return;
    dead = true;
    stopTicking();
    clearTimeout(toastTimer);
    for (const f of cleanups.splice(0)) { try { f(); } catch (e) { /* ignore */ } }
    if (resizeObs) resizeObs.disconnect();
    if (timedVideo) for (const [t, f] of VIDEO_EVENTS) timedVideo.removeEventListener(t, f);
    for (const p of ports) { try { p.disconnect(); } catch (e) { /* ignore */ } }
    ports.clear();
    if (overlay) overlay.remove();
    const p = findPlayer();
    if (p) p.classList.remove('dl2-hide-cc');
    if (host && hostPatched) host.style.position = '';
  }

  async function init() {
    try {
      S.settings = { ...DLS.DEFAULTS, ...(await chrome.storage.sync.get(DLS.DEFAULTS)) };
    } catch (e) { /* keep defaults */ }
    if (dead) return;
    on(document, 'dl2:shutdown', teardown);
    listen(chrome.storage.onChanged, onStorageChanged);
    listen(chrome.runtime.onMessage, onRuntimeMessage);
    listen(chrome.runtime.onConnect, onConnect);
    on(document, 'yt-navigate-finish', () => { checkNav(); });
    on(window, 'popstate', () => setTimeout(checkNav, 50));
    on(document, 'keydown', onKey, true);
    every(1000, () => {
      checkNav();
      // Keeps the lyrics attached when YouTube rebuilds its player (theatre mode, mini player).
      if (!dead && S.videoId) { if (needsTicking()) { getVideo(); startTicking(); } else if (overlay) render(); }
    });
    every(3000, () => { if (!alive()) teardown(); });
    checkNav();
  }

  init();
})();
