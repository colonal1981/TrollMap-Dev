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
//   4. what cannot be read says why.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readBite, gapFt } from '../Scripts/baits_vs_fish.mjs';

const marks = (zs, arch = []) => zs.map((z, i) => [-80 + i, z, arch.includes(i)]);

describe('baits against the fish', () => {
  it('says above, below or among', () => {
    assert.deepEqual(gapFt([17, 20], [24, 26, 28]), [4, 11]);
    assert.deepEqual(gapFt([30, 34], [20, 22, 25]), [-5, -14]);
    assert.deepEqual(gapFt([20, 24], [22, 25, 28]), [0, 0]);
  });

  it('runs a crankbait at his own reading of it, the box beside it', () => {
    const r = readBite({ trip: '2026-11-30', time: '08:55:27', lure: 'Berkley Deep Hit Stick 12', mph: 2.2,
                         bottom_ft: [30.9, 31.8, 32.3], marks: marks([27, 28, 28.5, 29, 29.5], [1, 2]) });
    assert.equal(r.bait, 'box');
    assert.deepEqual(r.bait_ft, [17, 20]);
    assert.equal(r.his_word, true);
    assert.deepEqual(r.box_ft, [26, 33]);
    assert.ok(r.above_ft[0] > 0, 'his 17-20 is above fish at 28-29');
    assert.deepEqual(r.arches_ft, [28, 28.5]);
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
