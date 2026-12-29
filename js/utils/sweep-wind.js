/**
 * sweep-wind.js -- the wind on each sweep at the hour it is fished, and how far it takes him from the ramp.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/27: "the go far, stay close thing is an inner battle i have... i want to go explore... but i also need to be
 * careful because the lake can change very quickly... so that is something i need help with". 12/29, put to him (the far
 * sweeps in the calm hours, the windy hours near the ramp, and each sweep saying how far out, how long back, and the waves
 * then): "We can try it... So far I have never ran into a problem. Doesn't mean it won't happen. It's why i check the wind
 * forecast so much on Moultrie... short stay Moultrie is pretty wide open". Measured that night with the same formula on the
 * water within 3 mi of each of his landings at 15 mph from its worst side: Short Stay 90% of it 1 ft or more and up to 3 mi
 * from water under 1 ft; Wateree from Clearwater 4% and 0.1 mi; Marion, Murray and Monticello 5-33% and 0.6-1.0 mi.
 *
 * NOTHING NEW IS DECIDED HERE: the waves are wind-waves.js's (the Shore Protection Manual formula the plans measure every leg
 * with), "rough" is his 1 ft (TOO_ROUGH_FT), the run back is his 4.7 mph. Pure: no DOM, no fetch.
 */

import { exposure, TOO_ROUGH_FT } from './wind-waves.js';

// His run back to safety, 12/27: "if i am up by that flat that i fished yesterday i am now 2 miles straight run from the ramp.
// at 4.7mph i am close to 30 minutes to get back to safety".
export const RUN_BACK_MPH = 4.7;

const fin = (v) => v != null && v !== '' && Number.isFinite(Number(v));
const R_EARTH_M = 6371008.8;
function metres(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2;
  return 2 * R_EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "07:30" -> 450, or null. */
export function minuteOfDay(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * The point of a line farthest from `from`, and how far: `{ at, m }`, or null. A sweep goes out from where the lines go in
 * and comes back past it, so its far end is the point farthest from its start.
 */
export function farthestFrom(coords, from) {
  if (!Array.isArray(coords) || !Array.isArray(from)) return null;
  let best = null;
  for (const c of coords) {
    if (!Array.isArray(c) || !fin(c[0]) || !fin(c[1])) continue;
    const m = metres(from, c);
    if (!best || m > best.m) best = { at: [Number(c[0]), Number(c[1])], m };
  }
  return best;
}

/**
 * The roughest the waves get on a sweep over the hours it is fished: `{ waveFt, mph, fromDeg, from, fetchM, hour }`, or null
 * with no wind or no shore to measure against. Measured, as every leg is, at the most open of its start, its far end and its
 * end (exposure()). `startMin` is minutes after midnight; the hours are the forecast's.
 */
export function sweepWaves(coords, rays, windByHour, startMin, durMin, cache = null) {
  if (typeof rays !== 'function' || !Array.isArray(windByHour) || !windByHour.length || !fin(startMin)) return null;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const far = farthestFrom(coords, coords[0]);
  const three = far ? [coords[0], far.at, coords[coords.length - 1]] : coords;
  let worst = null;
  const h0 = Math.floor(startMin / 60), h1 = Math.floor((startMin + Math.max(0, Number(durMin) || 0)) / 60);
  for (let h = h0; h <= h1; h++) {
    const w = windByHour.find((x) => x && Number(x.hour) === ((h % 24) + 24) % 24);
    if (!w) continue;
    const x = exposure(three, rays, w, undefined, cache);
    if (x && (!worst || x.waveFt > worst.waveFt)) worst = { ...x, hour: ((h % 24) + 24) % 24 };
  }
  return worst;
}

/**
 * What decides which sweep is fished when: 0 for one whose waves stay under his 1 ft the whole time it is fished (or that
 * cannot be measured), 1 over it. A sweep under 1 ft goes before one over it; between two on the same side of his 1 ft his
 * other rules decide as before (new water before any repeat, nearest first as laid). Tried first with the sweeps over 1 ft
 * ranked by their run back (12/29): on a Moultrie day from Short Stay it chose a repeat over new water for one minute's
 * difference, so a minute is not made to outweigh his "it makes 0 sense to repeat water". The run back is said instead.
 */
export const windRank = (w) => (w && fin(w.waveFt) && Number(w.waveFt) >= TOO_ROUGH_FT ? 1 : 0);

/** How far a sweep takes him from the ramp, and the run back at his 4.7 mph: `{ m, backMin }`, or null. Straight line. */
export function fromRamp(coords, ramp) {
  const far = farthestFrom(coords, ramp);
  if (!far) return null;
  return { m: Math.round(far.m), backMin: Math.round((far.m / 1609.344) / RUN_BACK_MPH * 60) };
}

const mi = (m) => `${(m / 1609.344).toFixed(1)} mi`;
const hh = (h) => `${String(h).padStart(2, '0')}:00`;

/**
 * One sweep in words, for the day's line: "sweep 2 at 10:40, out to 1.8 mi from the ramp (about 23 min back at 4.7 mph),
 * waves to 0.6 ft (9 mph from the NW at 11:00)". `w` sweepWaves(), `r` fromRamp(). Over his 1 ft it says so.
 */
export function sweepWindSaid(n, at, w, r) {
  const where = r ? `, out to ${mi(r.m)} from the ramp (about ${r.backMin} min back at ${RUN_BACK_MPH} mph)` : '';
  const waves = w
    ? `, waves to ${w.waveFt} ft (${w.mph} mph from the ${w.from} at ${hh(w.hour)})`
      + (w.waveFt >= TOO_ROUGH_FT ? `: over your ${TOO_ROUGH_FT} ft` : '')
    : '';
  return `sweep ${n}${at ? ` at ${at}` : ''}${where}${waves}`;
}
