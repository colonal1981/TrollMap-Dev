// The sweep to his turn spot is laid though the depth line breaks on the way there.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Out of the-sweep-is-held-over-the-range.test.js on 2026-12-24 as it was: a sweep that would miss his spot now goes over it
// (plan-areas.js, overSpot()), which makes this day about three times as long to lay, and that file ran past the suite's
// 45 s for one file on the GitHub runner.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });

// A long lake, 1.9 km by 14 km, stepping down to a 45 ft core.
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327];
const HUMP = [-79.9858, 33.255, -79.9852, 33.2556];
const RAMP = [-79.9995, 33.265];
const lay = (o = {}) => layAreas({ ramp: RAMP, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                                   waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                                   cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00', ...o });

test('the sweep to his turn spot is laid though the depth line breaks on the way there', () => {
  // the 35 and 45 ft water broken by 2 km of 60 ft across the whole of it, between where the lines go in and his spot
  const lake = [band(B10, B20, 10), band(B20, B35, 20),
    band([-79.996, 33.203, -79.984, 33.28], [-79.993, 33.206, -79.987, 33.2795], 35), band([-79.993, 33.206, -79.987, 33.2795], null, 45),
    band([-79.996, 33.30, -79.984, 33.327], [-79.993, 33.3005, -79.987, 33.324], 35), band([-79.993, 33.3005, -79.987, 33.324], null, 45),
    band([-79.996, 33.28, -79.984, 33.30], null, 60), band(HUMP, null, 12)];
  const d = lay({ daFeatures: lake, turnSpots: [{ id: 'past-the-deep', at: [-79.99, 33.31] }] });
  const a = d.areas[0];
  assert.ok(a.sweeps);
  const toSpot = a.laps.find((l) => l.sweep && l.sweep.turnSpot && l.sweep.turnSpot.id === 'past-the-deep');
  assert.ok(toSpot, 'the sweep to his spot');
  assert.ok(toSpot.sweep.held, 'held');
  const far = toSpot.legs[0].coords.at(-1);
  assert.ok(metres(far, [-79.99, 33.31]) < 500, `turns ${Math.round(metres(far, [-79.99, 33.31]))} m from his spot`);
});
