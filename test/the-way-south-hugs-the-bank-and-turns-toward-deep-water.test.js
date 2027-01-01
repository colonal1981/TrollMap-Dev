// The way south keeps near the bank, the turn is made where it fits, and the way back is out over deep water, apart.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-02, his plan for Wateree built as one troll, at his southern turn spot. He asked "does the way south and the
// turnaround share water? it looks like the turn around is a 180 turn around?" It did: the way back left from the far end
// on the reverse heading and ran on top of the way out for 370 m, within 10 m of it for about 1.1 km. Then: "that end
// still runs too deep... there is plenty of water for it turn around in... it needs to be closer to the bank on the way
// south and then turn around toward deep water on the way back", and "the way down could even be more shallow so that
// the turn around doesn't have to go as wide". And of his Hit Sticks, which the plan took off every leg over a 20 ft
// floor: "i know thats what the box says but my experience is that they run somewhere 17-20ish or so... which is
// perfect for the water".
//
// What these hold:
//   1. off the range costs more the farther off it is, so where the shallow part of the range is a sliver along a steep
//      bank the line keeps near it rather than anywhere off it;
//   2. where none of his turns holds at the far end (the bank right ahead), the turn is made sooner, as little sooner as
//      one holds and no more than his own turn's width back;
//   3. a way back keeps his tightest turn's width off the way out, but where the two meet;
//   4. the Hit Stick 12 runs 17-20 ft on his rods, not the box's 26-33, and the box's number is kept beside it;
//   5. the planner lays it that way (source checks).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { heldLine, farTurns, turnSooner, HELD_OFF_FT, HELD_APART_M } from '../js/modules/plan-held.js';
import { ACROSS_M, MIN_ACROSS_M } from '../js/modules/plan-turns.js';
import { ratedDepthOf, hisRunningDepthFt, leadForDepth, depthWindow, HIS_RUNNING_DEPTH_FT } from '../js/data/lure-knowledge.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { depthLabel } from '../js/modules/tackle-inventory-ui.js';

// A flat frame in metres: x east, y north, about where his southern spot is.
const LON0 = -80.709, LAT0 = 34.36, MLAT = 110540.0, MLON = 111320.0 * Math.cos((LAT0 * Math.PI) / 180);
const ll = (x, y) => [LON0 + x / MLON, LAT0 + y / MLAT];
const xOf = (p) => (p[0] - LON0) * MLON;
const yOf = (p) => (p[1] - LAT0) * MLAT;
const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
/** The line's points every 10 m along it. */
const every10 = (coords) => {
  const r = [];
  for (let k = 1; k < coords.length; k++) {
    const a = coords[k - 1], b = coords[k], m = Math.hypot(xOf(b) - xOf(a), yOf(b) - yOf(a)), n = Math.max(1, Math.ceil(m / 10));
    for (let t = 0; t < n; t++) r.push([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]);
  }
  return r;
};

// A steep bank along x = 0, the lake to the east: 20 ft at the bank, a foot deeper every 2 m, out to 70 ft.
const bankDepth = (x) => (x < 0 ? 0 : Math.min(70, 20 + x / 2));
const bank = {
  depthAt: (p) => bankDepth(xOf(p)),
  shallowAt: (p) => bankDepth(xOf(p) - 5),
};

test('the way out keeps near the range where it is a sliver along a steep bank, not anywhere off it', () => {
  assert.equal(HELD_OFF_FT, 5);
  // the frame 120 m off the bank (80 ft), the range 20-24 ft (the 8 m nearest the bank)
  const spine = [ll(120, 0), ll(120, 1500)];
  const h = heldLine(spine, { rangeFt: [20, 24], floorFt: 20, ...bank });
  assert.ok(h, 'a held line is laid');
  const xs = every10(h.coords).map(xOf);
  // the old weighing let it stay anywhere off the range; now it comes in toward the bank, never over the floor
  assert.ok(median(xs) < 30, `median ${Math.round(median(xs))} m off the bank`);
  assert.ok(Math.min(...xs) >= 5 - 1e-6, 'never inside the floor');
});

test('where the bank is right ahead of the far end, the turn is made sooner, as little sooner as one holds', () => {
  // the way out runs north along x = 100 to a wall of 10 ft water at y >= 1000; it ends 8 m short of it
  const wall = (p) => (yOf(p) >= 1000 ? 10 : 35);
  const o = { rangeFt: [30, 40], floorFt: 20, depthAt: wall, shallowAt: (p) => Math.min(wall(p), wall(ll(xOf(p), yOf(p) + 5))) };
  const out = { coords: [ll(100, 0), ll(100, 992)] };
  const F = out.coords[1];
  assert.equal(farTurns(F, 0, o).length, 0, 'no half circle of his holds at the far end itself');
  const soon = turnSooner(out, o, { ...o, rangeFt: [20, 30] });
  assert.ok(soon, 'one holds sooner');
  assert.ok(soon.shortM > 0 && soon.shortM <= ACROSS_M, `${soon.shortM} m short`);
  assert.ok(soon.turns.length > 0);
  const end = soon.line.coords[soon.line.coords.length - 1];
  assert.ok(Math.abs(xOf(end) - 100) < 1 && Math.abs(yOf(end) - (992 - soon.shortM)) < 1, 'the way out is cut there');
  assert.equal(soon.line.lengthM, Math.round(992 - soon.shortM));
  // the widest of his that holds there is no wider than the water before the wall allows (a half circle's reach is half its width)
  for (const t of soon.turns) assert.ok(t.acrossM / 2 <= soon.shortM + 8 + 1, `${t.acrossM} m across`);
  // no turn of his holds within his turn's width: none
  assert.equal(turnSooner({ coords: [ll(100, 0), ll(100, 999)] }, { ...o, floorFt: 40 }, o), null);
});

test('a way back keeps off the way out, but where the two meet, and no farther than that (not out into deep water)', () => {
  // 60 m at first (his tightest turn), which along the steep bank south put the way back over 40-50 ft: "the way back is
  // in wayyyyyyyyyyyyyy too deep of water unless the fish are really suspended". Now twice the 5 m the box holds a line to.
  assert.equal(HELD_APART_M, 10);
  assert.ok(HELD_APART_M < MIN_ACROSS_M);
  // a steep bank: the way out north along x = 0 in 25 ft, the bottom a foot deeper every 2 m out; the way back's range,
  // 25-33 ft, is the first 16 m out, and its frame 2 m off the way out
  const bankOut = (p) => (xOf(p) < -10 ? 0 : 25 + Math.max(0, xOf(p)) / 2);
  const steep = { depthAt: bankOut, shallowAt: (p) => Math.min(bankOut(p), bankOut(ll(xOf(p) - 5, yOf(p)))) };
  const out = [ll(0, 0), ll(0, 2000)];
  const beside = { distAt: (p) => Math.abs(xOf(p)) };
  const o = { rangeFt: [25, 33], floorFt: 20, ...steep, beside, noCross: out };
  const back = heldLine([ll(2, 2000), ll(2, 0)], { ...o, meetAt: out[0] });
  assert.ok(back, 'a way back is laid');
  const far = every10(back.coords).filter((p) => yOf(p) > HELD_APART_M + 20 && yOf(p) < 2000 - 100);
  const xs = far.map((p) => Math.abs(xOf(p)));
  assert.ok(median(xs) >= HELD_APART_M - 1, `median ${Math.round(median(xs))} m off the way out`);
  // and not pushed out past its range into deep water
  assert.ok(median(far.map(bankOut)) <= 33, `median ${Math.round(median(far.map(bankOut)))} ft`);
  // without the meeting point given, nothing keeps it off
  const loose = heldLine([ll(2, 2000), ll(2, 0)], o);
  assert.ok(Math.min(...every10(loose.coords).filter((p) => yOf(p) > 100 && yOf(p) < 1900).map((p) => Math.abs(xOf(p)))) < HELD_APART_M);
});

test('the Hit Stick 12 runs 17-20 ft on his rods; the box\'s 26-33 is kept beside it', () => {
  const hs12 = TACKLE_INVENTORY.find((l) => l.id === 'cb_hitstick_12');
  assert.deepEqual(hs12.ratedDepthFt, { min: 26, max: 33 }, 'the box');
  assert.deepEqual(hisRunningDepthFt(hs12), { min: 17, max: 20 });
  assert.deepEqual(ratedDepthOf(hs12), { min: 17, max: 20 });
  // 12/31, his: "yes the chart should replace my guess". The depth is its chart's for the line out (the 17-20 is still
  // what the water pick's crank list reads, plan-areas.js runCrankbaits(), until that is done after his 1/1 trip)
  const w = depthWindow(hs12, { speedMph: 2, leadFt: 100 });
  assert.deepEqual([w.chart, w.min, w.max], [true, 21, 26]);
  // past its chart's deepest (about 29 ft on his braid) the line is the chart's end
  assert.equal(leadForDepth(hs12, 30, 2), 179);
  assert.equal(depthLabel(hs12), 'Line out, to 29ft');
  // only what he has said: the Hit Stick 9 keeps its box, and the table names his baits by id
  assert.deepEqual(ratedDepthOf(TACKLE_INVENTORY.find((l) => l.id === 'cb_hitstick_9')), { min: 18, max: 24 });
  assert.equal(hisRunningDepthFt({ name: 'Berkley Deep Hit Stick 12' }), null);
  for (const id of Object.keys(HIS_RUNNING_DEPTH_FT)) assert.ok(TACKLE_INVENTORY.some((l) => l.id === id), id);
});

test('a day whose first sweep is turned sooner still comes home (source)', () => {
  // 12/2, after the reports named Colonel Creek: "The areas the reports name could not be laid as a day (Cannot read
  // properties of undefined (reading 'end'))". A day whose time fits no whole sweep after the run kept its place at -1,
  // and the move home read the end of no sweep.
  const areas = readFileSync(new URL('../js/modules/plan-areas.js', import.meta.url), 'utf8');
  assert.match(areas, /seq\.push\(sh\); at = j; \}\s*\n\s*break;/);
  assert.match(areas, /if \(seq\.length\) \{ const mv = area\.move\(seq\[seq\.length - 1\]\.end, E\);/);
  const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /console\.warn\('\[pick-water\] the day in the areas could not be laid:', e\)/);
});

test('a far end turns at his usual 61 m first, wider only where it must, and the day leaves that turn as laid', async () => {
  // 12/2, shown his Wateree turnarounds against the 153 m the app laid: "153m is really wide"; of 60 m, "that sounds
  // fairly gentle... i guess we will have to try it and find out"
  const { TURNAROUND_M, turnaroundsTried, ACROSS_M, wideTurnsOnLegs } = await import('../js/modules/plan-turns.js');
  assert.equal(TURNAROUND_M, 61);
  assert.deepEqual(turnaroundsTried(), [61, 79.3, 100.6, 122, 153]);
  assert.equal(ACROSS_M, 153, 'the bends inside a line and the joins between legs are as they were');
  // a way out north, his 61 m half circle, and the way back beside it: the day's wide turns leave the half circle alone
  const F = ll(0, 2000), R = 30.5, arc = [];
  for (let k = 1; k <= 40; k++) { const a = (Math.PI * k) / 40; arc.push(ll(R - R * Math.cos(a), 2000 + R * Math.sin(a))); }
  const back = [...arc.slice(0, -1), ll(61, 2000), ll(61, 0)];
  const arcM = Math.PI * R;
  const legs = [{ name: 'out', coords: [ll(0, 0), F] }, { name: 'back', coords: back, turnArcM: arcM }];
  const r = wideTurnsOnLegs(legs, { depthAt: () => 30, floorOf: () => 20 });
  assert.equal(r.linesIn.length, 0, JSON.stringify(r.linesIn));
  assert.equal(r.turns.length, 0, 'nothing turned again');
  const b = r.legs.find((l) => l.name === 'back');
  assert.ok(arc.slice(0, -1).every((q) => b.coords.some((c) => Math.abs(c[0] - q[0]) < 1e-9 && Math.abs(c[1] - q[1]) < 1e-9)), 'the half circle as laid');
  // without it marked, the same day is "lines in" at that end or turned again
  const plain = wideTurnsOnLegs([legs[0], { name: 'back', coords: back }], { depthAt: () => 30, floorOf: () => 20 });
  assert.ok(plain.linesIn.length > 0 || plain.turns.length > 0);
});

test('his turn spots and where his lines go in sync through the Worker (source)', () => {
  // 12/2: "unknown type: turn" -- the Worker refused his two turn spots and they stayed on the PC
  const worker = readFileSync(new URL('../Worker/trollmap-worker.js', import.meta.url), 'utf8');
  assert.match(worker, /SYNC_STORES = \[[^\]]*"turn"/);
  const sync = readFileSync(new URL('../js/modules/cloud-sync.js', import.meta.url), 'utf8');
  assert.match(sync, /\bturn: 'settings'/);
});

test('the planner lays it that way (source)', () => {
  const areas = readFileSync(new URL('../js/modules/plan-areas.js', import.meta.url), 'utf8');
  assert.match(areas, /turnSooner\(out, turnO, ho, \{ stepM: 25, tries: 2,/);
  assert.match(areas, /meetAt: line\.coords\[0\]/);
  assert.match(areas, /outLeg\.turnedShortM = shortM/);
  const held = readFileSync(new URL('../js/modules/plan-held.js', import.meta.url), 'utf8');
  assert.ok(held.includes('it needs to be closer to the bank on the way') && held.includes('turn around toward deep water on the way'));
  assert.match(held, /\(d < lo \? lo - d : d - hi\)/);
});
