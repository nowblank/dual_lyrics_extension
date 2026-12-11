/*
 * Dual Lyrics for YouTube - runs inside the YouTube page itself, so it can ask
 * YouTube's player what is playing (title, channel, length, category, and the
 * song details YouTube lists under music videos) and can seek the video.
 * The extension's main script talks to it with DOM events.
 */
(() => {
  if (window.__dl2Bridge) return;
  window.__dl2Bridge = true;

  const IS_MUSIC = location.hostname === 'music.youtube.com';
  let lastNav = null;

  // YouTube hands the page data for each new video to this event when you move between videos.
  const onNav = (e) => { if (e && e.detail) lastNav = e.detail; };
  window.addEventListener('yt-navigate-finish', onNav, true);
  document.addEventListener('yt-navigate-finish', onNav, true);

  function player() { return document.getElementById('movie_player'); }

  function text(v) {
    if (!v) return '';
    if (typeof v === 'string') return v;
    if (typeof v.simpleText === 'string') return v.simpleText;
    if (typeof v.content === 'string') return v.content;
    if (Array.isArray(v.runs)) return v.runs.map((r) => (r && r.text) || '').join('');
    return '';
  }

  function videoIdOf(data) {
    try { return data.currentVideoEndpoint.watchEndpoint.videoId; } catch (e) { return ''; }
  }

  /** The "next" page data for this video (it holds the description and its Music section). */
  function watchData(id) {
    const cands = [];
    try { if (lastNav && lastNav.response) cands.push(lastNav.response.response, lastNav.response); } catch (e) { /* ignore */ }
    try { cands.push(window.ytInitialData); } catch (e) { /* ignore */ }
    try {
      const f = document.querySelector('ytd-watch-flexy');
      if (f) cands.push(f.data, f.__data && f.__data.data);
    } catch (e) { /* ignore */ }
    try {
      const pm = document.querySelector('ytd-page-manager');
      const cd = pm && typeof pm.getCurrentData === 'function' ? pm.getCurrentData() : null;
      if (cd) cands.push(cd.response, cd);
    } catch (e) { /* ignore */ }
    try {
      const app = document.querySelector('ytd-app');
      if (app && app.data) cands.push(app.data.response, app.data);
    } catch (e) { /* ignore */ }
    for (const c of cands) if (c && typeof c === 'object' && videoIdOf(c) === id) return c;
    return null;
  }

  function playerResponse(p, id) {
    const ok = (r) => r && r.videoDetails && r.videoDetails.videoId === id;
    try { const r = p && typeof p.getPlayerResponse === 'function' && p.getPlayerResponse(); if (ok(r)) return r; } catch (e) { /* ignore */ }
    try { if (ok(window.ytInitialPlayerResponse)) return window.ytInitialPlayerResponse; } catch (e) { /* ignore */ }
    try { const r = lastNav && lastNav.response && lastNav.response.playerResponse; if (ok(r)) return r; } catch (e) { /* ignore */ }
    return null;
  }

  const MUSIC_HEADER = /music|músic|musiq|musik|musica|संगीत/i;
  function isMusicCardList(h) {
    try { return MUSIC_HEADER.test(text(h.header.richListHeaderRenderer.title)); } catch (e) { return false; }
  }

  /**
   * Song cards from the description's Music section: [{song, artist, album, weak}].
   * "weak" cards could not be confirmed as music (they may be, for example, a game).
   */
  function musicSection(data) {
    const found = [];
    if (!data) return found;
    const stack = [data.engagementPanels, data.contents].filter(Boolean).map((r) => [r, 0, false]);
    let budget = 60000;
    while (stack.length && budget-- > 0) {
      const [node, depth, inMusic] = stack.pop();
      if (!node || typeof node !== 'object' || depth > 40) continue;
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push([node[i], depth + 1, inMusic]);
        continue;
      }
      if (node.carouselLockupRenderer) {
        const c = node.carouselLockupRenderer;
        const item = { song: '', artist: '', album: '', weak: false };
        for (const row of c.infoRows || []) {
          const ir = row && row.infoRowRenderer;
          if (!ir) continue;
          const label = text(ir.title).trim().toLowerCase();
          const value = (text(ir.defaultMetadata) || text(ir.expandedMetadata)).trim();
          if (!value) continue;
          if (/^(song|track|title)/.test(label)) item.song = value;
          else if (/^artist/.test(label)) item.artist = value;
          else if (/^album/.test(label)) item.album = value;
        }
        if (!item.song) {
          const vl = c.videoLockup && (c.videoLockup.compactVideoRenderer || c.videoLockup);
          item.song = text(vl && vl.title).trim();
        }
        if (item.song) found.push(item);
        continue;
      }
      if (node.videoAttributeViewModel) {
        const v = node.videoAttributeViewModel;
        const item = { song: text(v.title).trim(), artist: text(v.subtitle).trim(), album: text(v.secondarySubtitle).trim(), weak: !inMusic };
        if (item.song) found.push(item);
        continue;
      }
      for (const k in node) {
        const val = node[k];
        if (!val || typeof val !== 'object') continue;
        const flag = inMusic || k === 'videoDescriptionMusicSectionRenderer' || (k === 'horizontalCardListRenderer' && isMusicCardList(val));
        stack.push([val, depth + 1, flag]);
      }
    }
    // Confirmed cards first, no duplicates, at most three.
    const seen = new Set();
    return found
      .sort((a, b) => Number(a.weak) - Number(b.weak))
      .filter((m) => {
        const k = (m.song + '|' + m.artist).toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 3);
  }

  function musicSiteInfo(d) {
    const bar = document.querySelector('ytmusic-player-bar');
    const byline = bar && bar.querySelector('.byline');
    const parts = byline ? byline.textContent.split(/\s*•\s*/).map((s) => s.trim()).filter(Boolean) : [];
    const barTitle = bar && bar.querySelector('.title');
    const song = d.title || (barTitle && barTitle.textContent.trim()) || '';
    const artist = parts[0] || d.author || '';
    const album = parts.length >= 3 ? parts[1] : '';
    return song ? [{ song, artist, album, weak: false }] : [];
  }

  document.addEventListener('dl2:get-player-data', () => {
    let out = null;
    try {
      const p = player();
      if (p && typeof p.getVideoData === 'function') {
        const d = p.getVideoData() || {};
        const id = d.video_id || '';
        const pr = id ? playerResponse(p, id) : null;
        const micro = pr && pr.microformat && pr.microformat.playerMicroformatRenderer;
        let music = [];
        try { music = IS_MUSIC ? musicSiteInfo(d) : musicSection(watchData(id)); } catch (e) { music = []; }
        out = {
          videoId: id,
          title: d.title || '',
          author: d.author || '',
          isLive: !!d.isLive,
          ad: !!(p.classList && p.classList.contains('ad-showing')),
          duration: typeof p.getDuration === 'function' ? Number(p.getDuration()) || 0 : 0,
          category: (micro && micro.category) || '',
          music
        };
      }
    } catch (e) {
      out = null;
    }
    document.dispatchEvent(new CustomEvent('dl2:player-data', { detail: JSON.stringify(out) }));
  });

  // The browser's built-in offline translator (Translator and LanguageDetector web
  // APIs, in Edge and Chrome). Firefox and Safari don't have it; Bing is used there.
  const baseCode = (c) => String(c || '').toLowerCase().split('-')[0];
  async function offlineTranslate(texts, to) {
    if (typeof Translator === 'undefined' || typeof LanguageDetector === 'undefined') {
      throw new Error('this browser has no built-in translator');
    }
    const da = await LanguageDetector.availability();
    if (da !== 'available') throw new Error('needs a one-time download (Settings, Check translation services)');
    const detector = await LanguageDetector.create();
    let source = '';
    try {
      const ranked = await detector.detect(texts.join('\n'));
      source = ranked && ranked[0] && ranked[0].confidence > 0.3 ? ranked[0].detectedLanguage : '';
    } finally {
      try { detector.destroy(); } catch (e) { /* ignore */ }
    }
    if (!source || source === 'und') throw new Error('could not tell which language the song is in');
    if (baseCode(source) === baseCode(to)) return { detected: source, out: texts.slice() };
    const ta = await Translator.availability({ sourceLanguage: source, targetLanguage: to });
    if (ta === 'unavailable') throw new Error(source + ' to ' + to + ' is not supported');
    if (ta !== 'available') throw new Error(source + ' to ' + to + ' needs a one-time download (Settings, Check translation services)');
    const tr = await Translator.create({ sourceLanguage: source, targetLanguage: to });
    try {
      const out = [];
      for (const t of texts) out.push(await tr.translate(t));
      return { detected: source, out };
    } finally {
      try { tr.destroy(); } catch (e) { /* ignore */ }
    }
  }

  document.addEventListener('dl2:device-translate', async (e) => {
    let req;
    try { req = JSON.parse(e.detail); } catch (err) { return; }
    let res;
    try { res = await offlineTranslate(req.texts || [], req.to); } catch (err) { res = { error: String((err && err.message) || err) }; }
    document.dispatchEvent(new CustomEvent('dl2:device-result', { detail: JSON.stringify({ id: req.id, ...res }) }));
  });

  document.addEventListener('dl2:seek', (e) => {
    const t = Number(e && e.detail);
    if (!isFinite(t)) return;
    const p = player();
    try {
      if (p && typeof p.seekTo === 'function') { p.seekTo(Math.max(0, t), true); return; }
    } catch (err) { /* fall back to the video element */ }
    const v = document.querySelector('#movie_player video, video');
    if (v) v.currentTime = Math.max(0, t);
  });
})();
