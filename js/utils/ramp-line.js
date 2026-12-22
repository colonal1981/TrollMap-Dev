/**
 * ramp-line.js -- which way each of his ramps runs, from his own trips, for the box to back him out along.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-22, after backing out of Clearwater between two docks: "Backing straight requires the boat to be straight
 * when I start. It wasnt"; "I had to keep pushing the stearn away from the dock"; and of the ramp's own line in place of
 * wherever the bow points, "That might be more useful. Straight back isn't helpful if I'm not sitting straight to start
 * with", then "ramp line for backing can be built". Nothing to press while he does it: "I can't be pressing buttons on
 * my phone while trying not to hit a dock lol".
 *
 * WHERE IT COMES FROM. He leaves a ramp along it and comes back in along it, so each trip reads it twice (`ramp_ways` in
 * the trip's summary, Scripts/trip_reader.py ramp_ways()), both kept as the way OUT. Clearwater: 10 readings over 6
 * trips, all 222-238 degrees. A ramp's line is used only where the readings agree; anywhere else the box backs straight
 * on where the bow points, as it did. A ramp whose docks have been measured (js/data/ramp-docks.js) goes by the docks:
 * at Clearwater they run 236, and the trips' 230 would have put his stern into the one on his right.
 *
 * The box is told the place and the way out ("Ub<lat>,<lon>,<deg>;") once it is near one, and only a box that says it
 * knows the command ("TSET ... ramp"): an older one overruns on it and reads the rest as steering presses.
 *
 * The numbers are mine. Pure: no DOM, no database, no link.
 */
import { tripDay } from './trip-summary.js';
import { RAMP_DOCKS } from '../data/ramp-docks.js';

export const SAME_RAMP_M = 40;     // two readings this near each other are one ramp (Clearwater's 10 are; an eleventh ended farther off)
export const AGREE_DEG = 15;       // a reading agrees within this of the middle one
export const MIN_READINGS = 3;     // this many must agree,
export const MIN_DAYS = 2;         // from this many trips,
export const AGREE_SHARE = 2 / 3;  // and be this much of all of them there
export const SEND_NEAR_M = 60;     // the box is told once it is this near

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const w180 = (d) => ((d + 540) % 360) - 180;
const w360 = (d) => ((d % 360) + 360) % 360;

function apartM(a, b) {
  const x = (b[0] - a[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(x, (b[1] - a[1]) * 110540);
}

/** The place `m` metres down a measured lane from where he launches. */
function downTheLane(d, m) {
  const b = (d.out * Math.PI) / 180;
  return [d.at[0] + (m * Math.sin(b)) / (111320 * Math.cos((d.at[1] * Math.PI) / 180)), d.at[1] + (m * Math.cos(b)) / 110540];
}

/** The middle of some bearings: the one the rest are nearest to in all. */
function middle(degs) {
  let best = null, sum = Infinity;
  for (const d of degs) {
    const s = degs.reduce((t, x) => t + Math.abs(w180(x - d)), 0);
    if (s < sum) { sum = s; best = d; }
  }
  return best;
}

/**
 * His ramps' lines: [{at: [lon, lat], deg (the way out, true), readings, of, days, from, to}] from the trips, and
 * {at, deg, docks: true, endM} for one whose docks are measured, in place of the trips' there.
 */
export function rampLines(trips, docks = RAMP_DOCKS) {
  const spots = [];
  for (const rec of trips || []) {
    const day = tripDay(rec);
    for (const w of (rec && Array.isArray(rec.ramp_ways) && rec.ramp_ways) || []) {
      if (!w || !fin(w.deg) || !Array.isArray(w.at) || !fin(w.at[0]) || !fin(w.at[1])) continue;
      let sp = spots.find((s) => apartM(s.at, w.at) <= SAME_RAMP_M);
      if (!sp) { sp = { at: w.at.slice(0, 2), ways: [] }; spots.push(sp); }
      sp.ways.push({ deg: w360(w.deg), day, at: w.at });
      const n = sp.ways.length;
      sp.at = [0, 1].map((k) => sp.ways.reduce((t, x) => t + x.at[k], 0) / n);
    }
  }
  const out = [];
  for (const s of spots) {
    const mid = middle(s.ways.map((w) => w.deg));
    const ok = s.ways.filter((w) => Math.abs(w180(w.deg - mid)) <= AGREE_DEG);
    const days = new Set(ok.map((w) => w.day)).size;
    if (ok.length < MIN_READINGS || days < MIN_DAYS || ok.length < s.ways.length * AGREE_SHARE) continue;
    const off = ok.map((w) => w180(w.deg - mid));
    const deg = Math.round(w360(mid + off.reduce((t, x) => t + x, 0) / off.length)) % 360;
    out.push({ at: s.at, deg, readings: ok.length, of: s.ways.length, days,
               from: Math.round(w360(mid + Math.min(...off))) % 360, to: Math.round(w360(mid + Math.max(...off))) % 360 });
  }
  // The box is given a place half way down the lane, not the launch: it uses the line within 40 m of that place each
  // time the lever goes back, and a lane like Short Stay's is 36 m, so a stop part way out still goes on along it.
  const measured = (docks || []).map((d) => ({ at: downTheLane(d, d.endM / 2), deg: d.out, docks: true, endM: d.endM }));
  return [...measured, ...out.filter((l) => !measured.some((d) => apartM(d.at, l.at) <= SAME_RAMP_M + d.endM / 2))];
}

/** The ramp line the boat is at, or null. */
export function rampLineNear(lines, lat, lon) {
  if (!fin(lat) || !fin(lon)) return null;
  let best = null, m = SEND_NEAR_M;
  for (const l of lines || []) {
    const d = apartM(l.at, [lon, lat]);
    if (d <= m) { m = d; best = l; }
  }
  return best;
}

/**
 * THE RUN OUT GOES DOWN BETWEEN THE DOCKS, AND THE RUN HOME COMES IN BETWEEN THEM (12/22). On his screenshot the plan's
 * run out left his launch across the shore and over the end of the outside dock: the water graph's points are 44 m apart
 * and know no docks. So from a launch with measured docks the day starts from a point down the lane clear of their ends,
 * PAST_DOCKS_M (mine: about a boat's turn), and its line there is straight. Null where the docks are not measured.
 */
export const PAST_DOCKS_M = 20;
export function pastTheDocks(launch, docks = RAMP_DOCKS) {
  if (!Array.isArray(launch) || !fin(launch[0]) || !fin(launch[1])) return null;
  const d = (docks || []).find((x) => apartM(x.at, launch) <= SAME_RAMP_M);
  return d ? downTheLane(d, d.endM + PAST_DOCKS_M) : null;
}

/** A water router that takes the launch's end of a route through `out`. Everything else about it is the router's own. */
export function byTheLane(route, launch, out) {
  if (!Array.isArray(launch) || !Array.isArray(out)) return route;
  const atLaunch = (p) => Array.isArray(p) && apartM(p, launch) < 2;
  // The router's first point is the graph's nearest, as likely back by the docks as on the way. It goes where it is a
  // short jog (25 m, as RUN_END_JOG_M in plan-areas.js), or within a cell and a half (66 m) and a turn aside for it.
  const trim = (c) => {
    const k = c.slice();
    const brg = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
    while (k.length > 1 && apartM(out, k[0]) < 66 && (apartM(out, k[0]) < 25 || Math.abs(w180(brg(k[0], k[1]) - brg(out, k[0]))) > 30)) k.shift();
    return k;
  };
  return async (from, to) => {
    const a = atLaunch(from), b = atLaunch(to);
    if (a === b) return route(from, to);
    const r = await route(a ? out : from, b ? out : to);
    if (!r || !Array.isArray(r.coordinates)) return route(from, to);      // no answer from there: the old way, from the launch
    const legM = apartM(launch, out);
    const way = a ? r.coordinates : r.coordinates.slice().reverse();
    const c = [launch, out, ...trim(way)];
    return { ...r, distanceM: (Number(r.distanceM) || 0) + legM, coordinates: a ? c : c.reverse() };
  };
}

/** What the box is sent for it. */
export const rampCommand = (l) => `Ub${l.at[1].toFixed(5)},${l.at[0].toFixed(5)},${l.deg};`;
