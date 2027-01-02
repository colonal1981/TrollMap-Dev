/**
 * The 2 oz snap weight clipped at 2 colours (dive-charts.js, 1/1/27): Precision Trolling's 50 Plus 2 as he read it,
 * Troll Master's 1.6 ft for the weight at 2 colours instead of 50 ft, and his braid's share from each crank's own charts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIVE_CHARTS, XT_10_MM, hasSnapChart, snapDepths, snapColoursFor, SNAP_AT_2_COLOURS_FT, SNAP_CHART_LEAD_FT }
  from '../js/data/dive-charts.js';

const BANDIT = DIVE_CHARTS.cb_bandit_wd;
const HIT = DIVE_CHARTS.cb_hitstick_12;
const REEF = DIVE_CHARTS.cb_reef_runner_800;
const COLOUR_FT = 10 / 0.3048;
const HIS_MM = 0.26;
const near = (a, b, d = 0.05) => assert.ok(Math.abs(a - b) <= d, `${a} not within ${d} of ${b}`);
const onLog = (d1, l1, d2, l2, L) => d1 + ((d2 - d1) * Math.log(L / l1)) / Math.log(l2 / l1);

test('his three cranks have the chart; the Ultra Diver and the Flicker Minnow do not', () => {
  assert.ok(hasSnapChart(BANDIT) && hasSnapChart(HIT) && hasSnapChart(REEF));
  assert.equal(hasSnapChart(DIVE_CHARTS.cb_ultradiver_80), false);
  assert.equal(hasSnapChart(DIVE_CHARTS.cb_flicker_11d), false);
  assert.equal(snapDepths(DIVE_CHARTS.cb_ultradiver_80, 2, 2, HIS_MM), null);
});

test('on the chart\'s own line: his reading at 50 ft plus the colours after, and 1.6 ft for the weight at 2 colours', () => {
  // Bandit 2.0 mph, 2 colours after: 115.6 ft from the lure on the chart, between his 30 on 101 and 35 on 128
  const total = SNAP_CHART_LEAD_FT + 2 * COLOUR_FT;
  const r = snapDepths(BANDIT, 2, 2, XT_10_MM);
  near(r.xt, onLog(30, 101, 35, 128, total) + SNAP_AT_2_COLOURS_FT);
  near(r.ft, r.xt, 0.01);                     // on the chart's line, no share
  assert.equal(r.totalFt, Math.round(4 * COLOUR_FT), 'out from the lure: 2 colours to the weight, 2 after');
  assert.equal(r.atEnd, false);
  // the Hit Stick's 2.0 chart ends at 39 on 140: 3 colours after (148 ft) is past it
  const h = snapDepths(HIT, 3, 2, XT_10_MM);
  assert.equal(h.atEnd, true);
  near(h.xt, 39 + SNAP_AT_2_COLOURS_FT);
});

test('speed: slower is deeper, and between two charted speeds it is read straight between them', () => {
  const slow = snapDepths(BANDIT, 2, 1.75, HIS_MM).ft;
  const mid = snapDepths(BANDIT, 2, 2, HIS_MM).ft;
  const fast = snapDepths(BANDIT, 2, 2.25, HIS_MM).ft;
  assert.ok(slow > mid && mid > fast, `${slow} ${mid} ${fast}`);
  near(snapDepths(BANDIT, 2, 1.875, HIS_MM).ft, (slow + mid) / 2, 0.01);
  near(snapDepths(BANDIT, 2, 1.5, HIS_MM).ft, slow, 0.001);   // held to the chart's slowest
  near(snapDepths(BANDIT, 2, 3, HIS_MM).ft, fast, 0.001);
});

test('his braid runs it deeper than the chart\'s XT by the crank\'s own share; the band is the one to the other', () => {
  for (const c of [BANDIT, HIT, REEF]) {
    for (const n of [1, 2, 3]) {
      const r = snapDepths(c, n, 2, HIS_MM);
      assert.ok(r.ft > r.xt, `${c.name} ${n}: ${r.ft} > ${r.xt}`);
      assert.ok(r.ft < r.xt * 1.2, `${c.name} ${n}: share under 20%`);
      assert.equal(r.min, Math.floor(r.xt));
      assert.equal(r.max, Math.ceil(r.ft));
    }
    assert.ok(snapDepths(c, 1, 2, HIS_MM).ft < snapDepths(c, 2, 2, HIS_MM).ft);
    assert.ok(snapDepths(c, 2, 2, HIS_MM).ft <= snapDepths(c, 3, 2, HIS_MM).ft);
  }
});

test('the colours after the weight: the most that stays at or above the depth asked, 1 at the least', () => {
  const d = [1, 2, 3].map((n) => snapDepths(BANDIT, n, 2, HIS_MM).ft);
  assert.equal(snapColoursFor(BANDIT, d[1] + 0.1, 2, HIS_MM), 2);
  assert.equal(snapColoursFor(BANDIT, d[1] - 0.1, 2, HIS_MM), 1);
  assert.equal(snapColoursFor(BANDIT, d[2] + 5, 2, HIS_MM), 3);
  assert.equal(snapColoursFor(BANDIT, 5, 2, HIS_MM), 1);
  assert.equal(snapColoursFor(DIVE_CHARTS.cb_flicker_11d, 30, 2, HIS_MM), null);
});
