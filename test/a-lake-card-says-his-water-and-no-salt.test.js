/**
 * Two things on the lake cards, 1/1/27:
 * - Lake Marion's card showed "Salt 115 µS/cm" from the lake's own gauge. Ryan: "it reads to a lay fisherman as
 *   saltwater... i have no idea what the actual number means... or half of the words used in that sentence". Conductance
 *   shows only on water with a tide or a salinity of its own, and a lake's "Not published" leaves out the tide's and salt's.
 * - Wateree's card had no "Your ECHOMAP" row the day he fished it: the card names it "Wateree Lake (Kershaw Co, SC)" and
 *   the access points "Lake Wateree", and waterKey() kept the word "lake".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { waterKey, hisWaterTemp } from '../js/utils/trip-summary.js';

test('one water under either spelling: "Wateree Lake (Kershaw Co, SC)" is "Lake Wateree"', () => {
  assert.equal(waterKey('Wateree Lake (Kershaw Co, SC)'), waterKey('Lake Wateree'));
  assert.equal(waterKey('Lake Moultrie (Berkeley Co, SC)'), waterKey('Lake Moultrie'));
  assert.equal(waterKey('Lake Murray, SC'), waterKey('Murray Lake'));
  assert.notEqual(waterKey('Lake Wateree'), waterKey('Lake Marion'));
  assert.notEqual(waterKey('Fishing Creek Reservoir'), waterKey('Fishing Creek'), 'only the word lake goes');
  // his trip on it, read for the card by the card's own name
  const trips = [{ kind: 'trip_summary', trip: '1Jan27_Trip', water_f: [44.9, 48.1, 50.2], launch: [-80.86, 34.4], along: [] }];
  const his = hisWaterTemp(trips, { lakeName: 'Wateree Lake (Kershaw Co, SC)', when: '2027-01-02', lakeOf: () => 'Lake Wateree' });
  assert.ok(his, 'found by the card\'s name');
  assert.equal(his.day, '2027-01-01');
  assert.equal(his.medF, 48.1);
  assert.equal(his.daysBefore, 1);
});

test('the card: Salt only where there is a tide or a salinity; a lake\'s Not published leaves the tide and salt out', () => {
  const src = readFileSync(new URL('../js/modules/conditions-strip.js', import.meta.url), 'utf8');
  assert.match(src, /const tidal = !!\(c\.nextTide \|\| c\.tideStation \|\| c\.currentType \|\| c\.tidalFlowCfs != null \|\| c\.salinityPpt != null/);
  assert.match(src, /if \(c\.salinityPpt != null \|\| \(c\.conductanceUsCm != null && tidal\)\) \{/);
  assert.match(src, /const unpub = \(c\.unpublished \|\| \[\]\)\.filter\(\(u\) => tidal \|\| !\/tidal\|conductance\|salinity\/i\.test/);
  assert.match(src, /if \(unpub\.length\) \{\s+out\.push\(row\('Not published', unpub\.map/);
});
