/**
 * turn-spots.js -- WHERE HE TURNS HIS SWEEPS, ON EACH WATER, FROM EACH LANDING.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * 2026-12-01. Asked where a sweep should turn by default, Ryan: "Turn by default....really depends on the lake... But for
 * wateree I stop at that southern spot and turn around because I have never really caught anything closer down to the
 * dam and the water stays much deeper there. I would say whatever the distance is from the Clearwater cove area to the
 * cove with lakeside marina in it", and up the lake "i turn around by this big island most of the time 34.38049
 * -80.76093". A place he knows, per lake: his, so it lives with his data, not in a table in the app.
 *
 * He sets one on the map (loop-on-map.js): with a day of sweeps laid, a click on the water and "Turn here going this way".
 * A landing has at most one a way: a new one the same way (within a right angle, seen from the landing) replaces it. The
 * planner turns the sweep that goes a spot's way at the water on its line nearest the spot (plan-areas.js,
 * TURN_SPOT_REACH_M); with none, SWEEP_OUT_M out as before.
 *
 * Kept in IndexedDB's `settings` store, one record a spot, the way his labelled marks are (garmin-marks.js), and synced
 * through /sync as type `turn`, so a spot set on the PC the night before is the phone's too.
 *
 * WHERE HIS LINES GO IN from a landing, the same way (12/1): his first plan from Clearwater started and turned every sweep
 * in the cove mouth, by the point and a 13 ft ledge, and he: "it doesn't actually need to go into clear water cove...
 * passing in front of this area 34.37579 -80.73744 would be fine and would avoid the shallow areas". One a landing on a
 * water (a new one replaces it), set on the map with "Lines go in here"; the planner runs lines up to it and lays the
 * sweeps out from it and past it (plan-areas.js).
 */

import { getAll as dbGetAll, put as dbPut, del as dbDel } from '../utils/db.js';

export const TURN_KIND = 'turn_spot';
export const LINES_IN_KIND = 'lines_in_spot';
export const TURN_SYNC_TYPE = 'turn';

const M_PER_DEG_LAT = 110540.0;
const mPerDegLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);
const bearingOf = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
const angDiff = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
const fin = (v) => Number.isFinite(Number(v));

/**
 * A turn spot's record, or with `kind: LINES_IN_KIND` where his lines go in. `water` is the pack's slug, `landing` the
 * ramp's name as the Water tab has it.
 */
export function turnSpotRecord({ water, landing, at, kind = TURN_KIND, now = new Date() }) {
  if (!water || !landing || !Array.isArray(at) || !at.every(fin)) return null;
  if (kind !== TURN_KIND && kind !== LINES_IN_KIND) return null;
  const id = `${kind === TURN_KIND ? 'turn' : 'linesin'}-${water}-${landing}-${now.getTime()}`.replace(/\s+/g, '_');
  return { key: id, id, kind, water: String(water), landing: String(landing),
           lon: Number(at[0]), lat: Number(at[1]), savedAt: now.toISOString() };
}

/** The spots for one water and landing, as the planner takes them: [{id, at: [lon, lat]}]. */
export function turnSpotsFor(records, water, landing) {
  return (records || [])
    .filter((r) => r && r.kind === TURN_KIND && r.water === water && r.landing === landing && fin(r.lon) && fin(r.lat))
    .map((r) => ({ id: r.id, at: [Number(r.lon), Number(r.lat)] }));
}

/** Where his lines go in from this landing on this water: [lon, lat], the newest set, or null. */
export function linesInFor(records, water, landing) {
  const r = (records || []).filter((x) => x && x.kind === LINES_IN_KIND && x.water === water && x.landing === landing
    && fin(x.lon) && fin(x.lat)).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
  return r ? [Number(r.lon), Number(r.lat)] : null;
}

/** Where his lines go in, as a record (for the map's flag and taking it off): {id, at} or null. */
export function linesInRecordFor(records, water, landing) {
  const r = (records || []).filter((x) => x && x.kind === LINES_IN_KIND && x.water === water && x.landing === landing
    && fin(x.lon) && fin(x.lat)).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
  return r ? { id: r.id, at: [Number(r.lon), Number(r.lat)] } : null;
}

/**
 * The spots a new one replaces: a turn spot, the same water and landing the same way from `from` (within a right angle);
 * where his lines go in, any other such for the same water and landing.
 */
export function spotsItReplaces(records, rec, from) {
  if (rec && rec.kind === LINES_IN_KIND) {
    return (records || []).filter((r) => r && r.kind === LINES_IN_KIND && r.id !== rec.id && r.water === rec.water && r.landing === rec.landing);
  }
  if (!rec || !Array.isArray(from)) return [];
  const b = bearingOf(from, [rec.lon, rec.lat]);
  return (records || []).filter((r) => r && r.kind === TURN_KIND && r.id !== rec.id && r.water === rec.water
    && r.landing === rec.landing && angDiff(bearingOf(from, [r.lon, r.lat]), b) <= Math.PI / 2);
}

// ── the browser half ─────────────────────────────────────────────────────────────────────────
// Nothing here runs at import, so the pure half above runs under node:test with no IndexedDB.

/** Every turn spot and lines-in spot on this device. Never throws: no IndexedDB, or a failed read, is none. */
export async function loadTurnSpots() {
  if (typeof indexedDB === 'undefined') return [];
  try {
    return ((await dbGetAll('settings')) || []).filter((r) => r && (r.kind === TURN_KIND || r.kind === LINES_IN_KIND));
  } catch (_) {
    return [];
  }
}

/** Keep a turn spot (or where his lines go in), drop the one it replaces, and send both to the cloud. false: not saved. */
export async function saveTurnSpot(rec, from) {
  if (!rec) return false;
  const all = await loadTurnSpots();
  try {
    await dbPut('settings', rec);
  } catch (err) {
    console.error('[turn-spots] could not save', rec.id, err);
    return false;
  }
  for (const old of spotsItReplaces(all, rec, from)) await deleteTurnSpot(old.id);
  try { (await import('./cloud-sync.js')).pushItemOnSave(TURN_SYNC_TYPE, rec.id, rec); } catch (_) { /* kept on this device */ }
  return true;
}

/** Take a turn spot off, here and in the cloud. */
export async function deleteTurnSpot(id) {
  try { await dbDel('settings', id); } catch (_) { /* not here */ }
  try { (await import('./cloud-sync.js')).deleteItemOnDelete(TURN_SYNC_TYPE, id); } catch (_) { /* kept on this device */ }
}
