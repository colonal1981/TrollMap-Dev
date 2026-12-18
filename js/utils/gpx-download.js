/**
 * THE GPX FOR THE ECHOMAP, SAVED TO THE DEVICE.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-29: "the button that pushes this to the app originally should also download the gpx that i need to
 * upload into the 93sv for me to follow along on the echomap", which button: "I was thinking the button that sends the
 * plan to autopilot...", and "i use activecaptain to import it from my phone so it just needs to be saved to my
 * device". So "Send the plan" on the steering panel saves the map's GPX (the same file ⬇ Save GPX writes) to the phone,
 * named for the day, where ActiveCaptain picks it up.
 */

import { buildGPX } from './parsers.js';

const clean = (s) => String(s == null ? '' : s).replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+|_+$/g, '');

/** "Lake_Wateree_Clearwater_Cove_2026-11-30.gpx" off the plan's water, ramp and date; `fallback` when it has none. */
export function gpxFileName(plan, fallback = 'trollmap') {
  const m = (plan && plan.meta) || {};
  const water = clean(String(m.water || '').replace(/,\s*[A-Z]{2}$/, ''));
  const parts = [water, clean(m.ramp), clean(m.date)].filter(Boolean);
  const base = parts.length ? parts.join('_') : clean(fallback).replace(/_gpx$/i, '') || 'trollmap';
  return `${base}.gpx`;
}

/**
 * A ROUTE TAPPED ON THE STEERING PANEL, AS A GPX (12/18). Ryan: "is there a way to export a route that i make using the
 * tap a route?", then "sure" to a Save button beside Send. `pts` are the panel's [lon, lat] taps. One track, closed back
 * to the first point when it is a loop; no waypoints, so nothing lands in his unit's list of marks if he loads it there.
 * Returns {data, name}: data for downloadGpx, named "tapped_route_2026-12-18_1432_6pts.gpx" (`when` = the time saved).
 */
export function tappedRouteGpx(pts, { loop = false, when = new Date() } = {}) {
  const ok = (Array.isArray(pts) ? pts : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const line = ok.map(([lon, lat]) => [lat, lon]);
  if (loop && line.length > 2) line.push(line[0]);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}_${pad(when.getHours())}${pad(when.getMinutes())}`;
  const label = `Tapped route, ${ok.length} points${loop && ok.length > 2 ? ', loop' : ''}`;
  return {
    data: { waypoints: [], tracks: ok.length > 1 ? [{ name: label, pts: line }] : [] },
    name: `tapped_route_${stamp}_${ok.length}pts.gpx`,
  };
}

/**
 * Save `data` (state.DATA: the map's tracks and waypoints) as a GPX file named `name`. Returns the name, or null when
 * there is nothing on the map. The link is let go a minute later, not at once: a phone's browser can still be reading
 * the file when the click returns.
 */
export function downloadGpx(data, name, env = {}) {
  const doc = env.document || (typeof document !== 'undefined' ? document : null);
  const urls = env.URL || (typeof URL !== 'undefined' ? URL : null);
  const later = env.setTimeout || (typeof setTimeout !== 'undefined' ? setTimeout : (f) => f());
  const hasSome = data && ((Array.isArray(data.tracks) && data.tracks.length) || (Array.isArray(data.waypoints) && data.waypoints.length));
  if (!doc || !urls || !hasSome) return null;
  const blob = new Blob([buildGPX(data)], { type: 'application/gpx+xml' });
  const a = doc.createElement('a');
  a.href = urls.createObjectURL(blob);
  a.download = name;
  a.click();
  later(() => urls.revokeObjectURL(a.href), 60e3);
  return name;
}
