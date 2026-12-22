// The laid day's run out goes down the lane between his ramp's docks before it turns, and its run home comes in by it.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22, with a screenshot of his Wateree plan at the ramp: the run out left his launch across the shore and
// over the end of the outside dock. The lane is ramp-line.js pastTheDocks(); this is layAreas() taking it (`rampOut`).
// The lake is the one in where-his-lines-go-in-and-his-turn-spot-set-the-sweeps.test.js cut to 3.3 km long, and a
// four hour day: four days laid on the whole of it ran past the suite's 45 s for one file on the GitHub runner
// (12/22), and only the run out is looked at here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.25, -79.98, 33.28], B20 = [-79.998, 33.2515, -79.982, 33.2785];
const B35 = [-79.996, 33.253, -79.984, 33.277], B45 = [-79.993, 33.256, -79.987, 33.274];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.9995, 33.265];
const lay = (o = {}) => layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                                   waterFt: [30, 43], fishFt: [20, 23], windowMin: 240, stopMin: 0, linesIn: [-79.9905, 33.262],
                                   cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00', ...o });

test('the run goes from the ramp to the end of the lane, then on', () => {
  const out = [-79.99925, 33.26533];                 // 43 m out, up the shore: not the way the run would have gone
  const day = lay({ rampOut: out });
  assert.ok(!day.error, day.error);
  const c = day.areas[0].run.upCoords;
  assert.deepEqual(c[0], RAMP);
  assert.deepEqual(c[1], out);
  assert.ok(c.length >= 3);
  assert.ok(metres(c[c.length - 1], [-79.9905, 33.262]) <= 25, 'and still to where his lines go in');
});

test('with no docks measured, or a lane that is not on the chart, it leaves the ramp as it did', () => {
  const plain = lay().areas[0].run.upCoords;
  assert.deepEqual(lay({ rampOut: null }).areas[0].run.upCoords, plain);
  assert.deepEqual(lay({ rampOut: [-80.01, 33.265] }).areas[0].run.upCoords, plain);
});
