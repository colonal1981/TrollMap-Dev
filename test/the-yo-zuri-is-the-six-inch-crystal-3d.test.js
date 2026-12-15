// Personal use only, not for distribution or resale; not for navigation.
//
// THE YO-ZURI IN HIS BOX IS THE 6-INCH CRYSTAL 3D DEEP DIVER, RATED 20 FT.
//
// Ryan, 2026-12-15, in a store with the 130 mm in hand and a photo of his own: "This is what I have at home" (Yo-Zuri
// F1154-C4, Crystal 3D Minnow Deep Diver (F), 150 mm, 6 in, 40 g, 1-3/8 oz, "Range 6m / 20ft"), then "It's that exact
// color and size" and "Ok you can make the change to the tackle inventory". It had been listed as the 130 mm at 18-20 ft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, lureByName, replaceShippedBuiltins } from '../js/data/tackle-inventory.js';
import { ratedDepthOf } from '../js/data/lure-knowledge.js';

const yz = () => TACKLE_INVENTORY.find((l) => l.id === 'cb_yozuri_cmdd130');

test('his Yo-Zuri is the 6-inch Crystal 3D Deep Diver, 1-3/8 oz, 20 ft on the box', () => {
  assert.equal(yz().name, 'Yo-Zuri Crystal 3D Minnow Deep Diver 150mm');
  assert.equal(yz().weightOz, 1.375);
  assert.deepEqual(ratedDepthOf(yz()), { min: 16, max: 20 });
});

test('its colour is the one he has, by Yo-Zuri\'s name', () => {
  assert.deepEqual(yz().colors.map((c) => c.name), ['Silver Black']);
});

test('a plan or a catch written under the old name still finds it', () => {
  assert.equal(lureByName('Yo-Zuri Crystal Minnow Deep Diver 130mm')?.id, 'cb_yozuri_cmdd130');
  assert.equal(lureByName('Yo-Zuri Crystal 3D Minnow Deep Diver 150mm')?.id, 'cb_yozuri_cmdd130');
});

test('a box saved on a device takes the new name, weight and box depth; an entry he edited stays his', () => {
  const saved = [
    { id: 'cb_yozuri_cmdd130', name: 'Yo-Zuri Crystal Minnow Deep Diver 130mm', weightOz: 0.875,
      ratedDepthFt: { min: 18, max: 20 }, note: 'his own note' },
    { id: 'cb_yozuri_cmdd130', name: 'My Yo-Zuri', weightOz: 0.875, ratedDepthFt: { min: 18, max: 20 } },
  ];
  const r = replaceShippedBuiltins(saved);
  assert.equal(r.changed, 1);
  assert.equal(r.inventory[0].name, yz().name);
  assert.equal(r.inventory[0].weightOz, 1.375);
  assert.deepEqual(r.inventory[0].ratedDepthFt, { min: 16, max: 20 });
  assert.equal(r.inventory[0].note, 'his own note', 'anything else on it is kept');
  assert.deepEqual(r.inventory[1], saved[1], 'an edited entry is his');
});