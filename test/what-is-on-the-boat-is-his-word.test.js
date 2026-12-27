// What is on the boat is his word.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-11-30: he fished the Black Gold Deep Hit Sticks all day and the plan read the Fat Free Shad and a chartreuse crank
// off Saturday night's save. Asked how the app could know what is rigged, and offered Claude reading his lure photo:
// "i am worried about the lure from pic... maybe a spot on the planner tab for me to say what is on the boat... i could
// see this allowing me to choose which tackles trays are loaded and which soft plastics... this would also allow me to
// say what is rigged on the rods", with the trays as he keeps them: two of deep divers, the striper box (spoons, jigs,
// bucktails, jig heads, weights, spreader rigs), the A-rig boxes and the soft plastics bag.
//
// What these hold:
//   1. the starter trays are his, filled by the box's own types, and every bait lands in one;
//   2. nothing set up is the whole box and no rods, so a plan is what it always was;
//   3. a tray left home takes its baits off the plan's list; a tied-on bait stays on it wherever it lives;
//   4. his rods are what is tied on, in tied-on.js's shape, and the prompt says they are his word;
//   5. a bait added to the box later is not quietly left home; one he moved home stays there;
//   6. both planners read it, ahead of the saved plan, and it syncs between the PC and the phone.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { starterTrays, newBoat, boatSaid, aboardInventory, tiedOnFromBoat, reconcileBoat, moveBait, boatSummary }
  from '../js/utils/on-the-boat.js';
import { tiedOnBlock, ROD_RIG } from '../js/modules/plan-prompt.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const trayOf = (trays, id) => trays.find((t) => t.items.includes(id))?.id;

describe('what is on the boat is his word', () => {
  it('starts with the trays as he keeps them, every bait in one', () => {
    const trays = starterTrays(TACKLE_INVENTORY);
    assert.deepEqual(trays.map((t) => t.id), ['deep', 'striper', 'striper2', 'arig', 'plastics', 'other']);
    assert.equal(trayOf(trays, 'cb_hitstick_12'), 'deep');
    assert.equal(trayOf(trays, 'cb_bomber_bd7f'), 'deep');
    assert.equal(trayOf(trays, 'spoon_nichols_118'), 'striper');
    assert.equal(trayOf(trays, 'bucktail_1oz'), 'striper');
    assert.equal(trayOf(trays, 'jighead_half'), 'striper');
    assert.equal(trayOf(trays, 'troll_weight_2oz'), 'striper');
    assert.equal(trayOf(trays, 'spreader_tbead'), 'striper');
    assert.equal(trayOf(trays, 'arig_medium'), 'arig');
    assert.equal(trayOf(trays, 'swimbait_4in'), 'plastics');
    assert.equal(trayOf(trays, 'tw_plopper'), 'other');
    const n = trays.reduce((a, t) => a + t.items.length, 0);
    assert.equal(n, TACKLE_INVENTORY.length, 'every bait is in exactly one tray');
  });

  it('changes nothing until he says something', () => {
    const boat = newBoat(TACKLE_INVENTORY);
    assert.equal(boatSaid(boat), false);
    assert.equal(aboardInventory(TACKLE_INVENTORY, boat).length, TACKLE_INVENTORY.length);
    assert.equal(aboardInventory(TACKLE_INVENTORY, null), TACKLE_INVENTORY);
    assert.equal(tiedOnFromBoat(boat), null);
  });

  it('takes a tray left at home off the list, but never what is tied on', () => {
    let boat = newBoat(TACKLE_INVENTORY);
    boat = { ...boat, aboard: ['deep', 'striper', 'plastics'],
             rods: { R1: { lure: 'Berkley Deep Hit Stick 12', color: 'Black Gold' }, R5: { lure: 'A-Rig – five 1/2oz heads (~4.1oz)', color: '' } } };
    const list = aboardInventory(TACKLE_INVENTORY, boat);
    const ids = new Set(list.map((l) => l.id));
    assert.ok(ids.has('cb_hitstick_12') && ids.has('bucktail_1oz') && ids.has('swimbait_4in'));
    assert.ok(!ids.has('tw_plopper'), 'the other boxes stayed home');
    assert.ok(!ids.has('arig_light'), 'the A-rig boxes stayed home');
    assert.ok(ids.has('arig_medium'), 'but the A-rig tied on R5 is on the boat');
    assert.equal(boatSaid(boat), true);
    assert.equal(boatSummary(boat), '3 of 6 trays aboard · R1, R5 tied on');
  });

  it('says his rods as what is tied on, and the prompt says they are his word', () => {
    const boat = { ...newBoat(TACKLE_INVENTORY), rods: { R1: { lure: 'Berkley Deep Hit Stick 12', color: 'Black Gold' },
                                                     R2: { lure: 'Berkley Deep Hit Stick 12', color: 'Black Gold' } } };
    const t = tiedOnFromBoat(boat, ROD_RIG);
    assert.equal(t.from, 'boat');
    assert.deepEqual(t.rods.map((r) => [r.id, r.rig, r.lure, r.color]),
      [['R1', 'fluoro', 'Berkley Deep Hit Stick 12', 'Black Gold'], ['R2', 'fluoro', 'Berkley Deep Hit Stick 12', 'Black Gold']]);
    const block = tiedOnBlock(t);
    assert.match(block, /He says what is on each rod himself, on the planner tab/);
    assert.match(block, /R1 \(leader\): Berkley Deep Hit Stick 12 · Black Gold/);
    // 12/2, an empty rod is empty: "empty needs to mean empty and available for rig" (an-empty-rod-is-empty.test.js)
    assert.match(block, /R3 \(leader \+ snap\): empty, only its leader \+ snap on it\. Free to rig/);
    assert.match(block, /R4 \(leader\): empty, only its leader on it\. Free to rig/);
    assert.match(block, /R6 \(snap\): empty, only its snap on it\. Free to rig/);
    assert.match(block, /a toss-up/i);
  });

  it('puts a bait new to the box in its kind of tray, and leaves one he moved home at home', () => {
    let boat = newBoat(TACKLE_INVENTORY.filter((l) => l.id !== 'cb_hitstick_12'));
    boat = moveBait(boat, 'tw_plopper', 'home');
    assert.ok(!boat.trays.some((t) => t.items.includes('tw_plopper')));
    const { boat: b2, added } = reconcileBoat(boat, TACKLE_INVENTORY);
    assert.equal(added, 1);
    assert.equal(trayOf(b2.trays, 'cb_hitstick_12'), 'deep');
    assert.ok(b2.home.includes('tw_plopper'));
    assert.equal(reconcileBoat(b2, TACKLE_INVENTORY).added, 0);
  });

  it('is read by both planners ahead of the saved plan, and syncs', () => {
    for (const f of ['js/modules/plan-water-ui.js', 'js/modules/smart-plan-v2-wiring.js']) {
      const src = read(f);
      assert.match(src, /boatForPlan\(TACKLE_INVENTORY\.filter/, f);
      assert.match(src, /tiedOn: onBoat\.tiedOn \|\| await tiedOnNow\(/, f);
    }
    assert.match(read('js/modules/cloud-sync.js'), /boat: 'settings'/);
    assert.match(read('Worker/trollmap-worker.js'), /SYNC_STORES = \[[^\]]*"boat"/);
    assert.match(read('index.html'), /id="onTheBoatCard"/);
    assert.match(read('js/main.js'), /initOnTheBoat\(\)/);
  });
});
