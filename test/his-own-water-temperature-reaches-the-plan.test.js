// His own water temperature reaches the plan and the conditions card (12/28).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/28: "Making sure we are getting everything we can and using everything we get to make the plan smarter",
// then "Sure" to #4 of the list put to him: the ECHOMAP sends the surface temperature with its readings and the PC's
// trip reader keeps it (`water_f`, lowest/middle/highest F), but the plan's water temperature came only from gauges.
//
// What these hold:
//   1. hisWaterTemp() takes his newest trip on this water on or before the plan's day that has a reading, with its age;
//   2. another water, a later trip or a trip with no reading is passed over, and none at all is null;
//   3. the prompt says his reading beside the gauge's, alone when no gauge read, and not at all when there is none;
//   4. the wiring: both planners and the conditions card ask for it.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRIP_KIND, hisWaterTemp } from '../js/utils/trip-summary.js';
import { conditionsPromptBlock } from '../js/modules/plan-prompt.js';

const RAMP = [-80.728814, 34.379271];
const trip = (date, water_f, at = RAMP) => ({
  key: `trip_${date}`, id: `trip_${date}`, kind: TRIP_KIND, date, water_f,
  launch: at, along: [at, [at[0] + 0.01, at[1] + 0.01]],
});
const lakeOf = (lat, lon) => (Math.abs(lat - RAMP[1]) < 0.05 && Math.abs(lon - RAMP[0]) < 0.05
  ? { lake: 'Lake Wateree, SC', distanceMi: 0.1 } : { lake: 'Lake Murray, SC', distanceMi: 0.3 });
const ELSEWHERE = [-81.3, 34.06];

describe('his own water temperature, from his trips', () => {
  it('takes his newest trip on this water on or before the day, with how many days before it was', () => {
    const trips = [trip('2026-12-05', [55.1, 56.0, 57.2]), trip('2026-12-18', [52.3, 53.2, 58.9])];
    const h = hisWaterTemp(trips, { lakeName: 'Lake Wateree', when: '2026-12-30', lakeOf });
    assert.deepEqual(h, { day: '2026-12-18', minF: 52.3, medF: 53.2, maxF: 58.9, daysBefore: 12 });
  });

  it('passes over another water, a later trip and a trip with no reading; none at all is null', () => {
    const trips = [
      trip('2026-12-26', [50.0, 51.0, 52.0], ELSEWHERE),
      trip('2026-12-31', [49.0, 50.0, 51.0]),
      trip('2026-12-20', null),
      trip('2026-12-10', [56.0, 57.5, 58.0]),
    ];
    const h = hisWaterTemp(trips, { lakeName: 'Lake Wateree, SC', when: '2026-12-30', lakeOf });
    assert.equal(h.day, '2026-12-10');
    assert.equal(h.medF, 57.5);
    assert.equal(hisWaterTemp([trip('2026-12-26', [50, 51, 52], ELSEWHERE)], { lakeName: 'Lake Wateree', when: '2026-12-30', lakeOf }), null);
    assert.equal(hisWaterTemp([], { lakeName: 'Lake Wateree', when: '2026-12-30', lakeOf }), null);
  });
});

describe('the prompt says it beside the gauge', () => {
  const his = { day: '2026-12-18', minF: 52.3, medF: 53.2, maxF: 58.9, daysBefore: 12 };

  it('after the gauge line, with its day, its age and the range along his track', () => {
    const b = conditionsPromptBlock({ waterTempF: 55.4, waterTempGauge: 'USGS 02148000', waterTempHis: his });
    assert.match(b, /Water temperature 55\.4/);
    assert.match(b, /Ryan's own ECHOMAP on this water, his trip of 2026-12-18 \(12 days before this plan\): 53\.2 .F/);
    assert.match(b, /52\.3-58\.9 .F along his track/);
    assert.ok(b.indexOf('Water temperature 55.4') < b.indexOf("Ryan's own ECHOMAP"));
  });

  it('alone when no gauge read, and the gauge line alone when he has no trip here', () => {
    assert.match(conditionsPromptBlock({ waterTempHis: his }), /Ryan's own ECHOMAP on this water/);
    const g = conditionsPromptBlock({ waterTempF: 55.4 });
    assert.match(g, /Water temperature 55\.4/);
    assert.doesNotMatch(g, /ECHOMAP/);
  });
});

describe('the wiring', () => {
  const src = (p) => readFileSync(new URL(`../js/modules/${p}`, import.meta.url), 'utf8');
  it('both planners and the conditions card ask for it', () => {
    assert.match(src('plan-water-ui.js'), /waterState\.waterTempHis = await hisWaterTempFor\(\{ lakeName: T\.lake, when: T\.dateStr \}\)/);
    assert.match(src('smart-plan-v2-wiring.js'), /waterState\.waterTempHis = await hisWaterTempFor\(\{ lakeName: inp\.lakeName, when: inp\.dateStr \}\)/);
    assert.match(src('conditions-strip.js'), /c\.waterTempHis = his/);
    assert.match(src('conditions-strip.js'), /row\('Your ECHOMAP'/);
  });
});