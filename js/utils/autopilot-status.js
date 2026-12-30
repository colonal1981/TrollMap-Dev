/**
 * autopilot-status.js -- what the steering box is doing, read off the lines it sends.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * The box (firmware garage_test.ino, 2026-11-26) talks in lines, the same ones the terminal app shows:
 *
 *   HDG 213 47uT r0 q0 GPS s9 2.1mph c128 h0.9 33.91829,-80.38016    every 2 s (1 s while the rod moves)
 *   HOLD 214 h213 e+1 r+0 m+2 g1.0      every second while holding: target, heading, error, turn rate,
 *                                       motor angle (+ = turning right), speed gain
 *   FOLLOW wp 3/12 d140 x-4 aim 128     every second while following: the point it is heading for, metres
 *                                       to it, metres off the line (+ = right of it), the TRUE bearing it steers
 *   2003mV IS0 -100                     every second: the rod's pot, the current sense, the move, the speed
 *   and events: HOLD on / HOLD to / HOLD off: why / FOLLOW on: / FOLLOW off: / LAP / END: / ROUTE ... /
 *   WP n / NO: why / POT FAULT ...
 *   SET P1.0 D0.8 cap 15 center 2003 z2003 nudge +0.0    (firmware 11/30) the hold's settings and the center, on
 *                                       connecting and after each change; the adjustments read them
 *
 * THE SPEED (firmware 12/13p, the box in his throttle cable holding a GPS speed):
 *   CRUISE 2.3 gps 2.2 thr 27% go running    every second while it holds a speed: the speed held, the GPS speed, the
 *                                       throttle it uses, go (it has the throttle) or wait (his lever is not a little
 *                                       forward, or his power is off: his lever drives), the motor
 *   THR lever +12% motor ready          every 2 s otherwise: his lever and the motor
 *   TSET max 50 limit 50 half 50 k 12.0 its settings: the most throttle it uses, the throttle above which the steering
 *                                       is held to `half` percent of its travel (his rule, 11/29), throttle % per mph
 *   and events: CRUISE on / CRUISE off: why / CRUISE go / CRUISE waiting / CRUISE no GPS / CRUISE GPS back /
 *   CRUISE set / LIMIT steering held / LIMIT off
 *
 * BACKING STRAIGHT (firmware 12/13q): with Hold or Follow on and his lever pulled into reverse, the box backs the boat
 * at its own speed and keeps the bow where it pointed when he pulled back:
 *   HOLD 214 h213 e+1 r+0 m+2 g1.0 REV 1.0 gps 0.8 thr 12% i+5 rod 1890    the HOLD line, and: the speed it backs at,
 *                                       the GPS speed with the stern leading, the reverse throttle, the steering's slow
 *                                       part (degrees of motor), the rod's pot
 *   TSET ... k 12.0 rev 1.0             the speed it backs at
 *   and events: REV on / REV off: why / REV stopped: (the hold ended with his lever still in reverse: the motor stays
 *   stopped until it leaves reverse) / REV your lever drives again / REV no GPS / REV GPS back
 *
 * THE RAMP'S LINE (firmware 12/22b, ramp-line.js): backing near a ramp it was told of, the bow is held to the ramp's
 * line instead of to where it pointed:
 *   TSET ... rev 1.0 ramp 230           it knows the command; the way out it holds, or "ramp --" for none
 *   TSET ... ramp 230 echo              (12/26c) it takes the ECHOMAP's speed (Ue1.98;) and holds that while it comes
 *   RAMP line out 230                   what it was just told
 *   REV on: backing straight on 148, 1.0 mph, throttle from 2%, the ramp's line out 230 (the bow was 19 left of it)
 *   REV the bow is 114 off the ramp's line: ...     too far off it to swing onto: the bow held where it points
 *
 * From the 11/30 firmware every line comes with the box's clock in front ("@1234 "); the panel takes it off
 * (box-clock.js) before a line reaches here.
 *
 * THE BOX'S HEADING IS NOT THE BOW'S. HDG and HOLD read the board's Y arrow, magnetic, and the arrow
 * points 90 degrees right of the bow (ARROW_DEG); magnetic north is 8.2 degrees west of true at Sumter
 * (DECL_DEG, WMM2025). The firmware's own conversion is trueToHdg(t) = t - DECL + 90, so the bow's
 * TRUE heading -- the one the map and the GPS course use -- is HDG + DECL - 90. Both constants are the
 * firmware's; change them there and here together.
 */
export const DECL_DEG = -8.2;
export const ARROW_DEG = 90;

const wrap = (d) => ((d % 360) + 360) % 360;
/** The bow's true heading from a number the box reports (HDG, or a HOLD target). */
export const bowTrue = (boxDeg) => (Number.isFinite(boxDeg) ? wrap(Math.round(boxDeg + DECL_DEG - ARROW_DEG)) : null);

export function newStatus() {
  return {
    mode: 'off',            // off | holding | following | paused
    headingBox: null,       // the box's own number (arrow, magnetic)
    targetBox: null,
    aimTrue: null,          // while following: the true bearing it steers
    motorDeg: null,         // + = turning right
    sats: null, fix: false, mph: null, courseDeg: null, lat: null, lon: null,
    wp: null, wpOf: null, toNextM: null, xteM: null,
    route: { n: 0, loop: false },
    wpAck: 0,               // the last "WP n"
    potMv: null,
    lastFollowAt: 0,
    flat: false,            // L: learning the compass on the boat (one flat circle)
    flatTurned: 0,          // degrees of that circle turned through so far
    trim: null,             // B: the box's saved heading trim, degrees
    set: null,              // the hold's settings and the center: {p, d, cap, centerMv, zMv, nudge} as far as known
    // THE SPEED (12/13): {cruise, setMph, gpsMph, thrPct, go, motor, leverPct, maxPct, limitPct, half, k, limitOn}
    speed: null,
    // BACKING STRAIGHT (12/13q): {on, setMph, gpsMph, thrPct, slowDeg, zero}
    reverse: null,
    ramp: null,             // {outDeg}: the ramp's line it holds, null inside for none; null whole from a box before 12/22b
  };
}

/**
 * Read one line into `s` (changed in place). Returns an event for the lines that are news, else null:
 * {type: 'lap'|'end'|'no'|'hold-on'|'hold-off'|'paused'|'follow-on'|'follow-off'|'route'|'cleared'|'wp'|'wp-bad'|'fault'
 *  |'cruise-on'|'cruise-off'|'cruise'|'limit'|'rev-on'|'rev-off'|'rev-stopped'|'rev', text}
 */
export function applyLine(s, line, now = Date.now()) {
  const t = String(line || '').trim();
  if (!t) return null;
  let m;
  if ((m = /^HDG (\d+)\b/.exec(t))) s.headingBox = Number(m[1]);
  else if (/^HDG [?-]/.test(t)) s.headingBox = null;
  if (/^HDG /.test(t)) {
    s.hdgAt = now;   // the ramp check (launch-check.js): HDG lines coming with no heading in them is the compass gone
    if ((m = /GPS s(\d+) ([\d.]+)mph c(\d+) h[\d.]+ (-?[\d.]+),(-?[\d.]+)/.exec(t))) {
      s.sats = Number(m[1]); s.mph = Number(m[2]); s.courseDeg = Number(m[3]);
      s.lat = Number(m[4]); s.lon = Number(m[5]); s.fix = true;
    } else if ((m = /GPS nofix s(\d+)/.exec(t))) { s.sats = Number(m[1]); s.fix = false; s.mph = null; }
    else if (/GPS --/.test(t)) { s.sats = null; s.fix = false; s.mph = null; }
    return null;
  }
  if ((m = /^HOLD (\d+) h(\d+) e([+-]?\d+) r([+-]?\d+) m([+-]?\d+)/.exec(t))) {
    s.targetBox = Number(m[1]); s.headingBox = Number(m[2]); s.motorDeg = Number(m[5]);
    s.errDeg = Number(m[3]);   // the ramp check: the bow against what the box steers to
    if (s.mode !== 'following' || now - s.lastFollowAt > 3000) s.mode = 'holding';
    const r = / REV ([\d.]+) gps (--|-?[\d.]+) thr (\d+)% i([+-]?\d+)/.exec(t);
    if (r) {
      s.reverse = { ...(s.reverse || {}), on: true, setMph: Number(r[1]), gpsMph: r[2] === '--' ? null : Number(r[2]),
                    thrPct: Number(r[3]), slowDeg: Number(r[4]) };
    }
    return null;
  }
  if ((m = /^FOLLOW wp (\d+)\/(\d+) d(\d+) x([+-]?\d+) aim (\d+)/.exec(t))) {
    s.mode = 'following'; s.lastFollowAt = now;
    s.wp = Number(m[1]); s.wpOf = Number(m[2]); s.toNextM = Number(m[3]); s.xteM = Number(m[4]);
    s.aimTrue = Number(m[5]);
    return null;
  }
  if ((m = /^(\d+)mV IS\d+ /.exec(t))) { s.potMv = Number(m[1]); s.potAt = now; return null; }
  // THE BOX'S SENSORS, on connecting (firmware 12s): "SENSORS compass found|found at 0x4B|not found, GPS ...".
  if ((m = /^SENSORS compass (not found|found(?: at 0x4B)?), GPS (.+)$/.exec(t))) {
    s.sensors = { compass: m[1] !== 'not found', gps: m[2], at: now };
    return null;   // for the log and the ramp check, not said
  }
  if (/^SENSORS /.test(t)) return null;   // older wording: for the log
  // A SNAG (12/23, firmware 12/23a): the bow pulled round against full steering with the boat slowing. The box has stopped
  // the motor and let go of the steering and the speed.
  if (/^SNAG\?/.test(t)) return { type: 'snag', text: t };
  // HOVER (12/19, firmware 12/19t): "HOVER d7 to 213 stopped thr 0% go" each second; on, off and its news.
  if ((m = /^HOVER d(\d+) to (\d+) (ahead|back|stopped|waiting) thr (\d+)% (go|wait)/.exec(t))) {
    s.hover = { ...(s.hover || {}), on: true, dM: Number(m[1]), toDeg: Number(m[2]), state: m[3], thrPct: Number(m[4]),
                go: m[5] === 'go' };
    return null;
  }
  if (/^HOVER on(?: \(a new spot\))?:/.test(t)) {
    s.hover = { on: true, dM: 0, toDeg: null, state: 'stopped', thrPct: 0, go: true };
    return { type: 'hover-on', text: t };
  }
  if (/^HOVER off:/.test(t)) { s.hover = { on: false }; return { type: 'hover-off', text: t }; }
  if (/^HOVER /.test(t)) return { type: 'hover', text: t };
  // THE BUTTON AT THE MOUNT (12/30, firmware 12/30a): the box says it was pressed; the panel does the next of Fish on,
  // Hover, Back to trolling.
  if (/^BUTTON pressed/.test(t)) return { type: 'button', text: t };
  // THE SPEED (12/13).
  if ((m = /^CRUISE ([\d.]+) gps (--|[\d.]+) thr (\d+)% (go|wait) (\S+)(?: moved ([\d.]+))?/.exec(t))) {
    // `moved` (box 12/21w): the speed by the distance covered over the last 8 s, the one the box holds. Absent from a
    // box before it, and while the box has too few fixes for it (then it holds the GPS's speed).
    s.speed = { ...(s.speed || {}), cruise: true, setMph: Number(m[1]), gpsMph: m[2] === '--' ? null : Number(m[2]),
                thrPct: Number(m[3]), go: m[4] === 'go', motor: m[5], movedMph: m[6] != null ? Number(m[6]) : null };
    return null;
  }
  if ((m = /^THR lever ([+-]?\d+)% motor (\S+)/.exec(t))) {
    s.speed = { ...(s.speed || {}), cruise: false, go: false, leverPct: Number(m[1]), motor: m[2] };
    return null;
  }
  if ((m = /^TSET max (\d+) limit (\d+) half (\d+) k ([\d.]+)(?: rev ([\d.]+))?/.exec(t))) {
    s.speed = { ...(s.speed || {}), maxPct: Number(m[1]), limitPct: Number(m[2]), half: Number(m[3]), k: Number(m[4]) };
    if (m[5] != null) s.speed.revMph = Number(m[5]);
    // Only a box that says "ramp" is ever sent a ramp's line (ramp-line.js).
    const r = / ramp (--|\d+)( echo)?$/.exec(t);
    s.takesEcho = !!(r && r[2]);   // and only one that says "echo" is ever sent the ECHOMAP's speed
    if (r) s.ramp = { outDeg: r[1] === '--' ? null : Number(r[1]) };
    return null;
  }
  if ((m = /^RAMP line out (\d+)$/.exec(t))) { s.ramp = { outDeg: Number(m[1]) }; return { type: 'ramp', text: t }; }
  if (/^RAMP none$/.test(t)) { s.ramp = { outDeg: null }; return null; }
  if (/^RAMP bad/.test(t)) return { type: 'ramp-bad', text: t };
  if ((m = /^CRUISE on ([\d.]+) mph, max (\d+)%/.exec(t))) {
    s.speed = { ...(s.speed || {}), cruise: true, setMph: Number(m[1]), maxPct: Number(m[2]) };
    return { type: 'cruise-on', text: t };
  }
  if ((m = /^CRUISE set ([\d.]+) mph/.exec(t))) { s.speed = { ...(s.speed || {}), setMph: Number(m[1]) }; return null; }
  if (/^CRUISE off:/.test(t)) {
    s.speed = { ...(s.speed || {}), cruise: false, go: false };
    return { type: 'cruise-off', text: t };
  }
  if (/^CRUISE go\b/.test(t)) { s.speed = { ...(s.speed || {}), go: true }; return { type: 'cruise', text: t }; }
  if (/^CRUISE waiting\b/.test(t)) { s.speed = { ...(s.speed || {}), go: false }; return { type: 'cruise', text: t }; }
  if (/^CRUISE (no GPS|GPS back)/.test(t)) return { type: 'cruise', text: t };
  // 12/18 (firmware 12s): the box's top throttle is below what the speed asked for needs.
  // 12/19 (firmware 12/19u): the mirror of the top. At 0% and still faster than asked for 20 s: downwind, the box has no
  // brake (12/19 at Second Mill: 0% for 18 s and still 1.4-1.8 mph at 1.5).
  if (/^CRUISE (top|bottom) \d+%/.test(t)) return { type: 'cruise', text: t };
  // 12/18 (12s): the GPS chip restarted itself and the box put its settings back; the compass at its other address.
  if (/^GPS restarted itself/.test(t) || /^compass found at 0x4B/.test(t)) return { type: 'compass', text: t };
  if (/^LIMIT steering held/.test(t)) { s.speed = { ...(s.speed || {}), limitOn: true }; return { type: 'limit', text: t }; }
  if (/^LIMIT off/.test(t)) { s.speed = { ...(s.speed || {}), limitOn: false }; return { type: 'limit', text: t }; }
  // BACKING STRAIGHT (12/13q).
  if ((m = /^REV on: backing straight on (\d+), ([\d.]+) mph/.exec(t))) {
    const r = /, the ramp's line out (\d+)/.exec(t);
    s.reverse = { ...(s.reverse || {}), on: true, zero: false, setMph: Number(m[2]), gpsMph: null, thrPct: null, slowDeg: 0,
                  rampOut: r ? Number(r[1]) : null };
    s.targetBox = Number(m[1]);
    return { type: 'rev-on', text: t };
  }
  if (/^REV the bow is \d+ off the ramp's line/.test(t)) return { type: 'rev', text: t };
  if (/^REV off:/.test(t)) { s.reverse = { ...(s.reverse || {}), on: false }; return { type: 'rev-off', text: t }; }
  if (/^REV stopped:/.test(t)) { s.reverse = { ...(s.reverse || {}), on: false, zero: true }; return { type: 'rev-stopped', text: t }; }
  if (/^REV your lever drives again/.test(t)) { s.reverse = { ...(s.reverse || {}), zero: false }; return { type: 'rev', text: t }; }
  if (/^REV (no GPS|GPS back)/.test(t)) return { type: 'rev', text: t };
  if ((m = /^HOLD on (\d+)/.exec(t))) {
    s.mode = 'holding'; s.targetBox = Number(m[1]);
    const k = /\(P([\d.]+) D([\d.]+) cap (\d+)\)/.exec(t);
    if (k) s.set = { ...(s.set || {}), p: Number(k[1]), d: Number(k[2]), cap: Number(k[3]) };
    return { type: 'hold-on', text: t };
  }
  // THE BOX'S SETTINGS (11/30), for the adjustments: the whole set, or one answer at a time.
  if ((m = /^SET P([\d.]+) D([\d.]+) cap (\d+) center (-?\d+) z(-?\d+) nudge ([+-]?[\d.]+)/.exec(t))) {
    s.set = { p: Number(m[1]), d: Number(m[2]), cap: Number(m[3]), centerMv: Number(m[4]), zMv: Number(m[5]), nudge: Number(m[6]) };
    return null;
  }
  if ((m = /^P ([\d.]+)$/.exec(t))) { s.set = { ...(s.set || {}), p: Number(m[1]) }; return null; }
  if ((m = /^D ([\d.]+)$/.exec(t))) { s.set = { ...(s.set || {}), d: Number(m[1]) }; return null; }
  if ((m = /^CAP (\d+) deg/.exec(t))) { s.set = { ...(s.set || {}), cap: Number(m[1]) }; return null; }
  if ((m = /^CENTER (\d+)mV/.exec(t))) { s.set = { ...(s.set || {}), centerMv: Number(m[1]) }; return { type: 'center', text: t }; }
  if ((m = /^HOLD to (\d+)/.exec(t))) { s.targetBox = Number(m[1]); return null; }
  if (/^HOLD off:/.test(t)) {
    s.mode = /rejoin/.test(t) ? 'paused' : 'off';
    s.motorDeg = null;
    return { type: s.mode === 'paused' ? 'paused' : 'hold-off', text: t };
  }
  if ((m = /^FOLLOW on: (\d+) points, (loop|one way)/.exec(t))) {
    s.mode = 'following'; s.lastFollowAt = now;
    s.route = { n: Number(m[1]), loop: m[2] === 'loop' };
    return { type: 'follow-on', text: t };
  }
  if (/^FOLLOW off/.test(t)) { s.mode = 'holding'; s.wp = null; return { type: 'follow-off', text: t }; }
  if (t === 'LAP') return { type: 'lap', text: t };
  if (/^END\b/.test(t)) { s.mode = 'holding'; s.wp = null; return { type: 'end', text: t }; }
  if (/^ROUTE cleared/.test(t)) { s.route = { n: 0, loop: false }; s.wpAck = 0; return { type: 'cleared', text: t }; }
  if ((m = /^ROUTE (\d+) points, (loop|one way)/.exec(t))) {
    s.route = { n: Number(m[1]), loop: m[2] === 'loop' };
    return { type: 'route', text: t };
  }
  if ((m = /^WP (\d+)$/.exec(t))) { s.wpAck = Number(m[1]); return { type: 'wp', text: t }; }
  if (/^WP (bad|full)/.test(t)) return { type: 'wp-bad', text: t };
  // THE SLOW THROTTLE TEST (12/28, firmware 12/28c): "SLOW on: ...", one line a step ("SLOW 0.25% (1 of 15): motor
  // running, speed number 12 to 15") and "SLOW off: <why>". Each is said.
  if ((m = /^SLOW (on|off):/.exec(t))) { s.slow = m[1] === 'on'; return { type: 'slow', text: t }; }
  if (/^SLOW /.test(t)) return { type: 'slow', text: t };
  if (/^NO: /.test(t)) return { type: 'no', text: t.slice(4) };
  if (/^POT FAULT/.test(t)) { s.potFault = now; return { type: 'fault', text: t }; }
  // The compass on the boat (L, B; firmware 11/26): progress quietly, the rest said.
  if ((m = /^LEARN boat: \d+ readings, turned through (\d+)/.exec(t))) { s.flatTurned = Number(m[1]); return null; }
  if (/^LEARN boat on/.test(t)) { s.flat = true; s.flatTurned = 0; return { type: 'compass', text: t }; }
  if (/^LEARN boat off/.test(t)) { s.flat = false; return { type: 'compass', text: t }; }
  if ((m = /^compass cal .* trim ([+-]?[\d.]+)/.exec(t))) { s.trim = Number(m[1]); return null; }
  if ((m = /^TRIM ([+-][\d.]+)/.exec(t))) { s.trim = Number(m[1]); return { type: 'compass', text: t }; }
  if (/^TRIM cleared/.test(t) || /^CAL saved/.test(t)) { s.trim = 0; return { type: 'compass', text: t }; }
  if (/^(boat pull|not a full circle|fit (failed|out of range)|BOW bad|[KL] is learning)/.test(t)) return { type: 'compass', text: t };
  return null;
}

/** "12 ft right" / "on the line". `xteM` is + to the right of the line, facing along it. */
export function offLineText(xteM) {
  if (!Number.isFinite(xteM)) return '--';
  const ft = Math.round(Math.abs(xteM) * 3.28084);
  return ft < 3 ? 'on the line' : `${ft} ft ${xteM > 0 ? 'right' : 'left'}`;
}

/** "140 yd" up to a quarter mile, then miles. */
export function distText(m) {
  if (!Number.isFinite(m)) return '--';
  return m < 402 ? `${Math.round(m * 1.09361)} yd` : `${(m / 1609.34).toFixed(2)} mi`;
}

/** "8° right" -- the way the motor is turned; + is right. */
export function motorText(deg) {
  if (!Number.isFinite(deg)) return '--';
  return deg === 0 ? 'straight' : `${Math.abs(deg)}° ${deg > 0 ? 'right' : 'left'}`;
}

/**
 * THE SPEED LINE WHILE THE BOX HOLDS ONE (2026-12-21): "holding 1.8 mph · going 1.71 · ECHOMAP 1.70 · throttle 36%".
 * With a box from 12/21w, `going` is the speed it holds (the distance covered over the last 8 s) and the ECHOMAP's
 * speed, worked the same way (echomapMph()), stands beside it so he can see they agree; Ryan's "Sure" to that. The
 * GPS's own speed, which read about 0.1 mph high on 12/21, is left off then. With a box before it, the line is as it
 * was: the GPS's speed.
 *
 * @param {object} sp       status.speed
 * @param {number|null} echoMph  the ECHOMAP's speed, or null
 */
export function holdingText(sp, echoMph = null) {
  const n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '--');
  const n2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '--');
  const s = sp || {};
  const thr = `throttle ${Number.isFinite(s.thrPct) ? s.thrPct : '--'}%`;
  const echo = Number.isFinite(echoMph) ? ` · ECHOMAP ${n2(echoMph)}` : '';
  if (Number.isFinite(s.movedMph)) return `holding ${n1(s.setMph)} mph · going ${n2(s.movedMph)}${echo} · ${thr}`;
  return `holding ${n1(s.setMph)} mph · GPS ${n1(s.gpsMph)}${echo} · ${thr}`;
}

/**
 * THE BUTTON AT THE MOUNT (12/30): what its next press does, from what the panel is in. No fish on: Fish on. A fish on
 * and no hover: Hover. A fish on and hovering: Back to trolling. So a press after the phone's own Fish on, Hover or Back
 * to trolling carries on from there. Ryan: "Could a second button press go into hover then a third back to follow?"
 */
export function buttonStep(fish, hoverOn) { return !fish ? 'fish' : hoverOn ? 'back' : 'hover'; }
