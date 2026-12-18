// A trip on the sonar reaches the planner card and the next plan on that water.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-18: "have it automatically add that information into the app for use with plans somehow", then "ok keep
// going with the next steps" -- a card the morning after a trip (step 1) and the fish depths feeding the next plan on
// that water (step 2). The PC reads the trip (Scripts/trip_reader.py) and sends it as sync type `trip`; the page keeps it
// in `settings`; js/utils/trip-summary.js holds the rules.
//
// What these hold:
//   1. the trip's day, its water by the landings near it, and where the fish sat, from the reader's numbers;
//   2. a plan on the same water within two weeks takes its fish depth from the sonar, keeps the band it replaced and
//      says both; another water, an older trip or too few marks leaves the plan as it was;
//   3. the plan's note says it is every fish the sonar showed;
//   4. the card's lines;
//   5. the wiring: the Worker takes `trip`, the page files it in `settings`, both planners read it, the card is on the
//      planner tab, and the PC sends it the way the page's own saves go.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TRIP_KIND, SONAR_DAYS, tripRecords, tripDay, daysBetween, tripWater, sonarDepth, sonarBand, sonarForPlan,
  withHisSonar, tripCard, waterKey, addDays,
} from '../js/utils/trip-summary.js';
import { fishDepthEvidence, describeDepthBand } from '../js/modules/plan-inputs.js';

// 12/18's numbers at Second Mill as the reader gave them, placed on a public ramp (Clearwater Cove, Wateree) for the test.
const RAMP = [-80.728814, 34.379271];
const trip = (over = {}) => ({
  key: 'trip_18Dec26_Trip', id: 'trip_18Dec26_Trip', kind: TRIP_KIND, trip: '18Dec26_Trip', date: '2026-12-18',
  recorded_min: 50.4, trolling_min: 26.1, trolling_mph: [0.75, 3.0], bottom_ft: [5.9, 7.2, 10.5], water_f: [52.3, 53.2, 58.9],
  marks: 48, solid_arches: 11, marks_depth_ft_q: [5.6, 7.2, 8.2], marks_bottom_ft_q: [8.9, 9.5, 10.6],
  arches_depth_ft_q: [5.6, 7.7, 8.6], arches_bottom_ft_q: [9.4, 9.8, 11.0], within_6ft_of_bottom: 1.0,
  arches_within_6ft_of_bottom: 1.0, densest_10ft: { of: 'solid arches', from_ft: 3.5, to_ft: 13.5, times_average: 1.0, marks: 11 },
  by_hour: [{ hour: 16, marks: 48, arches: 11 }],
  launch: RAMP, along: [RAMP, [RAMP[0] + 0.01, RAMP[1] + 0.01], [RAMP[0] + 0.02, RAMP[1]]],
  ...over,
});
// The access index stood in for: Wateree near the ramp, nothing elsewhere.
const lakeOf = (lat, lon) => (Math.abs(lat - RAMP[1]) < 0.05 && Math.abs(lon - RAMP[0]) < 0.05
  ? { lake: 'Lake Wateree, SC', distanceMi: 0.1 } : { lake: '', distanceMi: 9 });
const RESEARCH = { band: [25, 35], basis: 'researched profile for this lake - Striped Bass, winter', generic: false,
                   source: 'research', holding: 'suspended', waterDepthFt: [35, 50], sourceQuote: 'stacked in 30-35 ft' };

describe('a trip on the sonar reaches the plan', () => {
  it("knows the trip's day, from the reader or from the folder", () => {
    assert.equal(tripDay(trip()), '2026-12-18');
    assert.equal(tripDay(trip({ date: undefined })), '2026-12-18');
    assert.equal(tripDay(trip({ date: undefined, trip: '5Dec26_Trip' })), '2026-12-05');
    assert.equal(tripDay({ kind: TRIP_KIND, trip: 'odd' }), '');
    assert.equal(daysBetween('2026-12-18', '2027-01-01'), 14);
    assert.equal(addDays('2026-12-18', SONAR_DAYS), '2027-01-01');
    const rows = [{ key: 'pending_sync' }, trip({ date: '2026-12-05', trip: '5Dec26_Trip' }), trip()];
    assert.deepEqual(tripRecords(rows).map((r) => r.trip), ['18Dec26_Trip', '5Dec26_Trip']);
  });

  it('finds the water by the landings its points are near, the launch winning a tie', () => {
    assert.equal(tripWater(trip(), lakeOf), 'Lake Wateree, SC');
    assert.equal(tripWater(trip({ launch: [-81, 33], along: [[-81, 33]] }), lakeOf), '');
    assert.equal(waterKey('Lake Wateree, SC'), waterKey('lake wateree'));
    assert.equal(waterKey('Bates Old River (Richland Co, SC)'), 'batesoldriver');
  });

  it('reads where the fish sat: the solid arches, the water under them, and on the bottom or not', () => {
    const s = sonarDepth(trip());
    assert.deepEqual(s.fishFt, [5.6, 8.6]);
    assert.deepEqual(s.waterFt, [9.4, 11.0]);
    assert.equal(s.of, 'solid arches');
    assert.equal(s.holding, 'bottom');
    // On the bottom the band reaches the water under them, so the lanes they were over are in it.
    assert.deepEqual(sonarBand(s), [5.6, 11]);
    // Up in the water it is where the fish sat.
    const up = sonarDepth(trip({ arches_within_6ft_of_bottom: 0.2 }));
    assert.equal(up.holding, 'suspended');
    assert.deepEqual(sonarBand(up), [5.6, 8.6]);
    assert.equal(sonarDepth(trip({ arches_within_6ft_of_bottom: 0.45 })).holding, 'both');
    // Under 10 arches the reader gives no quartiles for them, and every mark stands in.
    const few = sonarDepth(trip({ arches_depth_ft_q: null, arches_bottom_ft_q: null, arches_within_6ft_of_bottom: undefined }));
    assert.equal(few.of, 'marks');
    assert.deepEqual(few.fishFt, [5.6, 8.2]);
    // A summary from before the bottom under the marks was read has nothing for a plan.
    assert.equal(sonarDepth(trip({ arches_bottom_ft_q: undefined, marks_bottom_ft_q: undefined })), null);
    // One depth is still a band.
    assert.deepEqual(sonarBand({ fishFt: [20, 20], waterFt: [40, 45], holding: 'suspended' }), [19, 21]);
  });

  it('gives a plan on the same water within two weeks its fish depth, and keeps the band it replaced', () => {
    const when = new Date('2026-12-21T12:00:00');
    const d = withHisSonar(RESEARCH, [trip()], { lakeName: 'Lake Wateree, SC', when, lakeOf, species: 'Striped Bass' });
    assert.notEqual(d, RESEARCH);
    assert.deepEqual(d.band, [5.6, 11]);
    assert.deepEqual(d.waterDepthFt, [9.4, 11]);
    assert.equal(d.holding, 'bottom');
    assert.equal(d.source, 'his-sonar');
    assert.equal(d.fishDepthFrom, 'his-sonar');
    assert.equal(d.generic, false);
    assert.deepEqual(d.researchBand, [25, 35]);
    assert.match(d.basis, /your own sonar on Lake Wateree, SC, Fri 18 Dec \(3 days before this trip\)/);
    assert.match(d.basis, /every fish it showed and not only Striped Bass/);
    assert.match(d.sonarNote, /without it the plan's answer for Striped Bass was 25-35 ft/);
    assert.equal(d.hisSonar.trip, '18Dec26_Trip');
    // The input is not changed.
    assert.deepEqual(RESEARCH.band, [25, 35]);
    // With no answer of its own the plan still gets one.
    assert.deepEqual(withHisSonar(null, [trip()], { lakeName: 'Lake Wateree, SC', when, lakeOf }).band, [5.6, 11]);
  });

  it('leaves the plan as it was for another water, an older trip, or too few marks', () => {
    const when = new Date('2026-12-21T12:00:00');
    const o = { lakeName: 'Lake Murray, SC', when, lakeOf };
    assert.equal(withHisSonar(RESEARCH, [trip()], o), RESEARCH);
    assert.equal(withHisSonar(RESEARCH, [trip()], { ...o, lakeName: 'Lake Wateree, SC', when: new Date('2027-01-02T12:00:00') }), RESEARCH);
    assert.equal(withHisSonar(RESEARCH, [trip({ marks_depth_ft_q: null, arches_depth_ft_q: null })],
                              { ...o, lakeName: 'Lake Wateree, SC' }), RESEARCH);
    assert.equal(withHisSonar(RESEARCH, [], { ...o, lakeName: 'Lake Wateree, SC' }), RESEARCH);
    assert.equal(withHisSonar(RESEARCH, [trip()], { ...o, lakeName: 'Lake Wateree, SC', lakeOf: undefined }), RESEARCH);
  });

  it('takes the nearest trip in time, one before the day winning a tie', () => {
    const before = trip({ trip: '16Dec26_Trip', date: '2026-12-16', arches_depth_ft_q: [10, 12, 14] });
    const after = trip({ trip: '20Dec26_Trip', date: '2026-12-20', arches_depth_ft_q: [20, 22, 24] });
    const pick = sonarForPlan([after, before], { lakeName: 'Lake Wateree, SC', when: '2026-12-18', lakeOf });
    assert.equal(pick.rec.trip, '16Dec26_Trip');
    assert.equal(pick.days, 2);
  });

  it("says in the plan's note that it is every fish the sonar showed", () => {
    const d = withHisSonar(RESEARCH, [trip({ arches_within_6ft_of_bottom: 0.45 })],
                           { lakeName: 'Lake Wateree, SC', when: '2026-12-21', lakeOf, species: 'Striped Bass' });
    assert.equal(fishDepthEvidence(d), 'stated');
    const out = describeDepthBand(d, 'Striped Bass', 'winter');
    assert.equal(out.fishDepthStated, true);
    assert.match(out.note, /^HIS OWN SONAR on this water, Fri 18 Dec \(3 days before this trip\): 11 solid arches/);
    assert.match(out.note, /That is every fish the sonar showed, not only Striped Bass/);
    assert.match(out.note, /His sonar says the fish were BOTH hugging the bottom and suspended/);
    // Without the sonar the research's sentence is what it always was.
    const plain = describeDepthBand({ ...RESEARCH, holding: 'both', waterDepthFt: [35, 50] }, 'Striped Bass', 'winter');
    assert.match(plain.note, /^The research says Striped Bass are BOTH hugging the bottom/);
  });

  it("draws the card: the day, the water, the numbers, and whether a plan reads it", () => {
    const c = tripCard(trip(), 'Lake Wateree, SC', { now: new Date('2026-12-19T07:00:00') });
    assert.equal(c.title, 'Fri 18 Dec \u00b7 Lake Wateree, SC');
    assert.equal(c.fresh, true);
    assert.equal(c.usable, true);
    assert.deepEqual(c.lines, [
      'Recorded 50 min, 26 of it at trolling speed; bottom 5.9-10.5 ft; water 52.3-58.9 \u00b0F.',
      '48 marks at trolling speed, 11 of them solid arches (the bigger marks).',
      'The solid arches sat at 5.6-8.6 ft (middle 7.7), over 9.4-11 ft of water; 100% within 6 ft of the bottom.',
    ]);
    assert.equal(c.plan, "A plan on Lake Wateree, SC for a day up to Fri 1 Jan starts its fish depth from these, not from the research's.");
    assert.equal(tripCard(trip(), '', { now: new Date('2026-12-25T07:00:00') }).plan,
                 'Not near a landing the planner knows, so no plan reads it.');
    assert.equal(tripCard(trip(), '', { now: new Date('2026-12-25T07:00:00') }).fresh, false);
    const hours = tripCard(trip({ by_hour: [{ hour: 7, marks: 12, arches: 3 }, { hour: 8, marks: 30, arches: 9 }],
                                  densest_10ft: { of: 'marks', from_ft: 23.5, to_ft: 33.5, times_average: 1.8, marks: 40 } }),
                           'Lake Wateree, SC');
    assert.ok(hours.lines.includes('Thickest: 23.5-33.5 ft, 1.8 times the trip\'s average for the marks.'));
    assert.ok(hours.lines.includes('By hour: 07:00 12 (3 arches), 08:00 30 (9 arches).'));
  });

  it('is wired: the Worker takes it, the page files it, both planners read it, the card is on the tab', () => {
    const worker = readFileSync(new URL('../Worker/trollmap-worker.js', import.meta.url), 'utf8');
    assert.match(worker, /var SYNC_STORES = \[[^\]]*"trip"\]/);
    const sync = readFileSync(new URL('../js/modules/cloud-sync.js', import.meta.url), 'utf8');
    assert.match(sync, /\n\s+trip: 'settings',/);
    for (const f of ['plan-water-ui.js', 'smart-plan-v2-wiring.js']) {
      const src = readFileSync(new URL(`../js/modules/${f}`, import.meta.url), 'utf8');
      assert.match(src, /const depth = await hisSonarFor\(depthBandFor\(/, f);
      assert.match(src, /import \{ hisSonarFor \} from '\.\/trip-sonar\.js';/, f);
    }
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /<details id="tripSonarCard"/);
    assert.ok(html.indexOf('id="tripSonarCard"') > html.indexOf('id="whichLake"'));
    const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
    assert.match(main, /initTripSonar\(\)\.catch/);
  });

  it('is sent by the PC the way the page saves: type trip, its name, a time the Worker can list', () => {
    const py = readFileSync(new URL('../Scripts/trip_reader.py', import.meta.url), 'utf8');
    assert.match(py, /\/sync\/item\/trip\/\{rec\["id"\]\}/);
    assert.match(py, /rec\['kind'\] = 'trip_summary'/);
    assert.match(py, /'User-Agent': 'TrollMap-trip-reader\/1'/);
    assert.match(py, /strftime\('%Y-%m-%dT%H:%M:%S\.%f'\)\[:-3\] \+ 'Z'/);
    assert.match(py, /rec = \{k: v for k, v in summary\.items\(\) if k != 'track'\}/);
    assert.equal(TRIP_KIND, 'trip_summary');
  });
});
