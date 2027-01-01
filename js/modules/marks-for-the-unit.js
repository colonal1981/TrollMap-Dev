/**
 * marks-for-the-unit.js -- his own marks on the day's water, added to the GPX Send the plan saves for his ECHOMAP.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan on Wateree, 1/1/27, after deleting his 12/30 Moultrie marks from ActiveCaptain and then the ECHOMAP before they
 * had synced back: "This is why I wanted a better way to keep track of this stuff and better integration", "when I hit
 * send the plan the gpx I get can have all those previous points and the new from the plan?", and "I really only mark
 * the things you just said. I don't create other waypoints normally". Then: "You can build that and how the app will
 * handle it".
 *
 * WHICH MARKS: his on the plan's water (garmin-marks.js hisMarksOnWater()), the ones kept from his GPX drops and the ones
 * the phone heard the ECHOMAP make, that his last ActiveCaptain export shows the unit no longer holds
 * (missingFromTheUnit()): his 1/1 export still had 70-odd of his marks on it, and putting them all back would double them. ON THE WATER is where the plan's own chart has a depth (depth_areas, the
 * sampler the day was laid with, or the same file fetched again for a day loaded from a file or kept on the phone).
 *
 * WHEN: worked out as the plan is built or loaded, because Send the plan saves the file in the tap itself, before anything
 * waits (autopilot-panel.js saveGpxForUnit()), and the water's chart can take a moment to come. Kept per water.
 */

import { state, CF_WORKER_URL } from '../core/state.js';
import { hisMarksOnWater, missingFromTheUnit } from './garmin-marks.js';
import { loadMarks as loadHeardMarks } from '../utils/echomap-marks.js';
import { markWaypoints } from './plan-tracks.js';
import { depthSampler } from './plan-water-index.js';
import { resolveR2Key } from '../data/lake-keys.js';

const S = { slug: null, wps: [], depthAt: null };

/** The water's key: the plan's own, or its name resolved the way the planner resolves it. */
export function slugOf(plan) {
  const m = (plan && plan.meta) || {};
  if (m.slug) return String(m.slug);
  try { return m.water ? resolveR2Key(m.water) || null : null; } catch (_) { return null; }
}

/**
 * His marks on the water `depthAt` charts that the unit no longer holds by `snap` (his last ActiveCaptain export), as
 * waypoints for the unit. Pure, for the tests and the callers below.
 */
export function marksForTheUnit(records, heard, depthAt, snap) {
  if (typeof depthAt !== 'function') return [];
  const onWater = (lon, lat) => { try { return depthAt([lon, lat]) != null; } catch (_) { return false; } };
  return markWaypoints(missingFromTheUnit(hisMarksOnWater(records, heard, onWater), snap));
}

function heardHere() {
  try { return loadHeardMarks(); } catch (_) { return []; }
}

/** The day was laid here with its chart's sampler in hand (plan-water-ui.js): work the marks out now. */
export function readyMarksForTheUnit(plan, depthAt) {
  const slug = slugOf(plan);
  if (!slug || typeof depthAt !== 'function') return 0;
  S.slug = slug; S.depthAt = depthAt;
  S.wps = marksForTheUnit(state.GARMIN_MARKS || [], heardHere(), depthAt, state.UNIT_MARKS_SEEN);
  return S.wps.length;
}

/** A day from the model's planner, a file or the phone's keep: fetch the water's chart, then the same. Never throws. */
export async function readyMarksForTheUnitLater(plan) {
  const slug = slugOf(plan);
  if (!slug) return 0;
  try {
    if (S.slug !== slug || typeof S.depthAt !== 'function') {
      const { packFetcher } = await import('./smart-plan-v2.js');
      const fc = await packFetcher(CF_WORKER_URL)(`/${slug}/depth_areas.geojson`);
      if (!fc || !Array.isArray(fc.features) || !fc.features.length) return 0;
      S.depthAt = depthSampler(fc.features);
      S.slug = slug;
    }
    if (!Array.isArray(state.GARMIN_MARKS) || state.UNIT_MARKS_SEEN === undefined) {
      const { loadMarks, loadUnitSnapshot } = await import('./garmin-marks.js');
      if (!Array.isArray(state.GARMIN_MARKS)) state.GARMIN_MARKS = await loadMarks();
      if (state.UNIT_MARKS_SEEN === undefined) state.UNIT_MARKS_SEEN = await loadUnitSnapshot();
    }
    S.wps = marksForTheUnit(state.GARMIN_MARKS || [], heardHere(), S.depthAt, state.UNIT_MARKS_SEEN);
    return S.wps.length;
  } catch (e) {
    console.warn('[marks-for-the-unit]', e && e.message);
    return 0;
  }
}

/**
 * The map's GPX with his marks on the plan's water added, for Send the plan. The map itself is left alone. A mark made
 * since the marks were worked out (the phone heard it) is read again here, from the same chart.
 */
export function withHisMarks(data, plan) {
  const slug = slugOf(plan);
  if (!data || !slug || S.slug !== slug) return data;
  const wps = typeof S.depthAt === 'function'
    ? marksForTheUnit(state.GARMIN_MARKS || [], heardHere(), S.depthAt, state.UNIT_MARKS_SEEN) : S.wps;
  if (!wps.length) return data;
  return { ...data, waypoints: [...(data.waypoints || []), ...wps] };
}

/** How many of his marks the next Send the plan would carry for this plan's water (for the panel's line). */
export function hisMarksReady(plan) {
  return S.slug && S.slug === slugOf(plan) ? S.wps.length : 0;
}
