// His own sonar in place of the chart where the two disagree, and sweeps no shallower than his crankbaits run (12/21).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, of his Dec 22 Wateree plan: "this plan follows the exact same water i have trolled before but now is telling me
// that the crankbaits that i used last time dont work here?". The reports gave 19-31 ft, the sweeps were held off water
// under 19 ft, lap 2 crossed two 19 ft chart stretches his Dec 5 laps went round, and the one troll's 19 ft ceiling took
// his Deep Hit Sticks (17-20 ft) off every lap. Offered: lap 2 laid round that water, and his sonar's depth instead of the
// chart's where he has measured. His answer: "go ahead and make the changes".
//
// What these hold:
//   1. his squares: each trip put on the chart's level by its own median difference; shallower where any trip read 1.5 ft
//      or more under the chart, deeper only where two or more trips all read 1.5 ft or more over it; a trip with too few
//      squares is left out;
//   2. depthSampler() and depthGrid() read his squares in place of the chart, deeper or shallower;
//   3. the floor from his crankbaits: his last day here and this day's plan, rods in the water, bill baits only, deepest;
//   4. layAreas() holds the sweeps to it inside the reports' water, says which bait set it, and ignores it at or past the
//      middle line;
//   5. Pick Water wires both in, and lays the day without the bait floor where none fits with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hisDepthFeatures, isHisDepth, SHALLOWER_FT, DEEPER_FT, DEEPER_TRIPS, MIN_SQUARES } from '../js/utils/his-depths.js';
import { depthSampler } from '../js/modules/plan-water-index.js';
import { depthGrid } from '../js/modules/plan-troll-loop.js';
import { riggedPlansFor, baitFloorFrom } from '../js/utils/bait-floor.js';
import { lureByName } from '../js/data/tackle-inventory.js';
import { depthWindow } from '../js/data/lure-knowledge.js';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });

// A chart: 19 ft water west of -80.0, 25 ft east of it, inside one 30 ft box.
const CHART = [band([-80.02, 34.0, -79.98, 34.02], null, 30), band([-80.02, 34.0, -80.0, 34.02], null, 19),
               band([-80.0, 34.0, -79.98, 34.02], null, 25)];
const chartAt = depthSampler(CHART);
// A trip's squares: a 20 x 12 grid of the chart's own bottom 10 m apart (the level), plus the ones given.
const trip = (date, level, extra = []) => {
  const pts = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 12; j++) {
    const lon = -79.995 + i * 0.00011, lat = 34.005 + j * 0.00009;
    pts.push([lon, lat, Number(chartAt([lon, lat])) + level, 5]);
  }
  return { date, depths: { pts: [...pts, ...extra.map(([lon, lat, ft]) => [lon, lat, ft + level, 6])] } };
};
const A = [-80.01, 34.01], B = [-80.008, 34.012], C = [-80.006, 34.014];   // all in the 19 ft water

test('his squares: each trip on the chart level; shallower on one trip, deeper only on two agreeing', () => {
  const t1 = trip('2026-09-26', 1.2, [[...A, 22.4], [...B, 16.9], [...C, 22.1]]);   // lake 1.2 ft above the chart that day
  const t2 = trip('2026-11-30', -0.4, [[...A, 23.0]]);                              // 0.4 ft below
  const small = { date: '2026-10-01', depths: { pts: [[...C, 30, 9]] } };            // too few squares to say its level
  const f = hisDepthFeatures([t1, t2, small], chartAt);
  const at = (p) => f.find((x) => { const r = x.geometry.coordinates[0]; return p[0] >= r[0][0] && p[0] <= r[2][0] && p[1] >= r[0][1] && p[1] <= r[2][1]; });
  assert.equal(at(A).properties.why, 'deeper');
  assert.equal(at(A).properties.depth_max_ft, 22.4, 'the shallower of the two days, on the chart level');
  assert.equal(at(A).properties.trips, 2);
  assert.equal(at(B).properties.why, 'shallower');
  assert.equal(at(B).properties.depth_max_ft, 16.9);
  assert.equal(at(C), undefined, 'deeper on one day only: the chart stands');
  assert.ok(f.every(isHisDepth));
  assert.equal(f.length, 2, 'where the days agree with the chart, nothing');
  assert.deepEqual([SHALLOWER_FT, DEEPER_FT, DEEPER_TRIPS, MIN_SQUARES], [1.5, 1.5, 2, 200]);
  assert.deepEqual(hisDepthFeatures([small], chartAt), []);
});

test('the sampler and the grid read his squares in place of the chart, deeper or shallower', () => {
  const f = hisDepthFeatures([trip('a', 0, [[...A, 22.4], [...B, 16.9]]), trip('b', 0, [[...A, 22.6]])], chartAt);
  const s = depthSampler([...CHART, ...f]);
  assert.equal(s(A), 22.4, 'deeper than the 19 ft band');
  assert.equal(s(B), 16.9);
  assert.equal(s(C), 19, 'the chart elsewhere');
  assert.equal(s([-79.99, 34.01]), 25);
  assert.equal(s([-79.0, 34.01]), null, 'off the chart, still nothing');
  const G = depthGrid([...CHART, ...f], { bbox: [-80.012, 34.008, -80.006, 34.014], cellM: 2, offsetFt: 0 });
  const near = (v, want) => assert.ok(Math.abs(v - want) < 1e-4, `${v} is not ${want}`);   // the grid is Float32
  near(G.at(A), 22.4);
  near(G.at(B), 16.9);
  near(G.at(C), 19);
});

const plan = (date, rods, savedAt, slug = 'wateree_lake') => ({ savedAt, meta: { name: date },
  plan: { meta: { slug, water: 'Lake Wateree, SC', date }, loadout: { rods } } });
const DEC5 = plan('2026-12-05', [{ id: 'R1', lure: 'Berkley Deep Hit Stick 12' }, { id: 'R2', lure: 'Berkley Deep Hit Stick 12' },
  { id: 'R3', lure: 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)' }, { id: 'R4', lure: 'Bomber Super Pogy 1-1/4oz (hi p mullet)' },
  { id: 'R5', lure: 'A-Rig – five 1/2oz heads (~4.1oz)' }, { id: 'R6', lure: 'Swimbait 5" – Jighead' }], '2026-12-04T20:48:56Z');
const NOV30 = plan('2026-11-30', [{ id: 'R1', lure: 'Bomber Fat Free Shad BD7F' }], '2026-11-29T03:00:34Z');
const depthOf = (l) => depthWindow(l, { speedMph: 2.0, leadFt: null });

test('the floor from his crankbaits: his last day here and this day, rods in the water, bill baits, the deepest', () => {
  const want = { slug: 'wateree_lake', date: '2026-12-22' };
  const today = plan('2026-12-22', [{ id: 'R1', lure: 'Jointed Minnow Crankbait ~5" (no label)' }], '2026-12-21T23:50:00Z');
  const later = plan('2026-12-29', [{ id: 'R1', lure: 'Bandit Walleye Deep' }], '2026-12-21T23:55:00Z');
  const elsewhere = plan('2026-12-21', [{ id: 'R1', lure: 'Bandit Walleye Deep' }], '2026-12-20T01:00:00Z', 'lake_moultrie');
  assert.deepEqual(riggedPlansFor([NOV30, DEC5, today, later, elsewhere], want), [DEC5, today]);
  const f = baitFloorFrom([NOV30, DEC5, today, later, elsewhere], want, lureByName, depthOf);
  // 12/31: a crank with a dive chart is brought up by a shorter line, so his Hit Sticks set no floor; the deepest bill
  // bait left is this day's jointed minnow
  assert.deepEqual(f, { ft: 18, bait: 'Jointed Minnow Crankbait ~5" (no label)', date: '2026-12-22' });
  // staged or cast rods, and weighted baits, set nothing
  const staged = plan('2026-12-05', [{ id: 'R1', lure: 'Bandit Walleye Deep', staged: true },
    { id: 'R2', lure: 'Bandit Walleye Deep', role: 'cast' }, { id: 'R3', lure: 'A-Rig – five 1/2oz heads (~4.1oz)' }], '2026-12-04T00:00:00Z');
  assert.equal(baitFloorFrom([staged], want, lureByName, depthOf), null);
  assert.equal(baitFloorFrom([], want, lureByName, depthOf), null);
  assert.equal(baitFloorFrom([DEC5], { slug: 'wateree_lake', date: '' }, lureByName, depthOf), null);
});

// The 30-43 ft lake of the sweep tests: 10/20/35/45 ft bands, a 12 ft hump.
const B10 = [-80.0, 33.2, -79.98, 33.33], B20 = [-79.998, 33.2015, -79.982, 33.3285];
const B35 = [-79.996, 33.203, -79.984, 33.327], B45 = [-79.993, 33.206, -79.987, 33.324];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45), band([-79.9858, 33.255, -79.9852, 33.2556], null, 12)];
const lay = (o = {}) => layAreas({ ramp: [-79.9995, 33.265], daFeatures: LAKE, places: [{ at: [-79.995, 33.265], name: 'By the ramp', n: 4, why: 'x' }],
  waterFt: [30, 43], fishFt: [20, 23], windowMin: 300, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '07:00', ...o });

test('layAreas holds the sweeps to his crankbaits inside the reports\' water and says which bait', () => {
  const sweepOf = (day) => (day.areas || []).flatMap((a) => a.laps || []).map((l) => l.sweep).find((s) => s && s.held);
  const raised = sweepOf(lay({ baitFloorFt: 33, baitFloorBait: 'Berkley Deep Hit Stick 12' }));
  assert.ok(raised, 'a held sweep is laid');
  assert.equal(raised.floorFt, 33);
  assert.deepEqual(raised.outRangeFt, [33, 37]);
  assert.equal(raised.floorBait, 'Berkley Deep Hit Stick 12');
  const past = sweepOf(lay({ baitFloorFt: 40, baitFloorBait: 'x' }));
  assert.equal(past.floorFt, 30, 'at or past the middle line the reports\' water stands');
  assert.equal(past.floorBait, undefined);
  const src = read('js/modules/plan-areas.js');
  assert.match(src, /\(your \$\{sw\.floorBait\} runs to \$\{sw\.floorFt\} ft\)/);
});

test('Pick Water wires his squares and his crankbaits in, and lays the day without the bait floor where none fits', () => {
  const src = read('js/modules/plan-water-ui.js');
  assert.match(src, /hisSq = hisDepthFeatures\(await loadTrips\(\), depthSampler\(daFc\.features\), \{ bbox: \[w, s, e, n\] \}\);/);
  assert.match(src, /depthSampler\(\[\.\.\.daFc\.features, \.\.\.soundingFeatures\(r2Key\), \.\.\.hisSq\]\)/);
  assert.match(src, /\.\.\.soundingFeatures\(r2Key\), \.\.\.hisSq,/);
  assert.match(src, /baitFloorFrom\(await dbGetAll\('plans'\), \{ slug: T\.r2Key, date: T\.dateStr \},/);
  assert.match(src, /day = lay\(true\);\s*if \(bait && \(!day \|\| day\.error \|\| !\(day\.options \|\| \[\]\)\.length\)\) \{ day = lay\(false\); usedBait = false; \}/);
});
