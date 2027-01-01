/**
 * launch-check.js -- the ramp check: what has to be right with the box before the boat leaves the ramp, and the two
 * things that can only be checked once it is moving.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/18 at Second Mill, after the release pin came out, the GPS froze on the drive and the compass would not come
 * back: "both of these problems with the gps and compass and even the steering pin could have been caught at the ramp
 * with a popup or something that says no gps do not launch or something same with the pin when the boat didn't turn
 * according to the position it should have thrown an error. Then all fixes could have been done before getting away
 * from the ramp." Put to him the same evening; his word 12/19: "The launch check can be done". And no voice (11/7, and
 * again 12/19: "Don't want the phone talking to me"): each problem is a card on the screen, which the Android app also
 * sends as a notification when TrollMap is off the screen (autopilot-panel.js).
 *
 * WHAT IT CHECKS, from the lines the box already sends (autopilot-status.js), so the box needs no new firmware:
 *   compass         the HDG lines carry a heading, or SENSORS says it was found
 *   GPS fix         the box's GPS has a fix
 *   steering sensor the rod's pot reading comes in, and no POT FAULT
 *   GPS not stuck   moving: the box's GPS speed against the ECHOMAP's, from its positions (12/18: the box said 0.0
 *                   for the whole test while the ECHOMAP had 1-2.4 mph)
 *   steering turns  holding or following at speed: the bow comes round to where the box steers it. 12/18 with the pin
 *   the boat        out: the motor sat turned to one side, the boat spun, and the box steered on into nothing.
 *                   ONCE, AT THE RAMP (1/1/27). It watches only until the bow has first come onto where the box steers
 *                   it, then is quiet for the day. On Wateree it put up its card at 15:32:21 in a far-end turn that was
 *                   going fine: the follow swings its heading at up to 3 degrees a second, the bow came round at 2-2.5
 *                   with the motor at its cap, and the gap stood over 20 degrees for 30 s. Ryan: "This popped up but it
 *                   was turning fine", then "It's almost impossible for a pulled pin now. Only way it can happen now is
 *                   if I don't install the pin when put the motor on. There is no longer a pull cord and the pin has an
 *                   R clip in it now", and to watching only until the first good turn, "That sounds good". A pin left
 *                   out shows on the first heading held off the ramp, before the bow has ever come round.
 *
 * The fixes it names are the ones that worked: the SAE plug out 10-15 s (12/18: a quick restart did not bring the
 * compass back, a long one did), the yellow wire's plug (12/18 garage), the pin.
 */

// The numbers, all mine, each the shortest wait that will not cry wolf on a good day:
export const COMPASS_GONE_MS = 10000;   // HDG lines with no heading this long: the compass is gone, not blinking
export const GPS_FIX_WAIT_MS = 90000;   // a cold start takes up to a minute in the open; past this it is a problem
export const MOVING_MPH = 1.0;          // the ECHOMAP says the boat is moving
export const FREEZE_MS = 15000;         // the box's GPS at 0.0 this long while the ECHOMAP says moving
export const STEER_ERR_DEG = 20;        // the bow this far off what the box steers to...
export const STEER_STUCK_MS = 30000;    // ...this long (12/18's good hold: 86% of seconds within 5 degrees)...
export const STEER_GAIN_DEG = 10;       // ...without coming 10 degrees closer
// THE FIRST GOOD TURN: the bow within 5 degrees of where the box steers it for this long. A boat spinning with the pin
// out passes through that 10-degree window too, once a turn; at 1 degree a second or faster it is through it within
// 10 s, so only a bow that has settled on its heading gets this far.
export const STEER_SETTLED_MS = 10000;
export const CIRCLE_DEG = 360;          // the bow turning a full circle...
export const CIRCLE_MS = 120000;        // ...within two minutes while the box holds one heading
const ECHO_KEEP_MS = 30000;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

export function newLaunchCheck(now = Date.now()) {
  return { since: now, echo: [], heads: [], gone: null, froze: null, err: null, okSince: null, steerOk: false, raised: new Map() };
}

/** One ECHOMAP position (the app's reading, every second). */
export function feedEcho(lc, t, lat, lon) {
  if (!fin(t) || !fin(lat) || !fin(lon)) return;
  const last = lc.echo[lc.echo.length - 1];
  if (last && last[0] >= t) return;
  lc.echo.push([t, lat, lon]);
  while (lc.echo.length && t - lc.echo[0][0] > ECHO_KEEP_MS) lc.echo.shift();
}

/** The ECHOMAP's speed over its last 10 s of positions, mph; null without them. */
export function echoMph(lc, now = Date.now()) {
  const pts = lc.echo.filter((p) => now - p[0] <= 12000);
  if (pts.length < 3) return null;
  const a = pts[0], b = pts[pts.length - 1];
  const dt = (b[0] - a[0]) / 1000;
  if (dt < 5) return null;
  const k = Math.cos((a[1] * Math.PI) / 180);
  const m = Math.hypot((b[2] - a[2]) * 111320 * k, (b[1] - a[1]) * 111320);
  return (m / dt) * 2.23694;
}

/**
 * What the box's status says, every time it changes (autopilot-panel.js calls this after each line). `s` is
 * autopilot-status.js's status; `bow` the bow's true heading (bowTrue(s.headingBox)).
 */
export function feedBox(lc, s, bow, now = Date.now()) {
  // The compass: gone since the first HDG line with no heading.
  if (fin(s.hdgAt) && now - s.hdgAt < 5000 && !fin(s.headingBox)) { if (lc.gone == null) lc.gone = now; }
  else if (fin(s.headingBox)) lc.gone = null;
  // Hover's slow pushes (12/19) turn from rest at 2%: judged by the box against its spot, not here.
  const steering = (s.mode === 'holding' || s.mode === 'following') && !(s.hover && s.hover.on);
  const em = echoMph(lc, now);
  const moving = (em != null ? em : s.mph || 0) >= MOVING_MPH;
  // The GPS stuck at 0.0 while the ECHOMAP has the boat moving.
  if (em != null && em >= MOVING_MPH && s.fix && s.mph === 0) { if (lc.froze == null) lc.froze = now; }
  else if (s.fix && s.mph > 0.3) lc.froze = null;
  // The bow against what the box steers to, at speed.
  if (steering && moving && fin(s.errDeg)) {
    const e = Math.abs(s.errDeg);
    if (e >= STEER_ERR_DEG) { if (!lc.err) lc.err = { t: now, e }; }
    else lc.err = null;
    if (e <= 5) {
      if (lc.okSince == null) lc.okSince = now;
      if (now - lc.okSince >= STEER_SETTLED_MS) lc.steerOk = true;
    } else lc.okSince = null;
  } else { lc.err = null; lc.okSince = null; }
  // Circling while it holds one heading: the bow's turn added up over the last two minutes.
  if (s.mode === 'holding' && steering && moving && fin(bow)) {
    const last = lc.heads[lc.heads.length - 1];
    if (!last || now > last[0]) lc.heads.push([now, bow]);
    while (lc.heads.length && now - lc.heads[0][0] > CIRCLE_MS) lc.heads.shift();
  } else lc.heads = [];
}

/** How far the bow has turned, one way, over what feedBox() kept (degrees, signed). */
export function turnedDeg(lc) {
  let sum = 0;
  for (let i = 1; i < lc.heads.length; i++) sum += wrap180(lc.heads[i][1] - lc.heads[i - 1][1]);
  return sum;
}

/** The check, item by item: [{id, label, state: 'ok'|'bad'|'wait', text}]. */
export function launchItems(lc, s, now = Date.now()) {
  const out = [];
  const potFresh = fin(s.potAt) && now - s.potAt < 5000;
  const faultFresh = fin(s.potFault) && now - s.potFault < 15000;
  const compassBad = (lc.gone != null && now - lc.gone >= COMPASS_GONE_MS) || (s.sensors && s.sensors.compass === false
    && !fin(s.headingBox));
  out.push({ id: 'compass', label: 'Compass',
    state: fin(s.headingBox) ? 'ok' : compassBad ? 'bad' : 'wait',
    text: compassBad ? "No compass: the box can't hold a heading or follow a route. Unplug the box's SAE plug for 15 "
      + 'seconds, then plug it back in (12/18: a quick restart did not bring it back, a 15 second one did).' : '' });
  const fixBad = !s.fix && now - lc.since >= GPS_FIX_WAIT_MS;
  out.push({ id: 'gps', label: 'GPS',
    state: s.fix ? 'ok' : fixBad ? 'bad' : 'wait',
    text: fixBad ? "The box's GPS has no fix: speed hold, backing and Follow all need it. Give it a minute in the open; "
      + "if it stays, unplug the box's SAE plug for 15 seconds." : '' });
  out.push({ id: 'sensor', label: 'Steering sensor',
    state: faultFresh ? 'bad' : potFresh ? 'ok' : 'wait',
    text: faultFresh ? 'Steering sensor fault: the box cannot tell where the rod is. Check the plug on the yellow wire '
      + '(12/18 in the garage it was that crimp).' : '' });
  const em = echoMph(lc, now);
  const froze = lc.froze != null && now - lc.froze >= FREEZE_MS;
  const moved = em != null && em >= MOVING_MPH;
  out.push({ id: 'freeze', label: 'GPS speed',
    state: froze ? 'bad' : moved && s.fix && s.mph > 0.3 ? 'ok' : 'wait',
    text: froze ? `The box's GPS is stuck at 0 mph while the ECHOMAP has you at ${em.toFixed(1)} mph: speed hold and `
      + "backing will go wrong. Unplug the box's SAE plug for 15 seconds." : '' });
  // Once the bow has come onto where the box steers it, the pin is in: nothing after that is judged (1/1/27, above).
  const stuck = !lc.steerOk && lc.err && now - lc.err.t >= STEER_STUCK_MS && lc.err.e - Math.abs(s.errDeg) < STEER_GAIN_DEG;
  const circling = !lc.steerOk && Math.abs(turnedDeg(lc)) >= CIRCLE_DEG;
  out.push({ id: 'turning', label: 'Steering turns the boat',
    state: stuck || circling ? 'bad' : lc.steerOk ? 'ok' : 'wait',
    text: circling ? 'The boat is going round in circles while the box holds one heading. Is the release pin in?'
      : stuck ? "The steering isn't turning the boat: the box has the motor over and the bow isn't coming round. "
        + 'Is the release pin in?' : '' });
  return out;
}

/**
 * The problems to put up now: each bad item once, until it has been right again. `lc.raised` keeps what is up.
 */
export function newProblems(lc, items) {
  const out = [];
  for (const it of items) {
    if (it.state === 'bad') {
      if (!lc.raised.has(it.id)) { lc.raised.set(it.id, true); out.push(it); }
    } else if (it.state === 'ok') lc.raised.delete(it.id);
  }
  return out;
}

/** One line for the panel: what is right, what is wrong, what waits for the water. */
export function launchLine(items) {
  const bad = items.filter((i) => i.state === 'bad');
  if (bad.length) return { cls: 'bad', text: `Ramp check: ${bad.map((i) => i.label.toLowerCase()).join(', ')} -- see the card` };
  const wait = items.filter((i) => i.state === 'wait');
  const ok = items.filter((i) => i.state === 'ok').map((i) => i.label.toLowerCase());
  if (!wait.length) return { cls: 'ok', text: 'Ramp check: all good' };
  const later = wait.filter((i) => i.id === 'freeze' || i.id === 'turning').map((i) => i.label.toLowerCase());
  const now = wait.filter((i) => i.id !== 'freeze' && i.id !== 'turning').map((i) => i.label.toLowerCase());
  return { cls: now.length ? 'warn' : '', text: `Ramp check: ${ok.length ? `${ok.join(', ')} ok` : 'starting'}`
    + (now.length ? `; waiting on ${now.join(', ')}` : '')
    + (later.length ? `; ${later.join(' and ')} checked once you're moving` : '') };
}
