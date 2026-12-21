// Personal use only, not for distribution or resale; not for navigation.
//
// A BAIT THE LEAD SETS, ASKED FOR A DEPTH AND GIVEN NO LEAD, GETS ONE.
//
// Ryan's Moultrie plan for 12/21 (rerun 12/20): R5, the A-rig on five 1/2 oz heads, asked for 22-26 ft with
// `leadFt: null`. The card printed 22-26 ft and a blank lead, while the plan's own words said "The A-rig and spoon are
// held off bottom by the app's lead". The lead is the app's arithmetic off the depth asked for, and the bottom still
// shortens it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assemblePlan } from '../js/modules/plan-assemble.js';
import { planToTimeline } from '../js/modules/plan-to-timeline.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { depthWindow } from '../js/data/lure-knowledge.js';

const lureByName = (n) => TACKLE_INVENTORY.find((l) => l.name === n) || null;
const ARIG = lureByName('A-Rig – five 1/2oz heads (~4.1oz)');
const HIT = lureByName('Berkley Deep Hit Stick 12');

const leg = (runId, min, median) => ({
  runId, lengthM: 1800, depthFt: median, depthMinFt: min, depthMaxFt: median + 8, maxRunDepthFt: min,
  start: [-80.0, 33.24], end: [-79.99, 33.25], coordinates: [[-80.0, 33.24], [-79.995, 33.245], [-79.99, 33.25]],
  passes: [], speedMph: 1.8,
});
const rods = (arig = {}) => [
  { id: 'R1', lure: HIT.name, color: 'Black Gold', rig: 'fluoro', role: 'troll', leadFt: 80, runsDepthFt: [17, 20] },
  { id: 'R5', lure: ARIG.name, rig: 'snap', role: 'troll', leadFt: null, runsDepthFt: [22, 26], ...arig },
];
const build = (legs, rs) => assemblePlan({
  candidates: legs, launch: [-80.01, 33.235], loadout: { rods: rs },
  deploy: Object.fromEntries(legs.map((l) => [l.runId, { port: 'R1', starboard: 'R5' }])),
  stops: [], changes: [], launchTime: '09:00', returnTime: '16:00', usableAh: 80, lureByName,
});
const r5On = (plan, runId) => (plan.legs.find((l) => l.type === 'troll' && l.runId === runId).rodPlan || {}).R5 || {};

test('the A-rig asked for at 22-26 ft with no lead gets the lead that runs it there, on the card too', () => {
  assert.ok(ARIG && HIT, 'both baits are in his box');
  assert.equal(depthWindow(ARIG, { speedMph: 1.8, leadFt: null }).mode, 'lead');
  const deep = leg('lake_moultrie#area1-lap1-out', 35, 42);
  const plan = build([deep], rods());
  const got = r5On(plan, deep.runId);
  assert.ok(Number.isFinite(got.leadFt) && got.leadFt > 0, `lead ${got.leadFt}`);
  const w = depthWindow(ARIG, { speedMph: 1.8, leadFt: got.leadFt });
  assert.ok(w.min >= 21 && w.max <= 27, `runs ${w.min}-${w.max} on ${got.leadFt} ft`);
  // The card prints that lead, not a blank.
  const t = planToTimeline(plan, { warnings: plan.warnings });
  const card = t.timeline.find((c) => c.legType === 'troll' && (c.rods || []).some((r) => r.rod === 'R5'));
  assert.equal(card.rods.find((r) => r.rod === 'R5').lead, got.leadFt);
  // Said once, where the app's other fits go.
  const said = plan.decisions.filter((d) => /^R5 on lake_moultrie#area1-lap1-out\b.*22-26 ft and named no lead/.test(d));
  assert.equal(said.length, 1, plan.decisions.join('\n'));
});

test('over a shallower floor the bottom still shortens it, and a lead the plan named stands', () => {
  const shallow = leg('lake_moultrie#hump', 24, 30);
  const got = r5On(build([shallow], rods()), shallow.runId);
  assert.ok(Number.isFinite(got.leadFt) && got.leadFt > 0);
  assert.ok(depthWindow(ARIG, { speedMph: 1.8, leadFt: got.leadFt }).max < 24, `lead ${got.leadFt}`);
  const deep = leg('lake_moultrie#deep', 35, 42);
  assert.equal(r5On(build([deep], rods({ leadFt: 90 })), deep.runId).leadFt ?? 90, 90);
});
