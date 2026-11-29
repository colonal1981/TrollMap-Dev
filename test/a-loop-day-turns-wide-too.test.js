// Personal use only, not for distribution or resale; not for navigation.
//
// A LOOP DAY'S TURNS ARE WIDE TOO, and so are its options'.
//
// Ryan, 2026-11-28, after the area day's turns were made wide: "rivers no biggy i just pull lines and turn around
// when it tells me too... but yeah anything that is going to give me an actual route for the steering box to steer
// while i am fishing needs the gentle turns". The loop day (trollLoop(): the contour loops, and the loops through
// turns he clicks) and the options day (lakeOptions()) are routes the box steers: with `wideTurns`, every bend over
// 30 degrees is turned on half his 153 m, never under his 60 m, over water no shallower than the legs already cross;
// each loop carries `again`, itself closed on a wide turn, for when he stays on it; and the day's last loop goes in
// to where its ring starts, so the box goes round again on the ring (his choice for a lap's end, 11/28: "Carry on
// into the next lap", and a tap to stay on one).
import test from 'node:test';
import assert from 'node:assert/strict';
import { trollLoop, loopPieces } from '../js/modules/plan-troll-loop.js';
import { dayPieces } from '../js/utils/autopilot-route.js';
import { MIN_ACROSS_M } from '../js/modules/plan-turns.js';

const LAT0 = 34.0, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110540;
const at = (x, y) => [-80 + x / KX, LAT0 + y / KY];
const xy = (p) => [(p[0] + 80) * KX, (p[1] - LAT0) * KY];
const ring = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)];
const area = (ft, outer, ...holes) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: [outer, ...holes] } });
const DAY = { windowMin: 180, stopMin: 0, minM: 805 };
const metres = (a, b) => Math.hypot(...xy(a).map((v, k) => v - xy(b)[k]));
/** How far a point is from a line: the nearest of its segments. */
const offLine = (pt, c) => {
  const p = xy(pt);
  let best = Infinity;
  for (let i = 1; i < c.length; i++) {
    const a = xy(c[i - 1]), b = xy(c[i]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]));
  }
  return best;
};

/** The tightest radius along a line, from each three of its points in a row where both lines are at least 5 m. */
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
/**
 * The sharpest the line turns as the boat meets it: the most its heading changes from the 15 m before a point to the
 * 15 m after it, all along. A turn 60 m across (his narrowest) changes it 28.6 degrees; a pointed end, by its angle.
 */
function sharpest(c) {
  const P = c.map(xy), s = [0];
  for (let i = 1; i < P.length; i++) s.push(s[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const pos = (d) => { let i = 1; while (i < s.length - 1 && s[i] < d) i++; const t = (d - s[i - 1]) / ((s[i] - s[i - 1]) || 1);
    return [P[i - 1][0] + t * (P[i][0] - P[i - 1][0]), P[i - 1][1] + t * (P[i][1] - P[i - 1][1])]; };
  let worst = 0;
  for (let d = 15; d <= s[s.length - 1] - 15; d += 3) {
    const a = pos(d - 15), b = pos(d), q = pos(d + 15);
    let dd = Math.abs(Math.atan2(q[1] - b[1], q[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])) * 180 / Math.PI;
    if (dd > 180) dd = 360 - dd;
    worst = Math.max(worst, dd);
  }
  return worst;
}
const joined = (legs) => legs.flatMap((l, k) => (k ? l.coords.slice(1) : l.coords));

// A BASIN 3 km square: 10 ft for 150 m at the bank, 25 ft beyond. The contour loop runs its 25 ft edge, square.
const BASIN = [area(10, ring(0, 0, 3000, 3000), ring(150, 150, 2850, 2850)), area(25, ring(150, 150, 2850, 2850))];
// AN ISLAND LAKE (the-day-is-options.test.js): his fish round the island.
const ISLAND = [area(10, ring(0, 0, 3000, 2000), ring(100, 100, 2900, 1900)),
  area(30, ring(100, 100, 2900, 1900), ring(1000, 800, 2000, 1200)),
  area(20, ring(1000, 800, 2000, 1200), ring(1100, 900, 1900, 1100))];
const ROUND = [[1050, 1000], [1500, 850], [1700, 1150], [1950, 1000]]
  .map(([x, y]) => ({ at: at(x, y), chartFt: 20, date: '2026-06-20' }));

test('a contour loop day: every turn wide, each loop has its ring, and the time is the loop as fished', () => {
  const o = { ...DAY, ramp: at(-10, 1500), daFeatures: BASIN, catches: [], lineFt: 25, lineFrom: 'research', lineRangeFt: [20, 30] };
  const before = trollLoop(o);
  const after = trollLoop({ ...o, wideTurns: true });
  assert.ok(!before.error && !after.error, before.error || after.error);
  assert.equal(after.legs.length, before.legs.length);
  assert.ok(sharpest(joined(before.legs)) > 90, `the loop as laid before turns ${sharpest(joined(before.legs)).toFixed(0)} degrees at its far end`);
  assert.ok(sharpest(joined(after.legs)) <= 30, `sharpest ${sharpest(joined(after.legs)).toFixed(1)} degrees in 30 m`);
  assert.ok(tightest(joined(after.legs)) >= 0.95 * MIN_ACROSS_M / 2, `tightest ${tightest(joined(after.legs)).toFixed(0)} m`);
  assert.ok(after.turns > 0);
  assert.deepEqual(after.linesIn, []);
  assert.equal(after.trolledM, after.legs.reduce((a, l) => a + l.lengthM, 0));
  assert.ok(after.trolledM < before.trolledM, 'the corners turned are line not trolled');
  assert.ok(after.minutes <= before.minutes);
  // each loop's last leg carries its ring: closed, wide all round, starting on the loop as laid
  const petals = [...new Set(after.legs.map((l) => l.petal))];
  for (const p of petals) {
    const legs = after.legs.filter((l) => l.petal === p);
    const r = legs[legs.length - 1].again;
    assert.ok(Array.isArray(r) && r.length > 2, `loop ${p + 1} has a ring`);
    assert.ok(metres(r[0], r[r.length - 1]) < 1, 'the ring is closed');
    assert.ok(tightest(r) >= 0.95 * MIN_ACROSS_M / 2 && sharpest(r) <= 30, `ring tightest ${tightest(r).toFixed(0)} m, ${sharpest(r).toFixed(1)} degrees in 30 m`);
    const lap = joined(legs);
    assert.ok(offLine(r[0], lap) < 3, `the ring starts on the loop (${offLine(r[0], lap).toFixed(1)} m off it)`);
  }
  // laid without wideTurns, nothing changed: no rings, and the loop closes on itself as it always did
  assert.ok(before.legs.every((l) => !l.again));
  // to the box: one way; the day's last loop goes in to where its ring starts, then round on the ring
  const pieces = loopPieces(after, { depthAt: () => 25, spots: [], slug: 'basin' });
  const plan = { legs: pieces.map((p, k) => ({ id: `L${k + 1}`, type: 'troll', runId: p.runId, coordinates: p.coords, again: p.again })) };
  const dp = dayPieces(plan);
  assert.ok(dp.length >= 1 && dp.every((p) => p.kind === 'loop' && p.closed === false && p.again));
  const last = dp[dp.length - 1];
  assert.equal(last.toRing, true);
  assert.ok(metres(last.coords[last.coords.length - 1], last.again[0]) < 1, 'the last loop ends where its ring starts');
  const old = dayPieces({ legs: plan.legs.map(({ again, ...l }) => l) });
  assert.ok(old.every((p) => p.closed === true && !p.toRing), 'a plan laid before still closes and goes round');
});

test('an options day: Option 1 turned wide as its legs, and every other option turned wide from the ramp and back', () => {
  const o = { ...DAY, ramp: at(-10, 1000), daFeatures: ISLAND, catches: ROUND, allCatches: ROUND };
  const before = trollLoop(o);
  const after = trollLoop({ ...o, wideTurns: true });
  assert.ok(!before.error && !after.error, before.error || after.error);
  assert.equal(after.mode, 'options');
  assert.equal(after.options.length, before.options.length);
  assert.ok(sharpest(joined(before.legs)) > sharpest(joined(after.legs)));
  assert.ok(sharpest(joined(after.legs)) <= 30 && tightest(joined(after.legs)) >= 0.95 * MIN_ACROSS_M / 2,
    `Option 1 ${sharpest(joined(after.legs)).toFixed(1)} degrees in 30 m, tightest ${tightest(joined(after.legs)).toFixed(0)} m`);
  assert.deepEqual(after.options[0].coords, joined(after.legs), 'Option 1 on the map is the legs as they now run');
  for (const op of after.options.slice(1)) {
    const was = before.options.find((q) => q.n === op.n);
    assert.ok(sharpest(op.coords) <= 30, `Option ${op.n} ${sharpest(op.coords).toFixed(1)} degrees in 30 m (was ${sharpest(was.coords).toFixed(1)})`);
    // from the same water and back to it
    assert.ok(metres(op.coords[0], was.coords[0]) < 30 && metres(op.coords[op.coords.length - 1], was.coords[was.coords.length - 1]) < 30);
  }
  assert.ok(after.legs[after.legs.length - 1].again, 'Option 1 has its ring');
});
