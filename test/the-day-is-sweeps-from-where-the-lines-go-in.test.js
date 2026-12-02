// The day is sweeps from where the lines go in.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-11-30. Shown Monday on Wateree laid as sweeps from Clearwater Cove, Ryan: "if it wasn't windy today either i
// would have ran back down to the dam again or i would have just continued north further than i turned around this
// time... it is also why i kind of split at the ramp... this allows me to come back by the ramp for a decision... do i
// just do another pass south because it was productive or continue north... or is the weather and the fish crappy and
// i just want to head to the ramp". Asked what wind is too windy to cross: "its more the chop than the wind exactly...
// just have it offer it up and let me decide instead of trying to come up with an automatic arbitrary number". Then:
// "yeah go ahead and start building", and "make sure this replaces what is currently used for routes in the app".
//
// What these hold:
//   1. an area's laps are sweeps from where the lines go in: one way, then the other, on each line in turn;
//   2. each far end carries what he may pick instead: farther along the line, across and back down the other bank, and
//      how much open water a wind has there; none of it is picked for him;
//   3. the sweep rides the plan to the steering box's day (dayPieces(): "Sweep 1"...);
//   4. the panel asks at the far end once and at the pass by the start once, says the hour's wind and its open water,
//      and a changed far end goes in from where the boat is;
//   5. the panel, the saved plan and the Android bridge carry it (source checks).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layAreas, optionLoop, optionLines, runCrankbaits, SWEEP_OUT_M, SWEEP_FARTHER_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { dayPieces, metres } from '../js/utils/autopilot-route.js';
import { sweepDue, windNow, chopSaid, sweepTurnRoute, FAR_ASK_M, PASS_ASK_M } from '../js/utils/sweep-day.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// A long lake, 1.9 km by 14 km, deepening to a 45 ft core; the ramp half way up the west shore, so the line runs both
// ways from where the lines go in, and the far ends are well short of where the line goes round the lake's ends.
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.9995, 33.265];
const DAY = layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
                       waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                       cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00' });
const AREA = (DAY.areas || [])[0];

test('an area\'s laps are sweeps from where the lines go in, one way then the other', () => {
  assert.ok(!DAY.error, DAY.error);
  assert.ok(AREA.sweeps, 'sweeps, not loops');
  assert.equal(SWEEP_OUT_M, 2500);
  const arms = new Set(AREA.laps.map((l) => l.sweep.arm));
  assert.deepEqual([...arms].sort(), ['A', 'B'], 'both ways from the ramp');
  for (const l of AREA.laps) {
    assert.ok(metres(l.start, AREA.entry) < 900, `${l.sweep.arm} ${l.lineFt} starts by where the lines go in`);
    assert.ok(Math.abs(l.sweep.outM - SWEEP_OUT_M) <= 300 || l.sweep.outM < SWEEP_OUT_M, `out ${l.sweep.outM} m`);
    // A runs north and B south, or the other way round: the far ends lie on either side of the start
  }
  const a = AREA.laps.find((l) => l.sweep.arm === 'A'), b = AREA.laps.find((l) => l.sweep.arm === 'B');
  assert.ok((a.sweep.farEnd[1] - AREA.entry[1]) * (b.sweep.farEnd[1] - AREA.entry[1]) < 0, 'the two ways go opposite ways');
  const op = DAY.options.findIndex((o) => / all day$/.test(o.label));
  const step = DAY.options[op].steps.find((x) => x.kind === 'area');
  const order = step.lapList.map((l) => l.sweep.arm);
  for (let k = 1; k < order.length; k++) assert.notEqual(order[k], order[k - 1], order.join());
  assert.match(optionLines(DAY, DAY.options[op]).join('\n'),
    /sweeps from where the lines go in, one way then the other, .*passing where the lines went in: another pass, the other way, or head in/);
});

test('each far end carries farther, across, and the open water a wind has there; none is picked', () => {
  for (const l of AREA.laps) {
    const sw = l.sweep;
    assert.equal(sw.fetchM.far.length, 8);
    assert.ok(sw.fetchM.far.every((m) => Number.isFinite(m) && m >= 0 && m <= 8000));
    if (sw.farther) {
      assert.ok(sw.farther.outM >= sw.outM + 500 && sw.farther.outM <= SWEEP_OUT_M + SWEEP_FARTHER_M + 100, `${sw.farther.outM}`);
      assert.ok(metres(sw.farther.coords[0], sw.start) < 900, 'the farther sweep starts where the lines go in too');
    }
    if (sw.cross) {
      assert.ok(metres(sw.cross.coords[0], sw.farEnd) < 60, 'across starts at the far end');
      assert.ok(metres(sw.cross.coords[sw.cross.coords.length - 1], sw.start) < 60, 'and comes back to where the lines went in');
      assert.ok(sw.cross.acrossM >= 300 && sw.cross.acrossM <= 2000);
      assert.equal(sw.fetchM.across.length, 8);
    }
  }
  // the long lake has an east bank to come back down
  assert.ok(AREA.laps.some((l) => l.sweep.cross), 'a crossing somewhere');
  assert.ok(AREA.laps.some((l) => l.sweep.farther), 'farther somewhere');
});

test('the sweep rides the plan to the box\'s day, named as sweeps', () => {
  const i = DAY.options.findIndex((o) => / all day$/.test(o.label));
  const loop = optionLoop(DAY, i);
  const outs = loop.legs.filter((l) => /-lap\d+-out$/.test(l.name));
  assert.ok(outs.length && outs.every((l) => l.sweep && Array.isArray(l.sweep.farEnd)));
  const plan = { legs: loop.legs.map((l, k) => ({ id: `L${k + 1}`, type: 'troll', runId: `x#${l.name}`, coordinates: l.coords,
                                                   again: l.again, sweep: l.sweep })) };
  const pieces = dayPieces(plan).filter((p) => p.kind === 'loop');
  assert.ok(pieces.length >= 2 && pieces.every((p) => /^Sweep \d+$/.test(p.name) && p.sweep), pieces.map((p) => p.name).join());
});

test('the panel asks at the far end once and at the pass once; the wind and its open water said, nothing judged', () => {
  const sw = { farEnd: [-80, 33.25], start: [-80, 33.23], outM: 2200, fetchM: { far: [100, 200, 300, 400, 2100, 600, 700, 800], across: null } };
  const st = { far: false, ramp: false };
  const at = (dLatM) => [-80, 33.25 + dLatM / 110540];
  assert.equal(sweepDue(st, sw, at(-FAR_ASK_M - 50)), null, 'not yet');
  assert.equal(sweepDue(st, sw, at(-FAR_ASK_M + 20)), 'far');
  st.far = true;
  assert.equal(sweepDue(st, sw, at(-FAR_ASK_M + 20)), null, 'once');
  assert.equal(sweepDue(st, sw, [-80, 33.23 + (PASS_ASK_M + 100) / 110540]), null, 'not yet back');
  assert.equal(sweepDue(st, sw, [-80, 33.23 + (PASS_ASK_M - 50) / 110540]), 'pass');
  st.ramp = true;
  assert.equal(sweepDue(st, sw, [-80, 33.23]), null, 'once');
  // the hour's wind, from the plan's forecast
  const plan = { conditions: { windByHour: [{ hour: 9, mph: 7, deg: 10 }, { hour: 10, mph: 12.4, deg: 185 }, { hour: 11, mph: 14, deg: 200 }] } };
  assert.deepEqual(windNow(plan, new Date(2026, 11, 2, 10, 20)), { mph: 12, deg: 185 });
  assert.equal(windNow({}, new Date()), null);
  assert.equal(chopSaid(sw, { mph: 12, deg: 185 }),
    'Wind 12 mph from the S (the plan\'s forecast for this hour): 1.30 mi of open water upwind of the far end.');
  assert.match(chopSaid(sw, null), /No forecast wind/);
  assert.doesNotMatch(chopSaid(sw, { mph: 25, deg: 185 }), /too|unsafe|don't|do not/i, 'said, not judged');
});

test('a changed far end goes in from where the boat is', () => {
  const line = (a, b, n) => Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / (n - 1), a[1] + ((b[1] - a[1]) * k) / (n - 1)]);
  const out = line([-80, 33.23], [-80, 33.25], 21), back = line([-79.998, 33.25], [-79.998, 33.23], 21);
  const p = { coords: [...out, ...back], lengthM: 4600,
              sweep: { farEnd: out[20], start: out[0], outM: 2200,
                       cross: { coords: [out[20], [-79.99, 33.25], [-79.99, 33.23], out[0]] },
                       farther: { coords: [...line([-80, 33.23], [-80, 33.265], 36), ...line([-79.998, 33.265], [-79.998, 33.23], 36)] } } };
  const boat = [-80, 33.2475];
  const c = sweepTurnRoute(p, 'cross', boat);
  assert.ok(metres(c[0], boat) < 150, 'from beside the boat');
  assert.deepEqual(c[c.length - 1], out[0]);
  assert.ok(c.some((q) => q[0] === -79.99), 'across');
  const f = sweepTurnRoute(p, 'farther', boat);
  assert.ok(metres(f[0], boat) < 150 && f[1][1] > f[0][1], 'on out along the farther sweep, not its way home beside it');
});

test('the panel, the saved plan and the Android bridge carry the sweeps', () => {
  const panel = read('js/modules/autopilot-panel.js');
  assert.match(panel, /const due = sweepDue\(st, sw, \[s\.lon, s\.lat\]\);/);
  assert.match(panel, /function askFarEnd\(i, p, sw\)/);
  assert.match(panel, /function askPass\(i, p\)/);
  assert.match(panel, /if \(picked === 'again'\) \{/);
  assert.match(panel, /document\.addEventListener\('trollmap-note-action'/);
  assert.match(read('js/native-shim.js'), /N\.notifyChoices\(/);
  assert.match(read('js/native-shim.js'), /ev\.type === 'note-action'/);
  assert.match(read('js/modules/plan-builder.js'), /sweep: l\.sweep && typeof l\.sweep === 'object' \? sweepSaved\(l\.sweep\) : undefined,/);
  assert.match(read('js/modules/plan-assemble.js'), /sweep: !flipped && c\.sweep/);
  assert.match(read('js/modules/plan-from-water.js'), /sweep: piece\.sweep \|\| undefined,/);
  assert.match(read('js/modules/plan-water-ui.js'), /if \(leg\.sweep\) p\.sweep = leg\.sweep;/);
  assert.match(read('js/modules/loop-on-map.js'), /WHAT EACH SWEEP'S FAR END OFFERS/);
});
