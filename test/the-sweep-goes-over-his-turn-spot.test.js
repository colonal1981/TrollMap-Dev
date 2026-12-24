// The sweep goes over his turn spot, not to the edge of the water short of it.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-24. Ryan, shown the sweep to the spot he set on Moultrie's flat turning 130 m off the six stripers he set it for:
// "looks like it turns before i ever get over the water the fish were in? you realize that i have to actually troll
// directly over that water and not turn around before it right?", with the line he wanted drawn on the picture: off the
// drop-off early, up over the fish, round just past them and back down beside it. The fish came from 24-29 ft and the
// sweeps never go over water under the reports' 28 ft, so it turned at the edge. His two spots on Wateree, which the sweeps
// already pass at 5 and 11 m, are left as they are.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits, spotsOffSaid, overSpotSaid, optionLines, SPOT_PAST_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const area = (ft, outer, inner) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
// A lake 1.8 km by 3.3 (small, so the day lays fast on the GitHub runner): the ramp on the east shore, 35 and 45 ft water
// down that side, a flat of 24 ft all down the west side, 0.6 km wide.
const L10 = [-79.994, 33.2, -79.975, 33.23], L24 = [-79.993, 33.201, -79.976, 33.229];
const L35 = [-79.986, 33.202, -79.977, 33.228], L45 = [-79.983, 33.205, -79.98, 33.225];
const LAKE = [area(10, L10, L24), area(24, L24, L35), area(35, L35, L45), area(45, L45)];
const RAMP = [-79.9765, 33.206];
const lay = (at, more = {}) => layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: RAMP, name: 'From the ramp', n: 0, why: 'x' }],
  waterFt: [28, 45], fishFt: [20, 30], windowMin: 360, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '11:00',
  turnSpots: [{ id: 'flat', at }], ...more });
const off = (line, p) => {
  let b = Infinity;
  for (let k = 1; k < line.length; k++) for (let t = 0; t <= 50; t++) {
    b = Math.min(b, metres([line[k - 1][0] + ((line[k][0] - line[k - 1][0]) * t) / 50, line[k - 1][1] + ((line[k][1] - line[k - 1][1]) * t) / 50], p));
  }
  return b;
};
const FLAT = [-79.9885, 33.221];

test('a spot up on a flat shallower than the sweeps go: the way out runs over it, on past it, and turns there', () => {
  const day = lay(FLAT);
  assert.ok(!day.error, day.error);
  const a = day.areas[0];
  const lap = a.laps.find((l) => l.sweep && l.sweep.turnSpot);
  assert.ok(lap, 'a sweep to his spot');
  const out = lap.legs.find((l) => l.half === 'out').coords, end = out[out.length - 1];
  assert.ok(off(out, FLAT) < 1, `the way out passes ${off(out, FLAT).toFixed(1)} m from his spot`);
  assert.ok(Math.abs(metres(FLAT, end) - SPOT_PAST_M) < 1, `it goes ${metres(FLAT, end).toFixed(1)} m past it`);
  assert.deepEqual(lap.sweep.farEnd, end);
  // what is really under it is said, and the baits read it
  assert.equal(lap.sweep.turnSpot.overFt, 24);
  assert.ok(lap.legs.every((l) => l.held.shallowestFt >= 24 && l.edgeFt < 28));
  assert.match(overSpotSaid(a.laps), /but by your turn spot, where the chart has 24 ft/);
  assert.match(optionLines(day, day.options[0]).join(' '), /never over water under 28 ft, but by your turn spot/);
  assert.equal(spotsOffSaid(day), '');
});

test('a spot the sweep already passes keeps the sweep as it was, off the shallow water', () => {
  const day = lay([-79.9845, 33.221]);
  const lap = day.areas[0].laps.find((l) => l.sweep && l.sweep.turnSpot);
  assert.ok(lap);
  assert.equal(lap.sweep.turnSpot.overFt, undefined);
  assert.ok(lap.legs.every((l) => l.held.shallowestFt >= 28));
  assert.equal(overSpotSaid(day.areas[0].laps), '');
});

test('where his crankbaits run deeper than the water at the spot, the sweep stays off it and says how far short it is', () => {
  const day = lay(FLAT, { baitFloorFt: 27, baitFloorBait: 'a deep diver' });
  const lap = day.areas[0].laps.find((l) => l.sweep && l.sweep.turnSpot);
  assert.ok(lap);
  assert.ok(lap.legs.every((l) => l.held.shallowestFt >= 27));
  assert.match(spotsOffSaid(day), /The sweep passes \d+ yards off your turn spot at 33\.22100, -79\.98850/);
});
