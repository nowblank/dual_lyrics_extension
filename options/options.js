/* Dual Lyrics for YouTube - settings page. */
(() => {
  'use strict';
  const DLS = window.DLS;
  const UI = window.UI;
  const { $, el } = UI;

  let s = { ...DLS.DEFAULTS };

  const SAMPLES = {
    hi: ['हर खिड़की में एक अलग गीत है', 'Har khidki mein ek alag geet hai'],
    es: ['Cada ventana guarda una canción distinta', ''],
    fr: ['Chaque fenêtre garde une chanson différente', ''],
    de: ['Jedes Fenster birgt ein anderes Lied', '']
  };

  // ---------------------------------------------------------------------------
  // Welcome note after installing or updating
  // ---------------------------------------------------------------------------
  const welcome = new URLSearchParams(location.search).get('welcome');
  if (welcome === 'install') {
    $('welcomeTitle').textContent = 'Dual Lyrics is ready';
    $('welcomeText').textContent = 'Play a song on YouTube or YouTube Music. The lyrics appear on the video, with the translation under each line. Everything below is optional.';
    $('welcome').hidden = false;
  } else if (welcome === 'update') {
    $('welcomeTitle').textContent = 'New in Dual Lyrics ' + DLS.VERSION.split('.').slice(0, 2).join('.');
    $('welcomeText').textContent = 'Better song matching for film songs and K-pop titles, more reliable free translation, smoother lyrics that use less battery, and a "Try again" button when a translation fails. If lyrics don\'t appear in a YouTube tab that was already open, refresh it once.';
    $('welcome').hidden = false;
  }
  $('version').textContent = DLS.VERSION;

  // ---------------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------------
  function bind() {
    UI.fillLanguages($('targetLang'), s.targetLang);
    UI.fillLanguages($('altLang'), s.altLang);
    for (const [id, name] of DLS.CLAUDE_MODELS) $('claudeModel').append(el('option', { value: id, text: name }));

    document.querySelectorAll('[data-key]').forEach((input) => {
      const key = input.dataset.key;
      if (input.type === 'checkbox') {
        input.checked = !!s[key];
        input.addEventListener('change', () => change({ [key]: input.checked }));
      } else if (input.type === 'range' || input.type === 'color') {
        input.value = s[key];
        const read = () => (input.type === 'range' ? Number(input.value) : input.value);
        input.addEventListener('input', () => change({ [key]: read() }, true));
        input.addEventListener('change', () => { s[key] = read(); UI.saveNow({ [key]: read() }); });
      } else if (key === 'targetLang') {
        input.value = s[key];
        input.addEventListener('change', async () => {
          const patch = await UI.setTargetLang(input.value);
          Object.assign(s, patch);
          if (patch.altLang) $('altLang').value = patch.altLang;
          refreshView();
        });
      } else {
        input.value = s[key];
        input.addEventListener('change', () => change({ [key]: input.value }));
      }
    });
    for (const name of ['position', 'boxStyle', 'script', 'engine', 'autoSearch']) {
      document.querySelectorAll('input[name="' + name + '"]').forEach((r) => {
        r.checked = r.value === s[name];
        r.addEventListener('change', () => { if (r.checked) change({ [name]: r.value }); });
      });
    }
    $('resetColors').addEventListener('click', () => {
      const patch = { colorOrig: DLS.DEFAULTS.colorOrig, colorTrans: DLS.DEFAULTS.colorTrans, colorRoman: DLS.DEFAULTS.colorRoman };
      for (const [k, v] of Object.entries(patch)) document.querySelector('[data-key="' + k + '"]').value = v;
      change(patch);
    });
  }

  function change(patch, soon) {
    Object.assign(s, patch);
    if (soon) UI.saveSoon(patch); else UI.save(patch);
    refreshView();
  }

  /** Keeps labels, hidden sections and the preview in step with the settings. */
  function refreshView() {
    const name = DLS.langName(s.targetLang);
    document.querySelectorAll('.lang-name').forEach((n) => { n.textContent = name; });
    $('fontScaleVal').textContent = s.fontScale + '%';
    $('boxOpacityVal').textContent = s.boxOpacity + '%';
    $('opacityItem').hidden = s.boxStyle === 'outline';
    const nonLatin = DLS.isNonLatin(s.targetLang);
    $('scriptNote').hidden = nonLatin;
    document.querySelectorAll('input[name="script"]').forEach((r) => { r.disabled = !nonLatin; });
    const sample = SAMPLES[s.targetLang];
    $('sNative').textContent = sample && sample[0] ? '(' + sample[0] + ')' : '';
    $('sLatin').textContent = sample && sample[1] ? '(' + sample[1] + ')' : '';
    $('claudeBox').hidden = s.engine !== 'claude';
    $('altLang').closest('.item').hidden = false;
    renderPreview();
  }

  // ---------------------------------------------------------------------------
  // Preview (uses the same styles as the lyrics on YouTube)
  // ---------------------------------------------------------------------------
  function renderPreview() {
    const pv = $('pv');
    const st = pv.style;
    st.setProperty('--dl2-scale', String(s.fontScale / 100));
    st.setProperty('--dl2-c1', DLS.isHexColor(s.colorOrig) ? s.colorOrig : DLS.DEFAULTS.colorOrig);
    st.setProperty('--dl2-c2', DLS.isHexColor(s.colorTrans) ? s.colorTrans : DLS.DEFAULTS.colorTrans);
    st.setProperty('--dl2-c3', DLS.isHexColor(s.colorRoman) ? s.colorRoman : DLS.DEFAULTS.colorRoman);
    st.setProperty('--dl2-bg', 'rgba(8, 10, 22, ' + s.boxOpacity / 100 + ')');
    st.setProperty('--dl2-x', s.posX + '%');
    st.setProperty('--dl2-y', s.posY + '%');
    const pos = s.position === 'top' || s.position === 'custom' ? s.position : 'bottom';
    for (const p of ['top', 'bottom', 'custom']) pv.classList.toggle('dl2-pos-' + p, p === pos);
    pv.classList.toggle('dl2-style-outline', s.boxStyle === 'outline');
    pv.classList.toggle('dl2-style-box', s.boxStyle !== 'outline');

    const nonLatin = DLS.isNonLatin(s.targetLang);
    const sample = SAMPLES[s.targetLang];
    const line = {
      text: 'Every window holds a different song',
      tr: sample ? sample[0] : 'The ' + DLS.langName(s.targetLang) + ' translation appears here',
      ro: sample && sample[1] ? sample[1] : (nonLatin ? 'The same line in English letters' : '')
    };
    const parts = DLS.lineParts(line, s, nonLatin);
    fill($('pvOrig'), parts.orig);
    fill($('pvTrans'), parts.trans);
    fill($('pvRoman'), parts.roman);
  }
  function fill(node, text) {
    node.textContent = text;
    node.classList.toggle('dl2-empty', !text);
  }
  function sizePreview() {
    const w = $('stage').clientWidth || 400;
    $('pv').style.setProperty('--dl2-base', Math.max(13, Math.min(46, w * 0.027)).toFixed(1) + 'px');
  }
  new ResizeObserver(sizePreview).observe($('stage'));

  // ---------------------------------------------------------------------------
  // Claude key
  // ---------------------------------------------------------------------------
  async function initKey() {
    const { claudeKey } = await chrome.storage.local.get('claudeKey');
    $('claudeKey').value = claudeKey || '';
    const saveKey = UI.debounce(() => chrome.storage.local.set({ claudeKey: $('claudeKey').value.trim() }), 400);
    $('claudeKey').addEventListener('input', () => {
      setKeyStatus('', '');
      saveKey();
    });
    $('showKey').addEventListener('click', () => {
      const shown = $('claudeKey').type === 'text';
      $('claudeKey').type = shown ? 'password' : 'text';
      $('showKey').textContent = shown ? 'Show' : 'Hide';
    });
    $('testKey').addEventListener('click', async () => {
      const key = $('claudeKey').value.trim();
      await chrome.storage.local.set({ claudeKey: key });
      setKeyStatus('Testing…', '');
      let r;
      try { r = await chrome.runtime.sendMessage({ type: 'testClaude', key, model: s.claudeModel }); } catch (e) { r = { error: e.message }; }
      if (r && r.ok) setKeyStatus('The key works with ' + (DLS.CLAUDE_MODELS.find((m) => m[0] === s.claudeModel) || [, s.claudeModel])[1] + '.', 'ok');
      else setKeyStatus((r && r.error) || 'No reply.', 'warn');
    });
  }
  function setKeyStatus(text, tone) {
    $('keyStatus').textContent = text;
    $('keyStatus').className = 'note' + (tone ? ' ' + tone : '');
  }

  // ---------------------------------------------------------------------------
  // Shortcuts and saved data
  // ---------------------------------------------------------------------------
  async function initShortcuts() {
    try {
      const cmds = await chrome.commands.getAll();
      for (const c of cmds) {
        if (!c.description) continue;
        const keys = c.shortcut ? c.shortcut.split('+').map((k) => el('kbd', { text: k })) : [el('span', { class: 'note', text: 'Not set' })];
        const cell = el('td');
        keys.forEach((k, i) => { if (i) cell.append(' + '); cell.append(k); });
        $('keysBody').append(el('tr', null, cell, el('td', { text: c.description })));
      }
    } catch (e) { /* not available */ }
    $('keysNote').textContent = UI.shortcutsHint();
    const kind = UI.browserKind();
    if (kind === 'safari') { $('changeKeys').hidden = true; $('keysNote').hidden = false; }
    $('changeKeys').addEventListener('click', async () => {
      try {
        if (kind === 'firefox') {
          // Firefox 137 and later can open its shortcuts page directly.
          if (chrome.commands && typeof chrome.commands.openShortcutSettings === 'function') await chrome.commands.openShortcutSettings();
          else throw new Error('older Firefox');
        } else {
          await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); // Edge, Brave and Opera understand this too
        }
      } catch (e) {
        $('keysNote').hidden = false;
      }
    });
  }

  async function showStorage() {
    let r;
    try { r = await chrome.runtime.sendMessage({ type: 'storageInfo' }); } catch (e) { r = null; }
    if (!r || r.error) { $('storageText').textContent = 'Could not read the saved data.'; return; }
    const mb = r.bytes / (1024 * 1024);
    $('storageText').textContent = r.songs + (r.songs === 1 ? ' song' : ' songs') + ' and ' + r.translations +
      (r.translations === 1 ? ' translation' : ' translations') + ' are saved on this computer (' +
      (mb < 0.1 ? 'under 0.1' : mb.toFixed(1)) + ' MB).';
  }
  // ---------------------------------------------------------------------------
  // Timing fixes: count, backup file, restore, forget
  // ---------------------------------------------------------------------------
  async function readTimings() {
    const all = await chrome.storage.local.get(null);
    const videos = {}, songs = {};
    for (const [k, v] of Object.entries(all)) {
      if (k.startsWith('v:') && v && typeof v.offset === 'number') {
        videos[k.slice(2)] = { offset: v.offset, offsetFor: v.offsetFor ?? null };
        if (Array.isArray(v.pauses) && v.pauses.length) videos[k.slice(2)].pauses = v.pauses;
      } else if (k.startsWith('t:') && v && typeof v.offset === 'number') {
        songs[k.slice(2)] = { offset: v.offset };
        if (Array.isArray(v.pauses) && v.pauses.length) songs[k.slice(2)].pauses = v.pauses;
      }
    }
    return { videos, songs };
  }
  function timingMsg(text, tone) {
    $('timingMsg').textContent = text;
    $('timingMsg').className = 'note' + (tone ? ' ' + tone : '');
  }
  async function showTimings() {
    const { videos } = await readTimings();
    const n = Object.values(videos).filter((v) => v.offset !== 0 || v.pauses).length;
    $('timingText').textContent = n ? n + (n === 1 ? ' video has' : ' videos have') + ' a saved timing fix.' : 'No timing fixes saved yet.';
  }

  $('exportTiming').addEventListener('click', async () => {
    const data = { app: 'Dual Lyrics for YouTube', kind: 'timing-backup', version: DLS.VERSION, saved: new Date().toISOString(), ...(await readTimings()) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    const a = el('a', { href: url, download: 'dual-lyrics-timing-' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    timingMsg('Backup file saved to your Downloads folder.', 'ok');
  });

  $('importTiming').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async () => {
    const file = $('importFile').files[0];
    $('importFile').value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { data = null; }
    if (!data || data.kind !== 'timing-backup' || typeof data.videos !== 'object') {
      timingMsg("That file isn't a Dual Lyrics timing backup.", 'warn');
      return;
    }
    const num = (x) => typeof x === 'number' && isFinite(x) && Math.abs(x) < 3600;
    const keys = Object.keys(data.videos || {}).filter((id) => /^[\w-]{6,20}$/.test(id) && num(data.videos[id].offset));
    const current = await chrome.storage.local.get(keys.map((id) => 'v:' + id));
    const patch = {};
    // Pause fixes (2.5 and later); backups from older versions simply have none.
    const pausesOf = (rec, offset) => DLS.packPauses(DLS.cleanPauses(rec && rec.pauses, offset));
    for (const id of keys) {
      const { pauses: oldPauses, ...cur } = current['v:' + id] || {};
      patch['v:' + id] = { ...cur, offset: data.videos[id].offset, offsetFor: data.videos[id].offsetFor ?? null };
      if (patch['v:' + id].offsetFor === null) delete patch['v:' + id].offsetFor;
      const pauses = pausesOf(data.videos[id], data.videos[id].offset);
      if (pauses.length) patch['v:' + id].pauses = pauses;
    }
    let songs = 0;
    for (const [key, v] of Object.entries(data.songs || {})) {
      if (/^\d+:\d+$/.test(key) && v && num(v.offset)) {
        patch['t:' + key] = { offset: v.offset, at: Date.now() };
        const pauses = pausesOf(v, v.offset);
        if (pauses.length) patch['t:' + key].pauses = pauses;
        songs++;
      }
    }
    await chrome.storage.local.set(patch);
    timingMsg('Restored timing for ' + keys.length + (keys.length === 1 ? ' video' : ' videos') + '.', 'ok');
    showTimings();
  });

  let confirmForget = false;
  $('forgetTiming').addEventListener('click', async () => {
    if (!confirmForget) {
      confirmForget = true;
      $('forgetTiming').textContent = 'Click again to forget them';
      setTimeout(() => { confirmForget = false; $('forgetTiming').textContent = 'Forget all timing fixes'; }, 4000);
      return;
    }
    confirmForget = false;
    $('forgetTiming').textContent = 'Forget all timing fixes';
    const all = await chrome.storage.local.get(null);
    const patch = {}, remove = [];
    for (const [k, v] of Object.entries(all)) {
      if (k.startsWith('t:')) remove.push(k);
      else if (k.startsWith('v:') && v && 'offset' in v) {
        const { offset, offsetFor, pauses, ...rest } = v;
        if (Object.keys(rest).length) patch[k] = rest; else remove.push(k);
      }
    }
    if (remove.length) await chrome.storage.local.remove(remove);
    if (Object.keys(patch).length) await chrome.storage.local.set(patch);
    timingMsg('Timing fixes forgotten.', 'ok');
    showTimings();
  });

  // ---------------------------------------------------------------------------
  // Check translation services
  // ---------------------------------------------------------------------------
  const SAMPLE_LINE = 'Every window holds a different song';
  function checkRow(name) {
    const li = el('li', null, el('b', { text: name }), el('span', { class: 'note', text: 'Checking…' }));
    $('trChecks').append(li);
    return {
      set(text, tone) { const n = li.querySelector('span'); n.textContent = text; n.className = 'note' + (tone ? ' ' + tone : ''); },
      button(label, fn) { const b = el('button', { type: 'button', text: label, onclick: () => fn(b) }); li.append(b); return b; }
    };
  }

  /** Language pairs worth downloading: English songs into the second language, and songs in it into the fallback. */
  function offlinePairs() {
    const pairs = [['en', s.targetLang]];
    if (!DLS.sameLang(s.targetLang, s.altLang)) pairs.push([s.targetLang, s.altLang]);
    return pairs.filter(([a, b]) => !DLS.sameLang(a, b));
  }

  async function checkOffline(row) {
    if (typeof Translator === 'undefined' || typeof LanguageDetector === 'undefined') {
      row.set(UI.browserName() + ' has no built-in offline translator. Google and Bing are used. (Edge and Chrome have one.)', '');
      return;
    }
    const states = [await LanguageDetector.availability()];
    for (const [a, b] of offlinePairs()) states.push(await Translator.availability({ sourceLanguage: a, targetLanguage: b }));
    if (states.every((x) => x === 'available')) {
      try {
        const t = await Translator.create({ sourceLanguage: 'en', targetLanguage: s.targetLang });
        const text = await t.translate(SAMPLE_LINE);
        try { t.destroy(); } catch (e) { /* ignore */ }
        row.set('Ready. Used when Google and Bing can\'t answer. "' + text + '"', 'ok');
      } catch (e) {
        row.set('Ready.', 'ok');
      }
      return;
    }
    if (states.includes('unavailable')) {
      row.set(UI.browserName() + " can't translate between these languages offline. Google and Bing are used.", '');
      return;
    }
    row.set('Needs a one-time download by ' + UI.browserName() + ', then it works without the internet.', '');
    row.button('Download now', async (b) => {
      b.disabled = true;
      const progress = (label) => ({ monitor(m) { m.addEventListener('downloadprogress', (e) => row.set(label + ' ' + Math.round((e.loaded || 0) * 100) + '%', '')); } });
      try {
        const d = await LanguageDetector.create(progress('Downloading language detection'));
        try { d.destroy(); } catch (e) { /* ignore */ }
        for (const [a, c] of offlinePairs()) {
          const t = await Translator.create({ sourceLanguage: a, targetLanguage: c, ...progress('Downloading ' + DLS.langName(a) + ' to ' + DLS.langName(c)) });
          try { t.destroy(); } catch (e) { /* ignore */ }
        }
        b.remove();
        checkOffline(row);
      } catch (e) {
        b.disabled = false;
        row.set('Download failed: ' + e.message, 'warn');
      }
    });
  }

  $('checkTr').addEventListener('click', async () => {
    $('trChecks').textContent = '';
    $('checkTr').disabled = true;
    const online = { Google: checkRow('Google'), Bing: checkRow('Bing') };
    const offline = checkRow(UI.browserName() + "'s offline translator");
    try { await checkOffline(offline); } catch (e) { offline.set('Could not check: ' + e.message, 'warn'); }
    let r;
    try { r = await chrome.runtime.sendMessage({ type: 'testTranslation', to: s.targetLang }); } catch (e) { r = { error: e.message }; }
    for (const x of (r && r.results) || []) {
      if (x.ok) online[x.name].set('Working. "' + x.text + '"' + (x.roman ? ' (' + x.roman + ')' : ''), 'ok');
      else online[x.name].set('Not working right now: ' + x.error, 'warn');
    }
    if (!r || r.error) Object.values(online).forEach((row) => row.set('Could not check: ' + ((r && r.error) || 'no reply'), 'warn'));
    $('checkTr').disabled = false;
  });

  let confirmClear = false;
  $('clearCache').addEventListener('click', async () => {
    if (!confirmClear) {
      confirmClear = true;
      $('clearCache').textContent = 'Click again to clear';
      setTimeout(() => { confirmClear = false; $('clearCache').textContent = 'Clear saved lyrics and translations'; }, 4000);
      return;
    }
    confirmClear = false;
    $('clearCache').textContent = 'Clear saved lyrics and translations';
    await chrome.runtime.sendMessage({ type: 'clearCache' });
    showStorage();
  });

  // Changes made elsewhere (popup, dragging on the video, shortcuts).
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const [k, c] of Object.entries(changes)) {
      if (!(k in DLS.DEFAULTS)) continue;
      s[k] = c.newValue === undefined ? DLS.DEFAULTS[k] : c.newValue;
      const input = document.querySelector('[data-key="' + k + '"]');
      if (input && document.activeElement !== input) {
        if (input.type === 'checkbox') input.checked = !!s[k]; else input.value = s[k];
      }
      document.querySelectorAll('input[name="' + k + '"]').forEach((r) => { r.checked = r.value === s[k]; });
    }
    refreshView();
  });

  // Firefox and Safari can leave sites switched off for an extension.
  async function checkAccess() { $('access').hidden = await UI.hasSiteAccess(); }
  $('allowAccess').addEventListener('click', () => { UI.requestSiteAccess().then(checkAccess); });

  (async () => {
    checkAccess();
    s = await UI.settings();
    bind();
    refreshView();
    sizePreview();
    initKey();
    initShortcuts();
    showStorage();
    showTimings();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('loading')));
  })();
})();
