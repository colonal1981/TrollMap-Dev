// What is in the water, and his A-rig built head by head on the rod (12/31).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/31, the night before a Wateree day: "Something to think about is a way to set what's tied on and in the
// water", on the "Tied on now" list ("That might work... And I could change out lures on that panel..."), with the line
// out ("Should I also have a way to set how much line i think is out?"); and "For the a rigs... I can put any jighead on
// any arm... Can we make it so that the app just says a rig then I choose what weights and then what swimbaits are
// where? Then compute it's weight from that... Like right now the a rig I was using had 4 1/2oz jigheads with 4 inch
// threadfin and the center is a 3/4oz underspin with the pearl and chartreuse with orange tail 4 inch bait from the
// trucsend bait card"; "4 outside I almost always rig the same... Let's just go simpler for now"; "Go ahead and build it
// that way ensuring I can actually choose the jigheads I have"; and, of both sketches, "I'm good with both sketches".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TACKLE_INVENTORY, lureByName, arigHeadChoices, arigBuilt, arigSlots, trailersFor, JIGHEADS_OWNED_OZ,
  ARIG_FRAME_OZ } from '../js/data/tackle-inventory.js';
import { depthWindow, LURE_KNOWLEDGE } from '../js/data/lure-knowledge.js';
import { aboardInventory, rodForPlan } from '../js/utils/on-the-boat.js';
import { LINE_CHOICES, colourSay, waterRods, waterLine, setBoatForWater, rodsInWaterNow, baitsInWaterNow,
  inWaterToday } from '../js/utils/in-the-water.js';
import { baitAt } from '../js/utils/live-fish.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const HIS_WEDNESDAY = () => arigBuilt('jighead_half', 'underspin_head_3quarter');

test('every jighead he owns and both his bare underspin heads can go on an A-rig arm', () => {
  const heads = arigHeadChoices();
  assert.deepEqual(heads.filter((h) => !h.underspin).map((h) => h.oz), JIGHEADS_OWNED_OZ);
  assert.deepEqual(JIGHEADS_OWNED_OZ, [0.25, 0.375, 0.5, 0.75, 1, 1.25, 1.5], 'his 8/30 list');
  assert.deepEqual(heads.filter((h) => h.underspin).map((h) => h.id), ['underspin_head_half', 'underspin_head_3quarter']);
  assert.equal(heads.find((h) => h.id === 'jighead_1_25oz').label, '1-1/4oz jighead');
});

test('his Wednesday A-rig weighs its frame and its five heads, the rig the A-rig depth was set on', () => {
  const rig = HIS_WEDNESDAY();
  assert.equal(rig.name, 'A-Rig – four 1/2oz heads, 3/4oz underspin middle (~4.35oz)');
  assert.equal(rig.weightOz, ARIG_FRAME_OZ + 4 * 0.5 + 0.75);
  assert.equal(rig.weightOz, LURE_KNOWLEDGE.umbrella_rig.sinksAs.rigOz, 'the 12/30 tap was on this rig');
  assert.deepEqual({ ...rig.headsOz }, { outside: 0.5, middle: 0.75 });
  assert.equal(lureByName(rig.name), rig, 'read back by its name, as the plan and the readout read a rod');
  assert.deepEqual(arigSlots(rig), { outside: 'jighead_half', middle: 'underspin_head_3quarter' });
  const w = depthWindow(rig, { speedMph: 2.0, leadFt: 115 });
  assert.deepEqual([w.min, w.max], [24, 28], 'as the sketch said: 3 1/2 colours at 2.0 mph');
});

test('a head pair that is one of the four set rigs is that rig, by its own name', () => {
  assert.equal(arigBuilt('jighead_half', 'jighead_half').id, 'arig_medium');
  assert.equal(arigBuilt('jighead_3quarter', 'jighead_1oz').id, 'arig_heavy');
  assert.equal(arigBuilt('jighead_3eighth', 'jighead_3eighth').id, 'arig_light');
  const five1 = arigBuilt('jighead_1oz', 'jighead_1oz');
  assert.equal(five1.name, 'A-Rig – five 1oz heads (~6.6oz)');
  assert.equal(lureByName(five1.name).weightOz, 6.6);
  assert.deepEqual(arigSlots(lureByName('A-Rig – five 1/2oz heads (~4.1oz)')), { outside: 'jighead_half', middle: 'jighead_half' });
  assert.equal(arigBuilt('jighead_half', 'no_such_head'), null, 'only heads he has');
});

test('his swimbaits are offered where they fit the head: the 4" threadfin outside, the Truscend orange tail in the middle', () => {
  const on = (oz, colour) => trailersFor(oz).some((t) => t.name === 'Swimbait 4" – Jighead' && t.colors.some((c) => c.name === colour));
  assert.ok(on(0.5, 'Live Threadfin Shad'));
  assert.ok(on(0.75, 'chartreuse/pearl, orange tail'));
});

test('a built A-rig tied on goes to the plan with its trailers, in the baits it may keep', () => {
  const rig = HIS_WEDNESDAY();
  const trailers = { outside: { lure: 'Swimbait 4" – Jighead', color: 'Live Threadfin Shad' },
                     middle: { lure: 'Swimbait 4" – Jighead', color: 'chartreuse/pearl, orange tail' } };
  const p = rodForPlan({ id: 'R5', lure: rig.name, color: '', trailers }, 'snap');
  assert.equal(p.lure, rig.name);
  assert.deepEqual(p.trailers, trailers);
  const boat = { trays: [{ id: 'arig', name: 'A-rig boxes', items: ['arig_medium'] }], aboard: ['arig'], home: [], colours: {},
                 rods: { R5: { lure: rig.name, color: '', trailers } } };
  assert.ok(aboardInventory(TACKLE_INVENTORY, boat).some((l) => l.name === rig.name && l.weightOz === 4.35));
});

const DAY = '2027-01-01';
const CRANKS = () => ({
  waterDay: DAY,
  rods: {
    R1: { lure: 'Freedom Tackle Ultra Diver Shad 80', color: 'chartreuse/white', inWater: true, lineFt: 131 },
    R2: { lure: 'Reef Runner Deep Diver 800', color: 'Chrome Joker', inWater: true },
    R4: { lure: 'Bomber Super Pogy 1-1/4oz (hi p mullet)', color: 'hi-p mullet' },
  },
});

test('the line out is in colours of his colour line, half a colour at a time', () => {
  // whole colours only since 1/2/27 (his 12/31: "no half of a color is difficult to judge"); a half said before still reads
  assert.equal(LINE_CHOICES.length, 6);
  assert.deepEqual(LINE_CHOICES.slice(0, 3).map((c) => c.colours), [1, 2, 3]);
  assert.equal(colourSay(131), '4 colours (131 ft)');
  assert.equal(colourSay(82), '2\u00bd colours (82 ft)');
  assert.equal(colourSay(16), '\u00bd colour (16 ft)');
  assert.equal(colourSay(100), '100 ft', 'a length off the list is said in feet');
});

test('the rods ticked in the water count that day only, with his line out', () => {
  const boat = CRANKS();
  const rods = waterRods(boat, {}, DAY);
  assert.deepEqual(rods.map((r) => [r.id, r.lure, r.leadFt]),
    [['R1', 'Freedom Tackle Ultra Diver Shad 80', 131], ['R2', 'Reef Runner Deep Diver 800', null]]);
  assert.ok(inWaterToday(boat, 'R1', DAY) && !inWaterToday(boat, 'R4', DAY));
  assert.deepEqual(waterRods(boat, {}, '2027-01-02'), [], 'another day starts again from the plan');
  assert.equal(waterLine(rods), 'RODS in the water: R1 Freedom Tackle Ultra Diver Shad 80, chartreuse/white, on 4 colours (131 ft); '
    + 'R2 Reef Runner Deep Diver 800, Chrome Joker, line out not said');
  assert.match(waterLine([]), /none said/);
});

test('the readout sets the fish against his A-rig where his line out puts it', () => {
  const rig = HIS_WEDNESDAY();
  const boat = { waterDay: DAY, rods: { R5: { lure: rig.name, color: '', inWater: true, lineFt: 115 } } };
  const [row] = waterRods(boat, {}, DAY);
  const b = baitAt(row, 2.0, 40);
  assert.deepEqual([b.lo, b.hi, b.leadFt], [24, 28, 115]);
  setBoatForWater(boat);
  assert.deepEqual(rodsInWaterNow(DAY).map((r) => r.id), ['R5']);
  assert.deepEqual(baitsInWaterNow(DAY), [rig.name], 'the catch log offers it first');
  setBoatForWater(null);
  assert.deepEqual(rodsInWaterNow(DAY), []);
});

test('the card, the readout and the catch log read it', () => {
  const ui = read('../js/modules/on-the-boat-ui.js');
  for (const k of ['data-boat-water', 'data-boat-line', 'data-boat-head', 'A-Rig (your frame, 4 blades', 'RUN_MPH']) assert.ok(ui.includes(k), k);
  assert.match(ui, /keepLine\(wl, 'in'\)/, 'a day-log line each time it changes');
  const panel = read('../js/modules/autopilot-panel.js');
  const rodsNow = panel.slice(panel.indexOf('function rodsNow()'), panel.indexOf('function onArch('));
  assert.ok(rodsNow.indexOf('rodsInWaterNow()') >= 0 && rodsNow.indexOf('rodsInWaterNow()') < rodsNow.indexOf('timelineOf('),
    'what he says is in the water comes before the plan');
  assert.match(read('../js/modules/catch-journal.js'), /baitsInWaterNow\(\)/);
});
