/**
 * THE LAKE'S LEVEL IS READ WHERE HE LAUNCHES (2026-12-27).
 *
 * Ryan: Moultrie's Russelville gauge (the registry's pool, at the rediversion canal) "reads 1ft lower than the
 * pinopolis gauge... your plan was to use the gauge closest to the ramp that i am launching from". At 4 PM on 12/27,
 * USGS NGVD29: Russelville 72.04, Pinopolis 72.97. Short Stay is about 1 km from the Pinopolis gauge and 16 km from
 * Russelville. See lakePoolFor() in Worker/conditions.js.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { lakePoolFor } from '../Worker/conditions.js';

// Lake Moultrie's binding as the registry has it (water_bindings.json, 12/27)
const MOULTRIE = {
  slug: 'lake_moultrie', display_name: 'Lake Moultrie (Berkeley Co, SC)', feature_type: 'lake',
  pool: { lid: 'LMIS1', usgs_site: '02171635', name: 'Lake Moultrie near Russelville', lat: 33.39888889, lon: -79.9975 },
  gauges: [
    { lid: 'PINS1', usgs_site: '02172000', name: 'Lake Moultrie at Pinopolis Dam', lat: 33.24448056, lon: -79.9915556 },
    { usgs_site: '02172001', name: 'LAKE MOULTRIE TAILRACE NEAR PINOPOLIS, SC', lat: 33.2442805555556, lon: -79.9913027777778 },
  ],
};
const NEAR_PINOPOLIS = [33.2530, -79.9990];   // the south end, about 1 km from the dam's gauge
const NEAR_RUSSELLVILLE = [33.3900, -80.0050];

test('launching by the dam, the lake level is the Pinopolis gauge, not Russelville 16 km away', () => {
  const lp = lakePoolFor(MOULTRIE, ...NEAR_PINOPOLIS);
  assert.equal(lp.swapped, true);
  assert.equal(lp.pool.lid, 'PINS1');
  assert.equal(lp.registryPool.lid, 'LMIS1');
});

test('launching up by the canal, it stays Russelville', () => {
  const lp = lakePoolFor(MOULTRIE, ...NEAR_RUSSELLVILLE);
  assert.equal(lp.swapped, false);
  assert.equal(lp.pool.lid, 'LMIS1');
});

test('a tailrace is never the lake, however near', () => {
  const tailOnly = { ...MOULTRIE, gauges: [MOULTRIE.gauges[1]] };
  const lp = lakePoolFor(tailOnly, 33.2443, -79.9913);
  assert.equal(lp.swapped, false);
  assert.equal(lp.pool.lid, 'LMIS1');
});

test('a gauge that does not name the lake is not its level: Cedar Creek inside Wateree\'s outline', () => {
  const WATEREE = {
    slug: 'wateree_lake', display_name: 'Wateree Lake (Kershaw Co, SC)', feature_type: 'lake',
    pool: { lid: 'WATS1', name: 'Wateree River at Lake Wateree Dam', lat: 34.335, lon: -80.70 },
    gauges: [{ lid: 'CDCS1', name: 'Catawba River at Cedar Creek Reservoir/Rocky Ck-Cedar Ck Dam', lat: 34.546, lon: -80.876 }],
  };
  const lp = lakePoolFor(WATEREE, 34.54, -80.87);
  assert.equal(lp.swapped, false);
  assert.equal(lp.pool.lid, 'WATS1');
});

test('a river keeps its registry gauge, and so does a lake with no pool named', () => {
  assert.equal(lakePoolFor({ ...MOULTRIE, feature_type: 'river' }, ...NEAR_PINOPOLIS).swapped, false);
  const noPool = lakePoolFor({ ...MOULTRIE, pool: null }, ...NEAR_PINOPOLIS);
  assert.equal(noPool.swapped, false);
  assert.equal(noPool.pool, null);
});
