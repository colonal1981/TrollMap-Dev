// Personal use only, not for distribution or resale; not for navigation.
//
// THE LURES HE BOUGHT ON 12/7, AND COLOURS THAT REACH A BOX ALREADY SAVED.
//
// Ryan, on a work trip in Utah, of the lures he bought: "Going with these 4", with the two Flicker Minnow 11s, and of
// adding them to the box: "Go ahead". Each depth and weight is the one printed on its package (the Bandit's weight is
// Bandit's own, the card has none). A saved box kept each built-in's colours as they were when it went in, so a colour
// added in tackle-colors.js never reached it; refreshShippedColours() brings them up to date.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, lureByName, colorsOf, colorInBox, refreshShippedColours } from '../js/data/tackle-inventory.js';
import { ratedDepthOf, trollsBehindTheBoat } from '../js/data/lure-knowledge.js';
import { newBoat, reconcileBoat, moveBait } from '../js/utils/on-the-boat.js';

const byId = (id) => TACKLE_INVENTORY.find((l) => l.id === id);
const names = (l) => l.colors.map((c) => `${c.name} ${c.n}`);

test('the three new baits are in the box by name, with the depth and weight on their packages', () => {
  const dhj = byId('cb_rapala_dhj12');
  assert.equal(dhj.name, 'Rapala Down Deep Husky Jerk 12');
  assert.deepEqual(ratedDepthOf(dhj), { min: 8, max: 19 });     // "Swimming depth: 8-19'"
  assert.equal(dhj.weightOz, 0.5);                                // 15 g 1/2 oz
  assert.deepEqual(names(dhj), ['Gold 1', 'Pure Chrome 1']);

  const ws4 = byId('cb_bandit_ws4');
  assert.equal(ws4.name, 'Bandit Walleye Shad WS4');
  assert.deepEqual(ratedDepthOf(ws4), { min: 12, max: 14 });     // WS4, "Cranking depth 12-14 feet"
  assert.equal(ws4.weightOz, 0.75);
  assert.deepEqual(names(ws4), ['Sick Monkey 1']);

  const ss = byId('cb_scuttle_shad_25');
  assert.equal(ss.name, 'Bass Pro Walleye Angler Scuttle Shad 2.5"');
  assert.deepEqual(ratedDepthOf(ss), { min: 12, max: 16 });      // "Dive Depth: 12-16'"
  assert.equal(ss.weightOz, 0.5625);                              // 16 g, 9/16 oz
  assert.deepEqual(names(ss), ['Purplez Glow 1']);

  for (const l of [dhj, ws4, ss]) assert.equal(trollsBehindTheBoat(l), true, l.id);
});

test('the Flicker Minnow 11D has the two he bought, by Berkley\'s names', () => {
  assert.deepEqual(names(byId('cb_flicker_11d')),
    ['silver w/ dark back 1', 'firetiger 1', 'purple head, silver 1', 'Pink Lemonade 1', 'Slick Purple Bengal 1']);
  assert.equal(colorInBox('Berkley Flicker Minnow 11D', 'slick purple bengal').name, 'Slick Purple Bengal');
  assert.equal(colorInBox('Berkley Flicker Minnow 11D', 'Pink Lemonade').name, 'Pink Lemonade');
});

test('a plan naming any of them resolves to the right bait, never to the jointed Husky Jerk or the Walleye Deep', () => {
  assert.equal(lureByName('Rapala Down Deep Husky Jerk 12').id, 'cb_rapala_dhj12');
  assert.equal(lureByName('Rapala Jointed Deep Husky Jerk 12').id, 'cb_rapala_jdhj12');
  assert.equal(lureByName('Bandit Walleye Shad WS4').id, 'cb_bandit_ws4');
  assert.equal(lureByName('Bandit Walleye Deep').id, 'cb_bandit_wd');
  assert.equal(lureByName('Bass Pro Walleye Angler Scuttle Shad 2.5"').id, 'cb_scuttle_shad_25');
  assert.equal(colorInBox('Rapala Down Deep Husky Jerk 12', 'pure chrome').name, 'Pure Chrome');
  assert.deepEqual(colorsOf('Rapala Jointed Deep Husky Jerk 12').map((c) => c.name), ['firetiger']);
});

test('with the trays set up, each new bait goes into the deep diver trays, where he can move it', () => {
  const before = TACKLE_INVENTORY.filter((l) => !['cb_rapala_dhj12', 'cb_bandit_ws4', 'cb_scuttle_shad_25'].includes(l.id));
  let boat = moveBait(newBoat(before), 'cb_hitstick_9', 'home');
  const { boat: b2, added } = reconcileBoat(boat, TACKLE_INVENTORY);
  assert.equal(added, 3);
  const deep = b2.trays.find((t) => t.id === 'deep').items;
  for (const id of ['cb_rapala_dhj12', 'cb_bandit_ws4', 'cb_scuttle_shad_25']) assert.ok(deep.includes(id), id);
  assert.ok(b2.home.includes('cb_hitstick_9'), 'one he sent home stays home');
});

test('a box saved before a colour change takes the shipped colours; his own lures and current ones are left alone', () => {
  const shipped = (id) => JSON.parse(JSON.stringify(byId(id)));
  const flicker = { ...shipped('cb_flicker_11d'),
    colors: [{ name: 'silver w/ dark back', n: 1 }, { name: 'firetiger', n: 1 }, { name: 'purple head, silver', n: 1 }] };
  const hs12 = { ...shipped('cb_hitstick_12'),
    colors: [{ name: 'Black Gold', n: 3 }, { name: 'Slick Tennessee Shad', n: 1 }, { name: 'Pink Lemonade', n: 2 }] };
  const bandit = shipped('cb_bandit_wd');
  const his = { id: 'custom_1', name: 'his own', type: 'crankbait_mr', colors: [{ name: 'red', n: 1 }] };
  const noColours = { ...shipped('cb_hitstick_9') };
  delete noColours.colors;

  const r = refreshShippedColours([flicker, hs12, bandit, his, noColours]);
  assert.equal(r.changed, 3);
  assert.deepEqual(r.inventory[0].colors.map((c) => c.name).slice(-2), ['Pink Lemonade', 'Slick Purple Bengal']);
  assert.deepEqual(r.inventory[1].colors.find((c) => c.name === 'Pink Lemonade').n, 1);
  assert.equal(r.inventory[2], bandit, 'an entry already current is the same object');
  assert.equal(r.inventory[3], his, 'a lure he typed in is his');
  assert.deepEqual(r.inventory[4].colors.map((c) => c.name), ['Shake and Bake']);
  assert.equal(refreshShippedColours(r.inventory).changed, 0);
});

test('the two he bought 12/9: the Octane MinnowZ on the 3.8" swimbait, in its own pack, and a Bandit in Chartreuse Orange Belly', () => {
  // "I'm buying the zman and the bandit" (12/9, Sportsman's Warehouse).
  const z = byId('swimbait_3in').colors.find((c) => c.name === 'Sexy Shad');
  assert.deepEqual(z, { name: 'Sexy Shad', n: 5, bag: 'Z-Man Octane MinnowZ 3.8" (ElaZtech, own pack)' });
  assert.equal(colorInBox('Swimbait 3.8" – Jighead', 'sexy shad').name, 'Sexy Shad');
  const bandit = byId('cb_bandit_wd');
  assert.deepEqual(bandit.colors.find((c) => c.name === 'Chartreuse Orange Belly'), { name: 'Chartreuse Orange Belly', n: 1 });
  assert.equal(colorInBox('Bandit Walleye Deep', 'chartreuse orange belly').name, 'Chartreuse Orange Belly');
});

test('the Thin Swims on the 4" swimbait and the CullShads on the 5", bought 12/9', () => {
  // "All done add them and push" (12/9, Sportsman's Warehouse, Midvale and South Jordan).
  const four = byId('swimbait_4_0in').colors;
  for (const name of ['Chartreuse/Blue', 'Pearl White']) {
    assert.deepEqual(four.find((c) => c.name === name), { name, n: 5, bag: 'g-Ratt Thin Swim 4" (thin body)' });
  }
  assert.equal(colorInBox('Swimbait 4" – Jighead', 'pearl white').name, 'Pearl White');
  const five = byId('swimbait_5in').colors;
  for (const name of ['Hitch', 'HD Gizzard Shad']) {
    assert.deepEqual(five.find((c) => c.name === name), { name, n: 3, bag: 'Berkley PowerBait Unrigged CullShad 5"' });
  }
  assert.equal(colorInBox('Swimbait 5" – Jighead', 'gizzard shad').name, 'HD Gizzard Shad');
});
