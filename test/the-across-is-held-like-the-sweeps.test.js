// The Across is held like the sweeps.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-02. Asked whether the opposite side had been made to match what was done to the same side, the answer was no:
// the Across at a far end still went straight over the channel and back down the other bank on the middle line's own
// path. Ryan, of what was wrong with it: "it has all kinds of sharp turns, crosses shallow water and doesn't follow in a
// mostly gentle way", and "the crossings are fished at trolling speed... so they need to cross in a manner that allows
// the baits that are out to be used... as long as that is possible". He chose to have it rebuilt with the held line's
// rules before Saturday, or switched off if it could not be made right in time.
//
// The same evening, of the first held one leaving the other side at the point across from the island: "if everything is
// a sweep why is it not just treated as an optional sweep... why have different programming for the other side", and "go
// ahead and match up the across with how the code works for the sweeps". So it is the sweep's way back, laid by the same
// code, on the other side of the channel.
//
// What these hold (plan-areas.js, crossOf()):
//   1. an Across goes on from the far end on the way out's own heading, a nudge at most, and every nudge after that is
//      30 degrees or less;
//   2. no part of it is over water shallower than the floor (the shallow end of the reports' water);
//   3. it never crosses the way out but where the two meet, at the far end and where the lines went in;
//   4. it runs back down the other side about as far as the way out went, a hump in the channel and all (12/4: on his
//      island sweep one odd point cut the other side across from the island off the rest);
//   5. it says what it held: the floor, the range, the nudge limit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { HELD_MAX_TURN_DEG } from '../js/modules/plan-held.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { metres } from '../js/utils/autopilot-route.js';

// The long lake of the-day-is-sweeps-from-where-the-lines-go-in.test.js: 1.9 km by 14 km, a 45 ft core inside a 35 ft
// ring inside a 20 ft ring inside a 10 ft one, the ramp half way up the west shore. On 30-43 ft water the floor is 30 ft:
// the 35 ft ring and the core are the only water an Across may use.
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.9995, 33.265];
const WATER = [30, 43];
const DAY = layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                       waterFt: WATER, fishFt: [20, 23], windowMin: 540, stopMin: 0,
                       cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00' });
const AREA = (DAY.areas || [])[0];
const CROSSED = (AREA ? AREA.laps : []).filter((l) => l.sweep && l.sweep.cross);

const inBox = (p, [w, s, e, n]) => p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n;
const depthAt = (p) => (inBox(p, B45) ? 45 : inBox(p, B35) ? 35 : inBox(p, B20) ? 20 : inBox(p, B10) ? 10 : 0);
const M_LAT = 110540, mLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
const brg = (a, b) => (Math.atan2((b[0] - a[0]) * mLon(a[1]), (b[1] - a[1]) * M_LAT) * 180) / Math.PI;
const turn = (x, y) => { const d = Math.abs(x - y) % 360; return d > 180 ? 360 - d : d; };
const headings = (q) => {
  const h = [];
  for (let k = 1; k < q.length; k++) if (metres(q[k - 1], q[k]) > 0.5) h.push(brg(q[k - 1], q[k]));
  return h;
};

test('there is an Across to check: the long lake has an east bank to come back down', () => {
  assert.ok(!DAY.error, DAY.error);
  assert.ok(CROSSED.length >= 1, 'a crossing somewhere');
});

test('it goes on from the far end on the way out\'s heading, and every nudge is 30 degrees or less', () => {
  assert.equal(HELD_MAX_TURN_DEG, 30);
  for (const l of CROSSED) {
    const q = l.sweep.cross.coords, h = headings(q);
    assert.ok(h.length >= 2, 'legs, not one straight line');
    const out = l.legs[0].coords, last = brg(out[out.length - 2], out[out.length - 1]);
    assert.ok(turn(last, h[0]) <= HELD_MAX_TURN_DEG + 0.5, `${l.sweep.arm}: ${Math.round(turn(last, h[0]))} degrees off the way out at the far end`);
    for (let k = 1; k < h.length; k++) {
      assert.ok(turn(h[k - 1], h[k]) <= HELD_MAX_TURN_DEG + 0.5, `${l.sweep.arm}: a ${Math.round(turn(h[k - 1], h[k]))} degree turn at leg ${k}`);
    }
  }
});

test('no part of it is over water shallower than the floor', () => {
  for (const l of CROSSED) {
    const q = l.sweep.cross.coords;
    let low = Infinity;
    for (let k = 1; k < q.length; k++) {
      const m = metres(q[k - 1], q[k]), n = Math.max(1, Math.ceil(m / 5));
      for (let t = 0; t <= n; t++) {
        const p = [q[k - 1][0] + ((q[k][0] - q[k - 1][0]) * t) / n, q[k - 1][1] + ((q[k][1] - q[k - 1][1]) * t) / n];
        // where it starts and ends is the way out's own water
        if (metres(p, q[0]) < 10 || metres(p, q[q.length - 1]) < 10) continue;
        low = Math.min(low, depthAt(p));
      }
    }
    assert.ok(low >= WATER[0], `${l.sweep.arm}: over ${low} ft water with the floor at ${WATER[0]}`);
  }
});

test('it never crosses the way out but where the two meet', () => {
  const xy = (p) => [p[0] * mLon(33.265), p[1] * M_LAT];
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const cuts = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  for (const l of CROSSED) {
    const q = l.sweep.cross.coords.map(xy), w = l.legs[0].coords.map(xy);
    for (let i = 1; i < q.length; i++) for (let j = 1; j < w.length; j++) {
      assert.ok(!cuts(q[i - 1], q[i], w[j - 1], w[j]), `${l.sweep.arm}: leg ${i} of the Across cuts leg ${j} of the way out`);
    }
  }
});

test('it runs back down the other side about as far as the way out went', () => {
  // the way out keeps to the west side of the lake (the ramp's); the other side is east of the 45 ft core's middle
  const MID = (B45[0] + B45[2]) / 2;
  for (const l of CROSSED) {
    const c = l.sweep.cross, out = l.legs[0].coords;
    let outM = 0;
    for (let k = 1; k < out.length; k++) outM += metres(out[k - 1], out[k]);
    assert.ok(out.every((p) => p[0] < MID), 'the way out is on the west side');
    let eastM = 0;
    for (let k = 1; k < c.coords.length; k++) {
      const a = c.coords[k - 1], b = c.coords[k];
      if ((a[0] + b[0]) / 2 > MID) eastM += metres(a, b);
    }
    assert.ok(eastM >= 0.7 * outM, `${l.sweep.arm}: ${Math.round(eastM)} m on the other side against ${Math.round(outM)} m out`);
    assert.ok(c.otherSideM >= 0.7 * outM, `${l.sweep.arm}: says ${c.otherSideM} m on the other side`);
  }
});

test('a hump in the channel does not cut the other side short', () => {
  // a 35 ft hump in the 45 ft core half way along each sweep: the one station whose line over the channel finds it reads
  // it as the other side, and the run of the other side's water is not broken there
  const hump = (lat) => band([-79.9902, lat, -79.9898, lat + 0.0003], null, 35);
  const DAY2 = layAreas({ ramp: RAMP, daFeatures: [...LAKE, hump(33.2755), hump(33.2545)],
                          places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }], waterFt: WATER, fishFt: [20, 23],
                          windowMin: 540, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00' });
  const crossed = DAY2.areas[0].laps.filter((l) => l.sweep && l.sweep.cross);
  assert.ok(crossed.length >= 1);
  for (const l of crossed) {
    const out = l.legs[0].coords;
    let outM = 0;
    for (let k = 1; k < out.length; k++) outM += metres(out[k - 1], out[k]);
    assert.ok(l.sweep.cross.otherSideM >= 0.7 * outM, `${l.sweep.arm}: ${l.sweep.cross.otherSideM} m on the other side against ${Math.round(outM)} m out`);
  }
});

test('it says what it held: the floor, the range and the nudge limit', () => {
  for (const l of CROSSED) {
    const c = l.sweep.cross;
    assert.equal(c.held.floorFt, WATER[0]);
    assert.deepEqual(c.held.rangeFt, WATER);
    assert.equal(c.held.maxTurnDeg, HELD_MAX_TURN_DEG);
    assert.ok(c.held.shallowestFt >= WATER[0], `${c.held.shallowestFt}`);
    assert.ok(c.acrossM >= 300 && c.acrossM <= 2000 && c.backAcrossM > 0, `${c.acrossM} over, ${c.backAcrossM} back over`);
    // its length is its legs' (each leg said to the metre)
    assert.ok(Math.abs(c.lengthM - c.held.legsM.reduce((a, b) => a + b, 0)) <= c.held.legsM.length, `${c.lengthM}`);
  }
});
