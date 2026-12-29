/**
 * satellite-water.js -- the lake's surface as Landsat last saw it: where the warm and the cold water was.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/28: "What is out in the world on my boat that would make the planner better?... Is there data or sources that we
 * haven't tapped yet?", then "Whichever makes the most sense", then "Sure" to wiring it into the planner and an evening run on
 * his PC. The PC (Scripts/satellite_water.py daily) reads the newest clear Landsat pass over each lake and sends one record a
 * lake; cloud-sync.js pulls it into `settings` as satellite_<slug>. This file holds the rules, with no DOM and no fetch: which
 * pass a plan may use, the water along a sweep, and the sentences.
 *
 * CHECKED BEFORE BUILT: on Wateree 11/9, Landsat against his ECHOMAP within the hour, his minus the satellite -0.7 F median,
 * the two rising and falling together along his route (r +0.68). Across a lake 1.1-1.4 F in winter and 4-8 F in March and
 * April (claude/WHAT_ELSE_IS_OUT_THERE_FOR_THE_PLANNER_2026-12-28.md).
 *
 * ── NO SATELLITE CLARITY (12/29) ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * The first cut also said the water's clarity from Sentinel-2, beside the app's. Ryan: "if we aren't using the satellite
 * clarity then I don't know what it's there for... Other than to just confuse me with a different set of numbers? Which is
 * more accurate?" Measured against every state Secchi reading since 2019 at the stations the app reads, on what the plan picks
 * colours from (Clear / Stained / Muddy): a pass 2-10 days old, as a plan would have it, was right 69% of the time on Wateree
 * (485 readings) and 92% on Moultrie (416), where the station's own average alone was right 75% and 91%. It adds nothing a
 * plan can use, so it is not on the page. (The same check found the app's rain adjustment right 65% and 61%.)
 */

import { dayOf, daysBetween } from './trip-summary.js';

export const SAT_KIND = 'satellite_water';               // Scripts/satellite_water.py KIND
export const satelliteKey = (slug) => `satellite_${slug}`;
// As far back as the PC looks (satellite_water.py DAILY_TDAYS), from the plan's day, so a record the PC has not refreshed is
// not read as the water weeks later. Mine: two passes of Landsat 8 and 9 together.
export const TEMP_DAYS = 16;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const one = (v) => Math.round(v * 10) / 10;
const md = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
// Its age against the plan's day, or against today on the conditions card (`now`).
const ago = (n, now = false) => (now
  ? (n === 0 ? 'today' : `${n} day${n === 1 ? '' : 's'} ago`)
  : (n === 0 ? 'the same day as this plan' : `${n} day${n === 1 ? '' : 's'} before this plan`));

/**
 * What a plan on `when` may use from a satellite record: `{ slug, temperature }`, the temperature
 * `{ day, daysBefore, share, p, cells, lat0, cellM }` (p the lake's p10/p50/p90 in F), or null when the record is not one or
 * has no pass on or before the day within TEMP_DAYS.
 */
export function seenOn(rec, when) {
  if (!rec || rec.kind !== SAT_KIND) return null;
  const x = rec.temperature;
  if (!x || typeof x.pass !== 'string' || !Array.isArray(x.cells) || !x.cells.length) return null;
  const p = x.f_p10_50_90;
  if (!Array.isArray(p) || p.length !== 3 || !p.every(fin)) return null;
  const day = x.pass.slice(0, 10);
  const today = dayOf(when || new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !today) return null;
  const n = daysBetween(day, today);
  if (!(n >= 0 && n <= TEMP_DAYS)) return null;
  return { slug: rec.slug || null,
           temperature: { day, daysBefore: n, share: fin(x.clear_share) ? x.clear_share : null, p, cells: x.cells,
                          lat0: fin(rec.lat0) ? rec.lat0 : null, cellM: fin(rec.cell_m) ? rec.cell_m : 250 } };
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

/** The surface temperature as seen, in one sentence for the plan and the card, or null. */
export function tempSeenSaid(seen, { now = false } = {}) {
  const t = seen && seen.temperature;
  if (!t) return null;
  const [p10, p50, p90] = t.p;
  const share = t.share != null ? ` (${Math.round(t.share * 100)}% of the lake clear of cloud)` : '';
  return `Seen by Landsat on ${md(t.day)} near 11 AM, ${ago(t.daysBefore, now)}${share}: ${p10}-${p90} \u00b0F at the surface `
    + `across the lake (the middle 80%), middle ${p50} \u00b0F. The warm and cold water then, not today's number.`;
}

/**
 * A sweep's surface as seen, for its row in the list, or ''. "Seen from space 3/22: 57.1-59.4 °F at the surface along it
 * (middle 58.0)". When the pass saw under half the squares it crosses (mine), it says how many.
 */
export function sweepSeenSaid(seen, coords) {
  const t = seen && seen.temperature;
  const a = t && alongLine(t, coords);
  if (!a) return '';
  const spread = a.hi - a.lo >= 0.1;
  const few = a.seen * 2 < a.squares ? `, ${a.seen} of the ${a.squares} squares it crosses seen` : '';
  return `Seen from space ${md(t.day)}: ${spread ? `${a.lo}-${a.hi}` : a.mid} \u00b0F at the surface along it`
    + `${spread ? ` (middle ${a.mid})` : ''}${few}`;
}
