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
//   5. the same gap as the PC's baits_vs_fish.mjs;
//   6. (12/30) the dock's lines short, his "Not sure this is easy enough to read": the depth first, a line a bait, whole
//      feet, the bait by what he calls it; and each bait as rigged (on the spreader with its weight, behind the diver),
//      read off a plan saved to a file too.

import { describe, it, beforeEach } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { gapFt, rodsFromTimeline, rodsFromSpread, baitAt, addArch, arches, archLogLine, archLines, againstOne, againstHalf,
         baitShort, _resetArchesForTest, MOST_LINE_FT } from '../js/utils/live-fish.js';
import { ozLabel, ozFromLabel } from '../js/utils/oz.js';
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
  it("runs his Hit Stick by its dive chart on the plan's line, never under the bottom (12/31)", () => {
    const b = baitAt({ lure: HS, leadFt: 76 }, 2.0, 40);
    assert.deepEqual([b.lo, b.hi, b.leadFt, b.onBottom], [19, 23, 76, false]);
    const s = baitAt({ lure: HS, leadFt: 76 }, 2.0, 18.5);
    assert.deepEqual([s.lo, s.hi, s.onBottom], [18.5, 18.5, true]);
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
    assert.equal(againstHalf(b, [18, 21, 25]), 'in them');
    assert.equal(againstHalf(b, [20.3, 22, 24]), '1-7 ft above them', 'a gap under a foot is said as 1 ft, not 0');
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
    assert.match(line, /^ARCH 24\.5 ft over 31\.2 ft at 2 mph: Berkley Deep Hit Stick 12 on 76 ft 19-23 ft, 1\.5 ft above it; A-Rig/);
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
    const lines = archLines(true, now);
    assert.equal(lines.length, 3, 'the fish, then a line a bait');
    assert.equal(lines[0], 'Fish 24-26 ft · 4 in 15 min · last one 25 ft over 31 ft, 50 s ago');
    assert.equal(lines[1], 'Deep Hit Stick 12 19-23 ft · 1-7 ft above them · 76 ft back', 'a crank with a chart: its depth and its line out');
    assert.match(lines[2], /^A-rig \d+-\d+ ft · .+ · 80 ft back$/);
  });

  it('sets the baits against the newest fish when there are fewer than 3', () => {
    addArch({ t: now - 70000, z: 26.4, bottom: 40 }, { mph: 2.0, rods }, now);
    const lines = archLines(true, now);
    assert.equal(lines[0], 'Fish 26 ft · 1 in 15 min · over 40 ft, 70 s ago');
    assert.equal(lines[1], 'Deep Hit Stick 12 19-23 ft · 3 ft above it · 76 ft back');
  });

  it('says when there has been none for 15 minutes', () => {
    addArch({ t: now - 20 * 60000, z: 22 }, { mph: 2, rods }, now);
    assert.match(archLines(true, now)[0], /^No fish in 15 min · the last 22 ft at /);
  });
});

// 12/30 on Moultrie: the dock had his bucktail bare, 16-20 ft on 117 ft, when it was on the spreader with the 1oz weight.
describe('a bait as it is rigged', () => {
  const BT = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)', FR = 'Berkley Frittside 5';
  it("reads the rig off a plan saved to a file, whose rows say the weight as the card prints it", () => {
    const tl = [{ type: 'troll', legId: 'L1', rods: [{ rod: 'R3', lure: BT, lead: 117, inlineWeight: '1oz', jigWeight: '', spreader: true }] }];
    const [r] = rodsFromTimeline(tl);
    assert.deepEqual([r.leadFt, r.spreader, r.inlineWeightOz], [117, true, 1]);
    const rigged = baitAt(r, 1.6, 57), bare = baitAt({ lure: BT, leadFt: 117 }, 1.6, 57);
    assert.deepEqual([rigged.lo, rigged.hi], [25, 29], "the plan's own 25-29 for it at 1.6 mph");
    assert.ok(rigged.lo > bare.hi, `with the weight it runs deeper than bare: ${bare.lo}-${bare.hi}`);
  });
  it('keeps a bait on another rig apart', () => {
    const tl = [{ type: 'troll', legId: 'L1', rods: [{ lure: BT, lead: 117, inlineWeight: '1oz', spreader: true }, { lure: BT, lead: 60 }] }];
    assert.equal(rodsFromTimeline(tl).length, 2);
  });
  it('runs a bait behind his diver on the line out, as the plan does', () => {
    const d = baitAt({ lure: FR, leadFt: 110, diver: true }, 1.6, 60), alone = baitAt({ lure: FR, leadFt: 110 }, 1.6, 60);
    assert.ok(d.lo > alone.hi, `behind the diver ${d.lo}-${d.hi}, on its own ${alone.lo}-${alone.hi}`);
    assert.equal(d.leadFt, 110);
  });
});

describe('a bait as the dock says it', () => {
  it('by what he calls it, without the maker or the weight', () => {
    assert.equal(baitShort(AR), 'A-rig');
    assert.equal(baitShort('SPRO Prime Bucktail Jig 1oz (SBTJ-1)'), 'Bucktail');
    assert.equal(baitShort('PROBEROS Scale Spoon 4.7" 1.9oz (tinsel treble)'), 'Spoon');
    assert.equal(baitShort('Freedom Tackle Ultra Diver Shad 80'), 'Ultra Diver Shad 80');
    assert.equal(baitShort(HS), 'Deep Hit Stick 12');
    assert.equal(baitShort('Bomber Super Pogy 1-1/4oz (hi p mullet)'), 'Super Pogy');
  });
});

describe('a weight as the card prints it, read back', () => {
  it('gives back every weight ozLabel() writes, and nothing for anything else', () => {
    for (const oz of [0.125, 0.25, 0.375, 0.5, 0.75, 1, 1.125, 1.25, 1.5, 2, 3, 0.6]) assert.equal(ozFromLabel(ozLabel(oz)), oz);
    assert.equal(ozFromLabel(''), null);
    assert.equal(ozFromLabel('1/2oz × 5'), null, "the Spread tab's A-rig heads are not a weight ahead of the bait");
  });
});
