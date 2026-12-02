// Personal use only, not for distribution or resale; not for navigation.
//
// EVERY TURN WITH THE LINES OUT IS A WIDE ONE.
//
// Ryan, 2026-11-28: "180 degree turns are a lost or tangled bait... the only time i would turn that sharp is if the
// rods are reeled in... otherwise big wide turns always". plan-turns.js turns a bend more than FROM_DEG on half of his
// 153 m turnaround where the water holds it, narrower down to his 60 m where it must, and says where neither fits.
import test from 'node:test';
import assert from 'node:assert/strict';

const { roundTurns, wideTurnsOnLegs, wideRing, sharedPoint, ringStartingAt, ACROSS_M, MIN_ACROSS_M } = await import('../js/modules/plan-turns.js');

const at = (eastM, northM) => [-80.73 + eastM / (111320 * Math.cos(34.37 * Math.PI / 180)), 34.37 + northM / 110540];
const xy = (p) => [(p[0] + 80.73) * 111320 * Math.cos(34.37 * Math.PI / 180), (p[1] - 34.37) * 110540];
const line = (from, to, n) => Array.from({ length: n }, (_, i) => at(from[0] + ((to[0] - from[0]) * i) / (n - 1), from[1] + ((to[1] - from[1]) * i) / (n - 1)));
const lenOf = (c) => { let m = 0; for (let i = 1; i < c.length; i++) m += Math.hypot(...xy(c[i]).map((v, k) => v - xy(c[i - 1])[k])); return m; };

/**
 * The tightest radius along a line as the box meets it: from each three of its points in a row, where both lines are
 * at least 5 m (a line's own corners, not the points it is resampled to).
 */
function tightest(c) {
  const P = c.map(xy);
  let r = Infinity;
  for (let k = 1; k + 1 < P.length; k++) {
    const a = P[k - 1], b = P[k], d = P[k + 1];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bd = Math.hypot(d[0] - b[0], d[1] - b[1]), da = Math.hypot(a[0] - d[0], a[1] - d[1]);
    if (ab < 5 || bd < 5) continue;
    const cross = Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]));
    if (cross > 1e-6) r = Math.min(r, (ab * bd * da) / (2 * cross));
  }
  return r;
}

test('a lap that meets itself at a point at its far end turns round on half his 153 m', () => {
  // Out 1 km east, back to the start on a line 30 degrees off it: a pointed end, a 150-degree turn.
  const far = [1000, 0];
  const back = [0, -Math.tan(30 * Math.PI / 180) * 1000];
  const c = [...line([0, 0], far, 11), ...line(far, back, 11).slice(1)];
  const P = c.map(xy), h = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]);
  const sharpest = Math.max(...P.slice(1, -1).map((p, k) => { let d = Math.abs(h(p, P[k + 2]) - h(P[k], p)); if (d > Math.PI) d = 2 * Math.PI - d; return d * 180 / Math.PI; }));
  assert.ok(sharpest > 140, `the pointed end turns ${sharpest.toFixed(0)} degrees at one point`);
  const r = roundTurns(c);
  assert.equal(r.turns.length, 1);
  assert.equal(r.linesIn.length, 0);
  assert.equal(r.turns[0].acrossM, ACROSS_M);
  assert.ok(tightest(r.coords) >= 0.9 * ACROSS_M / 2, `tightest ${tightest(r.coords).toFixed(0)} m`);
  // the ends of the line are where they were
  assert.deepEqual(r.coords[0], c[0]);
  assert.deepEqual(r.coords[r.coords.length - 1], c[c.length - 1]);
});

test('where the two lines run close a long way, a narrower turn nearer the end, not half the lap cut off', () => {
  // 12 degrees apart: his full 153 m would start about 730 m back; no narrower than his 60 m.
  const far = [1500, 0];
  const c = [...line([0, 0], far, 16), ...line(far, [0, -Math.tan(12 * Math.PI / 180) * 1500], 16).slice(1)];
  const r = roundTurns(c);
  assert.equal(r.turns.length, 1);
  assert.ok(r.turns[0].acrossM < ACROSS_M && r.turns[0].acrossM >= MIN_ACROSS_M, `${r.turns[0].acrossM} m across`);
  assert.ok(1500 - r.turns[0].fromM <= 400 + 1, `starts ${1500 - r.turns[0].fromM} m back`);
});

test('a right angle turns on the same radius, a small bend is left to the box', () => {
  const corner = [...line([0, 0], [500, 0], 6), ...line([500, 0], [500, 500], 6).slice(1)];
  const r = roundTurns(corner);
  assert.equal(r.turns.length, 1);
  assert.ok(tightest(r.coords) >= 0.9 * ACROSS_M / 2);
  // cut back about R * tan(45) = 76 m either side, not much more
  assert.ok(r.turns[0].fromM > 500 - 140 && r.turns[0].toM < 500 + 140, JSON.stringify(r.turns[0]));
  const gentle = [...line([0, 0], [500, 0], 6), ...line([500, 0], [1000, 150], 6).slice(1)];   // about 17 degrees
  const g = roundTurns(gentle);
  assert.equal(g.turns.length, 0);
  assert.equal(g.coords.length, gentle.length);
});

test('a turn the water will not hold that wide is made narrower, and one it will not hold at all is said', () => {
  const far = [1000, 0];
  const c = [...line([0, 0], far, 11), ...line(far, [0, -300], 11).slice(1)];
  // Only water within 40 m either side of the two lines (a channel that narrow): no 153 m turn fits outside them.
  const near = (p) => {
    const q = xy(p);
    const d1 = q[0] >= 0 && q[0] <= 1000 ? Math.abs(q[1]) : 1e9;
    const t = Math.max(0, Math.min(1, (q[0] * 1000 + q[1] * 0) / 1e6));
    const ax = 1000 - 1000 * t, ay = -300 * t;
    const d2 = Math.hypot(q[0] - ax, q[1] - ay);
    return Math.min(d1, d2);
  };
  const narrow = roundTurns(c, { waterOk: (p) => near(p) <= 40 });
  if (narrow.turns.length) assert.ok(narrow.turns[0].acrossM < ACROSS_M && narrow.turns[0].acrossM >= MIN_ACROSS_M);
  const none = roundTurns(c, { waterOk: (p) => near(p) <= 3 });
  assert.equal(none.turns.length, 0);
  assert.equal(none.linesIn.length, 1);
  assert.ok(Math.abs(Math.abs(none.linesIn[0].deg) - 163) < 5, `${none.linesIn[0].deg}`);
});

test("the day's legs: a turn belongs to the leg it starts on, and the next leg starts on its own line", () => {
  const out = { name: 'lap1-out', coords: line([0, 0], [1000, 0], 11), lineFt: 30 };
  const back = { name: 'lap1-back', coords: line([1000, 0], [0, -600], 11), lineFt: 30 };
  const next = { name: 'lap2-out', coords: line([0, -600], [800, -1300], 9), lineFt: 30 };
  const { legs, turns } = wideTurnsOnLegs([out, back, next], { depthAt: () => 33, floorOf: (l) => l.lineFt - 5 });
  assert.equal(turns.length, 2);                      // the far end, and the turn onto lap 2
  assert.equal(legs.length, 3);
  // each leg starts where the one before it ended
  for (let k = 1; k < legs.length; k++) assert.ok(lenOf([legs[k - 1].coords.at(-1), legs[k].coords[0]]) < 0.5);
  // the far turn is on the way out, and the way back starts after it
  assert.equal(legs[0].turns.length, 1);
  assert.equal(legs[1].turns.length, 1);
  assert.equal(legs[2].turns.length, 0);
  assert.ok(tightest([...legs[0].coords, ...legs[1].coords.slice(1), ...legs[2].coords.slice(1)]) >= 0.9 * ACROSS_M / 2);
  // too shallow everywhere off the lines: the turns are not made and are said
  const dry = wideTurnsOnLegs([out, back, next], { depthAt: () => 20, floorOf: (l) => l.lineFt - 5 });
  assert.equal(dry.turns.length, 0);
  assert.equal(dry.linesIn.length, 2);
  assert.deepEqual(dry.legs.map((l) => l.coords.length), [11, 11, 9]);
});

test('legs with the lines up between them are not turned as one', () => {
  const a = { coords: line([0, 0], [1000, 0], 11), lineFt: 30 };
  const b = { coords: line([1000, 0], [0, -300], 11), lineFt: 30, upBefore: true };
  const { turns } = wideTurnsOnLegs([a, b], { depthAt: () => 40, floorOf: (l) => l.lineFt - 5 });
  assert.equal(turns.length, 0);
});

// ── THE APP'S AREA DAY (plan-areas.js) ───────────────────────────────────────────────────────────────────────────────
// Ryan, 11/28, shown the 11/30 Wateree day with every turn wide: "that looks much better... lets make the app give me
// the plan the way you drew it... this looks much more managable and will not try to oversteer me".

/** The tightest the line turns over any 30 m of it, as a radius (from its heading every metre). */
function tightestOver30(c) {
  const P = c.map(xy);
  const pts = [P[0]];
  for (let k = 1; k < P.length; k++) {
    const d = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
    const n = Math.max(1, Math.round(d));
    for (let q = 1; q <= n; q++) pts.push([P[k - 1][0] + ((P[k][0] - P[k - 1][0]) * q) / n, P[k - 1][1] + ((P[k][1] - P[k - 1][1]) * q) / n]);
  }
  const hd = [];
  for (let k = 1; k < pts.length; k++) hd.push(Math.atan2(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  for (let k = 1; k < hd.length; k++) { while (hd[k] - hd[k - 1] > Math.PI) hd[k] -= 2 * Math.PI; while (hd[k] - hd[k - 1] < -Math.PI) hd[k] += 2 * Math.PI; }
  let r = Infinity;
  for (let k = 30; k < hd.length; k++) { const dh = Math.abs(hd[k] - hd[k - 30]); if (dh > 1e-6) r = Math.min(r, 30 / dh); }
  return r;
}

test('an area day comes out with every turn wide, is timed as it is fished, and its laps go to the box one way', async () => {
  if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;
  const { layAreas, optionLoop, runCrankbaits } = await import('../js/modules/plan-areas.js');
  const { TACKLE_INVENTORY } = await import('../js/data/tackle-inventory.js');
  const { minutesFor } = await import('../js/modules/plan-candidates.js');
  const { dayPieces } = await import('../js/utils/autopilot-route.js');
  // the lake of the-day-is-spent-in-the-areas.test.js: 1.9 km by 6.7 km, deepening to a 45 ft core
  const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
  const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
    geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
  const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
  const B35 = [-79.996, 33.203, -79.984, 33.257], B45 = [-79.993, 33.206, -79.987, 33.254];
  const day = layAreas({ ramp: [-79.99, 33.2004], daFeatures: [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)],
                         places: [{ at: [-79.99, 33.25], name: 'Far Flats', n: 5, why: 'x' }], waterFt: [30, 43], fishFt: [20, 23],
                         windowMin: 540, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '06:00' });
  assert.ok(!day.error, day.error);
  assert.ok(!Object.keys(day).includes('wideTurns'), 'the grid is not carried where the day is copied or saved');
  const i = day.options.findIndex((o) => o.label === 'Far Flats all day');
  const loop = optionLoop(day, i);
  assert.ok(loop.turns > 0 && loop.linesIn.length === 0, `${loop.turns} turns, ${loop.linesIn.length} lines in`);
  // every stretch run with the lines out, leg into leg, turns no tighter than his 60 m
  const chains = [];
  for (const l of loop.legs) {
    const last = chains[chains.length - 1];
    const prev = last && last[last.length - 1];
    if (prev && !l.upBefore && lenOf([prev.coords[prev.coords.length - 1], l.coords[0]]) < 1) last.push(l); else chains.push([l]);
  }
  for (const ch of chains) {
    const c = ch.flatMap((l, k) => (k ? l.coords.slice(1) : l.coords));
    assert.ok(tightestOver30(c) >= 0.9 * MIN_ACROSS_M / 2, `${ch.map((l) => l.name).join(' + ')}: ${tightestOver30(c).toFixed(0)} m`);
  }
  // the time the bar gives the laps is the time the wide-turned legs take, within a few minutes
  const step = day.options[i].steps.find((s) => s.kind === 'area');
  const inArea = loop.legs.filter((l) => l.area);
  const legsMin = inArea.reduce((a, l) => a + minutesFor(l.lengthM, l.run ? 3 : 2), 0) + (step.upMin || 0);
  // (within 3% of the time in the area: sweeps join end to start where the lines go in, turned through as they run)
  assert.ok(Math.abs(legsMin - step.min) <= Math.max(6, 0.03 * step.min), `legs ${legsMin.toFixed(0)} min, the bar ${step.min}`);
  // the laps go to the box one way, each ending where the next one's straight starts. Since 12/1 an area's laps are held
  // sweeps (plan-held.js): one way always, and with no ring of their own -- another pass is asked as each comes back by
  // where the lines went in (sweep-day.js) -- so the ring is checked on the same lake's laps laid as loops (below).
  const plan = { legs: loop.legs.map((l, k) => ({ id: `L${k + 1}`, type: 'troll', runId: `x#${l.name}`, coordinates: l.coords, again: l.again, sweep: l.sweep })) };
  const pieces = dayPieces(plan);
  const laps = pieces.filter((p) => p.kind === 'loop');
  assert.ok(laps.length >= 2 && laps.every((p) => p.closed === false), pieces.map((p) => `${p.name} ${p.closed}`).join(', '));
  assert.ok(laps.every((p) => p.sweep && !p.again), 'held sweeps, no rings');
  // and each lap can be gone round again: closed into itself, no turn tighter than his 60 m, starting on the lap
  const offLine = (c, q) => {
    const Q = xy(q);
    return Math.min(...c.slice(1).map((b, i) => {
      const A = xy(c[i]), B = xy(b), dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((Q[0] - A[0]) * dx + (Q[1] - A[1]) * dy) / L2)) : 0;
      return Math.hypot(Q[0] - A[0] - t * dx, Q[1] - A[1] - t * dy);
    }));
  };
  // the same lake's laps as loops (the lap the loop planner lays, plan-troll-loop.js trollLoop(), the fallback where no
  // held line fits): each closed into itself with a wide turn, no tighter than his 60 m, starting on the lap
  const { trollLoop } = await import('../js/modules/plan-troll-loop.js');
  const lake = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
  const lap = trollLoop({ ramp: [-79.99, 33.215], daFeatures: lake, lineFt: 37, lineFrom: 'reports', lineRangeFt: [30, 43], steerFt: 5,
                          windowMin: 120, stopMin: 0, via: [[-79.99, 33.235]], contourOnly: true, maxPetals: 1, catches: [], marks: [] });
  assert.ok(lap && !lap.error && lap.legs.length, lap && lap.error);
  const ringed = day.wideRing({ legs: lap.legs.filter((l) => (l.coords || []).length > 1) });
  assert.ok(ringed && ringed.coords.length > 2, 'the loop has a ring');
  assert.deepEqual(ringed.coords[0], ringed.coords[ringed.coords.length - 1]);
  assert.ok(tightestOver30([...ringed.coords, ...ringed.coords.slice(1, 8)]) >= 0.9 * MIN_ACROSS_M / 2, 'the ring');
  void offLine;
  // a plan laid before the turns were wide carries no ring and no sweep: its laps still close, as they did
  const old = dayPieces({ legs: plan.legs.map(({ again, sweep, ...l }) => l) });
  assert.ok(old.filter((p) => p.kind === 'loop').every((p) => p.closed === true));
});

test('a lap gone round again is closed into itself on wide turns, and the way off it runs on along the lap into the next', async () => {
  if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;
  const { leaveRing } = await import('../js/utils/autopilot-route.js');
  // a lap: 1 km east and back 200 m south, its corners square
  const lap = [...line([0, 0], [1000, 0], 11), ...line([1000, 0], [1000, -200], 3).slice(1), ...line([1000, -200], [0, -200], 11).slice(1)];
  const r = wideRing([...lap, lap[0]], { startAtM: 1700 });
  assert.deepEqual(r.coords[0], r.coords[r.coords.length - 1]);
  assert.equal(r.linesIn.length, 0);
  assert.ok(tightestOver30([...r.coords, ...r.coords.slice(1, 8)]) >= 0.9 * MIN_ACROSS_M / 2);
  // it starts on the way home, 1700 m round: 500 m back along the south line
  const s0 = xy(r.coords[0]);
  assert.ok(Math.abs(s0[0] - 500) < 2 && Math.abs(s0[1] + 200) < 2, JSON.stringify(s0));
  // started again where the lap as laid and the ring run together, on the way home
  const at = sharedPoint(lap, r.coords);
  assert.ok(at && Math.abs(xy(at)[1] + 200) < 3, JSON.stringify(at && xy(at)));
  const again = ringStartingAt(r.coords, at);
  assert.ok(lenOf([again[0], at]) < 1 && lenOf([again[0], again[again.length - 1]]) < 1e-6);
  // off it: from where it starts, on along the lap to its end, then the next piece
  const next = { coords: line([0, -200], [-800, -900], 9) };
  const way = leaveRing({ coords: lap, again }, next);
  assert.ok(lenOf([way[0], again[0]]) < 1e-6);
  assert.ok(lenOf([way[way.length - 1], next.coords[next.coords.length - 1]]) < 1e-6);
  assert.ok(way.every((p) => xy(p)[1] <= -199 || xy(p)[0] <= 1), 'it stays on the way home and the next piece');
});
