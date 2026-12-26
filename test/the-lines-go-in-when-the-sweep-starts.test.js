// Personal use only, not for distribution or resale; not for navigation.
//
// THE RUN COMES INTO WHERE THE LINES GO IN, AND THE LINES GO IN WHEN THE SWEEP HAS STARTED.
//
// Ryan, 2026-12-21, on Moultrie from Short Stay: "Entry into sweep 1 was horrible turned me almost all the way around in
// a circle with lines out because the app tells me to put lines out before we actually start sweep 1". His box's log:
// the run out went 320 m south (167°) to a point 23 m past where sweep 1 starts, then 23 m back (318°) to it, and sweep
// 1 goes out at 209°. The box went round that last point at the run's 3.5 mph instead of reaching it, and the "Lines in"
// card had come up a minute ahead of the start, 94 m before it at that speed.
//
// What these hold:
//   1. a line whose last turn doubles back runs straight into its end instead, where every reading on the straight
//      line is water no shallower than the floor; over land or shallower water it keeps its bend; the run out uses it;
//   2. "Lines in" on a day the box follows piece by piece waits until the box is on that leg's piece, near its start and
//      going the way the leg goes; with no day, it comes up a minute ahead as before;
//   3. the steering panel hands popupsDue() the piece the box is on;
//   4. a line the water router answers does the same as 1 at both its ends (12/26: the run out was asked of it again).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { noDoubleBackAtEnd, comesStraightIn } from '../js/modules/plan-areas.js';
import { byTheLane } from '../js/utils/ramp-line.js';
import { planPopups, popupsDue, metres } from '../js/modules/plan-popups.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

// The run out as the box got it on 12/21 (its W lines), [lon, lat].
const RAMP = [-79.988716, 33.254519], P2 = [-79.988788, 33.254324], PAST = [-79.987988, 33.251524];
const START = [-79.988152, 33.251676];          // where sweep 1 starts, the run's last point
const RUN = [RAMP, P2, PAST, START];
const water = (ft) => () => ft;

test('1. a run that goes past where the lines go in and back runs straight into it', () => {
  assert.deepEqual(noDoubleBackAtEnd(RUN, water(30), { floorFt: 25 }), [RAMP, P2, START]);
  // over a point with no water reading (land), or water shallower than the floor, it keeps its bend
  const landAt = (pt) => (pt[0] < -79.98825 && pt[1] < 33.2525 && pt[1] > 33.2518 ? null : 30);
  assert.deepEqual(noDoubleBackAtEnd(RUN, landAt, { floorFt: 25 }), RUN);
  assert.deepEqual(noDoubleBackAtEnd(RUN, water(20), { floorFt: 25 }), RUN);
  // a line that does not double back is left as it is
  const bend = [RAMP, P2, [-79.990, 33.2515]];
  assert.deepEqual(noDoubleBackAtEnd(bend, water(30)), bend);
  // the input is not changed
  assert.equal(RUN.length, 4);
});

test('1. the run out of the areas uses it, on the gap rule the turns keep', () => {
  const src = read('../js/modules/plan-areas.js');
  assert.match(src, /let coords = straighten\(G, runCost, cells\)\.map\(G\.lonLat\);/);
  assert.match(src, /coords = noDoubleBackAtEnd\(coords, \(pt\) => G\.at\(pt\), \{ floorFt, stepM: cellM \/ 2 \}\);/);
  assert.match(src, /- steer;/);
});

// Sweep 1's first leg from START at 209°, a straight 600 m.
const M_LAT = 110540, mLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
const toward = (from, deg, m) => [from[0] + (Math.sin((deg * Math.PI) / 180) * m) / mLon(from[1]),
                                  from[1] + (Math.cos((deg * Math.PI) / 180) * m) / M_LAT];
const SWEEP = [START, toward(START, 209, 300), toward(START, 209, 600)];
const PLAN = { legs: [
  { id: 'T1', type: 'transit', startM: 0, lengthM: 370, speedMph: 3.5, coordinates: [RAMP, P2, START] },
  { id: 'L1', type: 'troll', startM: 370, lengthM: 600, speedMph: 1.8, depthFt: 35, coordinates: SWEEP, stops: [] },
], changes: [] };
const boat = (at, mph, courseDeg) => ({ lon: at[0], lat: at[1], mph, courseDeg });

test('2. "Lines in" knows the way the leg goes', () => {
  const lin = planPopups(PLAN).find((p) => p.kind === 'in');
  assert.equal(lin.legId, 'L1');
  assert.ok(Math.abs(lin.headingDeg - 209) <= 1, `${lin.headingDeg}`);
});

test('2. on the day the box follows, the lines go in once the sweep is in, near its start and going its way', () => {
  const pops = planPopups(PLAN);
  const onRun = new Set(['T1']), onSweep = new Set(['L1']);
  const day = new Set(['T1', 'L1']);
  // 12/21: 90 m short of the start on the run at 3.5 mph, heading 167°. A minute ahead it came up here.
  const coming = toward(START, 347, 90);
  assert.deepEqual(popupsDue(pops, boat(coming, 3.5, 167), { fired: new Set() }, { legIds: day }).map((p) => p.id), ['leg:L1'],
    'with no piece known it is still a minute ahead');
  const st = { fired: new Set() };
  assert.deepEqual(popupsDue(pops, boat(coming, 3.5, 167), st, { legIds: day, nowLegIds: onRun }), [], 'the run is not done');
  // the sweep went in with the boat 20 m past the start, still pointing north-west, then coming round
  const past = toward(START, 140, 20);
  assert.deepEqual(popupsDue(pops, boat(past, 1.6, 320), st, { legIds: day, nowLegIds: onSweep }), [], 'pointing the other way');
  assert.deepEqual(popupsDue(pops, boat(past, 1.7, 285), st, { legIds: day, nowLegIds: onSweep }), [], 'still coming round');
  assert.deepEqual(popupsDue(pops, boat(past, 1.8, 240), st, { legIds: day, nowLegIds: onSweep }).map((p) => p.id), ['leg:L1'],
    'on its way');
  assert.deepEqual(popupsDue(pops, boat(past, 1.8, 209), st, { legIds: day, nowLegIds: onSweep }), [], 'once');
  // far from the start it waits, and with no course (stopped) it goes on the piece and the distance alone
  const far = toward(START, 20, 400);
  assert.ok(metres(far, START) > 150);
  assert.deepEqual(popupsDue(pops, boat(far, 1.8, 209), { fired: new Set() }, { nowLegIds: onSweep }), []);
  assert.deepEqual(popupsDue(pops, boat(past, 0, null), { fired: new Set() }, { nowLegIds: onSweep }).map((p) => p.id), ['leg:L1']);
});

test('3. the steering panel hands it the piece the box is on', () => {
  const panel = read('../js/modules/autopilot-panel.js');
  assert.match(panel, /const nowLegIds = cur \? new Set\(cur\.legIds \|\| \[\]\) : null;/);
  assert.match(panel, /popupsDue\(P\.list, boat, P\.st, \{ legIds, nowLegIds \}\)/);
});

// 12/22, Wateree from Clearwater Cove: "Entry into sweep 1 is still broken". The run as the box got it (its W lines):
// the ramp, 27 m, 297 m at 248°, then a 6 m jog to 325° onto where the lines go in. The box held the jog's heading at
// the run's end and turned right 70° for nothing before sweep 1 (out at 109°) sent it round.
const CW_RAMP = [-80.730667, 34.380474], CW_P2 = [-80.730586, 34.380231], CW_P3 = [-80.733586, 34.379231];
const CW_START = [-80.733626, 34.379279];
const CW_RUN = [CW_RAMP, CW_P2, CW_P3, CW_START];

test('1. a run that ends with a short jog runs straight into where the lines go in', () => {
  assert.deepEqual(noDoubleBackAtEnd(CW_RUN, water(30), { floorFt: 20 }), [CW_RAMP, CW_P2, CW_START]);
  // over water shallower than the floor it keeps the jog
  assert.deepEqual(noDoubleBackAtEnd(CW_RUN, water(15), { floorFt: 20 }), CW_RUN);
  // a short first piece out of the ramp is not the end, and stays
  assert.equal(noDoubleBackAtEnd(CW_RUN, water(30), { floorFt: 20 })[1], CW_P2);
  // a long last piece with a bend under a right angle is left as it is
  assert.deepEqual(noDoubleBackAtEnd([CW_RAMP, CW_P2, CW_P3], water(30), { floorFt: 20 }), [CW_RAMP, CW_P2, CW_P3]);
  // jogM 0: only the doubling back, as on 12/21
  assert.deepEqual(noDoubleBackAtEnd(CW_RUN, water(30), { floorFt: 20, jogM: 0 }), CW_RUN);
});

// 12/26, Moultrie from Short Stay again: "Entry into sweep 1 is still stupid". The box's W lines had the 12/21 hook in
// them: the line of a run with the lines up is asked of the water router again when the day is built, and neither fix
// above was on that. This is the router's own answer that day, from the end of the docks' lane (two points, the last one
// 23 m past where the lines go in).
const LANE = [-79.988955, 33.254057], START26 = [-79.9881597, 33.2516693], RAMP26 = [-79.988716, 33.254519];
const ROUTER = { distanceM: 276, coordinates: [[-79.988788, 33.253924], [-79.987988, 33.251524]], minDepthHeld: true };
const router = async (from) => (from === LANE ? { ...ROUTER, coordinates: ROUTER.coordinates.slice() }
  : { ...ROUTER, coordinates: ROUTER.coordinates.slice().reverse() });

test('4. the water router\'s line runs straight into where the lines go in, both ways', async () => {
  const route = comesStraightIn(router, water(30), { floorFt: 6 });
  const out = await route(LANE, START26);
  assert.deepEqual(out.coordinates, [LANE, START26]);
  assert.ok(Math.abs(out.distanceM - 274) <= 2, `${out.distanceM}`);
  assert.equal(out.minDepthHeld, true, 'what else the router said is kept');
  assert.deepEqual((await route(START26, LANE)).coordinates, [START26, LANE]);
  // with the docks' lane on the front it is the ramp, the lane's end, where the lines go in: nothing past it
  const day = byTheLane(route, RAMP26, LANE);
  assert.deepEqual((await day(RAMP26, START26)).coordinates, [RAMP26, LANE, START26]);
  assert.deepEqual((await day(START26, RAMP26)).coordinates, [START26, LANE, RAMP26]);
});

test('4. it keeps the router\'s line where the straight one is too shallow, or there is no chart or no answer', async () => {
  const shoal = (pt) => (pt[1] < 33.2525 && pt[1] > 33.2518 && pt[0] < -79.98815 ? 4 : 30);
  const c = (await comesStraightIn(router, shoal, { floorFt: 6 })(LANE, START26)).coordinates;
  assert.deepEqual(c[c.length - 2], ROUTER.coordinates[1], 'the hook stays over a 4 ft shoal');
  assert.equal(comesStraightIn(router, null), router);
  assert.equal(await comesStraightIn(async () => null, water(30))(LANE, START26), null);
});

test('4. Build the day uses it', () => {
  assert.match(read('../js/modules/plan-water-ui.js'),
    /byTheLane\(comesStraightIn\(waterRouter\([^;]*?\), T\.depthAt,\s*\{ floorFt: TRANSIT_MIN_DEPTH_FT \}\), T\.ramp/);
});
