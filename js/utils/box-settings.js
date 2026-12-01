/**
 * box-settings.js -- the adjustments on the steering panel: how many presses of the box's own keys reach a setting.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-30, on the water at Wateree: "if we want to have adjustment controls that we will need to build those
 * into the steering panel of trollmap so I don't have to switch apps out on the water", then "Ok we will might an
 * adjustments sub panel for the app after today's trip. That way we can make minor adjustments", and that evening,
 * picked: the adjustments panel and the box upload with it. The box only steps its settings round (garage_test.ino):
 * P 0.5 -> 1 -> 1.5 -> 2 -> 0.5, D 0 -> 0.5 -> 1 -> 1.5 -> 0 (0.8 at first, which steps to 1), T 10 -> 15 -> 20 -> 30 -> 10.
 * So a choice on the panel is sent as the presses that get there. These are the firmware's own steps; change them
 * there and here together.
 */
export const GAINS = [0.5, 1, 1.5, 2];
export const DAMPINGS = [0, 0.5, 1, 1.5];
export const CAPS = [10, 15, 20, 30];

export const nextP = (p) => (p >= 2 ? 0.5 : p + 0.5);
export const nextD = (d) => (d >= 1.5 ? 0 : d < 0.5 ? 0.5 : d < 1 ? 1 : 1.5);
export const nextCap = (c) => (c === 10 ? 15 : c === 15 ? 20 : c === 20 ? 30 : 10);

const same = (a, b) => Math.abs(a - b) < 0.01;

/** The presses of `key` that take the box from `from` to `to` with its step `next`: '' when there already, null when
 *  `from` is not known or `to` cannot be reached in four. */
export function pressesTo(key, next, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  let v = from;
  for (let n = 0; n <= 4; n++) {
    if (same(v, to)) return key.repeat(n);
    v = next(v);
  }
  return null;
}

/** "0.5° right of the center you saved" / "the center you saved" from the box's nudge, + = the boat's right. */
export function nudgeText(nudge) {
  if (!Number.isFinite(nudge) || Math.abs(nudge) < 0.05) return 'the center you saved';
  return `${Math.abs(nudge).toFixed(1)}° ${nudge > 0 ? 'right' : 'left'} of the center you saved`;
}
