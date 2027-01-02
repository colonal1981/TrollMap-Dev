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

/**
 * Two spellings of one water compared: no "(...)", no state suffix, no punctuation, no case, and no word "lake" (1/1/27:
 * the conditions card names it "Wateree Lake (Kershaw Co, SC)" and the access points "Lake Wateree", so his own
 * ECHOMAP's water never showed on Wateree's card; access-index.js strips the same word for the same reason).
 */
export function waterKey(name) {
  return String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/,\s*[a-z]{2}\s*$/, '')
    .replace(/\blake\b/g, ' ').replace(/[^a-z0-9]+/g, '');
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
 *
 * A TRIP WITH THE FISH ASKED FOR ON IT COMES FIRST (12/26). His 12/26 Moultrie day had no striper, and being the newer it
 * would have put his 12/21 striper out of the next striper plan, two weeks early. So with `species`, the nearest trip
 * that has a bite of it on the sonar is read, and only with none the nearest trip of all; `newer` is the day of a nearer
 * trip passed over for it.
 */
export function sonarForPlan(trips, { lakeName, when, lakeOf, species } = {}) {
  const key = waterKey(lakeName);
  const day = dayOf(when || new Date());
  if (!key || !day) return null;
  let best = null, nearest = null;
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
    const own = !!(species && biteDepth(rec, species));
    if (nearest == null || score < nearest.score) nearest = { score, day: td };
    if (!best || (own && !best.own) || (own === best.own && score < best.score)) best = { rec, s, days, water, score, own };
  }
  return best ? { ...best, newer: nearest.score < best.score ? nearest.day : null } : null;
}

/**
 * One fish's name and another's, the way the research's species keys are matched (matchSpeciesKeys() in
 * plan-inputs.js): no case, no spaces, either containing the other, so "Catfish" finds "Blue Catfish". "Striper" is
 * "Striped Bass", as catch-gpx.js reads it.
 */
export function sameFish(a, b) {
  const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '').replace(/^stripers?$/, 'stripedbass');
  const x = norm(a), y = norm(b);
  return !!(x && y) && (x === y || x.includes(y) || y.includes(x));
}

/** The caught fish on the trip's sonar, of `species`. */
function caughtOf(rec, species) {
  return ((rec && rec.bites) || []).filter((b) => b && b.kind === 'catch' && b.sonar && sameFish(b.species, species)
    && Array.isArray(b.marks) && b.marks.length);
}

const quart = (xs, p) => {
  const v = xs.slice().sort((a, b) => a - b);
  const i = (v.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return v[lo] + (v[hi] - v[lo]) * (i - lo);
};

/**
 * Where the fish sat before his bites of `species` on the trip, in sonarDepth()'s shape, from the marks the reader keeps
 * for each bite (the minute and a half before it, trip_reader.py). The solid arches when there are MIN_MARKS of them,
 * else every mark, as sonarDepth() chooses; their middle half when there are MIN_MARKS, else all of them, because the
 * reader gives no quartiles under MIN_MARKS either and one bite's few marks are all there is. The water is the middle
 * reading of the bottom under each bite; on the bottom is a mark within 6 ft of it. Null with no such bite.
 */
export function biteDepth(rec, species) {
  const bites = caughtOf(rec, species);
  if (!bites.length) return null;
  const all = [], arches = [], water = [];
  let near = 0;
  for (const b of bites) {
    const bottom = Array.isArray(b.bottom_ft) && fin(b.bottom_ft[1]) ? b.bottom_ft[1] : null;
    if (bottom != null) water.push(bottom);
    for (const m of b.marks) {
      if (!Array.isArray(m) || !fin(m[1])) continue;
      all.push(m[1]);
      if (m[2]) arches.push(m[1]);
      if (bottom != null && bottom - m[1] <= 6) near += 1;
    }
  }
  if (!all.length) return null;
  const useArches = arches.length >= MIN_MARKS;
  const zs = useArches ? arches : all;
  const fishFt = zs.length >= MIN_MARKS ? [r1(quart(zs, 0.25)), r1(quart(zs, 0.75))]
    : [Math.min(...zs), Math.max(...zs)];
  const waterFt = water.length ? [Math.min(...water), Math.max(...water)] : [fishFt[1], fishFt[1]];
  const share = water.length ? near / all.length : null;
  const holding = share == null ? null
    : share >= BOTTOM_SHARE ? 'bottom' : share <= SUSPENDED_SHARE ? 'suspended' : 'both';
  const byLayer = new Map();
  for (const z of all) { const k = Math.floor(z / 2) * 2; byLayer.set(k, (byLayer.get(k) || 0) + 1); }
  const layers = [...byLayer].sort((a, b) => a[0] - b[0]).map(([from, c]) => ({ from_ft: from, marks: c }));
  return { of: useArches ? 'solid arches' : 'marks', n: zs.length, bites: bites.length, fishFt,
           midFt: r1(quart(zs, 0.5)), waterFt, share, holding, layers };
}

/** His other caught fish on the trip's sonar, for the note: 'a Blue Catfish over 45.6 ft, its marks at 28.3-43.1 ft'. */
function otherBitesSaid(rec, species) {
  const out = [];
  for (const b of (rec && rec.bites) || []) {
    if (!b || b.kind !== 'catch' || !b.sonar || sameFish(b.species, species)) continue;
    const zs = (b.marks || []).filter((m) => Array.isArray(m) && fin(m[1])).map((m) => m[1]);
    const under = Array.isArray(b.bottom_ft) && fin(b.bottom_ft[1]) ? ` over ${ft(b.bottom_ft[1])} ft` : '';
    out.push(`a ${b.species || 'fish'}${under}${zs.length ? `, its marks at ${span(Math.min(...zs), Math.max(...zs))} ft` : ''}`);
  }
  return out.join('; ');
}

/** '17-31.1', or '29' when the two are one. */
function span(a, b) {
  return ft(a) === ft(b) ? ft(a) : `${ft(a)}-${ft(b)}`;
}

/**
 * The plan's fish depth with his own sonar in it, when a trip on this water in the last two weeks has one; else the
 * depth exactly as it came. `depth` is depthBandFor()'s answer (or null when it had none).
 *
 * THE SONAR REPLACES THE BAND, AND THE BAND IT REPLACED IS KEPT AND SAID. 11/9's search for a fish depth from anything
 * else ended "nothing but his sonar gives the depth on the day", so the newest measurement on the water wins over a
 * season's research. What the whole day cannot say is which fish, so (12/21, below) a plan for a fish he caught that day
 * takes the marks before those bites; for one he did not catch, the research's band stands and the day's sonar is said
 * beside it (`sonarAside`); only with no researched band at all does the whole day's sonar become the band, the note
 * saying it is every fish. Not cut by the oxygen line: it is where fish were, not where they could be.
 *
 * @param {object|null} depth  depthBandFor()'s return
 * @param {object[]} trips     the trip records (tripRecords())
 * @param {{lakeName:string, when:Date|string, lakeOf:Function, species?:string}} o
 */
export function withHisSonar(depth, trips, { lakeName, when, lakeOf, species } = {}) {
  const pick = sonarForPlan(trips, { lakeName, when, lakeOf, species });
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
  // FOR ONE FISH, THE MARKS BEFORE ITS OWN BITES (12/21). Ryan, of the Moultrie card (arches 31-44 ft, 66% on the bottom):
  // "most of what was deep i am fairly certain is catfish... a few loners running much more shallow... above 25ft... the
  // fish that i caught over those very deep fish was a catfish"; and, offered leaving it to him on the water: "I can't
  // judge it on the water because if i ran a plan right now it would call for baits that could run that deep and miss
  // the actual stripers". So a plan for a fish he caught on the trip starts from the marks before those bites; for one he
  // did not catch, the research's band stands and the sonar is said beside it as every fish, not given as the band.
  const others = species ? otherBitesSaid(rec, species) : '';
  const own = species ? biteDepth(rec, species) : null;
  if (species && !own && depth && Array.isArray(depth.band)) {
    const aside = `HIS OWN SONAR on this water, ${shortDay(day)} (${ago}): ${quote}. That is every fish it showed, and `
      + `he caught no ${sp} that day${others ? ` (he caught ${others})` : ''}, so the plan keeps the research's band `
      + `for ${sp}, not these.`;
    return { ...depth, sonarAside: aside };
  }
  if (own) {
    const hisBites = own.bites === 1 ? `his ${sp} bite` : `his ${own.bites} ${sp} bites`;
    const q = `${own.n} ${own.of === 'marks' ? `mark${own.n === 1 ? '' : 's'}` : 'solid arches'} in the minute and a `
      + `half before ${hisBites}, ${span(own.fishFt[0], own.fishFt[1])} ft deep, over `
      + `${span(own.waterFt[0], own.waterFt[1])} ft of water`;
    return {
      ...(depth || {}),
      band: sonarBand(own),
      basis: `your own sonar on ${water}, ${shortDay(day)} (${ago}) -- the marks before your ${sp} bites, not the day's other fish`,
      generic: false,
      source: 'his-sonar',
      fishDepthFrom: 'his-sonar',
      fromBites: own.bites,
      holding: own.holding,
      waterDepthFt: [r1(own.waterFt[0]), r1(own.waterFt[1])],
      sourceQuote: `${shortDay(day)}, ${q}`,
      researchBand: (depth && depth.band) || null,
      researchBasis: (depth && depth.basis) || null,
      // The layers sonarFloor() weighs the oxygen line against are these bites' own marks, 2 ft apart as the reader's
      // are: the day's other fish going below the line is no reason to take the cap off the baits for this one.
      hisSonar: { trip: rec.trip, day, days, water, of: `marks before his ${sp} bites`, n: own.n, fishFt: own.fishFt,
                  midFt: own.midFt, waterFt: own.waterFt, share: own.share, deepestFt: null,
                  layers: own.layers, bites: rec.bites_summary || null },
      sonarNote: `HIS OWN SONAR on this water, ${shortDay(day)} (${ago}): ${q}. The day's sonar as a whole was ${quote}`
        + `${others ? `, and he caught other fish in it (${others})` : ''}; the day's other fish are not taken as ${sp}`
        + `${pick.newer ? `; ${shortDay(pick.newer)} was nearer in time and had no ${sp} on the sonar` : ''}`
        + `${had ? `. Without it the plan's answer for ${sp} was ${had}` : ''}. Start the baits at the depth before `
        + `${hisBites} and let the sounder over the first pass say whether they have moved.`,
    };
  }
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
      + (species ? ` He caught no ${sp} that day${others ? ` (he caught ${others})` : ''}, and nothing researched gives `
        + `a depth for ${sp} here, so this is the only fish depth there is.` : '')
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
  // THE BAIT, APART FROM THE FISH (12/22, trip_reader.py): his "I am seeing bait at about 10-15 ft and big fish under
  // it". Marks lit deeper than a fish is in a ping; not in the marks or the arches above.
  if (fin(rec.bait_marks) && rec.bait_marks > 0) {
    const bq = rec.bait_depth_ft_q;
    lines.push(`Bait: ${Number(rec.bait_marks).toLocaleString('en-US')} mark${rec.bait_marks === 1 ? '' : 's'}`
      + (rng(bq) ? ` at ${rng(bq)} ft (middle ${ft(bq[1])})` : '') + ', not counted as fish.');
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
  // WHAT A PLAN TAKES FROM IT (12/21): for a fish he caught that day, the marks before those bites; for any other fish,
  // the research's depth, with this day said beside it. withHisSonar() is the rule; this says it.
  const caught = [];
  for (const b of rec.bites || []) {
    if (!b || b.kind !== 'catch' || !b.sonar || !b.species || caught.some((c) => sameFish(c, b.species))) continue;
    caught.push(b.species);
  }
  const each = caught.map((sp) => {
    const own = biteDepth(rec, sp);
    if (!own) return null;
    const band = sonarBand(own);
    return `${sp} from the marks before ${own.bites === 1 ? 'that bite' : `those ${own.bites} bites`} `
      + `(${span(band[0], band[1])} ft)`;
  }).filter(Boolean);
  const until = shortDay(addDays(day, SONAR_DAYS));
  const plan = !water ? "Not near a landing the planner knows, so no plan reads it."
    : !s ? `Too few marks for a plan to read (it takes ${MIN_MARKS}).`
    : each.length
      ? `A plan on ${water} for a day up to ${until} starts its fish depth for ${each.join('; for ')}. For any other `
        + "fish it reads a trip here that has one, or keeps the research's depth and says this day's beside it."
      : `A plan on ${water} for a day up to ${until} reads a trip here that has the fish on the sonar, or keeps the `
        + "research's depth and says this day's beside it: no fish caught this day says which fish these were. Where the "
        + 'research has no depth for a fish, these stand in.';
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

// ── THE WATER HIS OWN FISH WERE OVER (12/27) ────────────────────────────────────────────────────────────────────────
//
// Ryan, of a Moultrie day laid over 23-34 ft out and 34-45 back from the reports: "looks pretty shallow"; and before it,
// "I want to be over water where stripers are. I don't know for sure what depth that is". His sonar on the PC counts his
// fish by the arch (Scripts/arch_count.py, his "the arch shape is what i use to count them"), each with the water under
// it, and keeps the water he trolled over (`water_fish` on the trip record). Shown the count on pictures he judged, and
// asked whether it should pick the water: "Go ahead".
//
// So where his trips on this water in this part of the season trolled enough of it, the day is laid over the water where
// they had the most fish his lures reach, a mile, and the band just shallower beside it: his bites came on the edge where
// shallower water drops into that (the wall's ledge on Moultrie, the drop at 12/21's striper). Every number here is MINE.
export const SEASON_DAYS = 60;       // his trips within this many days of the plan's day, in any year
export const FISH_BAND_FT = 5;       // the bands of water depth the fish are counted in
// Fish his lures reach: his lures at about 22-28 ft on 12/26 (the diver and the A-rig at 1.6-1.8 mph), and his fish
// coming up 6-12 ft to a lure on 11/30.
export const REACH_FT = [18, 38];
export const MIN_BAND_MILES = 0.5;   // less of a band trolled than this says nothing about it
export const MIN_REACH_FISH = 20;    // fewer fish in reach than this on all the trips together: the reports' water stands

/** Days between two days of the year, either way round, any years: 'YYYY-MM-DD' each. */
export function seasonGap(a, b) {
  const doy = (d) => Math.round((Date.UTC(2001, +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(2001, 0, 1)) / 86400000);
  const g = Math.abs(doy(a) - doy(b)) % 365;
  return Math.min(g, 365 - g);
}

/**
 * The water his own fish were over, for a plan on `lakeName` for `when`: {waterFt: [lo, hi], best: [lo, hi], bands:
 * [{from, to, miles, fish, perMile}], trips: ['YYYY-MM-DD'], reachFt, inReach}. Null where his trips there this season
 * have no fish count, too few fish his lures reach, or no band trolled enough.
 *
 * The band with the most fish in reach a mile, with the bands beside it holding half as many or more, and the band just
 * shallower than all of them (the edge).
 */
export function hisFishWater(trips, { lakeName, when, lakeOf } = {}) {
  const key = waterKey(lakeName);
  const day = dayOf(when || new Date());
  if (!key || !day) return null;
  const miles = new Map(), fish = new Map(), used = [];
  const every = [];   // [water ft, fish ft] of every fish counted, in reach or not: how deep they were over the water
  const band = (x) => Math.floor(x / FISH_BAND_FT) * FISH_BAND_FT;
  for (const rec of trips || []) {
    if (!rec || rec.kind !== TRIP_KIND) continue;
    const wf = rec.water_fish;
    if (!wf || !Array.isArray(wf.km) || !Array.isArray(wf.fish)) continue;
    const td = tripDay(rec);
    if (!td || seasonGap(td, day) > SEASON_DAYS) continue;
    const water = tripWater(rec, lakeOf);
    if (!water || waterKey(water) !== key) continue;
    used.push(td);
    const bin = fin(wf.bin_ft) && wf.bin_ft > 0 ? wf.bin_ft : 2;
    // each step of water trolled goes to the band its middle is in
    for (const row of wf.km) {
      if (!Array.isArray(row) || !fin(row[0]) || !fin(row[1])) continue;
      const b = band(row[0] + bin / 2);
      miles.set(b, (miles.get(b) || 0) + row[1] / 1.609344);
    }
    for (const f of wf.fish) {
      if (Array.isArray(f) && fin(f[0]) && fin(f[1])) every.push([f[0], f[1]]);
      if (!Array.isArray(f) || !fin(f[0]) || !fin(f[1]) || f[1] < REACH_FT[0] || f[1] > REACH_FT[1]) continue;
      const b = band(f[0]);
      fish.set(b, (fish.get(b) || 0) + 1);
    }
  }
  if (!used.length) return null;
  const bands = [...miles.keys()].sort((a, b) => a - b)
    .filter((b) => miles.get(b) >= MIN_BAND_MILES)
    .map((b) => ({ from: b, to: b + FISH_BAND_FT, miles: r1(miles.get(b)), fish: fish.get(b) || 0,
                   perMile: r1((fish.get(b) || 0) / miles.get(b)) }));
  const inReach = bands.reduce((s, b) => s + b.fish, 0);
  if (!bands.length || inReach < MIN_REACH_FISH) return null;
  let k = 0;
  bands.forEach((b, i) => { if (b.perMile > bands[k].perMile) k = i; });
  const best = bands[k];
  let lo = k, hi = k;
  const beside = (i, j) => j >= 0 && j < bands.length && Math.abs(bands[j].from - bands[i].from) === FISH_BAND_FT
    && bands[j].perMile >= best.perMile / 2;
  while (beside(lo, lo - 1)) lo -= 1;
  while (beside(hi, hi + 1)) hi += 1;
  const waterFt = [Math.max(0, bands[lo].from - FISH_BAND_FT), bands[hi].to];
  return {
    waterFt,
    best: [best.from, best.to],
    bands, trips: [...new Set(used)].sort(), reachFt: REACH_FT.slice(), inReach,
    ...fishDepthOver(every, waterFt),
  };
}

// HOW DEEP THE FISH WERE OVER THE WATER THE DAY IS LAID ON (12/27). Ryan, shown that the day had moved over 35-50 ft of
// water while the baits were still aimed at his 12/21 bite marks (17-32 ft), and that over 40-50 ft his trips' fish sat
// 31-40 ft down: "that would make more sense right? if we are fishing deeper water but still putting the baits no where
// near the fish how many fish will i catch". Every fish counted over that water, in reach or not: the middle half of
// their depths, the median, how far off the bottom, and the same for each 5 ft of water in it.
const quantile = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p, a = Math.floor(i), b = Math.ceil(i);
  return s[a] + (s[b] - s[a]) * (i - a);
};
//
// AND THE BAITS 10 FT OR MORE OFF THE BOTTOM. Ryan, 12/26: "any suspended fish more than 10-15ft off the bottom and fairly
// large arches are probably stripers... But that is just Ryan's guess"; 12/27, "I want to aim at stripers". So the baits
// went to the fish 10 ft or more off the bottom, the low end of his 10-15.
//
// CHECKED ON HIS CATCHES, 12/29 (his: "It wasn't a rule it was a guess... I also told you to prove it wrong... It's just my
// experience on Moultrie that when I jig to the bottom I get catfish not striper", and of Wateree, "I stopped jigged down
// and caught a catfish"). The fish under the boat in the 90 s before his 21 stripers sat a median 5 ft off the bottom, the
// same as before his 3 blue cats and 3 white perch (6 ft): where a fish sits does not tell a striper. Where the BAIT ran
// did: a median 10 ft off the bottom when a striper bit (18 catches read, 4-24 ft, none on the bottom), and on the bottom
// for 2 of his 3 blue cats (Scripts/baits_vs_fish.mjs's bait depths; claude/WHICH_CLARITY_IS_RIGHT_2026-12-29.md). So the
// number stands for the bait: aimed at the fish 10 ft or more up, the baits run 10 ft or more off the bottom.
export const STRIPER_UP_FT = 10;
function depthStats(over, waterFt) {
  if (!over.length) return null;
  const depths = over.map(([, f]) => f);
  const byWater = [];
  for (let w = waterFt[0]; w < waterFt[1]; w += FISH_BAND_FT) {
    const here = over.filter(([x]) => x >= w && x < w + FISH_BAND_FT).map(([, f]) => f);
    if (here.length) byWater.push({ from: w, to: w + FISH_BAND_FT, n: here.length,
                                    fishFt: [Math.round(quantile(here, 0.25)), Math.round(quantile(here, 0.75))] });
  }
  return {
    fishFt: [Math.round(quantile(depths, 0.25)), Math.round(quantile(depths, 0.75))],
    fishMidFt: Math.round(quantile(depths, 0.5)),
    fishN: over.length,
    offBottomFt: Math.round(quantile(over.map(([w, f]) => w - f), 0.5)),
    fishByWater: byWater,
  };
}
function fishDepthOver(every, waterFt) {
  const over = every.filter(([w]) => w >= waterFt[0] && w < waterFt[1]);
  const all = depthStats(over, waterFt);
  if (!all) return {};
  const up = depthStats(over.filter(([w, f]) => w - f >= STRIPER_UP_FT), waterFt);
  return { ...all, upFt: STRIPER_UP_FT, up };
}

/**
 * The plan's fish depth when the day is laid over the water his own fish were over (hisFishWater()): how deep those fish
 * were over that water, in place of a band from another water. `depth` is what hisSonarFor() gave; it is kept as `before`
 * and its bite marks are said, so his striper bites on the shallower edge are not lost. With no fish depth in `h`, the
 * depth as it came. Calling it again on its own answer starts from `before`.
 */
export function fishOverHisWater(depth, h, { species } = {}) {
  const base = depth && depth.overHisWater ? depth.before : depth;
  if (!h || !Array.isArray(h.fishFt)) return base;
  const sp = species || 'the fish';
  const days = h.trips.map(shortDay).join(', ');
  const trips = h.trips.length === 1 ? 'trip' : `${h.trips.length} trips`;
  const by = (h.fishByWater || []).map((b) => `over ${b.from}-${b.to} ft of water ${b.fishFt[0]}-${b.fishFt[1]} ft (${b.n})`)
    .join('; ');
  const bites = base && base.fishDepthFrom === 'his-sonar' && base.fromBites && Array.isArray(base.band)
    ? ` His ${sp} bites came higher, on the shallower edge: ${base.sourceQuote || `${base.band[0]}-${base.band[1]} ft`}.`
    : '';
  // The fish 10 ft or more off the bottom, when there are any, so the baits run that far up (STRIPER_UP_FT); else every fish.
  const s = h.up && Array.isArray(h.up.fishFt) ? h.up : null;
  const aim = s || h;
  const byUp = s ? (s.fishByWater || []).map((b) => `over ${b.from}-${b.to} ft of water ${b.fishFt[0]}-${b.fishFt[1]} ft (${b.n})`)
    .join('; ') : '';
  const note = `HIS OWN SONAR on this water, his ${trips} here this time of year (${days}): the day is laid over `
    + `${h.waterFt[0]}-${h.waterFt[1]} ft of water, where they showed the most fish his lures reach, and over that water the `
    + `middle half of the ${h.fishN} fish they showed were ${h.fishFt[0]}-${h.fishFt[1]} ft deep (median ${h.fishMidFt}), `
    + `about ${h.offBottomFt} ft off the bottom, so deeper over deeper water${by ? ` (${by})` : ''}. Every fish counted by the `
    + `arch, catfish included.`
    + (s ? ` Keep the baits ${h.upFt} ft or more off the bottom. On his own catches the bait ran a median 10 ft off the `
      + `bottom when a striper bit (18 catches, none on the bottom) and on the bottom for 2 of his 3 blue catfish, his own `
      + `"when I jig to the bottom I get catfish not striper". The fish under the boat before his stripers sat about 5 ft off `
      + `the bottom, the same as before his catfish, so where a fish sits does not say which it is; where the bait runs did. `
      + `The ${s.fishN} fish ${h.upFt} ft or more off the bottom over that water were ${s.fishFt[0]}-${s.fishFt[1]} ft deep `
      + `(median ${s.fishMidFt})${byUp ? ` (${byUp})` : ''}. Aim the baits at ${s.fishFt[0]}-${s.fishFt[1]} ft.` : '')
    + `${bites} Put the baits where these fish are over the water each leg is on.`;
  return {
    ...(base || {}),
    band: [aim.fishFt[0], aim.fishFt[1]],
    basis: `your own sonar on your ${trips} here this time of year (${days}) -- the fish over the ${h.waterFt[0]}-`
      + `${h.waterFt[1]} ft of water this day is laid on`,
    generic: false,
    source: 'his-sonar',
    fishDepthFrom: 'his-sonar',
    fromBites: null,
    holding: (base && base.holding) || 'suspended',
    waterDepthFt: [h.waterFt[0], h.waterFt[1]],
    sourceQuote: `${days}: ${aim.fishN} fish ${s ? `${h.upFt} ft or more off the bottom ` : ''}over ${h.waterFt[0]}-`
      + `${h.waterFt[1]} ft of water, middle half ${aim.fishFt[0]}-${aim.fishFt[1]} ft deep`,
    sonarNote: note,
    overHisWater: true,
    before: base || null,
  };
}

/** The water his fish were over, in a line for the plan's card. */
export function hisFishWaterSaid(h, sp = 'fish') {
  if (!h) return '';
  const days = h.trips.map(shortDay).join(', ');
  const best = h.bands.find((b) => b.from === h.best[0]);
  const rest = h.bands.filter((b) => b.to <= h.waterFt[0] || b.from >= h.waterFt[1]);
  const restMax = rest.length ? Math.max(...rest.map((b) => b.perMile)) : null;
  return `The water is your own sonar's: on your ${h.trips.length === 1 ? 'trip' : `${h.trips.length} trips`} here this time of `
    + `year (${days}) the most fish your lures reach (${h.reachFt[0]}-${h.reachFt[1]} ft down, counted by the arch) were over `
    + `${h.best[0]}-${h.best[1]} ft of water, ${ft(best ? best.perMile : 0)} a mile`
    + (restMax != null ? `, against ${ft(restMax)} at most over the rest` : '')
    + `; with the edge just shallower, ${h.waterFt[0]}-${h.waterFt[1]} ft. Every kind of fish, not ${sp} alone.`;
}

/**
 * HIS OWN WATER TEMPERATURE (12/28). Ryan: "Making sure we are getting everything we can and using everything we get to
 * make the plan smarter", and "Sure" to #4 of the list put to him: the ECHOMAP sends the surface temperature with its
 * readings, the PC's trip reader keeps it as `water_f` [lowest, middle, highest] in F, and nothing in the plan read it.
 * The plan's water temperature came only from gauges, some of them upstream or below a dam.
 *
 * The newest trip on this water on or before the plan's day with a reading, as {day, minF, medF, maxF, daysBefore};
 * null when there is none. No age limit: the age goes with it, and he and the model weigh it.
 */
export function hisWaterTemp(trips, { lakeName, when, lakeOf } = {}) {
  const want = waterKey(lakeName);
  const today = dayOf(when || new Date());
  if (!want || !today) return null;
  for (const rec of tripRecords(trips)) {
    const day = tripDay(rec);
    if (!day || day > today) continue;
    const w = rec.water_f;
    if (!Array.isArray(w) || w.length !== 3 || !w.every(fin)) continue;
    if (waterKey(tripWater(rec, lakeOf)) !== want) continue;
    return { day, minF: w[0], medF: w[1], maxF: w[2], daysBefore: daysBetween(day, today) };
  }
  return null;
}
