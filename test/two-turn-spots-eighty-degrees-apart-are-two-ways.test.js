// Two turn spots eighty degrees apart are two ways.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-05, setting his turn spots from Short Stay on Moultrie: "I am trying to set turns but it keeps just messing it up
// and laying all kinds of craziness... i want the one at the wall to turn north and go to 33.25155 -80.01045 and the other
// one to go up here somewhere 33.26923 -79.99482". Seen from the landing the two are 80 degrees apart; a spot within a
// right angle of another counted as the same way, so the second he set replaced the first, and the planner laid one way
// all day. Now the same way is within SAME_WAY_DEG (45).
//
// What these hold:
//   1. a spot 80 degrees from another, seen from the landing, does not replace it; one 20 degrees off still does;
//   2. on a made-up L-shaped lake with the ramp in its corner, his two spots (about 70 degrees apart) give two sweeps, one
//      to each, fished one way then the other.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spotsItReplaces, SAME_WAY_DEG, TURN_KIND } from '../js/modules/turn-spots.js';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const SHORT_STAY = [-79.9887162, 33.2545187];
const rec = (id, lon, lat) => ({ id, kind: TURN_KIND, water: 'lake_moultrie', landing: 'Short Stay Boat Ramp', lon, lat });

test('his two Short Stay spots, 80 degrees apart, are two ways; one 20 degrees off is the same way', () => {
  assert.equal(SAME_WAY_DEG, 45);
  const west = rec('west', -80.01045, 33.25155), north = rec('north', -79.99482, 33.26923);
  assert.deepEqual(spotsItReplaces([west], north, SHORT_STAY), [], 'north does not replace west');
  assert.deepEqual(spotsItReplaces([north], west, SHORT_STAY), [], 'west does not replace north');
  const nearWest = rec('near-west', -80.0105, 33.2445); // about 20 degrees round from west, seen from the ramp
  assert.deepEqual(spotsItReplaces([west, north], nearWest, SHORT_STAY).map((r) => r.id), ['west']);
});

// An L: a west arm and a north arm meeting at the south-east corner, each shelving 10, 20, 35 ft to a 45 ft core.
const W = -80.03, E = -79.98, S = 33.2, NW = 33.22, WN = -80.0, NN = 33.25;
const L = (d) => [[W + d, S + d], [E - d, S + d], [E - d, NN - d], [WN + d, NN - d], [WN + d, NW - d], [W + d, NW - d], [W + d, S + d]];
const band = (ft, outer, inner) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [outer, [...inner].reverse()] : [outer] } });
const LAKE = [band(10, L(0), L(0.002)), band(20, L(0.002), L(0.004)), band(35, L(0.004), L(0.006)), band(45, L(0.006))];
const RAMP = [-79.9805, 33.2005];
const SPOTS = [{ id: 'west', at: [-80.025, 33.205] }, { id: 'north', at: [-79.995, 33.245] }];

test('on an L with the ramp in its corner, his two spots give a sweep to each, one way then the other', () => {
  const day = layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: RAMP, name: 'From the ramp', n: 0, why: 'x' }],
                         waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                         cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '06:00', turnSpots: SPOTS });
  assert.ok(!day.error, day.error);
  const area = day.areas[0];
  assert.ok(area.sweeps, 'sweeps');
  const toSpot = area.laps.map((l) => l.sweep.turnSpot && l.sweep.turnSpot.id).filter(Boolean).sort();
  assert.deepEqual(toSpot, ['north', 'west'], 'one sweep to each of his spots');
  const op = day.options.find((o) => / all day$/.test(o.label)) || day.options[0];
  const order = op.steps.find((x) => x.kind === 'area').lapList.map((l) => l.sweep.arm);
  assert.ok(order.includes('A') && order.includes('B'), order.join(' '));
  assert.notEqual(order[0], order[1], 'one way then the other');
});

// A strip running north and south past the ramp, with an arm going west off its south end: his one spot is at the end of
// the west arm, so the way to it runs south along the strip (the "dam") first. Seen from the ramp, the strip's water to the
// south is more than 45 degrees off the spot, but it is the spot's own way out: the other way is north.
const SW = -80.03, SE = -79.992, SS = 33.22, SN = 33.28, AX = -80.0, AN = 33.235;
const J = (d) => [[SW + d, SS + d], [SE - d, SS + d], [SE - d, SN - d], [AX + d, SN - d], [AX + d, AN - d], [SW + d, AN - d], [SW + d, SS + d]];
// A narrow strip (about 750 m across), so its water down to the west arm is one stretch, as the dam is from Short Stay.
const DAM_LAKE = [band(10, J(0), J(0.001)), band(20, J(0.001), J(0.002)), band(35, J(0.002), J(0.003)), band(45, J(0.003))];
const DAM_RAMP = [-79.9925, 33.25];

test('with one spot set, the other way is not the spot\'s own way out turned sooner', () => {
  const day = layAreas({ ramp: DAM_RAMP, daFeatures: DAM_LAKE, places: [{ at: DAM_RAMP, name: 'From the ramp', n: 0, why: 'x' }],
                         waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                         cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '06:00',
                         turnSpots: [{ id: 'west', at: [-80.025, 33.2275] }] });
  assert.ok(!day.error, day.error);
  const area = day.areas[0];
  assert.ok(area.sweeps, 'sweeps');
  assert.ok(area.laps.some((l) => l.sweep.turnSpot && l.sweep.turnSpot.id === 'west'), 'a sweep to his spot');
  for (const l of area.laps.filter((x) => !x.sweep.turnSpot)) {
    assert.ok(l.sweep.farEnd[1] > DAM_RAMP[1], `the other way turns at ${l.sweep.farEnd.map((v) => v.toFixed(4))}, north of the ramp, not down the way to his spot`);
  }
});
