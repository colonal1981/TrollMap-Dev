// The lake's surface as Landsat last saw it reaches the plan, each sweep and the conditions card (12/29); no satellite clarity.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/28: "What is out in the world on my boat that would make the planner better?...", then "Sure" to wiring it into the
// planner and an evening run on his PC. Then, 12/29, of the clarity half: "if we aren't using the satellite clarity then I
// don't know what it's there for... Which is more accurate?" Measured: a pass 2-10 days old did no better than the station's
// own Secchi average, so the clarity is not on the page (claude/WHICH_CLARITY_IS_RIGHT_2026-12-29.md).
//
// What these hold:
//   1. seenOn() takes a Landsat pass on or before the plan's day within TEMP_DAYS, with its age; one after the day, one too
//      old, or another kind of record is not used;
//   2. a point goes in the PC's own square (Python's cells() output, below), and a sweep collects every square it crosses;
//   3. the sentences: the day, the age, the lake across, and not today's number;
//   4. the gauges' block says it after the gauge and his ECHOMAP; the plan carries no satellite clarity;
//   5. the wiring: the sync type on both ends, the PC's kind and window the page's, both planners, the card, the sweep rows.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAT_KIND, TEMP_DAYS, satelliteKey, seenOn, squareOf, alongLine, tempSeenSaid, sweepSeenSaid }
  from '../js/utils/satellite-water.js';
import { conditionsPromptBlock } from '../js/modules/plan-prompt.js';

const LAT0 = 34.4;
// satellite_water.py cells() on a 30 x 30 grid from -80.70, 34.30 every 0.0004 deg at lat0 34.4: [lon, lat, v, px, ix, iy].
const FROM_PYTHON = [[-80.6992, 34.301, 1.8, 30, -29650, 15166], [-80.6992, 34.3032, 1.8, 25, -29650, 15167],
                     [-80.6992, 34.3054, 1.8, 30, -29650, 15168], [-80.689, 34.3114, 12.0, 8, -29646, 15171]];

// Squares around a line due east along iy 15170, ix -29650 to -29640: 50.0 F rising 0.1 a square eastward, one under cloud.
const kx = 111320 * Math.cos(LAT0 * Math.PI / 180);
const mid = (ix, iy) => [(ix + 0.5) * 250 / kx, (iy + 0.5) * 250 / 110540];
const cells = [];
for (let ix = -29650; ix <= -29640; ix++) {
  for (const iy of [15169, 15170, 15171]) {
    if (ix === -29645 && iy === 15170) continue;
    cells.push([...mid(ix, iy), Math.round((50 + (ix + 29650) * 0.1) * 10) / 10, 30, ix, iy]);
  }
}
const rec = (over = {}) => ({
  key: 'satellite_wateree_lake', id: 'satellite_wateree_lake', kind: SAT_KIND, slug: 'wateree_lake',
  made: '2026-12-28T23:05:00+00:00', to: '2026-12-28', days: 16, tdays: 16, cell_m: 250, lat0: LAT0,
  clarity: { why: 'not read: the evening run reads the surface only (12/29)' },
  temperature: { pass: '2026-12-04T15:58Z', item: 'LC09_x', clear_share: 0.72, f_p10_50_90: [49.2, 50.1, 51.0], cells,
                 cols: ['lon', 'lat', 'f', 'px', 'ix', 'iy'] },
  ...over,
});
const [W] = mid(-29650, 15170), [E, Y] = mid(-29640, 15170);

describe('which pass a plan may use', () => {
  it('a pass on or before the day and within its window, with how many days before it was', () => {
    const s = seenOn(rec(), '2026-12-12');
    assert.equal(s.slug, 'wateree_lake');
    assert.equal(s.temperature.day, '2026-12-04');
    assert.equal(s.temperature.daysBefore, 8);
    assert.equal(seenOn(rec(), '2026-12-20').temperature.daysBefore, TEMP_DAYS);
    assert.equal(satelliteKey('wateree_lake'), 'satellite_wateree_lake');
  });

  it("not one after the plan's day, nor one older than its window, nor another kind of record", () => {
    assert.equal(TEMP_DAYS, 16);
    assert.equal(seenOn(rec(), '2026-12-03'), null);
    assert.equal(seenOn(rec(), '2026-12-21'), null);
    assert.equal(seenOn({ ...rec(), kind: 'trip_summary' }, '2026-12-12'), null);
    assert.equal(seenOn(rec({ temperature: { why: 'no pass' } }), '2026-12-12'), null);
    assert.equal(seenOn(null, '2026-12-12'), null);
  });
});

describe('the squares', () => {
  it("a point goes in the PC's own square", () => {
    for (const [lon, lat, , , ix, iy] of FROM_PYTHON) assert.deepEqual(squareOf(lon, lat, LAT0, 250), [ix, iy]);
  });

  it('a sweep collects every square it crosses, the ones not seen counted apart', () => {
    const s = seenOn(rec(), '2026-12-12');
    assert.deepEqual(alongLine(s.temperature, [[W, Y], [E, Y]]), { lo: 50, mid: 50.5, hi: 51, squares: 11, seen: 10 });
    assert.equal(alongLine(s.temperature, [[-81.5, 34.0], [-81.49, 34.0]]), null);
  });
});

describe('the sentences', () => {
  const s = seenOn(rec(), '2026-12-12');

  it("the surface: its day, its age, the lake across, and not today's number", () => {
    const said = tempSeenSaid(s);
    assert.match(said, /^Seen by Landsat on 12\/4 near 11 AM, 8 days before this plan \(72% of the lake clear of cloud\)/);
    assert.match(said, /49\.2-51 .F at the surface across the lake/);
    assert.match(said, /not today's number/);
    assert.match(tempSeenSaid(s, { now: true }), /12\/4 near 11 AM, 8 days ago/);
    assert.equal(tempSeenSaid(null), null);
  });

  it("a sweep's row: the surface along it, with the pass's day", () => {
    assert.equal(sweepSeenSaid(s, [[W, Y], [E, Y]]), 'Seen from space 12/4: 50-51 \u00b0F at the surface along it (middle 50.5)');
    assert.equal(sweepSeenSaid(s, [[-81.5, 34.0], [-81.49, 34.0]]), '');
    assert.equal(sweepSeenSaid(null, [[W, Y]]), '');
  });
});

describe('the plan', () => {
  it("the gauges' block says it after the gauge and his ECHOMAP, and alone when nothing else read", () => {
    const sat = tempSeenSaid(seenOn(rec(), '2026-12-12'));
    const his = { day: '2026-12-05', minF: 55.1, medF: 56.0, maxF: 57.2, daysBefore: 7 };
    const b = conditionsPromptBlock({ waterTempF: 55.4, waterTempGauge: 'USGS 02148000', waterTempHis: his, waterTempSeen: sat });
    assert.ok(b.indexOf('Water temperature 55.4') < b.indexOf("Ryan's own ECHOMAP"));
    assert.ok(b.indexOf("Ryan's own ECHOMAP") < b.indexOf('Seen by Landsat'));
    assert.match(conditionsPromptBlock({ waterTempSeen: sat }), /Seen by Landsat on 12\/4/);
    assert.doesNotMatch(conditionsPromptBlock({ waterTempF: 55.4 }), /Landsat/);
  });

  it('carries no satellite clarity anywhere (12/29: no better than the station average)', () => {
    const m = (p) => readFileSync(new URL(`../js/${p}`, import.meta.url), 'utf8');
    for (const p of ['modules/plan-inputs.js', 'modules/plan-builder.js', 'modules/conditions-strip.js', 'modules/plan-water-ui.js',
                     'modules/smart-plan-v2-wiring.js', 'utils/satellite-water.js']) {
      assert.doesNotMatch(m(p), /claritySeen|Clarity seen|Sentinel-2 on/, p);
    }
  });
});

describe('the wiring', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  it('the sync type on both ends, and the PC sends the kind and the window the page reads', () => {
    assert.match(read('js/modules/cloud-sync.js'), /\n\s*satellite: 'settings',/);
    assert.match(read('Worker/trollmap-worker.js'), /var SYNC_STORES = \[[^\]]*"satellite"[^\]]*\];/);
    const py = read('Scripts/satellite_water.py');
    assert.match(py, new RegExp(`^KIND = '${SAT_KIND}'`, 'm'));
    assert.match(py, new RegExp(`^DAILY_TDAYS = ${TEMP_DAYS}\\b`, 'm'));
    assert.match(py, /^SYNC_TYPE = 'satellite'/m);
    assert.match(py, /seen\(slug, date, DAILY_TDAYS, DAILY_TDAYS, say=say, clarity=False\)/);
  });

  it('both planners, the conditions card and each sweep row read it', () => {
    const m = (p) => read(`js/modules/${p}`);
    assert.match(m('smart-plan-v2-wiring.js'), /const seenFromSpace = await satelliteSeenFor\(\{ lakeName: inp\.lakeName, when: inp\.dateStr \}\)/);
    assert.match(m('smart-plan-v2-wiring.js'), /waterState\.waterTempSeen = tempSeenSaid\(seenFromSpace\)/);
    assert.match(m('plan-water-ui.js'), /const seenFromSpace = await satelliteSeenFor\(\{ lakeName: inp\.lakeName, when: inp\.dateStr \}\)/);
    assert.match(m('plan-water-ui.js'), /waterState\.waterTempSeen = tempSeenSaid\(T\.satellite\)/);
    assert.match(m('plan-water-ui.js'), /\$\{seenRow\(p\)\}/);
    assert.match(m('conditions-strip.js'), /row\('Surface seen'/);
  });
});
