// The fish by the arch as they come, beside his baits (12/28, app 1.12, js/utils/live-fish.js).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/28: "Biggest thing is an exact depth for the fish and whether or not we think my baits are in range", and
// "for when I don't get a bite that could be useful to know whether I was below or above the fish or what".
//
// What these hold:
//   1. the rods: the lap's when the box is on the day, else the plan's, one a lure at its middle line out (a 0 left out);
//      the Spread tab's the same way;
//   2. a bait runs at the app's own depth for it at that speed, never under the bottom; a bait whose depth is the line
//      on the plan's line, or his most (120 ft) where it gives none; no bait under 0.75 mph;
//   3. the gap in feet: above, below or at the newest fish's depth; above, below or among the middle half of 15 minutes';
//   4. the day log's ARCH line, and the dock's lines (nothing from an app that does not read them);
//   5. the same gap as the PC's baits_vs_fish.mjs.

import { describe, it, beforeEach } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { gapFt, rodsFromTimeline, rodsFromSpread, baitAt, addArch, arches, archLogLine, archLines, againstOne, againstHalf,
         _resetArchesForTest, MOST_LINE_FT } from '../js/utils/live-fish.js';
import { gapFt as pcGap } from '../Scripts/baits_vs_fish.mjs';

const HS = 'Berkley Deep Hit Stick 12', AR = 'A-Rig – five 1/2oz heads (~4.1oz)';

describe('the rods he has out', () => {
  const tl = [
    { type: 'troll', legId: 'a', rods: [{ lure: HS, lead: 76 }, { lure: AR, lead: 96 }] },
    { type: 'troll', legId: 'b', rods: [{ lure: AR, lead: 104 }, { lure: AR, lead: 0 }] },
    { type: 'run', legId: 'c' },
  ];
  it("takes the lap's legs when the box is on the day", () => {
    assert.deepEqual(rodsFromTimeline(tl, new Set(['b'])).map((r) => [r.lure, r.leadFt]), [[AR, 104]]);
  });
  it("else every rod of the plan, one a lure at its middle line out", () => {
    assert.deepEqual(rodsFromTimeline(tl).map((r) => [r.lure, r.leadFt]), [[HS, 76], [AR, 100]]);
    assert.deepEqual(rodsFromTimeline(tl, new Set(['zz'])).map((r) => r.lure), [HS, AR]);
  });
  it("and the Spread tab's", () => {
    assert.deepEqual(rodsFromSpread([{ lure: HS, lead: '80' }, { lure: '' }, { lure: AR, lead: '' }]).map((r) => [r.lure, r.leadFt]),
                     [[HS, 80], [AR, null]]);
  });
});

describe('where a bait runs', () => {
  it('runs his Hit Stick at his own 17-20, never under the bottom', () => {
    const b = baitAt({ lure: HS, leadFt: 76 }, 2.0, 40);
    assert.deepEqual([b.lo, b.hi, b.leadFt, b.onBottom], [17, 20, null, false]);
    const s = baitAt({ lure: HS, leadFt: 76 }, 2.0, 18.5);
    assert.deepEqual([s.lo, s.hi, s.onBottom], [17, 18.5, true]);
  });
  it("runs an A-rig on the plan's line, or his most where the plan gives none", () => {
    const a = baitAt({ lure: AR, leadFt: 80 }, 2.0, 60), m = baitAt({ lure: AR, leadFt: null }, 2.0, 60);
    assert.equal(a.leadFt, 80);
    assert.equal(m.leadFt, MOST_LINE_FT);
    assert.ok(m.hi > a.hi, `more line runs deeper: ${a.hi} then ${m.hi}`);
  });
  it('gives no bait under 0.75 mph, or for a lure not in the box list', () => {
    assert.equal(baitAt({ lure: HS }, 0.5, 30), null);
    assert.equal(baitAt({ lure: 'Not A Lure' }, 2, 30), null);
  });
});

describe('the gap', () => {
  const b = { lo: 17, hi: 20 };
  it('against the newest fish', () => {
    assert.equal(againstOne(b, 24.5), '4.5 ft above it');
    assert.equal(againstOne(b, 14), '3 ft below it');
    assert.equal(againstOne(b, 18), 'at its depth');
  });
  it("against the middle half of the last 15 minutes'", () => {
    assert.equal(againstHalf(b, [24, 26, 29]), '4-12 ft above them');
    assert.equal(againstHalf(b, [10, 12, 14]), '3-10 ft below them');
    assert.equal(againstHalf(b, [18, 21, 25]), 'in among them');
  });
  it("is the PC's", () => {
    for (const [x, f] of [[[17, 20], [24, 26, 28]], [[30, 34], [20, 22, 25]], [[20, 24], [22, 25, 28]]]) assert.deepEqual(gapFt(x, f), pcGap(x, f));
  });
});

describe('as they come', () => {
  beforeEach(() => _resetArchesForTest());
  const now = Date.UTC(2026, 11, 30, 15, 0, 0);
  const rods = [{ lure: HS, leadFt: 76 }, { lure: AR, leadFt: 80 }];

  it('keeps each once, with the baits at its speed, and writes its ARCH line', () => {
    const a = addArch({ t: now - 50000, z: 24.46, bottom: 31.2 }, { mph: 2.04, rods }, now);
    assert.equal(addArch({ t: now - 50000, z: 24.46, bottom: 31.2 }, { mph: 2.04, rods }, now), null);
    assert.equal(arches().length, 1);
    assert.equal(a.z, 24.5);
    assert.equal(a.baits.length, 2);
    const line = archLogLine(a);
    assert.match(line, /^ARCH 24\.5 ft over 31\.2 ft at 2 mph: Berkley Deep Hit Stick 12 17-20 ft, 4\.5 ft above it; A-Rig/);
    assert.match(line, /on 80 ft/);
  });

  it('gives the fish alone when he is not trolling', () => {
    const a = addArch({ t: now - 30000, z: 20 }, { mph: 0.3, rods }, now);
    assert.equal(a.baits.length, 0);
    assert.equal(archLogLine(a), 'ARCH 20 ft at 0.3 mph (not trolling)');
  });

  it("says nothing from an app that does not read them, and 'none yet' from one that does", () => {
    assert.deepEqual(archLines(false, now), []);
    assert.match(archLines(true, now)[0], /none yet/);
  });

  it("gives the newest fish, the last 15 minutes' and his baits against their middle half", () => {
    for (const [s, z] of [[600, 22], [400, 25], [200, 27], [50, 24.5]]) addArch({ t: now - s * 1000, z, bottom: 31 }, { mph: 2.0, rods }, now);
    const [head, baits] = archLines(true, now);
    assert.match(head, /^🐟 Fish at 24\.5 ft over 31 ft, 50 s ago · 15 min: 4, middle half 23\.9-25\.5 ft$/);
    assert.match(baits, /^Your baits: Berkley Deep Hit Stick 12 17-20 ft: 3\.9-8\.5 ft above them · A-Rig/);
  });

  it('says when there has been none for 15 minutes', () => {
    addArch({ t: now - 20 * 60000, z: 22 }, { mph: 2, rods }, now);
    assert.match(archLines(true, now)[0], /^🐟 No arch in the last 15 min \(the last at 22 ft, /);
  });
});
