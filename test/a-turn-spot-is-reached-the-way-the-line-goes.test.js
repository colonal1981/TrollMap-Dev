// A turn spot is reached the way the line goes, however far round that is, and one that cannot be is said.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-24. Ryan, putting his west turn spot from Short Stay on the flat across Moultrie's basin where six of his
// stripers came from on 1/25/25: "it didn't work". The planner looked no farther along the line than 1.6 times the straight
// way to a spot and 1.5 km; along the dam and up the other side it is about 4 miles to one 1.7 miles off, so the spot was
// let go without a word and the sweeps turned 2.5 km out. His word on that: "i would rather drop that second sweep then
// turn where it tried to turn me".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits, spotsOffSaid, SWEEP_OUT_M, SWEEP_FARTHER_M, TURN_SPOT_REACH_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

const band = (ft, outer, inner) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [outer, [...inner].reverse()] : [outer] } });
// A lake shaped like a U: the ramp at the top of the east arm, his spot at the top of the west one, land between.
const W = -80.02, E = -79.995, S = 33.22, N = 33.25, X1 = -80.0125, X2 = -80.0025, Y1 = 33.2265;
const U = (d) => [[W + d, S + d], [E - d, S + d], [E - d, N - d], [X2 + d, N - d], [X2 + d, Y1 - d], [X1 - d, Y1 - d], [X1 - d, N - d], [W + d, N - d], [W + d, S + d]];
const LAKE = [band(10, U(0), U(0.0005)), band(20, U(0.0005), U(0.001)), band(35, U(0.001), U(0.002)), band(45, U(0.002))];
const RAMP = [-79.9956, 33.247];
const lay = (spot) => layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: RAMP, name: 'From the ramp', n: 0, why: 'x' }],
  waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '06:00',
  turnSpots: [spot] });

test('a spot across the land, reached only round the bottom of the U, is where the sweep turns', () => {
  const spot = { id: 'west', at: [-80.0165, 33.244] };
  const day = lay(spot);
  assert.ok(!day.error, day.error);
  const a = day.areas[0];
  const s = a.laps.map((l) => l.sweep).find((x) => x && x.turnSpot && x.turnSpot.id === 'west');
  assert.ok(s, 'a sweep to his spot');
  assert.ok(metres(s.farEnd, spot.at) <= TURN_SPOT_REACH_M, `${Math.round(metres(s.farEnd, spot.at))} m from his spot`);
  // the case itself: farther along the line than the old limit
  assert.ok(s.outM > Math.max(SWEEP_OUT_M, 1.6 * metres(s.start, spot.at)) + SWEEP_FARTHER_M, `${s.outM} m out`);
  assert.equal(a.spotsOff, undefined);
  assert.equal(spotsOffSaid(day), '');
});

test('a spot with no water of the sweeps by it is said, with where it is', () => {
  const day = lay({ id: 'dry', at: [-80.04, 33.235] });
  assert.ok(!day.error, day.error);
  assert.ok(day.areas[0].laps.every((l) => !(l.sweep && l.sweep.turnSpot)));
  assert.equal(day.areas[0].spotsOff.length, 1);
  assert.match(spotsOffSaid(day), /Your turn spot at 33\.23500, -80\.04000 is not used/);
});
