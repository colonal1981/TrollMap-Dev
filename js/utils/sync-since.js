/**
 * sync-since.js -- which synced records a page load asks the Worker for: only what changed since it last looked.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * ── ONLY WHAT CHANGED (12/19) ───────────────────────────────────────────────────────────────────────────────────────
 * Every page load pulled EVERY synced record, one request each, the 400 KB catch journal among them. The mark was
 * stored as a number and compared against the rows' text times (`'2026-12-06T...' > 0` is false, so it never moved off
 * 0), and a number sent as `since` would have passed the Worker's text comparison whole anyway. Found 12/19, when each
 * trip's summary (his depths in it, about 60 KB for a five-hour day) was about to join that on every load.
 *
 * Now the mark is the newest row taken, in ms, and goes back as the rows' own ISO text, ten minutes early (mine) so a
 * device whose clock runs a little behind another's is not skipped. A row a pull could not take (a failed fetch, a type
 * that page does not know yet) holds the mark back to just before it, so the next load asks for it again. A first load,
 * or a mark of 0, still takes everything.
 */
export const SINCE_MARGIN_MS = 10 * 60 * 1000;

/** The `since` to send for a stored mark (ms, or an old ISO string), or null for "everything". */
export function sinceParam(localLastSync) {
  const ms = typeof localLastSync === 'number' ? localLastSync : Date.parse(localLastSync);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms - SINCE_MARGIN_MS).toISOString();
}

/** The mark to store after a pull: the newest row taken, but never past a row this pull missed. */
export function nextHighWater(latestMs, oldestMissedMs = Infinity) {
  const latest = Number.isFinite(latestMs) ? latestMs : 0;
  return Number.isFinite(oldestMissedMs) ? Math.max(0, Math.min(latest, oldestMissedMs - 1)) : latest;
}
