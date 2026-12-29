// His own fish pick the water (12/27): his trips' fish, counted by the arch on the PC, lay the day over the water they
// were over, with the edge just shallower; the reports' water only where his trips cannot say.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, of a Moultrie day the reports laid over 23-34 ft out and 34-45 back: "looks pretty shallow"; "I want to be over
// water where stripers are"; of his sonar counting his fish by the arch ("the arch shape is what i use to count them")
// and picking the water: "Go ahead".
//
// What these hold:
//   1. a season is days of the year, any year, either side of New Year;
//   2. the band with the most fish his lures reach a mile, the bands beside it with half as many, and one shallower;
//   3. only his trips on this water, this time of year, with the count; a band hardly trolled says nothing; too few
//      fish and the reports' water stands (null);
//   4. the card says it is his sonar's, which trips, how many a mile, and that it is every fish;
//   5. the planner lays the day over it in place of the reports' water, and says both.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  hisFishWater, hisFishWaterSaid, seasonGap, SEASON_DAYS, REACH_FT, MIN_BAND_MILES, MIN_REACH_FISH, FISH_BAND_FT,
} from '../js/utils/trip-summary.js';

const lakeOf = (lat, lon) => (lon < -81 ? 'Lake Wateree' : 'Lake Moultrie');
const MI = 1.609344;
/** A trip: `miles` per 2 ft step of water from its foot, `fish` as [water ft, depth ft, how many]. */
function trip(date, miles, fish, at = [-80.0, 33.25]) {
  const f = [];
  for (const [w, z, n] of fish) for (let i = 0; i < n; i++) f.push([w, z]);
  return { kind: 'trip_summary', trip: 'x', date, launch: at, along: [],
           water_fish: { bin_ft: 2, km: Object.entries(miles).map(([k, m]) => [Number(k), m * MI]), fish: f } };
}
// Moultrie as his three trips had it: 25-35 ft trolled most, the most fish his lures reach over 40-50.
const MOULTRIE = { 24: 1, 26: 1, 28: 1, 30: 1, 32: 1, 34: 1, 36: 1, 38: 1, 40: 1, 42: 1, 44: 1, 46: 1, 48: 1 };
const FISH = [[26, 20, 3], [31, 22, 4], [36, 26, 9], [41, 30, 40], [46, 32, 45], [47, 45, 30]];

describe('the water his fish were over', () => {
  it('1. a season is days of the year, any year, across New Year', () => {
    assert.equal(seasonGap('2026-12-21', '2026-12-31'), 10);
    assert.equal(seasonGap('2026-11-08', '2026-12-31'), 53);
    assert.equal(seasonGap('2025-01-25', '2026-12-31'), 25);
    assert.equal(SEASON_DAYS, 60);
  });

  it('2. the best band a mile, the band beside it with half as many, and the edge just shallower', () => {
    const h = hisFishWater([trip('2026-12-26', MOULTRIE, FISH)], { lakeName: 'Lake Moultrie (Berkeley Co, SC)', when: '2026-12-31', lakeOf });
    assert.deepEqual(h.best, [40, 45]);
    assert.deepEqual(h.waterFt, [35, 50], '40-45 is best, 45-50 has more than half as many, 35-40 the edge');
    const b = Object.fromEntries(h.bands.map((x) => [x.from, x]));
    assert.equal(b[40].perMile, 20);
    assert.equal(b[45].fish, 45, 'the 30 fish 45 ft down are past his lures and not counted');
    assert.equal(b[35].perMile, 3);
    assert.deepEqual(h.reachFt, REACH_FT);
    assert.deepEqual(h.trips, ['2026-12-26']);
    assert.equal(FISH_BAND_FT, 5);
  });

  it('3. only his trips on this water this time of year; a band hardly trolled says nothing; too few fish, none', () => {
    const o = { lakeName: 'Lake Moultrie', when: '2026-12-31', lakeOf };
    const other = trip('2026-12-20', { 10: 5 }, [[11, 20, 500]], [-81.5, 34.4]);
    const summer = trip('2026-07-04', { 10: 5 }, [[11, 20, 500]]);
    const h = hisFishWater([trip('2026-12-26', MOULTRIE, FISH), other, summer], o);
    assert.deepEqual(h.waterFt, [35, 50], 'Wateree and July change nothing');
    assert.deepEqual(h.trips, ['2026-12-26']);
    // a quarter mile of 50-55 ft with every fish in it is not trolled enough to say anything
    const thin = trip('2026-12-21', { 50: MIN_BAND_MILES / 2 }, [[51, 30, 40]]);
    assert.deepEqual(hisFishWater([trip('2026-12-26', MOULTRIE, FISH), thin], o).best, [40, 45]);
    assert.equal(hisFishWater([trip('2026-12-26', MOULTRIE, [[41, 30, MIN_REACH_FISH - 1]])], o), null);
    assert.equal(hisFishWater([{ kind: 'trip_summary', trip: 'x', date: '2026-12-26', launch: [-80, 33.25] }], o), null, 'no count on the trip');
    assert.equal(hisFishWater([], o), null);
  });

  it('4. the card says it is his own sonar, which trips, and every fish', () => {
    const h = hisFishWater([trip('2026-12-26', MOULTRIE, FISH), trip('2026-12-21', MOULTRIE, FISH)], { lakeName: 'Lake Moultrie', when: '2026-12-31', lakeOf });
    const s = hisFishWaterSaid(h, 'Striped Bass');
    assert.match(s, /^The water is your own sonar's: on your 2 trips here this time of year \(Mon 21 Dec, Sat 26 Dec\)/);
    assert.match(s, /were over 40-45 ft of water, 20 a mile, against 2 at most over the rest; with the edge just shallower, 35-50 ft\./);
    assert.match(s, /Every kind of fish, not Striped Bass alone\.$/);
  });
});

describe('the planner lays the day over it', () => {
  const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
  const map = readFileSync(new URL('../js/modules/loop-on-map.js', import.meta.url), 'utf8');
  const sonar = readFileSync(new URL('../js/modules/trip-sonar.js', import.meta.url), 'utf8');
  it('5. in place of the reports\' water, with both said', () => {
    assert.match(ui, /const his = !clicked && !opts\.noAreas && Array\.isArray\(T\.ramp\) \? await hisFishWaterFor\(\{ lakeName: T\.lake, when: T\.dateStr \}\) : null;/);
    assert.match(ui, /if \(!clicked && !opts\.noAreas && \(RA \|\| rampWater \|\| his\)\) \{/);
    assert.match(ui, /const waterFt = his \? his\.waterFt : reportsWater;/);
    assert.match(ui, /T\.areaDay\.hisWater = his \? \{ \.\.\.his, reportsWaterFt: reportsWater, reportsFishFt: reportsFish \} : null;/);
    assert.match(ui, /\? `\$\{hisFishWaterSaid\(day\.hisWater, sp\)\} The loops ride \$\{lines\}, inside it`/);
    assert.match(map, /const hisW = day\.hisWater/);
    assert.match(map, /return lead \+ how \+ '<\/div>' \+ hisW/);
    assert.match(sonar, /export async function hisFishWaterFor\(\{ lakeName, when \} = \{\}\) \{[\s\S]*?catch \(e\) \{[\s\S]*?return null;/);
  });
});