// His cranks run by their dive charts, not their boxes (12/31).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/31, the night before a Wateree day: "We know that lead matters for crankbaits... Other than pay apps is there
// any charts out there?"; he bought Precision Trolling's charts for the cranks he trolls and read them off (10# XT and
// 10# FireLine, "MPH N/A"). Of the Ultra Diver Shad 80, boxed 26-30 ft: "holy shit are we wrong with this one". Then:
// "i want to go ahead and update the app with the numbers... i want it right for tomorrow".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DIVE_CHARTS, diveChartOf, chartDepths, chartDeepest, chartLeadFt, xtShare, XT_10_MM, FIRELINE_10_MM }
  from '../js/data/dive-charts.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { depthWindow, leadForDepth, canReachDepth, isLeadControlled, trollableBaits, hisLine }
  from '../js/data/lure-knowledge.js';
import { depthLabel } from '../js/modules/tackle-inventory-ui.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const lure = (id) => TACKLE_INVENTORY.find((l) => l.id === id);
const COLOUR = 10 / 0.3048;
const MM = () => hisLine().mm;

test('each chart is his bait by its id, with the numbers he read where each chart ends', () => {
  for (const id of ['cb_hitstick_12', 'cb_ultradiver_80', 'cb_reef_runner_800', 'cb_bandit_wd', 'cb_flicker_11d']) {
    assert.ok(lure(id), id);
    assert.equal(diveChartOf(lure(id)), DIVE_CHARTS[id]);
  }
  const end = (id, line) => DIVE_CHARTS[id][line][DIVE_CHARTS[id][line].length - 1];
  assert.deepEqual(end('cb_hitstick_12', 'xt'), [26, 179]);
  assert.deepEqual(end('cb_hitstick_12', 'fireline'), [32, 175]);
  assert.deepEqual(end('cb_ultradiver_80', 'xt'), [40, 209]);
  assert.deepEqual(end('cb_ultradiver_80', 'fireline'), [46, 221]);
  assert.deepEqual(end('cb_reef_runner_800', 'xt'), [28, 175]);
  assert.deepEqual(end('cb_reef_runner_800', 'fireline'), [31, 175]);
  assert.deepEqual(end('cb_bandit_wd', 'xt'), [22, 195]);
  assert.deepEqual(end('cb_bandit_wd', 'fireline'), [29, 192]);
  // the Flicker Minnow 11 from Troll Master, its 10 lb mono standing for the XT, to the 25 ft he asked it for
  assert.equal(DIVE_CHARTS.cb_flicker_11d.source, 'Troll Master');
  assert.deepEqual(end('cb_flicker_11d', 'xt'), [25, 214.2]);
  assert.deepEqual(end('cb_flicker_11d', 'fireline'), [25, 195.2]);
  assert.equal(diveChartOf(lure('cb_flicker_shad_7')), null, 'a crank with no chart keeps its box');
});

test('a chart reads back the depths he read off it, and his braid falls between the two lines', () => {
  for (const c of Object.values(DIVE_CHARTS)) {
    for (const line of ['xt', 'fireline']) {
      for (const [down, back] of c[line]) {
        assert.ok(Math.abs(chartDepths(c, back, line === 'xt' ? XT_10_MM : FIRELINE_10_MM).ft - down) < 1e-9);
      }
    }
  }
  assert.ok(Math.abs(xtShare(0.26) - 0.471) < 0.001);
  const c = DIVE_CHARTS.cb_ultradiver_80;
  const at = chartDepths(c, 4 * COLOUR, MM());
  assert.ok(at.xt < at.ft && at.ft < at.fireline);
  assert.equal(Math.round(at.ft), 35);                        // the box said 26-30
  assert.equal(Math.round(chartDepths(c, COLOUR, MM()).ft), 14);
});

test('past the end of a chart more line buys nothing', () => {
  const c = DIVE_CHARTS.cb_hitstick_12;
  const top = chartDeepest(c, MM());
  assert.equal(top.leadFt, 179);
  assert.equal(Math.round(top.ft), 29);
  assert.equal(chartDepths(c, 300, MM()).ft, top.ft);
  assert.ok(chartDepths(c, 300, MM()).atEnd);
});

test('the line for a depth puts it there, and no deeper than the chart goes', () => {
  for (const c of Object.values(DIVE_CHARTS)) {
    for (const want of [12, 15, 18, 20]) {
      const lead = chartLeadFt(c, want, MM());
      assert.ok(Math.abs(chartDepths(c, lead, MM()).ft - want) < 0.5, `${c.name} ${want}`);
    }
    assert.equal(chartLeadFt(c, 60, MM()), Math.round(chartDeepest(c, MM()).leadFt));
  }
});

test('the depth maths reads the chart: the line out sets it, whatever the speed', () => {
  const hs = lure('cb_hitstick_12');
  assert.ok(isLeadControlled(hs));
  assert.ok(!isLeadControlled(lure('cb_flicker_shad_7')));
  const none = depthWindow(hs, { speedMph: 2.0, leadFt: null });
  assert.equal(none.mode, 'lead');
  assert.equal(none.min, null);
  const w = depthWindow(hs, { speedMph: 2.0, leadFt: 76 });
  assert.deepEqual([w.mode, w.claimed, w.chart, w.min, w.max], ['lead', false, true, 19, 23]);
  assert.deepEqual(depthWindow(hs, { speedMph: 1.6, leadFt: 76 }).max, w.max);
  assert.equal(leadForDepth(hs, 20, 2.0), chartLeadFt(DIVE_CHARTS.cb_hitstick_12, 20, MM()));
  const deep = canReachDepth(hs, 32, 2.0, { maxLeadFt: 120 });
  assert.equal(deep.ok, false);
  assert.equal(deep.limitedBy, 'chart');
  assert.equal(canReachDepth(lure('cb_ultradiver_80'), 30, 2.0, { maxLeadFt: 120 }).ok, true);
});

test('the plan is offered it as a bait the line sets, and the tackle list says so', () => {
  const { legal } = trollableBaits([lure('cb_ultradiver_80')], { speedMph: 2.0, maxLeadFt: 120 });
  assert.equal(legal.length, 1);
  assert.equal(legal[0].controlledBy, 'the line out (its dive chart)');
  assert.equal(legal[0].covers[0], 0);
  assert.equal(depthLabel(lure('cb_ultradiver_80')), 'Line out, to 43ft');
  assert.match(read('../js/modules/plan-prompt.js'), /depth set by the LINE OUT, from \$\{chart\.said\}/);
});
