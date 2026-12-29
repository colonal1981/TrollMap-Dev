/**
 * plan-inputs.js — the parts of "what am I planning" that are not the DOM.
 *
 * Split out of `smart-plan-v2-wiring.js` because that file's own opening line says everything
 * that knows about `document` lives there and everything below it is pure — and then these two
 * were sitting in it. They are pure, they carry the awkward domain facts, and they are the two
 * things most worth testing, so they go where a test can reach them: the wiring module cannot be
 * imported outside a browser at all, since its import graph reaches `window`.
 */

import { thermoclineNorm } from '../data/thermocline-norms.js';
import { SPECIES_BEHAVIOR_V2, resolveLakeKey } from '../data/species-intel.js';
import { claritySeenSaid } from '../utils/satellite-water.js';

/**
 * THE WHOLE DAY'S DEPTH BAND, not a phase's.
 *
 * v1 split the day into three phases and narrowed the band for each, because it built four fixed
 * out-and-back routes and had to decide up front which depth each one ran. v2 has no phases: the
 * model is handed every reachable leg in the species' range and decides itself what to fish when.
 * So this is `preferredDepth`, unnarrowed.
 *
 * ---------------------------------------------------------------------------------------------
 * THE RESEARCH PROFILE COMES FIRST. THIS IS THE WHOLE POINT OF THE RESEARCH PIPELINE.
 *
 * Ryan, 2026-08-07: "i thought that whole thing was supposed to be replaced by the research
 * pipeline... please tell me we are using all of that great data that is sitting there."
 *
 * He was right and the first version of this file was wrong. The research pipeline's fisheries
 * agent — "🧠 Species Intelligence" — writes `trollingIntelligence` into every lake's profile,
 * and its shape is `[species][season].preferredDepth`: the SAME field as the hardcoded table,
 * derived per lake from real sources, for every lake that has been researched.
 *
 * SPECIES_BEHAVIOR_V2 covers four lakes. The research profiles cover whatever has been run. So
 * the order is: the lake's own researched answer, then the hardcoded table, then the union of
 * table lakes as a labelled generic. Each step down is worse and each says so in `source`.
 *
 * `preferredDepth` from the table is sometimes a function of water temperature, and planWaterTemp
 * is often blank, so the null case has to work — fall through rather than filtering the whole
 * lake out on a bad number. Research profiles store a plain array.
 * ---------------------------------------------------------------------------------------------
 *
 * @param {object} [researched] the profile from /research/get
 */
export function depthBandFor(species, lakeName, season, waterTempF, researched, when = null) {
  // getSeason() returns 'summer', and every caller that hand-wrote 'Summer' got silently no
  // plan. Normalise here rather than trusting six call sites to agree.
  const seasonKey = String(season || '').toLowerCase();
  const fromResearch = researchedBand(researched, species, seasonKey);
  if (fromResearch && fromResearch.band) return clampToOxygen(fromResearch, researched, when);
  // THE RESEARCH ANSWERED THE SEASON WITHOUT A FISH DEPTH (see researchedBand). The fish range
  // below comes from the table; how they hold, over what water and on whose word come from the
  // research, and `fishDepthFrom: 'table'` says so to fishDepthEvidence(). Absent research, the
  // three stay null exactly as before.
  const partial = fromResearch && !fromResearch.band ? fromResearch : null;
  const researchedFields = partial
    ? { holding: partial.holding, waterDepthFt: partial.waterDepthFt, sourceQuote: partial.sourceQuote,
        sourceNotes: partial.sourceNotes, fishDepthFrom: 'table' }
    : { holding: null, waterDepthFt: null, sourceQuote: null, sourceNotes: null };
  const researchNote = partial
    ? `; holding${partial.waterDepthFt ? ' and water depth' : ''} from the researched profile`
    : '';

  // ---------------------------------------------------------------------------------------
  // THE PICKER AND THE TABLE DO NOT USE THE SAME NAMES, AND NOBODY NOTICED.
  //
  // Ryan, 2026-08-08, looking at the Plan tab: "how many species did you say there was when you
  // were talking about structure... good thing i can plan for all of them huh."
  //
  // The picker offers seven freshwater species. The table keys three of them differently:
  //
  //     picker "Hybrid"      table "White Bass / Hybrid"
  //     picker "White Bass"  table "White Bass / Hybrid"
  //     picker "Catfish"     table "Blue Catfish", "Channel Catfish", "Flathead Catfish"
  //
  // An exact lookup returns undefined for all three, `depthBandFor` returns null, and the planner
  // refuses with "No depth profile" before it reads the pack. THREE OF THE SEVEN SPECIES IN THE
  // PICKER COULD NOT PRODUCE A PLAN AT ALL. Loose matching was already written for the research
  // profile — where an LLM writes the keys — and the built-in table needed it just as badly.
  //
  // When a picker name spans several table keys, as "Catfish" does, the bands are UNIONED rather
  // than one being picked. Choosing blue over flathead on alphabetical order would be inventing a
  // fish, and the union is the honest read of "catfish" as an ask.
  // ---------------------------------------------------------------------------------------
  const keys = matchSpeciesKeys(SPECIES_BEHAVIOR_V2, species);
  if (!keys.length) return null;
  const sp = SPECIES_BEHAVIOR_V2[keys[0]];
  const s = seasonKey;

  const read = (node) => {
    const pref = node && node.preferredDepth;
    if (!pref) return null;
    let band = pref;
    // preferredDepth is a function of water temperature on some lakes, and planWaterTemp is
    // often blank. A throw or a nonsense answer must fall through, not filter out the lake.
    if (typeof pref === 'function') { try { band = pref(waterTempF); } catch { return null; } }
    if (!Array.isArray(band) || band.length !== 2) return null;
    const [a, b] = band.map(Number);
    return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : null;
  };

  // Across every table key this picker name matched: the lake's own entry, then the species-wide
  // default.
  //
  // CORRECTION, 2026-08-08. An earlier comment here claimed there was no `default_SC_reservoir`
  // key "despite three places reaching for one". Wrong: TWELVE of the table's thirteen species
  // have exactly that key, and the two saltwater ones have `Coastal SC Inshore`. Only Striped
  // Bass is keyed per lake. v1 walked lake -> default -> nothing; I dropped the middle step when
  // I rewrote this, which sent every species but stripers down the union fallback for no reason.
  const DEFAULTS = ['default_SC_reservoir', 'Coastal SC Inshore'];
  const owns = [];
  for (const k of keys) {
    const node = SPECIES_BEHAVIOR_V2[k];
    const lakeKey = resolveLakeKey(lakeName, node);
    if (lakeKey && node[lakeKey]) {
      const b = read(node[lakeKey][s]);
      if (b) { owns.push({ key: k, band: b, lakeKey, lakeSpecific: true }); continue; }
    }
    for (const d of DEFAULTS) {
      const b = node[d] ? read(node[d][s]) : null;
      if (b) { owns.push({ key: k, band: b, lakeKey: d, lakeSpecific: false }); break; }
    }
  }
  if (owns.length) {
    const band = [Math.min(...owns.map((x) => x.band[0])), Math.max(...owns.map((x) => x.band[1]))];
    const named = owns.map((x) => x.key).join(' + ');
    // A species-wide default is not a lake-specific answer, and must not be dressed as one.
    const lakeSpecific = owns.every((x) => x.lakeSpecific);
    return clampToOxygen({
      band,
      basis: `built-in table, ${owns.map((x) => x.lakeKey).join(' / ')}`
           + `${owns.length > 1 ? ` — ${named} combined` : ''}${researchNote}`,
      generic: !lakeSpecific, source: 'table',
      // THE TABLE HAS NO ANSWER FOR THIS AND MUST NOT PRETEND TO. SPECIES_BEHAVIOR_V2 predates
      // the fish-depth/water-depth split entirely; its `preferredDepth` numbers were written
      // without anyone deciding which quantity they were. Stated as null rather than omitted so
      // the consumer sees an explicit "not known" instead of an absent key it might read as false
      // -- unless the research answered them for this season, in which case its answer is used.
      ...researchedFields,
    }, researched, when);
  }

  // ---------------------------------------------------------------------------------------
  // THE TABLE COVERS FOUR LAKES. THE APP SHIPS FIFTEEN HUNDRED PACKS.
  //
  // SPECIES_BEHAVIOR_V2 holds Wateree, Murray, Marion and Moultrie; v1 holds two. Every other
  // water has no profile for any species, and there is no `default_SC_reservoir` key despite
  // three places reaching for one. v1 hid this: getPhaseRecommendation() returns null and the
  // caller falls into a hardcoded 12-18 / 22-28 ft in its own catch block, so a Hartwell plan
  // has always been built on two numbers nobody chose for Hartwell.
  //
  // Refusing to plan would be honest and would also block the ship rule -- "if it has
  // bathymetry ship it". So instead: take what this species does in this season on the lakes
  // the table DOES cover, and widen to their union. That is derived from real data about the
  // fish rather than a number I made up, and wide is the safe direction for a FILTER -- the
  // model still chooses within it, and a band that is too narrow silently removes the lake.
  //
  // `generic: true` rides along so the UI can say so and the model can be told. Do not let it
  // get dropped on the way through; a generic band presented as a lake-specific one is exactly
  // the sort of quiet fiction this rebuild exists to remove.
  // ---------------------------------------------------------------------------------------
  const across = keys.flatMap((k) => Object.keys(SPECIES_BEHAVIOR_V2[k])
    .map((lk) => read(SPECIES_BEHAVIOR_V2[k][lk] && SPECIES_BEHAVIOR_V2[k][lk][s]))).filter(Boolean);
  if (!across.length) return null;
  return clampToOxygen({
    band: [Math.min(...across.map((x) => x[0])), Math.max(...across.map((x) => x[1]))],
    // "HAS NO RESEARCHED PROFILE" WAS SAID OF WATERS THAT HAVE ONE. Monticello was researched on
    // 9/24 and has no striped bass in it, and Ryan's 10/3 plan for striper there read "Lake
    // Monticello, SC has no researched profile and is not one of them" -- a false statement in the
    // prompt about the one source that knew better. A profile that says nothing about the fish is
    // a different fact from no profile at all, and it is the one the model needs.
    basis: `${s} across the ${across.length} lakes in the built-in table — `
         + `${lakeName} ${partial ? 'has no researched fish depth'
           : researched ? `has a researched profile, and it says nothing about ${s}`
           : 'has no researched profile'} `
         + `and is not one of them${researchNote}`,
    generic: true,
    source: 'table-union',
    ...researchedFields,
  }, researched, when);
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                     'September', 'October', 'November', 'December'];

/**
 * The months the oxygen casts were taken in, when NONE of them is the trip's month; else null.
 *
 * The one test behind change request 21, shared by every reader of the oxygen line so they cannot
 * disagree about it again. oxygenFloorFt() applied it to the lead cap on 2026-09-26, and two other
 * readers of the SAME July 2022 cast went on without it: clampToOxygen() still cut the fish band at
 * 19.7 ft, and researchIntel() still told the model "Anoxic below: 19.7 ft - nothing holds under
 * this". Ryan's 9/28 Wateree plan put both baits above 16.4 ft on the strength of it, the day after
 * his own sonar on that water put half the marks below 19.7 ft.
 *
 * Null when there is no date, no dated cast, or a cast from this month: then nothing changes.
 */
export function oxygenCastsOutOfSeason(profile, packFacts = null, when = null) {
  if (!when) return null;
  const d = when instanceof Date ? when : new Date(String(when).length <= 10 ? `${when}T12:00:00` : when);
  if (Number.isNaN(d.getTime())) return null;
  const months = oxygenFloorMonths(profile, packFacts);
  if (!months.length || months.includes(d.getMonth() + 1)) return null;
  return months.map((m) => MONTH_NAMES[m - 1]);
}

/**
 * NOTHING LIVES UNDER THE ANOXIC LAYER, SO DO NOT OFFER LEGS THERE.
 *
 * Ryan's call, 2026-08-07, asked directly: clamp the band to the anoxic depth. On a stratified
 * reservoir in late summer the water below the oxygen line is empty, and a band that reaches into
 * it spends candidate slots on legs no fish can be holding along.
 *
 * The clamp is stated, never silent — `basis` says it happened and `clampedByOxygenFt` carries
 * the number, so a 15-40 ft band showing up as 15-30 is explainable rather than mysterious.
 *
 * ONE CASE IS NOT CLAMPED: an anoxic depth at or above the top of the band. That is the profile
 * contradicting itself — it would leave no fishable water at all — and quietly returning an empty
 * or inverted band would be worse than saying so. The band stands and `oxygenConflict` is set.
 */
function clampToOxygen(result, researched, when = null) {
  const anoxic = Number(researched?.limnology?.oxygen?.anoxicBelowFt);
  if (!result || !Number.isFinite(anoxic) || anoxic <= 0) return result;
  const [lo, hi] = result.band;
  if (anoxic >= hi) return result;                       // band already sits in living water
  // A CAST FROM ANOTHER MONTH DOES NOT CUT THE BAND (change request 21, the reader it missed).
  // Said in `basis`, which the prompt carries, so the line is still in front of the model with its
  // date -- as where the oxygen was, not as a floor.
  const castMonths = oxygenCastsOutOfSeason(researched, null, when);
  if (castMonths) {
    return { ...result,
      basis: `${result.basis}; NOT clamped to the ${anoxic} ft anoxic line, which was measured in `
           + `${castMonths.join(' and ')}, not this month`,
      oxygenOutOfSeason: { anoxicBelowFt: anoxic, months: castMonths } };
  }
  if (anoxic <= lo) {
    return { ...result,
      oxygenConflict: `the profile puts anoxic water above ${lo} ft, which would leave nothing `
                    + 'fishable — band left alone, check the profile',
      anoxicBelowFt: anoxic };
  }
  return {
    ...result,
    band: [lo, anoxic],
    basis: `${result.basis}, clamped from ${hi} ft to the ${anoxic} ft anoxic line`,
    clampedByOxygenFt: anoxic,
  };
}

// ---------------------------------------------------------------------------------------------
// WEIGHTING THE WATER BY WHAT THE RESEARCH SAYS MATTERS HERE
//
// `selectCandidates` ranks legs by what they pass, using DEFAULT_WEIGHTS: hump 3, creek_mouth 3,
// point 2, ledge 2, cove 1 — the same on every lake, for every species, in every season. That
// table decides which legs are even OFFERED to the model, and it is a guess.
//
// The research profile answers exactly that question per lake and season. Wateree, summer,
// Striped Bass: "main lake points, creek mouths, lower lake basin". So boost the types the
// research named instead of pretending every lake is the same.
//
// A BOOST, NOT A REPLACEMENT. The research names a handful of structure kinds in prose; it is not
// a complete ranking, and zeroing everything it failed to mention would throw away a hump because
// an LLM wrote three bullet points instead of five.
//
// Phrases it cannot map are RETURNED, not dropped. "lower lake basin" and "current breaks" have
// no equivalent in the pipeline's `near[]` vocabulary, and that gap should be visible.
// ---------------------------------------------------------------------------------------------

/**
 * The lake's own researched answer, which beats anything hardcoded.
 *
 * `trollingIntelligence` is written by the research pipeline's fisheries agent and is shaped
 * `[species][season].preferredDepth` — the same field as the built-in table, but derived from
 * sources for THIS lake. Species keys come from an LLM, so they are matched loosely: "Striped
 * Bass", "striped bass" and "Striper" all have to find each other, or the profile silently does
 * nothing and we fall back to a table that does not know this lake.
 */
/**
 * Every key in a species table that a picker name could mean.
 *
 * Exact first. Then containment either way, which is what makes "Hybrid" find
 * "White Bass / Hybrid" and "Catfish" find all three catfish. Returns ALL matches, because
 * collapsing three catfish to one on alphabetical order would be picking a fish for him.
 */
export function matchSpeciesKeys(table, species) {
  if (!table || !species) return [];
  if (table[species]) return [species];
  const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
  const want = norm(species);
  if (!want) return [];
  return Object.keys(table).filter((k) => {
    const n = norm(k);
    return n === want || n.includes(want) || want.includes(n);
  });
}

export function researchedBand(profile, species, seasonKey) {
  const ti = profile && profile.trollingIntelligence;
  if (!ti || typeof ti !== 'object') return null;

  const hit = matchSpeciesKeys(ti, species)[0];
  if (!hit) return null;

  const node = (ti[hit] && ti[hit][seasonKey]) || null;
  const band = node && node.preferredDepth;
  const pair = Array.isArray(band) && band.length === 2 ? band.map(Number) : null;
  const [a, b] = pair || [NaN, NaN];
  // ── A SEASON WITH NO FISH DEPTH IS STILL A SEASON THE RESEARCH ANSWERED ─────────────────────
  //
  // Ryan, 2026-09-25, the Wateree plan the night before he fished it: legs three miles from
  // Clearwater Cove, a 9 ft dock line and a DD1 over 10 ft of water, for stripers. The profile's
  // fall entry was sourced -- "he is just letting the wind push the boat around on lower lake flats
  // which he knows hold fish in 19-22 feet of water" -- and says `holding: suspended` with
  // `waterDepthFt: [19, 22]`. It states the depth of the WATER and, honestly, no depth for the
  // fish, so `preferredDepth` is null. This function returned null on that, and the whole entry
  // went with it: the plan fell to the built-in table with holding unknown, matched the water to
  // the fish band as though stripers were on the bottom, and every deep run near the ramp failed
  // a 10-19.7 ft water test.
  //
  // It is the whitelist bug the note below describes, one level up: not a field dropped, the
  // season dropped for lacking one field. So a season that states holding or a water depth comes
  // back WITHOUT a band -- depthBandFor() takes the fish range from the table and these from here,
  // and says which came from where.
  if (!pair || !Number.isFinite(a) || !Number.isFinite(b) || b <= a) {
    if (!node) return null;
    const holding = normaliseHolding(node.holding);
    const waterDepthFt = pairOrNull(node.waterDepthFt);
    if (!holding && !waterDepthFt) return null;
    return {
      band: null,
      basis: `researched profile for this lake — ${hit}, ${seasonKey} (holding and water depth; `
           + `no fish depth stated)`,
      source: 'research',
      holding,
      waterDepthFt,
      sourceQuote: typeof node.sourceQuote === 'string' && node.sourceQuote.trim()
        ? node.sourceQuote.trim() : null,
      sourceNotes: sourceNotesOf(node),
      species: hit,
      season: seasonKey,
    };
  }

  return {
    band: [a, b],
    basis: `researched profile for this lake — ${hit}, ${seasonKey}`,
    generic: false,
    source: 'research',
    // ── THE THREE FIELDS THAT DECIDE WHICH WATER IS ELIGIBLE ──────────────────────────────
    //
    // `band` is where the FISH are. It is not the depth of the water, and every version of this
    // file before 2026-08-10 handed it downstream as though it were, which is how selectCandidates
    // came to compare a fish band against a contour's charted depth. See
    // claude/WHAT_SMARTPLAN_IS_2026-08-09.md, "fish depth is not water depth".
    //
    // `holding` is what makes the two separable: 'bottom' means the floor IS the target and the
    // water should match the band; 'suspended' means the fish are up in the column and any water
    // deeper than them will do, with no upper limit. The research pass populates it per lake and
    // per season, cited, which is the only reason this rule can be written at all.
    //
    // THIS IS ALSO WHERE THE WHITELIST BUG KEEPS COMING BACK. A normaliser that enumerates keys
    // is a whitelist whether or not it is written as one, and this function has silently dropped
    // every field but `preferredDepth` since it was written -- `holding` and `waterDepthFt` were
    // populated in the profile and simply never arrived. Anything added to the season node in
    // Worker/research/agents.js has to be named here too or it does not exist downstream.
    holding: normaliseHolding(node.holding),
    waterDepthFt: pairOrNull(node.waterDepthFt),
    // The sentence the numbers came from. Carried so a plan can say WHY it thinks the fish are at
    // 20 ft -- an uncited number and a sourced one look identical in JSON, and on Wateree the
    // striper 15-40 that turned out to be real and the bream 1-5 that turned out to be textbook
    // read exactly the same until the quote was there to check.
    sourceQuote: typeof node.sourceQuote === 'string' && node.sourceQuote.trim()
      ? node.sourceQuote.trim() : null,
    sourceNotes: sourceNotesOf(node),
    species: hit,
    season: seasonKey,
  };
}

/**
 * WHAT THE SOURCE SAID AROUND ITS NUMBER: when, where, and what time of day.
 *
 * The research pass writes `notes` beside every season, and for Murray's summer stripers it holds
 * exactly what the band lost on its way into the app: "In July and until late August, fish are
 * grouped in the lower lake, mostly Shull Island down... In the morning they move up ridges into
 * less than 20 ft. By day they are on the bottom in 50-70 ft... At night they suspend anywhere
 * from 20-85 ft". Ryan, 2026-09-26, asking what the app did with the band: *"all times of the day?
 * for the entire summer?... where at on the lake is that 50-70ft correct?"*. It did not know, and
 * this was sitting in the profile.
 *
 * Carried whole. The model and Ryan read it and nothing parses it, and a cut would be a length
 * picked here.
 */
function sourceNotesOf(node) {
  const n = node && typeof node.notes === 'string' ? node.notes.trim() : '';
  return n || null;
}

/**
 * `holding` as one of the four things it is allowed to be, or null.
 *
 * TOLERANT ON THE WAY IN, STRICT ON THE WAY OUT. The value is written by a language model, so it
 * arrives as 'Suspended', 'bottom-relating', 'on the bottom' and worse. Coercing those is right.
 * INVENTING one is not: anything unreadable becomes null, and null is a question for Ryan rather
 * than a default, because the two rules cut in opposite directions and guessing wrong either
 * deletes the deep water suspended fish live over or offers water no bottom fish is on.
 */
export function normaliseHolding(v) {
  const s = String(v == null ? '' : v).toLowerCase().trim();
  if (!s) return null;
  if (/\bboth\b|either|mixed|some.*bottom.*some.*suspend|varies/.test(s)) return 'both';
  if (/suspend|water column|off the bottom|pelagic|open water/.test(s)) return 'suspended';
  if (/bottom|benthic|on the floor|hugging/.test(s)) return 'bottom';
  return null;
}

/** A [min, max] pair of finite feet, or null. Same shape rule as `preferredDepth`. */
function pairOrNull(v) {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [a, b] = v.map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? [a, b] : null;
}

/** The 20% LiFePO4 reserve is not optional, so it comes off here and never reaches the model. */
export function usableAhFrom(motorField) {
  const m = String(motorField || '').match(/(\d+)\s*ah/i);
  return (m ? parseInt(m[1], 10) : 100) * 0.8;
}

// The lead a named structure gets over an unnamed one. Set to the top of the measured citation
// table, so ANY type the profile named for this species and season outranks ANY type it did not,
// while the measured counts still order things within each group. A multiplier would not do
// that: timber's base of 27 beats a doubled point at 22, so the profile naming points and not
// timber would still have handed back a timber leg.
export const RESEARCH_LEAD = 27;

const STRUCTURE_PHRASES = [
  [/creek\s*mouth|tributary mouth|feeder creek/i, ['creek_mouth']],
  [/\bpoint/i, ['point']],
  // NOT "basin". A "main lake basin" is the open middle of the lake, the opposite of a cove, and
  // reading it as one raised coves for Marion's summer stripers -- whose researched structures are
  // "thermocline; main lake basin; Rediversion Canal" -- by the full research lead. Ryan,
  // 2026-10-01, asked whether to stop: "Fix it". The chart has no open-water kind to lead instead,
  // so the phrase lands in `unmatched`, in the open, with the other cover the chart cannot see.
  [/\bcoves?\b|\bpockets?\b|\barms?\b/i, ['cove']],
  [/hump|offshore structure|sunken island|shoal|high spot/i, ['hump']],
  [/ledge|drop\s*-?\s*off|break\s*line|breakline|\bbluff/i, ['ledge']],
  [/timber|laydown|stump|brush|wood|treetop/i, ['timber', 'attractor']],
  [/attractor|fish habitat|reef ball|brush\s*pile/i, ['attractor', 'pile']],
  [/bridge|causeway|piling/i, ['bridge', 'pile']],
  [/\bdocks?\b|boat\s*house/i, ['dock_line', 'dock_cluster', 'dock']],
  // RIPRAP AND SEAWALL WERE THE BIGGEST THING IN `unmatched` AND NOW THEY LAND.
  //
  // The note below this table has recorded them since 2026-08-26: "rock and riprap (94 phrases)"
  // among the 645 structure phrases that mapped to nothing, because "leading them here would
  // raise a weight for a type nothing emits". The ENC seabed layer emits them now -- 253 armoured
  // segments on Charleston alone, deduped against everything Garmin charts -- so the 94 phrases
  // that have been counted and discarded for three weeks can finally lead the type they name.
  //
  // `pier` is deliberately NOT in this pattern: a profile saying "fish the docks" means private
  // docks, and a charted public pier is a different object in a different place.
  [/rip\s*-?\s*rap|riprap|sea\s*wall|seawall|bulkhead|jetty|jetties|breakwater|groyne|groin/i,
   ['armored']],
  [/\bflat|shallow|shoreline/i, ['shallow']],
];

// Relief is a property of the run, not a feature on it, so the phrases that describe the WATER
// rather than a thing in it map here instead. "river channel" is the second most-cited item in
// the whole table and has no `near[]` type at all — it is relief.
const RELIEF_PHRASES = [
  [/river channel|channel|current break|\bcut\b|old river/i, ['channel_edge']],
  [/\bflat/i, ['flat']],
  [/steep|bluff|wall/i, ['steep_bank']],
  [/break/i, ['break']],
];

/**
 * Weights for THIS species, THIS season, on THIS lake.
 *
 * TROLLING_RUNS_THE_LINE_WAS_ALWAYS_THERE_2026-08-06.md put the judgement here on purpose:
 * "Whether six stands of flooded timber beat nine humps depends on the species, the season and
 * where the forage is, and that judgement lives in the app's trollingIntelligence, not in a
 * pipeline script." A constant table in the app is that same mistake moved one file over, so the
 * constants are only the fallback for a lake nobody has researched.
 *
 * A LEAD, NOT A REPLACEMENT. The profile names a handful of structure kinds in prose; it is not a
 * complete ranking, and zeroing everything it failed to mention would throw away a timber stand
 * because an LLM wrote three bullet points instead of five.
 *
 * Phrases that map to nothing are RETURNED, not dropped, and the size of that pile is measured
 * rather than guessed: 3,036 structure phrases across 59 researched waters, 645 of them (21%)
 * still landing on no type as of 2026-08-26. What is left is not a regex problem — rock and
 * riprap (94 phrases), deep holes (66), weed and vegetation (53) and cypress (38) name real cover
 * that the CHARTPACK does not carry, so leading them here would raise a weight for a type nothing
 * emits. That gap stays in `unmatched`, in the open, where it can be counted.
 *
 * @param {object}   base           DEFAULT_WEIGHTS
 * @param {object}   baseRelief     DEFAULT_RELIEF_WEIGHTS
 * @param {string[]} structures     the researched `structures` list for this species and season
 */
export function structureWeights(base, baseRelief, structures) {
  const weights = { ...base };
  const reliefWeights = { ...baseRelief };
  const matched = new Set();
  const unmatched = [];

  for (const phrase of (structures || [])) {
    const text = String(phrase || '');
    if (!text.trim()) continue;
    let hit = false;

    for (const [re, types] of STRUCTURE_PHRASES) {
      if (!re.test(text)) continue;
      for (const t of types) {
        // Only lead something the ranker already scores. Inventing a weight for a type the
        // pipeline never emits would look like it worked and do nothing — riprap and cypress are
        // named by 132 phrases between them and are recorded in `unmatched` rather than faked.
        if (base[t] > 0) { weights[t] = base[t] + RESEARCH_LEAD; matched.add(t); hit = true; }
      }
    }
    for (const [re, kinds] of RELIEF_PHRASES) {
      if (!re.test(text)) continue;
      for (const k of kinds) {
        if (baseRelief[k] > 0) { reliefWeights[k] = baseRelief[k] + RESEARCH_LEAD; matched.add(`relief:${k}`); hit = true; }
      }
    }
    if (!hit) unmatched.push(text);
  }
  return { weights, reliefWeights, matched: [...matched].sort(), unmatched };
}

/**
 * What the research pipeline found about this water, as prose for the prompt.
 *
 * The pipeline stores far more than a depth band, and none of it was reaching v2. What is
 * selected here is what changes a day's fishing:
 *
 *   - THERMOCLINE AND OXYGEN. On a stratified reservoir in August these are not colour, they are
 *     the constraint: fish are squeezed between the thermocline and the anoxic layer, and a
 *     depth band that ignores them is describing water nothing can live in.
 *   - FORAGE. What they are eating and where it moves is the argument for a lure.
 *   - HABITAT the chartpack cannot see — timber fields, attractor counts, bottom composition.
 *   - CLARITY and DRAWDOWN, which move fish shallow or deep independently of season.
 *
 * Left out on purpose: regulations (checked separately and hard-blocking), source registries, and
 * anything the pipeline marks unverified. A field the research could not establish is absent
 * rather than empty — the model must not read a blank as a zero.
 */
/**
 * THE PACK BEATS THE PROFILE, and the argument that says so is optional so nothing breaks the day
 * it lands.
 *
 * Ryan, 2026-09-04: "contours can change each time Garmin updates them so anything derived from
 * the packs should be ran when a plan is ran". THE_PROFILE_BECAME_A_CACHE_AND_NOBODY_MOVED_THE_
 * READS_2026-09-01.md agrees and lists the fields: structuralElements, bottom composition,
 * attractors, max and average depth, surface acres -- all of it derivable from GeoJSON both
 * planners already fetch on every run. A number read out of a stored profile is a photograph of
 * whatever chart was current the day somebody clicked research; the same number derived from the
 * bytes in hand is today's chart, and it is free.
 *
 * `packFacts` is what packDerivedFacts() in lake-research-engine.js returns. When a caller passes
 * it, its habitat and identity win field by field; when a caller does not, this reads the profile
 * exactly as it always has, so the two planners can be moved over one at a time.
 */
/**
 * THE FISH THE REGISTRY ALREADY KNOWS ABOUT THIS WATER, asked for at plan time.
 *
 * Ryan, 2026-09-04: "now wire up the fish species to the other states for the refactor".
 *
 * South Carolina and Georgia publish species on their ramp feeds and the access index carries
 * them into the browser already -- see rampMeta() in js/data/access-index.js. North Carolina and
 * Tennessee publish none there: NC's are in registry/nc_species_by_lake.json and TN's are on the
 * TWRA lake pages in registry/agency_lake_facts.json, and until GET /species existed the only
 * reader of either was the research pipeline. So a water had a roster in a plan if somebody had
 * run research on it, and nothing if they had not.
 *
 * FAILURE IS SILENCE, NOT A DEAD PLAN. A water with no registry row, a Worker that cannot answer,
 * or a network that is not there all return null, and researchIntel() then prints exactly what
 * the stored profile has -- which is what it printed before this existed. An absent input must
 * not become a claim.
 *
 * @param {string} worker    CF_WORKER_URL
 * @param {string} lakeName  the display name, as the picker offers it
 * @param {string} [state]
 * @returns {Promise<?{predatorSpecies: string[], knownStockings: object[], sources: object[]}>}
 */
/**
 * WHAT THE REGISTRY ROW ALREADY ANSWERS ABOUT A WATER, with no fetch of any kind.
 *
 * `Lake type` is the one identity field researchIntel() prints, and it is `feature_type` on the
 * registry row -- lake, river or coastal -- which the browser has held since access-index.js
 * loaded. It was reaching the prompt out of a stored research profile instead, so 14 of the 80
 * mirrored profiles printed no lake type at all and the 275 waters with no profile printed none
 * ever.
 *
 * Item 2 of the research refactor, and the cheapest field on the list: a property read.
 *
 * MAX AND AVERAGE DEPTH BELONG HERE TOO AND ARE NOT HERE YET. They are computed by
 * deriveDepthStatistics() off `depth_areas.geojson`, which Pick Water downloads for its map and
 * Smart Plan does not download at all -- so a Smart Plan gets them only from a profile, and only
 * 3 of 80 profiles carry them. The file is 18.6 MB on Wateree, 175 MB on Murray and 255 MB on
 * Thurmond, so the answer is not for Smart Plan to fetch it: it is for the pipeline to stamp the
 * two numbers onto the registry row, which is one pass costing ~6 s on the biggest pack. Until
 * that runs, this returns what it has.
 *
 * @param {?object} rec  registryRecordFor(lakeName) — null is normal and answers nothing
 */
/**
 * DOES ANYTHING HERE SAY THIS WATER IS A RIVER? One spelling of one question.
 *
 * The same fact arrives from two places and neither planner has both: Smart Plan is handed the live
 * `waterState` off /conditions, and the Water tab holds the registry row synchronously and fetches
 * no conditions at all. `feature_type` and `featureType` are the same field in two casings -- the
 * registry writes the first and the Worker the second -- and the registry knows 57 rivers, 285 lakes
 * and 13 coastal zones.
 *
 * NOT `waterState.river`, WHICH IS A DETAILS OBJECT AND IS TRUTHY ON A LAKE. A Duke tailwater with
 * `generatingNow` carries one. Testing it would plan the Congaree over contour lanes on any
 * /conditions timeout and refuse to plan a tailwater reservoir at all -- see the drift READ FIRST in
 * 00_START_HERE.md, where that is the whole of the 615ff69 fix.
 *
 * Takes any number of carriers so a caller can offer whichever it has, and answers false when it has
 * none. Absence is not a claim that the water is a lake; it is the absence of a claim, and every
 * caller that needs certainty has a second signal -- Smart Plan looks for the pack's centreline.
 *
 * @param {...?object} carriers  a registry row, a waterState, anything with a feature type on it
 */
export function saysRiver(...carriers) {
  for (const c of carriers) {
    if (!c || typeof c !== 'object') continue;
    const t = c.feature_type ?? c.featureType;
    if (String(t ?? '').trim().toLowerCase() === 'river') return true;
  }
  return false;
}

export function registryIdentity(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const out = {};
  const type = rec.feature_type || rec.featureType;
  if (type) out.bodyType = String(type);
  // Present as soon as the pipeline stamps them; absent until then, and absent is not a claim.
  for (const [from, to] of [['max_depth_ft', 'maxDepthFt'], ['avg_depth_ft', 'averageDepthFt']]) {
    const v = Number(rec[from]);
    if (Number.isFinite(v) && v > 0) out[to] = v;
  }
  return Object.keys(out).length ? out : null;
}

export async function fetchRegistrySpecies(worker, lakeName, state = '', species = '', slug = '') {
  if (!worker || !lakeName) return null;
  try {
    const u = new URL(`${String(worker).replace(/\/+$/, '')}/species`);
    u.searchParams.set('lake', lakeName);
    if (state) u.searchParams.set('state', state);
    // THE ROW THE APP ALREADY BOUND THIS NAME TO. Both callers hold registryRecordFor()'s answer
    // and used to send only its `.state`, so the Worker re-resolved the name with a stricter
    // resolver and, for "Broad River, SC" and "French Broad River, TN", found nothing -- every
    // registry roster for those waters was skipped at plan time as well as in research.
    if (slug) u.searchParams.set('slug', slug);
    // The target species asks a second question of the same call: what it eats, statewide, from
    // the state's own guide. See speciesFoodHabits().
    if (species) u.searchParams.set('species', species);
    const r = await fetch(u.toString());
    if (!r.ok) return null;
    const d = await r.json();
    const forage = Array.isArray(d && d.primaryForage) ? d.primaryForage : [];
    const hasFood = !!(d && d.foodHabits && d.foodHabits.text);
    const measured = (d && d.speciesTraits && d.speciesTraits.scientific) ? d.speciesTraits : null;
    if (!d || ((!Array.isArray(d.predatorSpecies) || !d.predatorSpecies.length)
               && !forage.length && !hasFood && !measured)) {
      return null;
    }
    return { predatorSpecies: Array.isArray(d.predatorSpecies) ? d.predatorSpecies : [],
             knownStockings: Array.isArray(d.knownStockings) ? d.knownStockings : [],
             // The agency's own answer to what the predators eat -- 14 waters name it in a
             // sentence, and it was reaching nothing.
             primaryForage: forage,
             foodHabits: (d.foodHabits && d.foodHabits.text) ? d.foodHabits : null,
             // The measured half. See speciesMeasuredTraits() in Worker/research/deterministic.js.
             speciesTraits: measured,
             sources: Array.isArray(d.sources) ? d.sources : [] };
  } catch (e) {
    console.warn('[plan] registry species unavailable for', lakeName, e && e.message);
    return null;
  }
}

/**
 * What lakes of this depth usually do in this month -- or null, which is the common answer.
 *
 * NOT PART OF researchIntel(), AND THREE TESTS SAID SO. The first attempt printed this inside
 * that function's block, which is headed "Researched profile for this lake". plan-depth-band's
 * "omits what the research could not establish rather than emitting a blank" failed, and two
 * tests requiring an empty profile to return null failed with it. They are right: a national
 * table is not a research finding about this water, and a lake nobody has researched must not
 * read as researched because a table had a row for its depth class. So it travels as its own
 * named input and prints in its own section of the prompt, beside the coastal and river blocks.
 *
 * THE MEASUREMENT STANDS AND THIS NEVER RUNS BESIDE IT. A cast on this water -- from WQP, or
 * from the documents `document_limnology.json` carries -- answers the question, and a typical
 * value printed next to a measured one is an invitation to average them.
 *
 * Ryan, 2026-09-05: *"but that is backwards... you are saying i must go fish a lake to find out
 * information to fish a lake"*, and *"estimate is better than nothing for sure... as long as the
 * LLM doesn't take that as the depth the fish are at"*.
 */
export function thermoclineNormFor(profile, now = Date.now(), packFacts = null) {
  const lim = { ...((profile && profile.limnology) || {}),
                ...((packFacts && packFacts.limnology) || {}) };
  if (lim.thermocline && lim.thermocline.summerDepthFt) return null;
  const id = { ...((profile && profile.identity) || {}),
               ...((packFacts && packFacts.identity) || {}) };
  const norm = thermoclineNorm(id.maxDepthFt, new Date(now).getMonth() + 1);
  if (!norm) return null;
  // THE NORM BLOCK OPENED WITH "Nobody has published a vertical cast for it", WHICH IS FALSE ON
  // ANY WATER THAT HAS A REASON. Wateree's cast was published and refused; saying nobody took one
  // is a stronger claim than the evidence, printed two lines above the oxygen depths that came
  // out of that very cast. The reason travels so the block can defer to it.
  const note = lim.thermocline && typeof lim.thermocline.note === 'string'
    ? lim.thermocline.note.trim() : '';
  return note ? { ...norm, reason: note } : norm;
}

/**
 * THE DEEPEST WATER THAT STILL HAS OXYGEN IN IT, or null.
 *
 * One number, measured, and the only one the bait gate is allowed to stand on. Ryan, 2026-09-14,
 * after an hour of me quoting my own invented scoring tables back at him as if they were evidence:
 * "where do we get the information to build this the right way".
 *
 * THE ANOXIC DEPTH, NOT THE DEPLETION DEPTH, and the difference decides whether a working bait
 * gets deleted. Depletion is where oxygen STARTS going; there are still fish under it. Anoxic is
 * where there is none, and a bait that can only ever fish below that line is working dead water on
 * every pass. Since the only thing this number is allowed to do is ELIMINATE, it has to be the
 * deeper of the two -- eliminating on 16.4 ft would throw out a DD2 rated 16-20, which fishes.
 * Depletion stands in only when nobody resolved an anoxic depth.
 *
 * Null when nobody has cast this water -- and a null must NOT become a gate, because refusing a
 * box over an unmeasured lake is the app inventing a constraint, which is the whole thing it is
 * here to stop.
 *
 * Exported because the prompt and the planner must use the SAME number. Two readings of one field
 * is the defect this file has been fixing all month.
 */
/**
 * ── A RIVER DOES NOT STRATIFY, AND THE APP WAS DELETING BAITS BECAUSE IT THOUGHT ONE DID ────────
 *
 * Found by Ryan reading the Congaree's own prompt, 2026-09-17. The profile carried
 * `thermocline.summerDepthFt: 8`, `oxygen.anoxicBelowFt: 8` and `trophicStatus: 'eutrophic'` -- all
 * three lake objects, on moving water -- and the anoxic number is not decoration. It is the one
 * measured number `trollableBaits()` is allowed to stand on, and the Congaree prompt duly read:
 *
 *     WHAT EACH OF THESE COVERS, SHALLOWEST FIRST -- AND THE FLOOR IS 8 FT
 *     NOT AVAILABLE BEHIND THE BOAT, and why:
 *     - DD1 Crankbait (14-18ft): ... there is no oxygen below 8 ft -- every pass would be in dead water
 *     - DD2, DD3, DD4: the same
 *
 * FOUR CRANKBAITS DELETED FROM THE BOX because a stratification model ran on a river that was
 * moving 2,840 ft3/s that morning. A flowing channel is mixed top to bottom; there is no
 * hypolimnion for oxygen to be cut off in, which is why the derivation is named
 * `derived_from_do_profile` and why its premise is a stable column.
 *
 * AND THE WQP FETCH ALREADY KNEW: its own result carries `waterType: "river"`. The number was
 * derived anyway, off FIVE summer DO records whose deepest sample is 10.5 ft and whose SHALLOWEST
 * reads 0.1 mg/L -- on water whose surface DO was measured at 5.45 mg/L the same month. One of
 * those samples is not the main channel.
 *
 * THE GATE IS THE WATER TYPE, WHICH IS A FACT, NOT A THRESHOLD ON THE SUPPORT. "How many depth
 * records is enough" is a number nobody has measured and inventing one is the thing this project
 * keeps removing. Whether the column stratifies at all is answered by what the water IS.
 *
 * ONE RIVER CARRIES THIS TODAY and 56 more are about to be researched, so it is fixed before the
 * run rather than after it.
 */
function stratifies(profile, packFacts = null) {
  const id = { ...((profile && profile.identity) || {}),
               ...((packFacts && packFacts.identity) || {}) };
  return !saysRiver({ featureType: id.bodyType }, { featureType: id.archetype });
}

/**
 * THE MONTHS THE OXYGEN FLOOR WAS MEASURED IN, read off the note the pipeline wrote beside it.
 *
 * build_document_limnology.py records every cast behind the number in `oxygen.note` --
 * "EPA National Lakes Assessment 7/21/2022", or "the median of 6 summer casts: 25.0 ft EPA
 * National Eutrophication Survey 1973-09-22; ..." -- in one of those two date forms and no other.
 * Empty when the note carries no date, and then nothing below changes.
 */
export function oxygenFloorMonths(profile, packFacts = null) {
  const lim = { ...((profile && profile.limnology) || {}),
                ...((packFacts && packFacts.limnology) || {}) };
  const note = String((lim.oxygen && lim.oxygen.note) || '');
  const months = new Set();
  for (const m of note.matchAll(/\b\d{4}-(\d{2})-\d{2}\b/g)) months.add(Number(m[1]));
  for (const m of note.matchAll(/\b(\d{1,2})\/\d{1,2}\/\d{4}\b/g)) months.add(Number(m[1]));
  return [...months].filter((n) => n >= 1 && n <= 12).sort((a, b) => a - b);
}

export function oxygenFloorFt(profile, packFacts = null, when = null) {
  // NULL ON A RIVER, AND A NULL HERE IS THE RIGHT KIND OF ABSENCE -- the gate's own note says a
  // null "must NOT become a gate, because refusing a box over an unmeasured lake is the app
  // inventing a constraint". Refusing a box over a river it modelled as a lake is worse: an
  // invented constraint wearing a measurement's clothes.
  if (!stratifies(profile, packFacts)) return null;
  const lim = { ...((profile && profile.limnology) || {}),
                ...((packFacts && packFacts.limnology) || {}) };
  const an = Number(lim.oxygen && lim.oxygen.anoxicBelowFt);
  const dep = Number(lim.oxygen && lim.oxygen.depletionDepthFt);
  const floor = Number.isFinite(an) && an > 0 ? an : (Number.isFinite(dep) && dep > 0 ? dep : null);
  if (floor == null) return null;
  // A CAST IS EVIDENCE FOR ITS OWN MONTH (change request 21). Wateree's 19.7 ft is ONE EPA cast on
  // 2022-07-21, and on 2026-09-26 it capped every lead and struck baits from the box while Ryan's
  // own sonar put 48% of the targets below it, down to about 35 ft. A reservoir's oxygen line moves
  // through the season -- the mixed layer deepens as the surface cools toward turnover -- so a July
  // line says nothing about late September. Where the floor was measured and NONE of its casts is
  // from the trip's month, it is not a gate here: the prompt still carries it with its dates, and
  // the model and the sounder weigh it. Murray's six 1973 casts include September, so a September
  // trip there keeps its floor. An undated floor behaves as before.
  if (when) {
    const d = when instanceof Date ? when : new Date(`${when}T12:00:00`);
    const months = oxygenFloorMonths(profile, packFacts);
    if (months.length && !Number.isNaN(d.getTime()) && !months.includes(d.getMonth() + 1)) return null;
  }
  return floor;
}

export function researchIntel(profile, species, season, now = Date.now(), packFacts = null,
                              live = null) {
  if (!profile) return null;
  const out = [];
  const s = String(season || '').toLowerCase();
  // `Bottom: [object Object]` WAS REACHING THE MODEL.
  //
  // `bottomComposition` and `vegetation` are objects in the research schema -- `{sand: 'high'}` --
  // and this interpolated them straight into the line. An EMPTY object passed the guard too, so a
  // profile whose habitat agent found nothing still printed `Bottom: [object Object]`. Objects are
  // rendered as `key (value)` pairs now and an empty one is treated as no answer.
  const put = (label, v, unit = '') => {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return;
    let text;
    // AN ARRAY OF OBJECTS JOINED IS "[object Object]; [object Object]", AND THAT IS WHAT THE
    // PROMPT WAS BEING SENT.
    //
    // `put('Stockings', bio.knownStockings)` twelve lines below. Every saved profile stores that
    // field as objects -- coerceStockingsArray() at lake-research-engine.js:3526 turns the bare
    // strings into `{species}` on the way in, and the LLM schema in facts-util.js emits
    // `{species, agency, note}` directly. Array.join() then stringified each one. Measured
    // 2026-09-02: `Stockings: [object Object]; [object Object]`.
    //
    // It read correctly ONLY on the NC deterministic path, where uniqueResearchSpecies() returns
    // plain strings -- which is why it survived: the one water anybody checked was an NC water.
    //
    // Fixed for the CLASS, not the field. Any array element that is an object goes through the
    // same renderer a lone object already gets, and one that carries a `species` leads with the
    // fish rather than with the word "species".
    const one = (x) => {
      if (x === null || x === undefined) return '';
      if (typeof x !== 'object') return String(x);
      if (typeof x.species === 'string' && x.species.trim()) {
        const rest = Object.entries(x)
          .filter(([k, val]) => k !== 'species' && k !== 'note' && val !== null
                             && val !== undefined && val !== '' && val !== false)
          .map(([k, val]) => (val === true ? k : `${k} ${val}`));
        const n = typeof x.note === 'string' ? x.note : '';
        return x.species.trim()
             + (rest.length ? ` (${rest.join(', ')})` : '')
             + (n ? ` — ${n}` : '');
      }
      return Object.entries(x)
        .filter(([k, val]) => k !== 'note' && val !== null && val !== undefined && val !== '')
        .map(([k, val]) => (val === true ? k : `${k} (${val})`)).join(', ');
    };
    if (Array.isArray(v)) text = v.map(one).filter(Boolean).join('; ');
    else if (typeof v === 'object') {
      const parts = Object.entries(v)
        .filter(([k, val]) => k !== 'note' && val !== null && val !== undefined && val !== '')
        .map(([k, val]) => (val === true ? k : `${k} (${val})`));
      const note = typeof v.note === 'string' ? v.note : '';
      if (!parts.length && !note) return;
      text = parts.join(', ') + (note ? `${parts.length ? ' — ' : ''}${note}` : '');
    } else text = v;
    out.push(`${label}: ${text}${unit}`);
  };

  // Field by field, not block by block: a pack that yields a max depth but no average must not
  // delete an average the profile still carries, and a pack with no structure layer at all must
  // not blank a profile that has one.
  const packHab = (packFacts && packFacts.habitat) || {};
  const packId = (packFacts && packFacts.identity) || {};
  const id = { ...(profile.identity || {}), ...packId };
  // THE OPERATOR'S CURVE BEATS THE PROFILE'S COPY OF IT. Same rule as `identity`: this is a
  // measurement of what the operator INTENDS this year, read off the live conditions call, and a
  // profile's copy is whatever was read the day somebody ran research. `seasonalDrawdownFt` is
  // the field that carries it -- see the `pool` block in fetchWaterState() for why it is no
  // longer a Duke-only fact.
  const lim = { ...(profile.limnology || {}), ...((packFacts && packFacts.limnology) || {}) };
  // THE REGISTRY'S SPECIES BEAT THE PROFILE'S, AND UNION WITH THEM.
  //
  // Same door and same rule as the pack facts above: a fact the app can answer at plan time is
  // not the profile's to remember. The species roster is four registry files keyed by this
  // water's slug -- NC's own file, the agency's lake page, the rule floor and the advisory floor
  // -- and the browser gets them from GET /species. See registrySpeciesFor() in
  // Worker/research/deterministic.js.
  //
  // UNION, NOT REPLACE, and that is the difference from `identity` and `habitat`. Those are
  // measurements and the newer one wins outright. A species roster is a claim about presence,
  // and two agencies naming different fish in one water is two facts -- the same rule the
  // deterministic pass applies between its own four sources. So a profile that carries a fish
  // the registry has not heard of keeps it.
  //
  // It is what lets a water with no research profile at all still tell a plan what swims in it,
  // which is item 2 of the research refactor.
  const packBio = (packFacts && packFacts.biology) || {};
  // A BARE STRING IS A LIST OF ONE, and stored profiles hold both shapes. The first cut of this
  // took `Array.isArray(x) ? x : []`, which silently deleted `primaryForage: 'Blueback herring'`
  // -- a real profile shape, and the one plan-depth-band.test.js pins. Losing a field while
  // merging it in is worse than not merging it.
  const asList = (v) => (Array.isArray(v) ? v
    : (v === null || v === undefined || v === '' ? [] : [v]));
  const unionSpecies = (a, b) => {
    const out = [], seen = new Set();
    for (const x of [...asList(a), ...asList(b)]) {
      const name = typeof x === 'string' ? x : (x && x.species);
      const key = String(name || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(x);
    }
    return out;
  };
  const bio = {
    ...(profile.biology || {}),
    ...packBio,
    predatorSpecies: unionSpecies((profile.biology || {}).predatorSpecies, packBio.predatorSpecies),
    knownStockings: unionSpecies((profile.biology || {}).knownStockings, packBio.knownStockings),
    // Same union and the same reason: two agencies naming different bait in one water is two
    // facts. A profile that carries a forage species the agency page does not mention keeps it.
    primaryForage: unionSpecies((profile.biology || {}).primaryForage, packBio.primaryForage),
  };
  // ── A GROUP TERM IS A RULE, NOT A FISH ───────────────────────────────────────────────────────
  //
  // The Congaree's roster reached the prompt as "Largemouth Bass; Bluegill; ...; Channel Catfish;
  // Blue Catfish; Flathead Catfish; Striped Bass; White Bass / Hybrid; CATFISH; Bowfin; ...". That
  // last one is the regulations digest's `Catfish (all species)` -- a rule written in group terms,
  // which the roster builders read as a species. Counted across all 78 profiles: 28 of them, and
  // `Catfish` x14 and `Crappie` x10 are most of it.
  //
  // THE RULE IS READ OFF THE LIST ITSELF, NOT OFF A TABLE OF GROUP NAMES. An entry is a group term
  // when it is ONE WORD and some other entry in the SAME list ends with it -- "Catfish" beside
  // "Channel Catfish", "Crappie" beside "Black Crappie". Nothing is hand-written and it grows with
  // the roster.
  //
  // THE ONE-WORD CLAUSE IS WHAT MAKES IT SAFE, and it was found by running the rule without it.
  // "Striped Bass" is a suffix of "Hybrid Striped Bass" on four waters and they are DIFFERENT FISH;
  // a bare suffix test would have deleted the striper from four rosters. Measured: one word catches
  // 28 and keeps all four stripers.
  const dropGroupTerms = (list) => {
    const rows = asList(list);
    const names = rows.map((x) => String(typeof x === 'string' ? x : (x && x.species) || '')
                                  .trim().toLowerCase());
    return rows.filter((_, i) => {
      const a = names[i];
      if (!a || a.includes(' ')) return true;
      return !names.some((b, j) => j !== i && b.endsWith(` ${a}`));
    });
  };

  const hab = {
    ...(profile.habitat || {}),
    ...packHab,
    structuralElements: {
      ...((profile.habitat || {}).structuralElements || {}),
      ...(packHab.structuralElements || {}),
    },
  };

  // `Water type`, NOT `Lake type`. It printed "Lake type: river" on the Congaree. The field is
  // `feature_type` off the registry row and its three values are lake, river and coastal, so the
  // label was wrong on two of the three the day it was written.
  put('Water type', id.archetype || id.bodyType);
  put('Max depth', id.maxDepthFt, ' ft');
  // This said "at least 29.4 ft" whenever the profile carried `averageDepthIsLowerBound`, which
  // existed because `be` was read as a band with no ceiling. It is not one -- it straddles a
  // 256 dm page line, so its ceiling byte reads 0. Every polygon has both ends, the mean is a
  // mean, and the hedge is gone with the flag. See the depth grammar in 00_START_HERE.md.
  put('Average depth', id.averageDepthFt, ' ft');

  // The two that decide where the fish can physically be.
  //
  // `thermocline.strength` used to be appended here in parentheses. It was a qualitative word
  // from the limnology agent, and the only branch that could ever have derived it honestly is
  // the temperature-gradient fallback -- the higher-confidence DO-profile branch computes no
  // gradient at all. One adjective, available only on the weaker of two paths, is not worth a
  // derivation, so it is gone rather than guessed.
  //
  // A BOUNDARY IS NOT A TARGET, AND THE LINE BELOW THIS ONE HAS ALWAYS SAID SO WHILE THIS ONE
  // DID NOT. Ryan, 2026-09-05, on being shown a thermocline estimate: *"as long as the LLM
  // doesn't take that as the depth the fish are at."*
  //
  // This printed `Thermocline in summer: 24 ft` -- a bare number sitting between `Max depth` and
  // `Anoxic below`, both of which are depths that mean something on their own, and the anoxic
  // one spells out what it means in plain words. With no such clause the only reading available
  // to a model is that the number is a depth worth fishing, and the same day the document reader
  // shipped this line started carrying a thermocline on thirteen more waters.
  //
  // It is not a target. It is where the column stops mixing, and what it tells a plan is that
  // the water under it is cut off from the surface and losing oxygen as the season runs.
  // `clampToOxygen()` is what acts on that, against the anoxic depth. Bait stacking near the
  // boundary is a real thing; a lure set at exactly the number is not what it implies.
  //
  // ── AND NONE OF THE THREE IS PRINTED ON A RIVER ───────────────────────────────────────────────
  //
  // See stratifies() above for what the Congaree's copy of these did to the tackle box. SAID, NOT
  // SILENTLY DROPPED: a missing line reads the same as "nobody measured", and the reason a river
  // has no thermocline is a fact about rivers that a plan can use.
  const columnStratifies = stratifies(profile, packFacts);
  if (!columnStratifies) {
    out.push('Thermocline / oxygen floor: NOT APPLICABLE — this is moving water. A flowing channel '
           + 'mixes top to bottom, so there is no thermocline, no layer cut off from the surface '
           + 'and no depth below which nothing holds. Any bait that clears the bottom is fishing '
           + 'live water. Trophic status is a standing-water measure and is left out for the same '
           + 'reason.');
  }
  if (columnStratifies && lim.thermocline?.summerDepthFt) {
    out.push(`Thermocline in summer: ${lim.thermocline.summerDepthFt} ft — the depth the water `
           + 'column stops mixing, NOT a depth to fish. Water below it is cut off from the '
           + 'surface and loses oxygen as summer runs; the fishable band is above it.');
  }
  // A REFUSAL IS AN ANSWER AND HAS TO REACH THE PROMPT, NOT JUST THE PROFILE.
  //
  // The block above prints only when a depth exists, so until 2026-09-14 `thermocline.note` was
  // written to 27 profiles and read by nothing. The three situations it distinguishes are not the
  // same and the norm block flattens them into one sentence:
  //
  //   Moultrie   5,227 WQP records, every one a surface grab -- nothing to parse, ever
  //   Wateree    a cast EXISTS (EPA NLA 7/21/2022) and was held because the series prints no
  //              station bottom, so there is no way to ask whether it stands for the water
  //   others     no monitoring at depth at all
  //
  // "We asked and the data cannot answer" and "nobody has asked" are different claims, and one of
  // the two readers of this prompt is a language model that will fill a bare null from its own
  // recall. Wateree carried a fabricated 27 ft for months in exactly that shape.
  else if (columnStratifies && lim.thermocline?.note) {
    out.push(`Thermocline: NOT established for this water — ${lim.thermocline.note}`);
  }
  // A CAST FROM ANOTHER MONTH IS WHERE THE LINE WAS, NOT WHERE IT IS (change request 21). This
  // line said "nothing holds under this" whatever the month, and on 2026-09-28 the model kept both
  // of Ryan's Wateree baits above 16.4 ft because of a July 2022 cast. Said here, beside the
  // numbers, and not only in the squeeze block below, which prints only on a hot-water day.
  const castMonths = oxygenCastsOutOfSeason(profile, packFacts, live && live.when);
  if (columnStratifies) {
    put('Anoxic below', lim.oxygen?.anoxicBelowFt, castMonths
      ? ` ft when it was measured (${castMonths.join(' and ')}, not this month)`
      : ' ft — nothing holds under this in late summer');
    put('Oxygen depletion begins', lim.oxygen?.depletionDepthFt, castMonths
      ? ` ft when it was measured` : ' ft');
  }
  // WHERE THE OXYGEN NUMBERS CAME FROM. Wateree's read "measured vertical profile, EPA National
  // Lakes Assessment 7/21/2022" -- a measured, dated number is a different claim from a modelled
  // one, and the two lines above carried no provenance at all.
  if (columnStratifies && lim.oxygen?.note
      && (lim.oxygen?.anoxicBelowFt != null || lim.oxygen?.depletionDepthFt != null)) {
    out.push(`  those oxygen depths: ${lim.oxygen.note}`);
    if (castMonths) {
      out.push('  NONE OF THOSE CASTS IS FROM THIS MONTH. The oxygen line moves through the season, '
        + 'so those depths are where it was then, not where it is today. They are not a floor: put '
        + 'the baits where the fish are, and let the sounder say where that is.');
    }
  }
  if (columnStratifies) put('Trophic status', lim.trophicStatus);
  put('Typical clarity', lim.waterClarity?.typical);
  put('Secchi', lim.waterClarity?.secchiFt, ' ft');
  put('Seasonal drawdown', lim.seasonalDrawdownFt, ' ft');
  // `Flow: <prose>` STOOD HERE AND IS GONE. It was a stored sentence about how the water
  // generally moves, printed a few lines above a live gauge section that already carries today's
  // discharge, how it compares to normal, the median for the date, the gauge name, and a
  // paragraph telling the model whether this is a river or an impoundment reading. A remembered
  // generality standing next to a measured number can only agree with it or contradict it.

  // Ryan's call, 2026-08-07: what else is in the lake is an argument about lure and
  // presentation, so the species list and the forage base stay.
  //
  // "OTHER" MEANS OTHER, AND IT DID NOT. The Congaree's line opened `Other predators here:
  // Largemouth Bass; Bluegill; ...` on a day planned FOR largemouth bass -- the label promises the
  // fish beside the target and the list led with the target itself. The roster is a presence claim
  // and the target's presence is the premise of the whole plan, so it is not news here.
  const targetKey = String(species || '').trim().toLowerCase();
  const others = dropGroupTerms(bio.predatorSpecies)
    .filter((x) => String(typeof x === 'string' ? x : (x && x.species) || '')
                     .trim().toLowerCase() !== targetKey);
  put('Other predators here', others);
  put('Primary forage', dropGroupTerms(bio.primaryForage));
  // WHAT THE TARGET EATS, AND IT IS NOT A FACT ABOUT THIS WATER. The label carries the state and
  // the agency because species_traits.json's own note says "Per-SPECIES and statewide, not
  // per-water" -- and a sentence about what stripers eat in South Carolina read as a sentence
  // about this reservoir is exactly the confusion the evidence rows exist to prevent.
  if (bio.foodHabits && bio.foodHabits.text) {
    const f = bio.foodHabits;
    const who = [f.agency, f.state].filter(Boolean).join(' ');
    put(`What ${f.species || species || 'the target'} eat`
        + `${who ? ` (${who}, statewide — not measured on this water)` : ''}`, f.text);
  }

  // WHAT IS MEASURED ABOUT THE FISH, beside what an agency wrote about it.
  //
  // 802 species were pulled from FishBase on 2026-09-04 and nothing opened the file. The one
  // thing in this codebase deciding what is forage and what is a target was NON_GAME_SPECIES in
  // facts-util.js -- about sixty names typed by hand, whose own comments record every time it was
  // wrong: hickory shad missing while American shad was in it, `MULLET (STRIPED AND WHITE)`,
  // `Other Species`, `Black Bass Spp.`
  //
  // Trophic level draws that line as a number from diet studies -- Largemouth Bass 3.8 ± 0.4,
  // Threadfin Shad 2.8 ± 0.1 -- and it comes with three more things the plan has never been told
  // and cannot infer: how big the fish actually gets, WHICH PART OF THE COLUMN it lives in, and
  // the temperature range it is recorded in. The water column reads directly against the
  // thermocline line above it, and the temperature range against the surface temperature.
  //
  // GLOBAL, AND SAID SO. The food-habits line above is statewide and labelled; this is a fact
  // about the species anywhere, which is a weaker claim still, so it carries the stronger caveat.
  if (bio.speciesTraits && bio.speciesTraits.scientific) {
    const t = bio.speciesTraits;
    const bits = [];
    if (t.trophicLevel != null) {
      bits.push(`trophic level ${t.trophicLevel}${t.trophicSe != null ? ` ± ${t.trophicSe}` : ''}`
              + ` (${t.trophicLevel >= 3.5 ? 'eats fish' : t.trophicLevel >= 3.0
                  ? 'mixed — invertebrates and small fish' : 'plankton and invertebrates'})`);
    }
    if (t.waterColumn) bits.push(`lives ${t.waterColumn}`);
    if (t.maxLengthCm != null) {
      const inch = (cm) => Math.round(cm / 2.54);
      bits.push(`reaches ${inch(t.maxLengthCm)} in`
              + (t.commonLengthCm != null ? `, commonly ${inch(t.commonLengthCm)} in` : ''));
    }
    if (t.tempMinC != null && t.tempMaxC != null) {
      const f2 = (c) => Math.round((c * 9) / 5 + 32);
      bits.push(`recorded in ${f2(t.tempMinC)}–${f2(t.tempMaxC)}°F water`);
    }
    if (bits.length) {
      put(`${t.species} measured (FishBase, ${t.scientific} — the species anywhere, `
        + 'NOT this water)', bits.join('; '));
    }
  }
  // ── SQUEEZED FROM BOTH ENDS ────────────────────────────────────────────────────────────────
  //
  // 2026-09-14, Wateree. The prompt carried the oxygen floor AND the species' measured temperature
  // range and the model used only the floor: it put three of six rods at 0-5 ft and called them
  // striper presentations, on a day the surface read 84.9 F against a fish recorded to 77 F. Both
  // numbers were in the prompt. Nothing told it to intersect them, so it did not.
  //
  // EVERY NUMBER HERE IS MEASURED. The surface temperature is the live gauge, the range is
  // FishBase's recorded range for this species, and the oxygen depths came off a vertical cast.
  // Nothing is a threshold somebody picked.
  //
  // AND THE ANOXIA IS THE EVIDENCE FOR THE INFERENCE. A mixed column stays oxygenated to the
  // bottom, so measured anoxia means this water is stratified, which means temperature falls with
  // depth -- and therefore the deepest oxygenated water is the coolest oxygenated water. That is
  // derived from the two measurements, not assumed about reservoirs in general.
  //
  // WHAT IT REFUSES TO SAY is where the two meet. That needs a vertical TEMPERATURE profile and
  // this water has none -- it is the same hole the thermocline block already declares. Naming a
  // depth here would be the fabrication this whole file exists to prevent.
  const _sq = (() => {
    const tF = Number(live && live.tempF);
    const t = bio.speciesTraits;
    const maxC = Number(t && t.tempMaxC);
    if (!Number.isFinite(tF) || !Number.isFinite(maxC)) return null;
    const ceilF = Math.round((maxC * 9) / 5 + 32);
    if (tF <= ceilF) return null;                       // no thermal squeeze today: say nothing
    // NULL IS NOT 0 FT. Number(null) is 0, so a profile that says "no oxygen depth" -- Lake
    // Moultrie's, whose note is "surface/grab samples only -- no vertical depth profiles" -- read
    // here as a measured floor at the surface. On 2026-10-02 the prompt told the model "Oxygen
    // begins depleting below 0 ft, measured" and "Put the spread within a few feet of 0 ft", and it
    // put all six rods at 2-8 ft over 39-48 ft of water. Ryan: "absolute garbage". oxygenFloorFt()
    // and clampToOxygen() already take only a depth above 0; this block now takes the same.
    const ft = (v) => (v != null && Number(v) > 0 ? Number(v) : NaN);
    const dep = ft(lim.oxygen?.depletionDepthFt);
    const anox = ft(lim.oxygen?.anoxicBelowFt);
    const floor = Number.isFinite(dep) ? dep : anox;
    if (!Number.isFinite(floor)) return null;
    const src = live.tempFrom === 'tailwater'
      ? ' (TAILWATER gauge below the dam, not the lake itself)'
      : live.tempFrom === 'upstream' ? ' (an upstream gauge, not the lake itself)'
      : live.tempFrom === 'typed' ? ' (typed in by the angler; no thermometer on the lake itself)' : '';
    const lines = [
      `SQUEEZED FROM BOTH ENDS TODAY: the water reads ${tF}\u00b0F${src} and ${t.species} are `
      + `recorded in ${Math.round((Number(t.tempMinC) * 9) / 5 + 32)}\u2013${ceilF}\u00b0F water, so the top of the `
      + 'column is warmer than the range this species is recorded in. Oxygen begins depleting '
      + `below ${floor} ft${Number.isFinite(anox) && anox !== floor ? ` and there is none below ${anox} ft` : ''}, measured`
      // WHEN, because the line moves through a season (change request 21). The pipeline's note
      // carries the casts and their dates; a cast from another month is said to be one.
      + `${lim.oxygen && lim.oxygen.note ? ` (${String(lim.oxygen.note).slice(0, 300)})` : ''}.`
      + (() => {
        const months = oxygenFloorMonths(profile, packFacts);
        const d = live && live.when ? new Date(live.when) : null;
        if (!months.length || !d || Number.isNaN(d.getTime()) || months.includes(d.getMonth() + 1)) return '';
        return ' NONE OF THOSE CASTS IS FROM THIS MONTH. The oxygen line moves through the season, '
          + 'so this is where it was, not where it is today: work toward it, read the sounder for '
          + 'where the fish and the bait actually are, and do not treat it as a floor.';
      })(),
      '  Those two together are the day\'s constraint. The measured anoxia is itself the evidence '
      + 'that this column is stratified \u2014 a mixed column stays oxygenated to the bottom \u2014 so '
      + 'temperature falls with depth here, and THE DEEPEST OXYGENATED WATER IS THE COOLEST '
      + 'OXYGENATED WATER.',
      // "IT SITS JUST ABOVE 16.4 FT" WAS READ AS "ANYWHERE SHALLOWER", AND THAT IS THE BUG.
      //
      // Lake Wateree, 2026-09-14: the model answered this block with a six-rod bag whose DEEPEST
      // bait ran 10-15 ft and was a cast rod, and trolled 2-5 ft and 6-12 ft over legs in 36-49 ft
      // of water. Ryan: "why would i be fishing shallow for stripers". He is right, and so are the
      // guides -- Carolina Sportsman on Wateree in summer: the thermocline "usually sets up in the
      // 16-foot depth range", and a guide who trolls "the 12- to 22-foot range" for these fish.
      //
      // The old sentence named a CEILING and nothing named a floor, so every depth under it looked
      // equally good and the model took the middle of the warm water. The band is the answer: the
      // few feet immediately above the oxygen line, not the top of the column.
      `  SO THE WATER TO WORK IS THE BAND JUST ABOVE ${floor} FT — come DOWN to it. `
      + `"Above ${floor} ft" is not an instruction to fish shallow: a bait at half that depth is `
      + `in the warmest water of the day, which is the end of the squeeze this block opened with. `
      + `Put the spread within a few feet of ${floor} ft and say so, unless the light or something `
      + 'measured says otherwise.',
      '  WHERE THE TWO MEET IS NOT KNOWN and must not be stated: that needs a vertical temperature '
      + 'profile and none has been published for this water. What does follow is that a '
      + 'presentation worked at the surface is in the warmest water of the day, and one worked '
      + `below ${Number.isFinite(anox) ? anox : floor} ft is in water with no oxygen in it.`,
    ];
    return lines.join('\n');
  })();
  if (_sq) out.push(_sq);
  put('Secondary forage', dropGroupTerms(bio.secondaryForage));
  put('Stockings', bio.knownStockings);
  // FOUR LINES STOOD HERE AND WENT WITH THE BIOLOGY AGENT, 2026-09-01.
  //
  //   How abundant the target is   speciesAbundance
  //   Baitfish movement            baitfishMovement
  //   Forage location              forageSpatial
  //   Spawn timing                 spawnTiming
  //
  // All four were lake-wide prose an agent read out of a document, and all four are answered
  // better a few lines below by trollingIntelligence, which says it per species and per season:
  // `forage here, this season` beside a researched depth band is a thing a plan can act on, and
  // "baitfish move into the creeks in fall" is not. Ryan: "if the agent is just searching a
  // document for a quote on what that species does in that lake during that time of year is it
  // really needed... it all depends on what is fed to smartplan."
  //
  // `knownStockings` survives them because it is deterministic where it exists -- NC WRC
  // publishes `stocked` as its own flag and deterministic.js reads it.

  // THE CHART KNEW ALL OF THIS AND THE PROMPT WAS BEING TOLD THE MODEL'S VERSION.
  //
  // deriveGeospatialStructureFacts() fetches the pack's water_features.geojson and pois.geojson
  // on every research run and writes habitat.structuralElements: named creek mouths, charted
  // points and coves, and a count of every structure POI type Garmin surveyed -- Flooded Timber,
  // Shallow Area, Hazard, Attractor, Pile, Bridge. lake-intel.js renders it. THIS FUNCTION NEVER
  // READ IT, and instead printed `Standing timber` and `Named creek mouths` off the habitat
  // agent, which was answering from documents and recollection.
  //
  // Counted 2026-09-01 across the 343 packs the app offers: 1,352 creek mouths, every single one
  // of them carrying a name, and 1,469 Flooded Timber POIs in the first 150 packs alone. On
  // Wateree that is 11 named creek mouths -- Dutchmans, Cedar, White Oak, Fox, Stillhouse Branch
  // -- against an agent sentence.
  //
  // Points, coves and creek mouths are also the structure the PLAN cannot otherwise see:
  // trolling runs are fitted to structure.geojson, which holds ledges, holes and humps only.
  const struct = hab.structuralElements || {};
  put('Named creek mouths', struct.creekMouths);
  put('Charted points', struct.points);
  put('Charted coves', struct.coves);
  put('Charted structure POIs', struct.chartedStructurePois);
  put('Fish attractors', hab.artificialHabitatDetails?.attractorCount);
  put('Attractor types', hab.artificialHabitatDetails?.attractorTypes);
  // BOTTOM IS CHARTED WHERE IT IS CHARTED, AND BLANK WHERE IT IS NOT.
  //
  // `garmin_6_0` is Garmin's nature-of-the-seabed class and bottomCompositionFromPois() decodes
  // it. It is a marine attribute: 98% of the 4,074 records on disk sit on coastal zone packs, and
  // inland it is 97 records on 11 waters, mostly tidal rivers. So this line appears on the coast
  // and on the Cooper, and does not appear on Wateree.
  //
  // Vegetation has no line at all. Ryan, 2026-09-01, after the counting came back: "for the lakes
  // and rivers just park those empty... i don't think a web fetch is going to get accurate data...
  // that is one of those things i will just have to learn on the water." The 60 `Wd` marks in the
  // whole pack set are sounding notes, not a grass map, and the only thing that maps a submerged
  // grass edge is sonar over water somebody has already run.
  put('Bottom', hab.bottomComposition);

  // The fisheries agent's own words for this species and season, beyond the depth band.
  const band = researchedBand(profile, species, s);
  const ti = profile.trollingIntelligence;
  if (ti && band) {
    const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
    const key = Object.keys(ti).find((k) => norm(k).includes(norm(species)) || norm(species).includes(norm(k)));
    const node = key && ti[key] && ti[key][s];
    if (node) {
      // FIELD NAMES CHECKED AGAINST A REAL PROFILE, 2026-08-07 — Lake Wateree, Striped Bass.
      // The pipeline writes `structures`, `forage` and `recommendedPresentations`. My first
      // guesses were `preferredStructure` and `preferredPresentation`, which matched nothing, so
      // the richest part of the profile silently produced an empty line. The alternates are kept
      // because older profiles may predate the current agent, but the real names come first.
      // A season the research answered without a fish depth (see researchedBand) prints what it
      // DID state -- how they hold and over what water -- rather than a range it does not have.
      out.push(band.band
        ? `Researched for ${key}, ${s}: ${band.band[0]}-${band.band[1]} ft`
        : `Researched for ${key}, ${s}: ${band.holding || 'holding not stated'}`
          + (band.waterDepthFt ? `, over ${band.waterDepthFt[0]}-${band.waterDepthFt[1]} ft of water` : '')
          + ' (no fish depth stated)');
      put('  structures', node.structures || node.preferredStructure || node.structure);
      put('  forage here, this season', node.forage);
      put('  presentations', node.recommendedPresentations || node.preferredPresentation || node.presentation);
      put('  notes', node.notes);
    }
  }

  let summary = profile.summary?.text || (typeof profile.summary === 'string' ? profile.summary : null);
  // AND A STORED SUMMARY MUST NOT CONTRADICT THE LINE FOUR ABOVE IT.
  //
  // The summary is a sentence this app wrote at research time, and on the Congaree it ends
  // "Available limnology data indicate Secchi clarity around 4.5 ft; summer thermocline near 8 ft."
  // The producer no longer derives a thermocline on moving water -- see
  // dropFieldsThisWaterCannotHave() -- but the 78 stored summaries keep theirs until each water is
  // next researched, and a prompt that says NOT APPLICABLE and then quotes a depth three lines
  // later has told the model nothing.
  //
  // SENTENCE-LEVEL, NOT A REGEX OVER PROSE. On a river a sentence asserting a thermocline is wrong
  // whoever wrote it, so the test is the claim and not the template, and nothing else in the
  // summary is touched.
  if (summary && !columnStratifies) {
    const kept = String(summary).split(/(?<=\.)\s+/).filter((x) => !/thermocline/i.test(x));
    summary = kept.join(' ').trim() || null;
  }
  if (summary) out.push(`Summary: ${String(summary).slice(0, 1200)}`);

  if (!out.length) return null;
  // ── NO "NOT YET VERIFIED — WEIGH ACCORDINGLY" ────────────────────────────────────────────────
  //
  // This opened every Congaree prompt, and what it meant was `metadata.status !== 'verified'` --
  // whether Ryan had clicked a button in the research tab. It was telling the model to discount a
  // profile on the strength of a click that nobody is going to make: the tab is being replaced by a
  // prompt viewer and, in his words, "once we remove the research tab... there won't be a way to
  // verify them or mark them verified".
  //
  // The thing that was going to replace it -- the confidence score -- turned out to be a source
  // COUNT that reached nothing and was deleted the same day. So the honest header is what the
  // profile IS and when it was taken, which `ageSentence()` already says. A plan that discounts its
  // own research because of a missing click plans off general knowledge instead, which is the
  // failure this whole block exists to prevent.
  return `Researched profile for this water${ageSentence(profile, now)}:\n`
       + out.map((l) => `- ${l}`).join('\n');
}

/**
 * THE DEPTH BAND, AS THE PROMPT HAS TO RECEIVE IT.
 *
 * Ryan, 2026-08-30, on a Pick Water day: "if the water is only 20 feet how is the target 20-25ft
 * ... this thing still has no understanding of suspended fish."
 *
 * Smart Plan built this object inline and it is the single most carefully written thing in that
 * file -- four branches that spell out, in words, what `holding` MEANS for the day. Pick Water
 * sent `{ ft, holding, meaning }`: the bare word "suspended" and no instruction attached to it.
 * Same class as `intel`, `hazards` and `snapEligible` earlier the same day, and the one with the
 * biggest consequence, because holding is the difference between "put the bait at the fish" and
 * "put the bait near the bottom".
 *
 * So it lives here, once, and both planners call it. `depth` is depthBandFor()'s return.
 */
/**
 * THE DAY'S WEATHER, IN THE SHAPE THE PROMPT READS. Only what the model can use: no raw objects,
 * no half-populated research blobs.
 *
 * HERE RATHER THAN IN A WIRING FILE BECAUSE BOTH TABS NEED IT AND ONLY ONE HAD IT. This was
 * private to smart-plan-v2-wiring.js, so Pick Water sent `conditions: { depthBand }` and nothing
 * else -- no clarity, no water temperature, no pool level, no wind by the hour, no sunrise, no
 * solunar -- while the same function had already fetched the forecast to write the reasons on
 * the map with. Ryan, 2026-09-04: "both options should have the exact same information and work
 * the exact same way with the exception that v2 the model picks the routes and pickwater i pick
 * the routes." The weather is not who picks the routes.
 *
 * @param {object} inp        readInputs() -- clarity, waterTempF, weather, poolLevel
 * @param {number[]} ramp     [lon, lat]; the launch, where the clarity as seen is read (12/29)
 * @param {object} [sol]      solunarFor() output, or null
 * @param {object} [forecast] fetchForecast() output, or null
 * @param {object} [clarityAtRamp] fetchClarityAtRamp() output, or null
 * @param {object} [moving]   fetchMovingWater() output, or null
 * @param {object} [seen]     satelliteSeenFor() output, or null
 */
export function conditionsFrom(inp, ramp, sol, forecast, clarityAtRamp = null, moving = null, seen = null) {
  const c = { clarity: inp.clarity };
  // THE WATER AS THE SATELLITE LAST SAW IT (12/29, his "Sure"), beside the clarity below and never in its place: a pass is
  // the water on its own day, rain after it is not in it, and the sentence says both and the lake's own Secchi average.
  // `clarity` is still the rain model's, and the colours still come off it. See satellite-water.js.
  const seenSaid = seen ? claritySeenSaid(seen, { at: ramp,
    rampName: inp.rampName || (clarityAtRamp && clarityAtRamp.rampName) || '' }) : null;
  if (seenSaid) c.claritySeen = seenSaid;
  // WHEN THE WATER WAS BEING PULLED, the last two days, off the gauges that show it (item 46).
  if (moving && Array.isArray(moving.lines) && moving.lines.length) c.movingWater = moving.lines;
  // ── THE CLARITY SAYS WHICH WATER IT IS ABOUT ─────────────────────────────────────────────────
  //
  // `clarity` alone is a bare word, and for months it was the lake-wide MEAN of every zone sent as
  // though it described the launch. Measured on Ryan's 2026-09-15 Wateree bench: `"clarity":
  // "Muddy"` -- the mean of six -- two lines above the researched profile's own `Typical clarity:
  // stained`. Two clarity verdicts for one lake in one prompt, and the one that reads as TODAY was
  // an average of water he was not going anywhere near.
  //
  // So where the answer came from travels with it. `clarityAt` names the ramp and the zone, and
  // `clarityLakeWide` keeps the mean beside it as the different fact it is -- a mudline in the upper
  // river is worth knowing about while launching in clear water, which is why it is not dropped.
  // Absent when no zone named the ramp, and then `clarity` is the mean and `clarityScope` says so,
  // because an unlabelled average is exactly what this fixes.
  if (clarityAtRamp && clarityAtRamp.select) {
    if (clarityAtRamp.source === 'station') {
      // Measured beside the launch rather than modelled for its zone: the station and its distance
      // go with the word, so a station across a point in another arm can be seen for what it is.
      const st = clarityAtRamp.station || {};
      c.clarityScope = 'at the launch, from the nearest measured water';
      c.clarityAt = `${clarityAtRamp.rampName || 'the launch'} — ${st.name || st.id || 'station'}`
                  + (Number.isFinite(Number(st.km)) ? `, ${st.km} km away` : '')
                  + (Number.isFinite(Number(st.avgSecchiDepthFt))
                    ? `, ${st.sampleCount || '?'} Secchi readings averaging ${st.avgSecchiDepthFt} ft` : '');
    } else if (clarityAtRamp.source === 'ramp') {
      c.clarityScope = 'at the launch';
      c.clarityAt = clarityAtRamp.zoneName
        ? `${clarityAtRamp.rampName || 'the launch'} — ${clarityAtRamp.zoneName}`
        : (clarityAtRamp.rampName || null);
    } else {
      c.clarityScope = `LAKE-WIDE MEAN of ${clarityAtRamp.zoneCount || '?'} zones — no zone in the `
                     + `model names ${clarityAtRamp.rampName || 'this launch'}`;
    }
    if (clarityAtRamp.lakeWide) c.clarityLakeWide = clarityAtRamp.lakeWide;
    // AND WHETHER THAT IS AN ORDINARY DAY ON THIS WATER. A band name is not a fact about how the
    // fishing differs from usual, and the model has no way to know that Wateree is stained most of
    // the year while another lake being stained means it has just been rained on.
    if (clarityAtRamp.versusNormal && clarityAtRamp.versusNormal.sentence) {
      c.clarityVsNormal = clarityAtRamp.versusNormal.sentence;
    }
  }
  if (inp.waterTempF) c.waterTempF = inp.waterTempF;
  if (inp.weather) c.forecast = inp.weather;
  if (inp.poolLevel) c.poolLevel = inp.poolLevel;
  // THE HOURS, NOT THE DAILY MAXIMUM. The prompt asks the model to rule on wind for a 12.5 ft
  // kayak; a daily max makes a calm dawn and a blown-out noon the same number.
  if (forecast && forecast.windByHour && forecast.windByHour.length) {
    c.windByHour = forecast.windByHour;
    // WHOSE FORECAST THAT IS, and the default model's where it is clearly windier (utils/nws-wind.js, 11/6).
    if (forecast.windModel) c.windModel = forecast.windModel;
    if (forecast.windOther) c.windOther = forecast.windOther;
  }
  if (forecast && forecast.sunrise) c.sunrise = forecast.sunrise;
  // THE PRESSURE AT LAUNCH AND 24 AND 48 HOURS BEFORE IT, for the front (change request 23).
  // Three numbers and their source; what they mean to the bite is the model's to say.
  if (forecast && forecast.pressureTrend) c.pressureTrend = forecast.pressureTrend;
  if (sol) {
    const hh = (h) => `${String(Math.floor(((h % 24) + 24) % 24)).padStart(2, '0')}:`
                    + `${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
    c.solunar = { majors: [hh(sol.major1), hh(sol.major2)], minors: [hh(sol.minor1), hh(sol.minor2)] };
  }
  return c;
}

/**
 * WHY A DEPTH BAND IS OR IS NOT A STATED FISH DEPTH, and which of three ways it failed.
 *
 * Exported because two readers need the same answer and a second copy of this test is a second
 * chance to disagree: describeDepthBand() puts it in the prompt, and assemblePlan() needs it
 * before it may say a bait is "above the fish" -- a claim that means nothing when the band it is
 * being compared against is the depth of the water, or when nobody stated a depth at all.
 *
 * ── THE FIRST LINE USED TO RETURN TRUE ON NO EVIDENCE ─────────────────────────────────────────
 *
 * It read `if (!Array.isArray(band) || !Array.isArray(water)) return true;` -- so a band with NO
 * water depth beside it was reported as a stated fish depth, on the strength of the water depth's
 * absence. A function named for "was this stated" answered yes when its input said nothing.
 *
 * WHAT THAT COST, measured 2026-09-18 across all 81 stored profiles, read live off the Worker:
 *
 *     1,293  depth entries
 *       198  caught by the equality test below      band == waterDepthFt, correctly flagged
 *     1,095  reported as a STATED fish depth
 *              635   carry NO sourceQuote at all
 *              261   carry a quote with no number in it
 *              199   carry a quote that actually states a number
 *
 * So 199 of 1,293 had evidence for the depth they asserted, and 508 of the unsupported 896 also
 * named a `holding` position -- the field that decides WHICH WATER GETS PICKED, not just what the
 * prose says.
 *
 * THAT TALLY IS THE OLD CLASSIFICATION AND THE SHIPPED ONE NO LONGER RETURNS IT. The rule below
 * counts a band beside a DIFFERENT water depth as stated even with no quote -- two distinct numbers
 * for two distinct quantities is itself the evidence -- which moves 83 of the 635 and 55 of the 261
 * into 'stated'. What the shipped classifier returns, run over the local registry on 2026-09-19:
 *
 *     node F:\TrollMapPipeline\_scratch\count_depth_evidence.mjs F:\TrollMapPipeline\registry\_research_profiles
 *
 *        79  profiles                1,194  depth entries
 *       324  stated       (27.1%)      191  one-number
 *       470  no-citation               209  quote-has-no-depth
 *       531  of the 870 unsupported still name a `holding`
 *
 * The two counts are two different corpora, not a disagreement: the Worker read saw 81 profiles and
 * the local registry holds 79. Which two are missing locally is NOT established here, so quote the
 * count with the corpus it was taken from and never the bare number.
 *
 * THE 635 WITH NO QUOTE ARE THE SHARPEST, because the research prompt asks for exactly that:
 * "If you are reporting a value from general knowledge of the species rather than from anything in
 * front of you, set sourceQuote to null -- that is a legitimate answer and it is far more useful
 * than an invented citation." The model complied, honestly, 635 times. This function then read the
 * honesty as a measurement.
 *
 * Found from Ryan's own day. congaree_river, Largemouth Bass, summer:
 *
 *     [0, 5] ft · suspended · waterDepthFt null
 *     "Every few minutes as I worked along the shoreline, a largemouth bass would boil at,
 *      or take, my lure."
 *
 * A man on a bank getting surface boils, turned into a suspended holding depth for a whole river.
 * Ten of the fifteen warnings on that plan were rods "fishing below the fish" against that band,
 * while every source he checked says deep holes and channel swings -- which is where the app had
 * already put the legs. It was right about the water and wrong about the fish.
 *
 * THE PROMPT ALREADY FORBIDS ALL OF IT -- "A quoted range and a reported range must MATCH" -- so
 * this is not a prompt to rewrite. It is a rule nothing enforced on the way back in.
 *
 * A NUMBER IN THE QUOTE IS THE WHOLE TEST, and it is deliberately that crude. Parsing the quote to
 * check the range AGREES with the band is the next thing somebody will want, and it is language
 * work that can be wrong in both directions; "no digit anywhere in the sentence" cannot. A quote
 * with a number that contradicts its band is still counted as stated here, and that is the honest
 * limit of this test rather than a gap in it.
 *
 * REPAIRS EVERY STORED PROFILE WITHOUT A RE-RUN, which is the same property the equality test has.
 *
 * @returns {'stated'|'one-number'|'no-citation'|'quote-has-no-depth'|'water-only'}
 */
export function fishDepthEvidence(depth) {
  const band = (depth && depth.band) || null;
  const water = (depth && depth.waterDepthFt) || null;
  // THE FISH RANGE IS THE TABLE'S AND THE RESEARCH STATED THE WATER. Checked first, because the
  // two tests below would read a table band beside a researched water depth as "two numbers for
  // two quantities" and call the table's range a stated fish depth. See researchedBand().
  if (depth && depth.fishDepthFrom === 'table') return 'water-only';
  // HIS OWN SONAR MEASURED IT (trip-summary.js, 12/18): fish counted on the water, with the bottom under them. Stated,
  // whatever the two ranges happen to be; a tight school over the same few feet is not "one number for two things".
  if (depth && depth.fishDepthFrom === 'his-sonar') return 'stated';
  // The original test, unchanged and still first: one number stated twice is the case where the
  // source DID give a depth and nothing here knows which quantity it was.
  if (Array.isArray(band) && Array.isArray(water) && band.length === 2 && water.length === 2
      && band[0] === water[0] && band[1] === water[1]) {
    return 'one-number';
  }
  // ── TWO DIFFERENT NUMBERS FOR TWO DIFFERENT QUANTITIES IS ITSELF THE EVIDENCE ───────────────
  //
  // A record carrying a fish depth AND a water depth that differ is the shape the research prompt
  // asks for in as many words: "'suspended at 20 ft over 35 ft of water' means preferredDepth
  // [20,20] and waterDepthFt [35,35]. Record both when both are stated". Nobody produces two
  // distinct numbers for two distinct quantities out of general knowledge of a species, so this
  // counts as stated whether or not a quote came with it. Caught by
  // the-fish-depth-and-the-bottom-were-one-number.test.js, which had exactly that fixture and no
  // quote, and which the first version of this function failed.
  if (Array.isArray(band) && Array.isArray(water) && band.length === 2 && water.length === 2) {
    return 'stated';
  }
  // Past here there is no water depth to corroborate the band, so the quote is the only evidence.
  const quote = depth && depth.sourceQuote;
  if (quote == null || String(quote).trim() === '') return 'no-citation';
  if (!/\d/.test(String(quote))) return 'quote-has-no-depth';
  return 'stated';
}

/**
 * Did the source state a FISH depth? The boolean the callers that only need one use.
 */
export function fishDepthWasStated(depth) {
  return fishDepthEvidence(depth) === 'stated';
}

export function describeDepthBand(depth, species, season) {
  const band = (depth && depth.band) || null;
  const holding = (depth && depth.holding) || 'unknown';
  const sp = species || 'the target';
  const se = season || 'this season';
  const lo = band ? band[0] : null, hi = band ? band[1] : null;

  // THE AMBIGUITY GOES ON THE PAGE, NOT INTO A THRESHOLD. Ryan, 2026-08-10, on what to do when
  // the research says fish are doing both: "is there a way to have that pointed out... maybe a
  // comment in the plan that says fish could be either hugging the bottom or suspended this time
  // of year... and then yeah use the suspended number."
  // HIS OWN SONAR SAYS IT FIRST (trip-summary.js, 12/18): what it measured, which fish it could not tell apart, and the
  // band it replaced. The holding sentence below still follows, because the planner reads the band by it.
  const sonar = depth && depth.fishDepthFrom === 'his-sonar' && depth.sonarNote ? `${depth.sonarNote} ` : '';
  // A trip on this water with no fish of this kind caught on it (12/21): the band stays the research's and the day's
  // sonar is said first, as every fish it showed.
  const aside = !sonar && depth && depth.sonarAside ? `${depth.sonarAside} ` : '';
  // The species is the research's claim; his sonar's is about every fish it showed, unless it came from his own bites.
  const who = depth && depth.fromBites ? `the ${sp}` : 'the fish';
  const says = sonar ? `His sonar says ${who} were` : `The research says ${sp} are`;
  const are = sonar ? `${who[0].toUpperCase()}${who.slice(1)} on his sonar were` : `${sp} are`;
  const note = aside + sonar + (holding === 'both'
    ? `${says} BOTH hugging the bottom and suspended on this water in ${se}. `
      + `Passes were marked on the suspended rule, so some of them are deeper than the `
      + `fish. Say this in the plan and tell me to watch the sounder for which it is on the day.`
    : holding === 'suspended'
    ? `${are} suspended here in ${se}, so the water only has to be deeper than the fish — `
      + `depth of water is not the target, the ${lo}–${hi} ft the fish are holding at is.`
    : holding === 'bottom'
    ? `${are} on the bottom here in ${se}, so the depth of water IS the target — ${lo}–${hi} ft `
      + `of it. Passes outside that are offered too and carry inFishBand: false.`
    : `The research does not say whether ${sp} are on the bottom or suspended here in ${se}. `
      + `Each pass was marked against the band by matching its depth to it, which is only right if `
      + `they are on the bottom. Treat the depths as less certain than usual.`);

  // ── THE POSITION SURVIVES THE CAVEAT; THE NUMBER INSIDE IT MUST NOT ─────────────────────────
  //
  // Ryan, 2026-09-19, reading the Congaree plan the evidence work shipped into: *"it still thinks
  // largemouth bass are suspended in 0-5ft based on that line in the research that had no depths"*.
  // He was right, and the note he was reading proves it. It said the range was inferred from a
  // sentence with no depth in it, told the reader not to run a bait to it -- and then ended
  // `the 0–5 ft the fish are holding at is`, which hands the number straight back as a fish depth.
  // The model obeyed the last clause: a 0–1 ft topwater and a 2–5 ft squarebill over water whose
  // median is 12 ft.
  //
  // So the append below keeps the CLAIM -- suspended, bottom, both, unknown, which the quote may
  // well support and which four tests in a-threshold-is-not-a-contour.test.js require be said in
  // words -- and drops the RANGE, which it does not. `both` and `unknown` never named one, so only
  // these two need a range-free form.
  const noteNoRange = holding === 'suspended'
    ? `${sp} are suspended here in ${se}, so depth of water is not the target — the fish are up in `
      + `the column, and NOTHING above states how far up.`
    : holding === 'bottom'
    ? `${sp} are on the bottom here in ${se}, so the depth of water IS the target — but the range `
      + `above is not a measurement of it. Pick the water by its own charted depth.`
    : note;

  // ── ONE NUMBER CANNOT BE TWO QUANTITIES ────────────────────────────────────────────────────
  //
  // Ryan, 2026-09-05, on the Wateree plan that came out of exactly this: "even the guide post i
  // mentioned could give you 3-15 feet... in the morning topwater (3ft) perch at 15ft on humps".
  // He is right that the NUMBERS can be real. What is not real is calling them a fish depth.
  //
  // The Sep 5 run shipped `ft: [3,15]` and `waterDepthFt: [3,15]` in the same object, under
  // `meaning: 'where the fish are, not the depth of the water'` -- an object asserting the two
  // are different while carrying one number twice, and then writing a note explaining the
  // distinction it had just failed to make. The quote says it outright: "3-15 feet OF WATER".
  //
  // When both pairs are identical the source stated ONE depth and nothing here knows which
  // quantity it was. That is a fact about the record, not a threshold -- a pure equality test,
  // no number invented, and it repairs every profile already stored without a re-run. Measured
  // across the 77 stored profiles: 199 of the 365 entries that state both state them equal.
  //
  // It does not drop the band. A band is still the best thing available; it is just not allowed
  // to claim it is where the fish are when nobody said so.
  // ── THREE WAYS A BAND IS NOT A FISH DEPTH, AND THEY DO NOT MEAN THE SAME THING ─────────────
  //
  // This carried ONE note for all of them, and that note said "the source stated one number and did
  // not say which it was" -- true of the equal-pair case and false of the other two. Measured across
  // the 81 stored profiles on 2026-09-18: 198 equal pairs, 635 entries with NO citation at all, and
  // 261 whose quote carries no number. Telling a man the source stated a number when the stored
  // quote is `null` is a second invention on top of the first.
  //
  // AND NOT HAVING A FISH DEPTH IS NORMAL, NOT DEGRADED. Ryan, 2026-09-18: "which is actually ok for
  // it not to have a depth... as long as the app still routes over the holes with a bait that is
  // appropriate for that reach of river... the plan is a mechanism to get me onto the fish with a
  // high probability of catching... but it can't know exactly where the fish are... if someone could
  // invent that they would be an instant billionaire... but i have the electronics on the kayak to
  // tell me if i need to change something".
  //
  // So none of these notes asks for the band to be trusted less and none of them apologises. Each
  // says what the record actually is and what to do with the sounder instead.
  const evidence = fishDepthEvidence(depth);
  const collapsed = evidence !== 'stated';
  // Hoisted, because breaking `String(x || '')` across two template literals made the backtick
  // continuation read `(depth && depth.sourceQuote)` as a TAGGED TEMPLATE and threw
  // "is not a function" on the first call. A line break inside an expression is not a line break.
  const quoted = String((depth && depth.sourceQuote) || '').slice(0, 140);
  const NOTES = {
    'one-number':
      `The research gives ${lo}\u2013${hi} ft for ${sp} in ${se} as BOTH the fish depth and the `
      + `water depth, which means the source stated one number and did not say which it was. `
      + `Treat it as the depth of WATER to look in, not as a depth to run a bait at, and say in `
      + `the plan that the holding depth is unknown. Do not pick a lure by this number alone.`,
    'no-citation':
      `${lo}\u2013${hi} ft for ${sp} in ${se} carries NO source sentence, which by the research `
      + `prompt's own instruction means it came from general knowledge of the species and not from `
      + `anything about this water. The RANGE is not a measurement. Pick the water by its own depth `
      + `and the structure on it, pick the bait for that water, and tell him to read the sounder `
      + `over the first hole and change rods if the fish are deeper than the bait reaches.`,
    'water-only':
      `${lo}\u2013${hi} ft for ${sp} in ${se} is the built-in table's range for the species, not `
      + `anything stated about this water. What the research on this water DOES state is the depth `
      + `of the WATER they are found over`
      + `${depth && depth.waterDepthFt ? ` -- ${depth.waterDepthFt[0]}\u2013${depth.waterDepthFt[1]} ft` : ''}`
      + `${quoted ? ` -- "${quoted}"` : ''}. Look for them over that water, let the sounder say how `
      + `far up they are, and do not run a bait to the table's range on the strength of it.`,
    'quote-has-no-depth':
      `${lo}\u2013${hi} ft for ${sp} in ${se} is cited to "${quoted}" -- a sentence with no depth `
      + `in it. It may be good evidence about WHERE (structure, current, cover) and it states no `
      + `number, so the RANGE was inferred. Use what the sentence says about structure; do not run `
      + `a bait to this band on the strength of it. The sounder over the first hole is the `
      + `measurement.`,
  };
  // ── THE HOLDING CLAIM IS A SEPARATE CLAIM, AND IT SURVIVES ──────────────────────────────────
  //
  // The first version of this REPLACED the holding sentence with the evidence caveat, which threw
  // away a claim the quote may well support: "hugging the bottom in the deep holes" evidences
  // BOTTOM and states no number, so the depth is inferred and the position is not. Four tests in
  // a-threshold-is-not-a-contour.test.js caught it -- they assert that what `holding` means is said
  // in words to both planners, and it was no longer being said at all.
  //
  // `one-number` is the exception and keeps replacing: its own note tells the reader to treat the
  // range as the depth of WATER, which the suspended/bottom sentence would directly contradict.
  //
  // AND THE ASIDE IS THE RANGE-FREE FORM, because every branch that reaches it has already said the
  // range was not stated. Restating it two sentences later is the whole defect above.
  const holdingAside = ` ${noteNoRange}`;

  return {
    ft: band,
    basis: (depth && depth.basis) || null,
    lakeSpecific: depth ? !depth.generic : false,
    meaning: collapsed
      ? evidence === 'one-number'
        ? 'ONE depth, and the source did not say whether it is the fish or the bottom'
        : evidence === 'water-only'
          ? "the table's range for the species -- the research on this water states the water depth, not the fish depth"
          : 'a range nobody stated -- the water and the structure are the measurements here'
      : 'where the fish are, not the depth of the water',
    // A value, not prose, because the prompt is not the only reader and prose cannot be tested.
    fishDepthStated: !collapsed,
    // WHICH of the three, for the same reason: a reader that has to parse the note to find out is
    // a reader that will get it wrong. assemblePlan() only needs the boolean; the card can say why.
    evidence,
    holding,
    waterDepthFt: (depth && depth.waterDepthFt) || null,
    sourceQuote: (depth && depth.sourceQuote) || null,
    // WHEN AND WHERE THE SOURCE SAID IT HOLDS, which the band alone cannot carry. The band stopped
    // cutting lanes on 2026-09-26 (see selectCandidates), so this is how the model weighs a leg
    // outside it: by the hour and the part of the lake.
    sourceNotes: (depth && depth.sourceNotes) || null,
    note: collapsed
      ? evidence === 'one-number' ? NOTES[evidence] : NOTES[evidence] + holdingAside
      : note,
  };
}

/*
 * researchHazards() WAS HERE AND IS GONE -- 2026-09-01.
 *
 * It read `navigation.hazards` and `navigation.drawdownNotes` out of a stored research profile.
 * The navigation agent that wrote the first was retired the same day, and nothing has ever
 * written the second -- the only other matches for `drawdownNotes` in js/ or Worker/ are comments
 * about this function.
 *
 * Ryan: "cut hazards from the agent... weather handles weather... and some random bridge closure
 * i am sure i will find on my own another way." Counted first: 88 sentences across 42 profiles,
 * nine of them TVA boilerplate, nine naming a marina rather than a hazard, several regulations in
 * the wrong section.
 *
 * chartedHazards() in plan-candidates.js is the answer now, and it always was the better one --
 * the pack's POI layer, typed and positioned off Garmin's survey, 33 Hazard and 34 No Wake on
 * Wateree alone. Both planners already combined the two; now they carry the charted half only.
 */


/**
 * HOW OLD THE RESEARCH IS, in the one place that hands it to a model.
 *
 * `metadata.lastUpdated` has been written on every profile since storage.js was built, and THREE
 * places in the UI already show it to a person — lake-intel.js and two in lake-research-ui.js.
 * The plan path read the profile and never read its date, so a profile researched in March and
 * one from last week produced a byte-identical prompt.
 *
 * That matters more than it looks. The research pipeline bounds its current-fisheries-report
 * search to 45 days AT RESEARCH TIME, so that section is handed over as "current" however long
 * ago research actually ran. A model told the age writes a different, more honest plan; a model
 * told nothing cannot know to.
 *
 * A profile with no date gets said so too. Undated is not fresh.
 */
export function ageSentence(profile, now = Date.now()) {
  const raw = profile && profile.metadata && profile.metadata.lastUpdated;
  const t = raw ? Date.parse(raw) : NaN;
  if (!Number.isFinite(t)) return ', of unknown age — it carries no research date';
  const days = Math.max(0, Math.round((now - t) / 86400000));
  if (days <= 30) return `, researched ${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.round(days / 30);
  // THE SEASON IS THE THING THAT WENT STALE, not the calendar. Six-month-old research describes
  // a different water temperature, a different thermocline and different fish.
  return `, researched about ${months} month${months === 1 ? '' : 's'} ago (${days} days) — `
       + `treat anything it calls "current" as ${days > 120 ? 'a different season' : 'possibly out of date'}`;
}
