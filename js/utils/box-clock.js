/**
 * box-clock.js -- the time each steering-box line really happened, from the box's own clock.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * WHY. On 2026-11-30 (Wateree) 27% of the box's lines reached the phone minutes late: 40 spells, 113 minutes of the
 * day on the water, the longest 17 minutes. With TrollMap off the screen (the camera, another app) Android pauses the
 * page; the box's lines wait in the Bluetooth queue and arrive all at once when he comes back, and the day log stamped
 * every one of them on arrival. Nothing was lost and the box steered throughout, but the log's times were wrong by up
 * to 17 minutes, and the review read his pause presses as minutes after each fish when they came 20-50 s after.
 * Ryan: "i can't leave the phone on that screen only all day... i use my phone a bit and obviously i use it for
 * pictures". So the box (garage_test.ino, 11/30) now starts every line with its own clock,
 * "@<tenths of a second since power-up> ", and the phone keeps the line at the time that clock says.
 *
 * HOW. The box's clock counts from its power-up; the phone's is the time of day. The gap between them is the
 * smallest (arrival - box time) seen since the box last powered up: a line that came straight through, not one that
 * waited in a queue. While he connects, the page is on the screen and lines come straight through, so the gap is
 * known from the first lines on; a line that waited arrives later than that by however long it waited.
 * A box that restarted counts from 0 again (its clock went backwards), and the gap starts over.
 *
 * A line with no clock (a box not yet given the 11/30 firmware) keeps its arrival time, as before.
 */

/** "@1234 HOLD 214 h213" -> {line: "HOLD 214 h213", tenths: 1234}; a line without the clock -> {line, tenths: null}. */
export function splitBoxClock(raw) {
  const s = String(raw == null ? '' : raw);
  const m = /^@(\d{1,10}) (.*)$/s.exec(s);
  if (!m) return { line: s, tenths: null };
  return { line: m[2], tenths: Number(m[1]) };
}

/** A line this much later than the box's clock says waited in the queue (ms). Live lines run well under a second. */
export const LATE_MS = 20000;

/**
 * One box's clock against the phone's. `at(tenths, arrivedMs)` -> {t, lateMs}: when the line happened on the
 * phone's clock, and how long after that it arrived. Without a clock on the line: {t: arrivedMs, lateMs: 0}.
 */
export function createBoxClock() {
  let gap = null;        // phone ms minus box ms, the smallest seen this power-up
  let last = -1;         // the box's last clock reading, tenths
  return {
    at(tenths, arrivedMs = Date.now()) {
      if (!Number.isFinite(tenths)) return { t: arrivedMs, lateMs: 0 };
      // Backwards by more than a few seconds: the box restarted (its clock counts from power-up).
      if (last >= 0 && tenths < last - 50) gap = null;
      last = tenths;
      const g = arrivedMs - tenths * 100;
      if (gap == null || g < gap) gap = g;
      const t = tenths * 100 + gap;
      return { t, lateMs: Math.max(0, arrivedMs - t) };
    },
    /** Forget the box's clock (a different box, or a test). */
    reset() { gap = null; last = -1; },
  };
}
