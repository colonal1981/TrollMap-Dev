/**
 * plan-speed.js -- the plan's speed where the boat is, for the box to hold (2026-12-13).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * The box in his throttle cable holds a GPS speed (firmware trollmap_box 12/13p). Ryan, asked how a plan's speeds
 * reach it: "It can stay follow just have the follow button set speed and steering. Plan gets loaded checked then
 * follow is pressed and it takes me to the start of leg 1 or sweep 1 whatever you want to call it and the speed for the
 * plan is used." So the steering panel's Follow sends the box the speed of the leg it is steering, and each time the
 * boat comes onto a leg with another speed, that one (autopilot-panel.js, planSpeedNow()).
 *
 * WHICH LEG: the nearest of the piece's legs to the boat, once it is on one (within ON_LEG_M); before that, on the
 * way to the piece's start, the piece's first leg. A river's way up and way back are the same line at two speeds, so
 * among the legs about as near as the nearest, the one running the way the boat is going wins.
 */

const R = 6371008.8;
const RAD = Math.PI / 180;
/** The box follows a line to a metre or two (11/28: median 1.3 m); this far off every leg, it is still on its way. */
export const ON_LEG_M = 50;
/** Legs this much farther than the nearest still count as on top of it (a river's way up and way back). */
const SAME_LINE_M = 15;

const round1 = (v) => Math.round(Number(v) * 10) / 10;
const wrap180 = (d) => ((d % 360) + 540) % 360 - 180;

/** Metres from `p` to segment a-b, and the segment's bearing; all [lon, lat]. */
function toSegment(p, a, b) {
  const k = Math.cos(p[1] * RAD);
  const ax = (a[0] - p[0]) * RAD * R * k, ay = (a[1] - p[1]) * RAD * R;
  const bx = (b[0] - p[0]) * RAD * R * k, by = (b[1] - p[1]) * RAD * R;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return { m: Math.hypot(x, y), deg: (Math.atan2(dx, dy) / RAD + 360) % 360 };
}

function nearestOn(boat, coords) {
  let best = { m: Infinity, deg: null };
  for (let i = 1; i < coords.length; i++) {
    const d = toSegment(boat, coords[i - 1], coords[i]);
    if (d.m < best.m) best = d;
  }
  return best;
}

/**
 * The plan's speed, mph to a tenth, for the boat on a piece of the day.
 *
 * @param {object} plan     window._planV2: legs with `id`, `coordinates` [[lon, lat]...], `speedMph`
 * @param {string[]} legIds the piece's legs, in order (dayPieces())
 * @param {{lat:number, lon:number, courseDeg?:number}} [boat]
 * @returns {number|null}   null when none of the piece's legs carries a speed
 */
export function legSpeedNear(plan, legIds, boat) {
  const order = new Map((legIds || []).map((id, i) => [id, i]));
  const legs = ((plan && plan.legs) || [])
    .filter((l) => l && order.has(l.id) && Number(l.speedMph) > 0 && Array.isArray(l.coordinates) && l.coordinates.length >= 2)
    .sort((a, b) => order.get(a.id) - order.get(b.id));
  if (!legs.length) return null;
  if (!boat || !Number.isFinite(boat.lat) || !Number.isFinite(boat.lon)) return round1(legs[0].speedMph);
  const p = [boat.lon, boat.lat];
  const near = legs.map((l) => ({ l, ...nearestOn(p, l.coordinates) }));
  const min = Math.min(...near.map((n) => n.m));
  if (min > ON_LEG_M) return round1(legs[0].speedMph);
  let close = near.filter((n) => n.m <= min + SAME_LINE_M);
  if (close.length > 1 && Number.isFinite(boat.courseDeg)) {
    const off = (n) => Math.abs(wrap180(n.deg - boat.courseDeg));
    close = close.sort((a, b) => off(a) - off(b) || a.m - b.m);
  } else close = close.sort((a, b) => a.m - b.m);
  return round1(close[0].l.speedMph);
}
