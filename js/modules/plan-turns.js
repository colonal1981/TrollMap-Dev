/**
 * plan-turns.js -- EVERY TURN WITH THE LINES OUT IS A WIDE ONE.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-28, on the 11/30 Wateree plan once the steering box could follow it: "180 degree turns are a lost or
 * tangled bait... the only time i would turn that sharp is if the rods are reeled in and i really dont do that unless i
 * already had them in from fighting a fish or something then i will do a u-turn but otherwise big wide turns always".
 * That plan's laps met themselves at a point at each end: fourteen turns of 120-180 degrees in the day, which the box,
 * following the line, would make about 15 m across.
 *
 * So the line is turned the way he turns: wherever it bends more than FROM_DEG, the bend is cut back along the line on
 * both sides and joined with a smooth curve that never turns tighter than half ACROSS_M, over water no shallower than
 * the floor the caller gives for it (the shallow edge of his Contour alarm on a lap). Where the water will not hold a
 * turn that wide, a narrower one, down to half MIN_ACROSS_M; where it will not hold even that, the bend is left as it is
 * and said, so the plan can tell him to have the lines in there.
 *
 * The widths are his, from his own unit's tracks (HOW_HE_TROLLS_FROM_HIS_OWN_TRACKS_2026-10-05.md):
 *   - ACROSS_M 153: the median width of his 14 turnarounds while trolling within 300 m of his Clearwater spot on 6/20.
 *     (On open water his median was about 250 m: 40 of his 64 turnarounds were more than 150 m across.)
 *   - MIN_ACROSS_M 60: under this the tracks called a turnaround tight, and 12 of the 15 tight ones on the Clearwater
 *     days were at the spot, most of them with a stop -- landing a fish, the lines in.
 * FROM_DEG is mine: the box rounds a smaller bend itself at the speed it is going (route.h), about 2 m in from the line.
 *
 * Pure: no DOM, no fetch.
 */

export const ACROSS_M = 153;
export const MIN_ACROSS_M = 60;
/**
 * HIS USUAL TURNAROUND: a far end's turn, and Turn here on the water, are tried at this first and wider only where the
 * water will not hold it, up to ACROSS_M (turnaroundsTried()). The middle of the 36 turnarounds he made in one go
 * (heading reversed within 300 m of travel, at trolling speed, no stop) on Wateree, 5/16-11/30, counted 12/2; 44 more
 * were slow swings along the bank over 300-500 m of travel, a median 183 m across, which is where 153 m came from.
 * Ryan, shown his turns against the 153 m the app was laying at a far end: "153m is really wide", and of 60 m: "that
 * sounds fairly gentle... i guess we will have to try it and find out... if it ends up being too tight we can adjust
 * it after the next trip". The bends inside a line and the joins between legs (roundTurns()) still try ACROSS_M first.
 */
export const TURNAROUND_M = 61;
/** A turnaround's widths, his usual first and wider only where it will not hold: 61, 79, 101, 122 and 153 m. */
export function turnaroundsTried() {
  const out = [];
  for (const w of [TURNAROUND_M, 1.3 * TURNAROUND_M, 1.65 * TURNAROUND_M, 2 * TURNAROUND_M, ACROSS_M]) {
    const r = Math.round(w * 10) / 10;
    if (r >= MIN_ACROSS_M && r <= ACROSS_M && !out.includes(r)) out.push(r);
  }
  return out;
}
export const FROM_DEG = 30;
/** How far back along the line a turn may start, either side of the bend. */
export const MAX_CUT_M = 900;
/**
 * A turn is not started more than this far back from the bend while a narrower one (down to MIN_ACROSS_M) fits
 * nearer it. Mine: where the two lines of a lap run close together for a long way to their meeting point (a narrow
 * arm), his full width would cut most of that arm off the lap.
 */
export const KEEP_LINE_M = 400;
/** A gap this short between two legs run one into the other is not steered: the first leg ends at the next one's start. */
const JOG_M = 15;
/** The curve's points, this far apart: the box steers 20 m ahead on its line and holds 300 points a route. */
const CURVE_STEP_M = 15;
/** The water under a curve is read this often. */
const WATER_STEP_M = 8;
const RADII_TRIED = (across, minAcross) => {
  const out = [];
  for (const w of [across, 0.8 * across, 0.65 * across, 0.5 * across, minAcross]) if (w >= minAcross && !out.includes(w)) out.push(w);
  return out.map((w) => w / 2);
};

const M_PER_DEG_LAT = 110540.0;
const mPerDegLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);

/** A local flat frame round `origin` ([lon, lat]): metres east and north, and back. */
function frame(origin) {
  const kx = mPerDegLon(origin[1]);
  return {
    xy: (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG_LAT],
    ll: (q) => [origin[0] + q[0] / kx, origin[1] + q[1] / M_PER_DEG_LAT],
  };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const headingOf = (a) => Math.atan2(a[0], a[1]);
const wrapPi = (x) => { while (x > Math.PI) x -= 2 * Math.PI; while (x < -Math.PI) x += 2 * Math.PI; return x; };

/** A polyline in the flat frame, walked by distance. */
function walker(P) {
  const s = [0];
  for (let i = 1; i < P.length; i++) s.push(s[i - 1] + len(sub(P[i], P[i - 1])));
  const total = s[s.length - 1];
  // The segment holding distance d: the one ending at or after it (`after` for a point exactly on a vertex: the next).
  const segAt = (d, after) => {
    let lo = 0, hi = P.length - 2;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (after ? s[m + 1] <= d : s[m + 1] < d) lo = m + 1; else hi = m;
    }
    return lo;
  };
  const at = (d, after = false) => {
    const i = segAt(Math.max(0, Math.min(total, d)), after);
    const L = s[i + 1] - s[i] || 1;
    const t = (d - s[i]) / L;
    return { p: add(P[i], mul(sub(P[i + 1], P[i]), Math.max(0, Math.min(1, t)))), tan: unit(sub(P[i + 1], P[i])), i };
  };
  return { s, total, at };
}

function bezier(p0, c1, c2, p3, t) {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1]];
}

/** The curve's points about every `step` metres, ends included. */
function sampleBezier(p0, c1, c2, p3, step) {
  const fine = [];
  for (let k = 0; k <= 200; k++) fine.push(bezier(p0, c1, c2, p3, k / 200));
  const out = [fine[0]];
  let acc = 0;
  for (let k = 1; k < fine.length; k++) {
    acc += len(sub(fine[k], fine[k - 1]));
    if (acc >= step) { out.push(fine[k]); acc = 0; }
  }
  if (len(sub(out[out.length - 1], fine[fine.length - 1])) > 0.5) out.push(fine[fine.length - 1]);
  else out[out.length - 1] = fine[fine.length - 1];
  return { pts: out, fine };
}

/**
 * A quick lower look at a curve before it is drawn: the tightest radius of the cubic itself (from its own first and
 * second derivatives at 64 places), and never more than its length over the angle it turns through. Used only to pass
 * over a curve that is nowhere near wide enough (tightest() decides); it reads tighter than tightest(), which takes
 * each radius over 8 m of the curve. It stops as soon as the curve is tighter than `thr`.
 */
function roughRadius(p0, c1, c2, p3, turn, thr = 0) {
  const d0x = c1[0] - p0[0], d0y = c1[1] - p0[1], d1x = c2[0] - c1[0], d1y = c2[1] - c1[1], d2x = p3[0] - c2[0], d2y = p3[1] - c2[1];
  const e0x = d1x - d0x, e0y = d1y - d0y, e1x = d2x - d1x, e1y = d2y - d1y;
  let r = Infinity, total = 0, lx = p0[0], ly = p0[1];
  const N = 32;
  for (let k = 0; k <= N; k++) {
    const t = k / N, u = 1 - t;
    const vx = 3 * (u * u * d0x + 2 * u * t * d1x + t * t * d2x), vy = 3 * (u * u * d0y + 2 * u * t * d1y + t * t * d2y);
    const wx = 6 * (u * e0x + t * e1x), wy = 6 * (u * e0y + t * e1y);
    const sp2 = vx * vx + vy * vy, cr = Math.abs(vx * wy - vy * wx);
    if (cr > 1e-12) {
      const rr = (sp2 * Math.sqrt(sp2)) / cr;
      if (rr < r) { r = rr; if (r < thr) return r; }
    }
    if (k) {
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      const x = a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0], y = a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1];
      total += Math.hypot(x - lx, y - ly); lx = x; ly = y;
    }
  }
  if (turn > 1e-3) r = Math.min(r, total / turn);
  return r;
}

/**
 * The tightest radius along a curve: from points about 1 m apart, each radius from three points 4 m apart, and never
 * more than the curve's length over the angle it turns through (a short curve's radius is that, whatever its points say).
 */
function tightest(fine, tanA, tanB) {
  const even = [fine[0]];
  let acc = 0, total = 0;
  for (let k = 1; k < fine.length; k++) {
    const seg = len(sub(fine[k], fine[k - 1]));
    total += seg;
    const n = Math.max(1, Math.round(seg));
    for (let q = 1; q <= n; q++) {
      acc += seg / n;
      if (acc >= 1) { even.push(add(fine[k - 1], mul(sub(fine[k], fine[k - 1]), q / n))); acc = 0; }
    }
  }
  let r = Infinity;
  for (let k = 4; k + 4 < even.length; k++) {
    const a = even[k - 4], b = even[k], c = even[k + 4];
    const ab = len(sub(b, a)), bc = len(sub(c, b)), ca = len(sub(a, c));
    const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (cross < 1e-9) continue;
    r = Math.min(r, (ab * bc * ca) / (2 * cross));
  }
  if (tanA && tanB) {
    const turn = Math.abs(wrapPi(headingOf(tanB) - headingOf(tanA)));
    if (turn > 1e-3) r = Math.min(r, total / turn);
  }
  return r;
}

/**
 * The bends in a line that want a wide turn: where its heading changes by more than `fromDeg` within 50 m of travel,
 * or at one corner. Each is the vertex in the middle of that change, with the change in degrees (signed: + to the
 * right).
 *
 * THE CORNER ON ITS OWN, because a jog is two bends that undo each other: on the Island lake's Option 1, west, 35 m
 * south-west, west again. The first was turned, its curve ended where the second began, and that one measured under
 * 30 degrees over its 50 m (25 m of it on the curve) and was left: a 45-degree corner where a turn ended. The Wateree
 * loop day of 11/30 had one of 37 degrees, and the 11/30 area day one of 41.
 */
function bendsOf(P, W, fromDeg) {
  const out = [];
  for (let i = 1; i + 1 < P.length; i++) {
    const d = W.s[i];
    const before = W.at(Math.max(0, d - 25)), after = W.at(Math.min(W.total, d + 25), true);
    const a = wrapPi(headingOf(after.tan) - headingOf(before.tan));
    const here = wrapPi(headingOf(sub(P[i + 1], P[i])) - headingOf(sub(P[i], P[i - 1])));
    const deg = Math.abs(a) >= Math.abs(here) ? a : here;
    if (Math.abs(deg) * 180 / Math.PI >= fromDeg && Math.abs(here) > 1e-3) out.push({ i, d, deg: deg * 180 / Math.PI, here: Math.abs(here) });
  }
  // The sharpest corner of each run of bends goes first; the others are usually inside its turn.
  return out.sort((x, y) => y.here - x.here);
}

/**
 * ONE LINE'S TURNS MADE WIDE.
 *
 * @param {number[][]} coords      [[lon, lat], ...]
 * @param {object} o
 * @param {(pt:number[], d:number) => boolean} o.waterOk  whether a turn may pass over pt ([lon, lat]); `d` is how far
 *                                 along the ORIGINAL line the bend is, so the caller can give each bend its own floor
 * @param {number} [o.acrossM]     the turn's width wanted (ACROSS_M)
 * @param {number} [o.minAcrossM]  the narrowest turn allowed (MIN_ACROSS_M)
 * @param {number} [o.fromDeg]     a bend sharper than this is turned (FROM_DEG)
 * @param {number} [o.maxCutM]     how far back either side of the bend a turn may start (MAX_CUT_M)
 * @returns {{coords:number[][], turns:object[], linesIn:object[], map:(d:number)=>number}}
 *   `turns`: each turn made, {at, deg, acrossM, fromM, toM} (fromM/toM along the original line);
 *   `linesIn`: each bend no turn fitted, {at, deg, d}; `map(d)`: where a distance along the original line lands on the
 *   new one -- a point inside a turn lands at the turn's END, so a leg that started inside a turn starts after it.
 */
function roundOnce(pts, o, prev = []) {
  const { across, minAcross, fromDeg, maxCut, waterOk } = o;
  const keep = o.keep || [];
  const F = frame(pts[0]);
  const P = pts.map(F.xy);
  const W = walker(P);
  const cuts = [];        // {a, b, curve: [xy...]} along this line, not overlapping
  const turns = [], linesIn = [];
  const free = (a, b) => a >= 0 && b <= W.total && cuts.every((c) => b <= c.a || a >= c.b) && keep.every((c) => b <= c.a || a >= c.b);
  for (const bend of bendsOf(P, W, fromDeg)) {
    if (cuts.some((c) => bend.d >= c.a && bend.d <= c.b)) continue;           // already inside a turn made
    if (keep.some((c) => bend.d >= c.a && bend.d <= c.b)) continue;           // a turn laid as his already (`o.keep`)
    if (prev.some((c) => bend.d > c.a + 1 && bend.d < c.b - 1)) continue;     // a turn an earlier pass made
    const bendAt = F.ll(P[bend.i]);
    // For each width, the turn that starts nearest the bend; then the widest whose start is within KEEP_LINE_M of it,
    // or failing that, whichever starts nearest (a narrower turn keeps more of the line where the lines run close).
    const found = [];
    for (const R of RADII_TRIED(across, minAcross)) {
      let made = null;
      for (let a = 10; a <= maxCut && !made; a += a < 100 ? 5 : a < 400 ? 10 : 20) {
        for (const ratio of [1, 0.75, 1.33, 0.5, 2]) {
          const aIn = ratio < 1 ? a * ratio : a, aOut = ratio > 1 ? a * ratio : a;
          const da = bend.d - aIn, db = bend.d + aOut;
          if (!free(da, db)) continue;
          const A = W.at(da), B = W.at(db, true);
          const chord = len(sub(B.p, A.p));
          if (chord < 2) continue;
          let best = null;
          const turn = Math.abs(wrapPi(headingOf(B.tan) - headingOf(A.tan)));
          for (const k of [0.15, 0.25, 0.35, 0.5, 0.67, 0.85, 1.1]) {
            const h = chord * k;
            const c1 = add(A.p, mul(A.tan, h)), c2 = sub(B.p, mul(B.tan, h));
            if (roughRadius(A.p, c1, c2, B.p, turn, 0.76 * R) < 0.76 * R) continue;    // nowhere near: not drawn
            // Over water it may pass: read about every WATER_STEP_M along it (first: it is quicker than drawing it).
            const roughM = (chord + len(sub(c1, A.p)) + len(sub(c2, c1)) + len(sub(B.p, c2))) / 2;
            const nW = Math.max(8, Math.ceil(roughM / WATER_STEP_M));
            let ok = true;
            for (let q = 1; q <= nW && ok; q++) ok = waterOk(F.ll(bezier(A.p, c1, c2, B.p, q / nW)), bendAt);
            if (!ok) continue;
            const { pts: cp, fine } = sampleBezier(A.p, c1, c2, B.p, CURVE_STEP_M);
            const r = tightest(fine, A.tan, B.tan);
            if (r < 0.95 * R || (best && r <= best.r)) continue;
            best = { r, cp };
          }
          if (best) { made = { a: da, b: db, curve: best.cp, R, back: Math.max(aIn, aOut) }; break; }
        }
      }
      if (made) {
        found.push(made);
        if (made.back <= KEEP_LINE_M) break;
      }
    }
    const made = found.find((f) => f.back <= KEEP_LINE_M) || found.sort((x, y) => x.back - y.back)[0] || null;
    if (made) {
      cuts.push(made);
      turns.push({ at: bendAt, deg: Math.round(bend.deg), acrossM: Math.round(2 * made.R), a: made.a, b: made.b });
    } else {
      linesIn.push({ at: bendAt, deg: Math.round(bend.deg), d: bend.d });
    }
  }
  cuts.sort((x, y) => x.a - y.a);
  // The new line: the original between turns, each turn's curve in its place.
  const outXY = [], outD = [];   // outD: the old distance each new point stands for
  let d = 0;
  const pushOrig = (from, to) => {
    if (!outXY.length) { outXY.push(W.at(from).p); outD.push(from); }
    for (let i = 0; i < P.length; i++) if (W.s[i] > from + 1e-6 && W.s[i] < to - 1e-6) { outXY.push(P[i]); outD.push(W.s[i]); }
    outXY.push(W.at(to, true).p); outD.push(to);
  };
  for (const c of cuts) {
    pushOrig(d, c.a);
    for (let k = 1; k < c.curve.length; k++) { outXY.push(c.curve[k]); outD.push(k === c.curve.length - 1 ? c.b : c.b - 1e-3); }
    d = c.b;
  }
  pushOrig(d, W.total);
  const newS = [0];
  for (let k = 1; k < outXY.length; k++) newS.push(newS[k - 1] + len(sub(outXY[k], outXY[k - 1])));
  // where an old distance lands on the new line; a point inside a turn lands at the turn's END
  const map = (x) => {
    const inside = cuts.find((c) => x > c.a && x < c.b);
    const target = inside ? inside.b : x;
    for (let k = 0; k < outD.length; k++) if (outD[k] >= target - 1e-6) {
      if (k === 0 || outD[k] <= target + 1e-6) return newS[k];
      const t = (target - outD[k - 1]) / ((outD[k] - outD[k - 1]) || 1);
      return newS[k - 1] + t * (newS[k] - newS[k - 1]);
    }
    return newS[newS.length - 1];
  };
  return { coords: outXY.map(F.ll), turns, linesIn, map };
}

/**
 * ONE LINE'S TURNS MADE WIDE.
 *
 * @param {number[][]} coords      [[lon, lat], ...]
 * @param {object} o
 * @param {(pt:number[], bendAt:number[]) => boolean} o.waterOk  whether the turn at the bend `bendAt` may pass over
 *                                 `pt` (both [lon, lat]), so the caller can give each bend its own floor
 * @param {number} [o.acrossM]     the turn's width wanted (ACROSS_M)
 * @param {number} [o.minAcrossM]  the narrowest turn allowed (MIN_ACROSS_M)
 * @param {number} [o.fromDeg]     a bend sharper than this is turned (FROM_DEG)
 * @param {number} [o.maxCutM]     how far back either side of the bend a turn may start (MAX_CUT_M)
 * @param {object[]} [o.keep]      [{a, b}] metres along the line already turned his way, left as they are
 * @returns {{coords:number[][], turns:object[], linesIn:object[], map:(d:number)=>number}}
 *   `turns`: each turn made, {at, deg, acrossM, fromM, toM} (fromM/toM along the NEW line);
 *   `linesIn`: each bend no turn fitted, {at, deg}; `map(d)`: where a distance along the original line lands on the
 *   new one -- a point inside a turn lands at the turn's END, so a leg that started inside a turn starts after it.
 * Bends next to a turn already made are tried again on the new line (up to three more passes), so two bends close
 * together end up one turn.
 */
export function roundTurns(coords, o = {}) {
  const pts = (coords || []).filter((c, k, a) => k === 0 || Math.hypot(c[0] - a[k - 1][0], c[1] - a[k - 1][1]) > 1e-9);
  if (pts.length < 3) return { coords: pts.slice(), turns: [], linesIn: [], map: (d) => d, vertexS: pts.map(() => 0) };
  const vertexS = walker(pts.map(frame(pts[0]).xy)).s;
  const opt = {
    across: o.acrossM || ACROSS_M, minAcross: o.minAcrossM || MIN_ACROSS_M,
    fromDeg: o.fromDeg != null ? o.fromDeg : FROM_DEG, maxCut: o.maxCutM || MAX_CUT_M,
    waterOk: o.waterOk || (() => true),
    // stretches already turned his way (a far end's half circle, plan-held.js farTurns()): left as they are
    keep: (o.keep || []).filter((c) => c && c.b > c.a).map((c) => ({ a: c.a, b: c.b })),
  };
  let cur = pts;
  const maps = [];
  let turns = [];          // {at, deg, acrossM, a, b}, a/b along the current line
  let linesIn = [];
  for (let pass = 0; pass < 4; pass++) {
    const r = roundOnce(cur, opt, turns);
    // earlier turns carried onto this pass's line (a point inside a new turn lands at its end), then merged where a
    // new turn took in part of an old one
    // (one a newer turn took in whole lands on a single point: it is gone, not a turn of its own)
    const all = [...turns, ...r.turns].map((t) => ({ ...t, a: r.map(t.a), b: r.map(t.b) })).filter((t) => t.b - t.a >= 2)
      .sort((x, y) => x.a - y.a);
    turns = [];
    for (const t of all) {
      const last = turns[turns.length - 1];
      if (last && t.a < last.b - 1) {
        last.b = Math.max(last.b, t.b);
        last.acrossM = Math.min(last.acrossM, t.acrossM);
        if (Math.abs(t.deg) > Math.abs(last.deg)) { last.deg = t.deg; last.at = t.at; }
      } else turns.push({ ...t });
    }
    maps.push(r.map);
    opt.keep = opt.keep.map((c) => ({ a: r.map(c.a), b: r.map(c.b) }));
    linesIn = r.linesIn;
    cur = r.coords;
    if (!r.turns.length) break;
  }
  const map = (d) => maps.reduce((x, m) => m(x), d);
  return {
    coords: cur,
    turns: turns.map((t) => ({ at: t.at, deg: t.deg, acrossM: t.acrossM, fromM: Math.round(t.a), toM: Math.round(t.b) })),
    linesIn: linesIn.map((t) => ({ at: t.at, deg: t.deg, atM: Math.round(t.d) })),
    map, vertexS,
  };
}

/**
 * A LAP GONE ROUND AGAIN: a closed lap with every turn wide, the one where it closes on itself too, starting and
 * ending `startAtM` along it (somewhere straight: the box joins it and leaves it there). `ring` is the lap's points,
 * the last at or near the first. Ryan, 2026-11-28, choosing what the box does at a lap's end: carry on into the next
 * lap, and to stay on a lap that is producing, a tap sends it closed into itself with a wide turn.
 *
 * @param {number[][]} ring   [[lon, lat], ...]
 * @param {object} o          as roundTurns() takes (waterOk, acrossM ...), and `startAtM` (default: half way round)
 * @returns {{coords:number[][], turns:object[], linesIn:object[]}}  closed: the first point is the last
 */
export function wideRing(ring, o = {}) {
  let pts = (ring || []).filter((c, k, a) => k === 0 || Math.hypot(c[0] - a[k - 1][0], c[1] - a[k - 1][1]) > 1e-9);
  if (pts.length > 2 && metres(pts[0], pts[pts.length - 1]) < 1) pts = pts.slice(0, -1);
  if (pts.length < 3) return { coords: pts.slice(), turns: [], linesIn: [] };
  const closed = [...pts, pts[0]];
  const F = frame(closed[0]);
  const W = walker(closed.map(F.xy));
  const at = (((o.startAtM != null ? o.startAtM : W.total / 2) % W.total) + W.total) % W.total;
  const start = F.ll(W.at(at).p);
  // the ring opened at `at`: on round from there to its end, then from its start back to there
  const poly = [start];
  for (let i = 0; i < closed.length; i++) if (W.s[i] > at + 1e-6) poly.push(closed[i]);
  for (let i = 1; i < closed.length; i++) if (W.s[i] < at - 1e-6) poly.push(closed[i]);
  poly.push(start);
  const r = roundTurns(poly, o);
  return { coords: r.coords, turns: r.turns, linesIn: r.linesIn };
}

/**
 * WHERE A LAP AS LAID AND ITS RING RUN TOGETHER: the point of the lap within `tolM` of the ring nearest `frac` of the
 * way along the lap, looked for first between `fromFrac` and `toFrac` (the way home, clear of the turns at its ends)
 * and then anywhere. Null where they never meet. The box joins the ring there and leaves it there.
 */
export function sharedPoint(lap, ring, { frac = 0.75, fromFrac = 0.55, toFrac = 0.9, tolM = 3, stepM = 10 } = {}) {
  if (!(lap && lap.length > 1 && ring && ring.length > 1)) return null;
  const F = frame(lap[0]);
  const P = lap.map(F.xy), R = ring.map(F.xy);
  const W = walker(P);
  const near = (q) => {
    let best = Infinity;
    for (let j = 1; j < R.length; j++) {
      const a = R[j - 1], b = R[j], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy));
    }
    return best;
  };
  const pick = (lo, hi) => {
    let got = null, gotOff = Infinity;
    for (let d = lo * W.total; d <= hi * W.total; d += stepM) {
      const q = W.at(d).p;
      if (near(q) <= tolM && Math.abs(d - frac * W.total) < gotOff) { gotOff = Math.abs(d - frac * W.total); got = F.ll(q); }
    }
    return got;
  };
  return pick(fromFrac, toFrac) || pick(0, 1);
}

/** A closed ring started again at the point on it nearest `pt` (that point first and last). */
export function ringStartingAt(ring, pt) {
  if (!(ring && ring.length > 2 && pt)) return ring;
  const F = frame(pt);
  const R = ring.map(F.xy);
  let bj = 1, bt = 0, bd = Infinity;
  for (let j = 1; j < R.length; j++) {
    const a = R[j - 1], b = R[j], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, (-a[0] * dx - a[1] * dy) / L2)) : 0;
    const d = Math.hypot(a[0] + t * dx, a[1] + t * dy);
    if (d < bd) { bd = d; bj = j; bt = t; }
  }
  const a = R[bj - 1], b = R[bj];
  const q = F.ll([a[0] + bt * (b[0] - a[0]), a[1] + bt * (b[1] - a[1])]);
  const body = ring.slice(0, -1);                     // the ring without its closing point
  const after = body.slice(bj), before = body.slice(0, bj);
  const out = [q, ...after, ...before, q];
  return out.filter((c, k, arr) => k === 0 || Math.hypot(c[0] - arr[k - 1][0], c[1] - arr[k - 1][1]) > 1e-9);
}

/** A line cut at distances along it (metres, ascending): the pieces, each sharing its end with the next one's start. */
export function cutAt(coords, at) {
  const F = frame(coords[0]);
  const P = coords.map(F.xy);
  const W = walker(P);
  const out = [];
  let from = 0;
  for (const x of [...at, W.total]) {
    const to = Math.max(from, Math.min(W.total, x));
    const piece = [F.ll(W.at(from).p)];
    for (let i = 0; i < P.length; i++) if (W.s[i] > from + 1e-6 && W.s[i] < to - 1e-6) piece.push(coords[i]);
    piece.push(F.ll(W.at(to, true).p));
    out.push(piece);
    from = to;
  }
  return out;
}

/**
 * The shallowest water along a line, read every `stepM` metres (points with no water reading are passed over), or
 * null where none is read. `depthAt(pt)` is the water today at a point, ft.
 */
export function shallowestAlong(coords, depthAt, stepM = 10) {
  let low = Infinity;
  const c = coords || [];
  for (let i = 0; i < c.length; i++) {
    const a = c[Math.max(0, i - 1)], b = c[i];
    const n = i ? Math.max(1, Math.ceil(metres(a, b) / stepM)) : 1;
    for (let q = i ? 1 : 0; q <= (i ? n : 0); q++) {
      const t = i ? q / n : 0;
      const ft = depthAt([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      if (ft != null && Number.isFinite(Number(ft)) && Number(ft) > 0) low = Math.min(low, Number(ft));
    }
  }
  return Number.isFinite(low) ? low : null;
}

const M_PER_DEG = 6371000 * Math.PI / 180;
/** Metres from pt to the segment a-b (all [lon, lat]). */
function segDist(pt, a, b) {
  const F = frame(a);
  const p = F.xy(pt), q = F.xy(b);
  const L2 = q[0] * q[0] + q[1] * q[1];
  const t = L2 ? Math.max(0, Math.min(1, (p[0] * q[0] + p[1] * q[1]) / L2)) : 0;
  return Math.hypot(p[0] - t * q[0], p[1] - t * q[1]);
}
const metres = (a, b) => {
  const k = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * M_PER_DEG * k, (b[1] - a[1]) * M_PER_DEG);
};

/**
 * THE DAY'S LEGS WITH THEIR TURNS MADE WIDE, where the lines are out between them.
 *
 * The legs that run on one from the other with the lines out (the next leg does not start with them up, and starts
 * within `joinM` of where this one ended) are one line; its turns are made wide (roundTurns()), and it is cut back into
 * the same legs. A turn belongs to the leg it starts on: a leg ends where the next one's straight begins, so the next
 * leg starts on its own line, going its own way.
 *
 * @param {object[]} legs   {coords:[[lon,lat]...], lengthM, upBefore?, ...} in the order he fishes them
 * @param {object} o
 * @param {(pt:number[]) => number} o.depthAt  water today at a point, ft (NaN, null or <= 0: not water he may be on)
 * @param {(leg:object) => number} o.floorOf   the shallowest water a turn on this leg may pass over, ft
 * @param {number} [o.joinM]                   legs this far apart or less are run on one from the other (800)
 * @param {(a:object, b:object) => boolean} [o.joinOk]  whether the gap from leg a's end to leg b's start is trolled on
 *                                 with the lines out (where it is not, the two are not turned as one)
 * @returns {{legs:object[], turns:object[], linesIn:object[]}}  new legs (copies), with `turns`/`linesIn` per leg too.
 *   A gap trolled on between two legs becomes the end of the first: the legs run on one from the next.
 */
export function wideTurnsOnLegs(legs, o = {}) {
  const joinM = o.joinM != null ? o.joinM : 800;
  const out = legs.map((l) => ({ ...l, coords: (l.coords || []).slice() }));
  const allTurns = [], allLinesIn = [];
  let k = 0;
  while (k < out.length) {
    // one chain: legs k..e
    let e = k;
    while (e + 1 < out.length && !out[e + 1].upBefore && out[e].coords.length && out[e + 1].coords.length
           && metres(out[e].coords[out[e].coords.length - 1], out[e + 1].coords[0]) <= joinM
           && (!o.joinOk || metres(out[e].coords[out[e].coords.length - 1], out[e + 1].coords[0]) < 1
               || o.joinOk(legs[e], legs[e + 1]))) e++;
    const chain = [];
    const bounds = [];      // where each leg after the first starts: {x, i} (i: its first point's index in the chain)
    for (let x = k; x <= e; x++) {
      const c = out[x].coords;
      if (!c.length) continue;
      if (chain.length) bounds.push({ x, i: null });
      for (let q = 0; q < c.length; q++) {
        const last = chain[chain.length - 1];
        const same = last && Math.hypot(c[q][0] - last[0], c[q][1] - last[1]) < 1e-9;
        // A few metres' gap to the next leg is a jog, not a line to steer: the leg before ends where this one starts.
        // (On the 11/30 day, 7 m between two loops turned the line 117 degrees and back.)
        if (q === 0 && last && !same && chain.length >= 2 && metres(last, c[0]) < JOG_M
            && !bounds.some((b) => b.i === chain.length - 1)) chain.pop();
        if (!same) chain.push(c[q]);
        if (q === 0 && bounds.length && bounds[bounds.length - 1].x === x) bounds[bounds.length - 1].i = chain.length - 1;
      }
    }
    if (chain.length >= 3) {
      const members = [];
      for (let x = k; x <= e; x++) if (out[x].coords.length) members.push(x);
      // A bend's floor: the shallower of the legs passing within 60 m of it (a bend at a leg's end is on both).
      const near = (pt, c) => c.some((q, i) => i && segDist(pt, c[i - 1], q) <= 60);
      const floorAt = (bendAt) => {
        const xs = members.filter((x) => near(bendAt, legs[x].coords || out[x].coords));
        const use = xs.length ? xs : members;
        return Math.min(...use.map((x) => o.floorOf(out[x])));
      };
      const floors = new Map();
      // A FAR END'S HALF CIRCLE IS HIS TURN ALREADY (12/2, his usual 61 m): its own points are not turned again
      // (measured the way roundTurns() measures the line, so the stretch lands on the half circle over a long day)
      const cum = walker(chain.map(frame(chain[0]).xy)).s;
      const keep = [];
      for (const x of members) {
        const arcM = Number(out[x].turnArcM) || 0;
        if (!(arcM > 0)) continue;
        const at = x === members[0] ? 0 : ((bounds.find((b) => b.x === x) || {}).i);
        if (!Number.isInteger(at)) continue;
        // and 30 m either side, where the half circle meets the two straights (mine: past the box's 20 m look-ahead)
        keep.push({ a: Math.max(0, cum[at] - 30), b: cum[at] + arcM + 30 });
      }
      const r = roundTurns(chain, {
        ...o,
        keep,
        waterOk: (pt, bendAt) => {
          const key = `${bendAt[0]},${bendAt[1]}`;
          if (!floors.has(key)) floors.set(key, floorAt(bendAt));
          const ft = o.depthAt(pt);
          return ft != null && Number.isFinite(Number(ft)) && Number(ft) > 0 && Number(ft) >= floors.get(key);
        },
      });
      const cutsAt = bounds.map((b) => r.map(r.vertexS[b.i]));
      const pieces = r.turns.length ? cutAt(r.coords, cutsAt) : null;
      const legIdx = [k, ...bounds.map((b) => b.x)];
      if (pieces) legIdx.forEach((x, p) => {
        const c = pieces[p];
        out[x].coords = c;
        let m = 0; for (let q = 1; q < c.length; q++) m += metres(c[q - 1], c[q]);
        out[x].lengthM = Math.round(m);
        const s0 = p ? cutsAt[p - 1] : 0, s1 = p < cutsAt.length ? cutsAt[p] : Infinity;
        out[x].turns = r.turns.filter((t) => t.fromM >= s0 - 1 && t.fromM < s1 - 1);
        out[x].linesIn = r.linesIn.filter((t) => t.atM >= s0 - 1 && t.atM < s1 - 1).map((t) => ({ ...t, legAtM: Math.max(0, Math.round(t.atM - s0)) }));
      });
      if (!pieces) {
        // nothing turned: the legs as they were, each with the bends on it that no turn fitted
        legIdx.forEach((x, p) => {
          const s0 = p ? r.vertexS[bounds[p - 1].i] : 0, s1 = p < bounds.length ? r.vertexS[bounds[p].i] : Infinity;
          out[x].turns = [];
          out[x].linesIn = r.linesIn.filter((t) => t.atM >= s0 - 1 && t.atM < s1 - 1).map((t) => ({ ...t, legAtM: Math.max(0, Math.round(t.atM - s0)) }));
        });
      }
      allLinesIn.push(...r.linesIn);
      allTurns.push(...r.turns);
    }
    k = e + 1;
  }
  return { legs: out, turns: allTurns, linesIn: allLinesIn };
}
