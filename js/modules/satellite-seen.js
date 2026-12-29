/**
 * satellite-seen.js -- the satellites' record for a water, read out of `settings` for the plan and the conditions card.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * The PC's evening run (Scripts/satellite_water.py daily) sends one record a lake; cloud-sync.js pulls it as type
 * `satellite` into `settings` under satellite_<slug>. The rules are in js/utils/satellite-water.js; this finds the water's
 * slug and the record. Never throws: a plan or the card is never stopped by this.
 */

import { get as dbGet } from '../utils/db.js';
import { lakeRecordFor } from '../data/lake-registry.js';
import { satelliteKey, seenOn } from '../utils/satellite-water.js';

/** seenOn()'s answer for this water on this day, or null when there is no record, or no pass it may use. */
export async function satelliteSeenFor({ lakeName, slug, when } = {}) {
  try {
    const s = slug || (lakeName ? (lakeRecordFor(lakeName) || lakeRecordFor(String(lakeName).split(',')[0].trim()) || {}).slug : null);
    if (!s) return null;
    const out = seenOn(await dbGet('settings', satelliteKey(s)), when);
    if (out) {
      console.log(`[satellite] ${s}: clarity ${out.clarity ? `${out.clarity.day}, ${out.clarity.daysBefore} d before` : 'none'}, `
        + `temperature ${out.temperature ? `${out.temperature.day}, ${out.temperature.daysBefore} d before` : 'none'}`);
    }
    return out;
  } catch (e) {
    console.warn('[satellite] not read:', e && e.message);
    return null;
  }
}
