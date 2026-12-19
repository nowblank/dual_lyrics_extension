/*
 * Dual Lyrics for YouTube - shared helpers.
 * Loaded by the YouTube page script, the background worker and the extension pages.
 */
(function (root) {
  'use strict';

  const VERSION = '2.5.0';

  // Settings kept in chrome.storage.sync (the Claude key is kept separately, on this computer only).
  const DEFAULTS = {
    enabled: true,
    autoSearch: 'music',          // 'music' = only videos that look like songs, 'all' = every video
    targetLang: 'hi',
    altLang: 'en',                // used when the song is already in targetLang
    showTranslation: true,
    script: 'native',             // for languages like Hindi: 'native' | 'latin' | 'both'
    engine: 'free',               // 'free' (Microsoft, Google backup) | 'claude'
    claudeModel: 'claude-sonnet-5-5',
    fontScale: 100,
    position: 'bottom',           // 'bottom' | 'top' | 'custom'
    posX: 50,                     // custom position, % of the player (centre of the lyrics)
    posY: 80,
    draggable: true,
    boxStyle: 'box',              // 'box' | 'outline'
    boxOpacity: 72,
    colorOrig: '#ffffff',
    colorTrans: '#ffd65c',
    colorRoman: '#a6e4f2',
    hideYtCaptions: true,
    rememberTiming: true          // save timing fixes and use them next time
  };

  const CLAUDE_MODELS = [
    ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (best quality)'],
    ['claude-haiku-5-5', 'Claude Haiku 5.5 (cheaper and faster)']
  ];

  // [code, English name, own name, written in a non-Latin script, group]
  const LANGUAGES = [
    ['hi', 'Hindi', 'हिन्दी', true, 'india'],
    ['en', 'English', 'English', false, 'india'],
    ['bn', 'Bengali', 'বাংলা', true, 'india'],
    ['mr', 'Marathi', 'मराठी', true, 'india'],
    ['gu', 'Gujarati', 'ગુજરાતી', true, 'india'],
    ['pa', 'Punjabi', 'ਪੰਜਾਬੀ', true, 'india'],
    ['ta', 'Tamil', 'தமிழ்', true, 'india'],
    ['te', 'Telugu', 'తెలుగు', true, 'india'],
    ['kn', 'Kannada', 'ಕನ್ನಡ', true, 'india'],
    ['ml', 'Malayalam', 'മലയാളം', true, 'india'],
    ['or', 'Odia', 'ଓଡ଼ିଆ', true, 'india'],
    ['as', 'Assamese', 'অসমীয়া', true, 'india'],
    ['ur', 'Urdu', 'اردو', true, 'india'],
    ['ne', 'Nepali', 'नेपाली', true, 'india'],
    ['ar', 'Arabic', 'العربية', true, 'world'],
    ['zh', 'Chinese (Simplified)', '中文', true, 'world'],
    ['nl', 'Dutch', 'Nederlands', false, 'world'],
    ['fil', 'Filipino', 'Filipino', false, 'world'],
    ['fr', 'French', 'Français', false, 'world'],
    ['de', 'German', 'Deutsch', false, 'world'],
    ['el', 'Greek', 'Ελληνικά', true, 'world'],
    ['he', 'Hebrew', 'עברית', true, 'world'],
    ['id', 'Indonesian', 'Bahasa Indonesia', false, 'world'],
    ['it', 'Italian', 'Italiano', false, 'world'],
    ['ja', 'Japanese', '日本語', true, 'world'],
    ['ko', 'Korean', '한국어', true, 'world'],
    ['fa', 'Persian', 'فارسی', true, 'world'],
    ['pl', 'Polish', 'Polski', false, 'world'],
    ['pt', 'Portuguese', 'Português', false, 'world'],
    ['ru', 'Russian', 'Русский', true, 'world'],
    ['es', 'Spanish', 'Español', false, 'world'],
    ['sw', 'Swahili', 'Kiswahili', false, 'world'],
    ['sv', 'Swedish', 'Svenska', false, 'world'],
    ['th', 'Thai', 'ไทย', true, 'world'],
    ['tr', 'Turkish', 'Türkçe', false, 'world'],
    ['uk', 'Ukrainian', 'Українська', true, 'world'],
    ['vi', 'Vietnamese', 'Tiếng Việt', false, 'world']
  ];
  const LANG_BY_CODE = new Map(LANGUAGES.map((l) => [l[0], l]));

  // Languages Microsoft's free translator can also write in Latin letters (toScript=Latn).
  const MS_TRANSLIT = new Set(['hi', 'bn', 'mr', 'gu', 'pa', 'ta', 'te', 'kn', 'ml', 'or', 'as', 'ur', 'ne',
    'ar', 'fa', 'zh', 'ja', 'ko', 'ru', 'uk', 'el', 'he', 'th']);

  // Language codes that differ between services.
  const ENGINE_CODES = {
    microsoft: { zh: 'zh-Hans' },
    bing: { zh: 'zh-Hans' },
    google: { zh: 'zh-CN', he: 'iw', fil: 'tl' }
  };
  const CODE_ALIASES = { iw: 'he', tl: 'fil', nb: 'no', 'zh-hans': 'zh', 'zh-cn': 'zh', 'zh-hant': 'zh', 'zh-tw': 'zh' };

  function engineCode(engine, lang) {
    return (ENGINE_CODES[engine] && ENGINE_CODES[engine][lang]) || lang;
  }
  /** Turns any service's language code into ours ('zh-Hans' -> 'zh', 'iw' -> 'he'). */
  function baseLang(code) {
    const c = String(code || '').trim().toLowerCase();
    if (!c) return '';
    if (CODE_ALIASES[c]) return CODE_ALIASES[c];
    const b = c.split(/[-_]/)[0];
    return CODE_ALIASES[b] || b;
  }
  function sameLang(a, b) { return !!a && !!b && baseLang(a) === baseLang(b); }
  function langName(code) { const l = LANG_BY_CODE.get(baseLang(code)); return l ? l[1] : String(code || ''); }
  function isNonLatin(code) { const l = LANG_BY_CODE.get(baseLang(code)); return !!(l && l[3]); }
  function isKnownLang(code) { return LANG_BY_CODE.has(baseLang(code)); }

  // ---------------------------------------------------------------------------
  // Timed lyrics (LRC) and plain lyrics
  // ---------------------------------------------------------------------------
  const LEAD = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/;
  const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const WORD_STAMP = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

  /** Turns LRC text into [{t: seconds, text}] sorted by time. */
  function parseLRC(text) {
    if (!text) return [];
    const out = [];
    let offset = 0;
    for (const raw of String(text).split(/\r?\n/)) {
      const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
      if (off) { offset = Number(off[1]) / 1000; continue; }
      const m = LEAD.exec(raw);
      if (!m) continue; // tags like [ar:...] or untimed text
      const words = m[2].replace(WORD_STAMP, '').replace(/\s+/g, ' ').trim();
      STAMP.lastIndex = 0;
      let s;
      while ((s = STAMP.exec(m[1]))) {
        const frac = s[3] ? Number(s[3]) / Math.pow(10, s[3].length) : 0;
        out.push({ t: Number(s[1]) * 60 + Number(s[2]) + frac, text: words });
      }
    }
    // In LRC a positive offset means "show the lyrics sooner".
    if (offset) for (const l of out) l.t = Math.max(0, l.t - offset);
    out.sort((a, b) => a.t - b.t);
    // Drop leading blank lines and collapse runs of blank lines (a blank line marks a pause).
    const clean = [];
    for (const l of out) {
      if (!l.text && (!clean.length || !clean[clean.length - 1].text)) continue;
      clean.push(l);
    }
    return clean;
  }

  /** Plain lyrics as [{t: null, text}]; blank lines mark verse breaks. */
  function parsePlain(text) {
    const out = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/\s+/g, ' ').trim();
      if (!line && (!out.length || !out[out.length - 1].text)) continue;
      out.push({ t: null, text: line });
    }
    while (out.length && !out[out.length - 1].text) out.pop();
    return out;
  }

  /** Index of the last line whose time is <= time, or -1. */
  function lineIndexAt(lines, time) {
    let lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].t <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  // ---------------------------------------------------------------------------
  // Timing with pauses
  // A music video can stop for a scene (acting, dialogue, silence) that the
  // audio version of the song doesn't have. Timing is a starting offset plus
  // "pause fixes": from song time `at` on, lyrics are shown `shift` seconds
  // later than published. `shift` is the whole delay from that point on, not an
  // extra amount, so fixing one pause never moves the parts after it. Between
  // two parts the video is in a pause: no line is shown, nothing runs ahead.
  // ---------------------------------------------------------------------------
  const round2 = (x) => Math.round(x * 100) / 100;
  const SAME_SHIFT = 0.05; // a "pause" smaller than this changes nothing

  /**
   * Clean, sorted pause fixes [{at, shift}] from saved data ([[at, shift]] or
   * [{at, shift}]). Drops broken entries, fixes that change nothing, and fixes
   * that would start before the part in front of them (they could never show).
   */
  function cleanPauses(list, offset) {
    if (!Array.isArray(list)) return [];
    const byAt = new Map();
    for (const p of list) {
      const at = Array.isArray(p) ? p[0] : p && p.at;
      const shift = Array.isArray(p) ? p[1] : p && p.shift;
      if (typeof at !== 'number' || typeof shift !== 'number' || !Number.isFinite(at) || !Number.isFinite(shift)) continue;
      if (at <= 0 || at > 36000 || Math.abs(shift) > 36000) continue;
      byAt.set(round2(at), round2(shift)); // a later entry for the same moment wins
    }
    const out = [];
    let prevShift = Number(offset) || 0, prevStart = -Infinity;
    for (const at of [...byAt.keys()].sort((a, b) => a - b)) {
      const shift = byAt.get(at);
      if (Math.abs(shift - prevShift) < SAME_SHIFT) continue;
      const start = at + shift; // video time where this part starts
      if (start <= prevStart) continue;
      out.push({ at, shift });
      prevShift = shift;
      prevStart = start;
    }
    return out;
  }

  /** Pause fixes in the short form used for saving: [[at, shift], ...]. */
  function packPauses(pauses) { return (pauses || []).map((p) => [p.at, p.shift]); }

  /** Index of the pause fix in force at a song time, or -1 (the starting offset). */
  function partAt(pauses, songTime) {
    let i = -1;
    for (let k = 0; k < pauses.length; k++) {
      if (pauses[k].at <= songTime) i = k; else break;
    }
    return i;
  }

  /** Song time for a video time: { t, gap }. gap is true while the video is in a pause. */
  function songTimeAt(videoTime, offset, pauses) {
    const list = pauses || [];
    let i = -1;
    for (let k = 0; k < list.length; k++) {
      if (list[k].at + list[k].shift <= videoTime) i = k; else break;
    }
    const t = videoTime - (i < 0 ? (Number(offset) || 0) : list[i].shift);
    const next = list[i + 1];
    if (next && t >= next.at) return { t: next.at - 0.001, gap: true };
    return { t, gap: false };
  }

  /** Video time at which a song time is shown. */
  function videoTimeAt(songTime, offset, pauses) {
    const list = pauses || [];
    const i = partAt(list, songTime);
    return songTime + (i < 0 ? (Number(offset) || 0) : list[i].shift);
  }

  /**
   * Adds a pause fix: from song time `at` on, lyrics are `shift` seconds late.
   * The new fix wins over saved ones it contradicts.
   */
  function addPause(offset, pauses, at, shift) {
    at = round2(at);
    shift = round2(shift);
    const start = at + shift;
    const kept = cleanPauses(pauses, offset).filter((p) =>
      p.at !== at && (p.at < at ? p.at + p.shift < start : p.at + p.shift > start));
    return cleanPauses(kept.concat([{ at, shift }]), offset);
  }

  /** Moves the part of the song playing now, and every part after it, by delta seconds. */
  function nudgeTiming(offset, pauses, songTime, delta) {
    const list = cleanPauses(pauses, offset);
    const i = partAt(list, songTime);
    const nextOffset = i < 0 ? round2((Number(offset) || 0) + delta) : (Number(offset) || 0);
    const moved = list.map((p, k) => (k >= i ? { at: p.at, shift: round2(p.shift + delta) } : p));
    return { offset: nextOffset, pauses: cleanPauses(moved, nextOffset) };
  }

  /**
   * "The singer is on this line right now." Near the start of the song (and with
   * no pause fix before the line) this moves the whole song, as before. Later in
   * the song it fixes timing from this line on, so the lines before it keep theirs.
   */
  const WHOLE_SONG_SECONDS = 30;
  function syncTiming(offset, pauses, lines, i, videoTime) {
    const line = lines[i];
    if (!line || line.t == null) return null;
    const shift = round2(videoTime - line.t);
    const first = lines.find((l) => l.t != null && l.text);
    const firstT = first ? first.t : 0;
    const list = cleanPauses(pauses, offset);
    if (partAt(list, line.t) < 0 && line.t - firstT <= WHOLE_SONG_SECONDS) {
      return { offset: shift, pauses: cleanPauses(list, shift), whole: true };
    }
    return { offset: Number(offset) || 0, pauses: addPause(offset, list, line.t, shift), whole: false };
  }

  /** True if a line has words worth translating (not just "♪" or "..."). */
  function isTranslatable(text) {
    return !!text && /[\p{L}\p{N}]/u.test(text);
  }

  // ---------------------------------------------------------------------------
  // Text comparison
  // ---------------------------------------------------------------------------
  function norm(s) {
    return String(s || '')
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[’'`´]/g, '')
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .trim();
  }
  function tokens(s) { return norm(s).split(' ').filter(Boolean); }

  /** 0..1 word-overlap similarity. */
  function sim(a, b) {
    const A = tokens(a), B = tokens(b);
    if (!A.length || !B.length) return 0;
    const ja = A.join(' '), jb = B.join(' ');
    if (ja === jb) return 1;
    if (ja.replace(/ /g, '') === jb.replace(/ /g, '')) return 0.98;
    const setA = new Set(A), setB = new Set(B);
    let common = 0;
    for (const t of setA) if (setB.has(t)) common++;
    return (common / setA.size + common / setB.size) / 2;
  }

  /** Share of `name`'s words that appear somewhere in `context` (0..1). */
  function coverage(name, context) {
    const N = [...new Set(tokens(name))].filter((t) => !ARTIST_JOINERS.has(t));
    if (!N.length) return 0;
    const ctx = tokens(context);
    const C = new Set(ctx);
    const squashed = ctx.join('');
    return N.filter((t) => C.has(t) || (t.length > 3 && squashed.includes(t))).length / N.length;
  }

  /** Same text ignoring case and punctuation. */
  function sameText(a, b) { return norm(a) === norm(b); }

  const ARTIST_JOINERS = new Set(['feat', 'ft', 'featuring', 'and', 'x', 'with', 'vs']);
  function splitArtists(s) {
    return String(s || '')
      .split(/\s*(?:,|;|\/|&|\+|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bvs\.?|\sx\s|\sand\s)\s*/i)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  function artistSim(recordArtist, guess) {
    let best = sim(recordArtist, guess);
    for (const name of splitArtists(recordArtist)) best = Math.max(best, 0.95 * sim(name, guess));
    return best;
  }

  // ---------------------------------------------------------------------------
  // Working out artist + song from a YouTube title
  // ---------------------------------------------------------------------------
  const JUNK = /\b(official|video|audio|lyrics?|lyrical|visuali[sz]er|mv|m\/v|hd|hq|4k|8k|uhd|1080p|720p|remaster(?:ed)?|explicit|clean|full song|full video|video song|audio song|colou?r coded|upgrade|live|performance|version|clip|music|soundtrack|ost|teaser|trailer|reupload|cover|karaoke|instrumental|sped up|slowed|reverb|nightcore|8d|unplugged|acoustic|extended|radio edit|edit|remix|mix|with lyrics|subtitulado|legendado|letra|paroles|eng sub|english sub|hindi sub|from|hindi|tamil|telugu|kannada|malayalam|marathi|bengali|bangla|punjabi|gujarati|bhojpuri|odia|urdu|english|korean|japanese|spanish|dubbed)\b/i;
  const TRAILING_JUNK = /\s*(?:[-–—|:]\s*)?(?:official\s+(?:music\s+)?(?:video|audio|lyric video|visuali[sz]er)|lyric(?:s)?\s+video|lyrical\s+video|with\s+lyrics|lyrics|full\s+video\s+song|full\s+video|full\s+song|full\s+audio|video\s+song|audio\s+song|official\s+mv|official\s+m\/v|mv|m\/v|official|hd|hq|4k)\s*$/i;
  const LEADING_JUNK = /^\s*(?:full\s+video|full\s+song|full\s+audio|official\s+(?:music\s+)?video|official\s+audio|lyrical(?:\s+video)?|lyric\s+video|lyrics|video\s+song|audio\s+song|audio|video|mv|new\s+song)\s*[:|\-–—]\s*/i;
  const DASH = /\s+[-–—~_]\s+/;
  const FEAT = /\s*[(\[]?\s*\b(?:ft\.?|feat\.?|featuring)\s.+$/i;
  const PARTS = /\s*[|｜]\s*|\s+\/\/\s+|\s+•\s+/;

  // Marks where a "(Official Video)" sat in the middle of a title: "Song (Official Video) Artist".
  const MID = ' \u2016 ';
  const MID_RE = /\s*\u2016\s*/;
  function stripBrackets(t) {
    // A junk bracket with more words after it separates the song from the artist.
    const junk = (m, offset, str) => {
      const before = str.slice(0, offset), after = str.slice(offset + m.length);
      return /[\p{L}\p{N}]/u.test(before) && /^\s*[\p{L}\p{N}]/u.test(after) && !/[-–—|｜:]\s*$/.test(before) ? MID : ' ';
    };
    return t
      .replace(/\s*【[^】]*】\s*/g, ' ')
      .replace(/\s*\[([^\]]*)\]\s*/g, (m, inner, offset, str) => (JUNK.test(inner) ? junk(m, offset, str) : ' '))
      .replace(/\s*\(([^)]*)\)\s*/g, (m, inner, offset, str) => (JUNK.test(inner) ? junk(m, offset, str) : m));
  }
  function stripEmoji(t) {
    return t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ').replace(/#\S+/g, ' ');
  }
  function stripQuotes(t) { return t.replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '').trim(); }
  function tidy(t) { return stripQuotes(String(t || '').replace(/\s+/g, ' ').trim()); }
  function stripFeat(t) { return tidy(String(t || '').replace(FEAT, '')); }

  /** Removes "Full Song", "Official Video", "Lyrical:" and similar from one part of a title. */
  function cleanPart(part) {
    let t = String(part || '');
    for (let i = 0; i < 2; i++) t = t.replace(LEADING_JUNK, '');
    for (let i = 0; i < 3; i++) t = t.replace(TRAILING_JUNK, '');
    return t.replace(/\s+/g, ' ').trim();
  }

  /** Splits a title into its "|" parts, each without "(Official Video)", "[4K]", "Lyrical:" and similar. */
  function titleParts(title) {
    return stripEmoji(stripBrackets(String(title || '')))
      .split(PARTS)
      .map((p) => p.split(MID_RE).map(cleanPart).filter(Boolean).join(MID))
      .filter(Boolean);
  }

  /** Removes "(Official Video)", "[4K]", "Lyrical:" and similar from a title. */
  function cleanTitle(title) {
    return titleParts(title).join(' | ').split(MID_RE).join(' ').replace(/\s+/g, ' ').trim();
  }

  function cleanAuthor(author) {
    let a = String(author || '').replace(/\s*-\s*Topic$/i, '').trim();
    if (/VEVO$/i.test(a)) {
      a = a.replace(/VEVO$/i, '');
      if (!/\s/.test(a)) a = a.replace(/([a-z0-9])([A-Z])/g, '$1 $2'); // "LinkinPark" -> "Linkin Park"
    }
    return tidy(a.replace(/\b(official|channel)\b/gi, ''));
  }

  // Channels that post other people's songs (lyric channels, record labels): their name is not the artist.
  const GENERIC_CHANNEL = /\b(lyrics?|lyrical|karaoke|hub|hits|vibes|songs|playlist|nation|records|t-series|sony music|zee music|tips (official|music)|saregama|yrf|times music|eros now|aditya music|lahari|think music|speed records|desi music factory|hybe labels|smtown|jyp|1thek|stone music|genie music|universal music|warner music|atlantic records|vevo)\b/i;
  function artistChannel(author) {
    const raw = String(author || '');
    if (GENERIC_CHANNEL.test(raw.replace(/VEVO$/i, '')) || /^vevo$/i.test(raw)) return '';
    return cleanAuthor(raw);
  }

  /**
   * Possible {artist, track} readings of a video, best first, plus a "context"
   * string (title + channel) used to recognise artist names.
   * `music` is song info YouTube itself lists for the video, if any: [{song, artist, album}].
   */
  function analyzeTitle(title, author, music) {
    const channel = artistChannel(author);
    const guesses = [];
    const add = (artist, track, extra) => {
      track = stripFeat(track);
      artist = tidy(artist);
      if (track && norm(track)) guesses.push(Object.assign({ artist, track }, extra || {}));
    };

    for (const m of Array.isArray(music) ? music : []) {
      if (!m || !m.song) continue;
      if (!m.weak) add(m.artist || '', m.song, { strong: true, album: m.album || '' });
      else if (coverage(m.song, title) >= 0.6) add(m.artist || '', m.song, { album: m.album || '' });
    }

    const parts = titleParts(title);
    // Film songs list their credits after "|": "Song - Film | Actors | Composer | Singer".
    const credits = parts.length >= 3;
    let main = parts[0] || '';

    // "Song (Official Video) Artist ft. Singer"
    const mid = main.split(MID_RE).map((x) => x.trim()).filter(Boolean);
    main = mid[0] || '';
    if (mid.length >= 2 && !DASH.test(main)) {
      const after = stripFeat(mid.slice(1).join(' '));
      if (after) add(after, main);
    }

    // Artist "Song" / Artist 'Song' (the quotes must stand apart from the words: not "Don't").
    const q = /^(.*?)(?:^|\s)["“‘'](.+?)["”’'](?=\s|$)(.*)$/.exec(main);
    if (q && norm(q[2])) {
      const before = stripFeat(q[1].replace(/\s*[-–—~:]\s*$/, ''));
      const after = stripFeat(q[3].replace(/^\s*[-–—~:]\s*/, ''));
      add(before || after || channel, q[2]);
    }
    const plain = main.replace(/["“”‘’]/g, ' ').replace(/(^|\s)'|'(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();

    const dash = plain.split(DASH).map(tidy).filter(Boolean);
    if (dash.length >= 2) {
      const left = stripFeat(dash[0]);
      const right = dash.slice(1).join(' - ');
      if (credits) {
        add(stripFeat(right), left);         // "Song - Film | ..." (film songs)
        add(left, right);
      } else {
        add(left, right);                    // "Artist - Song"
        add(stripFeat(right), left);         // "Song - Artist"
      }
    } else {
      const colon = /^([^:]{2,40}):\s+(.+)$/.exec(plain);    // "Artist: Song"
      if (colon) add(colon[1], colon[2]);
      const by = /^(.+?)\s+by\s+(.+)$/i.exec(plain);         // "Song by Artist"
      if (by) add(by[2], by[1]);
      if (parts.length >= 2) {
        add(parts[1].split(MID_RE)[0], plain);  // "Song | Film | Actors" (common for film songs)
        add(plain, parts[1].split(MID_RE)[0]);  // "Artist | Song"
      }
      add(channel, plain);
    }

    // "봄날 (Spring Day)" -> also try "Spring Day"; "BTS (방탄소년단)" -> also "BTS".
    // The extra readings go right after the one they come from.
    const base = guesses.splice(0);
    for (const g of base) {
      guesses.push(g);
      const inner = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(g.track);
      const artistBase = g.artist.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      const extra = { strong: g.strong, album: g.album };
      if (inner && inner[1] && inner[2].trim().length > 1) {
        add(artistBase, inner[2], extra);
        add(artistBase, inner[1], extra);
      } else if (artistBase !== g.artist) {
        add(artistBase, g.track, extra);
      }
    }
    for (const g of guesses) { if (!g.strong) delete g.strong; if (!g.album) delete g.album; }

    const seen = new Set();
    const unique = guesses.filter((g) => {
      const k = norm(g.artist) + '|' + norm(g.track);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const first = unique[0] || { artist: channel, track: cleanTitle(title) };
    return {
      guesses: unique,
      strong: unique.some((g) => g.strong),
      context: [String(title || ''), String(author || ''), ...(Array.isArray(music) ? music.map((m) => (m && m.artist) || '') : [])].join(' '),
      display: [first.artist, first.track].filter(Boolean).join(' ')
    };
  }

  /** Text sent to the search: no accents or quote marks ("Brahmāstra" -> "Brahmastra"). */
  function queryText(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/["“”‘’«»【】\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** LRCLIB search queries to try, most promising first. */
  function buildQueries(analysis, max) {
    const list = [];
    const seen = new Set();
    const push = (raw) => {
      const q = {};
      for (const [k, v] of Object.entries(raw)) q[k] = queryText(v);
      const key = q.q ? 'q:' + tokens(q.q).sort().join(' ') : 'p:' + norm(q.track_name) + '|' + norm(q.artist_name);
      if (key === 'q:' || seen.has(key)) return;
      seen.add(key);
      list.push(q);
    };
    const g = analysis.guesses;
    for (const x of g.slice(0, 2)) {
      if (x.artist) push({ track_name: x.track, artist_name: x.artist });
      push({ q: [x.artist, x.track].filter(Boolean).join(' ') });
    }
    for (const x of g.slice(0, 3)) push({ q: x.track });
    for (const x of g.slice(2)) {
      if (x.artist) push({ q: [x.artist, x.track].join(' ') });
    }
    return list.slice(0, max || 7);
  }

  /** Similarity of an LRCLIB track name to a guessed song name. */
  function trackSim(name, guess) {
    const base = String(name || '');
    const stripped = base
      .replace(/\s*[(\[][^)\]]*[)\]]\s*/g, ' ')
      .replace(/\s+-\s+.*(remaster|version|live|edit|mix|mono|stereo|from|feat).*$/i, '')
      .trim();
    const exact = sim(base, guess);
    return stripped && stripped !== base ? Math.max(exact, 0.95 * sim(stripped, guess)) : exact;
  }

  /** The film or album name without "(Original Motion Picture Soundtrack)" and similar. */
  function albumBase(album) {
    return String(album || '')
      .replace(/\s*[(\[][^)\]]*[)\]]\s*/g, ' ')
      .replace(/\b(original\s+)?(motion\s+picture\s+)?soundtrack\b|\bOST\b|\bdeluxe(\s+edition)?\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  /**
   * Like trackSim, but also accepts titles that run the song and film together,
   * such as "Tum Hi Ho Aashiqui 2" for "Tum Hi Ho" from the album "Aashiqui 2".
   */
  function songSim(r, guess) {
    const t = trackSim(r.trackName, guess);
    if (t < 0.5) return t;
    const album = albumBase(r.albumName);
    if (!album || sameText(album, r.trackName)) return t;
    return Math.max(t, 0.92 * sim(String(r.trackName || '') + ' ' + album, guess), 0.92 * sim(album + ' ' + String(r.trackName || ''), guess));
  }

  // Versions we avoid unless the video itself mentions them.
  const VARIANT = /\b(live|remix|acoustic|cover|karaoke|instrumental|sped up|slowed|nightcore|8d|demo|unplugged|reprise|lofi|lo-fi)\b/i;
  const GREAT_SCORE = 4.4;

  /**
   * Scores LRCLIB records against the video and returns the best usable one:
   * {result, score, confidence} or null.
   * By default only records with timed lyrics count; opts.allowPlain also accepts
   * plain (untimed) lyrics and instrumentals.
   */
  function pickBest(results, analysis, videoDuration, opts) {
    const allowPlain = !!(opts && opts.allowPlain);
    let best = null;
    for (const r of results || []) {
      if (!r) continue;
      const synced = !!r.syncedLyrics;
      const usable = synced || (allowPlain && (!!r.plainLyrics || !!r.instrumental));
      if (!usable) continue;
      if (r.instrumental && !allowPlain) continue;

      const cov = coverage(r.artistName, analysis.context);
      let sBest = -1, ts = 0, as = 0;
      for (const g of analysis.guesses) {
        const t = songSim(r, g.track);
        let a = 0;
        if (g.artist) a = Math.max(artistSim(r.artistName, g.artist), 0.8 * sim(r.albumName, g.artist));
        a = Math.max(a, cov);
        const s = t * 3 + a * 2 + (g.strong && t >= 0.9 && a >= 0.7 ? 0.6 : 0);
        if (s > sBest) { sBest = s; ts = t; as = a; }
      }
      if (ts < 0.5) continue;

      const diff = videoDuration && r.duration ? videoDuration - r.duration : 0;
      const d = Math.abs(diff);
      // Music videos often run longer than the song (intros, outros), so a longer
      // video costs less than a shorter one.
      const durPenalty = d <= 3 ? 0 : Math.min(d, 90) / (diff > 0 ? 90 : 45);
      // "(Live at ...)", "(Remix)": avoid unless the video mentions it; prefer it when it does.
      const m = VARIANT.exec(String(r.trackName) + ' ' + String(r.albumName));
      let variantAdj = m && !new RegExp('\\b' + m[1] + '\\b', 'i').test(analysis.context) ? -0.6 : 0;
      const bracket = (/[(\[]([^)\]]+)[)\]]/.exec(String(r.trackName)) || [])[1];
      if (bracket && variantAdj === 0) variantAdj += 0.4 * coverage(bracket, analysis.context);
      const score = sBest - durPenalty + variantAdj + (synced ? 0.3 : 0);

      const ok = score >= 3.6 ||
        (ts >= 0.9 && as >= 0.8) ||                                         // right song + artist, odd length
        (ts >= 0.9 && videoDuration && r.duration && d <= 4);               // right song + exact length
      if (ok && (!best || score > best.score)) best = { result: r, score };
    }
    if (best) best.confidence = best.score >= GREAT_SCORE ? 'high' : 'medium';
    return best;
  }

  // ---------------------------------------------------------------------------
  // Is this video a song?
  // ---------------------------------------------------------------------------
  const MUSIC_TITLE = /\b(official\s+(?:music\s+)?video|official\s+audio|official\s+lyric|lyrics?|lyrical|music\s+video|full\s+song|video\s+song|audio\s+song|ft\.|feat\.|featuring|remix|cover|unplugged|acoustic|mv|m\/v|visuali[sz]er|karaoke|song)\b|\(\s*official/i;
  // Categories that are almost never a single song (Music, Entertainment, People & Blogs often are).
  const NON_MUSIC_CATEGORY = /^(gaming|education|science & technology|howto & style|news & politics|sports|autos & vehicles|travel & events|pets & animals|nonprofits & activism)$/i;
  const MIX_TITLE = /\b(full\s+album|playlist|jukebox|non[-\s]?stop|compilation|mashup|medley|top\s+\d+|best\s+of|\d+\s*(?:hours?|hrs?)|1\s*hour)\b/i;

  /** Decides whether to look for lyrics automatically. info: {site, music, category, author, title, duration}. */
  function musicLikelihood(info) {
    const title = String(info.title || '');
    if (info.site === 'music') return { likely: true, why: 'YouTube Music' };
    if (Array.isArray(info.music) && info.music.some((m) => m && m.song && !m.weak)) return { likely: true, why: 'YouTube lists the song' };
    if (MIX_TITLE.test(title) || (info.duration && info.duration > 15 * 60)) return { likely: false, why: 'Looks like a mix or a long video' };
    if (info.category === 'Music') return { likely: true, why: 'Music category' };
    if (/\s-\s*Topic$/i.test(info.author || '') || /vevo$/i.test(info.author || '')) return { likely: true, why: 'Music channel' };
    if (MUSIC_TITLE.test(title)) return { likely: true, why: 'Title looks like a song' };
    if (info.category && NON_MUSIC_CATEGORY.test(info.category)) return { likely: false, why: 'Category: ' + info.category };
    return { likely: /\s[-–—]\s/.test(title), why: 'Title looks like "Artist - Song"' };
  }

  // ---------------------------------------------------------------------------
  // What to show for one line
  // ---------------------------------------------------------------------------
  /**
   * line: {text, tr, ro}; s: settings; nonLatin: translation language uses a non-Latin script.
   * Returns {orig, trans, roman} (empty strings for lines not shown).
   */
  function lineParts(line, s, nonLatin) {
    const orig = (line && line.text) || '';
    let trans = '', roman = '';
    if (line && s.showTranslation) {
      const tr = line.tr || '', ro = line.ro || '';
      if (nonLatin && s.script === 'latin') trans = ro || tr;
      else {
        trans = tr;
        if (nonLatin && s.script === 'both') roman = ro;
      }
      if (trans && sameText(trans, orig)) trans = '';
      if (roman && (sameText(roman, orig) || sameText(roman, trans))) roman = '';
    }
    return { orig, trans, roman };
  }

  // ---------------------------------------------------------------------------
  // Formatting
  // ---------------------------------------------------------------------------
  function formatTime(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
  function formatOffset(off) {
    const v = Math.round((Number(off) || 0) * 100) / 100;
    if (!v) return 'As published';
    return Math.abs(v).toFixed(2).replace(/\.?0+$/, '') + ' s ' + (v > 0 ? 'later' : 'earlier');
  }
  function isHexColor(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')); }

  const DLS = {
    VERSION, DEFAULTS, CLAUDE_MODELS, LANGUAGES, MS_TRANSLIT, GREAT_SCORE,
    engineCode, baseLang, sameLang, langName, isNonLatin, isKnownLang,
    parseLRC, parsePlain, lineIndexAt, isTranslatable,
    cleanPauses, packPauses, partAt, songTimeAt, videoTimeAt, addPause, nudgeTiming, syncTiming,
    norm, sim, coverage, sameText, splitArtists, artistSim,
    cleanTitle, titleParts, cleanAuthor, analyzeTitle, buildQueries, trackSim, songSim, albumBase, pickBest,
    musicLikelihood, lineParts,
    formatTime, formatOffset, isHexColor
  };

  root.DLS = DLS;
  if (typeof module !== 'undefined' && module.exports) module.exports = DLS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
