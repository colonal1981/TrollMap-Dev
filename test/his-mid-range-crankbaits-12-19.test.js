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
