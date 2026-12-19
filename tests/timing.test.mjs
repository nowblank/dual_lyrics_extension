// Run with: node --test tests/
// Checks timing with pause fixes (music videos that stop for a scene) in lib/core.js.
// Uses made-up placeholder lines only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DLS = require('../lib/core.js');

// A made-up song: a line every 5 seconds from 10 s to 125 s.
const LINES = Array.from({ length: 24 }, (_, i) => ({ t: 10 + i * 5, text: 'Placeholder line ' + (i + 1) }));
const lineAt = (v, offset, pauses) => {
  const r = DLS.songTimeAt(v, offset, pauses);
  return { i: DLS.lineIndexAt(LINES, r.t), gap: r.gap };
};

test('no pause fixes: same as one offset for the whole song', () => {
  assert.deepEqual(DLS.songTimeAt(30, 2, []), { t: 28, gap: false });
  assert.equal(DLS.videoTimeAt(28, 2, []), 30);
  assert.equal(lineAt(31, 0, []).i, 4);
});

test('a 20 s scene after line 8: lyrics wait, then carry on in step', () => {
  // Song time 50 s (line 9) is sung at video time 70 s.
  const pauses = DLS.addPause(0, [], 50, 20);
  assert.deepEqual(pauses, [{ at: 50, shift: 20 }]);
  assert.deepEqual(lineAt(47, 0, pauses), { i: 7, gap: false });  // before the scene, as published
  assert.equal(lineAt(55, 0, pauses).gap, true);                  // during the scene: no line
  assert.equal(lineAt(69.9, 0, pauses).gap, true);
  assert.deepEqual(lineAt(70.1, 0, pauses), { i: 8, gap: false }); // singing is back on line 9
  assert.deepEqual(lineAt(95.5, 0, pauses), { i: 13, gap: false });
  assert.equal(DLS.videoTimeAt(LINES[8].t, 0, pauses), 70);         // clicking line 9 jumps to 70 s
  assert.equal(DLS.videoTimeAt(LINES[3].t, 0, pauses), 25);
});

test('two scenes, each fixed on its own; fixing the first never moves the second', () => {
  let p = DLS.addPause(1, [], 100, 25);   // second scene fixed first: from 100 s on, 25 s late
  p = DLS.addPause(1, p, 50, 12);         // then the first scene
  assert.deepEqual(p, [{ at: 50, shift: 12 }, { at: 100, shift: 25 }]);
  assert.equal(DLS.videoTimeAt(30, 1, p), 31);
  assert.equal(DLS.videoTimeAt(60, 1, p), 72);
  assert.equal(DLS.videoTimeAt(110, 1, p), 135);
  assert.equal(DLS.songTimeAt(120, 1, p).gap, true);   // between the parts
  assert.equal(DLS.songTimeAt(126, 1, p).t, 101);
});

test('a video that cuts part of the song skips ahead instead of waiting', () => {
  const p = DLS.addPause(0, [], 60, -8);
  assert.equal(DLS.songTimeAt(51.9, 0, p).t, 51.9);
  assert.equal(DLS.songTimeAt(52, 0, p).t, 60);
  assert.equal(DLS.songTimeAt(52, 0, p).gap, false);
});

test('cleanPauses: old saved data, broken entries, fixes that change nothing', () => {
  assert.deepEqual(DLS.cleanPauses(undefined, 0), []);
  assert.deepEqual(DLS.cleanPauses([[50, 20], ['x', 1], [null, 2], [-3, 4], [70, 20.02]], 0), [{ at: 50, shift: 20 }]);
  assert.deepEqual(DLS.cleanPauses([{ at: 40, shift: 0.01 }], 0), []); // same as the start
  assert.deepEqual(DLS.packPauses([{ at: 50, shift: 20 }]), [[50, 20]]);
  // A later fix that would start before the part in front of it can never show.
  assert.deepEqual(DLS.cleanPauses([[50, 30], [60, 5]], 0), [{ at: 50, shift: 30 }]);
});

test('a new fix wins over saved ones it contradicts', () => {
  const old = [{ at: 50, shift: 30 }, { at: 90, shift: 40 }];
  // New measurement says song time 60 is at video time 70: the fix at 50 (starts at 80) can't be right.
  assert.deepEqual(DLS.addPause(0, old, 60, 10), [{ at: 60, shift: 10 }, { at: 90, shift: 40 }]);
});

test('nudging moves the part playing now and the parts after it', () => {
  const p = [{ at: 50, shift: 20 }, { at: 100, shift: 30 }];
  const before = DLS.nudgeTiming(0.5, p, 20, 0.25);
  assert.equal(before.offset, 0.75);
  assert.deepEqual(before.pauses, [{ at: 50, shift: 20.25 }, { at: 100, shift: 30.25 }]);
  const middle = DLS.nudgeTiming(0.5, p, 60, -2);
  assert.equal(middle.offset, 0.5);
  assert.deepEqual(middle.pauses, [{ at: 50, shift: 18 }, { at: 100, shift: 28 }]);
  const last = DLS.nudgeTiming(0.5, p, 110, 1);
  assert.deepEqual(last.pauses, [{ at: 50, shift: 20 }, { at: 100, shift: 31 }]);
});

test('"Sung now" early in the song moves the whole song, as before', () => {
  const r = DLS.syncTiming(0, [], LINES, 2, 23); // line 3 (20 s) sung at 23 s
  assert.equal(r.whole, true);
  assert.equal(r.offset, 3);
  assert.deepEqual(r.pauses, []);
});

test('"Sung now" after a scene fixes timing from that line on only', () => {
  const r = DLS.syncTiming(1, [], LINES, 10, 78); // line 11 (60 s) sung at 78 s
  assert.equal(r.whole, false);
  assert.equal(r.offset, 1);
  assert.deepEqual(r.pauses, [{ at: 60, shift: 18 }]);
  assert.equal(DLS.videoTimeAt(LINES[2].t, r.offset, r.pauses), 21); // earlier lines unchanged
  // Syncing a line again after a saved pause fix adjusts that fix only.
  const again = DLS.syncTiming(r.offset, r.pauses, LINES, 12, 88.5); // line 13 (70 s)
  assert.deepEqual(again.pauses, [{ at: 60, shift: 18 }, { at: 70, shift: 18.5 }]);
});

test('"Sung now" on an early line keeps later pause fixes', () => {
  const r = DLS.syncTiming(0, [{ at: 60, shift: 18 }], LINES, 0, 11);
  assert.equal(r.whole, true);
  assert.equal(r.offset, 1);
  assert.deepEqual(r.pauses, [{ at: 60, shift: 18 }]);
});
