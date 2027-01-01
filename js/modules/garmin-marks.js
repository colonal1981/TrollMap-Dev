/**
 * garmin-marks.js -- the waypoints he marks on the Garmin that are not catches: a missed bite,
 * fish on the sonar, a hazard. Labelled by him when he drops the GPX, kept, and handed to the plan.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Item 40 of APP_CHANGE_REQUESTS. On 9/28 he marked 0005 at 10:13 on Wateree, "0005 was a bite
 * that i didn't land", and the nightly drop threw it away: a waypoint becomes a catch only when
 * photos follow it, and every other mark of his reached nothing. Offered three ways to tell the
 * marks apart, Ryan, 2026-10-01: "Ask me at upload". Built on 2026-10-02: "you can build that for
 * the garmin marks".
 *
 * So the drop asks. Each mark he made on the water (markedWaypoints(): a loaded plan's waypoints
 * all share one timestamp and are never asked about) that has no photos after it, is not already
 * a catch in the journal or the review queue, and has not been labelled before, gets four
 * buttons: missed bite, fish on sonar, hazard, skip. Skip is kept too, so the unit's old marks --
 * it exports every one it holds, every time -- are asked about once. Nothing changes on the water.
 *
 * The sonar RECORDINGS never count (item 40: "if i record sonar for the whole day on the lake i am
 * pretty sure it is just going to become noise"). Only marks he chose to drop.
 *
 * Kept in IndexedDB's `settings` store, one record per mark, the way pasted reports are (no
 * schema change), and synced through /sync as type `mark`.
 */

import { markedWaypoints, waypointReadings, localIso } from '../utils/catch-waypoints.js';
import { getAll as dbGetAll, put as dbPut, get as dbGet } from '../utils/db.js';

export const MARK_KIND = 'garmin_mark';
export const MARK_SYNC_TYPE = 'mark';

/** The four answers, in the order the buttons show them. `skip` is an answer, not a mark. */
export const MARK_LABELS = Object.freeze([
  { id: 'missed_bite', text: 'Missed bite' },
  { id: 'fish_on_sonar', text: 'Fish on sonar' },
  { id: 'hazard', text: 'Hazard' },
  { id: 'skip', text: 'Skip' },
]);
const LABEL_IDS = new Set(MARK_LABELS.map((l) => l.id));

/**
 * One mark's id, the same every time the unit exports it: the time it was marked and its name.
 * Two marks cannot share both -- a loaded plan's waypoints share a time and are never marks.
 */
export function markId(w) {
  return `mark-${String(w && w.time || '')}-${String(w && w.name || '')}`;
}

const sameMark = (a, b) => !!a && !!b && a.time === b.time && (a.name || '') === (b.name || '');

/**
 * The marks to ask about in this drop, newest first.
 *
 * waypoints: parseGPX()'s waypoints, every file in the drop
 * withPhotos: the waypoints that photos followed in this drop (groupPhotosByWaypoint().catches)
 * journal:   catches and review-queue items; one carrying `waypoint` is that mark's catch
 * known:     the marks already labelled (any answer, skip included)
 */
export function marksToAsk(waypoints, { withPhotos = [], journal = [], known = [] } = {}) {
  const { marked } = markedWaypoints(waypoints);
  const knownIds = new Set((known || []).map((k) => k && k.id));
  const caught = [...(withPhotos || []), ...(journal || []).map((c) => c && c.waypoint).filter(Boolean)];
  return marked
    .filter((w) => !caught.some((c) => sameMark(c, w)))
    .filter((w) => !knownIds.has(markId(w)))
    // ONE OF HIS MARKS THE APP PUT BACK ON THE UNIT (1/1/27, marksForTheUnit below) comes home under the app's name
    // ("1230 1125") and ActiveCaptain's minute: the same time and place as one already kept is that one.
    .filter((w) => !(known || []).some((k) => k && k.kind === MARK_KIND && sameSpot(k, w)))
    .sort((a, b) => b.epochS - a.epochS);
}

/**
 * The record kept for a labelled mark. Position, depth and water temperature are the sounder's at
 * the mark (waypointReadings): a missing reading is null, never 0.
 */
export function markRecord(w, label, now = new Date()) {
  if (!LABEL_IDS.has(label)) return null;
  const id = markId(w);
  const epochS = Number.isFinite(w.epochS) ? w.epochS : Date.parse(w.time) / 1000;
  const r = waypointReadings(w);
  return {
    key: id, id, kind: MARK_KIND, label,
    name: w.name || '', time: w.time, datetime: localIso(epochS), date: localIso(epochS).slice(0, 10),
    lat: w.lat, lon: w.lon, depthFt: r.depthFt, waterTempF: r.waterTempF,
    file: w.file || '', savedAt: now.toISOString(),
  };
}

/** The labelled marks a plan reads: everything but skip, with a position. */
export function marksForPlan(records) {
  return (records || []).filter((m) => m && m.kind === MARK_KIND && m.label !== 'skip'
    && LABEL_IDS.has(m.label) && Number.isFinite(Number(m.lat)) && Number.isFinite(Number(m.lon)));
}

// ── HIS MARKS BACK ON THE UNIT (1/1/27) ───────────────────────────────────────────────────────────
//
// Ryan on Wateree, after his Moultrie marks of 12/30 went from both the ECHOMAP and ActiveCaptain: "This is why I wanted a
// better way to keep track of this stuff and better integration", then "when I hit send the plan the gpx I get can have
// all those previous points and the new from the plan?", and of which: "I really only mark the things you just said. I
// don't create other waypoints normally". So every mark of his on the day's water goes in the GPX Send the plan saves:
// the ones kept from his GPX drops (any answer, skip too: they are still his marks) and the ones the phone heard the
// ECHOMAP make (echomap-marks.js), which is where 12/30's five are.

/** Two readings of one mark: ActiveCaptain keeps the minute (his 12/26 file: every <time> ends :00Z), so under 60 s. */
export const SAME_MARK_S = 60;
/**
 * ...and the same place: both are the ECHOMAP's own position, written to the metre or better. 15 m leaves room for that
 * and is well short of two marks a minute apart at trolling speed (2 mph is 54 m a minute).
 */
export const SAME_MARK_M = 15;

const rad = (d) => (d * Math.PI) / 180;
function metresApart(a, b) {
  const x = rad(Number(b.lon) - Number(a.lon)) * Math.cos(rad((Number(a.lat) + Number(b.lat)) / 2));
  const y = rad(Number(b.lat) - Number(a.lat));
  return Math.hypot(x, y) * 6371000;
}
const epochOf = (m) => (Number.isFinite(m && m.epochS) ? m.epochS : Date.parse(m && m.time) / 1000);
/** One mark read twice: within SAME_MARK_S and SAME_MARK_M. */
export function sameSpot(a, b) {
  const ta = epochOf(a), tb = epochOf(b);
  return Number.isFinite(ta) && Number.isFinite(tb) && Math.abs(ta - tb) < SAME_MARK_S
    && Number.isFinite(Number(a.lat)) && Number.isFinite(Number(b.lat)) && metresApart(a, b) <= SAME_MARK_M;
}

/**
 * Every mark of his on the water `onWater(lon, lat)` says, oldest first, each once:
 * {lat, lon, epochS, label (null for one the phone heard and he has not labelled), depthFt, waterTempF, uuid}.
 *
 * records: his kept marks (loadMarks() here); live: the phone's list (echomap-marks.js loadMarks()), {uuid, t (ms),
 * lat, lon, depthM, tempC}. A kept one wins over the phone's reading of the same mark: it carries his label.
 */
export function hisMarksOnWater(records, live = [], onWater = () => true) {
  const fin = Number.isFinite;
  const out = [];
  const add = (m) => { if (!out.some((o) => sameSpot(o, m))) out.push(m); };
  for (const r of records || []) {
    if (!r || r.kind !== MARK_KIND || !LABEL_IDS.has(r.label)) continue;
    const lat = Number(r.lat), lon = Number(r.lon), epochS = Date.parse(r.time) / 1000;
    if (!fin(lat) || !fin(lon) || !fin(epochS) || !onWater(lon, lat)) continue;
    add({ lat, lon, epochS, label: r.label, depthFt: fin(r.depthFt) ? r.depthFt : null,
          waterTempF: fin(r.waterTempF) ? r.waterTempF : null, uuid: null });
  }
  for (const k of live || []) {
    const lat = Number(k && k.lat), lon = Number(k && k.lon), t = Number(k && k.t);
    const epochS = t > 1e11 ? t / 1000 : t;   // the app's list keeps milliseconds
    if (!fin(lat) || !fin(lon) || !fin(epochS) || !onWater(lon, lat)) continue;
    const r1 = (x) => Math.round(x * 10) / 10;
    add({ lat, lon, epochS, label: null,
          depthFt: fin(k.depthM) ? r1(k.depthM / 0.3048) : null,
          waterTempF: fin(k.tempC) ? r1(k.tempC * 9 / 5 + 32) : null, uuid: k.uuid || null });
  }
  return out.sort((a, b) => a.epochS - b.epochS);
}

// ── WHAT HIS UNIT STILL HOLDS (1/1/27) ──────────────────────────────────────────────────────────────
//
// His 1/1 ActiveCaptain export held 70-odd of his marks from 9/27 on, all still on the ECHOMAP; only 12/30's were gone.
// Putting every mark on the water back with each plan would double the rest on the unit. ActiveCaptain exports every
// waypoint the unit holds, so his last export says what is there: the file Send the plan saves puts back only his marks
// made before that export and missing from it. One made since is still on the unit. No export yet, none.

export const UNIT_KIND = 'unit_marks';
export const UNIT_KEY = 'unit_marks_seen';

/** What the unit held, from an ActiveCaptain export he dropped; null for any other GPX. */
export function unitSnapshot(gpxText, waypoints, now = new Date()) {
  if (!/creator\s*=\s*"ActiveCaptain"/.test(String(gpxText || ''))) return null;
  const { marked } = markedWaypoints(waypoints);
  return { key: UNIT_KEY, id: UNIT_KEY, kind: UNIT_KIND, savedAt: now.toISOString(),
           marks: marked.map((w) => ({ epochS: w.epochS, lat: Number(w.lat), lon: Number(w.lon) })) };
}

/** Of his marks (hisMarksOnWater()), the ones the unit no longer holds by `snap`; none without one. */
export function missingFromTheUnit(marks, snap) {
  if (!snap || !Array.isArray(snap.marks)) return [];
  const at = Date.parse(snap.savedAt) / 1000;
  if (!Number.isFinite(at)) return [];
  return (marks || []).filter((m) => m.epochS < at && !snap.marks.some((s) => sameSpot(s, m)));
}

// ── the browser half ─────────────────────────────────────────────────────────────────────────
// Nothing here runs at import, so the pure half above runs under node:test with no IndexedDB.

/** Every labelled mark on this device. Never throws: no IndexedDB, or a failed read, is none. */
/**
 * A LOST MARK GOES BACK ONCE (1/1/27). Ryan that night: "I told you all I was missing was Wednesday", and "I don't upload
 * gpx for catches anymore". The ECHOMAP tells the phone each mark as he makes it, so his exports are not a thing he
 * does; the one he sent on 1/1 was put in from the PC. So once Send the plan's file has carried a lost mark it is
 * counted as on the unit again; else every file after it would carry it again and ActiveCaptain would add another.
 * savedAt stays the export's, so a mark made since is still taken as on the unit. `wps`: the file's waypoints.
 */
export function putBack(snap, wps) {
  if (!snap || !Array.isArray(snap.marks)) return snap;
  const back = (wps || []).filter((w) => w && w.hisMark)
    .map((w) => ({ epochS: Date.parse(w.time) / 1000, lat: Number(w.lat), lon: Number(w.lon) }))
    .filter((m) => Number.isFinite(m.epochS) && !snap.marks.some((s) => sameSpot(s, m)));
  return back.length ? { ...snap, marks: [...snap.marks, ...back] } : snap;
}

export async function loadMarks() {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const all = await dbGetAll('settings');
    return (all || []).filter((r) => r && r.kind === MARK_KIND);
  } catch (_) {
    return [];
  }
}

/** The last ActiveCaptain export's record, or null. Never throws. */
export async function loadUnitSnapshot() {
  if (typeof indexedDB === 'undefined') return null;
  try { const r = await dbGet('settings', UNIT_KEY); return r && r.kind === UNIT_KIND ? r : null; } catch (_) { return null; }
}

/** Keep the unit's record and send it to the cloud with his marks, so the phone's Send the plan knows it. */
export async function saveUnitSnapshot(record) {
  if (!record) return false;
  try { await dbPut('settings', record); } catch (err) { console.error('[garmin-marks] could not keep the unit', err); return false; }
  try { (await import('./cloud-sync.js')).pushItemOnSave(MARK_SYNC_TYPE, record.id, record); } catch (_) { /* kept here */ }
  return true;
}

/** Keep one labelled mark here and send it to the cloud. Returns false when it did not save. */
export async function saveMark(record) {
  if (!record) return false;
  try {
    await dbPut('settings', record);
  } catch (err) {
    console.error('[garmin-marks] could not save', record.id, err);
    return false;
  }
  try { (await import('./cloud-sync.js')).pushItemOnSave(MARK_SYNC_TYPE, record.id, record); } catch (_) { /* kept on this device */ }
  return true;
}
