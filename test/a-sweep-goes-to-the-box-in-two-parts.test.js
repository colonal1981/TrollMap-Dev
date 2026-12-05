// A sweep goes to the box in two parts.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-05, on Wateree, the first day the box steered a day of sweeps. The box joins whichever line of a route is
// nearest the boat when it starts following (route.h nearestSeg()), and a sweep's way back runs 10-40 m beside its way
// out and ends 30 m past where the lines went in. Sweep 1 joined at its own point 55 of 55 and ended in 35 s; Sweep 2
// joined at 36 of 40; 200 yd out on the way out it joined at 51 of 55. Ryan: "Sweep 1 skipped right into sweep2 turned
// me in a big circle. How do I get this thing to go south on sweep1", then "I will use heading hold while you try to fix
// this. Let me know when to reload the app".
//
// What these hold (sweep-day.js sweepHalves(), autopilot-panel.js startPiece(), turnHere(), onEvent 'end'):
//   1. the way out alone ends at the far end and the way back alone starts there; together they are the sweep;
//   2. from where the lines go in, and from anywhere along the way out, the box's own join picks the way out;
//   3. the panel sends a sweep's way out, keeps its way back, and sends it at the way out's END (and after a reload,
//      when the box ends near the far end); Turn here sends its turn, then the rest of the way back.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { sweepHalves, FAR_END_DONE_M } from '../js/utils/sweep-day.js';
import { thin, metres } from '../js/utils/autopilot-route.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const DAY = layAreas({ ramp: [-79.9995, 33.265], daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                       waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                       cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00' });
const SWEEPS = (DAY.areas[0].laps || []).filter((l) => l.sweep && l.legs && l.legs.length >= 2)
  .map((l) => ({ coords: [...l.legs[0].coords, ...l.legs[1].coords.slice(1)], sweep: l.sweep }));

// route.h nearestSeg(): pure distance, from the first segment
const segD = (a, b, q) => {
  const k = Math.cos((q[1] * Math.PI) / 180), ax = (a[0] - q[0]) * 111320 * k, ay = (a[1] - q[1]) * 110540;
  const dx = (b[0] - q[0]) * 111320 * k - ax, dy = (b[1] - q[1]) * 110540 - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
};
const boxJoins = (r, boat) => { let best = -1, bd = Infinity; for (let s = 0; s < r.length - 1; s++) { const d = segD(r[s], r[s + 1], boat); if (d < bd) { bd = d; best = s; } } return best; };

test('1. the way out ends at the far end, the way back starts there, and together they are the sweep', () => {
  assert.ok(SWEEPS.length >= 2, `${SWEEPS.length} sweeps`);
  for (const p of SWEEPS) {
    const h = sweepHalves(p);
    assert.ok(h);
    assert.ok(metres(h.out[h.out.length - 1], p.sweep.farEnd) < 15, 'the way out ends at the far end');
    assert.deepEqual(h.back[0], h.out[h.out.length - 1]);
    assert.ok(metres(h.out[0], p.coords[0]) < 1 && metres(h.back[h.back.length - 1], p.coords[p.coords.length - 1]) < 1);
  }
  assert.equal(sweepHalves({ coords: [[0, 0], [0, 1], [0, 2]], sweep: null }), null);
  assert.ok(FAR_END_DONE_M >= 100 && FAR_END_DONE_M <= 500);
});

test('2. from where the lines go in, and along the way out, the box joins the way out', () => {
  for (const p of SWEEPS) {
    const out = thin(sweepHalves(p).out);
    // at the start, and every 200 m along the way out, 15 m to the side the way back is not on and on the line itself
    let along = 0;
    for (let k = 1; k < out.length; k++) {
      along += metres(out[k - 1], out[k]);
      if (k > 1 && along < 200) continue;
      along = 0;
      assert.ok(boxJoins(out, out[k - 1]) <= k - 1, `joins segment ${boxJoins(out, out[k - 1])} at point ${k - 1}`);
    }
    assert.equal(boxJoins(out, out[0]), 0);
  }
});

test('3. the panel sends the way out, keeps the way back, and sends it at the END; Turn here the same', () => {
  const panel = fs.readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
  assert.match(panel, /const halves = !o\.coords && p\.sweep \? sweepHalves\(p\) : null;/);
  assert.match(panel, /await sendRoute\(o\.coords \|\| \(halves \? halves\.out : p\.coords\)/);
  assert.match(panel, /if \(halves\) S\.rest = \{ i, coords: halves\.back, label: `\$\{p\.name\}, the way back` \};/);
  assert.match(panel, /S\.sending = true;\n  S\.rest = null;/, 'any other send drops a kept way back');
  assert.match(panel, /let rest = S\.rest && day && S\.rest\.i === day\.i \? S\.rest : null;/);
  assert.match(panel, /metres\(\[S\.status\.lon, S\.status\.lat\], cur\.sweep\.farEnd\) <= FAR_END_DONE_M/, 'after a reload');
  assert.match(panel, /sendRoute\(rest\.coords, \{ loop: false, label: rest\.label \}\)/);
  assert.match(panel, /await sendRoute\(two \? r\.coords\.slice\(0, r\.joinAt \+ 1\) : r\.coords/);
  assert.match(panel, /if \(two\) S\.rest = \{ i: d\.i, coords: r\.coords\.slice\(r\.joinAt\), label: `\$\{p\.name\}, the way back` \};/);
});
