// Personal use only, not for distribution or resale; not for navigation.
//
// HIS MID-RANGE CRANKBAITS (12/19), ALL IN HIS CRANKBAIT BOX.
//
// Ryan: "These are the mid range crankbaits that I have that I told you probably didn't get added when I did the photos
// last time". Read bait by bait from his photos: claude/LURE_INVENTORY_MID_RANGE_CRANKBAITS_2026-12-19.md. Of where they
// ride: "All of them will go into the crank bait box that is loaded to the boat now", the deep tray ("Yes that is the
// right one"), which is now three trays: "the crank boxes are now 3 3700 trays I ran out of room lol".
import test from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, lureByName, colorInBox } from '../js/data/tackle-inventory.js';
import { ratedDepthOf, trollsBehindTheBoat } from '../js/data/lure-knowledge.js';
import { newBoat, reconcileBoat, moveBait, STARTER_TRAYS } from '../js/utils/on-the-boat.js';

const byId = (id) => TACKLE_INVENTORY.find((l) => l.id === id);

// id: [name, weightOz, rated depth (null: the type's band), total count]
const HIS = {
  cb_googan_recon: ['Googan Squad Recon', 0.625, [8, 12], 1],
  cb_crank_8ft_nolabel: ['Medium Crankbait ~2-1/4" (8 ft bill, no maker)', 0.25, [4, 8], 1],
  cb_flicker_shad_7: ['Berkley Flicker Shad 7', 0.3125, [11, 13], 2],
  cb_flicker_shad_5: ['Berkley Flicker Shad 5', 0.1875, [9, 11], 1],
  cb_frittside_5: ['Berkley Frittside 5', 0.4286, [3, 7], 1],
  cb_frittside_9: ['Berkley Frittside 9', 0.5, [7, 10], 1],
  cb_harvest_shad_7: ['Rapala Harvest Shad 7', 0.3125, [11, 13], 1],
  cb_harvest_shad_5: ['Rapala Harvest Shad 5', 0.1875, [8, 10], 1],
  cb_rapala_jsr05: ['Rapala Jointed Shad Rap 5', 0.25, [6, 13], 1],
  cb_rapala_sr07: ['Rapala Shad Rap 7', 0.3125, [5, 11], 1],
  cb_salmo_freediver_7: ['Salmo Freediver 7', 0.25, [16, 20], 2],
  cb_cordell_cc_shad_deep: ['Cotton Cordell Deep Diving C.C. Shad', 0.3333, [16, 20], 3],
  cb_cordell_wally_cd6: ['Cotton Cordell Wally Diver CD6', 0.5, [14, 18], 1],
  cb_cordell_grappler_cd14: ['Cotton Cordell Grappler Shad CD14', 0.25, [8, 10], 2],
  cb_bomber_bd5f: ['Bomber Fat Free Fingerling', 0.375, [8, 10], 1],
  cb_rapala_ogt04: ['Rapala OG Tiny 4', 0.3125, null, 1],
};
const IDS = Object.keys(HIS);

test('all 16 are in the box by name, with the maker\'s depth and weight, 21 baits in all', () => {
  let n = 0;
  for (const [id, [name, oz, depth, count]] of Object.entries(HIS)) {
    const l = byId(id);
    assert.ok(l, id);
    assert.equal(l.name, name);
    assert.equal(l.weightOz, oz, id);
    if (depth) assert.deepEqual(ratedDepthOf(l), { min: depth[0], max: depth[1] }, id);
    assert.equal(trollsBehindTheBoat(l), true, id);
    const c = l.colors.reduce((s, x) => s + x.n, 0);
    assert.equal(c, count, id);
    n += c;
  }
  assert.equal(n, 21);
  // The OG Tiny 4 runs 4 ft (Rapala): one running depth, which the shallow runner's band already holds.
  assert.deepEqual(ratedDepthOf(byId('cb_rapala_ogt04')), { min: 3, max: 5 });
});

test('a plan naming any of them gets that bait, never its neighbour', () => {
  for (const [id, [name]] of Object.entries(HIS)) assert.equal(lureByName(name).id, id, name);
  assert.equal(lureByName('Berkley Flicker Minnow 9D').id, 'cb_flicker_9d');
  assert.equal(lureByName('Bomber Fat Free Shad BD7F').id, 'cb_bomber_bd7f');
  assert.equal(colorInBox('Berkley Flicker Shad 7', 'racy shad').name, 'Racy Shad');
  assert.equal(colorInBox('Cotton Cordell Deep Diving C.C. Shad', 'orange, red back, black bars').n, 2);
});

test('with the trays set up, all 16 go into his crankbait box, the medium runners too', () => {
  const before = TACKLE_INVENTORY.filter((l) => !IDS.includes(l.id));
  const boat = moveBait(newBoat(before), 'cb_hitstick_9', 'home');
  const { boat: b2, added } = reconcileBoat(boat, TACKLE_INVENTORY);
  assert.equal(added, 16);
  const deep = b2.trays.find((t) => t.id === 'deep').items;
  for (const id of IDS) assert.ok(deep.includes(id), id);
  const other = b2.trays.find((t) => t.id === 'other').items;
  for (const id of IDS) assert.ok(!other.includes(id), id);
  assert.ok(b2.home.includes('cb_hitstick_9'), 'one he sent home stays home');
  // A box set up from scratch puts them there too; a bait with no `boatTray` still goes by its type.
  const fresh = newBoat(TACKLE_INVENTORY).trays;
  for (const id of IDS) assert.ok(fresh.find((t) => t.id === 'deep').items.includes(id), id);
  assert.ok(fresh.find((t) => t.id === 'other').items.includes('cb_knockoff_10ft'));
});

test('the crank box is three trays now: the shipped name follows, a name he typed is his', () => {
  assert.equal(STARTER_TRAYS.find((t) => t.id === 'deep').name, 'Crankbait trays (3 3700s)');
  const old = newBoat(TACKLE_INVENTORY);
  old.trays = old.trays.map((t) => (t.id === 'deep' ? { ...t, name: 'Deep diver trays (both)' } : t));
  const r = reconcileBoat(old, TACKLE_INVENTORY);
  assert.equal(r.boat.trays.find((t) => t.id === 'deep').name, 'Crankbait trays (3 3700s)');
  assert.equal(r.added, 0);
  const his = newBoat(TACKLE_INVENTORY);
  his.trays = his.trays.map((t) => (t.id === 'deep' ? { ...t, name: 'Cranks' } : t));
  assert.equal(reconcileBoat(his, TACKLE_INVENTORY).boat.trays.find((t) => t.id === 'deep').name, 'Cranks');
});

// Ryan, 12/19, of everything bought in the last two weeks: "The spoon and bucktail I bought ... are in the striper box
// with the other spoons and jigs. All the soft plastics are going in the bag on the boat. All the crankbaits are going
// into the crankbait boxes". The spoon and the jig (Bass Pro, 12/15) were held for the after-Christmas batch; they go in
// with this one.
test('everything he bought in the last two weeks is in the tray he said', () => {
  const drone = byId('spoon_drone_2');
  assert.equal(drone.name, 'L.B. Huntington Original Drone Spoon #2');
  assert.equal(drone.weightOz, 0.625);
  assert.deepEqual(drone.colors, [{ name: 'silver flash scale', n: 1 }]);
  const mylar = byId('bucktail_mylar_1oz');
  assert.equal(mylar.name, 'Offshore Angler Holographic Mylar Jig 1oz (MBJ-W1)');
  assert.deepEqual(mylar.colors, [{ name: 'White', n: 1 }]);
  assert.equal(lureByName('L.B. Huntington Original Drone Spoon #2').id, 'spoon_drone_2');
  assert.equal(lureByName('SPRO Prime Bucktail Jig 1oz (SBTJ-1)').id, 'bucktail_1oz');

  const boat = newBoat(TACKLE_INVENTORY);
  const tray = (id) => boat.trays.find((t) => t.id === id).items;
  for (const id of ['spoon_drone_2', 'bucktail_mylar_1oz', 'spoon_nichols_118', 'spoon_3quarter']) {
    assert.ok(tray('striper').includes(id), id);
  }
  // The soft plastics he bought (Octane MinnowZ, Thin Swims, CullShads) are colours of these three; the Jet Diver rides
  // with them: "The jet diver is going into the bag it doesn't fit in the box".
  for (const id of ['swimbait_3in', 'swimbait_4_0in', 'swimbait_5in', 'diver_jet_20']) assert.ok(tray('plastics').includes(id), id);
  for (const id of ['cb_rapala_dhj12', 'cb_bandit_ws4', 'cb_scuttle_shad_25', 'cb_flicker_11d', 'cb_bandit_wd',
    'cb_yozuri_cmdd130', ...IDS]) assert.ok(tray('deep').includes(id), id);
});

test('in a box already set up, the Jet Diver moves to the bag once, and a move of his afterwards stands', () => {
  // A box set up 12/10-12/19 had it in the striper box.
  let saved = newBoat(TACKLE_INVENTORY);
  saved = moveBait(saved, 'diver_jet_20', 'striper');
  delete saved.movesApplied;
  const r = reconcileBoat(saved, TACKLE_INVENTORY).boat;
  assert.ok(r.trays.find((t) => t.id === 'plastics').items.includes('diver_jet_20'));
  assert.ok(!r.trays.find((t) => t.id === 'striper').items.includes('diver_jet_20'));
  assert.ok(r.movesApplied.includes('diver_jet_20>plastics 2026-12-19'));
  // He puts it back in the striper box and saves: it stays there.
  const his = moveBait(r, 'diver_jet_20', 'striper');
  const again = reconcileBoat(his, TACKLE_INVENTORY).boat;
  assert.ok(again.trays.find((t) => t.id === 'striper').items.includes('diver_jet_20'));
  // One he left at home goes in the bag too: he said where it rides.
  const home = reconcileBoat({ ...moveBait(saved, 'diver_jet_20', 'home'), movesApplied: [] }, TACKLE_INVENTORY).boat;
  assert.ok(home.trays.find((t) => t.id === 'plastics').items.includes('diver_jet_20'));
});
