// Personal use only, not for distribution or resale; not for navigation.
//
// HIS CHRISTMAS PRESENTS, AND THE NINE HE KEPT FROM THE ADVENT CALENDAR.
//
// Ryan, 12/15: "I have a bunch of stuff I will show you after Christmas. It can all go up together". 12/24, of the
// PLUSINNO calendar's nine: "i will add all of these ... to the striper box on the boat when you do get around to adding
// them to the app". 12/25, with photos of the packages: "Christmas presents". The spoons' weight and length are off his
// screenshot of the order, the two Yo-Zuris' colours off the backs of their boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, lureByName, colorInBox, trailersFor, JIGHEADS_OWNED_OZ } from '../js/data/tackle-inventory.js';
import { requiresInlineWeight, depthWindow, unruledActionTypes } from '../js/data/lure-knowledge.js';
import { newBoat, reconcileBoat, moveBait, moveColour, colourPlace, aboardInventory } from '../js/utils/on-the-boat.js';
import { buildPlanRequest } from '../js/modules/plan-prompt.js';

const byId = (id) => TACKLE_INVENTORY.find((l) => l.id === id);
const names = (id) => byId(id).colors.map((c) => `${c.name} ${c.n}`);
const colour = (id, name) => byId(id).colors.find((c) => c.name === name);

// id: [name, type, oz, trolls, colours]
const NEW = {
  spoon_sexy_55: ['Strike King Sexy Spoon 5.5" 1.3oz (SSPN5.5)', 'flutter_spoon', 1.3, true, ['Green Gizzard Shad 1']],
  spoon_proberos_47: ['PROBEROS Scale Spoon 4.7" 1.9oz (tinsel treble)', 'flutter_spoon', 1.9, true,
    ['firetiger 1', 'gold 1', 'silver 1', 'blue/silver, chartreuse stripe 1', 'chartreuse 1']],
  underspin_head_half: ['Underspin Head 1/2oz (willow blade)', 'underspin', 0.5, true, ['white, chartreuse eye 6']],
  underspin_head_3quarter: ['Underspin Head 3/4oz (willow blade)', 'underspin', 0.75, true,
    ['brown back/white 5', 'red/black 5', 'blue back/pearl 5', 'chartreuse/white 5', 'black back/silver 5']],
  bucktail_xfishman_1oz: ['XFISHMAN Bucktail Jig 1oz', 'bucktail', 1, true, ['White 3']],
  tw_yozuri_pencil_135: ['Yo-Zuri 3D Inshore Pencil Popper 135mm 1oz', 'topwater_cast', 1, false, ['Silver Black 1', 'Ghost Shad 1']],
  tw_cordell_pencil_c66: ['Cotton Cordell Pencil Popper 6" 1oz (C66)', 'topwater_cast', 1, false, ['Bone 1']],
  paddle_mudskipper: ['Rigged Mudskipper Paddle Tail 2.75" 1/4oz', 'cast_only', 0.25, false, ['black 1', 'clear w/ silver flake 1']],
};

test('each new bait is in the box by its own name, weight and colours, and a plan naming it gets that one', () => {
  for (const [id, [name, type, oz, trolls, colours]] of Object.entries(NEW)) {
    const l = byId(id);
    assert.ok(l, id);
    assert.equal(l.name, name);
    assert.equal(l.type, type, id);
    assert.equal(l.weightOz, oz, id);
    assert.equal(l.trollable, trolls, id);
    assert.equal(l.castable, true, id);
    assert.deepEqual(names(id), colours, id);
    assert.equal(lureByName(name).id, id);
  }
  assert.deepEqual(unruledActionTypes(TACKLE_INVENTORY), []);
  // the ones they sit beside are still themselves
  assert.equal(lureByName('SPRO Prime Bucktail Jig 1oz (SBTJ-1)').id, 'bucktail_1oz');
  assert.equal(lureByName('Popper / Chugger').id, 'tw_popper');
  assert.equal(lureByName('Underspin Jig (Flashy Swimmer)').id, 'underspin_owner');
});

// Ryan, 12/25: "those 1.9 oz spoons. Would they troll ok without an extra weight. They are shaped like a flutter spoons but
// thicker". Bare they ride high, so the plan is never given a depth for one without its weight.
test('the Sexy Spoon and the PROBEROS spoons go behind a weight like his Nichols, and have no depth without one', () => {
  for (const id of ['spoon_sexy_55', 'spoon_proberos_47']) {
    assert.equal(requiresInlineWeight(byId(id).type), true, id);
    assert.equal(depthWindow(byId(id), { speedMph: 2, leadFt: 75 }).mode, 'needs_weight', id);
    const w = depthWindow({ ...byId(id), inlineWeightOz: 2 }, { speedMph: 2, leadFt: 75 });
    // behind his 2 oz on 75 ft: the 1/2 oz spoon about 25-29 on his DASEE (0.26 mm, an estimate), a foot less on 0.28
    assert.ok(w.min >= 18 && w.max <= 29, `${id} ${w.min}-${w.max}`);
  }
});

test('the presents that are colours of baits he has: the Hit Sticks and the three packs of paddle tails', () => {
  assert.equal(colour('cb_hitstick_12', 'Black Silver').n, 2);
  assert.equal(colorInBox('Berkley Deep Hit Stick 12', 'black silver').name, 'Black Silver');
  assert.equal(colorInBox('Berkley Deep Hit Stick 12', 'black gold').name, 'Black Gold');
  // 100 mm each, the length the 4" Truscend card is
  assert.deepEqual(colour('swimbait_4_0in', 'Electric Blue Chartreuse'),
    { name: 'Electric Blue Chartreuse', n: 12, bag: 'LURITHM Pulse Rib Shad 3.9"' });
  assert.equal(colour('swimbait_4_0in', 'blue-grey back, pearl belly').n, 5);
  assert.equal(colorInBox('Swimbait 4" – Jighead', 'electric blue chartreuse').bag, 'LURITHM Pulse Rib Shad 3.9"');
  assert.equal(colorInBox('Swimbait 4" – Jighead', 'chartreuse/blue').bag, 'g-Ratt Thin Swim 4" (thin body)');
  const aq = byId('swimbait_3_0in').colors.filter((c) => /^Aquilium/.test(c.bag || ''));
  assert.equal(aq.length, 7);
  assert.ok(aq.every((c) => c.n === 1), 'one of each');
});

test('the calendar\'s nine: seven are colours of baits he has, two are a bait of their own', () => {
  assert.equal(colour('lipless_3in', 'blue back/silver w/ black spots').n, 1);
  assert.equal(colour('inline_small', 'green/yellow dotted, green tail, gold blade').n, 1);
  assert.equal(colour('inline_small', 'chartreuse/orange beads, firetiger blade').n, 1);
  for (const n of ['silver scale, fish shape', 'gold scale', 'blue/white w/ red dots', 'red w/ gold dots']) {
    assert.equal(colour('spoon_small_cast', n).n, 1, n);
  }
  assert.equal(byId('paddle_mudskipper').colors.reduce((s, c) => s + c.n, 0), 2);
});

// His picture of the second tray, 12/25: the PROBEROS spoons, the Sexy Spoon, the three white bucktails, the two Yo-Zuris, the
// Cordell and the bone spook.
const IN_TRAY_2 = ['bucktail_xfishman_1oz', 'spoon_proberos_47', 'spoon_sexy_55', 'tw_cordell_pencil_c66', 'tw_walker', 'tw_yozuri_pencil_135'];
/** A box as his was before the second tray: five trays, and none of the moves made. */
const beforeTheTray = (inventory) => {
  const b = newBoat(inventory);
  const extra = b.trays.find((t) => t.id === 'striper2').items;
  const trays = b.trays.filter((t) => t.id !== 'striper2').map((t) => (t.id === 'other' ? { ...t, items: [...t.items, ...extra] } : t));
  return { ...b, trays, aboard: trays.map((t) => t.id), movesApplied: [] };
};
const THREE = [['lipless_3in', 'blue back/silver w/ black spots'], ['inline_small', 'green/yellow dotted, green tail, gold blade'],
  ['inline_small', 'chartreuse/orange beads, firetiger blade']];

// 12/25: "they are in there along with the other small spoons from the advent calendar I just put all of them in there",
// "The poppers are going in the striper box so that they are on the water with me. The bone colored spook is in there too".
test('in his box, already set up, what he put in the striper box goes there and nothing else moves', () => {
  // As it is before this: none of the new baits placed, his lipless and the spook in the other boxes, his small spoons home.
  const before = TACKLE_INVENTORY.filter((l) => !NEW[l.id]);
  let boat = beforeTheTray(before);
  boat = moveBait(moveBait(moveBait(boat, 'lipless_3in', 'other'), 'spoon_small_cast', 'home'), 'tw_walker', 'other');
  const r = reconcileBoat(boat, TACKLE_INVENTORY);
  assert.equal(r.added, Object.keys(NEW).length);
  for (const [id, name] of THREE) assert.equal(colourPlace(r.boat, id, name), 'striper', name);
  assert.equal(colourPlace(r.boat, 'lipless_3in', 'red craw'), 'other');
  for (const c of byId('spoon_small_cast').colors) assert.equal(colourPlace(r.boat, 'spoon_small_cast', c.name), 'striper', c.name);
  const tray = (id) => r.boat.trays.find((t) => t.id === id).items;
  for (const id of ['paddle_mudskipper', 'spoon_small_cast']) assert.ok(tray('striper').includes(id), id);
  // "The underspins I left in [their] boxes and put them in the bag that goes with me that has all the soft plastics in it"
  for (const id of ['underspin_head_half', 'underspin_head_3quarter']) assert.ok(tray('plastics').includes(id), id);
  // THE SECOND TRAY, off his picture of it: nothing else is in it, it sits by the striper box and it is on the boat.
  assert.deepEqual([...tray('striper2')].sort(), IN_TRAY_2);
  assert.deepEqual(r.boat.trays.map((t) => t.id), ['deep', 'striper', 'striper2', 'arig', 'plastics', 'other']);
  assert.equal(r.boat.trays.find((t) => t.id === 'striper2').name, 'Striper box 2');
  assert.ok(r.boat.aboard.includes('striper2'));
  assert.ok(tray('other').includes('tw_popper'), 'his other topwaters stay put');
  // With only the striper box aboard, the one lipless is on the boat and his other thirty are not.
  const on = aboardInventory(TACKLE_INVENTORY, { ...r.boat, aboard: ['striper'] });
  assert.deepEqual(on.find((l) => l.id === 'lipless_3in').colors.map((c) => c.name), ['blue back/silver w/ black spots']);
  assert.equal(on.find((l) => l.id === 'spoon_small_cast').colors.length, 9);
  // A box set up from scratch puts them there too.
  const fresh = newBoat(TACKLE_INVENTORY).trays;
  assert.deepEqual([...fresh.find((t) => t.id === 'striper2').items].sort(), IN_TRAY_2);
  assert.ok(fresh.find((t) => t.id === 'striper').items.includes('spoon_small_cast'));
});

test('the second tray is put in once: renamed or removed, it stays as he leaves it', () => {
  const first = reconcileBoat(beforeTheTray(TACKLE_INVENTORY), TACKLE_INVENTORY).boat;
  const renamed = { ...first, trays: first.trays.map((t) => (t.id === 'striper2' ? { ...t, name: 'Poppers and big spoons' } : t)) };
  const again = reconcileBoat(renamed, TACKLE_INVENTORY).boat;
  assert.equal(again.trays.filter((t) => t.id === 'striper2').length, 1);
  assert.equal(again.trays.find((t) => t.id === 'striper2').name, 'Poppers and big spoons');
  // Removed on the card, its baits go home (on-the-boat-ui.js) and it does not come back.
  const items = first.trays.find((t) => t.id === 'striper2').items;
  const removed = { ...first, trays: first.trays.filter((t) => t.id !== 'striper2'), aboard: first.aboard.filter((x) => x !== 'striper2'),
    home: [...first.home, ...items] };
  const after = reconcileBoat(removed, TACKLE_INVENTORY).boat;
  assert.ok(!after.trays.some((t) => t.id === 'striper2'));
  for (const id of items) assert.ok(after.home.includes(id), id);
});

test('the nine are placed once: a move of his afterwards stands', () => {
  const first = reconcileBoat({ ...newBoat(TACKLE_INVENTORY), movesApplied: [] }, TACKLE_INVENTORY).boat;
  const his = moveColour(first, 'lipless_3in', 'blue back/silver w/ black spots', 'other');
  assert.equal(colourPlace(reconcileBoat(his, TACKLE_INVENTORY).boat, 'lipless_3in', 'blue back/silver w/ black spots'), 'other');
});

test('a bare underspin head has the plan say which of his swimbaits goes on it, off the boat\'s own list', () => {
  const ask = (tackle) => buildPlanRequest({
    water: 'Lake Moultrie, SC', ramp: 'Short Stay', date: '2026-12-26', launchTime: '11:00', returnTime: '17:00',
    species: ['Striped Bass'], conditions: {}, tackle, trollable: TACKLE_INVENTORY.filter((l) => l.trollable).map((l) => l.name),
    candidates: [{ runId: 'a', depthFt: 30, lengthM: 1500 }],
  }).user;
  const all = TACKLE_INVENTORY.map((l) => l.name);
  const p = ask(all);
  assert.match(p, /A BARE HEAD NEEDS A PLASTIC/);
  const lineFor = (oz) => p.split('\n').find((l) => l.startsWith(`- Underspin Head ${oz} (willow blade): Swimbait`));
  for (const [said, oz] of [['1/2oz', 0.5], ['3/4oz', 0.75]]) {
    const line = lineFor(said);
    assert.ok(line, `the ${said} head names the bodies that fit it`);
    for (const t of trailersFor(oz)) {
      const n = t.name.split(' – ')[0];
      assert.ok(line.includes(n) || line.includes(n.replace(/"/g, '')), `${said} ${t.name}`);
    }
  }
  assert.match(lineFor('1/2oz'), /Swimbait 3\D/);
  assert.doesNotMatch(lineFor('1/2oz'), /Swimbait 5/);
  assert.match(lineFor('3/4oz'), /Swimbait 5/);
  assert.doesNotMatch(lineFor('3/4oz'), /Swimbait 3\D/, "a 3/4 oz hook tears a 3 inch body");
  assert.doesNotMatch(ask(all.filter((n) => !/^Underspin Head/.test(n))), /A BARE HEAD NEEDS A PLASTIC/);
  // It is a head with a blade, not one more plain jighead for the picker.
  for (const w of [0.5, 0.75]) assert.equal(JIGHEADS_OWNED_OZ.filter((x) => x === w).length, 1);
});
