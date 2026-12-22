/**
 * plan-water-index.js — the two spatial lookups the water reasons need, and nothing else.
 *
 * Both read layers that ALREADY SHIP in every pack and are ALREADY IN R2. No refit, no pipeline
 * change. That is worth stating because I twice offered Ryan a fitter change for exactly these
 * two answers before checking what was in the bucket:
 *
 *   depth_areas.geojson      6,714 banded polygons on Wateree -> which side the bottom rises on
 *   garmin_shoreline.geojson 2,573 LineStrings, 26,213 vertices, 1 MB -> where the land is
 *
 * Pure. No DOM, no fetch — the caller hands in parsed GeoJSON, so the whole path runs in a test.
 *
 * WHY BOTH ARE GRIDDED. A leg wants nine samples, a lake has 200+ legs, and a naive scan is
 * 6,714 point-in-polygon tests per sample. Bucketing by a coarse cell turns each lookup into a
 * handful of candidates, which is the difference between a tab that answers and one that hangs.
 */

import { indexRing, inIndexedRing, ringNearBox } from '../utils/geojson-coords.js';

const M_PER_DEG_LAT = 110540.0;
const m_per_deg_lon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);

// inRing() is the one ray cast in js/utils/geojson-coords.js (2026-09-25); this had its own copy.
// depthSampler() uses its indexed form from the same file, which gives the same answer.

/**
 * Depth lookup from depth_areas.geojson.
 *
 * Returns the SHALLOWEST band containing the point. Depth areas nest — a 0-1 ft polygon sits
 * inside a 0-5 ft one — so the smallest `depth_max_ft` covering a point is the real answer and
 * taking the first hit would report whichever polygon happened to be indexed first.
 *
 * Returns null where nothing covers the point. Null is UNCHARTED and must not be read as deep;
 * that mistake has cost this project two bugs in the pipeline already.
 */
export function depthSampler(features, { cellDeg = 0.002 } = {}) {
  // HIS SONAR'S SQUARES (his-depths.js, 12/21) answer IN PLACE OF the chart wherever one covers the point, deeper or
  // shallower; every other band is read as before, the shallowest covering the point.
  const all = features || [];
  const his = all.filter((f) => f && f.properties && f.properties.his_depth === true);
  if (his.length) {
    const chart = depthSampler(all.filter((f) => !(f && f.properties && f.properties.his_depth === true)), { cellDeg });
    const mine = hisSquaresAt(his);
    return (pt) => { const v = mine(pt); return v != null ? v : chart(pt); };
  }
  const grid = new Map();
  const polys = [];
  for (const f of all) {
    const g = f && f.geometry;
    if (!g || g.type !== 'Polygon' || !Array.isArray(g.coordinates)) continue;
    const p = f.properties || {};
    const maxFt = Number(p.depth_max_ft);
    if (!Number.isFinite(maxFt)) continue;
    const i = polys.push({ rings: g.coordinates, maxFt }) - 1;
    let a = 180, b = 90, c = -180, d = -90;
    for (const pt of g.coordinates[0]) {
      if (pt[0] < a) a = pt[0]; if (pt[1] < b) b = pt[1];
      if (pt[0] > c) c = pt[0]; if (pt[1] > d) d = pt[1];
    }
    for (let x = Math.floor(a / cellDeg); x <= Math.floor(c / cellDeg); x++) {
      for (let y = Math.floor(b / cellDeg); y <= Math.floor(d / cellDeg); y++) {
        const k = `${x},${y}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
  }
  // ── WHY THIS IS NOT JUST inRing() ON EVERY CANDIDATE ANY MORE ──────────────────────────────────
  //
  // Pick Water hung the browser on Murray, 2026-09-26 (Ryan: "pickwater is causing the browser to
  // hang"). Paused mid-hang, it was in inRing() under this sampler, called from shallowSide() and
  // joinsFor(). Murray's depth_areas.geojson is 49,783 polygons and 7.1 million vertices, the
  // biggest rings about 4,000, and a lookup there had 87 candidates whose box covered its cell and
  // walked every edge of each: 0.6-0.9 ms a lookup against Wateree's 0.2. A Find asked 15,696 for
  // the sides of the pieces (14.5 s), then 640,000-800,000 for the gaps joinsFor() sounds, which
  // is ten minutes.
  //
  // Two changes, and NEITHER CHANGES AN ANSWER:
  //   1. A ring is indexed the first time a lookup reaches it, so a ray cast reads only the edges
  //      that can cross it (indexRing() in geojson-coords.js -- inRing()'s own test, fewer edges).
  //   2. Each grid cell is sorted once, the first time a lookup lands in it. A polygon with no
  //      edge within a hair of the cell (ringNearBox()) covers all of the cell or none of it, so
  //      it is tested once at the cell's centre and its answer kept. Only polygons whose edges do
  //      come near the cell are tested point by point.
  // Measured against the old sampler on 20,000 points each on Murray and Wateree, a fifth of them
  // polygon vertices: no difference at any point.
  const cells = new Map();
  const idxOf = (q) => q.idx || (q.idx = q.rings.map(indexRing));
  const covers = (q, lon, lat) => {
    const I = idxOf(q);
    if (!inIndexedRing(lon, lat, I[0])) return false;
    // Holes are real: an island inside a depth band is not that depth.
    for (let h = 1; h < I.length; h++) if (inIndexedRing(lon, lat, I[h])) return false;
    return true;
  };
  const cellAt = (cx, cy, k) => {
    let c = cells.get(k);
    if (c) return c;
    const w = cx * cellDeg, s = cy * cellDeg, e = w + cellDeg, n = s + cellDeg;
    let whole = null;
    const near = [];
    for (const i of (grid.get(k) || [])) {
      const q = polys[i];
      if (idxOf(q).some((R) => ringNearBox(R, w, s, e, n))) near.push(i);
      else if (covers(q, w + cellDeg / 2, s + cellDeg / 2) && (whole == null || q.maxFt < whole)) whole = q.maxFt;
    }
    // Shallowest first, and none that could not beat the band covering the whole cell: the
    // shallowest band containing the point is the answer, so the first one found is it.
    const kept = near.filter((i) => whole == null || polys[i].maxFt < whole)
      .sort((a, b) => polys[a].maxFt - polys[b].maxFt);
    c = { whole, near: kept, subs: new Map() };
    cells.set(k, c);
    return c;
  };
  // A QUARTER CELL, SORTED THE SAME WAY, FROM ITS CELL'S SHORT LIST. On Murray a 200 m cell on a
  // channel edge is crossed by dozens of 1 ft bands and a deep point tested most of them. A band
  // that covers the whole cell covers the whole quarter; a band that misses the cell misses the
  // quarter; so only the cell's `near` list has to be sorted again, against the smaller box.
  const SUB = 4, subDeg = cellDeg / SUB;
  const subAt = (c, sx, sy) => {
    const k = `${sx},${sy}`;
    let s = c.subs.get(k);
    if (s) return s;
    const w = sx * subDeg, so = sy * subDeg, e = w + subDeg, n = so + subDeg;
    let whole = c.whole;
    const near = [];
    for (const i of c.near) {
      const q = polys[i];
      if (idxOf(q).some((R) => ringNearBox(R, w, so, e, n))) near.push(i);
      else if (covers(q, w + subDeg / 2, so + subDeg / 2) && (whole == null || q.maxFt < whole)) whole = q.maxFt;
    }
    // `c.near` is already shallowest first, so this keeps that order.
    s = { whole, near: near.filter((i) => whole == null || polys[i].maxFt < whole) };
    c.subs.set(k, s);
    return s;
  };
  return (pt) => {
    const cx = Math.floor(pt[0] / cellDeg), cy = Math.floor(pt[1] / cellDeg);
    const c = cellAt(cx, cy, `${cx},${cy}`);
    if (!c.near.length) return c.whole;
    const s = subAt(c, Math.floor(pt[0] / subDeg), Math.floor(pt[1] / subDeg));
    for (const i of s.near) if (covers(polys[i], pt[0], pt[1])) return polys[i].maxFt;
    return s.whole;
  };
}

/**
 * His sonar's squares (his-depths.js) as a lookup: ([lon, lat]) => ft, or null where none covers the point. Each is an
 * axis-aligned box, so the test is its box; two touching at an edge give the shallower.
 */
function hisSquaresAt(features, cellDeg = 0.0005) {
  const grid = new Map();
  for (const f of features) {
    const ring = f.geometry && f.geometry.type === 'Polygon' && f.geometry.coordinates[0];
    const ft = Number(f.properties.depth_max_ft);
    if (!Array.isArray(ring) || !Number.isFinite(ft)) continue;
    let w = 180, s = 90, e = -180, n = -90;
    for (const p of ring) { if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0]; if (p[1] < s) s = p[1]; if (p[1] > n) n = p[1]; }
    const box = { w, s, e, n, ft };
    for (let x = Math.floor(w / cellDeg); x <= Math.floor(e / cellDeg); x++) {
      for (let y = Math.floor(s / cellDeg); y <= Math.floor(n / cellDeg); y++) {
        const k = `${x},${y}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(box);
      }
    }
  }
  return (pt) => {
    const l = grid.get(`${Math.floor(pt[0] / cellDeg)},${Math.floor(pt[1] / cellDeg)}`);
    if (!l) return null;
    let best = null;
    for (const b of l) if (pt[0] >= b.w && pt[0] <= b.e && pt[1] >= b.s && pt[1] <= b.n && (best == null || b.ft < best)) best = b.ft;
    return best;
  };
}

/**
 * IS THERE CHARTED WATER HERE — a different question from how deep it is, and a much cheaper one.
 *
 * depthSampler() answers "how deep", exactly, by testing the point against the depth bands that
 * cover it. Bands NEST, so a point in 30 ft of water sits inside the 30 ft band and outside the
 * twenty-nine shallower ones, and finding that out costs about twenty-five polygon tests -- 57 to
 * 72 microseconds however the index is arranged. Measured: shrinking the index cells from 223 m
 * to 28 m changed nothing at all, and flattening every ring into typed arrays bought 21%. The
 * work is real and it is not going away.
 *
 * That is affordable for the nine samples a leg takes and unaffordable in bulk. trimHook() walks
 * sixteen bearings off a lane end until the water runs out, and on Wateree that put the Water tab
 * at TWELVE SECONDS. Ryan: "whatever gets the job done most efficiently without increasing time
 * on an already long process."
 *
 * SO THIS ANSWERS THE COARSE QUESTION COARSELY. One rasterised bitmap of the charted water, 20 m
 * cells, built once. Lookups are an array index -- 20,000 of them in one millisecond against two
 * seconds for the exact test, two thousand times faster.
 *
 * AND IT IS ONLY HONEST FOR THIS ONE QUESTION. Measured against depthSampler() over 20,000 points
 * along Wateree's fitted lanes:
 *
 *   water-vs-land          99.94% agreement -- 11 points of 20,000
 *   the DEPTH it implies   10.6% differ by 2 ft or more, median -1 ft, p10 -2, p90 +2
 *
 * The depth error is symmetric (mean -0.15 ft) so it is resolution rather than a bug, and it is
 * still far too much to size a bait with -- two feet is the difference between a crankbait
 * clearing a shoal and being left on it. So this returns a BOOLEAN and cannot be mistaken for a
 * depth. Anything that needs feet still pays for depthSampler().
 */
export function waterMask(features, { cellM = 20 } = {}) {
  const polys = [];
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  for (const f of (features || [])) {
    const g = f && f.geometry;
    if (!g || g.type !== 'Polygon' || !Array.isArray(g.coordinates)) continue;
    if (!Number.isFinite(Number((f.properties || {}).depth_max_ft))) continue;
    polys.push(g.coordinates);
    for (const pt of g.coordinates[0]) {
      if (pt[0] < x0) x0 = pt[0]; if (pt[1] < y0) y0 = pt[1];
      if (pt[0] > x1) x1 = pt[0]; if (pt[1] > y1) y1 = pt[1];
    }
  }
  if (!polys.length) return () => false;

  // Square cells in METRES, so a step of `cellM` means the same distance in both directions.
  const dLat = cellM / M_PER_DEG_LAT;
  const dLon = cellM / m_per_deg_lon((y0 + y1) / 2);
  const w = Math.max(1, Math.ceil((x1 - x0) / dLon) + 1);
  const h = Math.max(1, Math.ceil((y1 - y0) / dLat) + 1);
  const grid = new Uint8Array(w * h);

  // Scanline fill, every ring of a polygon at once: outer and holes together, so even-odd cancels
  // an island inside a band without it being a case of its own. Nothing is painted OFF here --
  // the union of every band is the charted water, and a hole in one band is another band's fill.
  const xs = [];
  for (const rings of polys) {
    let ry0 = 90, ry1 = -90;
    for (const r of rings) for (const pt of r) { if (pt[1] < ry0) ry0 = pt[1]; if (pt[1] > ry1) ry1 = pt[1]; }
    const jFrom = Math.max(0, Math.floor((ry0 - y0) / dLat));
    const jTo = Math.min(h - 1, Math.ceil((ry1 - y0) / dLat));
    for (let j = jFrom; j <= jTo; j++) {
      const yc = y0 + (j + 0.5) * dLat;
      xs.length = 0;
      for (const r of rings) {
        for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
          const yi = r[i][1], yk = r[k][1];
          if ((yi > yc) !== (yk > yc)) xs.push(r[k][0] + ((yc - yk) / (yi - yk)) * (r[i][0] - r[k][0]));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      const row = j * w;
      for (let n = 0; n + 1 < xs.length; n += 2) {
        let iFrom = Math.ceil((xs[n] - x0) / dLon - 0.5);
        let iTo = Math.floor((xs[n + 1] - x0) / dLon - 0.5);
        if (iTo < 0 || iFrom > w - 1) continue;
        if (iFrom < 0) iFrom = 0;
        if (iTo > w - 1) iTo = w - 1;
        grid.fill(1, row + iFrom, row + iTo + 1);
      }
    }
  }

  return (pt) => {
    const i = Math.round((pt[0] - x0) / dLon - 0.5);
    const j = Math.round((pt[1] - y0) / dLat - 0.5);
    if (i < 0 || j < 0 || i >= w || j >= h) return false;
    return grid[j * w + i] === 1;
  };
}

/**
 * Nearest-shoreline lookup from garmin_shoreline.geojson.
 *
 * VERTICES, NOT SEGMENTS. The shoreline is sampled every few metres, so the nearest vertex is
 * within a metre or two of the nearest point on the line — far inside the precision that
 * "the bank is 380 m that way" needs, and it avoids a point-to-segment projection per candidate.
 *
 * The search widens by ring until it finds something or gives up at `maxM`, so a leg in open
 * water does not scan the whole lake before returning null.
 */
export function shorelineIndex(features, { cellDeg = 0.004 } = {}) {
  const grid = new Map();
  const pts = [];
  for (const f of (features || [])) {
    const g = f && f.geometry;
    if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates]
                : g.type === 'MultiLineString' ? g.coordinates
                : g.type === 'Polygon' ? g.coordinates
                : [];
    for (const line of lines) {
      for (const c of line) {
        const i = pts.push(c) - 1;
        const k = `${Math.floor(c[0] / cellDeg)},${Math.floor(c[1] / cellDeg)}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
  }
  const nearest = (pt, maxM = 1200) => {
    const gx = Math.floor(pt[0] / cellDeg), gy = Math.floor(pt[1] / cellDeg);
    const kx = m_per_deg_lon(pt[1]);
    let best = null, bestD = Infinity;
    // Cell is ~370 m at this latitude, so three rings covers the 1,200 m default.
    for (let r = 0; r <= 3; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (r > 0 && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;   // ring, not disc
          for (const i of (grid.get(`${gx + dx},${gy + dy}`) || [])) {
            const q = pts[i];
            const d = Math.hypot((q[0] - pt[0]) * kx, (q[1] - pt[1]) * M_PER_DEG_LAT);
            if (d < bestD) { bestD = d; best = q; }
          }
        }
      }
      // Only stop once the ring searched is wider than the best hit, or the answer can be beaten
      // by a point one ring further out.
      if (best && bestD <= r * cellDeg * M_PER_DEG_LAT) break;
    }
    return best && bestD <= maxM ? { at: best, distM: Math.round(bestD) } : null;
  };
  return { nearest, count: pts.length };
}
