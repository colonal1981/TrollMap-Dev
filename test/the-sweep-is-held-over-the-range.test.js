// The sweep is held over the range, turns where he turns, and turns here when he says.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-01. Shown that his Monday track followed no contour and that his heading held, Ryan: "What I am bad at without
// the autopilot is sticking closer to a depth and avoiding shallow spots. What I want this to do is do what I do but keep
// it closer to a depth but don't just turn to chase a depth. My nudges were to try and get back to the shallower water
// when I was running too deep." Then: "I think may main problem was the length of lanes and that it wanted to hug too
// closely to one depth... a depth range is more realistic... go ahead and make the changes". Of where a sweep turns:
// "Turn by default....really depends on the lake", for Wateree the mouth of the Lakeside Marina cove and "this big
// island". Of turning early: "The first option is better because I could get turned around fighting a fish and then want
// to resume the route as planned".
//
// What these hold:
//   1. a held line is straight legs, nudged no more than 30 degrees, never over water shallower than the floor within
//      the box's width, and holds more of the range than the contour's own path with legs that short would;
//   2. the far end's turn is a half circle his usual width (61 m since 12/2; 153 m before) where the water holds it,
//      wider where it does not;
//   3. an area's sweeps are held over the reports' whole water, the floor its shallow end less his steering band;
//   4. a turn spot sets where the sweep that goes its way turns, out past SWEEP_OUT_M if that is where it is;
//   5. the day ends on time: the last sweep turned sooner where a whole one does not fit, and after a run it starts the
//      way the run came in and ends heading home;
//   6. Turn here: from the boat, round his width, onto the sweep's own way back, to where the lines went in;
//   7. turn spots are his data: per water and landing, one a way, synced;
//   8. the panel, the map, the Water tab and the sync carry it (source checks);
//   9. the sweep to his turn spot is laid where the depth line breaks on the way (12/01, Wateree on 20-33 ft water: the
//      Lakeside sweep was dropped at 74% on the line), and a day that can only go one way says so;
//  10. his three calls on his first plan from it (12/1): never over water shallower than the reports' own shallowest
//      ("this goes shallower than you said": a 15 ft hump under 12-20 ft lures); the way back over the other part of the
//      range, beside the way out and never crossing it ("they also cross each other and then going south they run
//      basically the exact same depth"); and where his lines go in, set by him ("it doesn't actually need to go into
//      clear water cove... passing in front of this area 34.37579 -80.73744 would be fine"), the two sweeps one line
//      through it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { corridorOf, heldLine, farTurn, farTurns, rangeAlong, HELD_MAX_TURN_DEG, HELD_STEP_M } from '../js/modules/plan-held.js';
import { layAreas, optionLoop, optionLines, runCrankbaits, SWEEP_OUT_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { dayPieces, metres } from '../js/utils/autopilot-route.js';
import { turnHereRoute } from '../js/utils/sweep-day.js';
import { turnSpotRecord, turnSpotsFor, spotsItReplaces, linesInFor, linesInRecordFor, TURN_KIND, LINES_IN_KIND } from '../js/modules/turn-spots.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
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
const DAY = lay();
const AREA = DAY.areas[0];
const turnDeg = (c) => {
  const out = [];
  for (let k = 2; k < c.length; k++) {
    const b1 = Math.atan2(c[k - 1][0] - c[k - 2][0], c[k - 1][1] - c[k - 2][1]) * 180 / Math.PI;
    const b2 = Math.atan2(c[k][0] - c[k - 1][0], c[k][1] - c[k - 1][1]) * 180 / Math.PI;
    out.push(Math.abs(((b2 - b1 + 540) % 360) - 180));
  }
  return out;
};

test('a held line is straight legs nudged 30 degrees or less, never over water under the floor, and holds the range', () => {
  // a wandering spine along the east side of the 35 ft band, past the hump
  const spine = Array.from({ length: 31 }, (_, k) => [-79.9855 + 0.0006 * Math.sin(k / 3), 33.235 + k * 0.0015]);
  const C = corridorOf(LAKE, [spine], {});
  const o = { rangeFt: [30, 43], floorFt: 25, depthAt: C.depthAt, shallowAt: C.shallowAt };
  const h = heldLine(spine, o);
  assert.ok(h, 'a held line');
  assert.ok(h.legsM.length >= 1 && h.legsM.length <= 12, `${h.legsM.length} legs`);
  // longitude metres at this latitude: the bend between legs, in true degrees
  const xy = (p) => [p[0] * 111320 * Math.cos(33.26 * Math.PI / 180), p[1] * 110540];
  assert.ok(turnDeg(h.coords.map(xy)).every((d) => d <= HELD_MAX_TURN_DEG + 0.5), turnDeg(h.coords.map(xy)).join());
  const r = rangeAlong(h.coords, o);
  assert.ok(r.shallowestFt >= 25, `shallowest ${r.shallowestFt}`);
  assert.ok(r.inRange >= 0.9, `in range ${r.inRange}`);
  // the hump is 12 ft: no leg runs over it
  for (let k = 1; k < h.coords.length; k++) {
    const a = h.coords[k - 1], b = h.coords[k];
    for (let t = 0; t <= 50; t++) {
      const p = [a[0] + (b[0] - a[0]) * t / 50, a[1] + (b[1] - a[1]) * t / 50];
      assert.ok(!(p[0] > HUMP[0] - 0.00006 && p[0] < HUMP[2] + 0.00006 && p[1] > HUMP[1] - 0.00005 && p[1] < HUMP[3] + 0.00005), 'over the hump');
    }
  }
});

test('the far end turns on a half circle his usual width where the water holds it, wider where it does not', () => {
  // 12/2: his usual turnaround, 61 m (TURNAROUND_M), first; 153 m was "really wide"
  const F = [-79.99, 33.3], o = { rangeFt: [30, 43], floorFt: 25, depthAt: () => 38, shallowAt: () => 38 };
  const t = farTurn(F, 0, o);
  assert.equal(t.acrossM, 61);
  assert.ok(Math.abs(metres(F, t.at) - 61) < 2, `${metres(F, t.at)} m over`);
  // shallow just where his usual turn would end, either side: the next wider one, which comes round past it
  const kx = 111320 * Math.cos((33.3 * Math.PI) / 180);
  const ends = [[F[0] + 61 / kx, F[1]], [F[0] - 61 / kx, F[1]]];
  const wider = farTurn(F, 0, { ...o, shallowAt: (p) => (ends.some((e) => metres(e, p) < 10) ? 10 : 38) });
  assert.ok(wider && wider.acrossM > 61 && wider.acrossM <= 153, wider && `${wider.acrossM} m across`);
  assert.equal(farTurn(F, 0, { ...o, shallowAt: () => 10 }), null);
});

test('every far-end turn that holds is offered, his usual width first, so the way back can leave from one that is not in a cove mouth', () => {
  const F = [-79.99, 33.3], o = { rangeFt: [30, 43], floorFt: 25, depthAt: () => 38, shallowAt: () => 38 };
  const all = farTurns(F, 0, o);
  assert.equal(all.length, 10, 'two sides at each of five widths');
  assert.deepEqual(all[0], farTurn(F, 0, o));
  assert.deepEqual([...new Set(all.map((x) => x.acrossM))], [61, 79, 101, 122, 153]);
  for (let k = 1; k < all.length; k++) assert.ok(all[k].acrossM >= all[k - 1].acrossM);
  // the east side shallow: only the west side's turns are offered
  const west = farTurns(F, 0, { ...o, shallowAt: (p) => (p[0] > F[0] + 0.0001 ? 10 : 38) });
  assert.ok(west.length >= 5 && west.every((t) => t.at[0] < F[0]));
});

test('an area\'s sweeps go out over the shallower part of the reports\' water and back beside it over the deeper part, never under its shallowest', () => {
  // a bank stepping down in bands a hundred metres wide, as a real one does: 30-40 ft water, the middle line 35, the way
  // out over the 33 ft band and the way back over the 38 ft band beside it
  const B33 = [-79.996, 33.203, -79.984, 33.327], B38 = [-79.9948, 33.204, -79.9852, 33.326], B45c = [-79.9936, 33.205, -79.9864, 33.325];
  const banded = [band(B10, B20, 10), band(B20, B33, 20), band(B33, B38, 33), band(B38, B45c, 38), band(B45c, null, 45)];
  const day = lay({ daFeatures: banded, waterFt: [30, 40] });
  assert.ok(!day.error, day.error);
  const area = day.areas[0];
  assert.ok(area.sweeps);
  const outside = (p, line) => {
    // metres from p to the line
    let best = Infinity;
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], n = Math.max(1, Math.ceil(metres(a, b) / 5));
      for (let t = 0; t <= n; t++) best = Math.min(best, metres(p, [a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]));
    }
    return best;
  };
  for (const l of area.laps) {
    assert.ok(l.sweep.held, `${l.sweep.arm} held`);
    assert.deepEqual([l.sweep.rangeFt, l.sweep.outRangeFt, l.sweep.backRangeFt, l.sweep.floorFt], [[30, 40], [30, 35], [35, 40], 30]);
    const [out, back] = l.legs;
    assert.deepEqual([out.half, back.half], ['out', 'back']);
    assert.ok(out.held.shallowestFt >= 30 && back.held.shallowestFt >= 30, `${out.held.shallowestFt} / ${back.held.shallowestFt}`);
    assert.ok(out.held.inRange >= 0.6 && back.held.inRange >= 0.6, `${out.held.inRange} / ${back.held.inRange}`);
    // side by side: the way back's held line (after its half circle) never on the way out, but where it comes in
    const bc = back.coords.slice(0, -1).filter((p) => metres(p, out.coords[0]) > 200);
    assert.ok(bc.every((p) => outside(p, out.coords) > 1), 'the way back touches the way out');
    assert.ok(back.turnAcrossM >= 60);
  }
  const i = day.options.findIndex((o) => / all day$/.test(o.label));
  assert.match(optionLines(day, day.options[i]).join('\n'),
    /in straight legs out over 30-35 ft and back beside it over 35-40 ft, never over water under 30 ft/);
});

test('a way back never touches its way out but where it comes in, and goes on from its turn on its heading', () => {
  const spine = Array.from({ length: 31 }, (_, k) => [-79.99, 33.235 + k * 0.0015]);
  const C = corridorOf(LAKE, [spine], {});
  const o = { rangeFt: [30, 45], floorFt: 25, depthAt: C.depthAt, shallowAt: C.shallowAt };
  const out = heldLine(spine, o);
  assert.ok(out);
  const rev = spine.slice().reverse();
  rev[rev.length - 1] = out.coords[0];
  // started 140 m east of the far end: it stays east
  const back = heldLine([[-79.9885, rev[0][1]], ...rev.slice(1)], { ...o, noCross: out.coords, startBrg: Math.PI });
  assert.ok(back, 'a way back');
  assert.ok(back.coords.slice(0, -1).every((p) => p[0] > -79.99), 'east of the way out');
  assert.ok(Math.abs(back.headings[0] - 180) <= HELD_MAX_TURN_DEG + 0.5, `first heading ${back.headings[0]}`);
  // started west of its far end and ending east of its middle: no way back that does not cross it
  const mid = rev.filter((p) => p[1] > 33.2515);
  assert.equal(heldLine([[-79.9915, mid[0][1]], ...mid.slice(1), [-79.9885, 33.25]], { ...o, noCross: out.coords }), null);
});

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

test('where his lines go in is his data: one a landing on a water, the newest kept', () => {
  const now = new Date('2026-12-01T22:00:00Z');
  const a = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.73744, 34.37579], kind: LINES_IN_KIND, now });
  const b = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.736, 34.376], kind: LINES_IN_KIND, now: new Date(now.getTime() + 5) });
  const t = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.76093, 34.38049], now });
  assert.equal(a.kind, LINES_IN_KIND);
  assert.match(a.id, /^linesin-wateree_lake-Clearwater_Cove-/);
  assert.deepEqual(linesInFor([a, b, t], 'wateree_lake', 'Clearwater Cove'), [-80.736, 34.376]);
  assert.deepEqual(linesInRecordFor([a, t], 'wateree_lake', 'Clearwater Cove'), { id: a.id, at: [-80.73744, 34.37579] });
  assert.equal(linesInFor([a, b], 'wateree_lake', 'Colonel Creek'), null);
  assert.deepEqual(spotsItReplaces([a, t], b, null).map((r) => r.id), [a.id], 'the old one, not his turn spots');
  assert.deepEqual(turnSpotsFor([a, b, t], 'wateree_lake', 'Clearwater Cove').map((s) => s.at), [[-80.76093, 34.38049]]);
  assert.equal(turnSpotRecord({ water: 'w', landing: 'l', at: [0, 0], kind: 'x' }), null);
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

test('the day ends on time: the last sweep is turned sooner where a whole one does not fit', () => {
  const i = DAY.options.findIndex((o) => / all day$/.test(o.label));
  const step = DAY.options[i].steps.find((s) => s.kind === 'area');
  const whole = Math.min(...AREA.laps.map((l) => l.minutes));
  assert.ok(step.leftMin < whole, `${step.leftMin} min left, a sweep is ${whole}`);
  const last = step.lapList[step.lapList.length - 1];
  if (last.sweep.short) {
    assert.ok(last.sweep.outM < AREA.laps.find((l) => l.sweep.arm === last.sweep.arm).sweep.outM);
    assert.equal(last.sweep.farther, null);
    assert.equal(last.sweep.cross, null);
  }
  // the sweeps alternate one way and the other, all day
  const arms = step.lapList.map((l) => l.sweep.arm);
  for (let k = 1; k < arms.length; k++) assert.notEqual(arms[k], arms[k - 1], arms.join());
});

test('turn here: from the boat, round his width, onto the sweep\'s own way back, to where the lines went in', () => {
  const i = DAY.options.findIndex((o) => / all day$/.test(o.label));
  const loop = optionLoop(DAY, i);
  const plan = { legs: loop.legs.map((l, k) => ({ id: `L${k + 1}`, type: 'troll', runId: `x#${l.name}`, coordinates: l.coords, again: l.again, sweep: l.sweep })) };
  const p = dayPieces(plan).find((x) => x.sweep);
  assert.ok(p && p.closed === false && !p.again, 'a sweep goes in one way, with no ring');
  // the boat 1.2 km out along the way out (the line is a few long straight legs: find the point on it)
  let d = 0, k = 0;
  while (d + metres(p.coords[k], p.coords[k + 1]) < 1200) { d += metres(p.coords[k], p.coords[k + 1]); k++; }
  const f = (1200 - d) / metres(p.coords[k], p.coords[k + 1]);
  const boat = [p.coords[k][0] + (p.coords[k + 1][0] - p.coords[k][0]) * f, p.coords[k][1] + (p.coords[k + 1][1] - p.coords[k][1]) * f];
  const r = turnHereRoute(p, boat, { okAt: () => true });
  // his usual turnaround (61 m, 12/2) where the water holds it
  assert.ok(r && r.checked && r.acrossM === 61, JSON.stringify(r && { across: r.acrossM, checked: r.checked }));
  assert.ok(metres(r.coords[0], boat) < 1, 'from the boat');
  assert.ok(metres(r.coords[r.coords.length - 1], p.coords[p.coords.length - 1]) < 1, 'to where the lines went in');
  // it goes nowhere near the far end
  assert.ok(Math.min(...r.coords.map((q) => metres(q, p.sweep.farEnd))) > 500, 'not on to the far end');
  // where the water holds only a narrow turn, a narrow one; with no chart, the turn as laid and said
  const C = { okAt: (q) => metres(q, boat) < 120 };
  const narrow = turnHereRoute(p, boat, C);
  assert.ok(narrow.acrossM <= 61 || !narrow.checked, JSON.stringify({ across: narrow.acrossM, checked: narrow.checked }));
  assert.equal(turnHereRoute(p, boat).checked, false);
});

test('turn spots are his: per water and landing, one a way from the landing, a new one the same way replacing it', () => {
  const now = new Date('2026-12-01T20:00:00Z');
  const a = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.7076, 34.3574], now });
  assert.equal(a.kind, TURN_KIND);
  assert.match(a.id, /^turn-wateree_lake-Clearwater_Cove-\d+$/);
  const b = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.7609, 34.3805], now: new Date(now.getTime() + 1) });
  const c = turnSpotRecord({ water: 'wateree_lake', landing: 'Colonel Creek', at: [-80.79, 34.37], now });
  assert.deepEqual(turnSpotsFor([a, b, c, { kind: 'garmin_mark' }], 'wateree_lake', 'Clearwater Cove').map((s) => s.at),
                   [[-80.7076, 34.3574], [-80.7609, 34.3805]]);
  const from = [-80.7311, 34.3771];
  const a2 = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.715, 34.362], now: new Date(now.getTime() + 2) });
  assert.deepEqual(spotsItReplaces([a, b, c], a2, from).map((r) => r.id), [a.id], 'the same way only');
  assert.equal(turnSpotRecord({ water: '', landing: 'x', at: [0, 0] }), null);
});

test('the panel, the map, the Water tab and the sync carry the held sweeps, the turn spots and turn here', () => {
  const panel = read('js/modules/autopilot-panel.js');
  assert.match(panel, /function turnHere\(\)/);
  assert.match(panel, /data-ap="turn-here"/);
  assert.match(panel, /if \(card\.what === 'turn'\) \{/);
  assert.match(panel, /function offerTurnHere\(i, p\)/);
  assert.match(panel, /turnHereRoute\(p, boat, \{ okAt: \(pt\) => C\.shallowAt\(pt\) >= floor \}\)/);
  const map = read('js/modules/loop-on-map.js');
  assert.match(map, /what === 'spot-yes' \|\| what === 'spot-in' \|\| what === 'spot-off' \|\| what === 'spot-no'/);
  assert.match(map, /S\.turnSpots = snap\.slug && snap\.rampName \? turnSpotsFor\(recs, snap\.slug, snap\.rampName\) : \[\];/);
  assert.match(map, /S\.linesIn = snap\.slug && snap\.rampName \? linesInRecordFor\(recs, snap\.slug, snap\.rampName\) : null;/);
  assert.match(map, /<button data-lom="spot-in" class="small">Lines go in here<\/button>/);
  const ui = read('js/modules/plan-water-ui.js');
  assert.match(ui, /turnSpots = turnSpotsFor\(recs, T\.r2Key, T\.rampName\);/);
  assert.match(ui, /linesIn = linesInFor\(recs, T\.r2Key, T\.rampName\);/);
  assert.match(ui, /landings, turnSpots, linesIn,/);
  assert.match(read('js/modules/cloud-sync.js'), /turn: 'settings',/);
  assert.match(read('js/utils/autopilot-route.js'), /p\.closed = !p\.again && !p\.sweep;/);
});

test('the sweep to his turn spot is laid though the depth line breaks on the way there', () => {
  // the 35 and 45 ft water broken by 2 km of 60 ft across the whole of it, between where the lines go in and his spot
  const lake = [band(B10, B20, 10), band(B20, B35, 20),
    band([-79.996, 33.203, -79.984, 33.28], [-79.993, 33.206, -79.987, 33.2795], 35), band([-79.993, 33.206, -79.987, 33.2795], null, 45),
    band([-79.996, 33.30, -79.984, 33.327], [-79.993, 33.3005, -79.987, 33.324], 35), band([-79.993, 33.3005, -79.987, 33.324], null, 45),
    band([-79.996, 33.28, -79.984, 33.30], null, 60), band(HUMP, null, 12)];
  const d = lay({ daFeatures: lake, turnSpots: [{ id: 'past-the-deep', at: [-79.99, 33.31] }] });
  const a = d.areas[0];
  assert.ok(a.sweeps);
  const toSpot = a.laps.find((l) => l.sweep && l.sweep.turnSpot && l.sweep.turnSpot.id === 'past-the-deep');
  assert.ok(toSpot, 'the sweep to his spot');
  assert.ok(toSpot.sweep.held, 'held');
  const far = toSpot.legs[0].coords.at(-1);
  assert.ok(metres(far, [-79.99, 33.31]) < 500, `turns ${Math.round(metres(far, [-79.99, 33.31]))} m from his spot`);
});

test('a day whose sweeps can only go one way says so, and offers no other way at the pass', () => {
  const lake = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
  const d = lay({ ramp: [-79.99, 33.2005], daFeatures: lake, places: [{ at: [-79.99, 33.2045], name: 'South end', n: 4, why: 'x' }] });
  const a = d.areas[0];
  assert.ok(a.sweeps);
  assert.equal(new Set(a.laps.map((l) => l.sweep.arm)).size, 1);
  const said = optionLines(d, d.options[0]).join('\n');
  assert.match(said, /the same way each time \(none could be laid the other way from there\)/);
  assert.match(said, /passing where the lines went in: another pass, or head in/);
  assert.doesNotMatch(said, /one way then the other/);
});
