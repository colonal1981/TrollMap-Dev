/**
 * plan-tracks.js — a v2 plan, materialised into the tracks and waypoints the export path reads.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * WHY THIS EXISTS
 * ---------------
 * 2026-08-09. Ryan's generated plan described 10.0 miles of trolling across two legs and
 * exported this:
 *
 *     "gpx": { "waypoints": 2, "tracks": 0, "trackPoints": 0, "trackList": [] }
 *
 * The geometry was never missing. `assemblePlan()` puts every metre of it on
 * `plan.legs[].coordinates`, and the whole plan sits on `window._planV2`. Nothing ever copied
 * it anywhere the export could see. `collectPlan()` (plan-builder.js) reads `state.DATA.tracks`
 * and nothing else, and the only writers of that array were on v1's handler, which is not bound.
 * So the plan could not be loaded onto the ECHOMAP and followed, which is the entire point.
 *
 * PLAN_SCHEMA_V2.md says the day is read through `planRoute(plan)` and that "GPX export uses
 * this". That clause is satisfiable by doing nothing, and nothing is what happened. This module
 * is the twenty lines it was missing: one track per leg, in leg order, built from that leg's own
 * coordinates, plus the launch and one waypoint per stop.
 *
 * ONE TRACK PER LEG, NOT ONE FOR THE DAY. `planRoute()` concatenates the day into a single line,
 * which is right for drawing and wrong for the unit: on a 4-inch chartplotter a leg is what you
 * follow, and a leg you can select, hide and follow separately is worth more than one polyline
 * named after the whole morning. `planRoute()` stays the concatenation for anything that wants
 * the day as one line.
 *
 * Names are short on purpose — `L1 · 16.1 ft`, `T2 · transit`. The 93sv truncates, and a name
 * that truncates to "Leg 1 — 5.0 mi · 24 ft li…" tells you nothing at the point you are reading
 * it, which is at 2 mph in the dark.
 *
 * The run-id tagging is the pattern smart-plan-route.js already worked out on 2026-08-09: every
 * track and waypoint from one call carries the same `planRunId`, the id is published on
 * `window._smartPlanRunId`, and `isSmartPlanTrack()` in smart-plan.js refuses to match anything
 * carrying the current one. Without it the cleaner, whose only job is wiping the PREVIOUS run,
 * deletes the run that just finished — which is how v2 built four tracks and shipped zero.
 */

import { state } from '../core/state.js';
import { LEG_COLORS, LOOP_COLORS, TRANSIT_COLOR, RETURN_COLOR, loopColor, loopOf } from './plan-to-timeline.js';
import { todayDepthFt } from '../utils/water-conditions.js';
import { trollGroups } from '../utils/one-troll.js';

// ── EVERY DEPTH THAT GOES ON THE UNIT IS TODAY'S ─────────────────────────────────────────────
//
// The numbers below come off Garmin's chart, and every one of them is put on the ECHOMAP to be
// read against the SOUNDER, which reads the water that is there. (The chart was taken to be at
// full pool until 2026-09-27; measured on Wateree it is not. `drawdownFt` is now the lake against
// the chart's own level -- see poolOffsetFt() and js/data/chart-levels.js.) Ryan's 9/27 Murray
// export, with the lake 5.56 ft down: "ledge 47ft" over 41 ft of water, "L1 · 34 ft" over a
// median of 28, and the Contour alarm cue "L1 29-39ft" set around water that was not there -- an
// alarm band the boat would have sat under the whole pass. `drawdownFt` is stamped on each troll
// leg by assemblePlan() from the lake's measured level; where it is absent the chart stands.
const legDrawdown = (leg) => {
  const d = leg && leg.drawdownFt != null ? Number(leg.drawdownFt) : NaN;
  return Number.isFinite(d) && d !== 0 ? d : null;
};
const todayOnLeg = (leg, ft) => todayDepthFt(ft, legDrawdown(leg));

/**
 * The colour a leg draws in, on the map and on its card. One palette, one function, so a line on
 * the water and a card on the screen cannot drift apart.
 *
 * @param {object} leg
 * @param {number} trollOrdinal 0-based count of TROLL legs before this one; ignored for transits
 */
export function legColor(leg, trollOrdinal = 0) {
  if (!leg) return TRANSIT_COLOR;
  if (leg.type === 'transit') return leg.role === 'return' ? RETURN_COLOR : TRANSIT_COLOR;
  return loopColor(leg) || LEG_COLORS[trollOrdinal % LEG_COLORS.length];
}

/**
 * Plan coordinates are [lon, lat] (GeoJSON order, the order every geometry in the packs uses).
 * Everything in `state.DATA` is [lat, lon]. That flip is the single most likely place for this
 * to go quietly wrong — a flipped route still draws, just in Kansas — so it happens here, once.
 */
const toLatLon = (coords) => (coords || []).map(([lon, lat]) => [lat, lon]);

const trim = (s, n) => {
  const t = String(s == null ? '' : s).trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// ── WHAT HIS UNIT KEEPS OF A NAME ─────────────────────────────────────────────────────────────
//
// Read off his own ECHOMAP, 2026-09-28. The ADM it exported (28Sep26_Trip\ADMEXPORT.ADM) stores a
// waypoint's name in 10 bytes and its comment in 20, a route's name in 15 and a track's in 20, and
// the GPX it exported beside it agrees: 34 of its 61 waypoint names come back exactly 10 characters
// long -- `S1.1 · doc`, `dock clust`, `obstructio`. The note (<desc>) has no field at all and never
// reaches the unit. So `L3 start 27-37ft` read `L3 start 2` on his screen and `point dry-33ft` read
// `point dry-`: the part he acts on was the part cut off.
//
// Offered the part he acts on first in the ten and the twenty-character comment as a second line,
// he said "sure". What does not fit is spelled out in the comment, and the whole note stays in the
// app.
export const UNIT_CHARS = { name: 10, comment: 20, route: 15, track: 20 };

/** The first candidate that fits in `n` characters; if none does, the last one cut to `n`. */
export function fitUnit(candidates, n) {
  const c = (candidates || []).filter((s) => s != null && s !== '')
    .map((s) => String(s).replace(/\s+/g, ' ').trim());
  if (!c.length) return '';
  return c.find((s) => s.length <= n) ?? c[c.length - 1].slice(0, n).trim();
}

/** `L1 · 16.1 ft` / `T2 · transit`. Readable at a glance on a 4-inch screen. */
export function trackName(leg) {
  if (!leg) return '';
  // The run home is the leg he most needs to find on the unit at 19:00, so it says so rather
  // than being the third thing called "transit".
  if (leg.type === 'transit') return `${leg.id} · ${leg.role === 'return' ? 'home' : 'transit'}`;
  // WHOLE FEET, BECAUSE THE UNIT EATS THE PERIOD. Ryan photographed the route list on the 93sv,
  // 2026-08-26: `L1 · 15.1 ft` renders as `L1 151 FT` -- separator gone, decimal gone, upcased --
  // while `T1 · transit` two rows above it keeps both. A name that reads 151 on the fifteen-foot
  // line is worse than no name at all, and it is read at 2 mph in the dark.
  //
  // Nothing is lost by rounding. `depth_ft` is already a display rounding of `depth_dm`, the
  // authoritative integer -- build_trolling_runs.py: "the contours are metric-derived, so round
  // foot values mostly do not exist... near twelve feet the charted lines are 11.2 ft (34 dm) and
  // 12.1 ft (37 dm) and there is nothing between them." A tenth of a foot was never a real
  // distinction; it was a decimal point standing between him and the right number.
  // SAY WHEN IT IS THE SAME WATER AGAIN. A leg fished back is a separate leg with its own id and
  // its own track, so two rows on the unit would otherwise read `L1 21 FT` / `L2 21 FT` and look
  // like a coincidence of depth rather than a turn at the end of the pass. Even passes run the
  // opposite direction to the first, so "back" is literally what they are; odd ones are the
  // original direction again. Both stay inside the 24 characters the 93sv shows.
  const again = leg.pass > 1 ? (leg.pass % 2 === 0 ? ' back' : ' again') : '';
  return leg.depthFt != null
    ? `${leg.id} · ${Math.round(Number(todayOnLeg(leg, leg.depthFt)))} ft${again}`
    : `${leg.id} · troll${again}`;
}



// -- NOTHING HERE ALARMS, AND NOTHING HERE CAN BE MADE INTO A BOUNDARY ---------------------------
//
// Until 2026-11-28 this file wrote a small triangle per leg start, stop and lure change as a GPX
// route ("cue lines"), for him to turn into boundaries on the unit, and adm.js wrote the same as an
// ADM boundary file for the card; every leg start had a green flag carrying the Contour alarm band
// and a red flag at its end. Ryan, 11/28, with the phone where he can see it all day: "we can
// actually use popups instead of boundaries to tell me where the casting stops are or speed changes
// or pretty much any change in the app", then "lets build that... make sure the boundary files and
// routes that could build them go away as well". So the cue lines, the ADM writer and the leg flags
// are gone, and the phone says each of those things a minute before the place (plan-popups.js,
// shown by the steering panel). The unit gets the tracks, the launch, each casting stop and the options (12/30:
// no charted structure and no lure-change pins; see planWaypoints()).

/**
 * The Contour alarm's half-width, in feet. Ryan, 2026-08-26: "i would probably give at least 5 ft
 * offset because i am hand steering." That is not a taste and not a guess -- it is the width of
 * the error he puts in himself, quoted from the man doing the steering. The same pair of numbers
 * sets `Sonar Setup > Alarms > Contour` (Shallow, Deep) and `Layers > Chart > Depth > Depth
 * Shading`, so one band is heard and seen.
 */
export const HAND_STEER_BAND_FT = 5;

/**
 * One track per leg, in leg order. Pure — no state, no window.
 *
 * A leg with fewer than two vertices still produces a track, so the count always matches
 * `plan.legs.length`. A leg with no geometry is a `validatePlan()` problem and belongs on the
 * screen as one, not silently absent from the export.
 */
export function planTracks(plan, runId = null) {
  // ONE TROLL IS ONE TRACK (12/1, one-troll.js): its lap legs in one line, one colour, named for the troll and the
  // water it holds -- "Troll · 20-43 ft" -- on the map and on the unit. Every other leg is its own track as before.
  const legsAll = (plan && plan.legs) || [];
  // the colour the leg's card has: counted over the troll legs before it, as plan-to-timeline.js counts them
  const trollBefore = (i) => legsAll.slice(0, i).filter((l) => l && l.type === 'troll').length;
  const groups = trollGroups(legsAll);
  const groupAt = new Map(groups.map((g, k) => [g[0], { g, k }]));
  const inGroup = new Set(groups.flatMap((g) => g.slice(1)));
  const out = [];
  legsAll.forEach((leg, i) => {
    if (inGroup.has(i)) return;
    const grp = groupAt.get(i);
    if (grp) {
      const gl = grp.g.map((j) => legsAll[j]);
      const pts = [];
      for (const l of gl) {
        const ll = toLatLon(l.coordinates);
        const tail = pts[pts.length - 1];
        pts.push(...(tail && ll.length && tail[0] === ll[0][0] && tail[1] === ll[0][1] ? ll.slice(1) : ll));
      }
      const lows = gl.map((l) => Number(l.depthMinFt ?? l.depthFt)).filter(Number.isFinite);
      const highs = gl.map((l) => Number(l.depthMaxFt ?? l.depthFt)).filter(Number.isFinite);
      const lo = lows.length ? Math.round(Number(todayOnLeg(leg, Math.min(...lows)))) : null;
      const hi = highs.length ? Math.round(Number(todayOnLeg(leg, Math.max(...highs)))) : null;
      const name = `Troll${groups.length > 1 ? ` ${grp.k + 1}` : ''}${lo != null && hi != null ? ` · ${lo === hi ? lo : `${lo}-${hi}`} ft` : ''}`;
      out.push({
        name, pts, scoutRoute: true, smartPlan: true, planRunId: runId,
        planStep: 'troll', legRole: null, legId: leg.id, legIndex: i, trollLegIds: gl.map((l) => l.id),
        color: legColor(leg, trollBefore(i)), dashed: false, loopHome: false,
        startM: leg.startM, lengthM: gl.reduce((a, l) => a + (Number(l.lengthM) || 0), 0),
        ...(leg.depthFt != null ? { depthFt: leg.depthFt } : {}),
      });
      return;
    }
    out.push(oneTrack(leg, i));
  });
  return out;

  function oneTrack(leg, i) {
    const t = {
      name: trackName(leg),
      pts: toLatLon(leg.coordinates),
      scoutRoute: true, smartPlan: true, planRunId: runId,
      planStep: leg.type, legRole: leg.role || null, legId: leg.id, legIndex: i,
      // THE COLOUR TRAVELS WITH THE TRACK. renderMap() used to derive one by matching the track
      // NAME against v1's phase names, which no v2 track has, so every leg of every v2 plan drew
      // in the same fallback magenta -- troll, deadhead and the run home indistinguishable.
      color: legColor(leg, leg.type === 'troll' ? trollBefore(i) : 0),
      dashed: leg.type === 'transit',
      // A loop's way home: dashed on the map, drawn as fishing (it is), in its loop's darker shade.
      loopHome: (loopOf(leg) || {}).half === 'back',
      startM: leg.startM, lengthM: leg.lengthM,
    };
    if (leg.depthFt != null) t.depthFt = leg.depthFt;
    return t;
  }
}

/**
 * The launch, then one waypoint per stop at its own `at`, in the order the boat meets them. Nothing else of the plan's
 * goes on the unit as a waypoint (12/30). Ryan on Moultrie, of the 87 the day's plan put there (38 ledges, 13 holes, the
 * road beds, humps, points and bridges), each picked out by hand in ActiveCaptain and on the ECHOMAP to keep his own
 * marks: "Clutter... Right now I am just trolling. Casting stops could be a waypoint but it just needs to say casting
 * stop lol the phone can tell me what is and how to fish it", and "Launch is ok especially if the ramp isn't already on
 * the echomap. Lure changes not needed that can be a popup on the phone now". A stop is `Cast stop1` in the unit's ten
 * characters and `Casting stop 1` in its comment; what to cast at and how is on the phone.
 */
export function planWaypoints(plan, launch = null, runId = null) {
  const out = [];
  let stopNo = 0;
  if (Array.isArray(launch) && Number.isFinite(launch[0]) && Number.isFinite(launch[1])) {
    out.push({ name: 'Launch', lat: launch[1], lon: launch[0], sym: 'Boat Ramp',
               role: 'launch_ramp', scoutWaypoint: true, planRunId: runId });
  }
  // NO FLAG AT A LEG'S START OR END. They were there to Go To and to carry the Contour alarm band to
  // set (9/27); the steering box takes him along the legs and the phone says what changes at each
  // start (plan-popups.js). Ryan, 11/28: "lets build that".
  for (const leg of ((plan && plan.legs) || [])) {
    for (const s of (leg.stops || [])) {
      const at = Array.isArray(s.at) && s.at.length === 2 ? s.at : null;
      if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
      stopNo += 1;
      out.push({
        name: fitUnit([`Cast stop ${stopNo}`, `Cast stop${stopNo}`, `Cast ${stopNo}`], UNIT_CHARS.name),
        cmt: fitUnit([`Casting stop ${stopNo}`], UNIT_CHARS.comment),
        lat: at[1], lon: at[0], sym: 'Fishing Area',
        // `castingStop` is what parsers.js:111 turns into the GPX type CAST and what
        // smart-plan-ui.js filters on, so a stop written here replaces the one it would make
        // rather than sitting beside it.
        castingStop: true, scoutWaypoint: true, planRunId: runId,
        legId: leg.id, stopId: s.id, atM: leg.startM + s.atM,
        // Today's, like the name: the GPX comment is read against the sounder too.
        depth: s.depthFt != null ? todayOnLeg(leg, Number(s.depthFt)) : null,
        chartDepth: s.depthFt ?? null,
        structureType: s.structureType || null,
        tacticalNote: s.why || s.presentation || '',
      });
    }
  }
  return out;
}

// ── HIS OWN MARKS, BACK ON THE UNIT (1/1/27) ────────────────────────────────────────────────────────────
//
// Ryan: "when I hit send the plan the gpx I get can have all those previous points and the new from the plan?", of his
// marks on that water (garmin-marks.js hisMarksOnWater(), which says whose and why). They go only in the GPX Send the plan
// saves, never on the app's map ("no map dots for depths, temperatures or fish").
//
// THE NAME IS WHEN HE MARKED IT, `1230 1125` (month, day, hour, minute, local): his ECHOMAP gives the lowest number free,
// so 12/30's 0004 and 1/1's 0004 were two places under one name. The comment says what it was and the sounder's depth and
// water there, `Sonar 45ft 51F`, in the unit's twenty. The time, depth and water go in as his ECHOMAP writes its own
// (<time>, gpxx:Depth in metres, gpxx:Temperature in C); whether the unit keeps depth and water on a point loaded from a
// file is not known yet.

const MARK_WORDS = {
  missed_bite: ['Missed bite', 'Miss'],
  fish_on_sonar: ['Fish on sonar', 'Sonar'],
  hazard: ['Hazard', 'Hazard'],
};
const MARK_SAY = { missed_bite: 'Missed bite', fish_on_sonar: 'Fish on sonar', hazard: 'Hazard' };

/** His marks (hisMarksOnWater()) as waypoints for the unit. */
export function markWaypoints(marks) {
  const p2 = (n) => String(n).padStart(2, '0');
  const used = new Set();
  const out = [];
  for (const m of marks || []) {
    if (!m || !Number.isFinite(m.lat) || !Number.isFinite(m.lon) || !Number.isFinite(m.epochS)) continue;
    const d = new Date(m.epochS * 1000);
    let name = `${p2(d.getMonth() + 1)}${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())}`;
    for (let k = 0; used.has(name) && k < 25; k++) name = `${name.slice(0, 9)}${String.fromCharCode(98 + k)}`;
    used.add(name);
    const [long, short] = MARK_WORDS[m.label] || ['Mark', 'Mark'];
    const ft = Number.isFinite(m.depthFt) ? `${Math.round(m.depthFt)}ft` : '';
    const f = Number.isFinite(m.waterTempF) ? `${Math.round(m.waterTempF)}F` : '';
    const rest = [ft, f].filter(Boolean).join(' ');
    const h = d.getHours(), when = `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${((h + 11) % 12) + 1}:${p2(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
    out.push({
      name,
      cmt: fitUnit([`${long} ${rest}`, `${short} ${rest}`, `${short} ${ft}`, short], UNIT_CHARS.comment),
      lat: m.lat, lon: m.lon, sym: 'Fishing Area',
      time: d.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      depthM: Number.isFinite(m.depthFt) ? Math.round(m.depthFt * 0.3048 * 100) / 100 : null,
      tempC: Number.isFinite(m.waterTempF) ? Math.round(((m.waterTempF - 32) * 5 / 9) * 100) / 100 : null,
      tacticalNote: [`${MARK_SAY[m.label] || 'His mark'}, ${when}`,
        Number.isFinite(m.depthFt) ? `${m.depthFt} ft` : '', Number.isFinite(m.waterTempF) ? `${m.waterTempF} F` : '']
        .filter(Boolean).join(', '),
      hisMark: true,
    });
  }
  return out;
}

// ── THE DAY'S OTHER OPTIONS, ON THE UNIT ──────────────────────────────────────────────────────
//
// Ryan, 2026-10-05, on the day laid as options (plan-options.js): Option 1 is the day, the rest are
// water like his fish's, numbered -- *"i do need it in the app once we actually build this out"*.
// The plan is built from Option 1, so its legs are the L tracks above; every other option goes on
// the unit as a track of its own named for its number and the depth it holds, with a flag where it
// starts for Go To. On the water he can take another without the phone.
//
// `Flag, Yellow`: a flag is a place a line starts (green a leg's, red its end, blue a charted mark
// with no depth), and yellow is the one flag in his picker's grid nothing else here uses.
export const OPTION_SYMBOL = 'Flag, Yellow';

/** An option's colour: its kind's, so water like the water of one of his places reads as that place's. */
export function optionColor(op) {
  return LOOP_COLORS[(Math.max(0, Number(op && op.kind) || 0)) % LOOP_COLORS.length][0];
}

/** The round number an option is drawn under, on the loop's map and the plan's. */
export function optionBadge(n, color) {
  return `<div style="width:22px;height:22px;border-radius:50%;background:${color};color:#0b1622;border:2px solid #0b1622;`
    + `box-shadow:0 0 0 2px rgba(255,255,255,.75);font:800 12px/18px system-ui,sans-serif;text-align:center">${Number(n) || ''}</div>`;
}

/** `22-32`: the depth an option holds, whole feet (the unit eats the period); null on a river's deepest water. */
function optionBand(op) {
  const b = op && Array.isArray(op.band) ? op.band.map((v) => Math.round(Number(v))) : null;
  return op && op.bandFrom !== 'deepest' && b && b.every(Number.isFinite) ? `${b[0]}-${b[1]}` : null;
}

/** `Option 2 · 22-32 ft`, within the twenty characters his unit keeps of a track's name. */
export function optionTrackName(op) {
  const b = optionBand(op);
  return b ? fitUnit([`Option ${op.n} · ${b} ft`, `Option ${op.n} ${b}ft`, `Option ${op.n}`], UNIT_CHARS.track)
    : fitUnit([`Option ${op.n} · deepest`, `Option ${op.n}`], UNIT_CHARS.track);
}

/** The option with its number from a track's name -- `Option 2 · 22-32 ft` -- in `options`; null if none. */
export function optionOfTrack(name, options) {
  const m = /^Option (\d+)\b/.exec(String(name || ''));
  return m ? (options || []).find((op) => op && op.n === Number(m[1])) || null : null;
}

/** Every option but the first (the day the plan is built from) as a track, in number order. */
export function optionTracks(options, runId = null) {
  return (options || []).filter((op) => op && op.n > 1 && Array.isArray(op.coords) && op.coords.length > 1)
    .map((op) => ({
      name: optionTrackName(op),
      pts: toLatLon(op.coords),
      scoutRoute: true, smartPlan: true, planRunId: runId,
      planStep: 'option', legRole: null, legId: `Option ${op.n}`,
      option: op.n, like: !op.own,
      color: optionColor(op),
      lengthM: op.lengthM,
    }));
}

/**
 * A flag on each option's own water -- its lap, or the head of the depth it turns at: `Option 2`, its
 * band in the comment. Not where it starts: every option is laid from the ramp and starts where the lines
 * go in, the same place for all of them (Ryan, 10/6: "i troll all the way there").
 */
export function optionWaypoints(options, runId = null) {
  return (options || []).filter((op) => op && op.n > 1 && Array.isArray(op.coords) && op.coords.length > 1)
    .map((op) => {
      const b = optionBand(op);
      const at = Array.isArray(op.at) ? op.at : op.coords[0];
      return {
        name: fitUnit([`Option ${op.n}`], UNIT_CHARS.name),
        cmt: fitUnit(b ? [`${b}ft ${op.own ? 'your fish' : 'like your fish'}`, `${b}ft ${op.own ? 'yours' : 'like yours'}`, `${b}ft`]
                       : ['deepest water'], UNIT_CHARS.comment),
        lat: at[1], lon: at[0], sym: OPTION_SYMBOL,
        scoutWaypoint: true, planRunId: runId,
        legId: `Option ${op.n}`, option: op.n,
        tacticalNote: `option ${op.n}: ${op.own ? 'water your fish came from' : 'water like the water your fish came from'}`
          + (b ? `, holding ${b} ft` : ', in the deepest water'),
      };
    });
}

/**
 * Replace this run's tracks and waypoints in `state.DATA`, leaving the user's own loaded GPX
 * alone. Returns what it wrote, so the caller can report it and a test can assert on it.
 *
 * @param {object} plan       from assemblePlan()
 * @param {object} [o]
 * @param {number[]} [o.launch] [lon, lat] of the ramp
 * @param {object} [o.win]    where to publish the run id (the browser passes `window`)
 * @param {object[]} [o.options] a day laid as options: plan-options.js's `options`, the first the day
 */
export function materialisePlan(plan, o = {}) {
  const runId = o.runId || `sp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const win = o.win || (typeof window !== 'undefined' ? window : null);
  if (win) win._smartPlanRunId = runId;

  if (!state.DATA) state.DATA = {};
  if (!Array.isArray(state.DATA.tracks)) state.DATA.tracks = [];
  if (!Array.isArray(state.DATA.waypoints)) state.DATA.waypoints = [];
  if (!Array.isArray(state.DATA.routes)) state.DATA.routes = [];

  const planWps = planWaypoints(plan, o.launch, runId);
  // A day laid as options carries the others beside its own legs (see optionTracks()).
  const tracks = [...planTracks(plan, runId), ...optionTracks(o.options, runId)];
  const waypoints = [...planWps, ...optionWaypoints(o.options, runId)];

  // Everything this app generated goes; everything the user loaded stays.
  state.DATA.tracks = [...state.DATA.tracks.filter((t) => !t.scoutRoute && !t.smartPlan), ...tracks];
  state.DATA.waypoints = [...state.DATA.waypoints.filter((w) => !w.scoutWaypoint && !w.castingStop
                                                                && !w.chartMark),
                          ...waypoints];
  // NO ROUTES OF OURS. The plan wrote cue lines here, routes he turned into boundaries on the unit, until 11/28; a
  // plan built before then may have left some, and they go with the rest of the last run.
  state.DATA.routes = state.DATA.routes.filter((r) => !r.smartPlan);

  return { runId, tracks: tracks.length, waypoints: waypoints.length,
           trackPoints: tracks.reduce((a, t) => a + t.pts.length, 0) };
}
