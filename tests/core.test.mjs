// Run with: node --test tests/
// Checks the song matching, lyrics parsing and display rules in lib/core.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DLS = require('../lib/core.js');

const has = (analysis, artist, track) =>
  analysis.guesses.some((g) => DLS.norm(g.artist) === DLS.norm(artist) && DLS.norm(g.track) === DLS.norm(track));
const firstTwo = (analysis) => analysis.guesses.slice(0, 2).map((g) => DLS.norm(g.track));

// Real titles as YouTube shows them.
const TITLES = [
  ['Disturbed - The Sound Of Silence [Official Music Video]', 'Disturbed', 'Disturbed', 'The Sound Of Silence'],
  ['Luis Fonsi - Despacito (Official Video) ft. Daddy Yankee', 'LuisFonsiVEVO', 'Luis Fonsi', 'Despacito'],
  ['Queen – Bohemian Rhapsody (Official Video Remastered)', 'Queen Official', 'Queen', 'Bohemian Rhapsody'],
  ["Queen - Don't Stop Me Now (Official Video)", 'Queen Official', 'Queen', "Don't Stop Me Now"],
  ['Linkin Park "Numb" [Official Music Video] - Linkin Park', 'Linkin Park', 'Linkin Park', 'Numb'],
  ["BTS (방탄소년단) 'Dynamite' Official MV", 'HYBE LABELS', 'BTS', 'Dynamite'],
  ['IU(아이유) _ Love wins all MV', '1theK (원더케이)', 'IU', 'Love wins all'],
  ['Kesariya - Brahmāstra | Ranbir Kapoor, Alia Bhatt | Pritam | Arijit Singh | Amitabh Bhattacharya| 4K', 'Sony Music India', 'Brahmāstra', 'Kesariya'],
  ['Saiyaara Full Song | Ahaan Panday, Aneet Padda | Tanishk Bagchi, Faheem Abdullah, Arslan Nizami', 'YRF', 'Ahaan Panday, Aneet Padda', 'Saiyaara'],
  ['Heeriye (Official Video) Jasleen Royal ft Arijit Singh| Dulquer Salmaan | Aditya Sharma |Taani Tanvir', 'Jasleen Royal', 'Jasleen Royal', 'Heeriye'],
  ['Raataan Lambiyan – Official Video | Shershaah | Sidharth – Kiara | Tanishk B| Jubin Nautiyal |Asees', 'Sony Music India', 'Shershaah', 'Raataan Lambiyan'],
  ['Chaleya (Hindi) | Jawan | Shah Rukh Khan | Nayanthara | Atlee | Anirudh | Arijit S, Shilpa R | Kumaar', 'T-Series', 'Jawan', 'Chaleya'],
  ['Arijit Singh: Tum Hi Ho (Lyrics) | Aashiqui 2', 'Lyrics Hub', 'Arijit Singh', 'Tum Hi Ho'],
  ['Lyrical: Tum Se Hi | Jab We Met | Shahid Kapoor, Kareena Kapoor | Pritam', 'T-Series', 'Jab We Met', 'Tum Se Hi']
];

test('reads artist and song from real YouTube titles', () => {
  for (const [title, channel, artist, track] of TITLES) {
    const a = DLS.analyzeTitle(title, channel, []);
    assert.ok(has(a, artist, track), title + ' -> ' + JSON.stringify(a.guesses));
    assert.ok(firstTwo(a).includes(DLS.norm(track)) || a.guesses[0].track === track,
      'the right song should be among the first readings: ' + title + ' -> ' + JSON.stringify(a.guesses.slice(0, 2)));
  }
});

test('junk words never end up in a search', () => {
  for (const [title, channel] of TITLES) {
    for (const q of DLS.buildQueries(DLS.analyzeTitle(title, channel, []))) {
      const text = Object.values(q).join(' ');
      assert.doesNotMatch(text, /\b(official|full song|video|lyrics?|lyrical|4k|mv)\b/i, title + ' -> ' + text);
    }
  }
});

test('a song name searched on its own is always among the searches', () => {
  for (const [title, channel, , track] of TITLES) {
    const qs = DLS.buildQueries(DLS.analyzeTitle(title, channel, []));
    assert.ok(qs.some((q) => q.q && DLS.norm(q.q) === DLS.norm(DLS.norm(track))) ||
      qs.some((q) => q.track_name && DLS.norm(q.track_name) === DLS.norm(track)), title + ' -> ' + JSON.stringify(qs));
  }
});

test('song details from YouTube come first', () => {
  const a = DLS.analyzeTitle('Kesariya - Brahmāstra | Ranbir Kapoor', 'Sony Music India',
    [{ song: 'Kesariya (From "Brahmastra")', artist: 'Pritam, Arijit Singh, Amitabh Bhattacharya', album: 'Kesariya', weak: false }]);
  assert.equal(a.guesses[0].strong, true);
  assert.ok(a.strong);
  assert.ok(has(a, 'Pritam, Arijit Singh, Amitabh Bhattacharya', 'Kesariya'));
});

const rec = (id, trackName, artistName, albumName, duration, synced = true) =>
  ({ id, trackName, artistName, albumName, duration, syncedLyrics: synced ? '[00:01.00]x' : '', plainLyrics: synced ? '' : 'x' });

test('picks the studio version over live and karaoke copies', () => {
  const a = DLS.analyzeTitle('Disturbed - The Sound Of Silence [Official Music Video]', 'Disturbed', []);
  const best = DLS.pickBest([
    rec(1, 'The Sound of Silence (Live)', 'Disturbed', 'Live at Red Rocks', 255),
    rec(2, 'The Sound of Silence', 'Disturbed', 'Immortalized', 248),
    rec(3, 'The Sound of Silence (Karaoke Version)', 'Karaoke Hits', 'Karaoke', 248),
    rec(4, 'The Sound of Silence', 'Simon & Garfunkel', 'Sounds of Silence', 185)
  ], a, 260);
  assert.equal(best.result.id, 2);
  assert.equal(best.confidence, 'high');
});

test('a film song whose title runs into the film name still matches', () => {
  const a = DLS.analyzeTitle('Tum Hi Ho Aashiqui 2 Full Song With Lyrics | Aditya Roy Kapur, Shraddha Kapoor', 'T-Series', []);
  const best = DLS.pickBest([
    rec(10, 'Tum Hi Ho', 'Arijit Singh', 'Aashiqui 2', 262),
    rec(11, 'Tum Hi Ho Bandhu', 'Neeraj Shridhar', 'Cocktail', 265)
  ], a, 265);
  assert.ok(best, 'should match');
  assert.equal(best.result.id, 10);
});

test('the wrong artist with the same song name is not accepted', () => {
  const a = DLS.analyzeTitle('Adele - Hello (Official Music Video)', 'Adele', []);
  const best = DLS.pickBest([rec(20, 'Hello', 'Lionel Richie', "Can't Slow Down", 251)], a, 367);
  assert.equal(best, null);
});

test('untimed lyrics are only used when asked for', () => {
  const a = DLS.analyzeTitle('Coldplay - Yellow (Official Video)', 'Coldplay', []);
  const list = [rec(30, 'Yellow', 'Coldplay', 'Parachutes', 269, false)];
  assert.equal(DLS.pickBest(list, a, 270), null);
  assert.equal(DLS.pickBest(list, a, 270, { allowPlain: true }).result.id, 30);
});

test('parses timed lyrics with offsets, word stamps and repeated stamps', () => {
  const lines = DLS.parseLRC('[ti:x]\n[offset:+500]\n[00:10.50]Hello <00:11.00>there\n[00:12.00][00:20.00]Again\n[00:15.00]\n[00:16.00]\n[01:02.123]Last');
  assert.deepEqual(lines.map((l) => [Math.round(l.t * 1000), l.text]), [
    [10000, 'Hello there'], [11500, 'Again'], [14500, ''], [19500, 'Again'], [61623, 'Last']
  ]);
  assert.equal(DLS.lineIndexAt(lines, 0), -1);
  assert.equal(DLS.lineIndexAt(lines, 12), 1);
  assert.equal(DLS.lineIndexAt(lines, 100), 4);
});

test('shows the translation and English letters as chosen', () => {
  const line = { text: 'Sample line', tr: 'नमूना पंक्ति', ro: 'namoona pankti' };
  const s = { ...DLS.DEFAULTS };
  assert.deepEqual(DLS.lineParts(line, { ...s, script: 'native' }, true), { orig: 'Sample line', trans: line.tr, roman: '' });
  assert.deepEqual(DLS.lineParts(line, { ...s, script: 'latin' }, true), { orig: 'Sample line', trans: line.ro, roman: '' });
  assert.deepEqual(DLS.lineParts(line, { ...s, script: 'both' }, true), { orig: 'Sample line', trans: line.tr, roman: line.ro });
  assert.equal(DLS.lineParts({ text: 'Oh yeah', tr: 'oh yeah' }, s, true).trans, '', 'a translation that equals the line is hidden');
  assert.equal(DLS.lineParts(line, { ...s, showTranslation: false }, true).trans, '');
});

test('decides which videos are songs', () => {
  assert.equal(DLS.musicLikelihood({ title: 'Minecraft speedrun world record', category: 'Gaming' }).likely, false);
  assert.equal(DLS.musicLikelihood({ title: 'Arijit Singh Top 50 songs jukebox', category: 'Music' }).likely, false);
  assert.equal(DLS.musicLikelihood({ title: 'Kesariya - Brahmāstra', category: 'Music' }).likely, true);
  assert.equal(DLS.musicLikelihood({ title: 'anything', site: 'music' }).likely, true);
});
