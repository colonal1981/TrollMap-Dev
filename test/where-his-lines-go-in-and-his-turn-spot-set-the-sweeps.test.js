// Where his lines go in and his turn spot set the sweeps.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// From the-sweep-is-held-over-the-range.test.js, its own file since 12/2 so each runs inside the suite's 45 s for one
// file on the GitHub runner (the Worker deploy waits on the suite). Same lake, same day.
//
// Ryan, 12/1, of where his lines go in: "it doesn't actually need to go into clear water cove... passing in front of this
// area 34.37579 -80.73744 would be fine". Of where a sweep turns: "Turn by default....really depends on the lake".
//
// What these hold:
//   1. where he puts his lines in, the sweeps go out from it and pass by it as one line, lines up to there;
//   2. a turn spot sets where the sweep that goes its way turns, out past SWEEP_OUT_M if that is where it is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELD_MAX_TURN_DEG, HELD_STEP_M } from '../js/modules/plan-held.js';
import { layAreas, optionLines, runCrankbaits, SWEEP_OUT_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });

// A long lake, 1.9 km by 14 km, stepping down to a 45 ft core; a 12 ft hump in the 35 ft band on the east side.
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const HUMP = [-79.9858, 33.255, -79.9852, 33.2556];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45), band(HUMP, null, 12)];
const RAMP = [-79.9995, 33.265];
const lay = (o = {}) => layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                                   waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                                   cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00', ...o });

test('where he puts his lines in, the sweeps go out from it and pass by it as one line, lines up to there', () => {
  const at = [-79.9905, 33.262];
  const day = lay({ linesIn: at });
  assert.ok(!day.error, day.error);
  const a = day.areas[0];
  assert.ok(a.linesIn, 'his spot is where the lines go in');
  assert.ok(metres(a.entry, at) <= 25, `entry ${metres(a.entry, at).toFixed(0)} m from it`);
  assert.ok(a.near, 'lines up to it');
  const A = a.laps.find((l) => l.sweep.arm === 'A'), B = a.laps.find((l) => l.sweep.arm === 'B');
  assert.ok(A && B);
  for (const l of [A, B]) assert.ok(metres(l.sweep.start, at) <= 1.5 * HELD_STEP_M + 25, `${l.sweep.arm} starts ${metres(l.sweep.start, at).toFixed(0)} m from it`);
  // one line through it: the two ways out leave it in near opposite directions, a nudge apart at most
  const brg = (c) => Math.atan2((c[1][0] - c[0][0]) * Math.cos(33.26 * Math.PI / 180), c[1][1] - c[0][1]) * 180 / Math.PI;
  const d = Math.abs(((brg(A.legs[0].coords) - brg(B.legs[0].coords) + 540) % 360) - 180);
  assert.ok(180 - d <= HELD_MAX_TURN_DEG + 1, `a ${(180 - d).toFixed(0)} degree turn passing it`);
  // each way back comes in heading on into the other sweep's way out
  const last = (c) => brg(c.slice(-2));
  for (const [l, other] of [[A, B], [B, A]]) {
    const dd = Math.abs(((last(l.legs[1].coords) - brg(other.legs[0].coords) + 540) % 360) - 180);
    assert.ok(dd <= HELD_MAX_TURN_DEG + 1, `${l.sweep.arm}'s way back comes in ${dd.toFixed(0)} degrees off`);
  }
  assert.match(optionLines(day, day.options[day.options.findIndex((o) => / all day$/.test(o.label))]).join('\n'),
    /sweeps from where you put the lines in, one way then the other/);
});

test('a turn spot sets where the sweep that goes its way turns, out past the usual distance if that is where it is', () => {
  const spot = [-79.99, 33.31];          // 5 km up the lake from the ramp
  const day = lay({ turnSpots: [{ id: 'up', at: spot }] });
  const a = day.areas[0];
  const toSpot = a.laps.find((l) => l.sweep.turnSpot);
  assert.ok(toSpot, a.laps.map((l) => `${l.sweep.arm} ${l.sweep.outM}`).join());
  assert.ok(metres(toSpot.sweep.farEnd, spot) <= 450, `${metres(toSpot.sweep.farEnd, spot)} m from his spot`);
  assert.ok(toSpot.sweep.outM > SWEEP_OUT_M, `${toSpot.sweep.outM} m out`);
  const other = a.laps.find((l) => !l.sweep.turnSpot);
  assert.ok(other && other.sweep.outM <= SWEEP_OUT_M + 50, 'the other way as before');
  const i = day.options.findIndex((o) => / all day$/.test(o.label));
  assert.match(optionLines(day, day.options[i]).join('\n'), /turning at your turn spot/);
});
