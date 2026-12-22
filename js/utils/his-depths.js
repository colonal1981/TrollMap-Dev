/**
 * his-depths.js -- THE BOTTOM HIS OWN SONAR READ, IN PLACE OF THE CHART WHERE THE TWO DISAGREE.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/21, his Dec 22 Wateree plan had taken his Deep Hit Sticks off every lap: "this plan follows the exact same
 * water i have trolled before but now is telling me that the crankbaits that i used last time dont work here?". One
 * cause was two stretches the chart has at 19 ft. Of the one laps 2 and 4 both cross, his sonar read 21-28 ft on 9/26,
 * 9/28, 11/11 and 11/30. Offered: where his sonar has measured the bottom, his depth instead of the chart's. His answer:
 * "go ahead and make the changes".
 *
 * FROM EVERY TRIP THE PC READ (trip_reader.py, the trip's summary in the app): one middle reading a 10 m square, as the
 * sounder read it that day, with that day's lake level in it.
 *
 *   - THE LEVEL THAT DAY. Each trip is put on the chart's own level by its own median difference from the chart over every
 *     square it read on this chart (12/5: over the whole day his sounder and the chart agreed to a third of a foot, so the
 *     day's median difference is the level and the transducer, not the bottom). A trip with under MIN_SQUARES squares on
 *     this chart is left out: too few to say its level.
 *   - SHALLOWER: a square any of his trips read SHALLOWER_FT or more under the chart is his shallowest reading (one trip
 *     is enough: a hump he read is there). The same rule as his-soundings.js's hand-made 12/5 list.
 *   - DEEPER: a square every reading of which, from at least DEEPER_TRIPS trips, is DEEPER_FT or more over the chart is
 *     the shallowest of those readings. A single pass can miss a stump; two days agreeing is the bottom.
 *   - Elsewhere the chart stands: within the chart's own 1 ft bands and a half to spare, the two agree.
 *
 * Each is a SQUARE_M square at the chart's level, flagged `his_depth`, which depthGrid() and depthSampler() lay over the
 * chart IN PLACE OF it -- not the shallower of the two, as every other band is read. Anything else reading depth areas
 * reads it as one more band, shallowest wins, so it can only ever be more careful there.
 *
 * MINE: SHALLOWER_FT and DEEPER_FT (the chart's 1 ft bands and a half), DEEPER_TRIPS, MIN_SQUARES, MIN_READINGS (one
 * reading in a square is a fish or a turn as often as the bottom).
 *
 * Pure: the caller hands in the trips and a chart sampler, so it runs under node:test.
 */

export const SQUARE_M = 10;
export const SHALLOWER_FT = 1.5;
export const DEEPER_FT = 1.5;
export const DEEPER_TRIPS = 2;
export const MIN_SQUARES = 200;
export const MIN_READINGS = 3;

const M_PER_DEG_LAT = 110540.0;
const mPerDegLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const median = (a) => {
  const s = a.slice().sort((x, y) => x - y), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN;
};
const ftOf = (v) => (v && typeof v === 'object' ? Number(v.ft) : v == null ? NaN : Number(v));

/**
 * His sonar's squares where they overrule the chart, as depth-area features.
 *
 * @param {object[]} trips    trip summaries: {date, depths: {pts: [[lon, lat, ft, readings]]}}
 * @param {function} chartAt  ([lon, lat]) => ft | {ft} | null, the chart alone at its own level (depthSampler())
 * @param {object}   [o]
 * @param {number[]} [o.bbox] [west, south, east, north] of the chart: squares outside it are not looked up
 * @returns {object[]} features: Polygon squares, properties {depth_max_ft, his_depth: true, chart_ft, trips, readings,
 *                     why: 'shallower'|'deeper'}
 */
export function hisDepthFeatures(trips, chartAt, o = {}) {
  if (typeof chartAt !== 'function') return [];
  const bb = Array.isArray(o.bbox) && o.bbox.length === 4 ? o.bbox : null;
  const inBox = (lon, lat) => !bb || (lon >= bb[0] && lon <= bb[2] && lat >= bb[1] && lat <= bb[3]);
  // every trip's squares on this chart, each with the chart under it
  const per = [];
  let lat0 = null;
  for (const t of trips || []) {
    const pts = t && t.depths && Array.isArray(t.depths.pts) ? t.depths.pts : [];
    const on = [];
    for (const p of pts) {
      if (!Array.isArray(p) || !fin(p[0]) || !fin(p[1]) || !fin(p[2]) || !inBox(p[0], p[1])) continue;
      const c = ftOf(chartAt([p[0], p[1]]));
      if (!Number.isFinite(c)) continue;
      on.push({ lon: p[0], lat: p[1], ft: p[2], n: fin(p[3]) ? p[3] : 1, chart: c });
    }
    if (on.length < MIN_SQUARES) continue;
    const level = median(on.map((q) => q.ft - q.chart));
    if (lat0 == null) lat0 = median(on.map((q) => q.lat));
    per.push({ day: String((t && t.date) || ''), level, on });
  }
  if (!per.length) return [];
  // one grid for every trip, so the same square on two days is one square
  const kx = mPerDegLon(lat0) / SQUARE_M, ky = M_PER_DEG_LAT / SQUARE_M;
  const sq = new Map();
  per.forEach((t, ti) => {
    for (const q of t.on) {
      if (q.n < MIN_READINGS) continue;
      const i = Math.floor(q.lon * kx), j = Math.floor(q.lat * ky), k = `${i},${j}`;
      let s = sq.get(k);
      if (!s) sq.set(k, s = { i, j, reads: [], trips: new Set(), chart: [] });
      s.reads.push(q.ft - t.level);
      s.trips.add(ti);
      s.chart.push(q.chart);
    }
  });
  const out = [];
  for (const s of sq.values()) {
    const chart = Math.min(...s.chart);
    const low = Math.min(...s.reads);
    let why = null;
    if (low <= chart - SHALLOWER_FT) why = 'shallower';
    else if (s.trips.size >= DEEPER_TRIPS && low >= chart + DEEPER_FT) why = 'deeper';
    if (!why) continue;
    const w = s.i / kx, so = s.j / ky, e = (s.i + 1) / kx, n = (s.j + 1) / ky;
    out.push({ type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[w, so], [e, so], [e, n], [w, n], [w, so]]] },
      properties: { depth_max_ft: Math.round(low * 10) / 10, his_depth: true, chart_ft: chart, trips: s.trips.size,
                    readings: s.reads.length, why, layer: 'his_depths' } });
  }
  return out;
}

/** Whether a depth-area feature is one of his squares (laid in place of the chart, not beside it). */
export const isHisDepth = (f) => !!(f && f.properties && f.properties.his_depth === true);
