// The shallow card comes only where a bait of the day can touch.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22 on Wateree: "I am still getting way too many shallow water cards", then "Lol I thought the sweeps
// were made not to run shallower than the lure?" The day's plan made 52 cards, twelve on Sweep 2's way out, every one
// over 20-28 ft of water under baits that run to 20. With the day's trolled baits known it makes one: the single spot
// on Sweep 2 where the water on the line reads 20 ft.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { depthCues, deepestTrolledFt } from '../js/modules/plan-assemble.js';

// A leg like Sweep 2's way out: the water on the line every 40 m, hugging 20-24 ft with a deeper middle.
const LINE = [24, 22, 21, 20.4, 22, 20, 21, 23, 24, 26, 28, 30, 28, 24, 22, 21, 22, 23];
const leg = (over = {}) => ({ id: 'L3', type: 'troll', startM: 1000, envelopeLine: LINE, envelope: LINE.map((d) => d - 3),
                              envelopeStepM: 40, ...over });
const LOADOUT = { rods: [
  { id: 'R1', role: 'troll', lure: 'Berkley Deep Hit Stick 12', runsDepthFt: [17, 20] },
  { id: 'R3', role: 'cast', lure: 'SPRO Prime Bucktail Jig 1oz', runsDepthFt: [15, 25] },   // cast: not trolled
  { id: 'R4', role: 'troll', lure: 'Bomber Super Pogy', runsDepthFt: [16, 19] },
  { id: 'R9', role: 'troll', lure: 'Staged spoon', runsDepthFt: [25, 30], staged: true },   // staged: not in the water
] };

describe('the shallow card is where a bait can touch', () => {
  it('reads the deepest trolled bait of the day off the loadout', () => {
    assert.deepEqual(deepestTrolledFt({ loadout: LOADOUT }), { ft: 20, lure: 'Berkley Deep Hit Stick 12' });
    assert.equal(deepestTrolledFt({}), null);
    assert.equal(deepestTrolledFt({ loadout: { rods: [{ role: 'cast', runsDepthFt: [10, 30] }] } }), null);
  });

  it('a card only where the water on the line is no deeper than that bait runs, one a shoal', () => {
    const cues = depthCues({ legs: [leg()], loadout: LOADOUT });
    assert.equal(cues.length, 1);
    const c = cues[0];
    assert.equal(c.depthFt, 20);
    assert.equal(c.baitFt, 20);
    assert.equal(c.bait, 'Berkley Deep Hit Stick 12');
    assert.equal(c.atM, 1000 + 5 * 40 - 27);   // a spread-length before the spot, as before
    assert.match(c.what, /20 ft in 27 m, and your Berkley Deep Hit Stick 12 runs to 20 ft: it can touch/);
    // Baits that run shallower: none at all on this leg.
    const shallow = { rods: [{ role: 'troll', lure: 'Shad Rap', runsDepthFt: [8, 12] }] };
    assert.equal(depthCues({ legs: [leg()], loadout: shallow }).length, 0);
  });

  it('a plan with no bait depths keeps the leg\'s-shallowest rule, which made many', () => {
    const old = depthCues({ legs: [leg()] });
    assert.ok(old.length >= 3, `old rule: ${old.length}`);
    assert.ok(old.every((c) => c.baitFt === undefined));
  });

  it('the card on the phone says which bait it is about', () => {
    const pop = readFileSync(new URL('../js/modules/plan-popups.js', import.meta.url), 'utf8');
    assert.match(pop, /sub: q\.baitFt \? `\$\{q\.depthFt\} ft: your \$\{q\.bait\} runs to \$\{q\.baitFt\} ft`/);
  });
});
