// Personal use only, not for distribution or resale; not for navigation.
//
// HIS A-RIG BUILT ON THE ROD IS KNOWN TO THE PLANNER, AND A ROD KEPT AS TIED IS NO RETIE.
//
// Ryan's Lake Marion plan for 1/2/27 (Rowland, made 1/1 evening). R5 was his A-rig on four 1/2 oz heads and a 3/4 oz
// underspin middle, built head by head on the rod (12/31). The planner's lookups asked TACKLE_INVENTORY for it by name,
// where no built rig is, so: its 80 ft stayed at the model's "15-19 ft" where the app's own numbers run it 20-24 ft at
// 2 mph, under the day's 19.7 ft floor (the Hit Stick beside it was shortened 55 -> 49 ft); and the plan said "only one
// rod rigged to troll can be slowed down to fish that deep: R3" with two A-rigs aboard. It also kept all six rods as
// tied, fished two, and called R2, R4 and R6 "a retie it is asking for".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemblePlan } from '../js/modules/plan-assemble.js';
import { lureNamed } from '../js/data/tackle-inventory.js';
import { depthWindow } from '../js/data/lure-knowledge.js';

const BUILT = 'A-Rig – four 1/2oz heads, 3/4oz underspin middle (~4.35oz)';
const HIT = 'Berkley Deep Hit Stick 12';

const leg = (runId, min, median) => ({
  runId, lengthM: 1800, depthFt: median, depthMinFt: min, depthMaxFt: median + 8, maxRunDepthFt: min,
  start: [-80.0, 33.24], end: [-79.99, 33.25], coordinates: [[-80.0, 33.24], [-79.995, 33.245], [-79.99, 33.25]],
  passes: [], speedMph: 2.0,
});
const kept = { fromLast: { kept: true } };
const rods = (r6 = kept) => [
  { id: 'R1', lure: HIT, color: 'Black Gold', rig: 'fluoro', role: 'troll', leadFt: 55, runsDepthFt: [15, 19], ...kept },
  { id: 'R2', lure: 'Bandit Walleye Deep', color: 'orange, red throat', rig: 'fluoro', role: 'troll', leadFt: 60, runsDepthFt: [14, 18], ...kept },
  { id: 'R5', lure: BUILT, rig: 'snap', role: 'troll', leadFt: 80, runsDepthFt: [15, 19], ...kept },
  { id: 'R6', lure: BUILT, rig: 'snap', role: 'troll', leadFt: 80, runsDepthFt: [15, 19], ...r6 },
];
const build = (legs, rs) => assemblePlan({
  candidates: legs, launch: [-80.01, 33.235], loadout: { rods: rs },
  deploy: Object.fromEntries(legs.map((l) => [l.runId, { port: 'R5', starboard: 'R1' }])),
  stops: [], changes: [], launchTime: '10:00', returnTime: '17:00', usableAh: 80, lureByName: lureNamed,
});
const rodOn = (plan, runId, id) => (plan.legs.find((l) => l.type === 'troll' && l.runId === runId).rodPlan || {})[id] || {};

test('lureNamed knows his built A-rig by its exact name, and no name inside a longer one', () => {
  const a = lureNamed(BUILT);
  assert.ok(a, 'found');
  assert.equal(a.type, 'umbrella_rig');
  assert.equal(a.weightOz, 4.35);
  assert.equal(lureNamed(HIT).name, HIT);
  assert.equal(lureNamed('berkley deep hit stick 12').name, HIT);
  assert.equal(lureNamed(`${HIT} extra`), null);
  assert.equal(lureNamed(''), null);
});

test('over a 21 ft floor the built A-rig on 80 ft is shortened to clear it, as the Hit Stick is', () => {
  const a = lureNamed(BUILT);
  assert.ok(depthWindow(a, { speedMph: 2, leadFt: 80 }).max > 21, 'the 80 ft the plan kept runs under the floor');
  const floor = leg('lake_marion#area1-lap1-out', 21, 26);
  const plan = build([floor], rods());
  const got = rodOn(plan, floor.runId, 'R5');
  assert.ok(Number.isFinite(got.leadFt) && got.leadFt < 80, `lead ${got.leadFt}`);
  assert.ok(depthWindow(a, { speedMph: 2, leadFt: got.leadFt }).max < 21, `runs to ${depthWindow(a, { speedMph: 2, leadFt: got.leadFt }).max}`);
});

test('two A-rigs aboard on 25 ft water is not "only one rod can be slowed down"', () => {
  const plan = build([leg('lake_marion#area1-lap1-out', 21, 26)], rods());
  assert.equal(plan.warnings.filter((w) => /slowed down to fish that deep|Rig two before you leave/.test(w)).length, 0,
    plan.warnings.join('\n'));
});

test('a rod kept as tied and not fished is no retie; one the plan changed and never fished still is', () => {
  const l = leg('lake_marion#area1-lap1-out', 21, 26);
  const quiet = build([l], rods());
  assert.equal(quiet.warnings.filter((w) => /is a retie it is asking for/.test(w)).length, 0, quiet.warnings.join('\n'));
  const loud = build([l], rods({ fromLast: { kept: false, was: 'A-Rig – five 1/2oz heads (~4.1oz)' } }));
  const said = loud.warnings.filter((w) => /is a retie it is asking for/.test(w));
  assert.equal(said.length, 1, loud.warnings.join('\n'));
  assert.match(said[0], /^R6 /);
});

test('both planner paths hand the assembler lureNamed', () => {
  for (const f of ['../js/modules/plan-water-ui.js', '../js/modules/smart-plan-v2-wiring.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /lureByName: lureNamed,/, f);
  }
});
