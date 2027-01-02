/**
 * His 2 oz snap weight on a rod (1/1/27): in his box and the Striper box, on a rod on the On the boat card with a charted
 * crank behind it, and read as that crank on the weight by the depths, the fish readout, the plan and the card.
 * His: "make sure i am able to equip those weights once i add them to the tackle on the boat".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { rigKind, rigCarries, rodForPlan, starterTrays, reconcileBoat } from '../js/utils/on-the-boat.js';
import { depthWindow, leadForDepth, canReachDepth } from '../js/data/lure-knowledge.js';
import { asRigged } from '../js/utils/as-rigged.js';
import { baitAt } from '../js/utils/live-fish.js';
import { snapDepths, snapAfterColours, snapLeadFt, snapMostColours, DIVE_CHARTS } from '../js/data/dive-charts.js';
import { waterLine } from '../js/utils/in-the-water.js';

const byId = (id) => TACKLE_INVENTORY.find((l) => l.id === id);
const SNAP = byId('snap_weight_2oz');
const BANDIT = byId('cb_bandit_wd');
const HIS_MM = 0.26;

test('the 2 oz snap weight is in his box as hardware, and lands in the Striper box', () => {
  assert.ok(SNAP, 'in the box');
  assert.equal(SNAP.type, 'snap_weight');
  assert.equal(SNAP.weightOz, 2);
  assert.equal(SNAP.trollable, false, 'never offered as a bait');
  const trays = starterTrays(TACKLE_INVENTORY);
  assert.ok(trays.find((t) => t.id === 'striper').items.includes('snap_weight_2oz'));
  // a boat set up before it was in the box gets it in the Striper box
  const old = { trays: [{ id: 'striper', name: 'Striper box', items: [] }, { id: 'other', name: 'Other boxes', items: [] }],
                aboard: ['striper', 'other'], home: [], rods: {}, colours: {} };
  const inv = [SNAP];
  const { boat, added } = reconcileBoat(old, inv);
  assert.equal(added, 1);
  assert.deepEqual(boat.trays.find((t) => t.id === 'striper').items, ['snap_weight_2oz']);
});

test('on a rod it pulls only a crank with its 50 Plus 2 chart, and the plan reads the crank on the weight', () => {
  assert.equal(rigKind(SNAP), 'snap');
  assert.equal(rigCarries('snap', BANDIT), true);
  assert.equal(rigCarries('snap', byId('cb_hitstick_12')), true);
  assert.equal(rigCarries('snap', byId('cb_reef_runner_800')), true);
  assert.equal(rigCarries('snap', byId('cb_ultradiver_80')), false, 'no 50 Plus 2 chart');
  assert.equal(rigCarries('snap', byId('cb_flicker_11d')), false);
  const r = rodForPlan({ id: 'R2', lure: SNAP.name, color: '', behind: { lure: BANDIT.name, color: 'orange' } });
  assert.equal(r.lure, BANDIT.name);
  assert.equal(r.snapWeightOz, 2);
  assert.equal(r.carrier, SNAP.name);
  assert.equal(rodForPlan({ id: 'R2', lure: SNAP.name, color: '' }).lure, '', 'nothing behind it yet: no bait');
  assert.match(waterLine([{ ...r, leadFt: 98 }]), /R2 Bandit Walleye Deep, orange behind the 2oz Off Shore Snap Weight, on 3 colours \(98 ft\)/);
});

test('the depth: the line out counts from the lure, the weight at 2 colours, whole colours after it', () => {
  assert.equal(snapAfterColours(98), 1);
  assert.equal(snapAfterColours(120), 1, 'his 120 ft is 3.7 colours: still 1 after the weight');
  assert.equal(snapAfterColours(131), 2);
  assert.equal(snapAfterColours(66), 0);
  assert.equal(snapMostColours(120), 1, 'inside his 120 ft, 1 colour after the weight');
  assert.equal(snapMostColours(200), 3);
  const w = depthWindow({ ...BANDIT, snapWeightOz: 2 }, { speedMph: 2, leadFt: 98 });
  const s = snapDepths(DIVE_CHARTS.cb_bandit_wd, 1, 2, HIS_MM);
  assert.equal(w.mode, 'lead');
  assert.equal(w.snap, true);
  assert.deepEqual([w.min, w.max], [s.min, s.max]);
  // on the crank alone 98 ft is far shallower
  const alone = depthWindow(BANDIT, { speedMph: 2, leadFt: 98 });
  assert.ok(alone.max < w.min, `${alone.max} < ${w.min}`);
  // 2 colours out is the weight at the rod tip: the crank alone
  assert.deepEqual([depthWindow({ ...BANDIT, snapWeightOz: 2 }, { speedMph: 2, leadFt: 66 }).max], [depthWindow(BANDIT, { speedMph: 2, leadFt: 66 }).max]);
  // the lead for a depth stays in whole colours and inside his 120 ft
  assert.equal(leadForDepth({ ...BANDIT, snapWeightOz: 2 }, 40, 2), 98);
  assert.equal(snapLeadFt(DIVE_CHARTS.cb_bandit_wd, 40, 2, HIS_MM), 131, 'without his limit, 2 after');
  assert.equal(canReachDepth({ ...BANDIT, snapWeightOz: 2 }, 29, 2, { maxLeadFt: 120 }).ok, true);
  const far = canReachDepth({ ...BANDIT, snapWeightOz: 2 }, 36, 2, { maxLeadFt: 120 });
  assert.equal(far.ok, false);
  assert.equal(far.limitedBy, 'lead');
});

test('the readout and the rig: asRigged carries it, baitAt reads it, a bait that cannot go on it is left as it was', () => {
  assert.equal(asRigged(BANDIT, { snapWeightOz: 2 }).snapWeightOz, 2);
  assert.equal(asRigged(byId('cb_flicker_11d'), { snapWeightOz: 2 }).snapWeightOz, undefined);
  const on = baitAt({ lure: BANDIT.name, leadFt: 98, snapWeightOz: 2 }, 2, 60);
  const off = baitAt({ lure: BANDIT.name, leadFt: 98 }, 2, 60);
  assert.ok(on.lo > off.hi, `${on.lo} > ${off.hi}`);
});

test('the plan and the card say it: the rig words, the row, the rods list, the tied-on line for the model', () => {
  const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
  assert.match(src('modules/plan-assemble.js'), /snapOz \? ` on the \$\{ozLabel\(snapOz\)\} snap weight at \$\{SNAP_AT_COLOURS\} colours`/);
  assert.match(src('modules/plan-assemble.js'), /if \(snapOz\) forThisLeg\[id\] = \{ \.\.\.\(forThisLeg\[id\] \|\| \{\}\), snapWeightOz: snapOz \};/);
  assert.match(src('modules/plan-to-timeline.js'), /snapWeight: `\$\{ozLabel/);
  assert.match(src('modules/rods-at-launch.js'), /row\.snapWeight \? `Snap weight: /);
  assert.match(src('modules/smart-plan-ui.js'), /rod\.snapWeight   \? `Snap weight: /);
  assert.match(src('modules/plan-popups.js'), /snap weight at/);
  assert.match(src('modules/plan-prompt.js'), /"snapWeightOz": \$\{SNAP_OZ\} to that troll rod/);
  assert.match(src('modules/plan-prompt.js'), /out\.snapWeightOz = Number\(was\.snapWeightOz\)/);
});
