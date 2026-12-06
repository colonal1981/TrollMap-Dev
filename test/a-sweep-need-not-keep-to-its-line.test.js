// A sweep's way out need not keep to its line.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-05, his first Moultrie day from Short Stay since the sweeps: "it looks like it runs all over the bottom end of
// the lake... with mostly transits in between... not sweeps like we made". Both sweeps had been dropped by the contour
// sweeps' rule that 75% of a way out sit within his steering band of the line (north along the wall 74%, south-west
// along the dam 53%), so the day fell back to loops with moves across the basin. Of dropping it for every sweep, since
// the held line keeps the legs over the range and off the floor whatever the line does: "option 2".
//
// What these hold, on a made-up lake whose line water is broken for 1.1 km north of the ramp by the deep core reaching
// the west shelf (so the way north is well under 75% on its line):
//   1. the day is sweeps both ways from where the lines go in, not loops;
//   2. the way north is held, goes on past the break, and never over water shallower than the floor.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const poly = (ft, outer, ...holes) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: [ring(outer), ...holes.map((h) => ring(h).reverse())] } });
// The long lake of the-day-is-sweeps-from-where-the-lines-go-in, with the 45 ft core reaching the west shelf at
// 33.275-33.285 N: the 35 ft water there is gone on the west side.
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const BREAK = [-79.996, 33.275, -79.993, 33.285];
const LAKE = [poly(10, B10, B20), poly(20, B20, B35), poly(35, B35, B45, BREAK), poly(45, B45), poly(45, BREAK)];
const RAMP = [-79.9995, 33.265];
const DAY = layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                       waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                       cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00' });
const AREA = (DAY.areas || [])[0];

test('the day is sweeps both ways from where the lines go in, though the way north leaves its line', () => {
  assert.ok(!DAY.error, DAY.error);
  assert.ok(AREA, 'an area');
  assert.ok(AREA.sweeps, 'sweeps, not loops with moves between them');
  assert.deepEqual([...new Set(AREA.laps.map((l) => l.sweep.arm))].sort(), ['A', 'B'], 'both ways from the ramp');
});

test('the way north is held, goes past the break, and never over water shallower than the floor', () => {
  const north = AREA.laps.find((l) => l.sweep.farEnd[1] > AREA.entry[1]);
  assert.ok(north, 'a sweep north');
  assert.ok(north.sweep.held, 'held over the range');
  assert.ok(north.sweep.farEnd[1] > BREAK[3], `its far end ${north.sweep.farEnd[1].toFixed(4)} is past the break`);
  assert.equal(north.sweep.floorFt, 30);
  for (const g of (north.legs || []).filter((x) => x && x.held)) {
    assert.ok(g.held.shallowestFt >= 30 - 0.01, `${g.half}: shallowest ${g.held.shallowestFt} ft`);
  }
});
