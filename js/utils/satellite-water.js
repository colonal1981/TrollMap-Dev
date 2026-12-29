/**
 * satellite-water.js -- what the satellites last saw of a lake's water: how clear (Sentinel-2) and how warm (Landsat).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/28: "What is out in the world on my boat that would make the planner better? What would help make sure that the
 * sweeps actually get to where the fish are? Is there data or sources that we haven't tapped yet?", then of which to build,
 * "Whichever makes the most sense", then "Sure" to: "Want me to wire it into the planner and set up the evening run on your
 * PC?" The PC's evening run (Scripts/satellite_water.py daily) reads the newest clear pass of each over the lake and sends one
 * record a lake; cloud-sync.js pulls it into `settings` as satellite_<slug>. This file holds the rules, with no DOM and no
 * fetch: which pass a plan may use, the water along a sweep and at the launch, and the sentences.
 *
 * CHECKED BEFORE BUILT (claude/WHAT_ELSE_IS_OUT_THERE_FOR_THE_PLANNER_2026-12-28.md): on Wateree, 153 of the state's Secchi
 * readings against a Sentinel-2 pass within a day, r = -0.67, the Secchi it gives off by 0.48 ft median. On Wateree 11/9,
 * Landsat against his ECHOMAP within the hour, his minus the satellite -0.7 F median.
 *
 * BESIDE THE RAIN MODEL, NOT IN PLACE OF IT. The clarity the plan and the colours are built on is still /lake-clarity's (the
 * state's Secchi average and the rain since). A pass is the water as it was on the day it was seen, and rain after it is not
 * in it, so it is said with its day and its age, beside the lake's own normal. No band name goes with it: the app's bands
 * call 2 ft of Secchi Muddy, and 2 ft is an ordinary day on Wateree (Ryan, 9/15: "i just need to know what 'normal' is and
 * how far it is off from that normal... stained water means more on say lake murray than it does on wateree").
 */

import { dayOf, daysBetween } from './trip-summary.js';

export const SAT_KIND = 'satellite_water';               // Scripts/satellite_water.py KIND
export const satelliteKey = (slug) => `satellite_${slug}`;
// As far back as the PC looks (satellite_water.py DAILY_DAYS, DAILY_TDAYS), from the plan's day, so a record the PC has not
// refreshed is not read as the water a week later. Mine: two Sentinel-2 passes, and two of Landsat 8 and 9 together.
export const CLARITY_DAYS = 10;
export const TEMP_DAYS = 16;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const one = (v) => Math.round(v * 10) / 10;
const md = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
// Its age against the plan's day, or against today on the conditions card (`now`).
const ago = (n, now = false) => (now
  ? (n === 0 ? 'today' : `${n} day${n === 1 ? '' : 's'} ago`)
  : (n === 0 ? 'the same day as this plan' : `${n} day${n === 1 ? '' : 's'} before this plan`));

/**
 * One part of the record ('clarity' or 'temperature') as a plan on `when` may use it, or null: a pass on or before the day,
 * within its window, with squares. `{ day, daysBefore, share, p, cells, lat0, cellM, rule }`, p the lake's p10/p50/p90.
 */
function part(rec, name, when, maxDays) {
  const x = rec && rec[name];
  if (!x || typeof x.pass !== 'string' || !Array.isArray(x.cells) || !x.cells.length) return null;
  const p = name === 'clarity' ? x.secchi_ft_p10_50_90 : x.f_p10_50_90;
  if (!Array.isArray(p) || p.length !== 3 || !p.every(fin)) return null;
  const day = x.pass.slice(0, 10);
  const today = dayOf(when || new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !today) return null;
  const n = daysBetween(day, today);
  if (!(n >= 0 && n <= maxDays)) return null;
  return { day, daysBefore: n, share: fin(x.clear_share) ? x.clear_share : null, p, cells: x.cells,
           lat0: fin(rec.lat0) ? rec.lat0 : null, cellM: fin(rec.cell_m) ? rec.cell_m : 250,
           rule: name === 'clarity' && x.rule ? x.rule : null, item: x.item || null };
}

/**
 * What a plan on `when` may use from a satellite record: `{ slug, clarity, temperature, normal }` with either part null, or
 * null when neither has a pass it may use (or the record is not one).
 */
export function seenOn(rec, when) {
  if (!rec || rec.kind !== SAT_KIND) return null;
  const clarity = part(rec, 'clarity', when, CLARITY_DAYS);
  const temperature = part(rec, 'temperature', when, TEMP_DAYS);
  if (!clarity && !temperature) return null;
  const nm = rec.normal;
  const normal = nm && fin(nm.avg_ft) ? { avgFt: nm.avg_ft, n: fin(nm.n) ? nm.n : null } : null;
  return { slug: rec.slug || null, clarity, temperature, normal };
}

/** The square a point is in: the PC's own (satellite_water.py cells()), at the record's latitude. */
export function squareOf(lon, lat, lat0, cellM) {
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180);
  return [Math.floor(lon * kx / cellM), Math.floor(lat * 110540 / cellM)];
}

const grids = new WeakMap();
function grid(pt) {
  let g = grids.get(pt.cells);
  if (!g) {
    g = new Map();
    for (const c of pt.cells) {
      if (!Array.isArray(c) || !fin(c[2])) continue;
      // The square's own numbers where the PC sent them; else the square its middle is in.
      const sq = fin(c[4]) && fin(c[5]) ? [c[4], c[5]] : pt.lat0 != null ? squareOf(c[0], c[1], pt.lat0, pt.cellM) : null;
      if (sq) g.set(`${sq[0]},${sq[1]}`, c[2]);
    }
    grids.set(pt.cells, g);
  }
  return g;
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The water a line crosses, as seen: `{ lo, mid, hi, squares, seen }` (lowest, middle and highest of the squares it crosses
 * that the pass saw, how many it crosses, how many were seen), or null when it crosses none that were. `coords` [[lon, lat]].
 * Walked in steps of half a square, so no square it crosses is stepped over.
 */
export function alongLine(pt, coords) {
  if (!pt || pt.lat0 == null || !Array.isArray(coords)) return null;
  const pts = coords.filter((c) => Array.isArray(c) && fin(c[0]) && fin(c[1]));
  if (!pts.length) return null;
  const g = grid(pt);
  const kx = 111320 * Math.cos(pt.lat0 * Math.PI / 180);
  const hit = new Set();
  const add = (lon, lat) => { const s = squareOf(lon, lat, pt.lat0, pt.cellM); hit.add(`${s[0]},${s[1]}`); };
  add(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const m = Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110540);
    const k = Math.max(1, Math.ceil(m / (pt.cellM / 2)));
    for (let j = 1; j <= k; j++) add(a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k);
  }
  const vals = [...hit].map((k) => g.get(k)).filter(fin);
  if (!vals.length) return null;
  return { lo: one(Math.min(...vals)), mid: one(median(vals)), hi: one(Math.max(...vals)), squares: hit.size, seen: vals.length };
}

/**
 * The water at a point, as seen: its own square, else the middle of the squares around it that were seen (a landing is on
 * the bank, and the PC reads a pixel off the shore). `{ v, own }` or null.
 */
export function atPoint(pt, at) {
  if (!pt || pt.lat0 == null || !Array.isArray(at) || !fin(at[0]) || !fin(at[1])) return null;
  const g = grid(pt);
  const [ix, iy] = squareOf(at[0], at[1], pt.lat0, pt.cellM);
  const own = g.get(`${ix},${iy}`);
  if (fin(own)) return { v: one(own), own: true };
  const near = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const v = g.get(`${ix + dx},${iy + dy}`);
    if ((dx || dy) && fin(v)) near.push(v);
  }
  return near.length ? { v: one(median(near)), own: false } : null;
}

/**
 * The clarity as seen, in one sentence for the plan and the card, or null. `at` [lon, lat] of the launch and `rampName`.
 * e.g. "Seen by Sentinel-2 on 12/20, 9 days before this plan (99% of the lake clear of cloud): 1.3-3.1 ft of Secchi across
 * the lake, middle 2.0; the state's 583 readings here average 2.4 ft. Near Clearwater Cove 2.6 ft. ..."
 */
export function claritySeenSaid(seen, { at = null, rampName = '', now = false } = {}) {
  const c = seen && seen.clarity;
  if (!c) return null;
  const [p10, p50, p90] = c.p;
  const share = c.share != null ? ` (${Math.round(c.share * 100)}% of the lake clear of cloud)` : '';
  const nm = seen.normal;
  const normal = nm ? `; the state's ${nm.n ? `${nm.n} ` : ''}Secchi readings here average ${nm.avgFt} ft` : '';
  const here = atPoint(c, at);
  const near = here ? ` ${here.own ? 'At' : 'Off'} ${rampName || 'the launch'} ${here.v} ft.` : '';
  const r = c.rule;
  const rule = r && fin(r.n) && fin(r.median_err_ft)
    ? ` Read through this lake's own rule, fitted to ${r.n} of the state's readings that had a pass within a day, `
      + `off by about ${r.median_err_ft} ft.` : '';
  return `Seen by Sentinel-2 on ${md(c.day)}, ${ago(c.daysBefore, now)}${share}: ${p10}-${p90} ft of Secchi across the lake `
    + `(the middle 80%), middle ${p50} ft${normal}.${near}${rule} Rain after ${md(c.day)} is not in it.`;
}

/** The surface temperature as seen, in one sentence, or null. */
export function tempSeenSaid(seen, { now = false } = {}) {
  const t = seen && seen.temperature;
  if (!t) return null;
  const [p10, p50, p90] = t.p;
  const share = t.share != null ? ` (${Math.round(t.share * 100)}% of the lake clear of cloud)` : '';
  return `Seen by Landsat on ${md(t.day)} near 11 AM, ${ago(t.daysBefore, now)}${share}: ${p10}-${p90} \u00b0F at the surface `
    + `across the lake (the middle 80%), middle ${p50} \u00b0F. The warm and cold water then, not today's number.`;
}

/**
 * A sweep's water as seen, for its row in the list, or ''. "Seen 12/20: 1.6-2.4 ft of Secchi along it (middle 2.0)".
 * When the pass saw under half the squares it crosses (mine), it says how many.
 */
export function sweepSeenSaid(seen, coords) {
  if (!seen) return '';
  const bits = [];
  const say = (a, unit, what) => {
    const range = a.hi - a.lo >= 0.1 ? `${a.lo}-${a.hi}${unit}` : `${a.mid}${unit}`;
    const few = a.seen * 2 < a.squares ? `, ${a.seen} of the ${a.squares} squares it crosses seen` : '';
    return `${range}${what}${a.hi - a.lo >= 0.1 ? ` (middle ${a.mid})` : ''}${few}`;
  };
  const c = seen.clarity && alongLine(seen.clarity, coords);
  if (c) bits.push(`${md(seen.clarity.day)}: ${say(c, ' ft', ' of Secchi along it')}`);
  const t = seen.temperature && alongLine(seen.temperature, coords);
  if (t) bits.push(`${md(seen.temperature.day)}: ${say(t, ' \u00b0F', ' at the surface')}`);
  return bits.length ? `Seen from space ${bits.join('; ')}` : '';
}
