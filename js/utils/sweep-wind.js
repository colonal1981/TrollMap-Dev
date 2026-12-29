/**
 * sweep-wind.js -- the wind on each sweep at the hour it is fished, how far it takes him from the ramp, and when he would
 * already have quit.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/27: "the go far, stay close thing is an inner battle i have... i want to go explore... but i also need to be
 * careful because the lake can change very quickly... so that is something i need help with". 12/29, put to him (the far
 * sweeps in the calm hours, the windy hours near the ramp, and each sweep saying how far out, how long back, and the waves
 * then): "We can try it... It's why i check the wind forecast so much on Moultrie... short stay Moultrie is pretty wide
 * open". Measured that night with the same formula on the water within 3 mi of each of his landings at 15 mph from its worst
 * side: Short Stay 90% of it 1 ft or more and up to 3 mi from water under 1 ft; Wateree from Clearwater 4% and 0.1 mi;
 * Marion, Murray and Monticello 5-33% and 0.6-1.0 mi.
 *
 * WHEN HE HAS QUIT, his words, 12/29, asked whether a sweep over 1 ft should be turned sooner or only said: "If the waves
 * are over 1 ft I have already called it quits and started back to the ramp", and "If I see steady white caps I have
 * already quit and am trying to get off the water. I'm not fishing anymore lol". So no sweep is laid into the hour the waves
 * at it reach 1 ft (TOO_ROUGH_FT, his number since 9/26), and the day ends there. Whitecaps are not counted apart: no
 * forecast gives them, and the wind-only scale for them (Beaufort, "fairly frequent white horses" from 11 knots) is the
 * open sea's: on it every windy day inside Clearwater Cove would end, where he says "I just stay inside Clearwater if it
 * gets windy".
 *
 * Nothing else is decided here: the waves are wind-waves.js's (the Shore Protection Manual formula the plans measure every
 * leg with), the run back is his 4.7 mph. Pure: no DOM, no fetch.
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

/** Why he would already have quit in this water at this wind: 'waves' (his 1 ft), or null. */
export function quitFor(x) {
  return x && fin(x.waveFt) && Number(x.waveFt) >= TOO_ROUGH_FT ? 'waves' : null;
}

/**
 * The roughest the water gets on a sweep over the hours it is fished: `{ waveFt, mph, fromDeg, from, fetchM, hour, quit,
 * quitHour }`, or null with no wind or no shore to measure against. Measured, as every leg is, at the most open of its start,
 * its far end and its end (exposure()). `quit` is quitFor() at the first hour he would have quit (`quitHour`), null when he
 * would not. `startMin` is minutes after midnight; the hours are the forecast's.
 */
export function sweepWaves(coords, rays, windByHour, startMin, durMin, cache = null) {
  if (typeof rays !== 'function' || !Array.isArray(windByHour) || !windByHour.length || !fin(startMin)) return null;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const far = farthestFrom(coords, coords[0]);
  const three = far ? [coords[0], far.at, coords[coords.length - 1]] : coords;
  let worst = null, quit = null, quitHour = null;
  const h0 = Math.floor(startMin / 60), h1 = Math.floor((startMin + Math.max(0, Number(durMin) || 0)) / 60);
  for (let h = h0; h <= h1; h++) {
    const hr = ((h % 24) + 24) % 24;
    const w = windByHour.find((x) => x && Number(x.hour) === hr);
    if (!w) continue;
    const x = exposure(three, rays, w, undefined, cache);
    if (!x) continue;
    if (!worst || x.waveFt > worst.waveFt || (x.waveFt === worst.waveFt && x.mph > worst.mph)) worst = { ...x, hour: hr };
    const q = quitFor(x);
    if (q && quit == null) { quit = q; quitHour = h; }
  }
  return worst ? { ...worst, quit, quitHour } : null;
}

/**
 * What decides which sweep is fished when: 0 for one he would fish all the way through (or that cannot be measured), 1 for
 * one he would have quit during. A sweep he fishes through goes before one he would quit on; between two the same his other
 * rules decide as before (new water before any repeat, nearest first as laid). Tried first with the rough sweeps ranked by
 * their run back (12/29): on a Moultrie day from Short Stay it chose a repeat over new water for one minute's difference.
 */
export const windRank = (w) => (w && w.quit ? 1 : 0);

/** How far a sweep takes him from the ramp, and the run back at his 4.7 mph: `{ m, backMin }`, or null. Straight line. */
export function fromRamp(coords, ramp) {
  const far = farthestFrom(coords, ramp);
  if (!far) return null;
  return { m: Math.round(far.m), backMin: Math.round((far.m / 1609.344) / RUN_BACK_MPH * 60) };
}

const mi = (m) => `${(m / 1609.344).toFixed(1)} mi`;
const hh = (h) => `${String(((h % 24) + 24) % 24).padStart(2, '0')}:00`;

/** Why the day stops at an hour, in his terms: "waves to 1.2 ft, over your 1 ft (14 mph from the NW)". */
export function quitSaid(x) {
  if (!x || !x.quit) return '';
  return `waves to ${x.waveFt} ft, over your ${TOO_ROUGH_FT} ft (${x.mph} mph from the ${x.from})`;
}

/**
 * One sweep in words, for the day's line: "sweep 2 at 10:40, out to 1.8 mi from the ramp (about 23 min back at 4.7 mph),
 * waves to 0.6 ft (9 mph from the NW at 11:00)". `w` sweepWaves(), `r` fromRamp(). A sweep turned sooner for the wind says so.
 */
export function sweepWindSaid(n, at, w, r, { forWind = false } = {}) {
  const where = r ? `, out to ${mi(r.m)} from the ramp (about ${r.backMin} min back at ${RUN_BACK_MPH} mph)` : '';
  const waves = w
    ? `, waves to ${w.waveFt} ft (${w.mph} mph from the ${w.from} at ${hh(w.hour)})`
      + (w.waveFt >= TOO_ROUGH_FT ? `: over your ${TOO_ROUGH_FT} ft` : '')
    : '';
  return `sweep ${n}${at ? ` at ${at}` : ''}${forWind ? ', turned sooner to be back before the wind' : ''}${where}${waves}`;
}

/**
 * Where the day stops for the wind, for its line: "The day ends at 11:35: from 12:00 the next sweep would have waves over
 * your 1 ft (14 mph from the NW), and by your word you'd be heading in". `end` is lapsIn()'s windEnd.
 */
export function windEndSaid(end) {
  if (!end || !end.waves || !end.waves.quit) return '';
  const quote = '"If the waves are over 1 ft I have already called it quits and started back to the ramp"';
  return `The day ends${end.at ? ` at ${end.at}` : ''}: from ${hh(end.waves.quitHour)} the next sweep would have `
    + `${quitSaid(end.waves)}, and by your word you'd be heading in (${quote})`;
}
