// A colour can ride apart from its bait.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-11-30, evening: he sent a photo of the tackle bag he carries ("This is what is in the tackle bag I carry with
// me"): the BioBait Shadow Swimmers, the Sea Shads, the Cocahoe, both Ripple Shads, the Suicide Shad, a Down South pack
// and a Mafimoea box of loose paddle tails. A tray held box entries, and one entry ("Swimbait 4"") is many packs, most of
// them at home, so a plan could still name a Keitech or a DieZel colour with only the bag aboard. Asked whether trays
// should take single colours, and whether to add the box's pink and teal paddle tails: "sure".
//
// What these hold:
//   1. one colour sent home leaves the plan's list, the rest of its bait stays;
//   2. a colour put in a tray aboard rides even when its bait's tray stays home;
//   3. back with its bait clears the exception, and moving the bait drops exceptions that now say the same place;
//   4. an exception for a colour or a bait no longer in the box is dropped;
//   5. a colour tied on stays on the list wherever it lives;
//   6. the prompt offers only the colours aboard;
//   7. the pink and teal paddle tails are in the box; the card draws the colour lists.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TACKLE_INVENTORY, colorsOf } from '../js/data/tackle-inventory.js';
import { newBoat, moveBait, moveColour, colourPlace, placeOf, aboardInventory, reconcileBoat, boatSaid }
  from '../js/utils/on-the-boat.js';
import { buildPlanRequest } from '../js/modules/plan-prompt.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SW4 = 'Swimbait 4" – Jighead';
const SW38 = 'Swimbait 3.8" – Jighead';
const namesOf = (list, name) => (list.find((l) => l.name === name) || { colors: [] }).colors.map((c) => c.name);

describe('a colour can ride apart from its bait', () => {
  it('sends one colour home and keeps the rest of its bait on the list', () => {
    let boat = newBoat(TACKLE_INVENTORY);
    assert.equal(placeOf(boat, 'swimbait_4_0in'), 'plastics');
    boat = moveColour(boat, 'swimbait_4_0in', 'Smallmouth Magic', 'home');
    assert.equal(colourPlace(boat, 'swimbait_4_0in', 'Smallmouth Magic'), 'home');
    assert.equal(colourPlace(boat, 'swimbait_4_0in', 'Live Sardine'), 'plastics');
    const four = namesOf(aboardInventory(TACKLE_INVENTORY, boat), SW4);
    assert.ok(four.includes('Live Sardine') && !four.includes('Smallmouth Magic'));
    assert.equal(four.length, colorsOf(SW4).length - 1);
    assert.equal(boatSaid(boat), true, 'a colour left home is something he said');
    // the box itself is untouched
    assert.ok(colorsOf(SW4).some((c) => c.name === 'Smallmouth Magic'));
  });

  it('carries a colour put in a tray aboard even when its bait stays home', () => {
    let boat = newBoat(TACKLE_INVENTORY);
    boat = moveBait(boat, 'swimbait_4_0in', 'other');
    boat = { ...boat, aboard: ['deep', 'striper', 'arig', 'plastics'] };
    assert.ok(!aboardInventory(TACKLE_INVENTORY, boat).some((l) => l.name === SW4), 'its tray is home');
    boat = moveColour(boat, 'swimbait_4_0in', 'Live Sardine', 'plastics');
    boat = moveColour(boat, 'swimbait_4_0in', 'Butt Naked', 'plastics');
    assert.deepEqual(namesOf(aboardInventory(TACKLE_INVENTORY, boat), SW4).sort(), ['Butt Naked', 'Live Sardine']);
  });

  it('clears an exception that says the same place as its bait', () => {
    let boat = newBoat(TACKLE_INVENTORY);
    boat = moveColour(boat, 'swimbait_4_0in', 'Pinfish', 'home');
    boat = moveColour(boat, 'swimbait_4_0in', 'Pinfish', 'plastics');
    assert.deepEqual(boat.colours, {}, 'back with its bait');
    boat = moveColour(boat, 'swimbait_4_0in', 'Pinfish', 'home');
    boat = moveColour(boat, 'swimbait_4_0in', 'Live Sardine', 'striper');
    boat = moveBait(boat, 'swimbait_4_0in', 'home');
    assert.deepEqual(boat.colours, { swimbait_4_0in: { 'Live Sardine': 'striper' } }, 'Pinfish now just goes with it');
    assert.equal(colourPlace(boat, 'swimbait_4_0in', 'Pinfish'), 'home');
  });

  it('drops an exception for a colour or a bait the box no longer has', () => {
    const boat = { ...newBoat(TACKLE_INVENTORY),
      colours: { swimbait_4_0in: { 'Live Sardine': 'home', 'no such colour': 'home' }, gone_bait: { x: 'home' },
                 swimbait_6in: { 'Smoky Shad': 'tray-removed' } } };
    const { boat: b } = reconcileBoat(boat, TACKLE_INVENTORY);
    assert.deepEqual(b.colours.swimbait_4_0in, { 'Live Sardine': 'home' });
    // what is left beside it is the calendar baits he said ride in the striper box (HIS_MOVES, 12/24)
    assert.deepEqual(Object.keys(b.colours).sort(), ['inline_small', 'lipless_3in', 'swimbait_4_0in']);
  });

  it('keeps a colour tied on, wherever it lives', () => {
    let boat = newBoat(TACKLE_INVENTORY);
    boat = moveColour(boat, 'swimbait_4_0in', 'Live Sardine', 'home');
    boat = moveColour(boat, 'swimbait_4_0in', 'Pinfish', 'home');
    boat = { ...boat, rods: { R3: { lure: SW4, color: 'Live Sardine' } } };
    const four = namesOf(aboardInventory(TACKLE_INVENTORY, boat), SW4);
    assert.ok(four.includes('Live Sardine'), 'tied on');
    assert.ok(!four.includes('Pinfish'), 'still home');
  });

  it('offers the plan only the colours aboard', () => {
    let boat = newBoat(TACKLE_INVENTORY);
    for (const c of colorsOf(SW4)) {
      if (!/^Live |Butt Naked|Pearl\/Chart Tail|Plum\/Chart Tail|Glow\/Chartreuse|Chartreuse\/Pearl/.test(c.name)) {
        boat = moveColour(boat, 'swimbait_4_0in', c.name, 'home');
      }
    }
    const inventory = aboardInventory(TACKLE_INVENTORY, boat);
    const p = buildPlanRequest({ water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', date: '2026-12-01', launchTime: '06:00',
      returnTime: '15:00', species: ['Striped Bass'], conditions: {}, tackle: inventory.map((l) => l.name), inventory,
      trollable: inventory.filter((l) => l.trollable).map((l) => l.name), candidates: [{ runId: 'a', depthFt: 20, lengthM: 1500 }] }).user;
    const line = (p.split('\n').find((x) => x.startsWith('- Swimbait 4in – Jighead: ')) || '');
    assert.match(line, /Live Sardine \[BioBait Shadow Swimmer 4in/);
    assert.match(line, /Butt Naked \[Saltwater Assassin Sea Shad 4in/);
    assert.doesNotMatch(line, /Smallmouth Magic|DieZel|Keitech|Green Pumpkin Disco/);
    // with nothing moved, the whole box as before
    const whole = buildPlanRequest({ water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', date: '2026-12-01', launchTime: '06:00',
      returnTime: '15:00', species: ['Striped Bass'], conditions: {}, tackle: TACKLE_INVENTORY.map((l) => l.name),
      trollable: TACKLE_INVENTORY.filter((l) => l.trollable).map((l) => l.name), candidates: [{ runId: 'a', depthFt: 20, lengthM: 1500 }] }).user;
    assert.match(whole, /- Swimbait 4in – Jighead: .*Smallmouth Magic/);
  });

  it('has the pink and teal paddle tails, and the card draws the colour lists', () => {
    const c = colorsOf(SW38).filter((x) => x.bag === 'Mafimoea box (loose)').map((x) => x.name);
    assert.deepEqual(c, ['pink', 'teal flake']);
    const ui = read('js/modules/on-the-boat-ui.js');
    assert.match(ui, /data-boat-colour-move=/);
    assert.match(ui, /moveColour\(boat, id, name, t\.value\)/);
    assert.match(ui, /Colours from baits kept elsewhere/);
    assert.match(read('js/modules/plan-prompt.js'), /const coloursOn = \(n\) =>/);
  });
});
