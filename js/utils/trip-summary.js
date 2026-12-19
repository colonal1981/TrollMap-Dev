/**
 * trip-summary.js -- what a trip's sonar showed, for the planner card and for the next plan on that water.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-18, once the recordings came off the phone by themselves: "we need to automate the sonar review for
 * fish, and structure... and have it automatically add that information into the app for use with plans somehow",
 * then, of the uses listed for it, "start wherever you like... i think all of those sound very useful", and "ok keep
 * going with the next steps". These are the first two: a card the morning after a trip, and the fish depths feeding
 * the next plan on that water.
 *
 * WHERE THE RECORDS COME FROM. The PC reads each trip's recordings (Scripts/trip_reader.py, run by TrollMapReceiver as
 * soon as the phone has moved them) and sends the summary to the Worker as sync type `trip`. The page pulls it into
 * `settings` with `kind: 'trip_summary'`. No page ever writes one.
 *
 * THIS REVERSES 10/1's "the recordings never count fish in the app". The counting is still the PC's, by the same rules
 * as sonar_depths.py; what is new is that its answer reaches the app. Said to him, and his word was to keep going.
 *
 * Pure: no DOM, no IndexedDB, no fetch. Which water a point is on is handed in (`lakeOf`), so the access index stays
 * in the module that loads it (js/modules/trip-sonar.js).
 */

export const TRIP_KIND = 'trip_summary';
export const TRIP_SYNC_TYPE = 'trip';

// HOW LONG A TRIP SPEAKS FOR THE WATER: two weeks either side of the plan's day. Mine. The fall studies read on 11/9
// say the fish follow the bait once a lake has turned over and nothing confines them; his own two days that weekend sat
// in the lower part of the water both times. A trip two weeks old is the newest measurement there is, and older than
// that the research's season is the better guess.
export const SONAR_DAYS = 14;
// The reader gives quartiles only for 10 marks or more (trip_reader.py), so 10 is its floor, not a new one.
export const MIN_MARKS = 10;
// ON THE BOTTOM OR UP IN THE WATER, by the share of marks within 6 ft of the bottom (6 ft is the reader's). Mine:
// six in ten or more is on the bottom, three in ten or fewer is suspended, between is both.
export const BOTTOM_SHARE = 0.6;
export const SUSPENDED_SHARE = 0.3;

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const pad = (n) => String(n).padStart(2, '0');
const r1 = (x) => Math.round(x * 10) / 10;
const ft = (x) => (Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1));

/** The trip records among `settings` rows, newest first. */
export function tripRecords(rows) {
  return (rows || []).filter((r) => r && r.kind === TRIP_KIND && tripDay(r))
    .sort((a, b) => (tripDay(b) < tripDay(a) ? -1 : tripDay(b) > tripDay(a) ? 1 : (b.from_t || 0) - (a.from_t || 0)));
}

/**
 * The trip's day, 'YYYY-MM-DD': the reader's `date` (the first column's day, Eastern), else the folder's name
 * (18Dec26_Trip), which is the day the files came off the phone.
 */
export function tripDay(rec) {
  if (!rec) return '';
  if (typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.date)) return rec.date;
  const m = /^(\d{1,2})([A-Z][a-z]{2})(\d{2})_Trip$/.exec(String(rec.trip || ''));
  if (!m || MON.indexOf(m[2]) < 0) return '';
  return `20${m[3]}-${pad(MON.indexOf(m[2]) + 1)}-${pad(Number(m[1]))}`;
}

/** A Date, or a 'YYYY-MM-DD', as 'YYYY-MM-DD' on the device's own calendar. */
export function dayOf(when) {
  if (typeof when === 'string' && /^\d{4}-\d{2}-\d{2}/.test(when)) return when.slice(0, 10);
  const d = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole days from `a` to `b`, both 'YYYY-MM-DD' (positive when b is later). */
export function daysBetween(a, b) {
  const ta = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const tb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((tb - ta) / 86400000);
}

/** 'Fri 18 Dec' */
export function shortDay(day) {
  if (!day) return '';
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)));
  return `${WDAY[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** 'YYYY-MM-DD' plus n days. */
export function addDays(day, n) {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Two spellings of one water compared: no "(...)", no state suffix, no punctuation, no case. */
export function waterKey(name) {
  return String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/,\s*[a-z]{2}\s*$/, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** The points the trip is placed by, as [lat, lon]: its launch first, then the dozen along the way. */
export function tripPoints(rec) {
  const out = [];
  const add = (p) => { if (Array.isArray(p) && fin(p[0]) && fin(p[1])) out.push([p[1], p[0]]); };
  add(rec && rec.launch);
  for (const p of (rec && rec.along) || []) add(p);
  return out;
}

/**
 * Which of the planner's waters the trip was on: what `lakeOf(lat, lon)` says for most of its points, the launch
 * winning a tie. `lakeOf` is the access index's nearest landing within 2 miles, the rule the catch journal uses for a
 * fish (catch-journal.js), so a trip and a fish caught on it land on the same water. '' when no point is near one.
 */
export function tripWater(rec, lakeOf) {
  if (typeof lakeOf !== 'function') return '';
  const votes = new Map();
  let first = '';
  for (const [lat, lon] of tripPoints(rec)) {
    let hit = null;
    try { hit = lakeOf(lat, lon); } catch { hit = null; }
    const lake = hit && typeof hit === 'object' ? hit.lake : hit;
    if (!lake) continue;
    if (!first) first = lake;
    votes.set(lake, (votes.get(lake) || 0) + 1);
  }
  let best = first, n = votes.get(first) || 0;
  for (const [lake, c] of votes) if (c > n) { best = lake; n = c; }
  return best;
}

/**
 * Where the fish sat on the trip, from the reader's quartiles: the solid arches when it has them (10 or more), else
 * every mark. `fishFt` is the middle half of their depths, `waterFt` the middle half of the bottom under them.
 * Null for a summary from before 12/18's second reading (no bottom under the marks) or with under 10 marks.
 */
export function sonarDepth(rec) {
  if (!rec) return null;
  const ok = (q) => Array.isArray(q) && q.length === 3 && q.every(fin);
  const use = ok(rec.arches_depth_ft_q) && ok(rec.arches_bottom_ft_q) ? 'arches'
    : ok(rec.marks_depth_ft_q) && ok(rec.marks_bottom_ft_q) ? 'marks' : null;
  if (!use) return null;
  const fish = rec[`${use}_depth_ft_q`], water = rec[`${use}_bottom_ft_q`];
  const share = use === 'arches' && fin(rec.arches_within_6ft_of_bottom) ? rec.arches_within_6ft_of_bottom
    : fin(rec.within_6ft_of_bottom) ? rec.within_6ft_of_bottom : null;
  const holding = share == null ? null
    : share >= BOTTOM_SHARE ? 'bottom' : share <= SUSPENDED_SHARE ? 'suspended' : 'both';
  return { of: use === 'arches' ? 'solid arches' : 'marks', n: use === 'arches' ? rec.solid_arches : rec.marks,
           fishFt: [fish[0], fish[2]], midFt: fish[1], waterFt: [water[0], water[2]], share, holding };
}

/**
 * The band a plan is given from the sonar. Up in the water (suspended, or both) it is where the fish sat, as every
 * researched band is. ON THE BOTTOM the planner reads the band as the depth of WATER to look in (eligibleForHolding()
 * in plan-candidates.js: "the floor IS the target"), and the bottom under the fish is a few feet deeper than the fish:
 * at Second Mill on 12/18 the arches sat at 5.6-8.6 ft over 9.4-11 ft of water. So on the bottom it runs from the
 * shallowest of the fish to the deepest of the water under them, and the lanes where they were are in it.
 * One depth (a tight school) is widened a foot either side, mine, because a band is two different numbers.
 */
export function sonarBand(s) {
  let lo = s.fishFt[0];
  let hi = s.holding === 'bottom' ? Math.max(s.fishFt[1], s.waterFt[1]) : s.fishFt[1];
  if (!(hi > lo)) { lo -= 1; hi += 1; }
  return [r1(Math.max(0, lo)), r1(hi)];
}

/**
 * The trip a plan on `lakeName` for `when` reads: on that water, within SONAR_DAYS of the day, with fish depths in
 * it; the nearest in time, one before the day winning a tie with one after. Null when there is none.
 */
export function sonarForPlan(trips, { lakeName, when, lakeOf } = {}) {
  const key = waterKey(lakeName);
  const day = dayOf(when || new Date());
  if (!key || !day) return null;
  let best = null;
  for (const rec of trips || []) {
    if (!rec || rec.kind !== TRIP_KIND) continue;
    const td = tripDay(rec);
    if (!td) continue;
    const days = daysBetween(td, day);
    if (Math.abs(days) > SONAR_DAYS) continue;
    const s = sonarDepth(rec);
    if (!s) continue;
    const water = tripWater(rec, lakeOf);
    if (!water || waterKey(water) !== key) continue;
    const score = Math.abs(days) * 2 + (days < 0 ? 1 : 0);
    if (!best || score < best.score) best = { rec, s, days, water, score };
  }
  return best;
}

/**
 * The plan's fish depth with his own sonar in it, when a trip on this water in the last two weeks has one; else the
 * depth exactly as it came. `depth` is depthBandFor()'s answer (or null when it had none).
 *
 * THE SONAR REPLACES THE BAND, AND THE BAND IT REPLACED IS KEPT AND SAID. 11/9's search for a fish depth from anything
 * else ended "nothing but his sonar gives the depth on the day", so the newest measurement on the water wins over a
 * season's research. What it cannot say is which fish: it is every fish the sonar showed, and the note says so, with
 * the research's own answer beside it. Not cut by the oxygen line: it is where fish were, not where they could be.
 *
 * @param {object|null} depth  depthBandFor()'s return
 * @param {object[]} trips     the trip records (tripRecords())
 * @param {{lakeName:string, when:Date|string, lakeOf:Function, species?:string}} o
 */
export function withHisSonar(depth, trips, { lakeName, when, lakeOf, species } = {}) {
  const pick = sonarForPlan(trips, { lakeName, when, lakeOf });
  if (!pick) return depth;
  const { rec, s, days, water } = pick;
  const day = tripDay(rec);
  const sp = species || 'the fish asked for';
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const ago = days === 0 ? 'the same day' : days > 0 ? `${n(days, 'day')} before this trip`
    : `${n(-days, 'day')} after this trip's day`;
  const pct = s.share == null ? null : Math.round(s.share * 100);
  const quote = `${s.n} ${s.of} at trolling speed, ${ft(s.fishFt[0])}-${ft(s.fishFt[1])} ft deep `
    + `(middle ${ft(s.midFt)}), over ${ft(s.waterFt[0])}-${ft(s.waterFt[1])} ft of water`
    + (pct == null ? '' : `; ${pct}% within 6 ft of the bottom`);
  const had = depth && Array.isArray(depth.band)
    ? `${depth.band[0]}-${depth.band[1]} ft (${depth.basis || depth.source || 'the research'})` : null;
  const band = sonarBand(s);
  const deep = fin(rec.marks_depth_ft_p90) ? rec.marks_depth_ft_p90 : null;
  const bites = bitesSentence(rec.bites_summary);
  return {
    ...(depth || {}),
    band,
    basis: `your own sonar on ${water}, ${shortDay(day)} (${ago}) -- ${s.n} ${s.of}, every fish it showed and not `
      + `only ${sp}`,
    generic: false,
    source: 'his-sonar',
    fishDepthFrom: 'his-sonar',
    holding: s.holding,
    waterDepthFt: [r1(s.waterFt[0]), r1(s.waterFt[1])],
    sourceQuote: `${shortDay(day)}, ${quote}`,
    researchBand: (depth && depth.band) || null,
    researchBasis: (depth && depth.basis) || null,
    hisSonar: { trip: rec.trip, day, days, water, of: s.of, n: s.n, fishFt: s.fishFt, midFt: s.midFt,
                waterFt: s.waterFt, share: s.share, deepestFt: deep, layers: Array.isArray(rec.layers) ? rec.layers : null,
                bites: rec.bites_summary || null },
    sonarNote: `HIS OWN SONAR on this water, ${shortDay(day)} (${ago}): ${quote}. That is every fish the sonar `
      + `showed, not only ${sp}${had ? `; without it the plan's answer for ${sp} was ${had}` : ''}.`
      + (deep != null ? ` The deepest tenth of the marks were below ${ft(deep)} ft.` : '')
      + (bites ? ` ${bites}` : '')
      + ` Start the baits at the sonar's depth and let the sounder over the first pass say whether they have moved.`,
  };
}

/**
 * The day's bites in one sentence (trip_reader.py's bites_summary): where the arches sat in the minute and a half before
 * them, over what water, at what speed. '' with no bite on the sonar.
 */
export function bitesSentence(bs) {
  if (!bs || !bs.with_sonar) return '';
  const q = bs.arches_ft_q || bs.marks_ft_q;
  const parts = [];
  if (Array.isArray(q)) parts.push(`the ${bs.arches_ft_q ? 'arches' : 'marks'} sat at ${ft(q[0])}-${ft(q[2])} ft`);
  if (Array.isArray(bs.bottom_ft_q)) parts.push(`over ${ft(bs.bottom_ft_q[0])}-${ft(bs.bottom_ft_q[2])} ft of water`);
  if (Array.isArray(bs.mph_q)) parts.push(`at ${ft(bs.mph_q[0])}-${ft(bs.mph_q[2])} mph`);
  if (!parts.length) return '';
  const n = bs.with_sonar;
  return `Before his ${n} bite${n === 1 ? '' : 's'} that day (fish caught and bites missed), ${parts.join(', ')}.`;
}

// ── HOW DEEP THE FISH WENT, AGAINST THE OXYGEN LINE (next step 3, 12/19) ─────────────────────────────────────────────
// The thermocline itself could not be read off his recordings (trip_reader.py says why). What they do measure is
// where the fish were, and 9/26 is why it matters: one July cast put Wateree's oxygen line at 19.7 ft, it capped the
// baits, and his sonar that day had 48% of the targets below it. A plan on the same water within two weeks of a trip
// whose marks went below the line, one in ten of them or more (mine), does not cut the baits at that line; the
// research's line still goes to the model with its dates, and the note above says how deep the fish went.
export const FLOOR_SHARE = 0.1;

/** Of the trip's marks (its 2 ft layers), how many sat below `ftDown`: {below, total}. */
export function marksBelow(layers, ftDown) {
  let below = 0, total = 0;
  for (const l of layers || []) {
    if (!l || !fin(l.from_ft) || !fin(l.marks)) continue;
    total += l.marks;
    if (l.from_ft + 1 > ftDown) below += l.marks;
  }
  return { below, total };
}

/** The oxygen floor a plan cuts baits at, given his sonar: null where his fish went below it. */
export function sonarFloor(depth, floorFt) {
  if (!fin(floorFt) || !depth || !depth.hisSonar || !Array.isArray(depth.hisSonar.layers)) return floorFt;
  const { below, total } = marksBelow(depth.hisSonar.layers, floorFt);
  return total >= MIN_MARKS && below / total >= FLOOR_SHARE ? null : floorFt;
}

/**
 * What the planner card shows for one trip. `water` is tripWater()'s answer ('' when off the planner's waters).
 * `fresh` is the morning after: the trip's day or the day after it (mine), when the card opens by itself.
 */
export function tripCard(rec, water, { now = new Date() } = {}) {
  const day = tripDay(rec);
  const s = sonarDepth(rec);
  const rng = (q) => (Array.isArray(q) && q.length === 3 && fin(q[0]) && fin(q[2]) ? `${ft(q[0])}-${ft(q[2])}` : null);
  const lines = [];
  const first = [];
  if (fin(rec.recorded_min)) {
    first.push(`Recorded ${Math.round(rec.recorded_min)} min, ${Math.round(rec.trolling_min || 0)} of it at trolling speed`);
  }
  if (rng(rec.bottom_ft)) first.push(`bottom ${rng(rec.bottom_ft)} ft`);
  if (rng(rec.water_f)) first.push(`water ${rng(rec.water_f)} \u00b0F`);
  if (first.length) lines.push(first.join('; ') + '.');
  if (fin(rec.marks)) {
    const int = (v) => Number(v || 0).toLocaleString('en-US');
    lines.push(rec.marks ? `${int(rec.marks)} marks at trolling speed, ${int(rec.solid_arches)} of them solid arches `
      + '(the bigger marks).' : 'No marks at trolling speed.');
  }
  if (s) {
    lines.push(`The ${s.of} sat at ${ft(s.fishFt[0])}-${ft(s.fishFt[1])} ft (middle ${ft(s.midFt)}), over `
      + `${ft(s.waterFt[0])}-${ft(s.waterFt[1])} ft of water`
      + (s.share == null ? '.' : `; ${Math.round(s.share * 100)}% within 6 ft of the bottom.`));
  }
  const dz = rec.densest_10ft;
  if (dz && fin(dz.times_average) && dz.times_average > 1) {
    lines.push(`Thickest: ${ft(dz.from_ft)}-${ft(dz.to_ft)} ft, ${dz.times_average.toFixed(1)} times the trip's `
      + `average for the ${dz.of}.`);
  }
  if (fin(rec.marks_depth_ft_p90)) lines.push(`The deepest tenth of the marks were below ${ft(rec.marks_depth_ft_p90)} ft.`);
  const hours = (rec.by_hour || []).filter((h) => h && h.marks);
  if (hours.length > 1) {
    lines.push('By hour: ' + hours.map((h) => `${pad(h.hour)}:00 ${h.marks} (${h.arches || 0} arches)`).join(', ') + '.');
  }
  // WOOD (step 4): what stood up off the bottom under the boat, found on the PC; the read is his call.
  const w = rec.wood;
  if (w && fin(w.candidates) && w.candidates > 0) {
    lines.push(`${w.candidates} thing${w.candidates === 1 ? '' : 's'} stood up off the bottom under the boat: `
      + (w.answered ? `${w.answered} read so far.` : 'wood or fish, not read yet (the pictures are on the PC).'));
  }
  const cells = rec.depths && Array.isArray(rec.depths.pts) ? rec.depths.pts.length : 0;
  if (cells) lines.push(`His depths: ${cells.toLocaleString('en-US')} squares of ${rec.depths.cell_m || 10} m on the map (My depths).`);
  // THE BITES (step 6), one line each, and the day's in one sentence.
  const bites = (rec.bites || []).map(biteLine);
  const bitesNote = bitesSentence(rec.bites_summary);
  const plan = !water ? "Not near a landing the planner knows, so no plan reads it."
    : !s ? `Too few marks for a plan to read (it takes ${MIN_MARKS}).`
    : `A plan on ${water} for a day up to ${shortDay(addDays(day, SONAR_DAYS))} starts its fish depth from these, `
      + "not from the research's.";
  const age = daysBetween(day, dayOf(now));
  return { day, title: shortDay(day) + (water ? ` \u00b7 ${water}` : ''), lines, plan, bites, bitesNote,
           fresh: age >= 0 && age <= 1, usable: !!(water && s) };
}

/** One bite on the card: '08:55 0047 Striped Bass 18.75": bottom 31.8 ft, 2.2 mph; 6 arches at 27.2-29.2 ft before it'. */
export function biteLine(b) {
  const what = b.kind === 'catch' ? `${b.species || 'fish'}${b.length_in ? ` ${b.length_in}"` : ''}`
    : b.kind === 'missed bite' ? 'missed bite' : b.kind === 'fish press' ? 'Fish pressed, nothing logged'
    : 'pause press, nothing logged';
  const head = `${String(b.time || '').slice(0, 5)}${b.name ? ` ${b.name}` : ''} ${what}`;
  if (!b.sonar) return `${head}: no sonar recording at the time.`;
  const bits = [];
  if (Array.isArray(b.bottom_ft)) bits.push(`bottom ${ft(b.bottom_ft[1])} ft`);
  if (fin(b.mph)) bits.push(`${ft(b.mph)} mph`);
  if (fin(b.turn_deg) && b.turn_deg >= 15) bits.push(`turning (${b.turn_deg}\u00b0)`);
  const mk = Array.isArray(b.marks) ? b.marks : [];
  const ar = mk.filter((m) => m && m[2]).map((m) => m[1]);
  const under = !mk.length ? 'no marks before it'
    : ar.length ? `${ar.length} arch${ar.length === 1 ? '' : 'es'} at `
      + `${Math.min(...ar) === Math.max(...ar) ? ft(ar[0]) : `${ft(Math.min(...ar))}-${ft(Math.max(...ar))}`} ft before it`
    : `${mk.length} mark${mk.length === 1 ? '' : 's'} before it, no arches`;
  return `${head}: ${bits.join(', ')}; ${under}.`;
}

// ── HIS OWN DEPTHS (next step 5, 12/19) ─────────────────────────────────────────────────────────────────────────────
// Every trip's bottom under the boat, one middle reading a 10 m square (trip_reader.py), drawn on the map by
// js/modules/my-depths.js. As the sounder read it that day: the water level that day is in it, so a square read on two
// days at two levels reads two depths, and the newer is drawn on top with its date on it.

/** Every trip's squares, oldest trip first so the newest draws last: [{lon, lat, ft, n, day}]. */
export function myDepthPoints(trips) {
  const out = [];
  const list = (trips || []).filter((r) => r && r.depths && Array.isArray(r.depths.pts)).slice()
    .sort((a, b) => (tripDay(a) < tripDay(b) ? -1 : tripDay(a) > tripDay(b) ? 1 : 0));
  for (const r of list) {
    const day = tripDay(r);
    for (const p of r.depths.pts) {
      if (Array.isArray(p) && fin(p[0]) && fin(p[1]) && fin(p[2])) out.push({ lon: p[0], lat: p[1], ft: p[2], n: p[3] || 1, day });
    }
  }
  return out;
}

// Shallow to deep, light to dark blue, in the feet a troller reads water by. The steps are mine.
export const DEPTH_STEPS = [
  [5, '#c6ecff'], [10, '#8fd3fb'], [15, '#55b4ef'], [20, '#2f8fdc'], [30, '#1f69bd'], [40, '#174a94'], [Infinity, '#0e2a5e'],
];

/** The colour for a depth in feet. */
export function depthColor(ftDown) {
  for (const [upTo, c] of DEPTH_STEPS) if (ftDown < upTo) return c;
  return DEPTH_STEPS[DEPTH_STEPS.length - 1][1];
}
