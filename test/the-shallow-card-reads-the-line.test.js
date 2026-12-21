// Personal use only, not for distribution or resale; not for navigation.
//
// THE SHALLOW-SPOT CARD READS THE WATER ON THE LINE, NOT BESIDE IT.
//
// Ryan, 2026-12-21, on Moultrie with the box holding the line within a few metres: "I keep getting shallow water
// ahead but I am pretty sure it is talking about water way off to the side". The card read `envelope`, the shallowest
// water within the wander (25 m) either side of the line. His plan's sweep legs against his sounder, from the box's
// logs: a station the plan had at 20 ft, the boat passed 1 m from it reading 32.2 ft; 19 ft, passed 12 m away reading
// 48.3 ft; 17 ft, 21 m away, 39.7 ft.
//
// What these hold:
//   1. the card reads the line's own depth where the leg carries it, and the wander only where it does not;
//   2. the line's depth rides from the piece to the plan's leg, the right way round, and into the saved plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { depthCues, assemblePlan } from '../js/modules/plan-assemble.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const flat = (ft = 35) => Array(25).fill(ft);
const leg = (o) => ({ legs: [{ id: 'L1', startM: 0, lengthM: 1000, stops: [], envelopeStepM: 40, ...o }] });

test('1. a shallow spot beside the line is not a shallow spot ahead', () => {
  const side = flat(); side[10] = 20; side[11] = 19;           // 25 m off the line
  assert.equal(depthCues(leg({ envelope: side })).length, 1, 'read off the wander it came up');
  assert.equal(depthCues(leg({ envelope: side, envelopeLine: flat() })).length, 0, 'on the line it is 35 ft');
});

test('1. a shallow spot on the line still comes up, with the line\'s depth', () => {
  const side = flat(); side[10] = 12;
  const line = flat(); line[10] = 18;
  const [c] = depthCues(leg({ envelope: side, envelopeLine: line }), { spreadM: 27 });
  assert.equal(c.depthFt, 18);
  assert.equal(c.atM, 400 - 27);
});

function cand(id, fromLon, toLon, lat, extra = {}) {
  const coordinates = [];
  for (let i = 0; i <= 10; i++) coordinates.push([fromLon + ((toLon - fromLon) * i) / 10, lat]);
  const lengthM = Math.abs(toLon - fromLon) * 111320 * Math.cos((lat * Math.PI) / 180);
  return { runId: id, runIndex: Number(id.split('#')[1]), startM: 0, lengthM, depthFt: 35,
           start: coordinates[0], end: coordinates[coordinates.length - 1], coordinates, passes: [], support: null, ...extra };
}

test('2. the line\'s depth rides onto the plan\'s leg', () => {
  const n = 48, envelope = Array(n).fill(30), envelopeLine = Array.from({ length: n }, (_, i) => 30 + i);
  const plan = assemblePlan({
    candidates: [cand('w#1', -80.72, -80.70, 34.38, { envelope, envelopeLine, envelopeStepM: 40 })],
    launch: [-80.73, 34.38], loadout: { rods: [{ id: 'R1', rig: 'fluoro', role: 'troll', lure: 'A-Rig Medium' }] },
    deploy: { 'w#1': { port: 'R1' } }, stops: [], changes: [], launchTime: '06:00', returnTime: '15:00', usableAh: 80,
  });
  const L = plan.legs.find((l) => l.type === 'troll');
  assert.ok(Array.isArray(L.envelopeLine) && L.envelopeLine.length === n);
  // the same way round as the leg's own envelope: its first station is the line's first or last, as the leg runs
  const fwd = L.envelopeLine[0] === 30;
  assert.equal(L.envelopeLine[0], fwd ? 30 : 30 + n - 1);
});

test('2. from the piece, and into the saved plan', () => {
  assert.match(read('../js/modules/plan-from-water.js'),
    /envelopeLine: Array\.isArray\(piece\.envelopeLine\) && piece\.envelopeLine\.length \? piece\.envelopeLine : undefined,/);
  const asm = read('../js/modules/plan-assemble.js');
  assert.match(asm, /envelopeLine: legEnvelopeLine \|\| undefined,/);
  assert.match(asm, /envelopeLine: prev\.envelopeLine \? prev\.envelopeLine\.slice\(\)\.reverse\(\) : undefined,/);
  assert.match(read('../js/modules/plan-builder.js'),
    /envelopeLine: Array\.isArray\(l\.envelopeLine\) && l\.envelopeLine\.length \? l\.envelopeLine : undefined,/);
});
