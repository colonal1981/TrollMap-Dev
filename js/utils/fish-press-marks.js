/**
 * fish-press-marks.js -- the Fish button's presses in the box's day log, as the catch drop's marks.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-21, home from Moultrie with no GPX off the ECHOMAP: "do i just add the fish pics to the journal
 * since there is no gpx?", and on the two ways offered (the day log's presses read by the drop, the photos carried
 * to the PC by the app): "yeah go ahead and build both of those".
 *
 * Since 12/19 a press of Fish on writes "13:13:21.675 FISH on 33.25929,-79.99845 49.5ft 53.8F" into the day log
 * (fishLogLine() in fish-mode.js): the ECHOMAP's place, depth and water at that second -- what his ECHOMAP waypoint
 * at the bite held. So each press is a mark here, in the shape parseGPX() gives a waypoint, and the drop anchors the
 * photos after it exactly as it does a waypoint's (catch-waypoints.js).
 *
 *   - THE DAY is the log file's name (trollmap_autopilot_log_2026-12-21 (12).txt); a line has only the phone's clock
 *     time, read as this browser's local time, the way the photos' EXIF times are.
 *   - EACH PRESS ONCE. The phone saves the day log again and again through the day, each save holding the day so
 *     far, so one press is in most of the files. Two marks with one time would be read as loaded onto the unit and
 *     dropped (markedWaypoints()), so a press must come back once.
 *   - A GPX MARK FOR THE SAME BITE WINS. A press within SAME_BITE_S seconds and SAME_BITE_M metres of a waypoint in
 *     a GPX in the same drop is that waypoint (21DEC2026_FISH.GPX was written from these same lines). My numbers.
 *   - A press with no place (no ECHOMAP and no box GPS that second) is still a mark: it says when the bite was, and
 *     the catch takes the photo's position.
 *
 * Pure: no DOM, runs under node:test.
 */

// The receiver keeps a same-named file with other bytes as "..._2.txt", so anything may follow the day but a digit.
const LOG_NAME = /^trollmap_autopilot_log_(\d{4})-(\d{2})-(\d{2})(?!\d)[^\\/]*\.txt$/i;
const NUM = '(-?\\d+(?:\\.\\d+)?)';
const FISH_LINE = new RegExp(`^(\\d\\d):(\\d\\d):(\\d\\d)(?:\\.(\\d+))?\\s+FISH on\\b(?:\\s+${NUM},${NUM})?(?:\\s+${NUM}ft)?(?:\\s+${NUM}F)?`);

export const SAME_BITE_S = 5;
export const SAME_BITE_M = 50;

const num = (s) => (s == null || s === '' ? null : Number(s));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** True for the box's day log as the phone saves it: trollmap_autopilot_log_2026-12-21 (12).txt. */
export function isDayLog(name) {
  return LOG_NAME.test(String(name || ''));
}

/** The day a day log is for, from its name: {y, m, d}, or null. */
export function logDay(name) {
  const m = LOG_NAME.exec(String(name || ''));
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

/**
 * Every Fish press in one day log's text, as waypoints: {lat, lon, name, sym, time, depthM, tempC, file, source}.
 * `time` is ISO (UTC) from the line's local clock time on `day`; depth in metres and water in C, as Garmin writes them.
 */
export function fishPresses(text, day, file = '') {
  const out = [];
  if (!day) return out;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line.indexOf('FISH on') < 0) continue;
    const m = FISH_LINE.exec(line);
    if (!m) continue;
    const ms = m[4] ? Math.round(Number(`0.${m[4]}`) * 1000) : 0;
    const at = new Date(day.y, day.m - 1, day.d, Number(m[1]), Number(m[2]), Number(m[3]), ms);
    const ft = num(m[7]), f = num(m[8]);
    out.push({
      lat: num(m[5]), lon: num(m[6]),
      name: `Fish ${m[1]}:${m[2]}`,
      sym: 'Fishing Area',
      time: at.toISOString(),
      depthM: ft == null ? null : ft * 0.3048,
      tempC: f == null ? null : (f - 32) * 5 / 9,
      file,
      source: 'fish_press',
    });
  }
  return out;
}

/** Metres between two points, flat-earth: fine at a few hundred metres. */
function metres(a, b) {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.hypot(x, y) * 6371000;
}

/**
 * The presses in a drop's day logs, each once, oldest first, leaving out a press that a GPX waypoint in the same
 * drop already marks. logs: [{name, text}]; gpx: parseGPX()'s waypoints.
 * Returns {marks, presses (each once), sameAsGpx}.
 */
export function marksFromDayLogs(logs, gpx = []) {
  const byTime = new Map();
  for (const { name, text } of logs || []) {
    for (const p of fishPresses(text, logDay(name), name)) {
      const t = Date.parse(p.time);
      if (!byTime.has(t)) byTime.set(t, p);
    }
  }
  const timed = (gpx || []).map((w) => ({ w, t: Date.parse((w && w.time) || '') })).filter((x) => Number.isFinite(x.t));
  const marks = [];
  let sameAsGpx = 0;
  for (const [t, p] of [...byTime.entries()].sort((a, b) => a[0] - b[0])) {
    const twin = timed.some(({ w, t: wt }) => Math.abs(wt - t) <= SAME_BITE_S * 1000
      && (!isNum(p.lat) || !isNum(p.lon) || !isNum(w.lat) || !isNum(w.lon) || metres(p, w) <= SAME_BITE_M));
    if (twin) sameAsGpx++;
    else marks.push(p);
  }
  return { marks, presses: byTime.size, sameAsGpx };
}
