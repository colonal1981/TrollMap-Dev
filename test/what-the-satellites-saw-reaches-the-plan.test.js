// What the satellites last saw of a lake's water reaches the plan, each sweep and the conditions card (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/28: "What is out in the world on my boat that would make the planner better?... Is there data or sources that we
// haven't tapped yet?", then "Whichever makes the most sense", then "Sure" to: "Want me to wire it into the planner and set
// up the evening run on your PC?" The PC (Scripts/satellite_water.py daily) sends one record a lake; this is the page's half.
//
// What these hold:
//   1. seenOn() takes a pass on or before the plan's day and within its window, with its age; a pass after the day, one too
//      old, or another kind of record is not used;
//   2. a point goes in the PC's own square (Python's cells() output, below), a sweep collects every square it crosses, and a
//      landing on the bank takes the squares around it;
//   3. the sentences: the day, the age, the lake's own Secchi average, the launch, that rain after the pass is not in it, and
//      no band word (the app's bands call 2 ft Muddy, an ordinary day on Wateree);
//   4. the plan: conditionsFrom() puts the clarity seen beside `clarity`, which it leaves alone; the gauges' block says the
//      surface seen beside the gauge;
//   5. the wiring: the sync type on both ends, the PC's numbers and kind the page's, both planners, the card, the sweep rows.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAT_KIND, CLARITY_DAYS, TEMP_DAYS, satelliteKey, seenOn, squareOf, alongLine, atPoint,
         claritySeenSaid, tempSeenSaid, sweepSeenSaid } from '../js/utils/satellite-water.js';
import { conditionsFrom } from '../js/modules/plan-inputs.js';
import { conditionsPromptBlock } from '../js/modules/plan-prompt.js';

const LAT0 = 34.4;
// satellite_water.py cells() on a 30 x 30 grid from -80.70, 34.30 every 0.0004 deg at lat0 34.4: [lon, lat, v, px, ix, iy].
const FROM_PYTHON = [[-80.6992, 34.301, 1.8, 30, -29650, 15166], [-80.6992, 34.3032, 1.8, 25, -29650, 15167],
                     [-80.6992, 34.3054, 1.8, 30, -29650, 15168], [-80.689, 34.3114, 12.0, 8, -29646, 15171]];

// A lake of squares around a line due east along iy 15170, ix -29650 to -29640: Secchi 2.0 rising 0.1 a square eastward.
const kx = 111320 * Math.cos(LAT0 * Math.PI / 180);
const mid = (ix, iy) => [(ix + 0.5) * 250 / kx, (iy + 0.5) * 250 / 110540];
const cells = [];
for (let ix = -29650; ix <= -29640; ix++) {
  for (const iy of [15169, 15170, 15171]) {
    if (ix === -29645 && iy === 15170) continue;            // one square the pass did not see (cloud)
    cells.push([...mid(ix, iy), Math.round((2.0 + (ix + 29650) * 0.1) * 10) / 10, 30, ix, iy]);
  }
}
const rec = (over = {}) => ({
  key: 'satellite_wateree_lake', id: 'satellite_wateree_lake', kind: SAT_KIND, slug: 'wateree_lake',
  made: '2026-12-28T23:05:00+00:00', to: '2026-12-28', days: 10, tdays: 16, cell_m: 250, lat0: LAT0,
  normal: { avg_ft: 2.4, n: 583, min_ft: 0.3, max_ft: 6.9 },
  clarity: { pass: '2026-12-20T16:12Z', item: 'S2A_MSIL2A_x', clear_share: 0.99, secchi_ft_p10_50_90: [1.3, 2.0, 3.1],
             rule: { a: 0.34347, b: -0.5179, r: -0.67, n: 152, median_err_ft: 0.47, p90_err_ft: 1.42 }, cells,
             cols: ['lon', 'lat', 'secchi_ft', 'px', 'ix', 'iy'] },
  temperature: { pass: '2026-12-04T15:58Z', item: 'LC09_x', clear_share: 0.72, f_p10_50_90: [49.2, 50.1, 51.0],
                 cells: cells.map((c) => [c[0], c[1], 50 + (c[4] + 29650) * 0.1, c[3], c[4], c[5]]),
                 cols: ['lon', 'lat', 'f', 'px', 'ix', 'iy'] },
  ...over,
});

describe('which pass a plan may use', () => {
  it('a pass on or before the day and within its window, with how many days before it was', () => {
    const s = seenOn(rec(), '2026-12-29');
    assert.equal(s.slug, 'wateree_lake');
    assert.equal(s.clarity.day, '2026-12-20');
    assert.equal(s.clarity.daysBefore, 9);
    assert.deepEqual(s.normal, { avgFt: 2.4, n: 583 });
    assert.equal(satelliteKey('wateree_lake'), 'satellite_wateree_lake');
  });

  it('not one after the plan\'s day, nor one older than its window; neither is null', () => {
    assert.equal(CLARITY_DAYS, 10);
    assert.equal(TEMP_DAYS, 16);
    const s = seenOn(rec(), '2026-12-29');                    // the 12/4 Landsat pass is 25 days back
    assert.equal(s.temperature, null);
    const u = seenOn(rec(), '2026-12-15');                    // the 12/20 pass is after the day; 12/4 is 11 days back
    assert.equal(u.clarity, null);
    assert.equal(u.temperature.daysBefore, 11);
    const t = seenOn(rec(), '2026-12-12');
    assert.equal(t.clarity, null);                            // 12/20 is after the day
    assert.equal(t.temperature.daysBefore, 8);
    assert.equal(seenOn(rec(), '2027-01-05'), null);          // 16 days after the clarity pass, 32 after Landsat
    assert.equal(seenOn({ ...rec(), kind: 'trip_summary' }, '2026-12-29'), null);
    assert.equal(seenOn(rec({ clarity: { why: 'no pass' }, temperature: { why: 'no pass' } }), '2026-12-29'), null);
    assert.equal(seenOn(null, '2026-12-29'), null);
  });
});

describe('the squares', () => {
  it("a point goes in the PC's own square", () => {
    for (const [lon, lat, , , ix, iy] of FROM_PYTHON) assert.deepEqual(squareOf(lon, lat, LAT0, 250), [ix, iy]);
  });

  it('a sweep collects every square it crosses, the ones not seen counted apart', () => {
    const s = seenOn(rec(), '2026-12-29');
    const [w] = mid(-29650, 15170), [e, y] = mid(-29640, 15170);
    const a = alongLine(s.clarity, [[w, y], [e, y]]);
    assert.deepEqual(a, { lo: 2.0, mid: 2.5, hi: 3.0, squares: 11, seen: 10 });
    assert.equal(alongLine(s.clarity, [[-81.5, 34.0], [-81.49, 34.0]]), null);
  });

  it('a landing on the bank takes the squares around it', () => {
    const s = seenOn(rec(), '2026-12-29');
    assert.deepEqual(atPoint(s.clarity, mid(-29648, 15170)), { v: 2.2, own: true });
    assert.deepEqual(atPoint(s.clarity, mid(-29645, 15170)), { v: 2.5, own: false });   // the cloud square: its neighbours
    assert.equal(atPoint(s.clarity, mid(-29660, 15170)), null);
  });
});

describe('the sentences', () => {
  const s = seenOn(rec(), '2026-12-29');
  const t = seenOn(rec(), '2026-12-12');

  it("the clarity: its day and age, the lake's own normal, the launch, and no band word", () => {
    const said = claritySeenSaid(s, { at: mid(-29648, 15170), rampName: 'Clearwater Cove' });
    assert.match(said, /^Seen by Sentinel-2 on 12\/20, 9 days before this plan \(99% of the lake clear of cloud\)/);
    assert.match(said, /1\.3-3\.1 ft of Secchi across the lake \(the middle 80%\), middle 2 ft/);
    assert.match(said, /the state's 583 Secchi readings here average 2\.4 ft/);
    assert.match(said, /At Clearwater Cove 2\.2 ft\./);
    assert.match(said, /own rule, fitted to 152 of the state's readings that had a pass within a day, off by about 0\.47 ft/);
    assert.match(said, /Rain after 12\/20 is not in it\./);
    assert.doesNotMatch(said, /Muddy|Stained|Clear\b|stain/);
    assert.match(claritySeenSaid(s, { now: true }), /12\/20, 9 days ago/);
    assert.equal(claritySeenSaid(t), null);
  });

  it('the surface: its day, its age, the lake across, and not today\'s number', () => {
    const said = tempSeenSaid(t);
    assert.match(said, /^Seen by Landsat on 12\/4 near 11 AM, 8 days before this plan \(72% of the lake clear of cloud\)/);
    assert.match(said, /49\.2-51 .F at the surface across the lake/);
    assert.match(said, /not today's number/);
    assert.equal(tempSeenSaid(s), null);
  });

  it("a sweep's row: the water along it, with the pass's day", () => {
    const [w] = mid(-29650, 15170), [e, y] = mid(-29640, 15170);
    assert.equal(sweepSeenSaid(s, [[w, y], [e, y]]), 'Seen from space 12/20: 2-3 ft of Secchi along it (middle 2.5)');
    const both = sweepSeenSaid(seenOn(rec({ temperature: { ...rec().temperature, pass: '2026-12-18T15:58Z' } }), '2026-12-29'),
                               [[w, y], [e, y]]);
    assert.match(both, /; 12\/18: 50-51 .F at the surface \(middle 50\.5\)$/);
    assert.equal(sweepSeenSaid(s, [[-81.5, 34.0], [-81.49, 34.0]]), '');
    assert.equal(sweepSeenSaid(null, [[w, y]]), '');
  });
});

describe('the plan', () => {
  const s = seenOn(rec(), '2026-12-29');
  const ramp = mid(-29648, 15170);

  it("conditionsFrom puts the clarity seen beside `clarity`, and leaves `clarity` the rain model's", () => {
    const c = conditionsFrom({ clarity: 'Stained', rampName: 'Clearwater Cove' }, ramp, null, null, null, null, s);
    assert.equal(c.clarity, 'Stained');
    assert.match(c.claritySeen, /^Seen by Sentinel-2 on 12\/20/);
    assert.match(c.claritySeen, /At Clearwater Cove 2\.2 ft/);
    assert.equal('claritySeen' in conditionsFrom({ clarity: 'Stained' }, ramp, null, null), false);
  });

  it("the gauges' block says the surface seen after the gauge and his ECHOMAP, and alone when nothing else read", () => {
    const sat = tempSeenSaid(seenOn(rec(), '2026-12-12'));
    const his = { day: '2026-12-05', minF: 55.1, medF: 56.0, maxF: 57.2, daysBefore: 7 };
    const b = conditionsPromptBlock({ waterTempF: 55.4, waterTempGauge: 'USGS 02148000', waterTempHis: his, waterTempSeen: sat });
    assert.ok(b.indexOf('Water temperature 55.4') < b.indexOf("Ryan's own ECHOMAP"));
    assert.ok(b.indexOf("Ryan's own ECHOMAP") < b.indexOf('Seen by Landsat'));
    assert.match(conditionsPromptBlock({ waterTempSeen: sat }), /Seen by Landsat on 12\/4/);
    assert.doesNotMatch(conditionsPromptBlock({ waterTempF: 55.4 }), /Landsat/);
  });
});

describe('the wiring', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  it('the sync type on both ends, and the PC sends the kind and the windows the page reads', () => {
    assert.match(read('js/modules/cloud-sync.js'), /\n\s*satellite: 'settings',/);
    assert.match(read('Worker/trollmap-worker.js'), /var SYNC_STORES = \[[^\]]*"satellite"[^\]]*\];/);
    const py = read('Scripts/satellite_water.py');
    assert.match(py, new RegExp(`^KIND = '${SAT_KIND}'`, 'm'));
    assert.match(py, new RegExp(`^DAILY_DAYS = ${CLARITY_DAYS}\\b`, 'm'));
    assert.match(py, new RegExp(`^DAILY_TDAYS = ${TEMP_DAYS}\\b`, 'm'));
    assert.match(py, /^SYNC_TYPE = 'satellite'/m);
  });

  it('both planners, the plan card, the conditions card and each sweep row read it', () => {
    const m = (p) => read(`js/modules/${p}`);
    assert.match(m('smart-plan-v2-wiring.js'), /const seenFromSpace = await satelliteSeenFor\(\{ lakeName: inp\.lakeName, when: inp\.dateStr \}\)/);
    assert.match(m('smart-plan-v2-wiring.js'), /conditionsFrom\(inp, ramp, sol, forecast, clarityAtRamp, moving, seenFromSpace\)/);
    assert.match(m('smart-plan-v2-wiring.js'), /waterState\.waterTempSeen = tempSeenSaid\(seenFromSpace\)/);
    assert.match(m('plan-water-ui.js'), /const seenFromSpace = await satelliteSeenFor\(\{ lakeName: inp\.lakeName, when: inp\.dateStr \}\)/);
    assert.match(m('plan-water-ui.js'), /clarityAtRamp, await movingAsk, seenFromSpace\)/);
    assert.match(m('plan-water-ui.js'), /waterState\.waterTempSeen = tempSeenSaid\(T\.satellite\)/);
    assert.match(m('plan-water-ui.js'), /\$\{seenRow\(p\)\}/);
    assert.match(m('plan-builder.js'), /if \(cond\.claritySeen\) addNote\(String\(cond\.claritySeen\)\)/);
    assert.match(m('conditions-strip.js'), /row\('Clarity seen'/);
    assert.match(m('conditions-strip.js'), /row\('Surface seen'/);
  });
});
