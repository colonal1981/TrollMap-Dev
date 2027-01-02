/**
 * plan-areas.js -- THE DAY IS SPENT IN THE AREAS THE REPORTS NAME, NOT TURNED AT THEM.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-06, on the loops laid through the report places from Short Stay on Moultrie: "we shouldn't let the
 * route length dictate trolling speed... faster you go the shallower the sinking lures run... why is that loop is so
 * long does it need to be that long... do all 3 loops need to be ran", and "just because a place is mentioned in a
 * report why would there be a turn there? that part confuses me". Then, of the dam and the Bonneau flats: "i feel like
 * honestly those are 2 different areas to concentrate in". And of the run between them: "if i am going to run out
 * somewhere lets do it at about 3 mph and during that time put 2 deep diving crankbaits that match the fishing depth
 * and allowable depth for that run... 3mph is slow enough that the crankbaits won't blow out and striper will hit a
 * bait moving that fast if they are hungry lol". Shown a sample of the day laid that way (two areas, three ways to
 * spend Sunday): "yeah that works... i think...".
 *
 * So, where the reports name places for his fish around this date:
 *   - EACH PLACE IS AN AREA, a choice with its distance and time BY WATER from the ramp: the water within AREA_R_M of
 *     the place, at the depth the reports put his fish over, outside the keep-out zones.
 *   - THE DAY IS SPENT IN THE AREA. Laps on the reports' depth line, round the area and back to where the run came in,
 *     out one side and back the other (the loop he trolls, trollLoop()), and a second lap a steering band deeper or
 *     shallower; gone round again until it is time to go home. No filler loop: the time a lap does not fill is said
 *     as his.
 *   - A RUN IS TROLLED AT RUN_MPH WITH TWO DEEP DIVERS, chosen from his crankbaits for the run's floor and the fish's
 *     depth (runDivers()). Lines up out of the cove; in where the water holds deep enough for them the rest of the way.
 *   - THE OPTIONS are each area all day and, where two areas fit, both: the nearer first, then the run across, then
 *     home from the farther.
 *
 * Then, the same evening: "lets try the bigger area so that i am not doing 10 laps right in front of the dam... i might
 * go crazy". The area is 1.5 miles round the place, and the day in it is different loops on new water before any is
 * gone round again (loopCandidates(), chooseLoops(), lapsIn()).
 *
 * My choices inside it, not his: 1.5 miles (his "bigger"; 3/4 mile before); a loop turns no more than 1,700 m round its
 * line from its start, and its way out keeps to its line for three quarters of it; the lines are the middle of the
 * reports' water and a steering band either side inside it; starts 700 m apart, a loop each way from one; the nearest
 * loop with half its water new next; back the way they came once all are fished; the run prefers water at the reports' depth and goes shallower only where it must; of the pairs of divers
 * that reach the fish's depth and keep 85% of the most of the run any pair could troll, the nearest the fish, then the
 * deeper; a run under 800 m trolled is run with the lines up; "both" splits the time in the areas in half, in whole laps.
 *
 * Pure: no DOM, no fetch. The caller hands in parsed GeoJSON.
 */
import { depthGrid, shortestFrom, pathTo, straighten, trollLoop, densify } from './plan-troll-loop.js';
import { metresBetween, minutesFor } from './plan-candidates.js';
import { TROLL_MPH, TRANSIT_MPH } from './plan-water.js';
import { HAND_STEER_BAND_FT } from './plan-tracks.js';
import { LURE_KNOWLEDGE, ratedDepthOf } from '../data/lure-knowledge.js';
import { wideTurnsOnLegs, wideRing, sharedPoint, ringStartingAt, shallowestAlong } from './plan-turns.js';
import { SAME_WAY_DEG } from './turn-spots.js';
import { corridorOf, distanceFrom, heldLine, heldLineEased, heldEaseSteps, farTurns, turnSooner, rangeAlong, lineOf, HELD_STEP_M, HELD_MAX_TURN_DEG, BESIDE_MAX_M } from './plan-held.js';
import { distanceFromLines, heldGraph, FISHED_M } from './plan-held.js';
import { sweepWaves, windRank, fromRamp, minuteOfDay, sweepWindSaid, quitSaid, windEndSaid } from '../utils/sweep-wind.js';

/**
 * An area is the water within this of the place a report names: 1.5 miles. It was 3/4 mile, and in front of Pinopolis
 * Dam that held 48 acres of the reports' 30-43 ft water, a strip along the dam side of the basin: a day of ten laps on
 * the same two loops. Ryan, 11/6: "lets try the bigger area so that i am not doing 10 laps right in front of the
 * dam... i might go crazy", after "I dont know how close to the dam the guides call by the dam... i think we might be
 * being a little too literal". At 1.5 miles it is 280 acres, the west shelf across the basin with it.
 */
export const AREA_R_M = 2414;
/** A loop's way out is at least this long: the 600 m the app holds a pass to. */
export const LAP_MIN_OUT_M = 600;
/** The most different loops looked for in one area. */
export const MAX_LOOPS = 6;
/** Where loops may start on a line, at least this far apart. */
const START_APART_M = 700;
/** Water within this of a loop already chosen is not new water. */
const COVER_M = 150;
/**
 * A move between loops shorter than this by water is a join: trolled on at the loop's speed with what is out (or
 * lines up over a shoal, loopSteps()). The same 800 m as a run (MIN_RUN_TROLLED_M): less is not worth changing baits.
 */
export const MIN_MOVE_M = 800;
/** A move with the divers may go this much farther than the shortest way by water to stay over water they clear. */
const MOVE_DETOUR = 2;
/** His run speed, with two deep divers out. */
export const RUN_MPH = 3.0;
/** How many rods go out on a run. */
export const RUN_RODS = 2;
/** Shorter than this trolled, a run is run with the lines up. */
export const MIN_RUN_TROLLED_M = 800;
/** The farthest a lap goes round its line before it turns: about an hour's lap at 2 mph, out one side and back. */
export const LAP_OUT_M = 1700;
/**
 * THE DAY IS SWEEPS FROM WHERE THE LINES GO IN (2026-11-30). Ryan, shown Monday on Wateree laid as sweeps from
 * Clearwater Cove: "if it wasn't windy today either i would have ran back down to the dam again or i would have just
 * continued north further than i turned around this time... it is also why i kind of split at the ramp... this allows
 * me to come back by the ramp for a decision... do i just do another pass south because it was productive or continue
 * north... or is the weather and the fish crappy and i just want to head to the ramp". Asked what wind is too windy to
 * cross: "its more the chop than the wind exactly... just have it offer it up and let me decide instead of trying to
 * come up with an automatic arbitrary number". And: "make sure this replaces what is currently used for routes in the
 * app". So a lap is a sweep, every one from where the lines go in: out along the line one way this far, round its far
 * end and back beside it; the next one the other way. At each far end the plan carries what he may pick instead
 * (sweepCandidates(), crossOf()): farther along the same line, by SWEEP_FARTHER_M, or across the channel and back down
 * the other bank. Nothing here picks for him; the steering panel asks (autopilot-panel.js). Mine: 2.5 km out (Monday's
 * first leg was 2.7), 1.5 km farther.
 */
export const SWEEP_OUT_M = 2500;
/** "Go farther" at a far end: this much more of the same line before it turns. */
export const SWEEP_FARTHER_M = 1500;
/**
 * NEW WATER BEFORE ANY IS GONE ROUND AGAIN (12/27, sweepsFrom()): after the first sweep each way, up to this many more each
 * way, each kept off the water the day already trolled (plan-held.js FISHED_M), and kept only where it trolls enough new
 * water over the range (NEW_RANGE_MIN_M). Each round may reach half a sweep's length farther than the last, so the near water
 * is swept first. Mine: two more each way is about as much as a day holds (and each costs seconds to lay). It first asked
 * half of a sweep to be new as well (the 11/6 loops' rule); every sweep leaves from where the lines go in, so a sweep to
 * the far side along the water of one before it failed that, and it is not asked now (newShare is kept, said, not judged).
 */
export const NEW_SWEEPS_EACH_WAY = 2;
/** Where the lines go in, the stretch every sweep leaves and comes back by: not counted as new water or old (mine). */
export const HUB_M = 400;
/**
 * ...and it trolls at least this much new water over the range, in metres, counting only what no sweep before it trolled:
 * as much as the shortest sweep the app lays at all (LAP_MIN_OUT_M out and back). Any more than that is new water, and new
 * water comes before any sweep is gone round again (his 12/27, "it makes 0 sense to repeat water").
 *
 * First built as a share of the sweep's own length over the range, held to 0.8 of the day's first sweeps' (mine). That
 * turned down the sweeps that cross the deep to the range on the other side, the crossing counted against them, and those
 * are the ones he meant: of two across the deep middle on Moultrie, *"those would be the type of crossings i meant"*. In
 * the app, laid on the reports' Pinopolis Dam area with his sonar's bottom, neither passed and the day went up the north
 * sweep again at the end (12/27). Then as 0.8 of the first sweeps' range water in metres (mine): from Ebenezer on Wylie and
 * Monticello's ramp that turned down sweeps of 1.4-1.6 km of new range water and the day went round the first sweep again.
 */
export const NEW_RANGE_MIN_M = 2 * LAP_MIN_OUT_M;
/** The frame of a sweep to new water: water already trolled costs this many times its own (mine). */
export const FISHED_COST = 4;
/** Far ends tried for each new sweep, each this far from the last tried (both mine). */
export const FAR_TRIES = 2;
export const SKIP_FAR_M = 400;
/** The line is followed this far round from where the lines go in (further where one of his turn spots is). */
const SWEEP_R_M = SWEEP_OUT_M + SWEEP_FARTHER_M + 500;
/**
 * HIS TURN SPOTS (turn-spots.js, 2026-12-01). Ryan: "Turn by default....really depends on the lake... But for wateree I
 * stop at that southern spot and turn around because I have never really caught anything closer down to the dam and the
 * water stays much deeper there", the mouth of the Lakeside Marina cove, and up the lake "i turn around by this big
 * island most of the time". A sweep that goes his spot's way turns at the water on its line nearest the spot, if that
 * water is within this of it; else it turns SWEEP_OUT_M out as before. Mine: the held line may lie this far either side
 * of its line's path plus half as much again (plan-held.js, HELD_ACROSS_M 300).
 */
export const TURN_SPOT_REACH_M = 450;
/**
 * How far past his turn spot the sweep goes straight on before it turns, so the baits come over the spot too and are not
 * swung off it by the turn: 120 ft, the longest line he lets out behind the boat (plan-prompt.js, fitInlineWeight()).
 */
export const SPOT_PAST_M = 36.6;
/** A sweep passing his turn spot farther off than this misses it (mine: one cell of the planner's grid). */
export const SPOT_MISS_M = 25;
/**
 * His turn spots are his sweeps' from his landing: they set the far ends of the area there (where his lines go in, or the
 * area at the ramp itself) wherever they are; of another area only where its sweeps go out no farther than this from the
 * spot, straight (mine: a sweep and Farther, SWEEP_OUT_M + SWEEP_FARTHER_M). 12/4, Ryan: "before i set the turn around
 * and lines in spots the plan layed the loop much faster". His island spot, set for his sweeps from Clearwater (2.6 km),
 * was also pulling the Wateree Dam area's way up the lake out to it, 5 km and past Clearwater, and laying that one sweep
 * took 61 s of a 96 s day. Past this, another area's sweep turns SWEEP_OUT_M out, as before he set any.
 */
export const TURN_SPOT_FROM_M = SWEEP_OUT_M + SWEEP_FARTHER_M;
/** The other side is read no farther than this straight out from the way out (mine). */
export const CROSS_MAX_M = 2000;
/** The other side's water is read off the way out every this many metres (mine; the held line's stations are 50 m). */
export const CROSS_STATION_M = 50;
/**
 * Where the channel runs straight into water shallower than the floor, the other side is the channel's own edge this far
 * short of it (mine: as far as the held line keeps off the floor's edge, a cell either side, and as much again); and a
 * channel is at least twice this across.
 */
export const CROSS_EDGE_M = 15;
/**
 * The other side's water read off two stations is one stretch where the two are no farther apart than this and the way
 * out between the stations (mine); and points read off up to CROSS_SKIP_M of the way out that are not, between two that
 * are, are passed over (mine).
 */
export const CROSS_JOIN_M = 250;
export const CROSS_SKIP_M = 400;
/** An Across is offered where the other side runs at least this, and at least 30% of the way out (mine). */
export const CROSS_MIN_SIDE_M = 500;
/**
 * The longest leg an Across is searched in one piece (mine; the sweeps' is HELD_MAX_LEG_M, 400 m). A longer straight leg
 * is still laid, in pieces joined; over the open water of a crossing every point is good water and every leg to 400 m
 * one to weigh, and it laid his day's Across three times slower for the same line.
 */
export const CROSS_MAX_LEG_M = 200;
/** A landing this close to where he launches is his ramp (his own spot by Clearwater Cove is 220 m from it). */
export const RAMP_SAME_M = 300;
/** At most this many two-area options, nearest together first: the bar is a list he reads on a phone. Mine. */
export const MAX_PAIR_OPTIONS = 3;
/** A deeper pair of divers is used while it keeps this much of the most of the run any pair could troll. */
const RUN_KEEP = 0.85;

const M_PER_DEG_LAT = 110540.0;
const mPerDegLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);
const lineM = (c) => { let m = 0; for (let k = 1; k < c.length; k++) m += metresBetween(c[k - 1], c[k]); return m; };
const fin = (v) => v != null && v !== '' && Number.isFinite(Number(v));

/**
 * THE RUN COMES INTO WHERE THE LINES GO IN, NOT PAST IT AND BACK (2026-12-21).
 *
 * Ryan, on Moultrie from Short Stay: "Entry into sweep 1 was horrible turned me almost all the way around in a circle
 * with lines out". The run out was ramp, 23 m, 320 m south (167°) to a point 23 m past where the lines go in, then 23 m
 * back (318°) to it; sweep 1 goes out at 209°. The grid path had gone through the deeper cell beyond the start and
 * stepped back, and the box, at the run's speed, went round that point instead of reaching it. So where a line's last
 * turn doubles back (more than a right angle), the point before its end goes and the line runs straight into the end,
 * as long as every reading along that straight line is water no shallower than `floorFt` (a point with no reading is
 * not water, so a line over a point of land keeps its bend). Again while it still doubles back.
 *
 * AND NO SHORT JOG AT THE END (2026-12-22, Wateree from Clearwater). Ryan: "Entry into sweep 1 is still broken". The run
 * came in at 248° and its last piece was a 6 m jog to 325° onto where the lines go in; at the run's end the box held
 * that last piece's heading and turned right 70° for nothing, before sweep 1 (out at 109°) sent it round. So a last
 * piece shorter than `jogM` goes too, whatever its bend, by the same water rule. 25 m (mine): about the box's turn
 * radius at a run's 3.5 mph (R19-25 in that day's log), and the grid's cell, where such a jog comes from.
 *
 * @param {number[][]} coords   [[lon, lat], ...]
 * @param {(pt:number[]) => number|null} depthAt
 * @param {{floorFt?:number, stepM?:number, jogM?:number}} [o]
 * @returns {number[][]} a new line; the same points where nothing doubles back
 */
export const RUN_END_JOG_M = 25;
export function noDoubleBackAtEnd(coords, depthAt, { floorFt = 0, stepM = 10, jogM = RUN_END_JOG_M } = {}) {
  const c = (coords || []).slice();
  const brg = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
  const holds = (a, e) => {
    const k = Math.max(1, Math.ceil(metresBetween(a, e) / stepM));
    for (let q = 0; q <= k; q++) {
      const ft = Number(depthAt([a[0] + ((e[0] - a[0]) * q) / k, a[1] + ((e[1] - a[1]) * q) / k]));
      if (!Number.isFinite(ft) || ft <= 0 || ft < floorFt) return false;
    }
    return true;
  };
  while (c.length >= 3) {
    const n = c.length, a = c[n - 3], b = c[n - 2], e = c[n - 1];
    let turn = Math.abs(brg(a, b) - brg(b, e)) % (2 * Math.PI);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const jog = metresBetween(b, e) < jogM;
    if ((turn <= Math.PI / 2 && !jog) || !holds(a, e)) break;
    c.splice(n - 2, 1);
  }
  return c;
}

/**
 * THE SAME FOR A ROUTE THE WATER ROUTER ANSWERS (2026-12-26). Ryan, the third time he had to say it: "Entry into
 * sweep 1 is still stupid". The two fixes above are on the run as the areas lay it (runOf()), and that line never reached the
 * box: a run with the lines up goes into the plan as a transit, and Build the day asks the water router for a transit's
 * line again. The router's points are its graph's cell centres, 44 m apart, so its last one was the same point 23 m past
 * where the lines go in as on 12/21, and the end was joined back on after it. So every line the router answers is
 * straightened at both ends here, before the docks' lane goes on (ramp-line.js byTheLane()), over water no shallower than
 * `floorFt`, the floor the router was asked for. With no chart to read (`depthAt`), the route is the router's own.
 *
 * @param {(from:number[], to:number[]) => Promise<object|null>} route
 * @param {((pt:number[]) => number|null)|null} depthAt
 * @param {{floorFt?:number, stepM?:number}} [o]
 */
export function comesStraightIn(route, depthAt, { floorFt = 0, stepM = 10 } = {}) {
  if (typeof route !== 'function' || typeof depthAt !== 'function') return route;
  return async (from, to) => {
    const r = await route(from, to);
    if (!r || !Array.isArray(r.coordinates) || !r.coordinates.length) return r;
    const c = r.coordinates.slice();
    if (metresBetween(c[0], from) >= 1) c.unshift(from);
    if (metresBetween(c[c.length - 1], to) >= 1) c.push(to);
    const o = { floorFt, stepM };
    const coordinates = noDoubleBackAtEnd(noDoubleBackAtEnd(c, depthAt, o).reverse(), depthAt, o).reverse();
    return { ...r, distanceM: lineM(coordinates), coordinates };
  };
}

/** The crankbaits in his bag that can go out on a run, with the depth each is rated to. */
export function runCrankbaits(inventory) {
  const seen = new Set();
  return (inventory || [])
    .filter((l) => l && l.trollable !== false && /^crankbait_/.test(String(l.type || '')))
    .map((l) => ({ l, k: LURE_KNOWLEDGE[l.type], r: ratedDepthOf(l) }))
    .filter(({ k, r }) => k && r && fin(r.min) && fin(r.max))
    .filter(({ l }) => (seen.has(l.name) ? false : seen.add(l.name)))
    .map(({ l, k, r }) => ({ name: l.name, type: l.type, min: Number(r.min), max: Number(r.max),
                          maxMph: k.speed && fin(k.speed.max) ? Number(k.speed.max) : null }))
    .sort((a, b) => b.max - a.max || b.min - a.min || a.name.localeCompare(b.name));
}

// ── HIS OWN FISH AS AN AREA, BESIDE THE REPORTS' ─────────────────────────────────────────────────────────────────────
//
// Ryan, 2026-11-22, planning Monday on Wateree from Clearwater, where the reports for these weeks name only Colonel Creek
// and the dam: "how bout if there are catches in an area by me within 3 weeks? can we make that work? so that i dont
// have to click areas... my catch history should build a day maybe idk?". Asked how it squares with his 11/6 rule
// ("even with catches i dont like it... because i am telling the app where to tell me to fish instead of the app
// telling me"), he chose to keep the reports first: his fish make an area that is LISTED, and the day starts on the
// reports' area ("that last one seems to be the best"). So:
//   - his fish of the day's species on this water, caught within CATCH_WINDOW_DAYS of the plan's date in any year (the
//     reports' own window), within a day's reach of the ramp;
//   - fish within an area's radius of each other are one area, centred on the fish with the most others round it;
//   - an area of his that sits on a place the reports name is not a second area: its fish are counted on the reports'.
// Fish make AREAS, never turns at each fish (10/5, "this isn't it").
export const CATCH_WINDOW_DAYS = 21;

const dayOfYear = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  const t = Date.UTC(2001, Number(m[2]) - 1, Number(m[3]));   // one non-leap year for every date
  return Math.round((t - Date.UTC(2001, 0, 1)) / 86400000);
};
/** Days between two dates' days of the year, round the turn of the year. */
export function daysApartInYear(a, b) {
  const x = dayOfYear(a), y = dayOfYear(b);
  if (x == null || y == null) return Infinity;
  const d = Math.abs(x - y);
  return Math.min(d, 365 - d);
}

/**
 * His fish as areas: [{at, name, n, trips, dates, mine: true, why}], most fish first. `catches` are journal records
 * already of the day's species and on this water (catchesOnThisWater()); `landings` [{name, at}] name an area by the one
 * nearest it. Pure.
 */
export function areasFromCatches(catches, { date, ramp = null, reachM = Infinity, radiusM = AREA_R_M,
                                            windowDays = CATCH_WINDOW_DAYS, landings = [], max = 3 } = {}) {
  const fish = (catches || []).map((c) => ({ c, at: [Number(c && c.lon), Number(c && c.lat)] }))
    .filter(({ c, at }) => at.every(Number.isFinite) && daysApartInYear(c.date, date) <= windowDays)
    .filter(({ at }) => !Array.isArray(ramp) || metresBetween(ramp, at) <= reachM);
  const out = [];
  let left = fish.slice();
  while (left.length && out.length < max) {
    const round = (f) => left.filter((g) => metresBetween(f.at, g.at) <= radiusM);
    const seed = left.map((f) => ({ f, k: round(f).length })).sort((a, b) => b.k - a.k)[0].f;
    const these = round(seed);
    const dates = [...new Set(these.map(({ c }) => String(c.date || '').slice(0, 10)).filter(Boolean))].sort();
    const near = (landings || []).filter((l) => l && Array.isArray(l.at))
      .map((l) => ({ l, m: metresBetween(l.at, seed.at) })).filter((x) => x.m <= radiusM).sort((a, b) => a.m - b.m)[0];
    out.push({
      at: seed.at, n: these.length, trips: dates.length, dates, mine: true,
      name: near ? `Your fish by ${near.l.name}` : 'Your fish',
      why: `${these.length} of your fish within 3 weeks of this date (${dates.join(', ')})`,
    });
    left = left.filter((f) => !these.includes(f));
  }
  return out;
}

/**
 * The places an area day is laid from: the reports' first, in their order, then his own. An area of his within an
 * area's radius of a report place adds its fish to that place (`fish`, `trips`) instead of standing on its own. Pure.
 */
export function withYourFish(reportPlaces, yourAreas, radiusM = AREA_R_M) {
  const places = (reportPlaces || []).map((p) => ({ ...p }));
  const own = [];
  for (const a of yourAreas || []) {
    const on = places.find((p) => Array.isArray(p.at) && metresBetween(p.at, a.at) <= radiusM);
    if (on) { on.fish = (on.fish || 0) + a.n; on.trips = (on.trips || 0) + a.trips; }
    else own.push(a);
  }
  return [...places, ...own];
}

/** The option the day starts on: the first with an area the reports name (his choice, 11/22), else the first. */
export function startOption(day) {
  if (!day || !Array.isArray(day.options) || !day.options.length) return 0;
  const mine = new Set((day.areas || []).filter((a) => a.mine).map((a) => a.key));
  const i = day.options.findIndex((op) => (op.areas || []).some((k) => !mine.has(k)));
  return i < 0 ? 0 : i;
}

/** What an area is counted in: its reports, and any of his fish in it. */
export function areaCountSaid(a, { anyFish = false } = {}) {
  const fishSaid = (k) => `${k} of your fish`;
  if (a && a.mine) return `${fishSaid(a.n)}${a.trips ? ` on ${a.trips} trip${a.trips === 1 ? '' : 's'}` : ''}`;
  const n = (a && a.n) || 0;
  return `${n} report${n === 1 ? '' : 's'}${anyFish ? ' (any fish)' : ''}${a && a.fish ? `, ${fishSaid(a.fish)}` : ''}`;
}

/** How many feet of the fish's depth one bait's rated depth reaches into. */
const reach = (r, fishFt) => Math.max(0, Math.min(r.max, fishFt[1]) - Math.max(r.min, fishFt[0]));
/** The feet of the fish's depth a pair's two baits reach into, added up: both in the fish counts twice. */
export function inFish(p, fishFt) {
  if (!Array.isArray(fishFt) || fishFt.length !== 2) return 0;
  return p.rods.reduce((a, r) => a + reach(r, fishFt), 0);
}
/**
 * THE PAIRS TO CHOOSE FROM, BY HIS RULE OF 11/6: "2 deep diving crankbaits that match the fishing depth and allowable
 * depth for that run". The pairs whose two baits each reach into the fish's depth; only where there is none, the pairs
 * with one bait in it; where none reaches it, every pair. 11/9 on Wateree, fish 10-20 ft: the moves went out with an
 * MR (6-12) and an SR (3-5), because the pair as a whole touched the fish (the MR's last 2 ft) and the SR, rated 15 ft
 * above the fish, came along. {set, tier: 'both'|'one'|'none'}.
 */
/**
 * How many of a pair's baits run wholly below the fish. Ryan, 8/11: "fish look up" -- a bait above them still gets
 * eaten, one below them is behind them and out of sight. So between pairs as much in the fish, the one with fewer
 * baits under it, and only then the deeper.
 */
export function belowFish(p, fishFt) {
  if (!Array.isArray(fishFt) || fishFt.length !== 2) return 0;
  return p.rods.filter((r) => r.min > fishFt[1]).length;
}
export function pairTiers(pairs, fishFt) {
  if (!Array.isArray(fishFt) || fishFt.length !== 2) return { set: pairs, tier: 'none' };
  const both = pairs.filter((p) => p.rods.length >= RUN_RODS && p.rods.every((r) => reach(r, fishFt) > 0));
  if (both.length) return { set: both, tier: 'both' };
  const one = pairs.filter((p) => p.rods.some((r) => reach(r, fishFt) > 0));
  return one.length ? { set: one, tier: 'one' } : { set: pairs, tier: 'none' };
}

/**
 * WHICH TWO DEEP DIVERS GO OUT ON A RUN, AND WHERE THE LINES GO IN.
 *
 * `depths` is today's water at each station along the run, `cum` the metres to each. A pair of divers needs the water
 * at least its deeper bait's rated depth plus his steering band under it; the lines go in where the water holds that
 * (two soundings in a row, the app's "sustained") the rest of the way. Of the pairs that reach the fish's depth and keep
 * most of the run trolled (RUN_KEEP of the best), the one whose depths best cover the fish's, then the deeper; a pair
 * with both baits in the fish's depth before one with only one (pairTiers()). Only baits rated under RUN_MPH's ceiling are used.
 *
 * @returns {{rods: object[], linesInM: number, floorFt: number, trolledM: number, needFt: number}|{rods: [], why: string}}
 */
export function runDivers(depths, cum, cranks, { steerFt = HAND_STEER_BAND_FT, fishFt = null, mph = RUN_MPH } = {}) {
  const n = (depths || []).length;
  const total = n ? cum[n - 1] : 0;
  if (n < 2) return { rods: [], why: 'the run is too short to troll', trolledM: 0 };
  // The sustained depth at each station, and the shallowest of it from there to the end.
  const sus = depths.map((d, i) => {
    const a = Number(d), b = i ? Number(depths[i - 1]) : Number(d);
    return Number.isFinite(a) && Number.isFinite(b) ? Math.max(a, b) : Number.isFinite(a) ? a : -Infinity;
  });
  const suf = new Array(n);
  for (let i = n - 1, m = Infinity; i >= 0; i--) { m = Math.min(m, sus[i]); suf[i] = m; }
  const ok = (cranks || []).filter((c) => c.maxMph == null || c.maxMph >= mph);
  if (!ok.length) return { rods: [], why: `no crankbait in the bag is rated to ${mph} mph`, trolledM: 0 };
  const pairs = [];
  for (const cap of [...new Set(ok.map((c) => c.max))]) {
    const pair = ok.filter((c) => c.max <= cap).slice(0, RUN_RODS);
    if (!pair.length || pairs.some((p) => p.rods.map((r) => r.name).join('|') === pair.map((r) => r.name).join('|'))) continue;
    const needFt = Math.max(...pair.map((r) => r.max)) + steerFt;
    let i0 = -1;
    for (let i = 0; i < n; i++) if (suf[i] >= needFt) { i0 = i; break; }
    if (i0 < 0) continue;
    pairs.push({ rods: pair, needFt, i0, linesInM: Math.round(cum[i0]), trolledM: Math.round(total - cum[i0]),
                 floorFt: Math.round(suf[i0] * 10) / 10 });
  }
  const trollable = pairs.filter((p) => p.trolledM >= MIN_RUN_TROLLED_M);
  if (!trollable.length) {
    const floor = Math.round(Math.max(...sus.slice(Math.floor(n / 4))));
    return { rods: [], trolledM: 0,
             why: pairs.length ? `the water deep enough for a deep diver holds for under ${(MIN_RUN_TROLLED_M / 1609.344).toFixed(1)} mi of it`
               : `it never holds water deep enough for any crankbait in the bag (about ${floor} ft at most)` };
  }
  // A shallower pair can always go in sooner, so "the most of the run trolled" alone picks the shallowest baits in the
  // bag. BOTH BAITS IN THE FISH FIRST (pairTiers()): of the pairs whose two baits each reach into the fish's depth,
  // those that keep most of the run trolled (RUN_KEEP of the best); of those the most of the two in the fish, then the
  // fewer below the fish (belowFish()), then the deeper. Only where no pair has both in it, a pair with one; where none
  // reaches the fish, the deepest that keeps it.
  const near = (set) => { const b = Math.max(...set.map((p) => p.trolledM)); return set.filter((p) => p.trolledM >= RUN_KEEP * b); };
  const tier = pairTiers(trollable, fishFt);
  const usable = near(tier.set);
  usable.sort((a, b) => inFish(b, fishFt) - inFish(a, fishFt) || belowFish(a, fishFt) - belowFish(b, fishFt) || b.needFt - a.needFt);
  const u = usable[0];
  return { rods: u.rods, linesInM: u.linesInM, floorFt: u.floorFt, trolledM: u.trolledM, needFt: u.needFt, i0: u.i0,
           inFish: tier.tier };
}

/** The water along a path, every `stepM`: today's depth (the grid's), and the metres to each station. */
function profile(G, coords, stepM = 40) {
  const st = densify(coords, stepM);
  const cum = [0];
  for (let k = 1; k < st.length; k++) cum.push(cum[k - 1] + metresBetween(st[k - 1], st[k]));
  return { st, cum, depths: st.map((p) => { const v = G.at(p); return Number.isFinite(v) ? v : NaN; }) };
}

/** Split a path at `atM` metres along it: [before, after]. */
function splitAt(coords, atM) {
  if (!(atM > 0)) return [[coords[0]], coords.slice()];
  let run = 0;
  for (let k = 1; k < coords.length; k++) {
    const a = coords[k - 1], b = coords[k], m = metresBetween(a, b);
    if (run + m >= atM) {
      const t = m > 0 ? (atM - run) / m : 0;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return [[...coords.slice(0, k), p], [p, ...coords.slice(k)]];
    }
    run += m;
  }
  return [coords.slice(), [coords[coords.length - 1]]];
}

/**
 * WHERE ON A MOVE THE TWO DIVERS ARE OUT. Ryan, 11/6, of the trip home on his third 11/8 plan drawn lines up across a
 * 3 ft flat: the move home ends where the day came into the area, on the edge of the reports' water, and a move was
 * lines up from its start if any of it was under the divers' need -- so 1.3 miles went lines up for the last few metres.
 * Now as a run is: the lines go in where the water first holds the need and come up where it stops holding it the rest
 * of the way. Shallower water BETWEEN the two is a move lines up from its start, as before. `depths`/`cum` are a
 * profile's stations; a station counts as the deeper of it and the one before (a 40 m blip does not count).
 * {inM, outM, trolledM, floorFt} or {why}.
 */
export function diversStretch(depths, cum, needFt, minM = MIN_MOVE_M) {
  const n = (depths || []).length;
  const held = (k) => { const x = depths[k], y = k ? depths[k - 1] : x; return Number.isFinite(x) && Number.isFinite(y) ? Math.max(x, y) : -Infinity; };
  let i0 = 0;
  while (i0 < n && held(i0) < needFt) i0++;
  let i1 = n - 1;
  while (i1 > i0 && held(i1) < needFt) i1--;
  if (i0 >= i1) return { why: 'never over water the divers clear' };
  let floor = Infinity;
  for (let k = i0; k <= i1; k++) {
    if (held(k) < needFt) return { why: 'shallower water between', atM: Math.round(cum[k]) };
    floor = Math.min(floor, held(k));
  }
  const trolledM = cum[i1] - cum[i0];
  if (trolledM < minM) return { why: 'too little of it over water the divers clear' };
  return { inM: Math.round(cum[i0]), outM: Math.round(cum[i1]), trolledM: Math.round(trolledM), floorFt: Math.round(floor * 10) / 10 };
}

/**
 * THE AREAS AND THE WAYS TO SPEND THE DAY IN THEM.
 *
 * @param {object}   o
 * @param {number[]} o.ramp         [lon, lat]
 * @param {number[]} [o.rampOut]    [lon, lat] down the lane past the ramp's docks: the run out goes there first, straight,
 *                                  and the run home comes in by it (ramp-line.js pastTheDocks())
 * @param {object[]} o.daFeatures   depth_areas.geojson features -- REQUIRED
 * @param {object[]} [o.koFeatures], [o.shoreFeatures]
 * @param {number}   [o.offsetFt]   the lake below its chart, ft
 * @param {object[]} o.places       [{at, name, n, why}] the places the reports name for his fish, most first
 * @param {number[]} o.waterFt      [lo, hi] the water the reports put his fish over
 * @param {number[]} [o.fishFt]     [lo, hi] how deep the fish are: his own sonar's over the water the day is laid on
 *                                    where his trips here this time of year cover it (12/29), else the reports'
 * @param {number}   o.windowMin    launch to return
 * @param {number}   [o.stopMin]    minutes held back for his stops
 * @param {object[]} [o.cranks]     runCrankbaits(inventory)
 * @param {object[]} [o.marks]      [{at, type, what, depthFt}] structure: the laps are laid past it, the area lists it
 * @param {string}   [o.launchTime] 'HH:MM', for the clock on each option
 * @param {object[]} [o.landings]   [{name, at, closed?}] the landings on his water, a closure known for each (landing-closures.js)
 */
export function layAreas(o) {
  if (!(o && Array.isArray(o.daFeatures) && o.daFeatures.length)) return { error: 'this pack has no depth areas, so the water in an area cannot be read' };
  if (!Array.isArray(o.ramp)) return { error: 'no ramp' };
  const water = Array.isArray(o.waterFt) && o.waterFt.length === 2 && o.waterFt.every(fin) ? o.waterFt.map(Number) : null;
  if (!water) return { error: 'the reports give no depth of water for the areas' };
  const places = (o.places || []).filter((p) => p && Array.isArray(p.at));
  if (!places.length) return { error: 'the reports name no place' };
  const steer = Number(o.steerFt) || HAND_STEER_BAND_FT;
  const R = Number(o.radiusM) || AREA_R_M;
  const cellM = Number(o.cellM) || 25;
  const ramp = o.ramp;
  // THE SPEED THE DAY IS TROLLED AT, which the sweeps are timed by (12/27): the speed the baits need for the fish, worked
  // out before the sweeps are laid (plan-water-ui.js), or TROLL_MPH where nobody gave one. Ryan, of a day timed at 2 mph
  // and fished at 1.6: "sounds like we need to lay the baits and speeds before we lay the sweeps... that way they
  // actually fit the day?"
  const trollMph = fin(o.trollMph) && o.trollMph > 0 ? Number(o.trollMph) : TROLL_MPH;
  const budgetMin = Math.max(0, (Number(o.windowMin) || 0) - (Number(o.stopMin) || 0));
  // THE HOUR'S WIND ON EACH SWEEP (12/29, sweep-wind.js): the forecast's hours and the shore to measure them against, both
  // the caller's. With either missing the day is laid as before.
  const windHours = Array.isArray(o.windByHour) && o.windByHour.length ? o.windByHour : null;
  const shore = typeof o.rays === 'function' ? o.rays : null;
  const launchMin = minuteOfDay(o.launchTime);
  const [lo, hi] = water[0] <= water[1] ? water : [water[1], water[0]];
  const lineA = Math.round((lo + hi) / 2);
  // The lines a loop may ride: the middle of the reports' water, then a steering band deeper and shallower inside it.
  const lineSet = [lineA, lineA + steer, lineA - steer].filter((ln, i) => i === 0 || (ln >= lo - 1 && ln <= hi + 1 && ln > 0));
  // A SWEEP HOLDS THE RANGE, NOT A LINE (plan-held.js; Ryan, 12/1: "it wanted to hug too closely to one depth... a depth
  // range is more realistic"): its legs are kept over the reports' water, lo to hi, the way out over the shallower part
  // (lo to the middle line) and the way back over the deeper part (the middle line to hi), side by side and never
  // crossing (his call, 12/1, after his first plan from it ran both ways on one line: "they also cross each other and
  // then going south they run basically the exact same depth north and south"). Never over water shallower than lo
  // itself: his call the same evening, after the first floor (lo less his steering band, 15 ft on 20-33 ft water) put the
  // island sweep over a 15 ft hump four times with his lures running 12-20 ft. The middle line is only the path the legs
  // are laid along, so the sweeps no longer step from one line to the next.
  // AND NEVER OVER WATER SHALLOWER THAN HIS CRANKBAITS RUN (12/21). His Dec 22 Wateree plan, from reports giving 19-31 ft,
  // laid lap 2 over two 19 ft stretches his Dec 5 laps went round, and so took his Deep Hit Sticks (17-20 ft, his own
  // number) off every lap: "this plan follows the exact same water i have trolled before but now is telling me that the
  // crankbaits that i used last time dont work here?". Offered: the laps go round such water; his "go ahead and make the
  // changes". `baitFloorFt` is the deepest the bill baits of his last trip here run (bait-floor.js); it raises the floor
  // only inside the reports' water, below the middle line the sweeps are laid along. The caller lays the day again without
  // it where no day fits with it.
  const baitFloor = fin(o.baitFloorFt) && Number(o.baitFloorFt) > lo && Number(o.baitFloorFt) < lineA ? Number(o.baitFloorFt) : null;
  const floor = baitFloor ?? lo;
  const heldRange = [floor, hi], heldFloor = floor;
  const outRange = [floor, lineA], backRange = [lineA, hi];
  // WHERE HIS LINES GO IN from this landing (turn-spots.js, linesInFor()): set by him on the map, 12/1 ("it doesn't
  // actually need to go into clear water cove... passing in front of this area 34.37579 -80.73744 would be fine and would
  // avoid the shallow areas"). An area whose circle holds it has its sweeps go out from it and pass by it.
  const linesIn = Array.isArray(o.linesIn) && o.linesIn.length === 2 && o.linesIn.every(fin) ? o.linesIn.map(Number) : null;
  const turnSpots = (o.turnSpots || []).filter((t) => t && Array.isArray(t.at) && t.at.every(fin));
  const spotReach = turnSpots.length ? Math.max(...turnSpots.map((t) => metresBetween(ramp, t.at))) + SWEEP_FARTHER_M + 1000 : 0;
  const sweepR = Math.max(SWEEP_R_M, spotReach);

  // ── ONE GRID FOR THE RAMP AND EVERY AREA ─────────────────────────────────────────────────────
  const pad = Math.max(R, sweepR) + 1500;
  const xs = [ramp[0], ...places.map((p) => p.at[0])], ys = [ramp[1], ...places.map((p) => p.at[1])];
  const midLat = (Math.min(...ys) + Math.max(...ys)) / 2;
  const bbox = [Math.min(...xs) - pad / mPerDegLon(midLat), Math.min(...ys) - pad / M_PER_DEG_LAT,
                Math.max(...xs) + pad / mPerDegLon(midLat), Math.max(...ys) + pad / M_PER_DEG_LAT];
  const gridWith = (shore) => depthGrid(o.daFeatures, { bbox, cellM, offsetFt: o.offsetFt, keepOut: o.koFeatures, shore });
  let G = gridWith(o.shoreFeatures);
  const n = () => G.w * G.h;

  // THE RUN: on any charted water out of the keep-out zones, dearer the shallower it is than the reports' water, so it
  // keeps to water the divers clear where there is any and goes shallow only where it has to (the cove).
  const runCostOf = (g) => {
    const c = new Float64Array(g.w * g.h);
    for (let k = 0; k < c.length; k++) {
      const d = g.d[k];
      c[k] = !Number.isFinite(d) || d <= 0 ? Infinity : d >= lo ? 1 : 1 + 3 * ((lo - d) / steer);
    }
    return c;
  };
  const lane = Array.isArray(o.rampOut) && o.rampOut.length === 2 && o.rampOut.every(fin) && Number(G.at(o.rampOut)) > 0 ? o.rampOut.map(Number) : null;
  const rampCell = (g, cost) => {
    let rc = g.cellOf(lane || ramp);
    if (rc < 0) return -1;
    if (cost[rc] < Infinity) return rc;
    const ri = rc % g.w, rj = (rc - ri) / g.w;
    let best = -1, bd = Infinity;
    for (let r = 1; r < 40 && best < 0; r++) {
      for (let j = rj - r; j <= rj + r; j++) for (let i = ri - r; i <= ri + r; i++) {
        if (i < 0 || j < 0 || i >= g.w || j >= g.h) continue;
        const c = j * g.w + i;
        if (cost[c] < Infinity) { const dd = Math.hypot(i - ri, j - rj); if (dd < bd) { bd = dd; best = c; } }
      }
    }
    return best;
  };
  let runCost = runCostOf(G);
  let rc = rampCell(G, runCost);
  if (rc < 0) return { error: 'no charted water near the ramp' };
  let tree = shortestFrom(G, runCost, rc);
  // A CANAL LINED WITH DOCKS IS NOT SEALED (trollLoopSteps(), Rowland 10/3): where the charted shore closes the ramp
  // into a pocket, the run out is found on the depth bands alone, and said.
  let coveCrossesShore = false;
  { let reach = 0; for (let k = 0; k < n(); k++) if (tree.len[k] < Infinity) reach++;
    if (reach * cellM * cellM < 4 * R * R && (o.shoreFeatures || []).length) {
      const G2 = gridWith(null), c2 = runCostOf(G2), r2 = rampCell(G2, c2);
      if (r2 >= 0) { G = G2; runCost = c2; rc = r2; tree = shortestFrom(G, runCost, rc); coveCrossesShore = true; }
    } }

  // ── EVERY TURN WITH THE LINES OUT IS A WIDE ONE (plan-turns.js) ───────────────────────────────
  // Ryan, 2026-11-28: "180 degree turns are a lost or tangled bait... the only time i would turn that sharp is if the
  // rods are reeled in... otherwise big wide turns always". Shown the 11/30 Wateree day with every turn made wide:
  // "that looks much better... lets make the app give me the plan the way you drew it... this looks much more
  // managable and will not try to oversteer me". So the day's legs go out with their turns wide (wideTurnsOnLegs()),
  // and a loop is timed as it will be fished, so the laps still fill the day.
  // A turn never takes the lines over water shallower than the legs it joins already cross: the baits are rigged for
  // that water, so a turn changes no bait. A gap between two legs is turned through where the plan trolls it, the
  // way loopSteps() decides (no shallower than the legs either side less his steering band); one it runs with the
  // lines up stays as it is, and so does its bend.
  const floorMemo = new WeakMap();
  const turnFloorOf = (leg) => {
    if (!floorMemo.has(leg)) {
      const ft = shallowestAlong(leg.coords, (pt) => G.at(pt), cellM / 2);
      floorMemo.set(leg, ft == null ? Infinity : ft - 0.1);
    }
    return floorMemo.get(leg);
  };
  const gapHolds = (a, b) => {
    const ft = shallowestAlong([a.coords[a.coords.length - 1], b.coords[0]], (pt) => G.at(pt), cellM / 2);
    return ft != null && ft >= Math.min(turnFloorOf(a), turnFloorOf(b)) - steer;
  };
  const wideTurns = (legs) => wideTurnsOnLegs(legs, { depthAt: (pt) => G.at(pt), floorOf: turnFloorOf, joinM: MIN_MOVE_M,
                                                      joinOk: gapHolds });
  // A LOOP GONE ROUND AGAIN, closed into itself with a wide turn (wideRing()), over water no shallower than its own legs
  // cross. It starts and ends half way along its last leg, the way home, where it runs straight: the box joins it
  // there from the loop as laid, and leaves it there for the turn onto the next one (autopilot-panel.js).
  const ringMemo = new WeakMap();
  const wideRingOf = (loop) => {
    if (!ringMemo.has(loop)) {
      const legs = (loop.legs || []).filter((l) => (l.coords || []).length > 1);
      const floor = Math.min(...legs.map(turnFloorOf));
      const pts = legs.flatMap((l, k) => (k ? l.coords.slice(1) : l.coords));
      const lastM = legs.length ? lineM(legs[legs.length - 1].coords) : 0;
      const r = legs.length ? wideRing(pts, {
        startAtM: lineM(pts) - lastM / 2,
        waterOk: (pt) => { const ft = G.at(pt); return Number.isFinite(ft) && ft > 0 && ft >= floor; },
      }) : null;
      ringMemo.set(loop, r);
    }
    return ringMemo.get(loop);
  };

  const inCircle = (c, at) => metresBetween(G.lonLat(c), at) <= R;
  const mPerMin = (trollMph * 1609.344) / 60;
  const cranks = o.cranks || [];
  const fishFt = Array.isArray(o.fishFt) && o.fishFt.length === 2 && o.fishFt.every(fin) ? o.fishFt.map(Number) : null;

  /** A run along `cells` (a grid path): its line, where the lines go in, and the two divers. */
  const runOf = (cells, { fromCove = true } = {}) => {
    if (!cells || cells.length < 2) return null;
    let coords = straighten(G, runCost, cells).map(G.lonLat);
    if (fromCove) coords[0] = lane || ramp;
    // Into where the lines go in, not past it and back (noDoubleBackAtEnd()): straight over water no shallower than the
    // two pieces it replaces less his steering band, or than where the lines go in -- the gap rule the turns keep.
    if (coords.length >= 3) {
      const n = coords.length;
      const was = shallowestAlong(coords.slice(n - 3), (pt) => G.at(pt), cellM / 2);
      const atEnd = Number(G.at(coords[n - 1]));
      const floorFt = Math.min(was == null ? Infinity : was, Number.isFinite(atEnd) ? atEnd : Infinity) - steer;
      if (Number.isFinite(floorFt)) coords = noDoubleBackAtEnd(coords, (pt) => G.at(pt), { floorFt, stepM: cellM / 2 });
    }
    if (fromCove && lane) coords.unshift(ramp);
    const pr = profile(G, coords);
    const lengthM = Math.round(pr.cum[pr.cum.length - 1] || 0);
    const div = runDivers(pr.depths, pr.cum, cranks, { steerFt: steer, fishFt });
    const trolled = div.rods.length ? div : null;
    const [up, down] = trolled ? splitAt(coords, trolled.linesInM) : [coords, [coords[coords.length - 1]]];
    return {
      coords, lengthM,
      upCoords: up, upM: Math.round(lineM(up)),                               // lines up: out of the cove
      trolledCoords: trolled ? down : null, trolledM: trolled ? trolled.trolledM : 0,
      rods: trolled ? trolled.rods : [], floorFt: trolled ? trolled.floorFt : null, needFt: trolled ? trolled.needFt : null,
      why: trolled ? null : div.why,
      shallowestFt: Math.round(Math.min(...pr.depths.filter(Number.isFinite)) * 10) / 10,
    };
  };
  const runMinutes = (r) => (r ? minutesFor(r.upM, TRANSIT_MPH) + minutesFor(r.trolledM, RUN_MPH) : 0);

  /** The water on `lineFt` inside the circle round `at`, from cell `from`: the cell farthest round it, by its line. */
  const lineCostIn = (lineFt, at) => {
    const c = new Float64Array(n()).fill(Infinity);
    const ci = G.cellOf(at);
    if (ci < 0) return c;
    const r = Math.ceil(R / cellM), pi = ci % G.w, pj = (ci - pi) / G.w;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = pi + di, j = pj + dj;
      if (i < 0 || j < 0 || i >= G.w || j >= G.h || Math.hypot(di, dj) * cellM > R) continue;
      const k = j * G.w + i, d = G.d[k];
      if (Number.isFinite(d) && d >= lineFt - steer) c[k] = 1 + ((d - lineFt) / steer) ** 2;
    }
    return c;
  };
  // ── THE LOOPS IN AN AREA: NEW WATER BEFORE ANY IS GONE ROUND AGAIN ──────────────────────────────────────────────
  // Ryan, 11/6, of ten laps on the same two loops in front of the dam: "i think for trolling by the dam we could find
  // some more loops instead of just repeating the same exact ones". So the loops are looked for across the area's water:
  // on each line, from starts spread over it, each turning at the farthest water on its line no more than LAP_OUT_M
  // round from its start (about an hour's loop: "why is that loop is so long"). Of those, the one with the most water no
  // chosen loop covers is taken, then the next, while at least half of one is new; they are fished in turn, nearest
  // first from where the run comes in, and only then gone round again.
  const loopCandidates = (area, E) => {
    const out = [];
    const ci = G.cellOf(area.at);
    const r = Math.ceil(R / cellM), pi = ci % G.w, pj = (ci - pi) / G.w;
    const ei = E % G.w, ej = (E - ei) / G.w;
    for (const L of lineSet) {
      const cost = lineCostIn(L, area.at);
      const cells = [];
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const i = pi + di, j = pj + dj;
        if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
        const k = j * G.w + i;
        if (cost[k] < Infinity && Math.abs(G.d[k] - L) <= steer) cells.push(k);
      }
      if (!cells.length) continue;
      // The first start is the water on this line nearest where the run comes in; the rest as far from every start
      // already taken as the line goes, no nearer one another than START_APART_M.
      const ij = (k) => [k % G.w, Math.floor(k / G.w)];
      let s0 = cells[0], b0 = Infinity;
      for (const k of cells) { const [i, j] = ij(k); const dd = Math.hypot(i - ei, j - ej); if (dd < b0) { b0 = dd; s0 = k; } }
      const starts = [s0];
      const minD = cells.map((k) => { const [i, j] = ij(k), [a, b] = ij(s0); return Math.hypot(i - a, j - b); });
      while (starts.length < 5) {
        let bi = -1, bd = 0;
        for (let x = 0; x < cells.length; x++) if (minD[x] > bd) { bd = minD[x]; bi = x; }
        if (bi < 0 || bd * cellM < START_APART_M) break;
        const S = cells[bi];
        starts.push(S);
        const [a, b] = ij(S);
        for (let x = 0; x < cells.length; x++) { const [i, j] = ij(cells[x]); const dd = Math.hypot(i - a, j - b); if (dd < minD[x]) minD[x] = dd; }
      }
      // From each start a loop each way along its line, where it goes two ways: the second turns at the farthest water
      // whose way out leaves the start more than a right angle from the first's, so the two are fished one after the
      // other from the same place with no troll between them.
      for (const S of starts) {
        const t = shortestFrom(G, cost, S);
        const [si, sj] = ij(S);
        const reach = cells.filter((k) => t.len[k] < Infinity && t.len[k] <= LAP_OUT_M);
        // each cell's ancestor about 200 m out from the start: the way its path leaves
        const anc = new Map();
        for (const k of reach.slice().sort((a, b) => t.len[a] - t.len[b])) {
          const pv = t.prev[k];
          anc.set(k, t.len[k] <= 200 || pv < 0 || !anc.has(pv) ? k : anc.get(pv));
        }
        const bearing = (k) => { const a = anc.get(k); const [i, j] = ij(a); return Math.atan2(j - sj, i - si); };
        let T = -1, bl = 0;
        for (const k of reach) if (t.len[k] > bl) { bl = t.len[k]; T = k; }
        if (T < 0 || bl < LAP_MIN_OUT_M) continue;
        // A way out that leaves its line for long is a run across deep water, not a loop on the line.
        const onLine = (path) => path && path.filter((k) => Math.abs(G.d[k] - L) <= steer).length >= 0.75 * path.length;
        const pathA = pathTo(t.prev, S, T);
        if (onLine(pathA)) out.push({ lineFt: L, S, T, alongM: bl, path: pathA });
        const ba = bearing(T);
        let T2 = -1, b2 = 0;
        for (const k of reach) {
          if (t.len[k] <= b2 || t.len[k] < LAP_MIN_OUT_M) continue;
          let d = Math.abs(bearing(k) - ba); if (d > Math.PI) d = 2 * Math.PI - d;
          if (d > Math.PI / 2) { b2 = t.len[k]; T2 = k; }
        }
        const pathB = T2 >= 0 ? pathTo(t.prev, S, T2) : null;
        if (onLine(pathB)) out.push({ lineFt: L, S, T: T2, alongM: b2, path: pathB });
      }
    }
    return out;
  };
  // ── THE SWEEPS: EVERY LAP FROM WHERE THE LINES GO IN, ONE WAY THEN THE OTHER (SWEEP_OUT_M) ──────────────────────
  /** A line's water round `centre`, as lineCostIn() but sweepR round where the lines go in, not the area's circle. */
  const sweepCost = (lineFt, centre) => {
    const c = new Float64Array(n()).fill(Infinity);
    const ci = G.cellOf(centre);
    if (ci < 0) return c;
    const r = Math.ceil(sweepR / cellM), pi = ci % G.w, pj = (ci - pi) / G.w;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = pi + di, j = pj + dj;
      if (i < 0 || j < 0 || i >= G.w || j >= G.h || Math.hypot(di, dj) * cellM > sweepR) continue;
      const k = j * G.w + i, d = G.d[k];
      if (Number.isFinite(d) && d >= lineFt - steer) c[k] = 1 + ((d - lineFt) / steer) ** 2;
    }
    return c;
  };
  const angDiff = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
  const SAME_WAY = (SAME_WAY_DEG * Math.PI) / 180;
  /** The most of the other way's way out that may run along the way to his spot (12/5; mine). */
  const OTHER_WAY_SHARED = 1 / 3;
  /** Water this near the way out to his spot is that way (12/5; mine: the same stretch of shore). */
  const OTHER_WAY_NEAR_M = 300;
  const ijOf = (k) => [k % G.w, Math.floor(k / G.w)];
  /**
   * The sweeps from `E`, in the order they are fished: on each line, one way (A) then the other (B), the middle line
   * first. Each runs SWEEP_OUT_M along its line from the line's water nearest `E`; `farther` is the same way
   * SWEEP_FARTHER_M on, where the line goes that far. A is the way the first one found goes; B any way more than a right
   * angle from it.
   */
  const sweepCandidates = (E, exact = false, near = false) => {
    const out = [];
    const [ei, ej] = ijOf(E);
    // One line: the sweeps hold the range (heldRange), and the middle line is only the way their legs are laid along.
    for (const L of [lineA]) {
      const cost = sweepCost(L, G.lonLat(E));
      // his own lines-in spot is where they start, where its water can be swept at all; else the nearest water on the line
      let s0 = exact && cost[E] < Infinity ? E : -1, b0 = s0 >= 0 ? 0 : Infinity;
      const r = Math.ceil(800 / cellM);
      if (s0 < 0) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const i = ei + di, j = ej + dj;
        if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
        const k = j * G.w + i;
        if (cost[k] < Infinity && Math.abs(G.d[k] - L) <= steer && Math.hypot(di, dj) < b0) { b0 = Math.hypot(di, dj); s0 = k; }
      }
      if (s0 < 0) continue;
      const t = shortestFrom(G, cost, s0);
      // his turn spots: all of them for the area at his landing, where his lines go in (`near`: the spots are his sweeps'
      // from this landing); for another area, those in reach of where its sweeps go out (TURN_SPOT_FROM_M)
      const spotsHere = near ? turnSpots : turnSpots.filter((sp) => metresBetween(G.lonLat(s0), sp.at) <= TURN_SPOT_FROM_M);
      // HOW FAR ALONG THE LINE TO LOOK: 1.6 times the straight way to a spot was the whole limit (mine), and past it his
      // spot was let go without a word. 12/24, Moultrie from Short Stay: his spot on the flat across the basin is 1.7 mi
      // straight and about 4 along the dam and up the other side, so the sweeps turned at 2.5 km as if he had set none (his
      // "it didn't work", then "i would rather drop that second sweep then turn where it tried to turn me"). At his own
      // landing it is as far as the line goes to the water by the spot; for another area the limit stands (12/4: the way
      // to a spot 5 km off took a minute to lay).
      const alongTo = (sp) => {
        let bd = Infinity, m = 0;
        for (let k = 0; k < n(); k++) {
          if (!(t.len[k] < Infinity) || Math.abs(G.d[k] - L) > steer) continue;
          const d = metresBetween(G.lonLat(k), sp.at);
          if (d < bd) { bd = d; m = t.len[k]; }
        }
        return bd <= TURN_SPOT_REACH_M ? m : 0;
      };
      const maxM = Math.max(SWEEP_OUT_M, ...spotsHere.map((sp) => Math.max(metresBetween(G.lonLat(s0), sp.at) * 1.6, near ? alongTo(sp) : 0)))
        + SWEEP_FARTHER_M;
      const within = [];
      for (let k = 0; k < n(); k++) if (t.len[k] <= maxM) within.push(k);
      within.sort((a, b) => t.len[a] - t.len[b]);
      // Which way a far cell lies from the start, as the crow flies: from a ramp in a cove both ways leave the cove
      // together, so the way a path first leaves the start would call them one way.
      const [si, sj] = ijOf(s0);
      const bearing = (k) => { const [ai, aj] = ijOf(k); return Math.atan2(aj - sj, ai - si); };
      const reach = within.filter((k) => Math.abs(G.d[k] - L) <= steer);
      const farthest = (ok, cap) => {
        let T = -1, bl = 0;
        for (const k of reach) if (t.len[k] <= cap && t.len[k] > bl && ok(k)) { bl = t.len[k]; T = k; }
        return T < 0 ? null : { T, alongM: bl };
      };
      // A WAY OUT NEED NOT KEEP TO ITS LINE (12/5). The line is only the way the held legs are laid along; the held line
      // keeps them over the range and never over water shallower than the floor, whatever the line does. Asking 75% of
      // the way out to sit on the line was the contour sweeps' rule (11/30). It dropped the Lakeside sweep at Wateree on
      // 12/01 (74% on; lifted then for the way to one of his turn spots only), and on his first Moultrie day from Short
      // Stay it dropped both (north along the wall 74%, south-west along the dam 53%), so the day fell back to loops with
      // moves across the basin. Ryan, 12/5: "it looks like it runs all over the bottom end of the lake... with mostly
      // transits in between... not sweeps like we made", and of dropping it for every sweep, "option 2". Farther still
      // asks it (onLine), as before.
      const onLine = (path) => path && path.filter((k) => Math.abs(G.d[k] - L) <= steer).length >= 0.75 * path.length;
      // HIS TURN SPOTS FIRST: each one his sweeps reach sets where the sweep that goes its way turns (TURN_SPOT_REACH_M).
      const arms = [];
      for (const sp of spotsHere) {
        let T = -1, bd = Infinity;
        for (const k of reach) {
          const d = metresBetween(G.lonLat(k), sp.at);
          if (d < bd) { bd = d; T = k; }
        }
        if (T < 0 || bd > TURN_SPOT_REACH_M || t.len[T] < LAP_MIN_OUT_M) continue;
        if (arms.some((x) => angDiff(bearing(x.T), bearing(T)) <= SAME_WAY)) continue;
        arms.push({ T, alongM: t.len[T], spot: sp });
      }
      const a = arms[0] || farthest(() => true, SWEEP_OUT_M);
      if (!a || a.alongM < LAP_MIN_OUT_M) continue;
      const ba = bearing(a.T);
      // THE OTHER WAY: his other spot, or, where he has set one, anything more than SAME_WAY_DEG from it that does not
      // go out along the spot's own way (no more than OTHER_WAY_SHARED of its way out on it); with none set, more than a
      // right angle, as before. 12/5, from Short Stay: his two ways are 80 degrees apart as the crow flies, and with only
      // his west spot set the other way went down the dam the way to it and turned sooner ("as soon as i set the west it
      // starts going crazy and just does a bunch of west ones at different turns").
      let sharedM = null;
      if (arms.length && a) {
        // the water within OTHER_WAY_NEAR_M of the way out to his spot, and how much of each way out runs through it
        const nearA = new Uint8Array(n()), rc = Math.ceil(OTHER_WAY_NEAR_M / cellM);
        for (const k of pathTo(t.prev, s0, a.T) || []) {
          const [ci, cj] = ijOf(k);
          for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) {
            const i = ci + di, j = cj + dj;
            if (i >= 0 && j >= 0 && i < G.w && j < G.h && Math.hypot(di, dj) <= rc) nearA[j * G.w + i] = 1;
          }
        }
        sharedM = new Float64Array(n()).fill(Infinity);
        for (const k of within) {
          const p = t.prev[k];
          sharedM[k] = p < 0 ? 0 : sharedM[p] + (nearA[k] ? t.len[k] - t.len[p] : 0);
        }
      }
      const b = arms.find((x) => x !== a && angDiff(bearing(x.T), ba) > SAME_WAY)
        || farthest(arms.length
          ? (k) => angDiff(bearing(k), ba) > SAME_WAY && sharedM[k] <= OTHER_WAY_SHARED * t.len[k]
          : (k) => angDiff(bearing(k), ba) > Math.PI / 2, SWEEP_OUT_M);
      for (const arm of [a, b]) {
        if (!arm || arm.alongM < LAP_MIN_OUT_M) continue;
        const path = pathTo(t.prev, s0, arm.T);
        if (!path) continue;
        const brg = bearing(arm.T);
        // the first way laid is A, the other B (a and b are already different ways)
        const side = out.some((x) => x.lineFt === L && x.arm === 'A') ? 'B' : 'A';
        if (out.some((x) => x.lineFt === L && x.arm === side)) continue;
        const far = farthest((k) => angDiff(bearing(k), brg) < Math.PI / 4, arm.alongM + SWEEP_FARTHER_M);
        const fpath = far && far.alongM >= arm.alongM + 500 ? pathTo(t.prev, s0, far.T) : null;
        const farther = fpath && onLine(fpath) ? { ...far, path: fpath } : null;
        out.push({ lineFt: L, S: s0, T: arm.T, alongM: arm.alongM, path, arm: side, cost, farther, spot: arm.spot || null });
      }
    }
    const order = [];
    for (const L of lineSet) for (const side of ['A', 'B']) {
      const c = out.find((x) => x.lineFt === L && x.arm === side);
      if (c) order.push(c);
    }
    return order;
  };
  /**
   * ACROSS AT A FAR END: THE SWEEP'S WAY BACK, ON THE OTHER SIDE (12/3). Ryan, of the first one: "it has all kinds of
   * sharp turns, crosses shallow water and doesn't follow in a mostly gentle way", and "the crossings are fished at
   * trolling speed... so they need to cross in a manner that allows the baits that are out to be used... as long as that
   * is possible". Then, of the first held one, which left the other side at the point across from the island: "if
   * everything is a sweep why is it not just treated as an optional sweep... why have different programming for the
   * other side", and "go ahead and match up the across with how the code works for the sweeps".
   *
   * So it is laid as a sweep's way back is, by the same code, only on the other side of the channel:
   *   - THE OTHER SIDE'S WATER, read off the way out as fished: from every CROSS_STATION_M of it, straight out toward the
   *     deeper side (the side the way back is on), over the channel (water deeper than the range), to the first of the
   *     reports' range beyond it, and the middle of that water; where the channel runs straight into water shallower
   *     than the floor (a bank with none of the range on it), CROSS_EDGE_M short of that, on the channel's own edge.
   *     Within CROSS_MAX_M, over water no shallower than the floor all the way. The longest run of those points no more
   *     than CROSS_JOIN_M apart is the other side (mine, all three numbers).
   *   - THE FRAME, as a sweep's (spineOf()): over to it and back from it by the shortest way over water no shallower than
   *     the floor, water deeper than the range costing more; along it, the other side's water itself.
   *   - THE LINE, as a sweep's way back (heldLine()): straight legs, every nudge 30 degrees or less, never over water
   *     shallower than the floor, held over the reports' range, and beside the other side's water as a way back is
   *     beside its way out (more than BESIDE_MAX_M off it counts as off the range); on from the far end on the way out's
   *     own heading, or where nothing ahead can be swung over, from the end of his own turn there, as a way back starts;
   *     never touching the way out but where the two meet; and coming in where the lines went in heading into the other
   *     sweep's way out where his nudges allow, else as it can.
   * {coords, lengthM, minutes, acrossM, backAcrossM, otherSideM, turnAcrossM, overMid, held}, or null where there is no other side in
   * reach or no line like that can be laid: then that far end offers no Across. His to choose, by the chop: nothing here
   * judges the wind.
   */
  const brgOf = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
  const moveBy = (p, brg, m) => [p[0] + (Math.sin(brg) * m) / mPerDegLon(p[1]), p[1] + (Math.cos(brg) * m) / M_PER_DEG_LAT];
  // the sweeps' own frame between two points (spineOf()), its two ends open whatever their water (his start is his)
  const frameBetween = (a, b) => {
    const fc = floorCostOf(), ca = G.cellOf(a), cb = G.cellOf(b);
    if (ca < 0 || cb < 0) return [a, b];
    const wa = fc[ca], wb = fc[cb];
    fc[ca] = Math.min(wa, 1); fc[cb] = Math.min(wb, 1);
    const t = shortestFrom(G, fc, ca, { dst: cb });
    const path = t.prev[cb] >= 0 || ca === cb ? pathTo(t.prev, ca, cb) : null;
    const line = path && path.length > 1 ? straighten(G, fc, path).map(G.lonLat) : null;
    fc[ca] = wa; fc[cb] = wb;
    if (!line) return [a, b];
    line[0] = a; line[line.length - 1] = b;
    return line;
  };
  const crossOf = (c, T, lap = null, endBrg = null) => {
    // the way out as he fishes it (a held lap's own way out; a loop's path along its line) and where the lines went in
    const held = !!(lap && lap.held && lap.legs && lap.legs[0] && lap.legs[0].coords.length > 1);
    const outC = held ? lap.legs[0].coords : c.path.map(G.lonLat);
    if (outC.length < 2) return null;
    const F = outC[outC.length - 1];
    const sp = held && lap.start ? lap.start : G.lonLat(c.S);
    // its heading at the far end: its last leg (a loop's path over its last 150 m: a grid path steps one of eight ways)
    let k0 = outC.length - 2;
    while (k0 > 0 && metresBetween(outC[k0], F) < (held ? 1 : 150)) k0--;
    const startBrg = brgOf(outC[k0], F);
    // the chart read fine (5 m) over the way out and all the water in reach of it
    let C = null;
    try {
      C = corridorOf(o.daFeatures, [outC], { offsetFt: o.offsetFt, keepOut: o.koFeatures, shore: coveCrossesShore ? [] : o.shoreFeatures,
                                              padM: CROSS_MAX_M + 150 });
    } catch (_) { return null; }
    // the way out every CROSS_STATION_M, with its heading there (over 100 m either way)
    const cum = [0];
    for (let k = 1; k < outC.length; k++) cum.push(cum[k - 1] + metresBetween(outC[k - 1], outC[k]));
    const total = cum[cum.length - 1];
    if (!(total > CROSS_STATION_M)) return null;
    const at = (m) => {
      let k = 1;
      while (k < cum.length - 1 && cum[k] < m) k++;
      const f = (m - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1]);
      return [outC[k - 1][0] + (outC[k][0] - outC[k - 1][0]) * f, outC[k - 1][1] + (outC[k][1] - outC[k - 1][1]) * f];
    };
    const stations = [];
    for (let m = 0; m <= total + 1e-6; m += CROSS_STATION_M) {
      stations.push({ m, p: at(m), dir: brgOf(at(Math.max(0, m - 100)), at(Math.min(total, m + 100))) });
    }
    // which side is the deeper side: the side the water is deeper on, read 100-300 m out either way, at most stations
    const dv = (p) => { const d = C.depthAt(p); return Number.isFinite(d) ? d : -1; };
    let vote = 0;
    for (const st of stations) {
      let r = 0;
      for (const x of [100, 200, 300]) r += dv(moveBy(st.p, st.dir + Math.PI / 2, x)) - dv(moveBy(st.p, st.dir - Math.PI / 2, x));
      vote += Math.sign(r);
    }
    if (!vote) return null;
    const side = vote > 0 ? 1 : -1;
    // the other side's water, off each station
    const opp = [];
    for (const st of stations) {
      const b = st.dir + (side * Math.PI) / 2;
      let phase = 0, chFrom = -1, chTo = -1, s = -1, e = -1;
      for (let t = 5; t <= CROSS_MAX_M; t += 5) {
        const v = C.depthAt(moveBy(st.p, b, t));
        if (phase === 0) {                                   // this side, to the channel
          if (!(v >= heldFloor)) break;
          if (v > hi) { phase = 1; chFrom = chTo = t; }
        } else if (phase === 1) {                            // over the channel
          if (v > hi) { chTo = t; continue; }
          if (v >= heldFloor) { phase = 2; s = e = t; continue; }
          // the channel runs into the bank: its own edge, short of the shallows
          if (chTo - chFrom >= CROSS_EDGE_M * 2) { phase = 3; s = e = Math.max(chFrom + CROSS_EDGE_M, t - CROSS_EDGE_M); }
          break;
        } else {                                             // the other side's range water
          if (v >= heldFloor && v <= hi) { e = t; continue; }
          break;
        }
      }
      if (phase < 2 || chTo - chFrom < 2 * CROSS_EDGE_M) continue;
      opp.push({ m: st.m, p: moveBy(st.p, b, (s + e) / 2), off: (s + e) / 2 });
    }
    if (opp.length < 2) return null;
    // the longest run of them in reach of each other, from the far end back toward where the lines went in. In reach:
    // no farther apart than CROSS_JOIN_M and the way out between their stations. A point out of reach of the last one
    // kept, where one of the points read off the next CROSS_SKIP_M of the way out is in reach of it, is a line over the
    // channel that found something else (a hump, a shoal, a point's far side) and is passed over, as many as there are
    // there, rather than breaking the run (12/4: on his island sweep such points cut the other side across from the
    // island off the rest, and the Across came back beside his way back for a kilometre; read off stations a few metres
    // along, it did and did not, so a single point passed over was not enough)
    opp.reverse();
    const reach = (a, b) => metresBetween(a.p, b.p) <= CROSS_JOIN_M + Math.abs(a.m - b.m);
    let best = [], run = [opp[0]];
    for (let k = 1; k <= opp.length; k++) {
      const last = run[run.length - 1];
      if (k < opp.length && reach(last, opp[k])) { run.push(opp[k]); continue; }
      let skip = false;
      for (let j = k + 1; j < opp.length && Math.abs(opp[j].m - last.m) <= CROSS_SKIP_M; j++) if (reach(last, opp[j])) { skip = true; break; }
      if (skip) continue;
      if (run.length > best.length) best = run;
      if (k < opp.length) run = [opp[k]];
    }
    const sideM = best.length > 1 ? lineM(best.map((q) => q.p)) : 0;
    if (sideM < Math.max(CROSS_MIN_SIDE_M, 0.3 * total)) return null;
    // a little steadier: each point the middle of it and its neighbours (the water's middle wanders station to station);
    // and where points were passed over, the way between the two either side as a sweep's frame is laid (frameBetween()),
    // so the frame keeps to water no shallower than the floor round what was there
    const steady = best.map((q, k) => {
      if (k === 0 || k === best.length - 1) return q.p;
      const a = best[k - 1].p, b = best[k + 1].p;
      return [(a[0] + q.p[0] + b[0]) / 3, (a[1] + q.p[1] + b[1]) / 3];
    });
    const other = [steady[0]];
    for (let k = 1; k < steady.length; k++) {
      if (metresBetween(steady[k - 1], steady[k]) > CROSS_JOIN_M) other.push(...frameBetween(steady[k - 1], steady[k]).slice(1, -1));
      other.push(steady[k]);
    }
    // the frame: over to it and back from it as a sweep's frame is laid, and along it
    const over1 = frameBetween(F, other[0]), over2 = frameBetween(other[other.length - 1], sp);
    const spine = [...over1, ...other.slice(1, -1), ...over2];
    const ho = { rangeFt: heldRange, floorFt: heldFloor, depthAt: C.depthAt, shallowAt: C.shallowAt, noCross: outC,
                 beside: distanceFrom(C, other), maxTurnDeg: HELD_MAX_TURN_DEG, maxLegM: CROSS_MAX_LEG_M };
    // on from the far end on its own heading, the turn spread over the crossing in his nudges; coming in on the way the
    // day goes on where his nudges allow, else as it can (one search: endBrgSoft)
    let h = heldLine(spine, { ...ho, startBrg, endBrg, endBrgSoft: true }), turn = null;
    // where that cannot be laid (the far end in a cove mouth or against a bank, nothing ahead to swing over), his own turn
    // at the far end first, as a sweep's way back starts (farTurns(): his usual width and then his widest, either side),
    // and on from its end on its heading
    if (!h) {
      const turns = farTurns(F, startBrg, { ...ho, rangeFt: heldRange });
      const widths = [...new Set(turns.map((t) => t.acrossM))];
      // turned round, he is headed back the way the other side runs: over to it a crossing's width on along it, not back
      // to opposite the far end behind him
      const along = [0];
      for (let k = 1; k < other.length; k++) along.push(along[k - 1] + metresBetween(other[k - 1], other[k]));
      for (const t of turns.filter((x) => x.acrossM === widths[0] || x.acrossM === widths[widths.length - 1])) {
        const a0 = t.arc.length > 1 ? t.arc[t.arc.length - 2] : F, a1 = t.arc[t.arc.length - 1];
        const D = metresBetween(t.at, other[0]);
        let j = 0;
        while (j < other.length - 2 && along[j] < D) j++;
        const spineT = [...frameBetween(t.at, other[j]), ...other.slice(j + 1, -1), ...over2];
        h = heldLine(spineT, { ...ho, startBrg: brgOf(a0, a1), endBrg, endBrgSoft: true });
        if (h) { turn = t; break; }
      }
    }
    if (!h) return null;
    const coords = turn ? [F, ...turn.arc.slice(0, -1), ...h.coords] : h.coords;
    // how far over each way, and how much of it is on the other side (within BESIDE_MAX_M of its water)
    const bes = ho.beside;
    let firstOn = -1, lastOn = -1, onM = 0, walked = 0;
    for (let k = 1; k < coords.length; k++) {
      const a = coords[k - 1], b = coords[k], m = metresBetween(a, b), n = Math.max(1, Math.ceil(m / 10));
      for (let t = 0; t < n; t++) {
        const p = [a[0] + ((b[0] - a[0]) * (t + 0.5)) / n, a[1] + ((b[1] - a[1]) * (t + 0.5)) / n];
        if (bes.distAt(p) <= BESIDE_MAX_M) { onM += m / n; if (firstOn < 0) firstOn = walked; lastOn = walked + m / n; }
        walked += m / n;
      }
    }
    if (firstOn < 0) return null;
    const lengthM = Math.round(walked);
    return { coords, lengthM, turnAcrossM: turn ? turn.acrossM : null, minutes: Math.round(minutesFor(lengthM, trollMph)), acrossM: Math.round(firstOn),
             backAcrossM: Math.round(walked - lastOn), otherSideM: Math.round(onM),
             overMid: [(F[0] + other[0][0]) / 2, (F[1] + other[0][1]) / 2],
             held: { headings: h.headings, legsM: h.legsM, inRange: Math.round(h.inRange * 100) / 100, shallowestFt: h.shallowestFt,
                     maxTurnDeg: HELD_MAX_TURN_DEG, floorFt: heldFloor, rangeFt: heldRange } };
  };
  /**
   * THE OPEN WATER A WIND HAS TO BUILD CHOP IN, from `pt` toward each of the eight compass points (N, NE, ... NW): metres
   * over charted water before the shore. On the water the panel reads the one the hour's wind comes from. Ryan: "its more
   * the chop than the wind exactly... just have it offer it up and let me decide". Capped at 8 km.
   */
  const fetch8 = (pt) => {
    if (!Array.isArray(pt)) return null;
    return [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
      const b = (deg * Math.PI) / 180;
      let m = 0;
      for (; m < 8000; m += 50) {
        const q = [pt[0] + (Math.sin(b) * (m + 50)) / mPerDegLon(pt[1]), pt[1] + (Math.cos(b) * (m + 50)) / M_PER_DEG_LAT];
        const d = G.at(q);
        if (!(Number.isFinite(d) && d > 0)) break;
      }
      return m;
    });
  };
  /** A lap's line, leg into leg. */
  const lapLine = (lap) => lap.legs.flatMap((l, k) => (k ? l.coords.slice(1) : l.coords));
  /**
   * ONE SWEEP AS A HELD LINE (plan-held.js): out from where the lines go in to `T` in straight legs over the range, and
   * back beside it on the same side, both read on the chart at 5 m. `path` is the planner's own way along its line from
   * S to T, the frame the legs are laid on. Timed as fished, its far end turned wide (wideTurns()). null where no held
   * line fits; the sweep is then laid round its line as before (loopOf()).
   */
  // THE FRAME A HELD LINE IS LAID ON: the shortest way by water no shallower than the floor, not the middle line's own
  // path (12/1: from his lines-in spot that path went round the point into the Clearwater cove mouth before turning down
  // the lake, and the way out went with it). The contour's path only where there is no such way.
  let floorCost = null;
  const floorCostOf = () => {
    if (!floorCost) {
      floorCost = new Float64Array(n()).fill(Infinity);
      for (let k = 0; k < n(); k++) {
        const d = G.d[k];
        if (d >= heldFloor) floorCost[k] = 1 + (d > hi ? ((d - hi) / steer) ** 2 : 0);
      }
    }
    return floorCost;
  };
  const spineOf = (path) => {
    const S0 = path[0], T0 = path[path.length - 1];
    floorCostOf();
    if (!(floorCost[T0] < Infinity)) return path;
    const sp = shortestFrom(G, floorCost, S0, { dst: T0 });
    const p2 = sp.prev[T0] >= 0 ? pathTo(sp.prev, S0, T0) : null;
    return p2 && p2.length >= 2 ? p2 : path;
  };
  const corridorFor = (lines) => {
    try {
      return corridorOf(o.daFeatures, lines, { offsetFt: o.offsetFt, keepOut: o.koFeatures, shore: coveCrossesShore ? [] : o.shoreFeatures });
    } catch (_) { return null; }
  };
  /**
   * OVER HIS TURN SPOT, NOT SHORT OF IT (12/24). Ryan, shown the sweep to his spot on Moultrie's flat turning 130 m off the
   * fish he set it for: "you realize that i have to actually troll directly over that water and not turn around before
   * it right?". The six came from 24-29 ft and the sweep never goes over water under the reports' 28, so it turned at the
   * edge. His spot is his word on that water: within TURN_SPOT_REACH_M of it the floor is his steering band under the spot's
   * own water. The way out goes over the spot itself and SPOT_PAST_M on, and turns there.
   *
   * OVER HIS FISH BY THE SPOT ON THE WAY (the same evening). He set it past the six, where he turns, and the way out came at
   * it from the drop-off, 60-100 m wide of them: "doesn't look like it wants to go over the fish". So where he has caught the
   * day's fish within that reach of his spot, on any date, the way out lines up on the straight line over the most of them
   * (lineOverFish()), runs it, and goes on to his spot where that lies ahead. Only where the sweep as laid
   * misses the spot (SPOT_MISS_M): his two on Wateree are passed at 5 and 11 m, and going the last of it there would have
   * put his baits over 15 ft water.
   * {out, ho (the held options with the floor let down there), floorFt} or null where the water will not hold it.
   */
  const overSpot = (out, at, C, ho) => {
    const q = out.coords, own = C.shallowAt(at);
    if (!Number.isFinite(own)) return null;
    const brgOf = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
    const inReach = (p, to) => metresBetween(p, to) <= TURN_SPOT_REACH_M;
    const baits = Math.max(1, fin(o.baitFloorFt) ? Number(o.baitFloorFt) : 0);
    const least = Math.max(baits, Math.min(heldFloor, Math.floor(own)) - steer);
    // his fish by the spot, in water his crankbaits clear, and the straight line over the most of them
    const line = lineOverFish((o.fishAt || []).filter((f) => Array.isArray(f) && inReach(f, at) && C.shallowAt(f) >= baits), at);
    let under = Infinity, fishFt = Infinity;
    if (line) {
      const k = Math.max(1, Math.ceil(metresBetween(line.A, line.B) / 5));
      for (let t = 0; t <= k; t++) {
        const v = C.shallowAt([line.A[0] + ((line.B[0] - line.A[0]) * t) / k, line.A[1] + ((line.B[1] - line.A[1]) * t) / k]);
        under = Math.min(under, Number.isFinite(v) ? v : -Infinity);
      }
      for (const f of [line.A, line.B]) fishFt = Math.min(fishFt, C.shallowAt(f));
    }
    // his spot ahead of the fish where it can be, so the way out runs over them on its way to it; else the other way round;
    // else over the spot alone
    const passes = [...(line ? [[line.A, line.B], [line.B, line.A]] : []), [at, at]];
    for (const [A, B] of passes) {
      // over his fish the floor is the water they came from, no more than his steering band under it
      const fish = A !== at;
      const fl = fish ? Math.max(baits, Math.min(least, Math.floor(Math.max(under, fishFt - steer)))) : least;
      const near = (p) => inReach(p, at) || inReach(p, A) || inReach(p, B);
      const lift = (f, up) => (p) => { const v = f(p); return v >= fl && v < up && near(p) ? up : v; };
      const h2 = { ...ho, shallowAt: lift(C.shallowAt, heldFloor), depthAt: lift(C.depthAt, lineA) };
      const clear = (a, b) => {
        const k = Math.max(1, Math.ceil(metresBetween(a, b) / 10));
        for (let t = 0; t <= k; t++) if (!(h2.shallowAt([a[0] + ((b[0] - a[0]) * t) / k, a[1] + ((b[1] - a[1]) * t) / k]) >= heldFloor)) return false;
        return true;
      };
      const run = metresBetween(A, B) >= SPOT_MISS_M ? brgOf(A, B) : null;
      if (run != null && !clear(A, B)) continue;
      // where the way out may leave its line, and its heading there: where it last comes within reach of where it is going,
      // and sooner, every half that reach back to three times it (mine). Ryan drew it leaving the drop-off about 850 m out
      // and going straight up over the fish. Of the ways that hold, the shortest: the straightest.
      const cuts = [];
      let far = TURN_SPOT_REACH_M;
      for (let k = q.length - 1; k > 0 && far <= 3 * TURN_SPOT_REACH_M; k--) {
        const P = q[k - 1], Q = q[k], m = metresBetween(P, Q), steps = Math.max(1, Math.ceil(m / 10));
        for (let t = steps; t >= 0 && far <= 3 * TURN_SPOT_REACH_M; t--) {
          const p = [P[0] + ((Q[0] - P[0]) * t) / steps, P[1] + ((Q[1] - P[1]) * t) / steps];
          if (metresBetween(p, A) < far) continue;
          cuts.push({ k, p, brg: brgOf(P, Q) });
          far += TURN_SPOT_REACH_M / 2;
        }
      }
      const to = G.cellOf(A);
      if (!cuts.length || to < 0) continue;
      const cost = new Float64Array(n()).fill(Infinity);
      for (let k = 0; k < n(); k++) if (G.d[k] >= heldFloor || (G.d[k] >= fl && near(G.lonLat(k)))) cost[k] = 1;
      cost[to] = 1;
      let best = null;
      for (const cut of cuts) {
        const from = G.cellOf(cut.p);
        if (from < 0) continue;
        const was = cost[from]; cost[from] = 1;
        const sp = shortestFrom(G, cost, from, { dst: to });
        const way = sp.prev[to] >= 0 ? pathTo(sp.prev, from, to) : null;
        cost[from] = was;
        if (!way || way.length < 2) continue;
        const h = heldLineEased([cut.p, ...way.slice(1, -1).map(G.lonLat), A], { ...h2, startBrg: cut.brg, ...(run != null ? { endBrg: run } : {}) });
        if (!h) continue;
        const pts = h.coords.slice();
        if (run != null) pts.push(B);
        let brg = brgOf(pts[pts.length - 2], pts[pts.length - 1]);
        // on from the fish to his spot, where it lies ahead within a held line's eased nudge and the water holds
        if (fish && metresBetween(B, at) >= 10) {
          const on = brgOf(B, at);
          if (angDiff(on, brg) <= (HELD_MAX_TURN_DEG * Math.PI) / 180 && clear(B, at)) { pts.push(at); brg = on; }
        }
        const end = pts[pts.length - 1];
        let past = null;
        for (let m = SPOT_PAST_M; m > 0 && !past; m -= 10) {
          const p = [end[0] + (Math.sin(brg) * m) / mPerDegLon(end[1]), end[1] + (Math.cos(brg) * m) / M_PER_DEG_LAT];
          if (clear(end, p) && farTurns(p, brg, { ...h2, rangeFt: backRange }).length) past = p;
        }
        if (!past) continue;
        const L = lineOf([...q.slice(0, cut.k), ...pts, past], h2);
        if (!best || L.lengthM < best.L.lengthM) best = { L, deg: h.maxTurnDeg };
      }
      if (best) return { out: { ...best.L, maxTurnDeg: Math.max(out.maxTurnDeg || 0, best.deg) }, ho: h2, floorFt: fl, fishN: fish ? line.n : 0 };
    }
    return null;
  };
  const heldLap = (c, T, path, pre = {}) => {
    if (!Array.isArray(path) || path.length < 2) return null;
    const spine = spineOf(path).map(G.lonLat);
    const C = corridorFor([spine, ...(pre.out ? [pre.out.coords] : []), ...(pre.over ? [[pre.over, pre.over]] : [])]);
    if (!C) return null;
    let ho = { rangeFt: outRange, floorFt: heldFloor, depthAt: C.depthAt, shallowAt: C.shallowAt };
    // water the day's sweeps before this one trolled: kept off where the range allows (12/27, newWaterSweeps())
    if (pre.avoid && pre.avoid.length) ho = { ...ho, avoid: distanceFromLines(C, pre.avoid) };
    let out = pre.out || heldLineEased(spine, ho);
    if (!out) return null;
    let legFloor = heldFloor, overFish = 0;
    if (pre.over) {
      const ov = overSpot(out, pre.over, C, ho);
      if (!ov) return null;
      out = ov.out; ho = ov.ho; legFloor = ov.floorFt; overFish = ov.fishN;
    }
    // the way back starts across his turn's width from the far end (farTurns()), and runs back beside the way out over the
    // deeper part of the range, never touching it but where it comes in, and no nearer it than his tightest turn is wide
    // (HELD_APART_M) away from there. Of his turns, his usual width first and then wider (12/2: "153m is really wide"),
    // the side whose way back holds that part best; only where none can be laid with his nudges, the nudges eased (another
    // width before a bigger nudge: 12/01, toward the Lakeside cove the widest turn's way back needed 60 degree nudges and
    // chased the depth, which he said not to do)
    const rev0 = spine.slice().reverse();
    rev0[rev0.length - 1] = out.coords[0];
    const backOpts = (line) => ({ ...ho, rangeFt: backRange, beside: distanceFrom(C, line.coords), noCross: line.coords,
                                  meetAt: line.coords[0] });
    // the way back's frame from where the way out ends: the spine back from its point nearest there
    const revFrom = (F) => {
      let k0 = 0, dmin = Infinity;
      for (let k = 0; k < rev0.length; k++) { const d = metresBetween(rev0[k], F); if (d < dmin) { dmin = d; k0 = k; } }
      return [F, ...rev0.slice(k0 + 1)];
    };
    // where the day goes on through where the lines went in into the other sweep, its way back comes in heading on into
    // that sweep's way out (pre.endBrg), as his nudges allow; where it cannot, it comes in as it can
    const backFrom = (line, turns, quick = false) => {
      const q = line.coords, F = q[q.length - 1], bo = backOpts(line), rev = revFrom(F);
      // each turn's way back laid as legs once (heldGraph()); each nudge limit and heading in is then the search alone
      const graphs = new Map();
      const graphOf = (t, minLegM) => {
        const k = `${turns.indexOf(t)}|${minLegM}`;
        if (!graphs.has(k)) graphs.set(k, heldGraph([t.at, ...rev.slice(1)], { ...bo, minLegM }));
        return graphs.get(k);
      };
      for (const endBrg of pre.endBrg != null && !quick ? [pre.endBrg, null] : [null]) {
        for (const [deg, minLegM] of quick ? heldEaseSteps(ho).slice(0, 1) : heldEaseSteps(ho)) {
          // a quick try (a sooner turn) lays the way back from his usual and his widest turn only: each is a search
          const widths = [...new Set(turns.map((t) => t.acrossM))];
          for (const wd of quick ? [...new Set([widths[0], widths[widths.length - 1]])] : widths) {
            let best = null;
            for (const t of turns.filter((x) => x.acrossM === wd)) {
              // the way back goes on from the half circle's end on its heading, a nudge at most
              const a0 = t.arc.length > 1 ? t.arc[t.arc.length - 2] : F, a1 = t.arc[t.arc.length - 1];
              const startBrg = Math.atan2((a1[0] - a0[0]) * mPerDegLon(a0[1]), (a1[1] - a0[1]) * M_PER_DEG_LAT);
              const g = graphOf(t, minLegM);
              const r = g ? g.solve({ ...bo, startBrg, endBrg, maxTurnDeg: deg, minLegM }) : null;
              if (r && (!best || r.inRange > best.r.inRange)) best = { r, t };
            }
            if (best) return { back: { ...best.r, maxTurnDeg: deg }, ft: best.t };
          }
        }
      }
      return null;
    };
    const farBrg = (line) => { const q = line.coords, F0 = q[q.length - 1], P0 = q[q.length - 2];
      return Math.atan2((F0[0] - P0[0]) * mPerDegLon(F0[1]), (F0[1] - P0[1]) * M_PER_DEG_LAT); };
    const turnO = { ...ho, rangeFt: backRange };
    const turnsAtF = farTurns(out.coords[out.coords.length - 1], farBrg(out), turnO);
    let got = backFrom(out, turnsAtF), shortM = 0;
    // NONE OF HIS TURNS HOLDS AT THE FAR END ITSELF (12/2, his southern spot on Wateree, on the edge of the bank: the turn
    // there was a 180 with the way back on top of the way out): the turn made sooner, as little sooner as one of his can be
    // made with a way back from it, every 25 m and at the first two places one holds (mine: each try lays the way back
    // from every turn), with his own nudges, no more than his own turn's width back (turnSooner()). Only there: where his
    // turns hold and no way back can be laid from them, trying sooner as well made laying the day slow ("i noticed the
    // slowdown after you fixed where it just turned around") and found none.
    if (!got && !turnsAtF.length) {
      const soon = turnSooner(out, turnO, ho, { stepM: 25, tries: 2, accept: (line, turns) => backFrom(line, turns, true) });
      if (soon) { out = { ...soon.line, maxTurnDeg: out.maxTurnDeg }; got = soon.took; shortM = soon.shortM; }
    }
    const F = out.coords[out.coords.length - 1];
    const ft = got ? got.ft : null;
    // none anywhere there: back from the far end itself, and the turn is wideTurns()'s
    const back = got ? got.back : heldLineEased(revFrom(F), backOpts(out));
    if (!back) return null;
    const held = (h, half) => ({ coords: h.coords, lengthM: h.lengthM, half, edgeFt: legFloor, lineFt: c.lineFt,
                                 held: { headings: h.headings, legsM: h.legsM, inRange: Math.round(h.inRange * 100) / 100,
                                         shallowestFt: h.shallowestFt, maxTurnDeg: h.maxTurnDeg } });
    // the far end's half circle rides on the way back, ahead of its held line
    const arcM = ft ? ft.arc.reduce((a, q, k) => a + metresBetween(k ? ft.arc[k - 1] : F, q), 0) : 0;
    const backLeg = held(back, 'back');
    if (ft) {
      backLeg.coords = [...ft.arc.slice(0, -1), ...back.coords]; backLeg.lengthM = Math.round(back.lengthM + arcM);
      backLeg.turnAcrossM = ft.acrossM; backLeg.turnArcM = Math.round(arcM);
    }
    const outLeg = held(out, 'out');
    if (shortM) outLeg.turnedShortM = shortM;
    const legs = [outLeg, backLeg];
    // by his spot the floor was let down: what is really under each way, the turn with it
    if (pre.over) for (const l of legs) l.held.shallowestFt = rangeAlong(l.coords, { rangeFt: heldRange, depthAt: C.depthAt }).shallowestFt;
    const m = out.lengthM + backLeg.lengthM;
    const wide = wideTurns(legs);
    // NO WIDE TURN AT THE FAR END IS NO FAR END (12/30, lap 2 on Moultrie): no half circle of his held there (`ft`), the way
    // back was laid from the far end itself, and no wide turn fitted there either, so the box turned about 193 degrees
    // with the lines out. His 11/28: "180 degree turns are a lost or tangled bait... the only time i would turn that sharp
    // is if the rods are reeled in... otherwise big wide turns always"; 12/24: "i would rather drop that second sweep then
    // turn where it tried to turn me". So that far end is not laid (within 100 m of it along the line: mine, a turn's
    // own width and then some).
    if (!ft && (wide.linesIn || []).some((t) => Math.abs(Number(t.atM) - out.lengthM) <= 100)) return null;
    const wideM = Math.round(wide.legs.reduce((a, l) => a + l.lengthM, 0));
    return { lineFt: c.lineFt, legs, m: wideM, laidM: m, start: out.coords[0], end: back.coords[back.coords.length - 1],
             minutes: Math.round(minutesFor(wideM, trollMph)), structure: 0, held: true, ...(overFish ? { overFish } : {}) };
  };
  /** The sweeps from `E` as laps, each with what its far end offers ({arm, farEnd, farther, cross}). */
  /**
   * THE TWO WAYS OUT AS ONE LINE THROUGH WHERE THE LINES GO IN (12/1, his "passing in front of this area 34.37579
   * -80.73744 would be fine"): from one far end, through there, to the other, nudged there no more than anywhere else,
   * so passing it from one sweep into the next is a pass and not a turn. {[arm]: way out from there, its first heading}
   * or null where the two cannot be laid as one.
   */
  const throughOuts = (ca, cb) => {
    if (!ca || !cb || ca.S !== cb.S) return null;
    const pa = spineOf(ca.path), pb = spineOf(cb.path);
    const sb = pb.slice().reverse().map(G.lonLat), sa = pa.map(G.lonLat);
    const spine = [...sb, ...sa.slice(1)];
    let viaM = 0;
    for (let k = 1; k < sb.length; k++) viaM += metresBetween(sb[k - 1], sb[k]);
    const C = corridorFor([spine]);
    if (!C) return null;
    const ho = { rangeFt: outRange, floorFt: heldFloor, depthAt: C.depthAt, shallowAt: C.shallowAt };
    const h = heldLineEased(spine, { ...ho, viaM });
    if (!h) return null;
    // where the line passed by where the lines go in: the point it went through there
    const S0 = G.lonLat(ca.S);
    let kv = 0, bd = Infinity;
    h.coords.forEach((q, k) => { const d = metresBetween(q, S0); if (d < bd) { bd = d; kv = k; } });
    if (bd > 1.5 * HELD_STEP_M || kv === 0 || kv === h.coords.length - 1) return null;
    const piece = (coords) => {
      const legsM = [], headings = [];
      for (let k = 1; k < coords.length; k++) {
        legsM.push(Math.round(metresBetween(coords[k - 1], coords[k])));
        headings.push(Math.round(((Math.atan2((coords[k][0] - coords[k - 1][0]) * mPerDegLon(coords[k - 1][1]),
          (coords[k][1] - coords[k - 1][1]) * M_PER_DEG_LAT) * 180) / Math.PI + 360) % 360));
      }
      const r = rangeAlong(coords, ho);
      return { coords, lengthM: legsM.reduce((x, y) => x + y, 0), legsM, headings, inRange: r.inRange, shallowestFt: r.shallowestFt,
               maxTurnDeg: h.maxTurnDeg, brg0: (headings[0] * Math.PI) / 180 };
    };
    const coords = h.coords;
    return { [ca.arm]: piece(coords.slice(kv)), [cb.arm]: piece(coords.slice(0, kv + 1).reverse()) };
  };
  /** The metres from `pt` to a line. */
  const offLine = (line, pt) => {
    let b = Infinity;
    for (let k = 1; k < line.length; k++) {
      const A = line[k - 1], B = line[k], kx = mPerDegLon(pt[1]);
      const ax = (A[0] - pt[0]) * kx, ay = (A[1] - pt[1]) * M_PER_DEG_LAT, bx = (B[0] - pt[0]) * kx, by = (B[1] - pt[1]) * M_PER_DEG_LAT;
      const dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      b = Math.min(b, Math.hypot(ax + dx * f, ay + dy * f));
    }
    return b;
  };
  const sweepsFrom = (E, exact = false, near = false) => {
    const laps = [];
    const cands = sweepCandidates(E, exact, near);
    const ca = cands.find((x) => x.arm === 'A'), cb = cands.find((x) => x.arm === 'B');
    const thru = throughOuts(ca, cb);
    for (const c of cands) {
      const other = thru && (c.arm === 'A' ? thru.B : thru.A);
      let lap = (thru && thru[c.arm] ? heldLap(c, c.T, c.path, { out: thru[c.arm], endBrg: other ? other.brg0 : null }) : null)
        || heldLap(c, c.T, c.path) || loopOf(c);
      if (!lap) continue;
      // over his turn spot itself, where the water holds it (overSpot()); else the sweep as laid, and how far short it is
      let shortOf = null, over = null;
      const missM = c.spot ? offLine(lapLine(lap), c.spot.at) : 0;
      if (missM > SPOT_MISS_M) {
        const L0 = lap.held ? lap.legs[0] : null;
        over = L0 ? heldLap(c, c.T, c.path, { over: c.spot.at, endBrg: other ? other.brg0 : null,
          out: { coords: L0.coords, lengthM: L0.lengthM, ...L0.held } }) : null;
        if (over) lap = over;
        else shortOf = Math.round(missM);
      }
      const farAt = over ? lap.legs[0].coords[lap.legs[0].coords.length - 1] : G.lonLat(c.T);
      const fl = c.farther ? heldLap(c, c.farther.T, c.farther.path) || loopOf({ ...c, T: c.farther.T, alongM: c.farther.alongM }) : null;
      const cross = crossOf(c, c.T, lap, other ? other.brg0 : null);
      lap.sweep = {
        arm: c.arm, lineFt: c.lineFt, outM: Math.round(c.alongM), farEnd: farAt, start: lap.held && lap.start ? lap.start : G.lonLat(c.S),
        // held over the range, never under the floor (plan-held.js); where his turn spot set the far end, which
        held: !!lap.held, rangeFt: heldRange, outRangeFt: outRange, backRangeFt: backRange, floorFt: heldFloor, turnSpot: c.spot ? { at: c.spot.at, id: c.spot.id || null, ...(shortOf != null ? { shortM: shortOf } : {}),
          ...(over ? { overFt: Math.min(...lap.legs.map((l) => l.held.shallowestFt)), ...(lap.overFish ? { fishN: lap.overFish } : {}) } : {}) } : null,
        // the floor set by his crankbaits, not the reports' water (12/21): which bait
        ...(baitFloor != null && o.baitFloorBait ? { floorBait: String(o.baitFloorBait) } : {}),
        farther: fl ? { coords: lapLine(fl), lengthM: fl.m, minutes: fl.minutes, outM: Math.round(c.farther.alongM), farEnd: G.lonLat(c.farther.T) } : null,
        cross: cross || null,
        // how much open water a wind has to build chop in, at the far end and half way over (fetch8())
        fetchM: { far: fetch8(G.lonLat(c.T)), across: cross ? fetch8(cross.overMid) : null },
      };
      Object.defineProperty(lap, 'cand', { value: c, enumerable: false });
      laps.push(lap);
    }
    // NEW WATER BEFORE ANY IS GONE ROUND AGAIN (12/27). Ryan, of a Moultrie day of two sweeps gone round three times:
    // "there is so much more water that is in the correct depth bands that it makes 0 sense to repeat water", and "the
    // repeating loops works on wateree because of the type of lake it is... they don't really work here". So after the
    // first sweep each way, more each way where the range holds them: laid as those were, from where the lines go in to the
    // same far end, but kept off the water the day's sweeps already trolled (FISHED_M), and kept only where half of it is
    // new (mine: the 11/6 loops' rule). lapsIn() fishes them in turn, one way then the other, before going round again;
    // where the water is a strip, none is new and the day goes round as it did.
    const fished = laps.map(lapLine);
    // sweeps laid and turned down (not the day's water): kept clear of when the next far end is looked for, not counted fished
    const tried = [];
    const newShare = (line) => {
      let n = 0, fresh = 0;
      for (let k = 1; k < line.length; k++) {
        const a = line[k - 1], b = line[k], m = metresBetween(a, b), s = Math.max(1, Math.ceil(m / 20));
        for (let t = 0; t < s; t++) {
          const p = [a[0] + ((b[0] - a[0]) * t) / s, a[1] + ((b[1] - a[1]) * t) / s];
          // every sweep leaves and comes back past where the lines go in: that stretch is not counted either way
          if (metresBetween(p, line[0]) < HUB_M) continue;
          n++;
          if (fished.every((f) => offLine(f, p) > FISHED_M)) fresh++;
        }
      }
      return n ? fresh / n : 0;
    };
    // the grid's cells within `m` of the water trolled so far
    const fishedCells = (m) => {
      const mask = new Uint8Array(n()), r = Math.ceil(m / cellM);
      for (const line of [...fished, ...tried]) for (let k = 1; k < line.length; k++) {
        const a = line[k - 1], b = line[k], s = Math.max(1, Math.ceil(metresBetween(a, b) / cellM));
        for (let t = 0; t <= s; t++) {
          const c0 = G.cellOf([a[0] + ((b[0] - a[0]) * t) / s, a[1] + ((b[1] - a[1]) * t) / s]);
          if (c0 < 0) continue;
          const [ci, cj] = ijOf(c0);
          for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
            const i = ci + di, j = cj + dj;
            if (i >= 0 && j >= 0 && i < G.w && j < G.h && Math.hypot(di, dj) * cellM <= m) mask[j * G.w + i] = 1;
          }
        }
      }
      return mask;
    };
    // A sweep the same way as `c` but to new water: its frame laid over the line's water with the water already trolled
    // dearer (FISHED_COST), its far end the farthest of the line's water within SWEEP_OUT_M along that frame that lies more
    // than twice FISHED_M off what was trolled, no more than a right angle off `c`'s way as the crow flies.
    const bearingFrom = (s0, k) => { const [si, sj] = ijOf(s0), [ai, aj] = ijOf(k); return Math.atan2(aj - sj, ai - si); };
    const newWayLike = (c, outM = SWEEP_OUT_M, skip = []) => {
      if (!c || !c.cost) return null;
      const near = fishedCells(FISHED_M), clear = fishedCells(2 * FISHED_M);
      const cost = Float64Array.from(c.cost, (v, k) => (v < Infinity && near[k] ? v * FISHED_COST : v));
      const t = shortestFrom(G, cost, c.S);
      const way = bearingFrom(c.S, c.T);
      let T = -1, bl = 0;
      for (let k = 0; k < n(); k++) {
        const len = t.len[k];
        if (!(len <= outM) || len <= bl || clear[k] || !(G.d[k] >= lo && G.d[k] <= hi)) continue;
        if (angDiff(bearingFrom(c.S, k), way) > Math.PI / 2) continue;
        // a far end tried this round whose sweep was not the day's water: another, away from it
        if (skip.length && skip.some((p) => metresBetween(G.lonLat(k), p) < SKIP_FAR_M)) continue;
        bl = len; T = k;
      }
      if (T < 0 || bl < LAP_MIN_OUT_M) return null;
      const path = pathTo(t.prev, c.S, T);
      return path ? { ...c, T, alongM: bl, path, cost, farther: null, spot: null } : null;
    };
    const bases = laps.filter((l) => l.held && l.cand);
    // the metres of a line over the day's held range, past where the lines go in; `fresh`: only what no sweep before it
    // trolled (FISHED_M). A sweep across the deep is judged by the range water it reaches, not the deep it crosses (NEW_RANGE_MIN_M)
    const rangeM = (line, fresh) => {
      let m = 0;
      for (let k = 1; k < line.length; k++) {
        const a = line[k - 1], b = line[k], seg = metresBetween(a, b), s = Math.max(1, Math.ceil(seg / 20));
        for (let t = 0; t < s; t++) {
          const p = [a[0] + ((b[0] - a[0]) * t) / s, a[1] + ((b[1] - a[1]) * t) / s];
          if (metresBetween(p, line[0]) < HUB_M) continue;
          const kc = G.cellOf(p), d = kc < 0 ? NaN : G.d[kc];
          if (!(d >= heldRange[0] && d <= heldRange[1])) continue;
          if (fresh && !fished.every((f) => offLine(f, p) > FISHED_M)) continue;
          m += seg / s;
        }
      }
      return m;
    };
    const rangeBar = NEW_RANGE_MIN_M;
    // IT DOES NOT LEAVE WHERE THE LINES GO IN THE OTHER WAY'S WAY (12/27): in the app on Moultrie a sweep "the north way"
    // whose far end lay west went round by the dam, the south way, and the day went out along the dam four times; one way
    // then the other is the way the boat goes. A sweep's way is where its way out is LAP_MIN_OUT_M along (mine).
    const leaveBrg = (lap) => {
      const q = lap.legs[0].coords;
      let m = 0;
      for (let k = 1; k < q.length; k++) {
        const s = metresBetween(q[k - 1], q[k]);
        if (m + s >= LAP_MIN_OUT_M) {
          const f = (LAP_MIN_OUT_M - m) / s, p = [q[k - 1][0] + (q[k][0] - q[k - 1][0]) * f, q[k - 1][1] + (q[k][1] - q[k - 1][1]) * f];
          return brgOf(q[0], p);
        }
        m += s;
      }
      return brgOf(q[0], q[q.length - 1]);
    };
    // a sweep laid from ase that leaves the way another first sweep does, and nearer that way than its own: that way's
    // water, not this one's (one that leaves a way no first sweep goes is a way of its own: from Greenwood's access area
    // there is no second way, and a sweep 91 degrees off the first one is one)
    const leavesTheOtherWay = (L, base) => {
      const b = leaveBrg(L), own = angDiff(b, leaveBrg(base));
      return bases.some((o) => o !== base && o.sweep && base.sweep && o.sweep.arm !== base.sweep.arm
        && angDiff(b, leaveBrg(o)) <= SAME_WAY && angDiff(b, leaveBrg(o)) < own);
    };
    for (let round = 1; round <= NEW_SWEEPS_EACH_WAY; round++) {
      let added = 0;
      for (const base of bases) {
        // nearest first: the near water is swept before a sweep reaches farther, half a sweep's length more each round
        const outM = SWEEP_OUT_M * Math.min(1.5, 1 + (round - 1) / 2);
        const skip = [];
        let c = null, lap = null, line = null, share = 0, newM = 0;
        for (let tr = 0; tr < FAR_TRIES && !lap; tr++) {
          c = newWayLike(base.cand, outM, skip);
          if (!c) break;
          skip.push(G.lonLat(c.T));
          // its frame first, which costs little: one way along it, with less than a quarter of the new range water a sweep
          // (out and back) needs, lays none (mine)
          const frame = c.path.map(G.lonLat);
          if (rangeM(frame, true) < rangeBar / 4) { tried.push(frame); continue; }
          const L = heldLap(c, c.T, c.path, { avoid: fished });
          // new water that is not the day's water is no gain: it must troll at least NEW_RANGE_MIN_M of new range water. How
          // much of it runs over water already trolled on the way there is not asked: every sweep leaves from where the lines
          // go in, and the way to new water may run along a sweep before it (12/27: asking half of it new turned down sweeps
          // of 1.4-1.6 km of new range water, and the day went round its first sweep again)
          if (!L || !L.held) continue;
          if (leavesTheOtherWay(L, base)) { tried.push(lapLine(L)); continue; }
          const ln = lapLine(L), sh = newShare(ln), nm = rangeM(ln, true);
          if (!(nm >= rangeBar)) { tried.push(ln); continue; }
          lap = L; line = ln; share = sh; newM = nm;
        }
        if (!lap) continue;
        lap.sweep = { ...base.sweep, farEnd: lap.legs[0].coords[lap.legs[0].coords.length - 1],
                      turnSpot: null, farther: null, cross: null, fresh: round, newShare: Math.round(share * 100) / 100,
                      newRangeM: Math.round(newM) };
        Object.defineProperty(lap, 'cand', { value: c, enumerable: false });
        laps.push(lap); fished.push(line); added++;
      }
      // none this round: a round that may reach farther still gets its try
      if (!added && 1 + round / 2 > 1.5) break;
    }
    return laps;
  };
  /**
   * THE LAST SWEEP OF THE DAY, TURNED SOONER (12/1): where the day has time left that no whole sweep fits, the next sweep
   * goes out only as far as the time allows and turns there, held and turned wide like any other, so the day ends at
   * the ramp on time rather than an hour or two early. Its far end offers nothing more (no farther, no across): the time
   * is spent. null where not even LAP_MIN_OUT_M out fits.
   */
  const shortMemo = new Map();
  const shortSweep = (lap, availMin) => {
    const c = lap && lap.cand;
    if (!c || !lap.held || !(availMin > 0)) return null;
    // by the sweep's own far end as well as its arm: since 12/27 an arm has more than one sweep (newWayLike())
    const key = `${c.arm}|${c.T}|${Math.floor(availMin / 5)}`;
    if (shortMemo.has(key)) return shortMemo.get(key);
    let res = null;
    const cum = [0];
    for (let k = 1; k < c.path.length; k++) cum.push(cum[k - 1] + metresBetween(G.lonLat(c.path[k - 1]), G.lonLat(c.path[k])));
    for (let f = 1; f >= 0.7 && !res; f -= 0.1) {
      const outM = ((availMin * mPerMin - 250) / 2) * f;
      if (outM < LAP_MIN_OUT_M) break;
      // the time left nearly a whole sweep's: the held line runs longer than its frame, so sooner still (12/27: it gave up
      // here, and the day went round a sweep again with a sweep to new water left unfished)
      if (outM >= cum[cum.length - 1] - 100) continue;
      let k = 1;
      while (k < cum.length - 1 && cum[k] < outM) k++;
      const L = heldLap(c, c.path[k], c.path.slice(0, k + 1));
      // A SWEEP TURNED SOONER STILL GOES OUT LAP_MIN_OUT_M AS LAID (1/2/27). His 1/1 Wateree plan's last sweep went 325 m out
      // and 605 m back into the time left, where the held line ran shorter than its frame; his: "This doesn't look like
      // sweeps? Did I do something wrong?", and 12/24: "i would rather drop that second sweep then turn where it tried to turn
      // me". So one that does not is not laid, and the time is his; turned sooner still, it goes out shorter still.
      const outLaid = L && Array.isArray(L.legs) && L.legs[0] ? Number(L.legs[0].lengthM) || 0 : 0;
      if (L && outLaid < LAP_MIN_OUT_M) break;
      if (L && L.minutes <= availMin) {
        L.sweep = { ...lap.sweep, outM: Math.round(cum[k]), farEnd: G.lonLat(c.path[k]), short: true, turnSpot: null,
                    farther: null, cross: null, fetchM: { far: fetch8(G.lonLat(c.path[k])), across: null } };
        res = L;
      }
    }
    shortMemo.set(key, res);
    return res;
  };

  // In turn from where the run comes in: the nearest start with at least half its water new, then the nearest to that,
  // so the trolls between loops stay short.
  const chooseLoops = (cands, E) => {
    const covered = new Uint8Array(n());
    const rad = Math.ceil(COVER_M / cellM);
    const cover = (path) => {
      for (const c of path) {
        const i = c % G.w, j = (c - i) / G.w;
        for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
          if (di * di + dj * dj > rad * rad) continue;
          const i2 = i + di, j2 = j + dj;
          if (i2 >= 0 && j2 >= 0 && i2 < G.w && j2 < G.h) covered[j2 * G.w + i2] = 1;
        }
      }
    };
    const chosen = [];
    const left = cands.slice();
    let at = G.lonLat(E);
    while (chosen.length < MAX_LOOPS && left.length) {
      let best = -1, bd = Infinity;
      left.forEach((c, x) => {
        const fresh = c.path.reduce((a, k) => a + (covered[k] ? 0 : 1), 0);
        if (fresh < 0.5 * c.path.length) return;
        const d = metresBetween(at, G.lonLat(c.S));
        if (d < bd) { bd = d; best = x; }
      });
      if (best < 0) break;
      const c = left.splice(best, 1)[0];
      chosen.push(c);
      cover(c.path);
      at = G.lonLat(c.S);
    }
    return chosen;
  };
  /** One loop from its start round its line to the turn and back the other side (trollLoop()). */
  const loopOf = (c) => {
    const lap = trollLoop({
      ramp: G.lonLat(c.S), daFeatures: o.daFeatures, koFeatures: o.koFeatures, shoreFeatures: coveCrossesShore ? [] : o.shoreFeatures,
      offsetFt: o.offsetFt, lineFt: c.lineFt, lineFrom: 'reports', lineRangeFt: [lo, hi], steerFt: steer,
      windowMin: Math.ceil((3 * c.alongM) / mPerMin) + 10, stopMin: 0,
      via: [G.lonLat(c.T)], contourOnly: true, maxPetals: 1, catches: [], marks: o.marks || [], cellM,
    });
    if (!lap || lap.error || !(lap.legs || []).length) return null;
    const legs = lap.legs.filter((l) => (l.coords || []).length > 1);
    if (!legs.length) return null;
    const m = legs.reduce((a, l) => a + l.lengthM, 0);
    // A loop that had to go a long way round to get back is not the hour's loop it was asked for.
    if (m > 2.6 * c.alongM + 400) return null;
    const start = legs[0].coords[0], end = legs[legs.length - 1].coords[legs[legs.length - 1].coords.length - 1];
    // Timed as it is fished: round its far end, not to a point. Its legs stay as laid: the day's turns are made once,
    // with the legs either side (optionLoop()), so the turn onto the next loop is made too.
    const wideM = Math.round(wideTurns(legs).legs.reduce((a, l) => a + l.lengthM, 0));
    return { lineFt: c.lineFt, legs, m: wideM, laidM: Math.round(m), start, end, minutes: Math.round(minutesFor(wideM, trollMph)),
             structure: (lap.score && lap.score.structure) || 0 };
  };
  // ── THE MOVES BETWEEN LOOPS: AT 3 MPH WITH THE TWO DIVERS, OVER WATER THEY CLEAR ─────────────────────────────────
  // Ryan, 11/6: "as long as the app has me travelling at 3mph with double crankbaits in the water then the transit time
  // is still fishing time". And of being told on the water to pull them over a shoal: "adding more things to the fish
  // finder map is not going to help me". So a move is routed over water the area's two divers clear, around a shoal
  // rather than over it; one that cannot avoid shallow water is run with the lines up from its start, and the plan he
  // reads before he launches says which. A move under MIN_MOVE_M is a join (loopSteps()).
  /**
   * The area's two divers: the run's, or where there is no run, the pair for its moves. A move trolls only where the
   * water holds the pair's need and goes lines up elsewhere (diversStretch()), so the pair need clear only the deepest
   * line the loops ride, not the shallowest of the reports' water: held to that (`needFt <= lo`), the 11/9 Clearwater
   * moves over 29-35 ft floors could take nothing deeper than an MR, with an SR beside it. Chosen as a run's pair is:
   * both baits in the fish's depth first (pairTiers()), then the most of the two in it, then fewer below it, then the
   * deeper.
   */
  const movePairFor = (area) => {
    if (area.run && area.run.rods && area.run.rods.length) return { rods: area.run.rods, needFt: area.run.needFt };
    const ok = cranks.filter((c) => c.maxMph == null || c.maxMph >= RUN_MPH);
    const deepestLine = Math.max(...lineSet);
    const pairs = [];
    for (const cap of [...new Set(ok.map((c) => c.max))]) {
      const pair = ok.filter((c) => c.max <= cap).slice(0, RUN_RODS);
      const needFt = Math.max(...pair.map((r) => r.max)) + steer;
      if (pair.length && needFt <= deepestLine && !pairs.some((q) => q.rods.map((r) => r.name).join() === pair.map((r) => r.name).join())) {
        pairs.push({ rods: pair, needFt });
      }
    }
    const { set } = pairTiers(pairs, fishFt);
    set.sort((x, y) => inFish(y, fishFt) - inFish(x, fishFt) || belowFish(x, fishFt) - belowFish(y, fishFt) || y.needFt - x.needFt);
    return set[0] || null;
  };
  /** Any open water costs the same: the shortest way by water, for a move with the lines up. */
  let flatCost = null;
  const flat = () => {
    if (!flatCost) {
      flatCost = new Float64Array(n());
      for (let k = 0; k < flatCost.length; k++) { const d = G.d[k]; flatCost[k] = !Number.isFinite(d) || d <= 0 ? Infinity : 1; }
    }
    return flatCost;
  };
  const nearOpen = (cost, pt) => {
    const c = G.cellOf(pt);
    if (c < 0) return -1;
    if (cost[c] < Infinity) return c;
    const i0 = c % G.w, j0 = (c - i0) / G.w;
    let best = -1, bd = Infinity;
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
      const k = j * G.w + i;
      if (cost[k] < Infinity && Math.hypot(di, dj) < bd) { bd = Math.hypot(di, dj); best = k; }
    }
    return best;
  };
  /** The way a->b on `cost`, straightened: {coords, m, floorFt} (floor: the shallowest water held 80 m on end). */
  const wayOn = (cost, a, b) => {
    // Straight across where every bit of the straight line costs the least there is: no search.
    const st = densify([a, b], cellM / 2);
    if (st.every((p) => { const c = G.cellOf(p); return c >= 0 && cost[c] === 1; })) {
      const pr = profile(G, [a, b]);
      let floor = Infinity;
      for (let k = 0; k < pr.depths.length; k++) {
        const x = pr.depths[k], y = k ? pr.depths[k - 1] : x;
        if (Number.isFinite(x) && Number.isFinite(y)) floor = Math.min(floor, Math.max(x, y));
      }
      return { coords: [a, b], m: Math.round(metresBetween(a, b)), found: true, pr,
               floorFt: Number.isFinite(floor) ? Math.round(floor * 10) / 10 : null };
    }
    const sa = nearOpen(cost, a), sb = nearOpen(cost, b);
    let path = null;
    if (sa >= 0 && sb >= 0) path = sa === sb ? [sa] : pathTo(shortestFrom(G, cost, sa, { dst: sb }).prev, sa, sb);
    const coords = path && path.length > 1 ? straighten(G, cost, path).map(G.lonLat) : [a, b];
    coords[0] = a; coords[coords.length - 1] = b;
    const pr = profile(G, coords);
    let floor = Infinity;
    for (let k = 0; k < pr.depths.length; k++) {
      const x = pr.depths[k], y = k ? pr.depths[k - 1] : x;
      if (Number.isFinite(x) && Number.isFinite(y)) floor = Math.min(floor, Math.max(x, y));
    }
    return { coords, m: Math.round(pr.cum[pr.cum.length - 1] || metresBetween(a, b)), found: !!path, pr,
             floorFt: Number.isFinite(floor) ? Math.round(floor * 10) / 10 : null };
  };
  /**
   * move(fromPoint, toPoint) for one area: {kind: 'join'|'divers'|'up', coords, m, minutes, floorFt}. A join is under
   * MIN_MOVE_M by water. A move with the divers keeps to water at least their need (rating + steer) from where the lines
   * go in to where they come up (diversStretch()), no more than MOVE_DETOUR times the shortest way; its `coords` are that
   * stretch, and `inM`/`outM` say where on the move it starts and ends. Any other is lines up, the shortest way.
   */
  const moverFor = (area) => {
    const need = area.pair ? area.pair.needFt : Infinity;
    let cost = null;
    const diverCost = () => {
      if (!cost) {
        cost = new Float64Array(n());
        for (let k = 0; k < cost.length; k++) {
          const d = G.d[k];
          cost[k] = !Number.isFinite(d) || d <= 0 ? Infinity : d >= need ? 1 : 1 + 6 * ((need - d) / steer);
        }
      }
      return cost;
    };
    const memo = new Map();
    return (a, b) => {
      const key = `${a[0].toFixed(6)},${a[1].toFixed(6)}>${b[0].toFixed(6)},${b[1].toFixed(6)}`;
      if (memo.has(key)) return memo.get(key);
      const crow = metresBetween(a, b);
      let out;
      if (crow < MIN_MOVE_M / 1.3) out = { kind: 'join', m: Math.round(crow * 1.15), minutes: minutesFor(crow * 1.15, trollMph) };
      else {
        const short = wayOn(flat(), a, b);
        if (short.m < MIN_MOVE_M) out = { kind: 'join', m: short.m, minutes: minutesFor(short.m, trollMph) };
        else {
          const dv = area.pair ? wayOn(diverCost(), a, b) : null;
          const st = dv && dv.found && dv.m <= MOVE_DETOUR * short.m ? diversStretch(dv.pr.depths, dv.pr.cum, need) : null;
          if (st && st.trolledM) {
            const mid = splitAt(splitAt(dv.coords, st.inM)[1], st.outM - st.inM)[0];
            const upM = Math.max(0, dv.m - st.trolledM);
            const trolledMin = minutesFor(st.trolledM, RUN_MPH), upMin = minutesFor(upM, TRANSIT_MPH);
            out = { kind: 'divers', coords: mid, m: dv.m, trolledM: st.trolledM, upM, inM: st.inM, outM: st.outM,
                    minutes: trolledMin + upMin, trolledMin, upMin, floorFt: st.floorFt, rods: area.pair.rods, needFt: need };
          } else {
            out = { kind: 'up', coords: short.coords, m: short.m, minutes: minutesFor(short.m, TRANSIT_MPH), floorFt: short.floorFt,
                    shallowFt: dv ? dv.floorFt : short.floorFt };
          }
        }
      }
      memo.set(key, out);
      return out;
    };
  };

  // ── THE LANDING NEAREST AN AREA, WHEN IT IS NOT HIS ───────────────────────────────────────────
  // Ryan, 11/8, of the Wateree bar: "for taylor creek or colonel creek this should tell you to launch at those instead
  // maybe?", and "i think taylors landing is closed temporarily because of a invasive grass". So each area names the
  // landing nearest it by water where that is nearer than his ramp, with a closure known for it (its source and the day
  // read) and then the nearest open one. Measured from the place the reports name, on any open water. His ramp is
  // whichever landing is within RAMP_SAME_M of where he launches (his own spot by Clearwater Cove is 220 m from it).
  const lands = (o.landings || []).filter((l) => l && Array.isArray(l.at) && l.at.every(Number.isFinite));
  const snapOpen = (pt, radius = 40) => {
    const c = G.cellOf(pt);
    if (c < 0) return -1;
    if (flat()[c] < Infinity) return c;
    const i0 = c % G.w, j0 = (c - i0) / G.w;
    let best = -1, bd = Infinity;
    for (let dj = -radius; dj <= radius; dj++) for (let di = -radius; di <= radius; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
      const k = j * G.w + i;
      if (flat()[k] < Infinity && Math.hypot(di, dj) < bd) { bd = Math.hypot(di, dj); best = k; }
    }
    return best;
  };
  const landingFor = (area) => {
    if (!lands.length) return null;
    const from = snapOpen(area.at);
    if (from < 0) return null;
    const t = shortestFrom(G, flat(), from);
    const byWater = (pt) => { const c = snapOpen(pt); return c >= 0 && t.len[c] < Infinity ? t.len[c] : Infinity; };
    const rampM = byWater(ramp);
    const rows = lands.map((l) => ({ name: l.name, at: l.at, closed: l.closed || null, m: byWater(l.at),
                                     mine: metresBetween(l.at, ramp) <= RAMP_SAME_M }))
      .filter((r) => Number.isFinite(r.m)).sort((a, b) => a.m - b.m);
    const near = rows[0];
    if (!near || near.mine || !(near.m < rampM)) return null;
    const open = near.closed ? rows.find((r) => !r.closed && !r.mine && r.m < rampM) || null : null;
    return { name: near.name, m: Math.round(near.m), closed: near.closed, rampM: Math.round(rampM),
             open: open ? { name: open.name, m: Math.round(open.m) } : null };
  };

  // ── EACH AREA ───────────────────────────────────────────────────────────────────────────────
  const areas = [];
  const left = [];
  places.forEach((p, idx) => {
    const area = { key: `a${idx + 1}`, name: p.name || `area ${idx + 1}`, at: p.at, n: p.n || 0, why: p.why || '', years: p.years,
                   ...(p.mine ? { mine: true, trips: p.trips || 0, dates: p.dates || [] } : {}),
                   ...(!p.mine && p.fish ? { fish: p.fish, trips: p.trips || 0 } : {}) };
    // Where the run comes in: the water on the reports' line inside the area nearest the ramp, by the run.
    let E = -1, be = Infinity, cells = 0, inBand = 0;
    const ci = G.cellOf(p.at);
    if (ci < 0) { left.push({ ...area, left: 'off the chart' }); return; }
    const r = Math.ceil(R / cellM), pi = ci % G.w, pj = (ci - pi) / G.w;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = pi + di, j = pj + dj;
      if (i < 0 || j < 0 || i >= G.w || j >= G.h || Math.hypot(di, dj) > r) continue;
      const k = j * G.w + i, d = G.d[k];
      if (!Number.isFinite(d)) continue;
      cells++;
      if (d >= lo && d <= hi) inBand++;
      if (Math.abs(d - lineA) <= steer && tree.dist[k] < be) { be = tree.dist[k]; E = k; }
    }
    area.acres = Math.round((inBand * cellM * cellM) / 4046.86);
    area.waterFt = [lo, hi];
    if (linesIn && metresBetween(linesIn, p.at) <= R) {
      const k = G.cellOf(linesIn);
      if (k >= 0 && Number.isFinite(G.d[k]) && tree.dist[k] < Infinity) { E = k; be = tree.dist[k]; area.linesIn = true; }
    }
    if (E < 0 || !(be < Infinity)) { left.push({ ...area, left: `no ${lineA} ft water inside it can be reached from the ramp` }); return; }
    area.entry = G.lonLat(E);
    area.run = runOf(pathTo(tree.prev, rc, E));
    if (!area.run) { left.push({ ...area, left: 'no way to it by water' }); return; }
    // NEAR THE RAMP THERE IS NO RUN: lines in where the area starts. Nor where he puts his lines in himself: lines up to
    // there.
    if (area.run.trolledM < MIN_RUN_TROLLED_M || area.linesIn) {
      area.near = true;
      area.run = { ...area.run, upCoords: area.run.coords, upM: area.run.lengthM, trolledCoords: null, trolledM: 0, rods: [] };
    }
    area.runMin = Math.round(runMinutes(area.run));
    // SWEEPS FROM WHERE THE LINES GO IN (SWEEP_OUT_M); the old loops only where no sweep can be laid.
    const sweeps = sweepsFrom(E, !!area.linesIn, !!area.near);
    area.sweeps = sweeps.length > 0;
    // A TURN SPOT OF HIS THAT NO SWEEP TURNS AT IS SAID, never let go in silence (12/24; spotsOffSaid()).
    if (area.near) {
      const used = new Set(sweeps.map((l) => l.sweep && l.sweep.turnSpot).filter(Boolean).map((s) => String(s.at)));
      const off = turnSpots.filter((sp) => !used.has(String(sp.at)));
      if (off.length) area.spotsOff = off.map((sp) => ({ id: sp.id || null, at: sp.at, waterFt: [lineA - steer, lineA + steer] }));
    }
    // NO SWEEP, NO DAY HERE (12/28). The old loops were laid where no sweep could be, and in the 12/27 checks they crossed
    // themselves thousands of times (Wylie Nivens Creek, Falls Ledge Rock) or ran under the floor (Jordan Farrington Point).
    // Ryan: "if the lake doesn't have that depth of water near the ramp then the planner should just fail... Or we are
    // asking for the wrong depth for that particular lake for that species". So the area is left, saying which water it lacked.
    if (!area.sweeps) { left.push({ ...area, left: `too little ${lo}-${hi} ft water joined to where the lines go in for a sweep` }); return; }
    area.laps = sweeps;
    if (!area.laps.length) { left.push({ ...area, left: `no loop on the ${lineSet.join(', ')} ft lines fits inside it` }); return; }
    area.pair = movePairFor(area);
    area.move = moverFor(area);
    area.marks = (o.marks || []).filter((m) => m && Array.isArray(m.at) && metresBetween(m.at, p.at) <= R
      && (!fin(m.depthFt) || (Number(m.depthFt) >= lo - 2 * steer && Number(m.depthFt) <= hi + steer)));
    area.E = E;
    area.landing = landingFor(area);
    areas.push(area);
  });

  // ── THE WAYS TO SPEND THE DAY ───────────────────────────────────────────────────────────────
  const clock = (min) => {
    const m0 = /^(\d{1,2}):(\d{2})/.exec(String(o.launchTime || ''));
    if (!m0) return null;
    const t = (Number(m0[1]) * 60 + Number(m0[2]) + Math.round(min)) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  /**
   * Whole loops of an area in `min`: each in turn, then back the way they came (the last one again first), so the move
   * from one to the next stays short; with the moves between them and back to where the run comes in (area.move). A
   * loop that does not fit is passed for the nearest that does.
   * {laps, moves (the move before each loop, then the move home), usedMin, leftMin, distinct, hopMin, diversMin, upMin}.
   */
  // THE WAVES ON A SWEEP AT THE HOUR IT WOULD START (12/29): `startMin` is minutes after the launch. Null without the wind,
  // the shore or a launch time. One cache of fetches a sweep, as the fetch depends on the wind's direction only.
  const waveMemo = new WeakMap();
  const wavesOf = (L, startMin) => {
    if (!windHours || !shore || launchMin == null || !fin(startMin)) return null;
    let cache = waveMemo.get(L);
    if (!cache) waveMemo.set(L, cache = new Map());
    return sweepWaves(lapLine(L), shore, windHours, launchMin + startMin, L.minutes, cache);
  };
  // 0 under his 1 ft for the time it is fished, else 1 (windRank()): a calm sweep before a rough one, else as laid.
  const rankAt = (L, startMin) => windRank(wavesOf(L, startMin));
  const lapsIn = (area, min, t0 = null) => {
    const loops = area.laps, nL = loops.length, E = area.entry;
    const seq = [], moves = [], starts = [];
    let t = 0, at = -1;
    const from = (a) => (a < 0 ? E : loops[a].end);
    const hop = (a, j) => area.move(from(a), loops[j].start);
    const home = (j) => area.move(loops[j].end, E);
    const fits = (j) => t + hop(at, j).minutes + loops[j].minutes + home(j).minutes <= min;
    // 0, 1, ... n-1, n-1, ... 0, 0, 1, ... ; sweeps 0, 1, ... n-1, 0, 1, ...: one way, then the other, always.
    // A SWEEP DAY AFTER A RUN starts the way the run came in (12/1): the other way it would turn right round, lines out,
    // where the lines go in. And it ends on a sweep whose way back comes in heading home (below).
    const brgOf = (a, b) => Math.atan2((b[0] - a[0]) * mPerDegLon(a[1]), (b[1] - a[1]) * M_PER_DEG_LAT);
    const ranIn = area.sweeps && !area.near && nL > 1;
    let j0 = 0;
    if (ranIn) {
      const arrive = brgOf(ramp, E);
      const outBrg = (L) => brgOf(L.legs[0].coords[0], L.legs[0].coords[1]);
      j0 = [...Array(nL).keys()].sort((x, y) => angDiff(outBrg(loops[x]), arrive) - angDiff(outBrg(loops[y]), arrive))[0];
    } else if (area.sweeps && nL > 1 && t0 != null) {
      // A DAY THAT STARTS AT THE RAMP (no run in to come round from) starts on the sweep the hour's wind allows (12/29): under
      // his 1 ft first; as laid where they tie, so with no wind, a calm one or a wind on every sweep the day is as before.
      j0 = [...Array(nL).keys()].sort((x, y) => rankAt(loops[x], t0 + hop(-1, x).minutes) - rankAt(loops[y], t0 + hop(-1, y).minutes) || x - y)[0];
    }
    const turnOrder = nL === 1 ? [0] : area.sweeps ? [...Array(nL).keys()].map((k) => (k + j0) % nL)
      : [...Array(nL).keys(), ...[...Array(nL).keys()].reverse()];
    // the day's end for the wind, and the sweeps turned sooner for it (12/29, quitsOn())
    let windEnd = null;
    const forWind = new Set();
    // true when loop j, started now, runs into the hour he would have quit: then, where a sweep turned sooner fits before
    // that hour (and inside the time left), it is the day's last; the end is kept either way.
    const quitsOn = (j) => {
      const mv = hop(at, j), s0 = t0 + t + mv.minutes, w = wavesOf(loops[j], s0);
      if (!w || !w.quit) return false;
      const room = Math.min((w.quitHour * 60 - launchMin) - s0, min - t - mv.minutes - home(j).minutes);
      // a minute short of the hour, so the sweep is in before that hour's wind (the forecast's hours run :00 to :59)
      const sh = room > 1 && loops[j].cand ? shortSweep(loops[j], room - 1) : null;
      const shW = sh ? wavesOf(sh, s0) : null;
      if (sh && !(shW && shW.quit)) { t += mv.minutes + sh.minutes; moves.push(mv); seq.push(sh); at = j; forWind.add(sh); }
      windEnd = { atRel: t, waves: w };
      return true;
    };
    for (let k = 0; k < 400; k++) {
      let j = turnOrder[k % turnOrder.length];
      // ONE WAY, THEN THE OTHER, ALWAYS (11/30; since 12/27 a way may have more than one sweep): the next sweep goes the
      // other way from the last, so passing where the lines go in is a pass, not a turn round with the lines out. Of that
      // way's sweeps, one not yet fished first (nearest first, as laid), else the one fished least.
      if (area.sweeps && seq.length && nL > 2) {
        const last = seq[seq.length - 1], lastArm = last.sweep && last.sweep.arm;
        const ways = [...Array(nL).keys()].filter((x) => loops[x].sweep && loops[x].sweep.arm !== lastArm);
        if (ways.length) {
          const fishedN = (x) => seq.filter((L) => L === loops[x] || (L.cand && L.cand === loops[x].cand)).length;
          // AND THE HOUR'S WIND FIRST (12/29, his "We can try it" to the far sweeps in the calm hours and the windy hours near
          // the ramp): of that way's sweeps, one whose waves stay under his 1 ft for the time it is fished before one over it
          // (windRank()). New water first after that, as before. Without the wind, as before.
          const rank = (x) => (t0 == null ? 0 : rankAt(loops[x], t0 + t + hop(at, x).minutes));
          j = ways.slice().sort((x, y) => rank(x) - rank(y) || fishedN(x) - fishedN(y) || x - y)[0];
        }
      }
      // HE HAS QUIT BY THEN (12/29): "If the waves are over 1 ft I have already called it quits and started back to the
      // ramp", and "If I see steady white caps I have already quit and am trying to get off the water. I'm not fishing
      // anymore lol". A sweep that runs into the hour the waves on it reach his 1 ft (quitFor()) is
      // turned sooner to be back before it where one fits; either way the day ends there. Not while another sweep he may
      // fish next (the other way from the last; after a run in, the first the way it came in) stays under it and fits.
      if (t0 != null && rankAt(loops[j], t0 + t + hop(at, j).minutes)) {
        const lastArm = seq.length && seq[seq.length - 1].sweep ? seq[seq.length - 1].sweep.arm : null;
        const armOk = (x) => !area.sweeps || !loops[x].sweep || (seq.length ? loops[x].sweep.arm !== lastArm
          : !ranIn || (loops[j].sweep && loops[x].sweep.arm === loops[j].sweep.arm));
        const timesIn = (x) => seq.filter((L) => L === loops[x] || (L.cand && L.cand === loops[x].cand)).length;
        const calm = [...Array(nL).keys()].filter((x) => x !== j && armOk(x) && fits(x) && !rankAt(loops[x], t0 + t + hop(at, x).minutes));
        if (calm.length) j = calm.sort((x, y) => timesIn(x) - timesIn(y) || hop(at, x).minutes - hop(at, y).minutes)[0];
        else if (quitsOn(j)) break;
      }
      // A SWEEP TO NEW WATER NOT YET FISHED, TURNED SOONER TO FIT, before any sweep is gone round again (12/27: his "it makes
      // 0 sense to repeat water"); the day's other sweeps are tried after it as before
      if (!fits(j) && area.sweeps && !seq.includes(loops[j])) {
        const mv = hop(at, j);
        const sh = shortSweep(loops[j], min - t - mv.minutes - home(j).minutes);
        // turned sooner, it is the day's last, as the time-left one below is
        if (sh) { t += mv.minutes + sh.minutes; moves.push(mv); seq.push(sh); at = j; break; }
      }
      if (!fits(j)) {
        const ok = [...Array(nL).keys()].filter(fits);
        if (!ok.length) {
          // the time left no whole sweep fits: the next one, turned sooner (shortSweep())
          const mv = area.sweeps ? hop(at, j) : null;
          const sh = mv ? shortSweep(loops[j], min - t - mv.minutes - home(j).minutes) : null;
          // (12/2: `at` was left where it was, -1 when this was the day's first sweep, and the move home read the end of
          // no sweep: "Cannot read properties of undefined (reading 'end')", and the day went back to the old loops)
          if (sh) { t += mv.minutes + sh.minutes; moves.push(mv); seq.push(sh); at = j; }
          break;
        }
        // nearest first, one under his 1 ft before one over it (12/29)
        const calmFirst = (x) => (t0 == null ? 0 : rankAt(loops[x], t0 + t + hop(at, x).minutes));
        j = ok.sort((x, y) => calmFirst(x) - calmFirst(y) || hop(at, x).minutes - hop(at, y).minutes)[0];
        if (t0 != null && quitsOn(j)) break;
      }
      const mv = hop(at, j);
      t += mv.minutes + loops[j].minutes;
      moves.push(mv); seq.push(loops[j]);
      at = j;
    }
    // THE DAY'S LAST SWEEP COMES BACK HEADING HOME (12/1): after a run in, a last sweep the way home would come back past
    // where the lines go in heading away from it, and turn right round, lines out, for the run home. So a day that would
    // end that way gets one more, the other way and turned sooner where the time allows (shortSweep()); where it does not,
    // the last one comes off.
    if (ranIn && seq.length) {
      const hb = brgOf(E, ramp);
      const endsHome = (L) => { const c = L.legs[L.legs.length - 1].coords; return angDiff(brgOf(c[c.length - 2], c[c.length - 1]), hb) <= Math.PI / 2; };
      for (let guard = 0; guard < 3 && seq.length && !endsHome(seq[seq.length - 1]); guard++) {
        const lastArm = seq[seq.length - 1].sweep && seq[seq.length - 1].sweep.arm;
        const j = loops.findIndex((L) => L.sweep && L.sweep.arm !== lastArm && endsHome(L));
        const mv = j >= 0 ? hop(at, j) : null;
        const sh = mv ? (fits(j) ? loops[j] : shortSweep(loops[j], min - t - mv.minutes - home(j).minutes)) : null;
        // after the day has ended for the wind, never one more into it (12/29): the last comes off instead
        const intoWind = sh && windEnd && (wavesOf(sh, t0 + t + mv.minutes) || {}).quit;
        if (sh && !intoWind) { t += mv.minutes + sh.minutes; moves.push(mv); seq.push(sh); at = j; break; }
        const gone = seq.pop(), mvGone = moves.pop();
        t -= gone.minutes + mvGone.minutes;
        at = seq.length ? loops.indexOf(seq[seq.length - 1]) : -1;
        if (at < 0 && seq.length) at = loops.findIndex((L) => L.sweep && seq[seq.length - 1].sweep && L.sweep.arm === seq[seq.length - 1].sweep.arm);
      }
    }
    // home from where the day's last sweep actually ends (a sweep turned sooner ends short of its whole one's end)
    if (seq.length) { const mv = area.move(seq[seq.length - 1].end, E); t += mv.minutes; moves.push(mv); }
    const sum = (f) => Math.round(moves.reduce((a, x) => a + (f(x) || 0), 0));
    // when each sweep starts, minutes into the area: the moves and the sweeps before it, and its own move (moves[k] is the
    // move before seq[k]; the last move is the one home)
    let clockIn = 0;
    seq.forEach((L, k) => { clockIn += (moves[k] ? moves[k].minutes : 0); starts.push(Math.round(clockIn)); clockIn += L.minutes; });
    return { laps: seq, moves, starts, windEnd, forWind: seq.map((L) => forWind.has(L)),
             usedMin: Math.round(t), leftMin: Math.round(min - t), distinct: new Set(seq).size,
             hopMin: sum((x) => x.minutes), diversMin: sum((x) => x.kind === 'divers' && x.trolledMin),
             upMin: sum((x) => (x.kind === 'up' ? x.minutes : x.kind === 'divers' ? x.upMin : 0)),
             joinMin: sum((x) => x.kind === 'join' && x.minutes) };
  };
  /**
   * THE MINUTES THE TURN FROM ONE LOOP ONTO THE NEXT GIVES BACK. Each loop is timed with its own far end turned (loopOf());
   * the turn from loop A, through the move between, onto loop B, cuts the end of A, the move and the start of B as well.
   * Laid as optionLoop() lays them (a move with the divers is a leg at RUN_MPH; one with the lines up starts B with the
   * lines up, and nothing is turned through it), the two loops and the move are turned once together and timed against
   * the three timed apart. One pair of loops always has the same move between them, so it is worked out once.
   */
  const seamMemo = new Map();
  const seamGain = (A, mv, B) => {
    let row = seamMemo.get(A);
    if (!row) seamMemo.set(A, row = new Map());
    if (row.has(B)) return row.get(B);
    let out = { min: 0, diversMin: 0 };
    // a sweep to new water (12/27) meets the next where the lines go in as laid: the day's legs (optionLoop()) do not turn
    // through that seam, so it gives nothing back, and the bar keeps the time the legs take
    if ((A.sweep && A.sweep.fresh) || (B.sweep && B.sweep.fresh)) { row.set(B, out); return out; }
    const upNext = mv && (mv.kind === 'up' || (mv.kind === 'divers' && mv.m - (mv.outM != null ? mv.outM : mv.m) > 20));
    if (mv && !upNext) {
      const lap = (l, up) => ({ coords: l.coords, lengthM: l.lengthM, mph: trollMph, ...(up ? { upBefore: true } : {}) });
      const moveLeg = mv.kind === 'divers' ? { coords: mv.coords, lengthM: mv.trolledM || mv.m, mph: RUN_MPH } : null;
      const legs = [...A.legs.map((l) => lap(l)), ...(moveLeg ? [moveLeg] : []), ...B.legs.map((l) => lap(l))];
      const wide = wideTurns(legs).legs;
      let together = 0, diversTogether = 0;
      wide.forEach((l, k) => {
        const t = minutesFor(l.lengthM, l.mph);
        together += t;
        if (l.mph === RUN_MPH) diversTogether += t;
        // a join the turn did not run through is still trolled
        const nx = wide[k + 1];
        if (nx && l.mph === trollMph && nx.mph === trollMph && mv.kind === 'join') {
          const gap = metresBetween(l.coords[l.coords.length - 1], nx.coords[0]);
          if (gap >= 1) together += minutesFor(gap, trollMph);
        }
      });
      const diversApart = moveLeg ? minutesFor(moveLeg.lengthM, RUN_MPH) : 0;
      const apart = A.minutes + B.minutes + (mv.kind === 'join' ? mv.minutes : diversApart);
      out = { min: Math.max(0, apart - together), diversMin: Math.max(0, diversApart - diversTogether) };
    }
    row.set(B, out);
    return out;
  };
  /**
   * THE LAPS AN AREA'S TIME HOLDS, TIMED AS THEY ARE FISHED: every turn wide, the turns from one loop onto the next and
   * into and out of the moves too. lapsIn() counts each loop with its own far end turned; the turns between them give
   * back more (seamGain()), so the laps are laid again in the time they leave, and kept while they fit.
   */
  const lapsFor = (area, min, t0 = null) => {
    const realOf = (L) => {
      let back = 0, diversBack = 0;
      // each sweep starts the sooner by what the turns onto it and before it give back (12/29: its hour, sweep-wind.js)
      const starts = L.starts ? [L.starts[0]] : null;
      for (let x = 1; x < L.laps.length; x++) {
        const g = seamGain(L.laps[x - 1], L.moves[x], L.laps[x]);
        back += g.min; diversBack += g.diversMin;
        if (starts) starts.push(L.starts[x] - back);
      }
      return { used: L.usedMin - back, diversMin: Math.max(0, L.diversMin - diversBack), upMin: L.upMin, starts };
    };
    let budget = min, best = null;
    for (let it = 0; it < 4; it++) {
      const L = lapsIn(area, budget, t0);
      if (!L.laps.length) return best || L;
      const real = realOf(L);
      if (real.used > min + 0.5) break;
      best = { ...L, starts: real.starts, usedMin: Math.round(real.used), leftMin: Math.round(min - real.used),
               diversMin: Math.round(real.diversMin), upMin: Math.round(real.upMin), estMin: L.usedMin };
      const slack = L.usedMin - real.used;
      if (slack < 1 || budget >= min + slack - 0.5) break;
      budget = min + slack;
    }
    return best || lapsIn(area, min, t0);
  };
  const options = [];
  let windAtStart = null;
  const optionOf = (parts, label) => {
    // parts: [{kind:'run', run, reversed?, from, to}, {kind:'area', area, min}]
    let t = 0;
    const steps = [];
    let ok = true;
    for (const p of parts) {
      if (p.kind === 'run') {
        const r = p.run;
        const up = minutesFor(r.upM, TRANSIT_MPH), tr = minutesFor(r.trolledM, RUN_MPH);
        if (p.home) {
          if (r.trolledM) steps.push({ kind: 'run', at: clock(t), min: Math.round(tr), m: r.trolledM, rods: r.rods, floorFt: r.floorFt, home: true, to: p.to });
          t += tr;
          steps.push({ kind: 'up', at: clock(t), min: Math.round(up), m: r.upM, home: true });
          t += up;
        } else {
          if (r.upM >= 50) steps.push({ kind: 'up', at: clock(t), min: Math.round(up), m: r.upM, between: !!p.between, to: p.to });
          t += up;
          if (r.trolledM) steps.push({ kind: 'run', at: clock(t), min: Math.round(tr), m: r.trolledM, rods: r.rods, floorFt: r.floorFt, to: p.to });
          t += tr;
        }
      } else {
        // started at 	 minutes after the launch, so each sweep's hour is known (the wind on it, sweep-wind.js)
        const L = lapsFor(p.area, p.min, t);
        if (!L.laps.length) {
          ok = false;
          // nothing laid because he would have quit before the first sweep (12/29): kept to say why, if no day is laid
          if (L.windEnd && !windAtStart) windAtStart = { area: p.area, waves: L.windEnd.waves, at: clock(t), rel: t };
        }
        steps.push({ kind: 'area', at: clock(t), min: L.usedMin, area: p.area.key, laps: L.laps.length, distinct: L.distinct,
                     hopMin: L.hopMin, diversMin: L.diversMin, upMin: L.upMin, rods: p.area.pair ? p.area.pair.rods : [],
                     leftMin: L.leftMin, lapList: L.laps, moveList: L.moves,
                     // each sweep's hour, its waves then and how far it takes him from the ramp (12/29, sweep-wind.js)
                     lapWind: L.laps.map((lap, k) => {
                       const s0 = t + ((L.starts && L.starts[k]) || 0);
                       return { at: clock(s0), waves: wavesOf(lap, s0), ramp: fromRamp(lapLine(lap), ramp),
                                ...(L.forWind && L.forWind[k] ? { forWind: true } : {}) };
                     }),
                     // where the day ends for the wind (12/29, lapsIn() quitsOn()): when, and what he would be quitting on
                     windEnd: L.windEnd ? { at: clock(t + L.usedMin), waves: L.windEnd.waves } : null,
                     givenBackMin: L.estMin != null ? Math.max(0, L.estMin - L.usedMin) : 0 });
        // ENDED FOR THE WIND, he heads in then: the time it leaves is not spent out there (12/29)
        t += L.usedMin + (L.windEnd ? 0 : L.leftMin);
        // and a second area after it is not fished (the day of two is laid only where the first fishes through)
        if (L.windEnd && parts.slice(parts.indexOf(p) + 1).some((q) => q.kind === 'area')) ok = false;
      }
    }
    if (!ok) return null;
    steps.push({ kind: 'ramp', at: clock(t) });
    const fishingMin = steps.filter((s) => s.kind === 'area').reduce((a, s) => a + s.min, 0);
    const runningMin = steps.filter((s) => s.kind === 'run').reduce((a, s) => a + s.min, 0);
    const leftMin = steps.filter((s) => s.kind === 'area').reduce((a, s) => a + s.leftMin, 0);
    return { label, steps, fishingMin, runningMin, leftMin, areas: parts.filter((p) => p.kind === 'area').map((p) => p.area.key), parts };
  };
  for (const a of areas) {
    const inArea = budgetMin - 2 * a.runMin;
    if (inArea < Math.min(...a.laps.map((l) => l.minutes))) { a.tooFar = true; continue; }
    const op = optionOf([{ kind: 'run', run: a.run, to: a.key }, { kind: 'area', area: a, min: inArea },
                         { kind: 'run', run: a.run, home: true }], `${a.name} all day`);
    if (op) options.push(op);
  }
  // BOTH: every two areas that each fit a lap, nearest together first, the nearer the ramp of the two first. Ryan, 11/8,
  // of the Wateree bar: "clearwater and the dam make sense together though". It paired the two named most, and with
  // every area named once that was list order: Clearwater and Colonel Creek, never Clearwater and the dam.
  const fit = areas.filter((a) => !a.tooFar);
  const twos = [];
  for (let i = 0; i < fit.length; i++) for (let j = i + 1; j < fit.length; j++) twos.push([fit[i], fit[j]]);
  twos.sort((p, q) => metresBetween(p[0].at, p[1].at) - metresBetween(q[0].at, q[1].at));
  let paired = 0;
  for (const two of twos) {
    if (paired >= MAX_PAIR_OPTIONS) break;
    const [a1, a2] = two.slice().sort((x, y) => x.run.lengthM - y.run.lengthM);
    const t12 = shortestFrom(G, runCost, a1.E, { dst: a2.E });
    const cells = pathTo(t12.prev, a1.E, a2.E);
    const across = cells ? runOf(cells, { fromCove: false }) : null;
    if (across) {
      if (across.trolledM < MIN_RUN_TROLLED_M) Object.assign(across, { upCoords: across.coords, upM: across.lengthM, trolledCoords: null, trolledM: 0, rods: [] });
      const acrossMin = runMinutes(across);
      const inAreas = budgetMin - minutesFor(a1.run.upM, TRANSIT_MPH) - minutesFor(a1.run.trolledM, RUN_MPH)
        - acrossMin - a2.runMin;
      const half = inAreas / 2;
      // a1's sweeps start after the run out, so their hours are known (sweep-wind.js)
      const first = lapsFor(a1, half, minutesFor(a1.run.upM, TRANSIT_MPH) + minutesFor(a1.run.trolledM, RUN_MPH));
      // a day that ends for the wind in the first area is not a day of two (12/29): he heads in from there, as its own day does
      if (first.laps.length && !first.windEnd && inAreas - first.usedMin >= Math.min(...a2.laps.map((l) => l.minutes))) {
        const op = optionOf([{ kind: 'run', run: a1.run, to: a1.key }, { kind: 'area', area: a1, min: first.usedMin },
                             { kind: 'run', run: across, between: true, to: a2.key },
                             { kind: 'area', area: a2, min: inAreas - first.usedMin },
                             { kind: 'run', run: a2.run, home: true }], `${a1.name}, then ${a2.name}`);
        if (op) { op.across = across; options.push(op); paired++; }
      }
    }
  }
  // NO DAY, BECAUSE HE WOULD NOT BE FISHING (12/29): the water within reach already rough when the first sweep would start.
  // Said, with the first hour the forecast has it calm enough on the same water, rather than a day he would not fish.
  let windError = null;
  if (!options.length && windAtStart) {
    const a = windAtStart.area;
    let calmAt = null;
    for (let rel = Math.ceil((launchMin + windAtStart.rel) / 60) * 60 - launchMin; rel < budgetMin && !calmAt; rel += 60) {
      if (a.laps.some((L) => { const w = wavesOf(L, rel); return w && !w.quit; })) calmAt = clock(rel);
    }
    windError = `at ${windAtStart.at} the water within reach would already have ${quitSaid(windAtStart.waves)}, and by your `
      + `word you would not be fishing ("If the waves are over 1 ft I have already called it quits and started back to the ramp")`
      + (calmAt ? `; the forecast has the waves there under 1 ft from ${calmAt}` : '; the forecast has them no lower in your hours');
  }
  const day = {
    ...(windError ? { error: windError } : {}),
    areas: areas.map(({ E, move, ...a }) => a), left, options, lineFt: lineA, lines: [...new Set(areas.flatMap((a) => a.laps.map((l) => l.lineFt)))].sort((a, b) => a - b),
    waterFt: [lo, hi], fishFt, radiusM: R, budgetMin: Math.round(budgetMin), coveCrossesShore, ramp, steerFt: steer,
  };
  // The day's turns made wide over this grid (optionLoop()): not enumerable, so the grid is not copied or saved with it.
  Object.defineProperty(day, 'wideTurns', { value: wideTurns, enumerable: false });
  Object.defineProperty(day, 'wideRing', { value: wideRingOf, enumerable: false });
  return day;
}

/**
 * ONE OPTION AS THE LOOP THE REST OF THE APP READS: legs in the order he fishes them (the run out, the laps, the run
 * across, the run home), each with what it is, so loopPieces(), loopSteps(), the map and Build the day take it as
 * they take a loop. A run leg carries `run`: the speed and the two divers.
 */
export function optionLoop(day, i) {
  const op = day && day.options && day.options[i];
  if (!op) return null;
  const byKey = new Map(day.areas.map((a) => [a.key, a]));
  const legs = [];
  const lapLoops = [];
  let lap = 0;
  let pendingUp = false;
  const runLeg = (r, name, reversed, to) => {
    if (!r || !r.trolledM || !r.trolledCoords) return;
    const c = reversed ? r.trolledCoords.slice().reverse() : r.trolledCoords.slice();
    legs.push({ coords: c, lengthM: Math.round(lineM(c)), petal: -1, half: 'run', name,
                run: { mph: RUN_MPH, rods: r.rods.map((x) => x.name), floorFt: r.floorFt, needFt: r.needFt, to: to || null },
                ...(pendingUp ? { upBefore: true } : {}) });
    pendingUp = false;
  };
  let areaNo = 0;
  for (const p of op.parts) {
    if (p.kind === 'run') {
      runLeg(p.home ? p.run : p.run, p.home ? 'run-home' : p.between ? 'run-across' : 'run-out', !!p.home,
             p.to ? (byKey.get(p.to) || {}).name : null);
      continue;
    }
    areaNo++;
    const step = op.steps.find((s) => s.kind === 'area' && s.area === p.area.key);
    // A MOVE AT 3 MPH WITH THE DIVERS IS A RUN LEG OF ITS OWN; one with the lines up leaves a gap the next piece marks.
    let upNext = false, mv = 0;
    const after = op.parts[op.parts.indexOf(p) + 1];
    const moveLeg = (m, last) => {
      if (!m || m.kind === 'join') return;
      if (m.kind === 'up') { upNext = true; return; }
      mv++;
      const to = !last ? 'the next loop' : after && after.between ? 'the run across' : p.area.near ? 'the way in to the ramp' : 'the run home';
      // Shallow water before the lines go in, after a run with the same divers out: lines up across it, not trolled on.
      const prev = legs[legs.length - 1];
      const upFirst = (m.inM || 0) > 20 && prev && prev.half === 'run';
      legs.push({ coords: m.coords, lengthM: m.trolledM || m.m, petal: -1, half: 'run', name: `area${areaNo}-move${mv}`, area: p.area.key,
                  run: { mph: RUN_MPH, rods: m.rods.map((x) => x.name), floorFt: m.floorFt, needFt: m.needFt, to, move: true },
                  ...(upFirst ? { upBefore: true } : {}) });
      // And where they come up short of the next loop, the rest is lines up.
      if (m.m - (m.outM != null ? m.outM : m.m) > 20) upNext = true;
    };
    const laps = (step && step.lapList) || [], moves = (step && step.moveList) || [];
    laps.forEach((L, x) => {
      moveLeg(moves[x], false);
      lap++;
      lapLoops.push({ name: `area${areaNo}-lap${lap}-`, L });
      L.legs.forEach((l, y) => {
        legs.push({ coords: l.coords, lengthM: l.lengthM, petal: lap - 1, half: l.half, lineFt: L.lineFt, edgeFt: l.edgeFt,
                    deepestNearbyFt: l.deepestNearbyFt, name: `area${areaNo}-lap${lap}-${l.half}`, area: p.area.key,
                    // a far end's half circle at the start of a way back: his turn already (wideTurnsOnLegs() keeps it)
                    ...(l.turnArcM ? { turnArcM: l.turnArcM, turnAcrossM: l.turnAcrossM } : {}),
                    ...(y === 0 && upNext ? { upBefore: true } : {}),
                    // what this sweep's far end offers instead, for the steering panel (sweepsFrom())
                    ...(y === 0 && L.sweep ? { sweep: L.sweep } : {}) });
      });
      upNext = false;
    });
    moveLeg(moves[laps.length], true);
    if (upNext) pendingUp = true;
  }
  // EVERY TURN WITH THE LINES OUT IS A WIDE ONE: the far end of each loop, the turn from one loop onto the next, and
  // into and out of a move (layAreas(), wideTurns()). A turn belongs to the leg it starts on, so each leg after it
  // starts where its own straight begins. A bend no turn fits is said: the lines come in to turn there.
  if (typeof day.wideTurns === 'function') {
    const wide = day.wideTurns(legs);
    legs.splice(0, legs.length, ...wide.legs);
  }
  // AND EACH LAP CAN BE GONE ROUND AGAIN (Ryan, 11/28: carry on into the next lap; a tap stays on one that is
  // producing). The ring rides on the lap's last leg, so it reaches the plan and the box with the lap.
  // It starts and ends where the lap as laid and the ring run together, on the way home: the box joins it there from
  // the lap and leaves it there along the lap, through the plan's own turn, into the next (leaveRing()).
  if (typeof day.wideRing === 'function') {
    for (const { name, L } of lapLoops) {
      // a sweep has no ring: another pass is asked as it comes back by where the lines went in (dayPieces())
      if (L.sweep) continue;
      const ks = [];
      legs.forEach((l, j) => { if (String(l.name).startsWith(name)) ks.push(j); });
      const r = ks.length ? day.wideRing(L) : null;
      if (!(r && r.coords.length > 2)) continue;
      const lapLine = ks.flatMap((j, n) => (n ? legs[j].coords.slice(1) : legs[j].coords));
      const at = sharedPoint(lapLine, r.coords);
      if (!at) continue;
      const k = ks[ks.length - 1];
      legs[k] = { ...legs[k], again: ringStartingAt(r.coords, at) };
    }
  }
  const linesIn = legs.flatMap((l) => (l.linesIn || []).map((t) => ({ leg: l.name, at: t.at, deg: t.deg, legAtM: t.legAtM })));
  const first = op.parts[0] && op.parts[0].run;
  const trolledM = legs.reduce((a, l) => a + l.lengthM, 0);
  const upM = op.parts.filter((p) => p.kind === 'run').reduce((a, p) => a + (p.run.upM || 0), 0);
  const minutes = op.steps.reduce((a, s) => a + (s.min || 0), 0);
  return {
    mode: 'areas', ramp: day.ramp, cove: first ? first.upCoords : null, coveM: first ? first.upM : 0,
    legs, petals: [], trolledM, runM: upM, minutes, budgetMin: day.budgetMin, lineFt: day.lineFt,
    option: i, optionLabel: op.label, day,
    // every turn with the lines out: those made wide here, and each far end's own half circle (his usual width)
    turns: legs.reduce((a, l) => a + ((l.turns || []).length) + (l.turnArcM > 0 ? 1 : 0), 0), linesIn,
    score: { structure: 0, fish: 0, passes: 0 },
  };
}

/** The minutes said as "2 h 10 min" or "45 min". */
export const hm = (min) => {
  const m = Math.max(0, Math.round(Number(min) || 0));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
};
const mi = (m) => `${((Number(m) || 0) / 1609.344).toFixed(1)} mi`;

/**
 * The landing nearest an area, when it is not his ramp, in words: "nearest landing Colonel Creek, by it", or with a
 * closure "nearest landing Taylor Creek, by it, closed: closed by Duke Energy while ... (SCDES, Aquatic Nuisance
 * Plants, read 2026-11-08); nearest open Lake Wateree State Park, 1.4 mi". Plain text: the bar escapes it.
 */
export function landingSaid(l) {
  if (!l) return '';
  const at = (m) => (m < 200 ? 'by it' : `${mi(m)} by water`);
  return `nearest landing ${l.name}, ${at(l.m)}`
    + (l.closed ? `, closed: ${l.closed.why} (${l.closed.source}, read ${l.closed.read})` : '')
    + (l.closed && l.open ? `; nearest open ${l.open.name}, ${at(l.open.m)}` : l.closed ? '; no open landing nearer than yours' : '');
}

/** Of a sweep that goes over his turn spot (overSpot()): the water there, where it is under the sweeps' floor. */
export function overSpotSaid(laps) {
  const spots = (laps || []).filter((l) => l.sweep && l.sweep.turnSpot && Number.isFinite(l.sweep.turnSpot.overFt)).map((l) => ({ ...l.sweep.turnSpot, floorFt: l.sweep.floorFt }));
  const low = spots.filter((s) => s.overFt < s.floorFt).map((s) => s.overFt), fish = Math.max(0, ...spots.map((s) => s.fishN || 0));
  const overFish = fish ? `over ${fish} of your fish there` : '';
  return (low.length ? `, but by your turn spot, where the chart has ${Math.floor(Math.min(...low))} ft` : '')
    + (overFish ? `${low.length ? ', going ' : '; by your turn spot it goes '}${overFish}` : '');
}

/** His turn spots that no sweep from his landing turns at, or that one turns short of, in words, or ''. */
export function spotsOffSaid(day) {
  const short = ((day && day.areas) || []).filter((a) => a.near).flatMap((a) => a.laps || []).map((l) => l.sweep && l.sweep.turnSpot)
    .filter((s) => s && Number.isFinite(s.shortM))
    .map((s) => `The sweep passes ${Math.round(s.shortM / 0.9144 / 10) * 10} yards off your turn spot at ${Number(s.at[1]).toFixed(5)}, `
      + `${Number(s.at[0]).toFixed(5)}: the water by it is too shallow, or too tight to turn in.`);
  const off = ((day && day.areas) || []).flatMap((a) => a.spotsOff || []);
  const seen = new Set();
  return [...short, ...off.filter((s) => { const k = String(s.at); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((s) => `Your turn spot at ${Number(s.at[1]).toFixed(5)}, ${Number(s.at[0]).toFixed(5)} is not used: the sweeps have no way to `
      + `${Math.round(s.waterFt[0])}-${Math.round(s.waterFt[1])} ft water by it from where the lines go in, or your other spot already turns that way.`)]
    .join(' ');
}

/**
 * THE STRAIGHT LINE OVER THE MOST OF HIS FISH: of the lines through each two of them, the one with the most within
 * SPOT_MISS_M of it, then the one they lie nearest; cut to the first and last of those. `toward`: B is the end nearer it.
 * One fish, or several at one place: A and B are both there. {A, B, n} or null with no fish. Pure.
 */
export function lineOverFish(fish, toward) {
  const F = (fish || []).filter((f) => Array.isArray(f) && f.every(Number.isFinite));
  if (!F.length) return null;
  const kx = mPerDegLon(F[0][1]), xy = F.map((f) => [(f[0] - F[0][0]) * kx, (f[1] - F[0][1]) * M_PER_DEG_LAT]);
  let best = null;
  for (let i = 0; i < F.length; i++) for (let j = i; j < F.length; j++) {
    const dx = xy[j][0] - xy[i][0], dy = xy[j][1] - xy[i][1], len = Math.hypot(dx, dy);
    if (j > i && len < SPOT_MISS_M) continue;
    const ux = len ? dx / len : 0, uy = len ? dy / len : 0;
    let n = 0, sum = 0, lo = Infinity, hi = -Infinity;
    for (const p of xy) {
      const px = p[0] - xy[i][0], py = p[1] - xy[i][1];
      const off = len ? Math.abs(px * uy - py * ux) : Math.hypot(px, py);
      if (off > SPOT_MISS_M) continue;
      const t = px * ux + py * uy;
      n++; sum += off; lo = Math.min(lo, t); hi = Math.max(hi, t);
    }
    if (!best || n > best.n || (n === best.n && sum < best.sum)) best = { i, n, sum, ux, uy, lo, hi };
  }
  const at = (t) => [F[0][0] + (xy[best.i][0] + best.ux * t) / kx, F[0][1] + (xy[best.i][1] + best.uy * t) / M_PER_DEG_LAT];
  const P = at(best.lo), Q = at(best.hi);
  const flip = Array.isArray(toward) && metresBetween(P, toward) < metresBetween(Q, toward);
  return { A: flip ? Q : P, B: flip ? P : Q, n: best.n };
}

/** An option's timeline in words, one line a step. */
export function optionLines(day, op) {
  const byKey = new Map(day.areas.map((a) => [a.key, a]));
  return op.steps.map((s) => {
    const at = s.at ? `${s.at} ` : '';
    if (s.kind === 'up') {
      return `${at}lines up${s.home ? ' into the cove and in to the ramp' : s.between ? ' over the shallow water on the way across' : ' out of the cove'} (${mi(s.m)})`;
    }
    if (s.kind === 'run') {
      return `${at}${s.home ? 'run home' : `run to ${(byKey.get(s.to) || {}).name || 'the next area'}`} at ${RUN_MPH} mph, ${mi(s.m)}, `
        + `about ${hm(s.min)}, trolling ${s.rods.map((r) => r.name).join(' and ')}`;
    }
    if (s.kind === 'area') {
      const a = byKey.get(s.area) || {};
      // SWEEPS (2026-11-30): out from where the lines go in and back past it, one way then the other; each far end and
      // each pass by there is his call on the water (the steering panel asks).
      if (a.sweeps) {
        // held over the range in straight legs (plan-held.js), where his turn spots are (turn-spots.js), the last one shorter
        const sw = (a.laps || []).map((l) => l.sweep).find((x) => x && x.held);
        const held = sw ? `, in straight legs out over ${sw.outRangeFt[0]}-${sw.outRangeFt[1]} ft and back beside it over `
          + `${sw.backRangeFt[0]}-${sw.backRangeFt[1]} ft, never over water under ${sw.floorFt} ft${overSpotSaid(a.laps)}`
          + (sw.floorBait ? ` (your ${sw.floorBait} runs to ${sw.floorFt} ft)` : '') : '';
        const spots = (a.laps || []).filter((l) => l.sweep && l.sweep.turnSpot).length;
        // turned sooner for the time left, not the one turned sooner for the wind (said in its own words below)
        const short = (s.lapList || []).some((l, k) => l.sweep && l.sweep.short && !(s.lapWind && s.lapWind[k] && s.lapWind[k].forWind));
        // where no sweep could be laid the other way, it says so rather than "one way then the other"
        const both = new Set((a.laps || []).map((l) => l.sweep && l.sweep.arm).filter(Boolean)).size > 1;
        // how many of the day's sweeps go to water the first ones did not troll (sweepsFrom(), 12/27)
        const freshN = new Set((s.lapList || []).filter((l) => l.sweep && l.sweep.fresh).map((l) => `${l.sweep.arm}${l.sweep.fresh}`)).size;
        return `${at}${a.name}: ${s.laps} sweep${s.laps === 1 ? '' : 's'} from where ${a.linesIn ? 'you put the lines in' : 'the lines go in'}, `
          // (one sweep alone, the day ended for the wind after it, goes one way: nothing to say of the other)
          + `${s.windEnd && s.laps === 1 ? 'out and back' : both ? 'one way then the other' : 'the same way each time (none could be laid the other way from there)'}`
          + `${freshN ? `, ${freshN} of them to new water` : ''}${held}, `
          + `${spots ? `turning at your turn spot${spots === 1 ? '' : 's'}, ` : ''}${short ? 'the last one turned sooner to be in on time, ' : ''}`
          + `${hm(s.min - (s.diversMin || 0) - (s.upMin || 0))} on them; at each far end: same side, across, or farther; `
          + `passing where the lines went in: another pass, ${both ? 'the other way, ' : ''}or head in`
          + (s.windEnd ? '' : s.leftMin >= 5 ? `; ${hm(s.leftMin)} more is yours (less than a sweep)` : '')
          // EACH SWEEP AT ITS HOUR (12/29): how far out, how long back at his 4.7 mph, and the waves then. Only with a forecast.
          + ((s.lapWind || []).some((w) => w && w.waves)
            ? `. By the hour: ${s.lapWind.map((w, k) => sweepWindSaid(k + 1, w.at, w.waves, w.ramp, { forWind: !!w.forWind })).join('; ')}`
            : '')
          // THE DAY ENDS FOR THE WIND (12/29): when, and why, in his words
          + (s.windEnd ? `. ${windEndSaid(s.windEnd)}` : '');
      }
      return `${at}${a.name}: ${s.laps} loop${s.laps === 1 ? '' : 's'}`
        + `${s.distinct && s.distinct < s.laps ? ` (${s.distinct} different, then round again)` : s.laps > 1 ? ', each a different one' : ''}, `
        + `${hm(s.min - (s.diversMin || 0) - (s.upMin || 0))} on them`
        + `${s.diversMin >= 5 ? `, ${hm(s.diversMin)} moving between them at ${RUN_MPH} mph with ${(s.rods || []).map((r) => r.name).join(' and ')}` : ''}`
        + `${s.upMin >= 3 ? `, ${hm(s.upMin)} moving with the lines up where the water between is too shallow for them` : ''}`
        + (s.leftMin >= 5 ? `; ${hm(s.leftMin)} more is yours (less than a loop)` : '');
    }
    return `${at}at the ramp`;
  });
}
