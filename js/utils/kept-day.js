/**
 * THE PLAN THE STEERING BOX FOLLOWS, KEPT ON THE PHONE, AND WHICH LAP IT WAS ON.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-28, told that a page reload on the water left the steering panel with no plan to send: "you are just
 * now telling me that if my phone reloads i have to hope to have signal to get it to steer?", and to keeping it on
 * the phone: "lets do that...".
 *
 * The map's autosave (map-init.js) kept the tracks and nothing else. The plan the box follows -- each leg's line, the
 * lap gone round again (`again`), the stops, the water under each leg -- lived only in `window._planV2`, which a
 * reload empties. So the box kept steering the lap it held, and at that lap's end nothing sent the next one: it held
 * its heading, the run off the end of the plan the carry-on (11/28) was built to stop, and the popups went quiet.
 *
 * Now the plan is kept in the phone's own database (IndexedDB `settings`, beside the autosave: no signal needed)
 * whenever one is built or loaded, and put back on load when the map's own tracks are that plan's legs. The steering
 * panel keeps which piece of the day the box is on, and takes it back up after a reload, for the same plan and for
 * 18 hours (mine: a day on the water, not the next one).
 *
 * The `settings` store is not synced to the cloud (cloud-sync.js syncs plans, spreads, journal and layers), so the
 * whole plan goes in; the saved plan FILE, which is synced and capped at 900 KB, carries only what it lacked
 * (plan-builder.js collectPlan()) and is read back by boxPlanFromSaved() in saved-plan-alerts.js.
 */

import { get as dbGet, put as dbPut, isReady as dbIsReady } from './db.js';

export const PLAN_KEY = 'working_plan';
export const DAY_KEY = 'autopilot_day';
export const DAY_KEEP_MS = 18 * 3600 * 1000;

const DB = { get: dbGet, put: dbPut, ready: dbIsReady };
const plain = (o) => JSON.parse(JSON.stringify(o));

/** Whether the box could be sent this plan: at least one leg has a line. */
export function canSteer(plan) {
  return !!plan && Array.isArray(plan.legs)
    && plan.legs.some((l) => l && Array.isArray(l.coordinates) && l.coordinates.length > 1);
}

/** One plan from another, the way a kept lap is matched to the plan it was on: its legs, their runs and lengths. */
export function planSig(plan) {
  const legs = (plan && Array.isArray(plan.legs)) ? plan.legs : [];
  if (!legs.length) return null;
  return legs.map((l) => `${l.id}:${l.runId || ''}:${Math.round(Number(l.lengthM) || 0)}`).join('|');
}

/**
 * The legs of the plan a track of it draws: a leg's own track is named for it (`L3 · 27 ft`), and one troll's track,
 * "Troll · 21-43 ft", draws all of its laps and says which (`trollLegIds`, plan-tracks.js). 12/3: read by its name
 * alone, the troll's track was no leg of the plan, so since the day became one troll (12/1) a reload did not put the
 * plan back and the saved file had no plan block (collectPlan()). Mine, found reading his Dec 5 plan.
 */
export function trackLegIds(t) {
  if (t && Array.isArray(t.trollLegIds) && t.trollLegIds.length) return t.trollLegIds.map(String);
  return [String((t && t.name) || '').split('·')[0].trim()];
}

/**
 * Whether the plan is the one on the map: the plan's own tracks (not one he loaded himself, not another option's) are
 * there and every leg each one draws is a leg of it. A map he cleared with New has none, and the plan stays put away.
 */
export function onTheMap(plan, tracks) {
  if (!plan || !Array.isArray(plan.legs)) return false;
  const own = (tracks || []).filter((t) => t && (t.smartPlan || t.scoutRoute) && !(t.option > 0));
  if (!own.length) return false;
  const ids = new Set(plan.legs.map((l) => l.id));
  return own.every((t) => trackLegIds(t).every((id) => ids.has(id)));
}

let keptRef = null;

/** Keep the plan just built or loaded. Once per plan; nothing if it has no line the box could follow. */
export async function keepPlan(plan, db = DB) {
  if (!canSteer(plan) || plan === keptRef || !db.ready()) return false;
  keptRef = plan;
  try {
    await db.put('settings', { key: PLAN_KEY, plan: plain(plan), savedAt: new Date().toISOString() });
    return true;
  } catch (e) {
    keptRef = null;
    console.warn('[kept-day] the plan was not kept on the phone:', e && e.message);
    return false;
  }
}

/** The kept plan, if the map shows it; else null. */
export async function keptPlan(tracks, db = DB) {
  if (!db.ready()) return null;
  let rec = null;
  try { rec = await db.get('settings', PLAN_KEY); } catch { rec = null; }
  const plan = rec && rec.plan;
  if (!canSteer(plan) || !onTheMap(plan, tracks)) return null;
  keptRef = plan;
  return plan;
}

/**
 * Keep which piece of the day the box is on (`day` null: the box is off the plan). `day.away` (12/26): the mark he sent the
 * box to from that piece, so after a reload the end of the line to it is not taken for the end of the piece.
 */
export async function keepDay(plan, day, db = DB, now = Date.now()) {
  if (!db.ready()) return false;
  const on = !!(day && Number.isInteger(day.i) && planSig(plan));
  try {
    await db.put('settings', { key: DAY_KEY, sig: on ? planSig(plan) : null, i: on ? day.i : null,
                               stay: on && Number.isInteger(day.stay) ? day.stay : null, at: now,
                               ...(on && day.away ? { away: String(day.away) } : {}) });
    return true;
  } catch (e) {
    console.warn('[kept-day] the lap was not kept:', e && e.message);
    return false;
  }
}

/** The piece the box was on, for this plan and within DAY_KEEP_MS; else null. */
export async function keptDay(plan, db = DB, now = Date.now()) {
  if (!db.ready()) return null;
  let rec = null;
  try { rec = await db.get('settings', DAY_KEY); } catch { rec = null; }
  if (!rec || !rec.sig || rec.sig !== planSig(plan) || !Number.isInteger(rec.i)) return null;
  if (!(now - Number(rec.at) < DAY_KEEP_MS)) return null;
  return { i: rec.i, stay: Number.isInteger(rec.stay) ? rec.stay : null, ...(rec.away ? { away: rec.away } : {}) };
}
