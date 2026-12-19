/* Dual Lyrics for YouTube - the popup that opens from the toolbar icon. */
(() => {
  'use strict';
  const DLS = window.DLS;
  const { $ } = window.UI;
  const UI = window.UI;

  let tab = null;
  let st = null;
  let typed = false;
  let openedFind = false;

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  async function initSettings() {
    const s = await UI.settings();
    UI.fillLanguages($('targetLang'), s.targetLang);
    $('enabled').checked = !!s.enabled;
    $('showTranslation').checked = !!s.showTranslation;
    $('fontScale').value = s.fontScale;
    $('fontScaleVal').textContent = s.fontScale + '%';
    $('position').value = s.position;

    $('enabled').addEventListener('change', (e) => UI.save({ enabled: e.target.checked }));
    $('targetLang').addEventListener('change', (e) => UI.setTargetLang(e.target.value));
    $('showTranslation').addEventListener('change', (e) => UI.save({ showTranslation: e.target.checked }));
    $('position').addEventListener('change', (e) => UI.save({ position: e.target.value }));
    $('fontScale').addEventListener('input', (e) => {
      $('fontScaleVal').textContent = e.target.value + '%';
      UI.saveSoon({ fontScale: Number(e.target.value) });
    });
    $('fontScale').addEventListener('change', (e) => UI.saveNow({ fontScale: Number(e.target.value) }));

    // Keep the controls in step with shortcuts, dragging and the settings page.
    chrome.storage.onChanged.addListener((c, area) => {
      if (area !== 'sync') return;
      if (c.enabled) $('enabled').checked = !!c.enabled.newValue;
      if (c.showTranslation) $('showTranslation').checked = !!c.showTranslation.newValue;
      if (c.position) $('position').value = c.position.newValue || 'bottom';
      if (c.targetLang) $('targetLang').value = c.targetLang.newValue || DLS.DEFAULTS.targetLang;
    });
  }

  // ---------------------------------------------------------------------------
  // The YouTube tab
  // ---------------------------------------------------------------------------
  let accessOk = true;
  async function refresh() {
    st = tab ? await UI.askTab(tab.id, { type: 'status' }) : null;
    if (!st && tab && UI.isYouTube(tab.url)) accessOk = await UI.hasSiteAccess();
    render();
  }

  function render() {
    const np = UI.nowPlaying(st);
    $('song').textContent = np.song || (st && st.onWatch ? 'Reading the video…' : 'Nothing playing');
    $('artist').textContent = np.artist || '';
    const d = UI.describe(st, tab && tab.url);
    $('state').textContent = d.text;
    $('state').classList.toggle('warn', d.tone === 'warn');
    // Firefox and Safari let people turn off a site for an extension.
    const blocked = !st && !accessOk;
    $('allowAccess').hidden = !blocked;
    if (blocked) {
      $('state').textContent = 'Dual Lyrics needs your permission to work on YouTube and to fetch lyrics.';
      $('state').classList.add('warn');
    }

    $('findAnyway').hidden = !(st && st.enabled && st.phase === 'notmusic');
    $('retry').hidden = !(st && st.enabled && st.phase === 'error');
    $('retryTr').hidden = !(st && st.enabled && st.phase === 'ready' && st.translation === 'failed');

    const synced = !!(st && st.enabled && st.phase === 'ready' && st.kind === 'synced');
    $('timing').hidden = !synced;
    if (st) $('offset').textContent = UI.timingLabel(st);
    const holding = !!(st && st.holding);
    $('holdBtn').textContent = holding ? 'Singing is back' : 'Pause lyrics';
    $('holdBtn').classList.toggle('primary', holding);
    $('holdBtn').setAttribute('aria-pressed', String(holding));
    $('undoTiming').hidden = !(st && st.canUndo);
    const tn = UI.timingNote(st);
    $('timingNote').hidden = !tn;
    $('timingNote').textContent = tn;
    const hint = UI.introHint(st);
    $('introHint').hidden = !hint;
    if (hint) {
      $('introText').textContent = hint.text;
      $('introBtn').textContent = hint.button;
      $('introBtn').dataset.value = String(hint.value);
    }

    const canFind = !!(st && st.onWatch && st.enabled && st.phase !== 'waiting' && st.phase !== 'idle');
    $('find').hidden = !canFind;
    if (canFind && st.phase === 'notfound' && !openedFind) { $('find').open = true; openedFind = true; }
    $('autoMatch').hidden = !(st && st.manual);
    if (!typed && document.activeElement !== $('q')) {
      const prefill = st && st.lyrics ? st.lyrics.artistName + ' ' + st.lyrics.trackName : (st && st.guess) || '';
      if (prefill && !$('q').value) $('q').value = prefill;
    }
  }

  async function command(msg) {
    if (!tab) return;
    const r = await UI.askTab(tab.id, msg);
    if (r && r.ok && 'phase' in r) { st = r; render(); } else setTimeout(refresh, 400);
  }

  document.querySelectorAll('[data-delta]').forEach((b) => {
    b.addEventListener('click', () => command({ type: 'nudge', delta: Number(b.dataset.delta) }));
  });
  $('resetOffset').addEventListener('click', () => command({ type: 'resetOffset' }));
  $('holdBtn').addEventListener('click', () => command({ type: 'hold' }));
  $('undoTiming').addEventListener('click', () => command({ type: 'undoTiming' }));
  $('introBtn').addEventListener('click', (e) => command({ type: 'setOffset', value: Number(e.currentTarget.dataset.value) }));
  $('findAnyway').addEventListener('click', () => command({ type: 'findAnyway' }));
  $('retry').addEventListener('click', () => command({ type: 'retry' }));
  $('retryTr').addEventListener('click', () => command({ type: 'retranslate' }));
  $('autoMatch').addEventListener('click', () => {
    $('results').textContent = '';
    $('searchMsg').textContent = '';
    command({ type: 'autoMatch' });
  });

  $('openPanel').addEventListener('click', () => {
    UI.openPanel(tab).then(
      () => window.close(),
      () => { $('state').textContent = 'Could not open the lyrics panel here.'; }
    );
  });
  $('allowAccess').addEventListener('click', () => {
    UI.requestSiteAccess().then((ok) => {
      $('allowAccess').hidden = !!ok;
      if (ok) $('state').textContent = 'Thanks. Refresh this YouTube tab once so Dual Lyrics can start here.';
    });
  });
  $('openOptions').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
  $('copyDetails').addEventListener('click', async () => {
    const details = {
      version: DLS.VERSION,
      browser: navigator.userAgent,
      url: tab && tab.url,
      status: st,
      settings: await UI.settings()
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(details, null, 2));
      $('copyDetails').textContent = 'Copied';
    } catch (e) {
      $('copyDetails').textContent = 'Could not copy';
    }
    setTimeout(() => { $('copyDetails').textContent = 'Copy details'; }, 2000);
  });

  // ---------------------------------------------------------------------------
  // Searching by name
  // ---------------------------------------------------------------------------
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
      ? 'Pick the right version. Timed ones show on the video.'
      : 'Nothing found. Try fewer words, for example just the song name.';
    UI.renderResults(list, results, st && st.lyrics ? st.lyrics.id : null, async (r) => {
      list.textContent = '';
      msg.textContent = 'Loading ' + r.trackName + '…';
      await UI.askTab(tab && tab.id, { type: 'useLyrics', id: r.id });
      setTimeout(refresh, 700);
    });
  });

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------
  (async () => {
    await initSettings();
    tab = await UI.targetTab();
    await refresh();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('loading')));
    setInterval(refresh, 1000);
  })();
})();
