// A turn spot is for the sweeps near it.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-04. Ryan: "before i set the turn around and lines in spots the plan layed the loop much faster... once i set
// those locations that is when the laying of loop took much longer... like went from 10-15 seconds to whatever it takes
// now". Measured on his day (four areas from Clearwater): 37 s without his spots, 96 s with them, 61 s of it one sweep:
// his island spot, set for his sweeps from Clearwater (2.6 km), was pulling the Wateree Dam area's way up the lake out to
// it, 5 km and past Clearwater. His word: "go ahead with the fix".
//
// What these hold (plan-areas.js, sweepCandidates(), TURN_SPOT_FROM_M):
//   1. the area at his landing (where his lines go in, or at the ramp itself) takes his spots wherever they are: they are
//      his sweeps' from there;
//   2. another area takes a spot only where its sweeps go out within a sweep and Farther (4 km) of it; past that, that
//      way's sweep turns SWEEP_OUT_M out, as before he set any.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits, SWEEP_OUT_M, SWEEP_FARTHER_M, TURN_SPOT_FROM_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

// The long lake of the sweeps tests: 1.9 km by 14 km, the ramp half way up the west shore; a second area 5 km down it.
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.9995, 33.265];
// up the lake from the ramp, 4.5 km: his spot for the sweeps from his landing
const UP = { id: 'up', at: [-79.9945, 33.3055] };
const DAY = layAreas({ ramp: RAMP, daFeatures: LAKE,
                       places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }, { at: [-79.995, 33.222], name: 'Down the lake', n: 3, why: 'x' }],
                       waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0, turnSpots: [UP],
                       cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00' });

test('the area at his landing takes his spot wherever it is; another area only within a sweep and Farther of it', () => {
  assert.ok(!DAY.error, DAY.error);
  assert.equal(TURN_SPOT_FROM_M, SWEEP_OUT_M + SWEEP_FARTHER_M);
  const home = DAY.areas.find((a) => a.name === 'By the ramp'), down = DAY.areas.find((a) => a.name === 'Down the lake');
  assert.ok(home && down, (DAY.areas || []).map((a) => a.name).join(', '));
  const up = (a) => a.laps.find((l) => l.sweep && l.sweep.farEnd[1] > l.sweep.start[1]);
  // 1. his landing's area: the sweep up the lake turns at his spot, out past the usual distance
  const h = up(home);
  assert.ok(metres(h.sweep.start, UP.at) > TURN_SPOT_FROM_M - 500, `${Math.round(metres(h.sweep.start, UP.at))} m`);
  assert.equal(h.sweep.turnSpot && h.sweep.turnSpot.id, 'up');
  assert.ok(metres(h.sweep.farEnd, UP.at) < 450, `${Math.round(metres(h.sweep.farEnd, UP.at))} m from his spot`);
  // 2. the area down the lake, its sweeps going out 8 km and more from it: its way up turns SWEEP_OUT_M out
  const d = up(down);
  assert.ok(d, 'a sweep up the lake from the area down it');
  assert.ok(metres(d.sweep.start, UP.at) > TURN_SPOT_FROM_M);
  assert.equal(d.sweep.turnSpot, null, 'his spot does not set it');
  assert.ok(d.sweep.outM <= SWEEP_OUT_M + 300, `out ${d.sweep.outM} m`);
});
