/**
 * fish-mode.js -- the Fish button: a bite, so the boat slows to 1 mph and goes straight while he reels in the other line;
 * Back to trolling puts back what was going.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/19: "a button on the phone that cuts the throttle to 1mph and keeps me heading straight. Then when I am ready
 * to bring the fish in I would like the hover mode so I am not fighting the fish and the motor... I think keeping the
 * pause button as just the stop everything makes the most sense". Before that, the same day: "I do not want to have to
 * press the pause button" (the 12/14 plan had fish mode on the pause button), and the ECHOMAP's own Mark can't reach the
 * box (nothing about marks comes over its Wi-Fi, 12/16-18). Hover is not in this: it needs the box's firmware and his
 * answer on how it pushes (12/19 doc).
 *
 * WHAT A PRESS SENDS, all commands the box already takes (firmware 12s), so nothing new goes on the box:
 *   steering   following or holding: H then H, which ends the hold (and the route) and starts one on the heading the bow
 *              is on that second, so it goes straight rather than on round a turn the route was in. Not steering: H.
 *   speed      Us1.0; the box holds 1.0 mph on its GPS while his lever is a little forward; his lever to off stops the
 *              motor as always, and back forward it is 1.0 again.
 * BACK TO TROLLING: following before, G (the box rejoins the nearest part of the route ahead); holding before, the hold
 * goes on; neither, S. The speed it held before (Us<that>;) or, if it held none, Uo; (his lever drives again). Following
 * a day with the plan's speeds on, the plan's speed comes with G (planSpeedNow in autopilot-panel.js).
 *
 * THE PRESS IS THE BITE'S TIME. It goes into the box's day log as "FISH on" with the ECHOMAP's place, depth and water
 * temperature at that second, which the PC's trip reader takes as a bite (trip_reader.py). 12/18: "more than likely a
 * missed bite is still going to get that button press... because i am going to press then set the hook".
 */

export const FISH_MPH = 1.0;   // his: "cuts the throttle to 1mph"

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

/** What a press sends and what it keeps to put back: {cmds, was: {mode, cruise, setMph}}. `s` is autopilot-status.js's. */
export function fishOn(s) {
  const sp = s.speed || {};
  const was = { mode: s.mode, cruise: !!sp.cruise, setMph: sp.cruise && fin(sp.setMph) ? sp.setMph : null };
  const steering = s.mode === 'holding' || s.mode === 'following';
  return { cmds: [...(steering ? ['H', 'H'] : ['H']), `Us${FISH_MPH.toFixed(1)};`], was };
}

/** What Back to trolling sends. `planSpeed`: following a day whose plan speeds come with Follow. */
export function fishBack(fish, { planSpeed = false } = {}) {
  const was = (fish && fish.was) || { mode: 'off', cruise: false, setMph: null };
  const cmds = [];
  if (was.mode === 'following') cmds.push('G');
  else if (was.mode !== 'holding') cmds.push('S');
  if (was.mode === 'following' && planSpeed) return cmds;
  cmds.push(was.cruise && fin(was.setMph) ? `Us${was.setMph.toFixed(1)};` : 'Uo;');
  return cmds;
}

/** The day log's line for a press: "FISH on 34.37544,-80.73054 31.5ft 56.7F" (what the ECHOMAP had that second). */
export function fishLogLine(ec, box = {}) {
  const lat = fin(ec && ec.lat) ? ec.lat : fin(box.lat) ? box.lat : null;
  const lon = fin(ec && ec.lon) ? ec.lon : fin(box.lon) ? box.lon : null;
  const parts = ['FISH on'];
  if (lat != null && lon != null) parts.push(`${lat.toFixed(5)},${lon.toFixed(5)}`);
  if (ec && fin(ec.depthM)) parts.push(`${(ec.depthM * 3.28084).toFixed(1)}ft`);
  if (ec && fin(ec.tempC)) parts.push(`${(ec.tempC * 9 / 5 + 32).toFixed(1)}F`);
  return parts.join(' ');
}

/** What the panel says while fish mode is on. */
export function fishText(fish, s, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - fish.t) / 60000));
  const sp = s.speed || {};
  const held = sp.cruise && fin(sp.setMph) ? `${sp.setMph.toFixed(1)} mph` : 'speed not held';
  return `Fish on ${min ? `${min} min` : 'just now'} · ${held} · going straight. Your lever to off stops the motor to land it.`;
}
