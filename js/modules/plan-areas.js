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
 * @param {object[]} o.daFeatures   depth_areas.geojson features -- REQUIRED
 * @param {object[]} [o.koFeatures], [o.shoreFeatures]
 * @param {number}   [o.offsetFt]   the lake below its chart, ft
 * @param {object[]} o.places       [{at, name, n, why}] the places the reports name for his fish, most first
 * @param {number[]} o.waterFt      [lo, hi] the water the reports put his fish over
 * @param {number[]} [o.fishFt]     [lo, hi] how deep the reports put the fish themselves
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
  const budgetMin = Math.max(0, (Number(o.windowMin) || 0) - (Number(o.stopMin) || 0));
  const [lo, hi] = water[0] <= water[1] ? water : [water[1], water[0]];
  const lineA = Math.round((lo + hi) / 2);
  // The lines a loop may ride: the middle of the reports' water, then a steering band deeper and shallower inside it.
  const lineSet = [lineA, lineA + steer, lineA - steer].filter((ln, i) => i === 0 || (ln >= lo - 1 && ln <= hi + 1 && ln > 0));

  // ── ONE GRID FOR THE RAMP AND EVERY AREA ─────────────────────────────────────────────────────
  const pad = R + 1500;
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
  const rampCell = (g, cost) => {
    let rc = g.cellOf(ramp);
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
  const mPerMin = (TROLL_MPH * 1609.344) / 60;
  const cranks = o.cranks || [];
  const fishFt = Array.isArray(o.fishFt) && o.fishFt.length === 2 && o.fishFt.every(fin) ? o.fishFt.map(Number) : null;

  /** A run along `cells` (a grid path): its line, where the lines go in, and the two divers. */
  const runOf = (cells, { fromCove = true } = {}) => {
    if (!cells || cells.length < 2) return null;
    const coords = straighten(G, runCost, cells).map(G.lonLat);
    if (fromCove) coords[0] = ramp;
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
    return { lineFt: c.lineFt, legs, m: wideM, laidM: Math.round(m), start, end, minutes: Math.round(minutesFor(wideM, TROLL_MPH)),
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
      if (crow < MIN_MOVE_M / 1.3) out = { kind: 'join', m: Math.round(crow * 1.15), minutes: minutesFor(crow * 1.15, TROLL_MPH) };
      else {
        const short = wayOn(flat(), a, b);
        if (short.m < MIN_MOVE_M) out = { kind: 'join', m: short.m, minutes: minutesFor(short.m, TROLL_MPH) };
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
    if (E < 0 || !(be < Infinity)) { left.push({ ...area, left: `no ${lineA} ft water inside it can be reached from the ramp` }); return; }
    area.entry = G.lonLat(E);
    area.run = runOf(pathTo(tree.prev, rc, E));
    if (!area.run) { left.push({ ...area, left: 'no way to it by water' }); return; }
    // NEAR THE RAMP THERE IS NO RUN: lines in where the area starts.
    if (area.run.trolledM < MIN_RUN_TROLLED_M) {
      area.near = true;
      area.run = { ...area.run, upCoords: area.run.coords, upM: area.run.lengthM, trolledCoords: null, trolledM: 0, rods: [] };
    }
    area.runMin = Math.round(runMinutes(area.run));
    area.laps = chooseLoops(loopCandidates(area, E), E).map(loopOf).filter(Boolean);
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
  const lapsIn = (area, min) => {
    const loops = area.laps, nL = loops.length, E = area.entry;
    const seq = [], moves = [];
    let t = 0, at = -1;
    const from = (a) => (a < 0 ? E : loops[a].end);
    const hop = (a, j) => area.move(from(a), loops[j].start);
    const home = (j) => area.move(loops[j].end, E);
    const fits = (j) => t + hop(at, j).minutes + loops[j].minutes + home(j).minutes <= min;
    // 0, 1, ... n-1, n-1, ... 0, 0, 1, ...
    const turnOrder = nL === 1 ? [0] : [...Array(nL).keys(), ...[...Array(nL).keys()].reverse()];
    for (let k = 0; k < 400; k++) {
      let j = turnOrder[k % turnOrder.length];
      if (!fits(j)) {
        const ok = [...Array(nL).keys()].filter(fits);
        if (!ok.length) break;
        j = ok.sort((x, y) => hop(at, x).minutes - hop(at, y).minutes)[0];
      }
      const mv = hop(at, j);
      t += mv.minutes + loops[j].minutes;
      moves.push(mv); seq.push(loops[j]);
      at = j;
    }
    if (seq.length) { const mv = home(at); t += mv.minutes; moves.push(mv); }
    const sum = (f) => Math.round(moves.reduce((a, x) => a + (f(x) || 0), 0));
    return { laps: seq, moves, usedMin: Math.round(t), leftMin: Math.round(min - t), distinct: new Set(seq).size,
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
    const upNext = mv && (mv.kind === 'up' || (mv.kind === 'divers' && mv.m - (mv.outM != null ? mv.outM : mv.m) > 20));
    if (mv && !upNext) {
      const lap = (l, up) => ({ coords: l.coords, lengthM: l.lengthM, mph: TROLL_MPH, ...(up ? { upBefore: true } : {}) });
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
        if (nx && l.mph === TROLL_MPH && nx.mph === TROLL_MPH && mv.kind === 'join') {
          const gap = metresBetween(l.coords[l.coords.length - 1], nx.coords[0]);
          if (gap >= 1) together += minutesFor(gap, TROLL_MPH);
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
  const lapsFor = (area, min) => {
    const realOf = (L) => {
      let back = 0, diversBack = 0;
      for (let x = 1; x < L.laps.length; x++) {
        const g = seamGain(L.laps[x - 1], L.moves[x], L.laps[x]);
        back += g.min; diversBack += g.diversMin;
      }
      return { used: L.usedMin - back, diversMin: Math.max(0, L.diversMin - diversBack), upMin: L.upMin };
    };
    let budget = min, best = null;
    for (let it = 0; it < 4; it++) {
      const L = lapsIn(area, budget);
      if (!L.laps.length) return best || L;
      const real = realOf(L);
      if (real.used > min + 0.5) break;
      best = { ...L, usedMin: Math.round(real.used), leftMin: Math.round(min - real.used),
               diversMin: Math.round(real.diversMin), upMin: Math.round(real.upMin), estMin: L.usedMin };
      const slack = L.usedMin - real.used;
      if (slack < 1 || budget >= min + slack - 0.5) break;
      budget = min + slack;
    }
    return best || lapsIn(area, min);
  };
  const options = [];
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
        const L = lapsFor(p.area, p.min);
        if (!L.laps.length) ok = false;
        steps.push({ kind: 'area', at: clock(t), min: L.usedMin, area: p.area.key, laps: L.laps.length, distinct: L.distinct,
                     hopMin: L.hopMin, diversMin: L.diversMin, upMin: L.upMin, rods: p.area.pair ? p.area.pair.rods : [],
                     leftMin: L.leftMin, lapList: L.laps, moveList: L.moves,
                     givenBackMin: L.estMin != null ? Math.max(0, L.estMin - L.usedMin) : 0 });
        t += L.usedMin + L.leftMin;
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
      const first = lapsFor(a1, half);
      if (first.laps.length && inAreas - first.usedMin >= Math.min(...a2.laps.map((l) => l.minutes))) {
        const op = optionOf([{ kind: 'run', run: a1.run, to: a1.key }, { kind: 'area', area: a1, min: first.usedMin },
                             { kind: 'run', run: across, between: true, to: a2.key },
                             { kind: 'area', area: a2, min: inAreas - first.usedMin },
                             { kind: 'run', run: a2.run, home: true }], `${a1.name}, then ${a2.name}`);
        if (op) { op.across = across; options.push(op); paired++; }
      }
    }
  }
  const day = {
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
                    ...(y === 0 && upNext ? { upBefore: true } : {}) });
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
    turns: legs.reduce((a, l) => a + ((l.turns || []).length), 0), linesIn,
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
