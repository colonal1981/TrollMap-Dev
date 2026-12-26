// The box backs him out along the ramp, whichever way the bow points when he starts.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22, a dock along each side of the ramp: "Backing straight requires the boat to be straight when I start.
// It wasnt"; "I had to keep pushing the stearn away from the dock"; "Straight back isn't helpful if I'm not sitting
// straight to start with"; then "ramp line for backing can be built". And "I can't be pressing buttons on my phone while
// trying not to hit a dock lol". So which way a ramp runs comes from his own trips (Scripts/trip_reader.py ramp_ways()),
// and the phone tells the box by itself.
//
// What these hold:
//   1. a ramp's line is used only where his readings agree: Clearwater and Short Stay do, the rest do not yet;
//   2. the box is told once, only near the ramp, and only a box that says it knows the command;
//   3. the panel says which of the two it is doing;
//   4. (12/22, his two photos from above: "is there any way to tell from these photos whether you have the right heading")
//      a ramp whose docks are measured goes by the docks, not the trips, and the plan's run out and run home go between them.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rampLines as allLines, rampLineNear, rampCommand, pastTheDocks, byTheLane } from '../js/utils/ramp-line.js';
import { RAMP_DOCKS } from '../js/data/ramp-docks.js';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';

const CW = [-80.73077, 34.38044];     // the Clearwater Cove ramp, a public landing
const SS = [-80.0100, 33.2500];       // stands in for Short Stay
const off = (at, eM, nM) => [at[0] + eM / (111320 * Math.cos((at[1] * Math.PI) / 180)), at[1] + nM / 110540];
const trip = (date, at, ...ways) => ({ kind: 'trip_summary', trip: date, date,
  ramp_ways: ways.map(([way, deg], i) => ({ way, deg, at: off(at, (i ? 5 : -4), (i ? -6 : 3)) })) });
// what trip_reader.py read off his trips on 12/22
const rampLines = (t) => allLines(t, []);   // off the trips alone, no docks measured
const TRIPS = [
  trip('2026-09-26', CW, ['out', 226]), trip('2026-11-09', CW, ['out', 231]),
  trip('2026-11-11', CW, ['out', 231], ['in', 238]), trip('2026-11-15', CW, ['out', 227], ['in', 235]),
  trip('2026-11-30', CW, ['out', 228], ['in', 229]), trip('2026-12-22', CW, ['out', 222], ['in', 236]),
  trip('2026-11-08', SS, ['out', 187], ['in', 175]), trip('2026-12-21', SS, ['out', 182], ['in', 197]),
];

describe('the box backs out along the ramp', () => {
  it("reads each ramp's line off his own trips, where they agree", () => {
    const lines = rampLines(TRIPS);
    assert.equal(lines.length, 2);
    const cw = rampLineNear(lines, CW[1], CW[0]);
    assert.ok(cw.deg >= 228 && cw.deg <= 231, `${cw.deg}`);
    assert.deepEqual([cw.readings, cw.of, cw.days, cw.from, cw.to], [10, 10, 6, 222, 238]);
    const ss = rampLineNear(lines, SS[1], SS[0]);
    assert.ok(ss.deg >= 183 && ss.deg <= 187, `${ss.deg}`);
  });

  it('has no line for a ramp read once, one the days disagree on, or one day alone', () => {
    const at = [-81.2, 34.1];
    assert.deepEqual(rampLines([trip('2026-10-12', at, ['out', 214])]), []);
    assert.deepEqual(rampLines([trip('2026-10-26', at, ['out', 152], ['in', 200]), trip('2026-10-31', at, ['out', 247], ['in', 282])]), []);
    assert.deepEqual(rampLines([trip('2026-10-12', at, ['out', 214], ['in', 212], ['out', 215])]), []);
    // three that agree, but not two thirds of what is there
    assert.deepEqual(rampLines([trip('2026-10-12', at, ['out', 214], ['in', 212]), trip('2026-10-13', at, ['out', 215], ['in', 90]),
                                trip('2026-10-14', at, ['out', 20], ['in', 300])]), []);
    assert.deepEqual(rampLines([{ kind: 'trip_summary', date: '2026-12-18' }, null]), []);
    assert.deepEqual(rampLines(undefined), []);
  });

  it('sets one bad day aside, and reads a ramp that runs north', () => {
    const at = [-81.2, 34.1];
    const l = rampLines([trip('2026-10-12', at, ['out', 352], ['in', 4]), trip('2026-10-20', at, ['out', 358], ['in', 1]),
                         trip('2026-10-25', at, ['out', 130])]);
    assert.equal(l.length, 1);
    assert.ok(l[0].deg >= 357 || l[0].deg <= 1, `${l[0].deg}`);
    assert.deepEqual([l[0].readings, l[0].of], [4, 5]);
  });

  it('is the line of the ramp he is at, and none on the water', () => {
    const lines = rampLines(TRIPS);
    const at = off(CW, 30, 30);
    assert.ok(rampLineNear(lines, at[1], at[0]));
    const away = off(CW, 0, 200);
    assert.equal(rampLineNear(lines, away[1], away[0]), null);
    assert.equal(rampLineNear(lines, null, null), null);
    assert.equal(rampLineNear([], CW[1], CW[0]), null);
  });

  it('is written the way the box reads it, short enough for its 47 characters', () => {
    const c = rampCommand(rampLineNear(rampLines(TRIPS), CW[1], CW[0]));
    assert.match(c, /^Ub34\.380\d\d,-80\.730\d\d,2(2[89]|3[01]);$/);
    assert.ok(c.length < 40);
  });

  it('knows a box that takes it from one that does not', () => {
    const s = newStatus();
    applyLine(s, 'TSET max 100 limit 50 half 50 k 23.7 rev 1.0');
    assert.equal(s.ramp, null);                      // 12/22a and before: never sent one
    applyLine(s, 'TSET max 100 limit 50 half 50 k 23.7 rev 1.0 ramp --');
    assert.deepEqual(s.ramp, { outDeg: null });
    assert.equal(s.speed.revMph, 1);
    assert.equal(applyLine(s, 'RAMP line out 229').type, 'ramp');
    assert.equal(s.ramp.outDeg, 229);
    applyLine(s, 'TSET max 100 limit 50 half 50 k 23.7 rev 1.0 ramp 185');
    assert.equal(s.ramp.outDeg, 185);
    assert.equal(applyLine(s, 'RAMP bad').type, 'ramp-bad');
    applyLine(s, 'RAMP none');
    assert.equal(s.ramp.outDeg, null);
  });

  it('reads which of the two it is doing', () => {
    const s = newStatus();
    assert.equal(applyLine(s, "REV on: backing straight on 147, 1.0 mph, throttle from 2%, the ramp's line out 229 (the bow was 19 left of it)").type, 'rev-on');
    assert.equal(s.reverse.rampOut, 229);
    assert.equal(s.targetBox, 147);
    assert.equal(s.reverse.setMph, 1);
    assert.equal(applyLine(s, "REV the bow is 114 off the ramp's line: backing straight on where it points").type, 'rev');
    applyLine(s, 'REV on: backing straight on 34, 1.0 mph, throttle from 2%');
    assert.equal(s.reverse.rampOut, null);
  });

  it('is told by itself, once, and the panel says so', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    const f = panel.slice(panel.indexOf('function tellRamp()'), panel.indexOf('function tellRamp()') + 600);
    assert.match(f, /if \(!S\.status\.ramp \|\| S\.linkState !== 'on' \|\| S\.sending\) return;/);   // first of all: a box that knows it
    assert.match(f, /if \(S\.rampSent === cmd\) return;/);
    assert.match(panel, /planSpeedNow\(false\); tellRamp\(\); \}/);
    assert.match(panel, /S\.rampSent = null; S\.status\.ramp = null; loadTrips\(\)/);
    assert.match(panel, /rampOut != null\) return \['Backing out', 'on'\]/);
    assert.match(panel, /With Hold on, your lever back takes you out along it/);
  });

  it('goes by the docks where they are measured, not by the trips', () => {
    const lines = allLines(TRIPS);
    const cw = rampLineNear(lines, CW[1], CW[0]);
    assert.equal(cw.deg, 236);                       // his trips said 230: the stern into the dock on his right
    assert.equal(cw.docks, true);
    assert.equal(lines.filter((l) => Math.abs(l.at[1] - CW[1]) < 0.001).length, 1);          // and not both
    assert.ok(rampLineNear(lines, SS[1], SS[0]).deg <= 187);           // the rest still off the trips
    assert.equal(rampLineNear(allLines([]), CW[1], CW[0]).deg, 236);   // and with no trips on the phone yet
    assert.match(rampCommand(cw), /^Ub34\.380\d\d,-80\.730\d\d,236;$/);
    // the public ramp across the cove, 220 m off, is not this one
    assert.equal(rampLineNear(lines, 34.379271, -80.728814), null);
  });

  it('at Short Stay goes by the dock, and holds all the way past it', () => {
    const SHORT = [-79.988716, 33.254519];           // the landing in his Moultrie plans
    // his three readings there, the middle 187: toward the rocks
    const trips = [trip('2026-11-08', off(SHORT, -8, -19), ['out', 187], ['in', 175]), trip('2026-12-21', off(SHORT, -5, -12), ['out', 182], ['in', 197])];
    const near = allLines(trips).filter((l) => Math.abs(l.at[1] - SHORT[1]) < 0.01);
    assert.deepEqual(near.map((l) => l.deg), [204]);
    // the box uses the line within 40 m of the place it is given (rampline.h NEAR_M): from the launch to past the end
    const s = (204 * Math.PI) / 180;
    for (const m of [0, 20, 40, 50]) {
      const p = off(SHORT, m * Math.sin(s), m * Math.cos(s));
      const d = Math.hypot((p[0] - near[0].at[0]) * 111320 * Math.cos((p[1] * Math.PI) / 180), (p[1] - near[0].at[1]) * 110540);
      assert.ok(d < 40, `${m} m out is ${d.toFixed(0)} m from it`);
      assert.ok(rampLineNear(allLines(trips), p[1], p[0]));
    }
    const c = rampCommand(near[0]);
    assert.ok(c.length < 47 && c.endsWith(',204;'), c);
  });

  // metres out along the docks and to their right as he looks out, from where he launches
  const D = RAMP_DOCKS[0], B = (D.out * Math.PI) / 180;
  const lane = (p) => {
    const x = (p[0] - D.at[0]) * 111320 * Math.cos((D.at[1] * Math.PI) / 180), y = (p[1] - D.at[1]) * 110540;
    return [x * Math.sin(B) + y * Math.cos(B), x * Math.cos(B) - y * Math.sin(B)];
  };
  const LAUNCH = [-80.730667, 34.380474];            // Launch in his Dec 22 plan
  const TO = [-80.73744, 34.37579];

  it("takes the plan's run out between the docks, clear of their ends, before it turns", async () => {
    const out = pastTheDocks(LAUNCH);
    const [m, side] = lane(out);
    assert.ok(m > D.endM + 15 && Math.abs(side) < 1, `${m} ${side}`);
    assert.equal(pastTheDocks([-80.728814, 34.379271]), null);         // the public ramp: no docks measured, as before
    assert.equal(pastTheDocks(null), null);
    // the graph's nearest point is back by the outside dock, as it was on his screenshot
    const back = [-80.730443, 34.380268], on = [-80.7340, 34.3780];
    const asked = [];
    const route = async (a, b) => { asked.push([a, b]); return { distanceM: 700, coordinates: a === TO ? [on, back] : [back, on] }; };
    const r = byTheLane(route, LAUNCH, out);
    const go = await r(LAUNCH, TO), home = await r(TO, LAUNCH);
    assert.deepEqual(asked, [[out, TO], [TO, out]]);
    assert.deepEqual(go.coordinates, [LAUNCH, out, on]);
    assert.deepEqual(home.coordinates, [on, out, LAUNCH]);
    assert.ok(go.distanceM > 730 && go.distanceM < 760, `${go.distanceM}`);
    // a route between two places on the water is the router's own, and so is every route where no docks are measured
    await r(TO, on);
    assert.deepEqual(asked[2], [TO, on]);
    assert.equal(byTheLane(route, LAUNCH, null), route);
  });

  it('falls back to the route from the launch where the router has none from the lane', async () => {
    const out = pastTheDocks(LAUNCH);
    const r = byTheLane(async (a) => (a === out ? null : { distanceM: 5, coordinates: [LAUNCH, TO] }), LAUNCH, out);
    assert.deepEqual((await r(LAUNCH, TO)).coordinates, [LAUNCH, TO]);
  });

  it('gives both the laid day and the built one the lane', () => {
    const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
    assert.match(ui, /ramp: T\.ramp, rampOut: pastTheDocks\(T\.ramp\), daFeatures/);
    assert.match(ui, /routeWater: byTheLane\(comesStraightIn\(waterRouter\([^;]*?\), T\.ramp, pastTheDocks\(T\.ramp\)\),/);
  });
});
