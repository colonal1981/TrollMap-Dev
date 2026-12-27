/**
 * plan-held.js -- THE HELD LINE: HIS WAY DOWN THE LAKE, HELD OVER THE DEPTHS THAT PRODUCE.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * 2026-12-01. Shown that his Monday track on Wateree followed no contour (the bottom under the south run went 24-42 ft,
 * no 5 ft band holding more than 37% of it) and that his heading held: straight lines, nudged 10-30 degrees every 15-30
 * minutes as the lake bent. Ryan: "What I am bad at without the autopilot is sticking closer to a depth and avoiding
 * shallow spots. What I want this to do is do what I do but keep it closer to a depth but don't just turn to chase a
 * depth. My nudges were to try and get back to the shallower water when I was running too deep." And, building it:
 * "I think may main problem was the length of lanes and that it wanted to hug too closely to one depth... a depth range
 * is more realistic... go ahead and make the changes".
 *
 * So a held line is STRAIGHT LEGS, laid along the way the day's water goes between two points (the spine: the planner's
 * own path along its line, used only as a frame to lay legs on):
 *   - each nudge HELD_MAX_TURN_DEG or less (30: his biggest on 11/30);
 *   - each nudge made only where it keeps the line over the range for at least HELD_NUDGE_COST_PER_DEG_M a degree ("don't
 *     just turn to chase a depth"). Mine. First built as legs of 200 m or more with 150 m a nudge, which on open water
 *     held his Monday runs 97-98% in five or six legs; but toward the Lakeside cove on 20-33 ft water, where the range is
 *     a corridor tens of metres wide along a steep bank, that laid straight legs out over 40 ft water and held it 29%.
 *     Ryan, 12/1: "there is plenty of water shallower it is just a narrow corridor and requires a more gentle turning than
 *     a straight line... which i think for that end would be better than hitting that deep water... the only spot where
 *     you can't really avoid the deep water the cove here 34.36461 -80.71413". So legs as short as HELD_MIN_LEG_M (50 m),
 *     points every 10 m across within 60 m of the spine, and a nudge costing a metre a degree: on open water the line is
 *     still straight (nothing to gain by turning), and along a corridor it follows it in nudges of 30 degrees or less,
 *     across a cove mouth it cannot follow;
 *   - never over chart water shallower than the floor, read every HELD_SAMPLE_M along the leg as the shallowest water
 *     within one HELD_CELL_M cell either side (5 m: the box held the Second Mill loop a median 1.0-1.4 m off its line,
 *     never more than about 4-6 m, 11/28). His "40m is a long ways away... the contour lines on wateree are pretty close
 *     together": along his own track the bottom changes a median 3 ft within 25 m and up to 17, so no depth here is read
 *     over more than the width the box holds;
 *   - and of all such lines, the one with the most of its length over the day's depth RANGE. Nothing inside the range is
 *     preferred to anything else in it: a range, not a line to hug.
 *
 * A WAY BACK BESIDE THE WAY OUT (his "Same side", 11/29): the same, from the far end of a wide turn (farTurn(): ACROSS_M,
 * his own turn width, plan-turns.js) back to where the lines went in, any of it more than BESIDE_MAX_M off the way out
 * counted as off the range (120 m: the farther of his two returns on 11/30).
 *
 * 12/01, his first plan from it: the way back ran right on the way out (toward the island a median 5 m apart, toward the
 * Lakeside cove 21 m, crossing it), so both ways ran the same depth: "they also cross each other and then going south
 * they run basically the exact same depth north and south". His call, of the choices put to him: the way back over the
 * other part of the range, side by side and never crossing. So the caller lays the way out over the shallower part and
 * the way back over the deeper part (plan-areas.js), and `noCross` keeps every leg of the way back off the way out: no
 * leg of it may touch the way out anywhere but where the two meet at the start.
 *
 * 12/02, his southern turn spot on Wateree, the plan built as one troll: the way south ran 37-40 ft and the turn there was
 * a 180 with the way back on top of the way out. Ryan: "that end still runs too deep... there is plenty of water for it
 * turn around in... it needs to be closer to the bank on the way south and then turn around toward deep water on the way
 * back", and "the way down could even be more shallow so that the turn around doesn't have to go as wide". Two things
 * were wrong. Off the range was off the range however far: a leg 10 ft too deep cost what one a foot too deep did, so
 * where the shallower half is a sliver along a steep bank the line had no reason to stay near it. Now a metre off the
 * range costs a metre more for every HELD_OFF_FT feet it is off (mine), and the line keeps as near the range as the floor
 * lets it; and a way back keeps off the way out (HELD_APART_M). And the spot is on the edge of the bank: every half circle of his ran onto the shallows in its first 15 m, so
 * none was laid and the way back left from the far end itself. Now the turn is made sooner, the first place back along
 * the way out that one of his holds, no more than his own turn's width (ACROSS_M) back (turnSooner()).
 *
 * Checked on his 11/30 runs, between his own start and his own turn, on the chart at 5 m (scratch held.mjs): in 28-38 ft
 * 67% / 80% / 100% of the three runs against his 52% / 75% / 90%, and never over water under 24 ft against his 6% / 4% /
 * 2%; headings 161 134 113 139 167 south where his were 140 then 110 to 135.
 *
 * Pure: no DOM, no fetch.
 */

import { depthGrid } from './plan-troll-loop.js';
import { ACROSS_M, MIN_ACROSS_M, TURNAROUND_M, turnaroundsTried } from './plan-turns.js';

export const HELD_MIN_LEG_M = 50;
/** Metres of the range a degree of nudge has to keep the line over (12/1, mine; was 150 m a nudge whatever its size). */
export const HELD_NUDGE_COST_PER_DEG_M = 1;
export const HELD_MAX_TURN_DEG = 30;
/** The longest leg the search lays in one piece; a longer straight one is laid in pieces and joined (mine). */
export const HELD_MAX_LEG_M = 400;
/**
 * Points to turn at: every HELD_STATION_M along the spine; across it every HELD_FINE_STEP_M out to HELD_FINE_ACROSS_M a
 * side (a narrow corridor along a steep bank is tens of metres wide), then every HELD_STEP_M out to HELD_ACROSS_M.
 */
export const HELD_STATION_M = 50;
export const HELD_FINE_STEP_M = 10;
export const HELD_FINE_ACROSS_M = 60;
export const HELD_STEP_M = 50;
export const HELD_ACROSS_M = 300;
const ACROSS_OFFSETS = (() => {
  const r = [];
  for (let x = -HELD_ACROSS_M; x < -HELD_FINE_ACROSS_M - 1e-9; x += HELD_STEP_M) r.push(x);
  for (let x = -HELD_FINE_ACROSS_M; x <= HELD_FINE_ACROSS_M + 1e-9; x += HELD_FINE_STEP_M) r.push(Math.round(x));
  for (let x = HELD_ACROSS_M; x > HELD_FINE_ACROSS_M + 1e-9; x -= HELD_STEP_M) r.push(x);
  return r.sort((a, b) => a - b);
})();
export const HELD_CELL_M = 5;
export const HELD_SAMPLE_M = 10;
export const BESIDE_MAX_M = 120;
/** A metre off the range costs one metre more for every this many feet it is off (12/2, mine: his steer band is 5 ft). */
export const HELD_OFF_FT = 5;
/**
 * A way back nearer the way out than this counts as off the range there, a metre more for every HELD_APART_STEP_M nearer,
 * but where the two meet (12/2: "does the way south and the turnaround share water?" -- the way back had run on top of the
 * way out, 0-2 m off it, for 370 m). Mine: twice the 5 m the box holds a line to, so the two lines never overlap on the
 * water. First set at his tightest turn's width (60 m, MIN_ACROSS_M); along the steep bank south that pushed the way back
 * out over 40-50 ft water, and Ryan, the same evening: "the way back is in wayyyyyyyyyyyyyy too deep of water unless the
 * fish are really suspended". Side by side on a steep bank is a few tens of metres.
 */
export const HELD_APART_M = 10;
export const HELD_APART_STEP_M = 10;
/**
 * WATER A SWEEP BEFORE IT TROLLED TODAY (12/27). Ryan, of a Moultrie day that went round the same two sweeps three times:
 * "there is so much more water that is in the correct depth bands that it makes 0 sense to repeat water", and on 11/6,
 * "i think for trolling by the dam we could find some more loops instead of just repeating the same exact ones". A held
 * line given `avoid` counts water nearer than this to a line already trolled as off the range, the more the nearer.
 * Mine: half his 153 m between passes (plan-turns.js ACROSS_M).
 */
export const FISHED_M = 75;

const M_PER_DEG_LAT = 110540.0;
const mPerDegLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);
const metres = (a, b) => Math.hypot((b[0] - a[0]) * mPerDegLon((a[1] + b[1]) / 2), (b[1] - a[1]) * M_PER_DEG_LAT);
const bearingOf = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
const move = (p, brg, m) => [p[0] + (Math.sin(brg) * m) / mPerDegLon(p[1]), p[1] + (Math.cos(brg) * m) / M_PER_DEG_LAT];
const angDiff = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

/**
 * THE CHART ALONG A STRETCH, READ FINE: depth_areas at `cellM` (5 m) over the box round `lines` with `padM` to spare,
 * the shore and keep-out zones closed, and each cell's shallowest water within one cell either way (`shallowAt`).
 * {G, depthAt, shallowAt}.
 */
export function corridorOf(daFeatures, lines, o = {}) {
  const cellM = o.cellM || HELD_CELL_M;
  const pad = o.padM != null ? o.padM : HELD_ACROSS_M + 150;
  let W = 180, S = 90, E = -180, N = -90;
  for (const line of lines) for (const p of line || []) {
    if (p[0] < W) W = p[0]; if (p[0] > E) E = p[0]; if (p[1] < S) S = p[1]; if (p[1] > N) N = p[1];
  }
  const lat = (S + N) / 2;
  const bbox = [W - pad / mPerDegLon(lat), S - pad / M_PER_DEG_LAT, E + pad / mPerDegLon(lat), N + pad / M_PER_DEG_LAT];
  const G = depthGrid(daFeatures, { bbox, cellM, offsetFt: o.offsetFt, keepOut: o.keepOut, shore: o.shore });
  const { w, h, d } = G;
  const low = new Float32Array(w * h).fill(NaN);
  for (let j = 1; j < h - 1; j++) {
    for (let i = 1; i < w - 1; i++) {
      let m = Infinity;
      for (let dj = -1; dj <= 1 && m === m; dj++) for (let di = -1; di <= 1; di++) {
        const v = d[(j + dj) * w + i + di];
        if (!(v === v)) { m = NaN; break; }      // closed water, land or shore within a cell
        if (v < m) m = v;
      }
      low[j * w + i] = m;
    }
  }
  const at = (arr, p) => { const c = G.cellOf(p); return c < 0 ? NaN : arr[c]; };
  return { G, depthAt: onGrid((p) => at(d, p), G, d), shallowAt: onGrid((p) => at(low, p), G, low) };
}

/**
 * A lookup that reads one cell of `G`: it carries the grid and its cells, so heldGraph() reads a point's cell once for all
 * of them instead of once each (12/27: laying a day spent most of its time in these lookups). The same numbers either way.
 */
function onGrid(fn, G, cells) { fn.G = G; fn.cells = cells; return fn; }

/** distanceFrom() for several lines at once: the nearest of them. {distAt} (12/27, for `avoid`). */
export function distanceFromLines(C, lines, maxM = FISHED_M + 25) {
  // one field for them all, so a lookup is one read however many lines the day has
  const { G } = C, { w, h, cellM } = G;
  const dist = new Float32Array(w * h).fill(Infinity);
  const r = Math.ceil(maxM / cellM);
  for (const line of (lines || []).filter((l) => Array.isArray(l) && l.length > 1)) {
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], n = Math.max(1, Math.ceil(metres(a, b) / cellM));
      for (let t = 0; t <= n; t++) {
        const c = G.cellOf([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]);
        if (c < 0) continue;
        const ci = c % w, cj = (c - ci) / w;
        for (let dj = -r; dj <= r; dj++) {
          const j = cj + dj;
          if (j < 0 || j >= h) continue;
          for (let di = -r; di <= r; di++) {
            const i = ci + di;
            if (i < 0 || i >= w) continue;
            const dm = Math.hypot(di, dj) * cellM;
            if (dm <= maxM && dm < dist[j * w + i]) dist[j * w + i] = dm;
          }
        }
      }
    }
  }
  return { distAt: onGrid((p) => { const c = G.cellOf(p); return c < 0 ? Infinity : dist[c]; }, G, dist) };
}

/**
 * HOW FAR EACH CELL OF THE CORRIDOR IS FROM `line`, out to `maxM` (Infinity beyond): the way out, for the way back
 * beside it. {distAt}.
 */
export function distanceFrom(C, line, maxM = BESIDE_MAX_M + 50) {
  const { G } = C, { w, h, cellM } = G;
  const dist = new Float32Array(w * h).fill(Infinity);
  const r = Math.ceil(maxM / cellM);
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], m = metres(a, b), n = Math.max(1, Math.ceil(m / cellM));
    for (let t = 0; t <= n; t++) {
      const p = [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n];
      const c = G.cellOf(p);
      if (c < 0) continue;
      const ci = c % w, cj = (c - ci) / w;
      for (let dj = -r; dj <= r; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= h) continue;
        for (let di = -r; di <= r; di++) {
          const i = ci + di;
          if (i < 0 || i >= w) continue;
          const dm = Math.hypot(di, dj) * cellM;
          if (dm <= maxM && dm < dist[j * w + i]) dist[j * w + i] = dm;
        }
      }
    }
  }
  return { distAt: onGrid((p) => { const c = G.cellOf(p); return c < 0 ? Infinity : dist[c]; }, G, dist) };
}

/**
 * DOES A LEG TOUCH `line`? In metres about the line's middle: each segment of the line against the leg, touching counted,
 * and a leg ending at the line's first point (`atEnd`: a way back coming in where the way out left) let touch it there,
 * as a leg starting at its last point (`atStart`: a way back laid from the far end itself).
 */
function crossTest(line) {
  const lat0 = line.reduce((a, p) => a + p[1], 0) / line.length, kx = mPerDegLon(lat0), ky = M_PER_DEG_LAT;
  const xy = (p) => [p[0] * kx, p[1] * ky];
  const L = line.map(xy);
  const segs = [];
  for (let k = 1; k < L.length; k++) {
    const a = L[k - 1], b = L[k];
    segs.push({ a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) });
  }
  const start = L[0], last = L[L.length - 1];
  const EPS = 0.5;                                     // half a metre: the same point
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return (A, B, atEnd, atStart) => {
    const a = xy(A), b = xy(B);
    const x0 = Math.min(a[0], b[0]) - EPS, x1 = Math.max(a[0], b[0]) + EPS, y0 = Math.min(a[1], b[1]) - EPS, y1 = Math.max(a[1], b[1]) + EPS;
    for (const g of segs) {
      if (g.x1 < x0 || g.x0 > x1 || g.y1 < y0 || g.y0 > y1) continue;
      const d1 = cross(g.a, g.b, a), d2 = cross(g.a, g.b, b), d3 = cross(a, b, g.a), d4 = cross(a, b, g.b);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, glen = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) || 1;
      const s1 = d1 / glen, s2 = d2 / glen, s3 = d3 / len, s4 = d4 / len;   // signed distances, metres
      const touches = ((s1 <= EPS && s2 >= -EPS) || (s1 >= -EPS && s2 <= EPS)) && ((s3 <= EPS && s4 >= -EPS) || (s3 >= -EPS && s4 <= EPS));
      if (!touches) continue;
      // coming in where the way out left, and touching it only there: the leg's end on the line, its start off it
      if (atEnd && Math.hypot(b[0] - start[0], b[1] - start[1]) <= EPS && Math.abs(s1) > EPS && Math.abs(s2) <= EPS) continue;
      // and leaving where the way out ended (a way back laid from the far end itself): the leg's start on the line only
      if (atStart && Math.hypot(a[0] - last[0], a[1] - last[1]) <= EPS && Math.abs(s1) <= EPS && Math.abs(s2) > EPS) continue;
      return true;
    }
    return false;
  };
}

/**
 * THE HELD LINE from `spine[0]` to its last point. o: {rangeFt: [lo, hi], floorFt, depthAt, shallowAt, beside?: {distAt},
 * noCross?: [[lon, lat]...] (a line no leg may touch but at this line's own last point), viaM? (metres along the spine
 * where the line passes by the spine's own point, through it or one HELD_STEP_M out on its deeper side, nudged there
 * as anywhere: where the lines go in, between his two sweeps, "passing in front of this area"), endBrg? (radians: the last leg within the nudge limit of it, so the line goes on into the next one), endBrgSoft? (true: where no
 * last leg is, the best that comes in at all, from the same search), minLegM,
 * maxTurnDeg}. {coords, headings (true degrees), legsM, inRange (0-1), shallowestFt, lengthM} or null where no
 * line of legs that long and nudges that small stays off water shallower than the floor.
 */
export function heldLine(spine, o) {
  const g = heldGraph(spine, o);
  return g ? g.solve(o) : null;
}

/**
 * THE HELD LINE'S LEGS, LAID ONCE: every leg the line could be made of between `spine`'s stations, with what each costs
 * (as heldLine()), and `solve(so)`: the line through them at so's nudge limit (maxTurnDeg) with so's startBrg, endBrg,
 * endBrgSoft and nudgeCostPerDegM, which the legs do not depend on. So a line tried again at an eased nudge limit, or
 * coming in another way, is the search alone (12/27: each eased try had laid and costed every leg again, and laying a
 * day spent most of its time there). null where the spine is too short to lay.
 */
export function heldGraph(spine, o) {
  if (!Array.isArray(spine) || spine.length < 2) return null;
  const [lo, hi] = o.rangeFt;
  const floor = o.floorFt;
  const minLeg = o.minLegM || HELD_MIN_LEG_M;
  const stationM = HELD_STATION_M, maxLegM = o.maxLegM || HELD_MAX_LEG_M, offsets = ACROSS_OFFSETS;
  // read once: the leg search below asks these millions of times, of option objects of many shapes
  const depthAt = o.depthAt, shallowAt = o.shallowAt, beside = o.beside || null, meetAt = o.meetAt || null;
  const avoid = o.avoid || null;
  const cum = [0];
  for (let k = 1; k < spine.length; k++) cum.push(cum[k - 1] + metres(spine[k - 1], spine[k]));
  const total = cum[cum.length - 1];
  if (!(total > 1)) return null;
  const at = (m) => {
    let k = 1;
    while (k < cum.length - 1 && cum[k] < m) k++;
    const f = (m - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1]);
    return [spine[k - 1][0] + (spine[k][0] - spine[k - 1][0]) * f, spine[k - 1][1] + (spine[k][1] - spine[k - 1][1]) * f];
  };
  const a = spine[0], b = spine[spine.length - 1];
  const nS = Math.max(1, Math.round(total / stationM));
  const stM = total / nS;
  const nodes = [], byStation = [];
  // the one station between the ends the line must pass through at the spine's own point
  const iVia = o.viaM > 0 && o.viaM < total ? Math.min(nS - 1, Math.max(1, Math.round(o.viaM / stM))) : -1;
  const viaP = iVia > 0 ? at(o.viaM) : null;
  for (let i = 0; i <= nS; i++) {
    const m = stM * i, c = at(m);
    const dir = bearingOf(at(Math.max(0, m - 200)), at(Math.min(total, m + 200)));
    const list = [];
    if (i === 0 || i === nS) {
      list.push(nodes.length); nodes.push({ i, p: i === 0 ? a : b, fixed: true });
    } else if (i === iVia) {
      // the point itself, or the next point either side across the spine that is clear of the floor: "passing in front
      // of this area" (his words of where his lines go in), not a pin to thread
      list.push(nodes.length); nodes.push({ i, p: viaP, fixed: true });
      // which side is the lake: the side whose water is deeper, read out across the spine until the two differ
      let sgn = 0;
      for (let d = HELD_STEP_M; d <= HELD_ACROSS_M && !sgn; d += HELD_STEP_M) {
        const l = depthAt(move(viaP, dir - Math.PI / 2, d)), r = depthAt(move(viaP, dir + Math.PI / 2, d));
        const lv = Number.isFinite(l) ? l : -1, rv = Number.isFinite(r) ? r : -1;
        if (Math.abs(lv - rv) >= 1) sgn = rv > lv ? 1 : -1;
      }
      const side = sgn ? move(viaP, dir + (sgn * Math.PI) / 2, HELD_STEP_M) : null;
      if (side && shallowAt(side) >= floor) { list.push(nodes.length); nodes.push({ i, p: side }); }
    } else {
      for (const off of offsets) {
        const p = off ? move(c, dir + Math.PI / 2, off) : c;
        if (!(shallowAt(p) >= floor)) continue;
        list.push(nodes.length); nodes.push({ i, p });
      }
    }
    byStation.push(list);
  }
  // One leg: null where any of it is over water shallower than the floor; else the metres of it out of the range, each
  // weighed by how far out it is (HELD_OFF_FT), and of a way back, more than BESIDE_MAX_M off the way out or (given
  // `meetAt`, where the two meet) nearer it than HELD_APART_M away from there.
  const legCost = (u, v) => {
    const A = nodes[u], B = nodes[v];
    const m = metres(A.p, B.p), n = Math.max(1, Math.ceil(m / HELD_SAMPLE_M)), step = m / n;
    let out = 0;
    for (let t = 0; t <= n; t++) {
      const p = [A.p[0] + ((B.p[0] - A.p[0]) * t) / n, A.p[1] + ((B.p[1] - A.p[1]) * t) / n];
      const endPt = t === 0 || t === n;
      // the two ends of the whole line are where the caller put them (the start, a far end): their own water is theirs
      const isEnd = (t === 0 && A.fixed) || (t === n && B.fixed);
      if (!isEnd && !(shallowAt(p) >= floor)) return null;
      const w = endPt ? step / 2 : step;
      const d = depthAt(p);
      if (!(d >= lo && d <= hi)) out += w * (1 + (Number.isFinite(d) ? (d < lo ? lo - d : d - hi) : HELD_OFF_FT) / HELD_OFF_FT);
      if (beside) {
        const dd = beside.distAt(p);
        if (dd > BESIDE_MAX_M) out += w;
        else if (meetAt && dd < HELD_APART_M && metres(p, meetAt) > HELD_APART_M) out += w * (1 + (HELD_APART_M - dd) / HELD_APART_STEP_M);
      }
      // water an earlier sweep trolled today: off the range, the more the nearer (FISHED_M, 12/27)
      if (avoid) {
        const df = avoid.distAt(p);
        if (df < FISHED_M) out += w * (1 + (FISHED_M - df) / FISHED_M);
      }
    }
    return out;
  };
  // The same, where every lookup reads one cell of the same grid (onGrid()): the point's cell found once for them all,
  // the same numbers in the same order
  const G0 = depthAt && depthAt.G;
  const sameGrid = (f) => !!(f && f.G === G0 && f.cells);
  const fast = !!G0 && sameGrid(depthAt) && sameGrid(shallowAt) && (!beside || sameGrid(beside.distAt))
    && (!avoid || sameGrid(avoid.distAt));
  const legCostFast = (u, v) => {
    const A = nodes[u], B = nodes[v];
    const m = metres(A.p, B.p), n = Math.max(1, Math.ceil(m / HELD_SAMPLE_M)), step = m / n;
    const ax = A.p[0], ay = A.p[1], dx = B.p[0] - ax, dy = B.p[1] - ay;
    const gW = G0.bbox[0], gS = G0.bbox[1], gdLon = G0.dLon, gdLat = G0.dLat, gw = G0.w, gh = G0.h;
    const dArr = depthAt.cells, lowArr = shallowAt.cells;
    const bArr = beside ? beside.distAt.cells : null, aArr = avoid ? avoid.distAt.cells : null;
    let out = 0;
    for (let t = 0; t <= n; t++) {
      const x = ax + (dx * t) / n, y = ay + (dy * t) / n;
      const i = Math.floor((x - gW) / gdLon), j = Math.floor((y - gS) / gdLat);
      const c = i < 0 || j < 0 || i >= gw || j >= gh ? -1 : j * gw + i;
      const endPt = t === 0 || t === n;
      const isEnd = (t === 0 && A.fixed) || (t === n && B.fixed);
      if (!isEnd && !((c < 0 ? NaN : lowArr[c]) >= floor)) return null;
      const w = endPt ? step / 2 : step;
      const d = c < 0 ? NaN : dArr[c];
      if (!(d >= lo && d <= hi)) out += w * (1 + (Number.isFinite(d) ? (d < lo ? lo - d : d - hi) : HELD_OFF_FT) / HELD_OFF_FT);
      if (beside) {
        const dd = c < 0 ? Infinity : bArr[c];
        if (dd > BESIDE_MAX_M) out += w;
        else if (meetAt && dd < HELD_APART_M && metres([x, y], meetAt) > HELD_APART_M) out += w * (1 + (HELD_APART_M - dd) / HELD_APART_STEP_M);
      }
      if (avoid) {
        const df = c < 0 ? Infinity : aArr[c];
        if (df < FISHED_M) out += w * (1 + (FISHED_M - df) / FISHED_M);
      }
    }
    return out;
  };
  // A leg that touches `noCross` anywhere but at this line's own last point (where a way back meets the way out's start)
  const crossesIt = o.noCross && o.noCross.length > 1 ? crossTest(o.noCross) : null;
  const edges = [], into = nodes.map(() => []);
  const minSt = Math.max(1, Math.ceil(minLeg / stM - 1e-9));
  const maxSt = Math.max(minSt, Math.floor(maxLegM / stM + 1e-9));
  for (let u = 0; u < nodes.length; u++) {
    const iu = nodes[u].i;
    // a point no leg comes to from the start (every leg into it starts at an earlier station, all laid by now) is on no
    // line: the legs out of it are not laid or costed (12/27, the same line sooner where the water is cut off)
    if (iu > 0 && !into[u].length) continue;
    for (let j = iu + 1; j <= nS; j++) {
      const dSt = j - iu;
      if (dSt > maxSt) break;
      if (iVia > 0 && iu < iVia && j > iVia) break;              // no leg passes the via point by
      if (dSt < minSt && j !== nS && j !== iVia) continue;
      for (const v of byStation[j]) {
        if (crossesIt && crossesIt(nodes[u].p, nodes[v].p, j === nS, iu === 0)) continue;
        const c = fast ? legCostFast(u, v) : legCost(u, v);
        if (c == null) continue;
        into[v].push(edges.length);
        edges.push({ u, v, c, brg: bearingOf(nodes[u].p, nodes[v].p) });
      }
    }
  }
  const order = edges.map((_, e) => e).sort((x, y) => nodes[edges[x].u].i - nodes[edges[y].u].i);
  const maxIn = into.reduce((a, l) => Math.max(a, l.length), 0);
  const inBest = new Float64Array(maxIn), inBrg = new Float64Array(maxIn), inIdx = new Int32Array(maxIn);
  // The least out of the range with no nudge over the limit, each nudge costing HELD_NUDGE_COST_PER_DEG_M a degree of it.
  const solve = (so) => {
    const maxTurn = ((so.maxTurnDeg || HELD_MAX_TURN_DEG) * Math.PI) / 180;
    const perDeg = so.nudgeCostPerDegM != null ? so.nudgeCostPerDegM : HELD_NUDGE_COST_PER_DEG_M;
    const best = new Float64Array(edges.length).fill(Infinity), from = new Int32Array(edges.length).fill(-1);
    // the legs into a point that can be reached, read once for all the legs out of it (every leg in starts at an earlier
    // station, so all are settled by then), in the same order: the same line, without asking each leg in again each time
    let cu = -1, nIn = 0;
    for (const e of order) {
      const E = edges[e];
      if (nodes[E.u].i === 0) {
        if (so.startBrg != null && angDiff(E.brg, so.startBrg) > maxTurn) continue;   // goes on from the turn, a nudge at most
        best[e] = E.c;
        continue;
      }
      if (E.u !== cu) {
        cu = E.u; nIn = 0;
        for (const f of into[cu]) {
          if (!(best[f] < Infinity)) continue;
          inBest[nIn] = best[f]; inBrg[nIn] = edges[f].brg; inIdx[nIn] = f; nIn++;
        }
      }
      for (let q = 0; q < nIn; q++) {
        const dA = angDiff(inBrg[q], E.brg);
        if (dA > maxTurn) continue;
        const v = inBest[q] + E.c + (perDeg * dA * 180) / Math.PI;
        if (v < best[e]) { best[e] = v; from[e] = inIdx[q]; }
      }
    }
    const endOf = (brg) => {
      let end = -1;
      for (const e of into[byStation[nS][0]]) {
        if (brg != null && angDiff(edges[e].brg, brg) > maxTurn) continue;
        if (best[e] < Infinity && (end < 0 || best[e] < best[end])) end = e;
      }
      return end;
    };
    // where none comes in within the nudge limit of endBrg and the caller said so (endBrgSoft), the best that comes in at all:
    // the same search, not a second one
    let end = endOf(so.endBrg);
    if (end < 0 && so.endBrg != null && so.endBrgSoft) end = endOf(null);
    if (end < 0) return null;
    const chain = [];
    for (let e = end; e >= 0; e = from[e]) chain.push(e);
    chain.reverse();
    // the line's points, one leg where it goes straight on (a fine grid lays a long leg in pieces)
    const pts = [nodes[edges[chain[0]].u], ...chain.map((e) => nodes[edges[e].v])];
    const kept = [pts[0]];
    for (let k = 1; k < pts.length - 1; k++) {
      const prev = kept[kept.length - 1], cur = pts[k], next = pts[k + 1];
      if (!cur.fixed && angDiff(bearingOf(prev.p, cur.p), bearingOf(cur.p, next.p)) < (0.5 * Math.PI) / 180) continue;
      kept.push(cur);
    }
    kept.push(pts[pts.length - 1]);
    return lineOf(kept.map((q) => q.p), o);
  };
  return { solve };
}

/** A line of points as a held line: {coords, lengthM, headings (true degrees), legsM, inRange, shallowestFt}. */
export function lineOf(coords, o) {
  const legsM = [], headings = [];
  let lengthM = 0;
  for (let k = 1; k < coords.length; k++) {
    const m = metres(coords[k - 1], coords[k]);
    lengthM += m;
    legsM.push(Math.round(m));
    headings.push(Math.round(((bearingOf(coords[k - 1], coords[k]) * 180) / Math.PI + 360) % 360));
  }
  const r = rangeAlong(coords, o);
  return { coords, lengthM: Math.round(lengthM), headings, legsM, inRange: r.inRange, shallowestFt: r.shallowestFt };
}

/**
 * THE TURN MADE SOONER, where none of his can be made at the far end itself (12/2: his southern spot on Wateree is on the
 * edge of the bank, the way out came to it heading for the shallows, and the plan turned there in its own length with the
 * way back on top of the way out). Back along the way out `h`, every `stepM` and no more than `maxM` (his own turn's
 * width): the first place a far-end turn holds (farTurns(), with `turnO`) and `accept(line, turns)` takes it (the caller
 * lays the way back from there), asking `accept` at most `tries` times. {line (the way out cut there, measured with `lineO`), turns, shortM (how far short of the
 * far end), took (what accept returned)} or null.
 */
export function turnSooner(h, turnO, lineO, o = {}) {
  const maxM = o.maxM || ACROSS_M, stepM = o.stepM || HELD_SAMPLE_M, accept = o.accept || (() => true);
  let tries = o.tries || Infinity;
  const c = (h && h.coords) || [];
  let behind = 0;
  for (let k = c.length - 1; k > 0; k--) {
    const A = c[k - 1], B = c[k], seg = metres(A, B), brg = bearingOf(A, B);
    for (let m = stepM - (behind % stepM); m < seg - 1e-6; m += stepM) {
      if (behind + m > maxM + 1e-6) return null;
      const f = (seg - m) / seg, Q = [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
      const turns = farTurns(Q, brg, turnO);
      if (!turns.length) continue;
      const line = lineOf([...c.slice(0, k), Q], lineO);
      const took = accept(line, turns);
      if (took) return { line, turns, shortM: Math.round(behind + m), took };
      if (--tries <= 0) return null;
    }
    behind += seg;
    if (behind > maxM) return null;
  }
  return null;
}

/** How much of a line is over the range, and the shallowest water under it, read every HELD_SAMPLE_M. */
export function rangeAlong(coords, o) {
  const [lo, hi] = o.rangeFt;
  let inR = 0, tot = 0, min = Infinity;
  for (let k = 1; k < coords.length; k++) {
    const a = coords[k - 1], b = coords[k], m = metres(a, b), n = Math.max(1, Math.ceil(m / HELD_SAMPLE_M));
    for (let t = 0; t < n; t++) {
      const p = [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n];
      const d = o.depthAt(p);
      tot += m / n;
      if (d >= lo && d <= hi) inR += m / n;
      if (d < min) min = d;
    }
  }
  return { inRange: tot ? inR / tot : 0, shallowestFt: Number.isFinite(min) ? min : null };
}

/** The nudge limit and shortest leg, his first and then eased, in the order a held line is tried at them. */
export function heldEaseSteps(o = {}) {
  return [[o.maxTurnDeg || HELD_MAX_TURN_DEG, o.minLegM], [45, o.minLegM], [60, o.minLegM]];
}

/**
 * A HELD LINE WITH THE NUDGE LIMIT EASED where none fits at his own: 30, then 45, then 60 degrees. A line that needs more than that is not a held line, and the caller lays the day the old way there.
 */
export function heldLineEased(spine, o) {
  // the legs laid once for each shortest leg the steps use (heldGraph()), the search alone at each nudge limit
  const graphs = new Map();
  for (const [deg, minLegM] of heldEaseSteps(o)) {
    if (!graphs.has(minLegM)) graphs.set(minLegM, heldGraph(spine, { ...o, minLegM }));
    const g = graphs.get(minLegM);
    const r = g ? g.solve({ ...o, maxTurnDeg: deg, minLegM }) : null;
    if (r) return { ...r, maxTurnDeg: deg };
  }
  return null;
}

/**
 * THE FAR END'S TURN, HIS WIDTH: a half circle from the way out's end `F` (heading `brg`), TURNAROUND_M across (his
 * usual turnaround, 61 m, since 12/2; 153 m before), wider only where the water will not hold it (turnaroundsTried() in
 * plan-turns.js, to ACROSS_M), never over water shallower than the floor. Of the two sides, the one ending in the range, then nearer its middle. The way
 * back starts where it ends, and may come in beside the way out from there: laid as its own points, the turn is not
 * cut back along two lines that run together (wideTurnsOnLegs() would). {arc (points after F), at (its end), acrossM}
 * or null.
 */
export function farTurn(F, brg, o) {
  return farTurns(F, brg, o)[0] || null;
}

/**
 * Every far-end turn that holds, best first: his usual width first, then wider, and at one width the side ending in the
 * range, then nearer its middle. The caller takes the first the way back can be laid from (a turn that ends in the mouth of a cove the way
 * back cannot leave is no turn).
 */
export function farTurns(F, brg, o) {
  const [lo, hi] = o.rangeFt, mid = (lo + hi) / 2;
  const holds = (a, b) => {
    const n = Math.max(1, Math.ceil(metres(a, b) / HELD_SAMPLE_M));
    for (let t = 1; t <= n; t++) if (!(o.shallowAt([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]) >= o.floorFt)) return false;
    return true;
  };
  const all = [];
  for (const w of turnaroundsTried()) {
    const r = w / 2, sides = [];
    for (const s of [1, -1]) {
      const C = move(F, brg + (s * Math.PI) / 2, r);
      // every 5 m round (mine: drawn as 15 m chords, his 61 m turn read as a 44 m one wherever three chords fell in 30 m)
      const n = Math.max(12, Math.ceil((Math.PI * r) / 5));
      const arc = [];
      let ok = true;
      for (let k = 1; k <= n && ok; k++) {
        const pt = move(C, brg - (s * Math.PI) / 2 + (s * Math.PI * k) / n, r);
        ok = holds(k > 1 ? arc[k - 2] : F, pt);
        arc.push(pt);
      }
      if (!ok) continue;
      const at = arc[arc.length - 1], d = o.depthAt(at);
      sides.push({ arc, at, acrossM: Math.round(w), inR: d >= lo && d <= hi ? 0 : 1, off: Math.abs(d - mid) });
    }
    sides.sort((a, b) => a.inR - b.inR || a.off - b.off);
    for (const t of sides) all.push({ arc: t.arc, at: t.at, acrossM: t.acrossM });
  }
  return all;
}
