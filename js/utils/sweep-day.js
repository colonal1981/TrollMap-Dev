/**
 * sweep-day.js -- the steering panel's sweeps, the parts with no screen: when to ask at a far end and at the pass by
 * where the lines went in, what the hour's wind and its open water say, and the route for a far end he changed.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * 2026-11-30: the day in the areas is sweeps (plan-areas.js). Ryan: "just have it offer it up and let me decide instead
 * of trying to come up with an automatic arbitrary number", and of the ramp, "this allows me to come back by the ramp for
 * a decision". The panel (autopilot-panel.js) asks; this decides when, and says what.
 */
import { metres } from './autopilot-route.js';
import { distText } from './autopilot-status.js';

/** A far end is asked about this far before it: about four minutes at 2 mph. */
export const FAR_ASK_M = 250;
/** The pass by where the lines went in is asked about this far before it, on the way back from the far end. */
export const PASS_ASK_M = 400;

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** The plan's forecast wind for this hour, {mph, deg}, or null (Open-Meteo's hourly wind, conditions.windByHour). */
export function windNow(plan, now = new Date()) {
  const hours = plan && plan.conditions && Array.isArray(plan.conditions.windByHour) ? plan.conditions.windByHour : [];
  const h = now.getHours() + now.getMinutes() / 60;
  let best = null;
  for (const w of hours) {
    if (!w || !Number.isFinite(Number(w.hour)) || !Number.isFinite(Number(w.mph))) continue;
    if (!best || Math.abs(Number(w.hour) - h) < Math.abs(Number(best.hour) - h)) best = w;
  }
  return best && Math.abs(Number(best.hour) - h) <= 2 ? { mph: Math.round(Number(best.mph)), deg: Number(best.deg) } : null;
}

/**
 * THE CHOP, SAID, NOT JUDGED. Ryan: "its more the chop than the wind exactly... just have it offer it up and let me
 * decide instead of trying to come up with an automatic arbitrary number". The hour's wind and how much open water it
 * has behind it at the far end and where he would cross (plan-areas.js, fetch8()): the open water upwind is what the
 * chop builds in.
 */
export function chopSaid(sw, wind) {
  if (!wind || !Number.isFinite(wind.deg)) return 'No forecast wind in this plan for this hour.';
  const k = ((Math.round(wind.deg / 45) % 8) + 8) % 8;
  const f = (sw && sw.fetchM) || {};
  const at = (arr) => (Array.isArray(arr) && Number.isFinite(arr[k]) ? distText(arr[k]) : null);
  const here = at(f.far), over = at(f.across);
  return `Wind ${wind.mph} mph from the ${COMPASS[k]} (the plan's forecast for this hour)`
    + `${here ? `: ${here} of open water upwind of the far end` : ''}${over ? `, ${over} where you would cross` : ''}.`;
}

/**
 * WHICH QUESTION IS DUE NOW: 'far' within FAR_ASK_M of the far end, once; then 'pass' within PASS_ASK_M of where the
 * lines went in, on the way back (more than 600 m from the far end), once; else null. `st` is {far, ramp}.
 */
export function sweepDue(st, sw, boat) {
  if (!st || !sw || !Array.isArray(sw.farEnd) || !Array.isArray(boat)) return null;
  const toFar = metres(boat, sw.farEnd);
  if (!st.far && toFar <= FAR_ASK_M) return 'far';
  if (st.far && !st.ramp && Array.isArray(sw.start) && toFar > 600 && metres(boat, sw.start) <= PASS_ASK_M) return 'pass';
  return null;
}

/** The line with a point at least every `stepM` (its own corners kept): a held line's legs are long and straight. */
function densify(c, stepM) {
  const out = c.length ? [c[0]] : [];
  for (let k = 1; k < c.length; k++) {
    const n = Math.max(1, Math.ceil(metres(c[k - 1], c[k]) / stepM));
    for (let t = 1; t <= n; t++) out.push(t === n ? c[k] : [c[k - 1][0] + ((c[k][0] - c[k - 1][0]) * t) / n, c[k - 1][1] + ((c[k][1] - c[k - 1][1]) * t) / n]);
  }
  return out;
}

/** The index of the point of `c` nearest `pt`, among those from `a` to `b` of its length (fractions). */
function nearestIdx(c, pt, a = 0, b = 1) {
  let total = 0;
  const cum = [0];
  for (let k = 1; k < c.length; k++) cum.push(total += metres(c[k - 1], c[k]));
  let best = -1, bd = Infinity;
  for (let k = 0; k < c.length; k++) {
    if (cum[k] < a * total || cum[k] > b * total) continue;
    const d = metres(c[k], pt);
    if (d < bd) { bd = d; best = k; }
  }
  return best < 0 ? 0 : best;
}

/**
 * THE ROUTE FOR A FAR END HE CHANGED, from where the boat is: on along this sweep to its far end, then across and back
 * down the other bank; or on along the farther sweep from the point beside the boat, so the box does not take the
 * farther sweep's way home, which runs beside it. Only the way out is searched (the first 55% of a sweep).
 */
export function sweepTurnRoute(p, choice, boat) {
  const sw = p.sweep;
  if (choice === 'farther') {
    const c = densify(sw.farther.coords, 10);
    return c.slice(nearestIdx(c, boat, 0, 0.55));
  }
  const c = densify(p.coords, 10);
  const from = nearestIdx(c, boat, 0, 0.55), to = Math.max(from, nearestIdx(c, sw.farEnd, 0, 0.55));
  const lead = c.slice(from, to + 1);
  const cross = sw.cross.coords;
  return lead.length && metres(lead[lead.length - 1], cross[0]) < 1 ? [...lead, ...cross.slice(1)] : [...lead, ...cross];
}


// ── TURN HERE (12/1) ───────────────────────────────────────────────────────────────────────────────────────────────
/** How far ahead along the way out the turn starts: a minute or so at 2 mph, so it is not made under the boat. */
export const TURN_AHEAD_M = 60;
/** Once round, how far along the way back it comes in onto it. */
export const TURN_JOIN_M = 250;
/** His turn: his usual 61 m across first (plan-turns.js TURNAROUND_M, 12/2), then wider, to 153 m, where the water will not hold it. */
const TURN_RADII_M = [30.5, 39.7, 50.3, 61, 76.5];

const M_PER_DEG_LAT = 110540.0;
const mPerDegLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);
const bearingOf = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
const moveBy = (p, brg, m) => [p[0] + (Math.sin(brg) * m) / mPerDegLon(p[1]), p[1] + (Math.cos(brg) * m) / M_PER_DEG_LAT];

/** The index `m` metres on along `c` from index `i` (or the last). */
function onFrom(c, i, m) {
  let d = 0, k = i;
  while (k < c.length - 1 && d < m) { d += metres(c[k], c[k + 1]); k++; }
  return k;
}

/**
 * TURN HERE: Ryan, 12/1, of turning before the far end ("Would it try to return back to the route I aborted or would it
 * just continue in the new direction at the planned depth?"), and of the box's own rejoin, "The first option is better
 * because I could get turned around fighting a fish and then want to resume the route as planned". So the box keeps
 * picking up the route by distance after a pause, and a deliberate turn is this: from where the boat is, a little on
 * along the way out, round a half circle his width across (his usual 61 m, wider only where `okAt` says the water will
 * not hold it, toward the side the way back is on first), and in onto the sweep's own way back beside it, held over the
 * range as laid, to where the lines went in. `okAt(pt)`: the chart's shallowest water within the box's width is no
 * shallower than the sweep's floor; without it nothing is checked ({checked: false}).
 * {coords, acrossM, checked} or null.
 */
export function turnHereRoute(p, boat, o = {}) {
  // a held line is a few long straight legs: read it every 10 m, so where the boat is is a point on it, not a corner
  const sw = p.sweep, c = densify(p.coords, 10);
  const f = nearestIdx(c, sw.farEnd);
  const out = c.slice(0, f + 1), back = c.slice(f);
  if (out.length < 2 || back.length < 2) return null;
  const i0 = nearestIdx(out, boat);
  const ia = onFrom(out, i0, TURN_AHEAD_M);
  const E = out[ia];
  const brg = ia > i0 ? bearingOf(out[Math.max(i0, ia - 1)], E) : bearingOf(boat, E);
  const lead = [boat, ...out.slice(i0 + 1, ia + 1)];
  const near = back[nearestIdx(back, E)];
  const sideBack = Math.sin(bearingOf(E, near) - brg) >= 0 ? 1 : -1;
  const okAt = typeof o.okAt === 'function' ? o.okAt : null;
  const straightOk = (a, b) => {
    const n = Math.max(1, Math.ceil(metres(a, b) / 10));
    for (let t = 0; t <= n; t++) if (!okAt([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n])) return false;
    return true;
  };
  const tryTurn = (r, side, check) => {
    const C = moveBy(E, brg + (side * Math.PI) / 2, r);
    const n = Math.max(6, Math.ceil((Math.PI * r) / 15));
    const arc = [];
    for (let k = 1; k <= n; k++) arc.push(moveBy(C, brg - (side * Math.PI) / 2 + (side * Math.PI * k) / n, r));
    const end = arc[arc.length - 1];
    const j = onFrom(back, nearestIdx(back, end), TURN_JOIN_M);
    if (check) {
      for (let k = 0; k < arc.length; k++) if (!straightOk(k ? arc[k - 1] : E, arc[k])) return null;
      if (!straightOk(end, back[j])) return null;
    }
    // joinAt: the index of the point where it comes in onto the way back (12/5: sent in two parts, sweepHalves())
    return { coords: [...lead, ...arc, ...back.slice(j)], acrossM: Math.round(2 * r), checked: !!check, joinAt: lead.length + arc.length };
  };
  if (okAt) {
    for (const r of TURN_RADII_M) for (const side of [sideBack, -sideBack]) {
      const t = tryTurn(r, side, true);
      if (t) return t;
    }
  }
  return tryTurn(TURN_RADII_M[0], sideBack, false);
}

/**
 * A SWEEP GOES TO THE BOX IN TWO PARTS: the way out to the far end, then the way back. 2026-12-05 on Wateree, the first day
 * the box steered a day of sweeps: the box joins whichever line of a route is nearest the boat when it starts following
 * (route.h nearestSeg()), and a sweep's way back runs 10-40 m beside its way out the whole way and ends 30 m past where the
 * lines went in. So Sweep 1 joined at its own last point, ended in 35 s, and Sweep 2 the same: a circle. Ryan: "Sweep 1
 * skipped right into sweep2 turned me in a big circle. How do I get this thing to go south on sweep1". With only the way
 * out in the box there is no way back to join; at the far end the way back goes in. {out, back} or null.
 */
export function sweepHalves(p) {
  const sw = p && p.sweep;
  if (!sw || !Array.isArray(sw.farEnd) || !Array.isArray(p.coords) || p.coords.length < 3) return null;
  const c = densify(p.coords, 10);
  const f = nearestIdx(c, sw.farEnd);
  const out = c.slice(0, f + 1), back = c.slice(f);
  return out.length >= 2 && back.length >= 2 ? { out, back } : null;
}

/** The box ended its route within this of the sweep's far end: that was the way out's end, so the way back goes in. */
export const FAR_END_DONE_M = 300;
