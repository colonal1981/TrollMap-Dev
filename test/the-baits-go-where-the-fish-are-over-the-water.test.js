// The baits go where the fish are over the water the day is laid on (12/27).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, shown that his Moultrie day had moved over 35-50 ft of water (his sonar's count, hisFishWater()) while the baits
// were still aimed at his 12/21 bite marks, 17-32 ft, and that over 40-50 ft his trips' fish sat 31-40 ft down: "that
// would make more sense right? if we are fishing deeper water but still putting the baits no where near the fish how
// many fish will i catch". So the fish depth the plan aims at is how deep the fish were over the water it is laid on.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hisFishWater, fishOverHisWater } from '../js/utils/trip-summary.js';
import { describeDepthBand } from '../js/modules/plan-inputs.js';

const lakeOf = () => 'Lake Moultrie';
const MI = 1.609344;
function trip(date, miles, fish) {
  const f = [];
  for (const [w, z, n] of fish) for (let i = 0; i < n; i++) f.push([w, z]);
  return { kind: 'trip_summary', trip: 'x', date, launch: [-80.0, 33.25], along: [],
           water_fish: { bin_ft: 2, km: Object.entries(miles).map(([k, m]) => [Number(k), m * MI]), fish: f } };
}
const MILES = { 24: 1, 26: 1, 28: 1, 30: 1, 32: 1, 34: 1, 36: 1, 38: 1, 40: 1, 42: 1, 44: 1, 46: 1, 48: 1 };
// deeper water, deeper fish, about 8-10 ft off the bottom; the 45 ft ones over 47 are past his lures
const FISH = [[26, 18, 3], [31, 22, 4], [36, 27, 9], [41, 32, 40], [43, 35, 20], [46, 37, 45], [47, 45, 30]];
// what hisSonarFor() gave before: his 12/21 striper bite marks
const BITES = { band: [17, 32], basis: 'your own sonar on Lake Moultrie, Dec 21', source: 'his-sonar', fishDepthFrom: 'his-sonar',
  fromBites: 1, holding: 'both', waterDepthFt: [29, 50], sourceQuote: 'Dec 21, 12 marks in the minute and a half before his striper bite, 17-32 ft deep, over 29-50 ft of water',
  hisSonar: { layers: [] } };

describe('the fish depth over the water the day is laid on', () => {
  const h = hisFishWater([trip('2026-12-26', MILES, FISH)], { lakeName: 'Lake Moultrie', when: '2026-12-30', lakeOf });

  it('hisFishWater says how deep every fish was over that water, and over each 5 ft of it', () => {
    assert.deepEqual(h.waterFt, [35, 50]);
    // every fish over 35-50 ft of water, the 45 ft ones too: 9 at 27, 60 at 32-35, 75 at 37-45
    assert.equal(h.fishN, 9 + 40 + 20 + 45 + 30);
    assert.ok(h.fishFt[0] >= 31 && h.fishFt[1] >= 37 && h.fishFt[1] <= 45, JSON.stringify(h.fishFt));
    assert.deepEqual(h.fishByWater.map((b) => [b.from, b.n]), [[35, 9], [40, 60], [45, 75]]);
    assert.deepEqual(h.fishByWater[0].fishFt, [27, 27]);
    assert.ok(h.offBottomFt >= 5 && h.offBottomFt <= 11, String(h.offBottomFt));
  });

  it('the plan aims at those fish, not at bite marks from shallower water, and still says the bites', () => {
    const d = fishOverHisWater(BITES, h, { species: 'Striped Bass' });
    assert.deepEqual(d.band, h.fishFt);
    assert.equal(d.overHisWater, true);
    assert.equal(d.fromBites, null, 'every fish, not his striper bites');
    assert.deepEqual(d.waterDepthFt, [35, 50]);
    assert.match(d.sonarNote, /the day is laid over 35-50 ft of water/);
    assert.match(d.sonarNote, /over 40-45 ft of water \d+-\d+ ft \(60\)/);
    assert.match(d.sonarNote, /catfish included/);
    assert.match(d.sonarNote, /His Striped Bass bites came higher, on the shallower edge: Dec 21, 12 marks/);
    // the prompt's depth note is his sonar's, at the new band
    const said = describeDepthBand(d, 'Striped Bass', 'Winter');
    assert.match(said.note || JSON.stringify(said), /HIS OWN SONAR on this water/);
    // again on its own answer: the same, from the band it replaced
    assert.deepEqual(fishOverHisWater(d, h, { species: 'Striped Bass' }), d);
    // and with no water of his, back to what came in
    assert.deepEqual(fishOverHisWater(d, null), BITES);
  });

  // "I want to aim at stripers" (12/27), by his guess: "suspended fish more than 10-15ft off the bottom". Checked on his catches
  // 12/29: the fish sat about 5 ft up before his stripers and his cats alike, but the bait ran a median 10 ft up when a striper
  // bit and on the bottom for 2 of 3 cats (his: "when I jig to the bottom I get catfish not striper"). So it is said as the
  // baits' height off the bottom, with why.
  it('with fish 10 ft or more off the bottom over that water, the baits go to those, said as the baits kept off the bottom', () => {
    const UP = [...FISH, [41, 29, 12], [46, 31, 20], [47, 34, 6]];
    const hu = hisFishWater([trip('2026-12-26', MILES, UP)], { lakeName: 'Lake Moultrie', when: '2026-12-30', lakeOf });
    assert.equal(hu.upFt, 10);
    assert.equal(hu.up.fishN, 38);
    assert.deepEqual(hu.up.fishFt, [29, 31]);   // 12 at 29, 20 at 31, 6 at 34
    const d = fishOverHisWater(BITES, hu, { species: 'Striped Bass' });
    assert.deepEqual(d.band, hu.up.fishFt);
    assert.match(d.sonarNote, /Keep the baits 10 ft or more off the bottom\./);
    assert.match(d.sonarNote, /when I jig to the bottom I get catfish not striper/);
    assert.match(d.sonarNote, /where a fish sits does not say which it is; where the bait runs did/);
    assert.match(d.sonarNote, /The 38 fish 10 ft or more off the bottom over that water were 29-31 ft deep/);
    assert.doesNotMatch(d.sonarNote, /probably stripers|the rest sat within 10 ft/);
    assert.match(d.sourceQuote, /38 fish 10 ft or more off the bottom over 35-50 ft of water/);
    // none that far up: every fish, as before
    assert.equal(h.up, null);
    assert.deepEqual(fishOverHisWater(BITES, h, { species: 'Striped Bass' }).band, h.fishFt);
  });

  it('the Water tab aims the day with it where it lays the day over his water', () => {
    const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
    assert.match(ui, /T\.areaDay\.hisWater = his \? \{ \.\.\.his, reportsWaterFt: reportsWater, reportsFishFt: reportsFish \} : null;\s*\n(?:\s*\/\/[^\n]*\n)*\s*T\.depth = fishOverHisWater\(T\.depth, his, \{ species: T\.species \}\);/);
  });
});
