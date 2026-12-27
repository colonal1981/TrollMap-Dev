// Personal use only, not for distribution or resale; not for navigation.
//
// THE PLAN CAN RIG A BAIT BEHIND THE JET DIVER.
//
// Ryan, 2026-12-10, the night he bought a Luhr-Jensen Jet Diver 20: "Yeah go ahead and do that, it will be interesting to
// see if Claude will rig it on a plan and what he pairs it with". So the model is told of it and may ask for it; nothing
// asks for it on the model's behalf. Behind it the diver sets the depth: the maker's 20 ft on 100 ft of line at 1.5-2.5
// mph, the bait up to a 4 ft leader under it (mine), less line shallower in proportion (mine), more line not counted.
// It clips to a snap rod "just like I do the trolling weights", so a crankbait behind it rides a snap rod too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, lureByName, DIVERS_OWNED, DIVER, diverCarries, withDiver } from '../js/data/tackle-inventory.js';
import { connectionFor, depthWindow, leadForDepth, trollableBaits, BAIT_BELOW_DIVER_FT } from '../js/data/lure-knowledge.js';
import { planArgsFrom, buildPlanRequest, diverBlock, diverRig } from '../js/modules/plan-prompt.js';
import { assemblePlan } from '../js/modules/plan-assemble.js';
import { planToTimeline, stopRodLine } from '../js/modules/plan-to-timeline.js';
import { rodsAtLaunch } from '../js/modules/rods-at-launch.js';

const SQ = 'Squarebill Crankbait';
const SW5 = 'Swimbait 5" – Jighead';
const SPOON = 'Nichols Lake Fork Flutter Spoon 3/4oz';
const BIG_SPOON = 'Nichols Lake Fork Flutter Spoon 5" 1-1/8oz (FS14-118)';
const DEEP = 'Bandit Walleye Deep';
const conn = (n) => { const l = lureByName(n); return l ? connectionFor(l.type) : null; };
const ask = (rods) => planArgsFrom({ loadout: { rods }, legs: [{ runId: 'w#1', deploy: { port: rods[0].id } }] },
  [{ runId: 'w#1' }], { tackle: TACKLE_INVENTORY.map((l) => l.name), connectionOf: conn });

test('the diver is one, with the maker\'s numbers on it, and carries a spoon, bucktail, paddle tail or shallow crank up to 1 oz', () => {
  assert.equal(DIVERS_OWNED, 1);
  assert.equal(DIVER.name, 'Luhr-Jensen Jet Diver 20');
  assert.deepEqual([DIVER.divesToFt, DIVER.atLeadFt, DIVER.lineLb, DIVER.mph], [20, 100, 17, [1.5, 2.5]]);
  for (const n of [SQ, SW5, SPOON, '3/4oz Bucktail Jig', 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)', 'SR Crankbait (3-5ft)']) {
    assert.ok(diverCarries(lureByName(n)), n);
  }
  for (const n of [DEEP, BIG_SPOON, 'P-Line Laser Minnow 2oz (PLM2)', 'SPRO Prime Bucktail Jig 3oz (SBTJ-3)',
                   'A-Rig – five 1/2oz heads (~4.1oz)', 'Fluke 4" – Jighead']) {
    assert.equal(diverCarries(lureByName(n)), false, n);
  }
  const g = trollableBaits(TACKLE_INVENTORY, { speedMph: 2 });
  assert.ok(!g.legal.some((l) => l.type === 'diver') && !g.refused.some((r) => r.type === 'diver'));
});

// SINCE 2026-12-27 ON HIS LINE: Troll Master's runs of the Jet Diver on PowerPro 30 lb, 20 ft on 87.9 ft of line and
// 25 on 173.3, and on PowerPro 20 lb, 67.4 and 121.4 (DIVER.curve), worked to his DASEE's 0.26 mm (an estimate): 20 ft
// on 79, 25 on 150. Before, the maker's 20 ft on 100 ft of 17 lb mono, in proportion below and flat past it.
test('behind the diver the bait runs where the diver is: 22-26 ft on 100 ft of his braid, shallower on less, a little deeper on more', () => {
  const sq = withDiver(lureByName(SQ));
  assert.equal(BAIT_BELOW_DIVER_FT, 4);
  assert.deepEqual([depthWindow(sq, { speedMph: 2, leadFt: 100 }).min, depthWindow(sq, { speedMph: 2, leadFt: 100 }).max], [22, 26]);
  assert.deepEqual([depthWindow(sq, { speedMph: 2, leadFt: 50 }).min, depthWindow(sq, { speedMph: 2, leadFt: 50 }).max], [16, 20]);
  assert.equal(depthWindow(sq, { speedMph: 2, leadFt: 120 }).max, 27);
  assert.equal(depthWindow(sq, { speedMph: 2, leadFt: 100 }).mode, 'lead');
  assert.equal(depthWindow(lureByName(SQ), { speedMph: 2, leadFt: 100 }).max, 5, 'the bare squarebill is still its box');
  assert.equal(leadForDepth(sq, 22, 2), 79);
  assert.ok(leadForDepth(sq, 40, 2) > 120, 'no line he runs takes it to 40 ft');
  assert.equal(leadForDepth(sq, 12, 2), 22);
  assert.equal(depthWindow(sq, { speedMph: 2.8, leadFt: 100 }).outsideMakerSpeed, true);
  // a flutter spoon behind it needs no weight: the diver answers before the spoon's own rule does
  assert.equal(depthWindow(withDiver(lureByName(SPOON)), { speedMph: 2, leadFt: 100 }).mode, 'lead');
});

test('the model is told of it, and how to ask for it, and is not told to use it', () => {
  const b = diverBlock();
  assert.match(b, /\*\*HIS DIVER\.\*\* He has one \(Luhr-Jensen Jet Diver 20\), bought 12\/10 and not yet fished/);
  assert.match(b, /On his [^\n]+ it runs about 22 ft on 100 ft of line and 23 on 120, the same at 1\.5-2\.5 mph/);
  assert.match(b, /Troll Master's numbers for it, which agree with the maker's 20 ft on 100 ft of 17 lb mono/);
  assert.match(b, /It floats/);
  assert.match(b, /not an A-rig/);
  assert.match(b, /add `"diver": true`/);
  assert.doesNotMatch(b, /\b(must|always) (rig|use|run)/i);
  const p = buildPlanRequest({ water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', date: '2026-12-20', launchTime: '06:30',
    returnTime: '15:00', species: ['Striped Bass'], conditions: {}, candidates: [],
    tackle: TACKLE_INVENTORY.map((l) => l.name), trollable: TACKLE_INVENTORY.filter((l) => l.trollable).map((l) => l.name),
    lureByName }).user;
  assert.match(p, /HIS DIVER/);
  assert.match(p, /you may add "diver": true/);
});

test('the plan keeps the diver on one troll rod with a bait it carries, seats it on a snap, and says why it drops one', () => {
  const a = ask([
    { id: 'R1', lure: SQ, color: 'chartreuse w/ black dot', role: 'troll', runsDepthFt: [20, 24], diver: true },
    { id: 'R2', lure: SW5, color: 'Sight Flash', role: 'troll', runsDepthFt: [20, 24], diver: true },
    { id: 'R3', lure: DEEP, color: 'Purple Shad', role: 'troll', diver: true },
    { id: 'R4', lure: '3/4oz Bucktail Jig', color: 'white', role: 'cast', diver: true },
  ]);
  const rod = (lure) => a.loadout.rods.find((r) => r.lure === lure);
  // the squarebill is tie-only on its own; behind the diver it goes on a snap rod, with the diver's rig said
  assert.equal(rod(SQ).diver, true);
  assert.equal(rod(SQ).rig, 'snap');
  assert.equal(rod(SQ).rigSaid, 'on the Jet Diver 20: the swivel snap to its front fin, 4-5 ft of leader from its bottom snap to the crankbait');
  assert.equal(rod(SQ).inlineWeightOz, undefined);
  assert.equal(rod(SW5).diver, undefined);
  assert.equal(rod(DEEP).diver, undefined);
  const said = a.problems.join('\n');
  assert.match(said, /R2: he has 1 diver, and it is on another rod — no diver/);
  assert.match(said, /R3: a Bandit Walleye Deep does not go behind the diver/);
  assert.match(said, /R4: a diver is for trolling/);
  assert.equal(diverRig({ lure: SPOON }).said, 'on the Jet Diver 20: the swivel snap to its front fin, 4-5 ft of leader from its bottom snap to the spoon');
});

// A Wateree leg with 30 ft of water at its shallowest, and one that comes up to 18.
const leg = (runId, floor) => ({ runId, lengthM: 1800, depthFt: floor + 4, maxRunDepthFt: floor, start: [-80.70, 34.35],
  end: [-80.68, 34.36], coordinates: [[-80.70, 34.35], [-80.69, 34.355], [-80.68, 34.36]], passes: [], speedMph: 2.0 });
const build = (L, rods) => assemblePlan({ candidates: [L], launch: [-80.71, 34.348], loadout: { rods },
  deploy: { [L.runId]: { port: rods[0].id, starboard: rods[1] && rods[1].id } }, stops: [], changes: [],
  launchTime: '06:30', returnTime: '13:00', usableAh: 80, lureByName });
const onDiver = { id: 'R5', lure: SQ, color: 'chartreuse w/ black dot', role: 'troll', rig: 'snap', diver: true,
                  runsDepthFt: [20, 24], rigSaid: diverRig({ lure: SQ }).said };
const other = { id: 'R1', lure: DEEP, color: 'Purple Shad', role: 'troll', rig: 'fluoro', leadFt: 100 };

test('on deep water the app puts it on the line the depth asks for (79 ft of his braid), says the depth, and every card names the diver', () => {
  const plan = build(leg('wateree_lake#81', 30), [onDiver, other]);
  const l = plan.legs.find((x) => x.type === 'troll');
  assert.equal(l.rodPlan.R5.diver, true);
  assert.equal(l.rodPlan.R5.leadFt, 79);
  assert.deepEqual(l.rodPlan.R5.runsDepthFt, [20, 24]);
  assert.equal(l.rodPlan.R5.inlineWeightOz, undefined);
  const said = [...(plan.decisions || []), ...(plan.warnings || [])].join('\n');
  assert.match(said, /R5 on wateree_lake#81[^\n]*: a Squarebill Crankbait behind the Jet Diver 20 goes on 79 ft of line for the 20-24 ft the plan asked for, and runs 20-24 ft on it — Troll Master's numbers for the diver on your [^(]+\(20 ft on 79 ft of line, 25 ft on 150/);
  assert.match(stopRodLine(onDiver, l, plan.legs), /^R5: Squarebill Crankbait · chartreuse w\/ black dot · behind the Jet Diver 20$/);
  const tl = planToTimeline(plan);
  assert.match(JSON.stringify(tl), /"diver":"Jet Diver 20"/);
  const ral = rodsAtLaunch({ plan, timeline: tl.timeline });
  assert.equal(ral.rods.find((r) => r.id === 'R5').weight,
    'On the Jet Diver 20: the swivel snap to its front fin, 4-5 ft of leader from its bottom snap to the crankbait');
});

test('over an 18 ft rise the line comes in so the bait clears it, as for any lead bait', () => {
  const plan = build(leg('wateree_lake#82', 18), [onDiver, other]);
  const l = plan.legs.find((x) => x.type === 'troll');
  assert.ok(l.rodPlan.R5.leadFt < 79, String(l.rodPlan.R5.leadFt));
  assert.ok(l.rodPlan.R5.runsDepthFt[1] <= 17, JSON.stringify(l.rodPlan.R5.runsDepthFt));
  assert.match((plan.decisions || []).join('\n'), /behind the Jet Diver 20 on 79 ft of lead at 2 mph runs to 24 ft, and this leg comes up to 18 ft/);
});

test('fished faster than the maker rates it, the plan says so', () => {
  const fast = { ...leg('wateree_lake#83', 30), speedMph: 2.8 };
  const plan = build(fast, [onDiver, other]);
  const said = [...(plan.decisions || []), ...(plan.warnings || [])].join('\n');
  assert.match(said, /the Luhr-Jensen Jet Diver 20 is rated to its depth at 1\.5-2\.5 mph/);
});
