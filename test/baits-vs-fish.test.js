// His catches against the fish under the boat before each and where that bait ran (12/28, Scripts/baits_vs_fish.mjs).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/28: "Biggest thing is an exact depth for the fish and whether or not we think my baits are in range", and
// "for logged catches that we have data for you should also have the lure that was used... That should help".
//
// What these hold:
//   1. the gap: above, below or among the fish's middle half;
//   2. a crankbait runs at the app's depth for it (his own reading where he gave one, the box beside it), never under
//      the bottom;
//   3. a bait whose depth is the line runs where the app puts it on his most line (120 ft), with the line it takes to
//      reach the fish;
//   4. what cannot be read says why;
//   5. every arch of a day against the day's rods: the plan's rods, one a lure at its middle lead (a 0 lead left out),
//      the boat's speed from the track, above, among or below.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readBite, gapFt, planRods, speedAt, readDay } from '../Scripts/baits_vs_fish.mjs';
import { lureByName } from '../js/data/tackle-inventory.js';
import { depthWindow, leadForDepth } from '../js/data/lure-knowledge.js';

const marks = (zs, arch = []) => zs.map((z, i) => [-80 + i, z, arch.includes(i)]);

describe('baits against the fish', () => {
  it('says above, below or among', () => {
    assert.deepEqual(gapFt([17, 20], [24, 26, 28]), [4, 11]);
    assert.deepEqual(gapFt([30, 34], [20, 22, 25]), [-5, -14]);
    assert.deepEqual(gapFt([20, 24], [22, 25, 28]), [0, 0]);
  });

  it('runs a crank with a dive chart by its line: at his most line, and the line that would have put it at the fish', () => {
    // 12/31, his: "yes the chart should replace my guess" (the Hit Stick's 17-20, 12/2)
    const hs = lureByName('Berkley Deep Hit Stick 12');
    const r = readBite({ trip: '2026-11-30', time: '08:55:27', lure: 'Berkley Deep Hit Stick 12', mph: 2.2,
                         bottom_ft: [30.9, 31.8, 32.3], marks: marks([27, 28, 28.5, 29, 29.5], [1, 2]) });
    assert.equal(r.bait, 'line');
    const at120 = depthWindow(hs, { speedMph: 2.2, leadFt: 120 });
    assert.deepEqual(r.at_most_line_ft, [at120.min, at120.max]);
    assert.equal(r.line_for_fish_ft, leadForDepth(hs, r.fish_ft[1], 2.2));
    assert.equal(r.his_word, undefined);
    assert.deepEqual(r.arches_ft, [28, 28.5]);
  });

  it('runs a crank with no chart at its box', () => {
    const r = readBite({ trip: '2026-11-30', time: '08:55:27', lure: 'Berkley Deep Hit Stick 9', mph: 2.2,
                         bottom_ft: [30.9, 31.8, 32.3], marks: marks([27, 28, 28.5, 29, 29.5], [1, 2]) });
    assert.equal(r.bait, 'box');
    assert.deepEqual(r.bait_ft, [18, 24]);
    assert.ok(r.above_ft[0] > 0, 'its 18-24 is above fish at 28-29');
  });

  it('never runs a bait under the bottom', () => {
    const r = readBite({ trip: '2026-09-27', time: '16:06:23', lure: 'DD1 Crankbait (14-18ft)', mph: 2.3,
                         bottom_ft: [7.1, 12.7, 20.5], marks: marks([8.7, 8.8]) });
    assert.deepEqual(r.bait_ft, [12.7, 12.7]);
    assert.equal(r.on_bottom, true);
    assert.ok(r.above_ft[0] < 0);
  });

  it('puts an A-rig where the app has it on his most line, with the line for the fish', () => {
    const r = readBite({ trip: '2026-12-22', time: '14:03:43', lure: 'A-Rig – five 1/2oz heads (~4.1oz)', mph: 1.9,
                         bottom_ft: [22.3, 26.5, 29.2], marks: marks([19, 20, 21, 22, 24]) });
    assert.equal(r.bait, 'line');
    assert.ok(Array.isArray(r.at_most_line_ft) && r.at_most_line_ft[1] <= 26.5);
    assert.ok(r.line_for_fish_ft > 0 && r.line_for_fish_ft < 200, String(r.line_for_fish_ft));
  });

  it('says why when it cannot read one', () => {
    assert.equal(readBite({ lure: 'Something Not Owned', mph: 2, marks: marks([20]) }).why, 'the lure is not in the box list');
    assert.equal(readBite({ lure: '', mph: 2, marks: marks([20]) }).why, 'no lure in the journal');
    assert.match(readBite({ lure: 'Berkley Deep Hit Stick 12', mph: 0.2, marks: marks([20]) }).why, /^not trolling/);
    assert.equal(readBite({ lure: 'Berkley Deep Hit Stick 12', mph: 2, marks: [] }).why, 'no marks under the boat before it');
  });
});

describe("every arch against the day's baits", () => {
  it("takes the plan's rods, one a lure at its middle lead", () => {
    const rods = planRods({ spread: [
      { lure: 'A-Rig – five 1/2oz heads (~4.1oz)', lead: 96 }, { lure: 'Berkley Deep Hit Stick 12', lead: 76 },
      { lure: 'A-Rig – five 1/2oz heads (~4.1oz)', lead: 100 }, { lure: 'A-Rig – five 1/2oz heads (~4.1oz)', lead: 0 },
      { lure: 'A-Rig – five 1/2oz heads (~4.1oz)', lead: 104 }] });
    assert.deepEqual(rods.map((r) => [r.lure, r.leadFt]), [['A-Rig – five 1/2oz heads (~4.1oz)', 100], ['Berkley Deep Hit Stick 12', 76]]);
  });

  it('reads the speed off the track', () => {
    const t0 = 1798300000;
    const track = Array.from({ length: 13 }, (_, i) => [-80, 33.2 + (i * 5 * 0.894) / 110540, 30, t0 + i * 5]);  // 2.0 mph north
    assert.equal(speedAt(track, t0 + 30), 2);
    assert.equal(speedAt([], t0), null);
  });

  it('sets each arch against each rod, the bait never under the bottom', () => {
    const t0 = 1798300000;
    const track = Array.from({ length: 121 }, (_, i) => [-80, 33.2 + (i * 5 * 0.894) / 110540, 22, t0 + i * 5]);
    const summary = { track, arch_spots: [[-80, 33.2, 30, t0 + 100], [-80, 33.2, 18.5, t0 + 200], [-80, 33.2, 10, t0 + 300]] };
    const [hs] = readDay(summary, [{ lure: 'Berkley Deep Hit Stick 12', leadFt: 76, from: 'plan' }]);
    // on 76 ft its chart runs it 19-23 ft, over 22 ft of water 19-22: above the 30 ft arch, below the 18.5 and the 10
    assert.deepEqual([hs.n, hs.above, hs.among, hs.below], [3, 1, 0, 2]);
    const [x] = readDay(summary, [{ lure: 'Not A Lure', leadFt: null, from: 'catch' }]);
    assert.equal(x.why, 'the lure is not in the box list');
  });
});
