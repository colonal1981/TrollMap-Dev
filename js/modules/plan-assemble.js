/**
 * plan-assemble.js — ordered candidates + the model's judgement → a plan v2 object.
 *
 * THE DIVISION OF LABOUR, from PLAN_SCHEMA_V2.md: the model does judgement, the app does
 * arithmetic. The model picks the loadout, which runs, in what order, which structures earn a
 * stop, and why. Everything here is computed. **The model never emits a coordinate** — it names a
 * runId and a structure id from candidates the app handed it, and this file turns those names
 * back into places. That is what makes a route over land structurally impossible rather than
 * something we filter out afterwards, and it is what kills "Main Lake Point Alpha", the invented
 * stop with `lat: null` sitting in the old timeline with nowhere to go.
 *
 * DISTANCE IS THE SPINE. Ryan, 2026-08-07: "every time i catch a fish i am going to slow down or
 * stop completely so more like it needs to be a distance from thing not a time to thing." Every
 * leg carries `startM` — cumulative metres along the whole day — and every stop and change
 * carries `atM`. The phone takes GPS, works out distance travelled, and looks up what is next.
 * Fight a fish for twenty minutes and nothing goes stale.
 *
 * Everything time-shaped is prefixed `est` so no code can quietly treat it as authoritative.
 * `returnTime` and `windowMin` are the exceptions: those are real.
 *
 * NO out-and-back. No inbound, no outbound, no return_to_launch. If the last leg finishes near
 * the ramp it is because the ordering put it there — and if it does not, that is a warning, not a
 * leg this file invents.
 */

import { ampHours, ampHoursAlong, minutesFor, metresBetween, cumulative, pointAt,
         travelOrder, trimReach, riverPassFlipped, historyForModel } from './plan-candidates.js';
import { depthWindow, lightWindowFor, leadForDepth, jigheadForSwimbait, diverSpeedOutside,
         requiresInlineWeight, changeCostFor, presentationDelta,
         LURE_KNOWLEDGE, ratedDepthOf, gpsWindowFor, sharedSpeedWindow, CRANK_MAX_MPH,
         hisLine, diverSaid } from '../data/lure-knowledge.js';
import { asRigged } from '../utils/as-rigged.js';
import { COLOUR_FT } from '../utils/in-the-water.js';
import { diveChartOf, hasSnapChart, SNAP_AT_COLOURS } from '../data/dive-charts.js';
import { JIGHEADS_OWNED_OZ, TROLLING_WEIGHTS_OWNED_OZ,
         RIGGED_TROLLING_WEIGHT_OZ, DIVER, withDiver } from '../data/tackle-inventory.js';
import { FISHING_STYLE } from '../data/fishing-style-profile.js';
import { ozLabel } from '../utils/oz.js';
import { legLightFor, lightAgrees } from '../utils/light-state.js';
import { poolOffsetFt, todayDepthFt, belowFullPoolTodayFt } from '../utils/water-conditions.js';
import { woodPieces } from '../utils/wood.js';
import { woodOnLeg, woodWarning, woodForLeg, woodCueText } from './plan-wood.js';

/**
 * THE MINUTES A STOP GETS WHEN THE MODEL DOES NOT SAY. The prompt's own example stop carries this
 * number and the model echoes it back, so it is what a stop costs on nearly every plan -- which is
 * why the Water tab's running total prices the stops he asks for with it (see dayCost()).
 */
export const DEFAULT_STOP_MIN = 15;

/**
 * THE LAST HOUR OF HIS DAY IS KEPT BACK (12/30). Ryan on Moultrie, 35 minutes behind the plan by noon (a 15-minute late
 * start and about 21 minutes on a blue cat), then a go-to to a school he had marked: "I think for future planning we should
 * have the sweeps end about an hour less than the day planned. This gives time for things like this or for the 20 minutes
 * I played with that catfish". His hour, not a number of mine. The day is laid to end this long before his return time
 * (plan-water-ui.js heldBackMin()); a day that ends that early is full, not short.
 */
export const DAY_SPARE_MIN = 60;

/**
 * HOW FAR OFF THE BOTTOM A BAIT RIDES, IN THE ONE UNIT THE CARD PRINTS IT IN.
 *
 * `floorFt - deepFt`, rounded to the foot. Zero or less is a bait ON the bottom: the card says
 * "rides right on the rise" and marks it `taps`. capBaitDepth() used to shorten a lead until the
 * bait's deep end EQUALLED the shallowest water and then call that "so it clears" -- and the card,
 * reading the same two numbers, said gap 0, taps. Ryan's 2026-09-26 Wateree plan did it on nine
 * legs. One function now answers "does it clear" for both, so the warning and the card cannot
 * disagree about the same bait on the same leg. No margin is added: a foot is the resolution
 * depthWindow() reports in, and a rounded gap of one foot is the least the card can print as up.
 */
export function bottomGapFt(floorFt, deepFt) {
  const f = floorFt == null ? NaN : Number(floorFt);
  const d = deepFt == null ? NaN : Number(deepFt);
  if (!Number.isFinite(f) || !Number.isFinite(d)) return null;
  // `+ 0` folds -0 into 0, so a bait 0.4 ft into an 11.6 ft rise prints as 0 and not "-0".
  return Math.round(f - d) + 0;
}

/**
 * THE LEAD THAT PUTS THIS BAIT AT `targetFt`, WITH ITS DEEP END NO DEEPER THAN `deepestFt`.
 *
 * leadForDepth() centres the window on the target and depthWindow() reports a band either side,
 * so the target walks up until the band's deep end is inside the limit. The limit is a measured
 * depth the bait must not go under -- the anoxic line -- and `Infinity` when there is none, which
 * makes this plain leadForDepth() for the asked depth.
 */
function leadWithin(lure, targetFt, deepestFt, speedMph) {
  if (!Number.isFinite(targetFt) || targetFt <= 0) return null;
  let target = Math.min(targetFt, deepestFt);
  for (let i = 0; i < 8 && target > 0; i++) {
    const lead = leadForDepth(lure, target, speedMph);
    if (!Number.isFinite(lead) || lead <= 0) return null;
    const got = depthWindow(lure, { speedMph, leadFt: lead });
    if (!Number.isFinite(got.max)) return null;
    if (got.max <= deepestFt) return lead;
    target -= Math.max(1, got.max - deepestFt);
  }
  return null;
}

/**
 * A PADDLE TAIL HAS NO WEIGHT UNTIL A HEAD IS ON IT, AND THE LEAD MATHS NEEDS ONE.
 *
 * Ryan, 2026-08-30, reading his own plan: "for the jig head with a 4.6in swimbait... what weight
 * jig head is it using for the lead, speed, and depth calculations?"
 *
 * The answer was 1oz, and nothing chose it. `Swimbait 4.6" – Jighead` carries `weightOz: null`
 * in the inventory -- correctly, the head IS the weight -- and `applyWeight()` short-circuits on
 * a falsy weight and hands back the ratio unchanged. That ratio, 4.0, is quoted at refOz 1.0. So
 * every paddle tail in every plan was silently priced as a 1oz head.
 *
 * The Spread tab never had this bug: `autoCalculateLead()` calls `jigheadForSwimbait()` first
 * and leads for the head it picked. This path just never called it. Two code paths, two answers,
 * ~44 ft of lead apart on the same bait at the same depth.
 *
 * WHICH DEPTH IS THE TARGET. The model's `runsDepthFt` -- where IT wants the bait -- and not the
 * lead it asked for in the same breath. That is the division of labour this whole file is built
 * on: depth is judgement, and the head plus the lead that reaches it is arithmetic. The model was
 * never told a head weight, so its lead was a number about a bait with no mass. Falling back to
 * the leg's ceiling when it names no depth is not a guess either -- it is the deepest the bait
 * may legally run here, measured off this leg's own envelope.
 */
function fitJighead(lure, rod, speedMph, ceilingFt, id, runId, warnings) {
  const runs = Array.isArray(rod.runsDepthFt) && rod.runsDepthFt.every(Number.isFinite)
    ? (rod.runsDepthFt[0] + rod.runsDepthFt[1]) / 2 : null;
  const target = Number.isFinite(runs) ? runs : ceilingFt;
  if (!Number.isFinite(target) || target <= 0) return null;

  const fit = jigheadForSwimbait(lure, target, speedMph,
                                 { jigheads: JIGHEADS_OWNED_OZ,
                                   maxLeadFt: FISHING_STYLE.rigging?.maxLeadFt });
  if (!fit) return null;                       // not a paddle tail; the lure carries its own weight
  if (fit.weightOz == null) {
    warnings.push(`${id} on ${runId}: a ${rod.lure} has no head the app can fit — ${fit.note}`);
    return null;
  }
  // The two ways it binds mean opposite things, so they are never said the same way.
  if (fit.cappedBy === 'length') {
    warnings.push(`${id} on ${runId}: a ${rod.lure} tops out at a ${fit.range.maxOz}oz head — any `
                + `heavier and the hook tears the bait apart — so ${Math.round(target)} ft needs `
                + `${fit.leadFt} ft of lead. Go to a longer swimbait if you want that depth.`);
  } else if (fit.cappedBy === 'lead') {
    warnings.push(`${id} on ${runId}: a ${rod.lure} on the heaviest head it will carry `
                + `(${ozLabel(fit.weightOz)}) still needs ${fit.leadFt} ft of lead to make `
                + `${Math.round(target)} ft, past the ${FISHING_STYLE.rigging?.maxLeadFt} ft you run.`);
  }
  return fit;
}

/**
 * A FLUTTER SPOON HAS NO DEPTH UNTIL A WEIGHT IS AHEAD OF IT, AND THE LEAD MATHS NEEDS ONE.
 *
 * Exactly the shape of `fitJighead` above, for exactly the same reason: a bait whose mass is
 * incomplete makes every number after it a number about something that is not on the line.
 *
 * Ryan, 2026-09-14, reading his own plan: "is the spoon depths assuming that i am using the 2oz
 * trolling weight rig? because a 3/4oz spoon unweighted at 2mph is a surface lure not these
 * depths??? unless i am thinking wrong?" He was not. The app had no weight in it anywhere; the
 * only reason the spoon's number came out right is that the ratio it inherited had been quoted
 * for the weighted rig by someone who never wrote that down.
 *
 * IT STARTS AT THE WEIGHT THAT IS ACTUALLY TIED ON and goes heavier only to reach the depth
 * inside the lead budget -- the same rule as the jighead picker, and for a harder reason: "I
 * have 1 and 3 oz weights that could be used that are not rigged currently." A plan that opens
 * by telling him to re-rig with a weight sitting in a bag at home is a plan that starts with a
 * job. When the heavier weight IS what the depth needs, it is asked for out loud, once.
 */
function fitInlineWeight(lure, rod, speedMph, ceilingFt, id, runId, warnings) {
  // A BAIT BEHIND THE DIVER (12/10) has no weight ahead of it, a flutter spoon included: the diver takes it down.
  if (rod && rod.diver) return null;
  // A BAIT ON A SPREADER fishes behind the spreader's weight, which the plan named when it read the rods (spreaderRig()
  // in plan-prompt.js): the weight and the bait sink together, as behind his inline weight (Ryan, 11/22).
  if (rod && rod.spreader) {
    if (Number(rod.inlineWeightOz) > 0) return Number(rod.inlineWeightOz);
    const owned = [...TROLLING_WEIGHTS_OWNED_OZ].sort((a, b) => a - b);
    return owned.includes(2) ? 2 : (owned[0] ?? null);
  }
  // THE WEIGHT HE RIGGED ON THE ROD AND THE PLAN KEPT (12/27, the On the boat card): that one, whatever the bait
  if (rod && Number(rod.inlineWeightOz) > 0) return Number(rod.inlineWeightOz);
  if (!requiresInlineWeight(lure?.type)) return null;
  if (Number(lure.inlineWeightOz) > 0) return Number(lure.inlineWeightOz);

  const runs = Array.isArray(rod.runsDepthFt) && rod.runsDepthFt.every(Number.isFinite)
    ? (rod.runsDepthFt[0] + rod.runsDepthFt[1]) / 2 : null;
  const target = Number.isFinite(runs) ? runs : ceilingFt;
  const maxLeadFt = FISHING_STYLE.rigging?.maxLeadFt ?? 120;

  // The box, rigged one first, then the rest ascending. Nothing is sorted by "best" — the order
  // IS the preference, and the first one that reaches inside the lead budget wins.
  const owned = [...TROLLING_WEIGHTS_OWNED_OZ].sort((a, b) => a - b);
  const rigged = Number(RIGGED_TROLLING_WEIGHT_OZ) > 0 ? Number(RIGGED_TROLLING_WEIGHT_OZ) : null;
  const order = rigged ? [rigged, ...owned.filter((w) => w !== rigged)] : owned;

  if (!order.length) {
    warnings.push(`${id} on ${runId}: a ${rod.lure} only fishes behind an inline trolling weight `
                + 'and the app has no weight in the box to give it.');
    return null;
  }
  if (!Number.isFinite(target) || target <= 0) return rigged || order[0];

  for (const w of order) {
    const lead = leadForDepth({ ...lure, inlineWeightOz: w }, target, speedMph);
    if (Number.isFinite(lead) && lead > 0 && lead <= maxLeadFt) {
      if (rigged && w !== rigged) {
        warnings.push(`${id} on ${runId}: the ${ozLabel(rigged)} weight that is tied on now needs `
                    + `more than the ${maxLeadFt} ft you run to get a ${rod.lure} to `
                    + `${Math.round(target)} ft — put the ${ozLabel(w)} weight on instead, which `
                    + `reaches it on ${lead} ft of lead. That is a change to make at the truck.`);
      }
      return w;
    }
  }
  // Nothing in the box reaches it. Say so with the heaviest, rather than silently using the
  // lightest and reporting a depth it cannot make.
  const heaviest = order.reduce((a, b) => (b > a ? b : a), order[0]);
  warnings.push(`${id} on ${runId}: a ${rod.lure} behind the heaviest weight you own `
              + `(${ozLabel(heaviest)}) still needs more than the ${maxLeadFt} ft of lead you run `
              + `to make ${Math.round(target)} ft. That depth is not reachable with this rig.`);
  return heaviest;
}

/** The most line he lets out behind the kayak. FISHING_STYLE.rigging owns it; see there. */
const MAX_LEAD_FT = FISHING_STYLE.rigging?.maxLeadFt ?? 120;

/**
 * NO ROD GOES OUT FURTHER THAN THE LINE HE RUNS.
 *
 * Ryan, 2026-08-02: "i would set a hard line out limit before i set a hard speed limit" -- and 120
 * ft is that limit, a two-rod kayak handling limit (FISHING_STYLE.rigging). Every bait the app
 * weights or heads for itself was already held to it, by fitJighead() and fitInlineWeight(). A
 * crankbait never was. The prompt's lure table quoted the DD4 at "182 ft of lead at its deepest"
 * -- its 35 ft rating times the 5.2 working ratio, numbers that came in with the first upload of the
 * app on 2026-06-23 with no source behind them -- and his first Opus plan, 2026-10-02 at Moultrie,
 * put it out on 180 ft on all ten of its legs. A Sonnet plan had put it on 150 at Murray on 9/27.
 * The one measured curve found for a bait like it, a Bandit Walleye Deep on 10 lb mono quoted from
 * Precision Trolling, gets 2 ft for the 78 ft of line between 117 and 195. His answer, 2026-10-02:
 * "Hold them to 120 ft".
 *
 * The bag is copied, not edited: what the caller passed is the model's answer and stays what it
 * said. Said once a rod, because a rod carries one lead for the day. A rated bait's sentence says
 * the box's depth was not measured on this much line, because nothing the app has says it was.
 *
 * @returns {{ loadout: object, notes: string[] }}
 */
export function holdLeadsToTheLine(loadout, lureByName = null, maxLeadFt = MAX_LEAD_FT) {
  const notes = [];
  if (!loadout || !Array.isArray(loadout.rods) || !(maxLeadFt > 0)) {
    return { loadout: loadout || { rods: [] }, notes };
  }
  const rods = loadout.rods.map((rod) => {
    const asked = Number(rod && rod.leadFt);
    if (!Number.isFinite(asked) || asked <= maxLeadFt) return rod;
    const lure = typeof lureByName === 'function' ? lureByName(rod.lure) : null;
    const box = lure ? depthWindow(lure, { leadFt: maxLeadFt }) : null;
    notes.push(`${rod.id}: the plan put a ${rod.lure} on ${asked} ft of lead, and you run no `
             + `more than ${maxLeadFt} ft — it goes out on ${maxLeadFt} ft`
             + (box && box.claimed === true && box.mode === 'rated'
                 ? `. Its box rates it ${box.min}-${box.max} ft; nothing the app has measured says `
                   + `how much of that it reaches on ${maxLeadFt} ft.`
                 : '.'));
    return { ...rod, leadFt: maxLeadFt };
  });
  return { loadout: { ...loadout, rods }, notes };
}

/**
 * THE SHALLOWEST WATER ON THE LEG IS A CEILING ON HOW DEEP THE BAIT MAY RUN.
 *
 * Ryan, 2026-08-11: "the shallowest that water runs is 20ft... well then even if the water is
 * 25-35ft don't give me a bait that runs deeper than 20ft with the lead and speed that you gave."
 *
 * This is the number the model needed and never had. `holdsFt` is a THRESHOLD — the shallowest
 * point the whole stretch clears, set by one shoal somewhere along it — so a leg described as
 * "22-31 ft of water" can still have a single 20 ft rise on it, and a bait running 26 drags
 * bottom there on every pass. The app has measured that number since the envelope landed; it was
 * being shown to Ryan in the reasons and never told to the model.
 *
 * IT IS CHECKED, NOT ASKED FOR. Same reasoning as the lure-change validator below: a constraint
 * stated in a prompt is a request, and this one is arithmetic the app owns outright.
 * `depthWindow()` inverts `leadForDepth()` numerically, so it answers exactly the question in
 * Ryan's sentence — where does THIS lure run at THIS lead and THIS speed.
 *
 * AND THE FIX IS TO SHORTEN THE LEAD, NOT TO REFUSE THE PLAN. `leadForDepth(lure, ceiling, mph)`
 * is the lead that puts the same bait at the ceiling. Lead length for a target depth is
 * computation, which is the app's half of the split PLAN_SCHEMA_V2 draws everywhere: judgement to
 * the model, arithmetic to the app. Refusing would throw away a good bait over a number the app
 * can just correct — and the correction is said out loud so it is never silent.
 *
 * Needs `o.lureByName` to resolve a rod's lure NAME to the inventory object, because that is all
 * the loadout carries — `LURE_KNOWLEDGE` is keyed by `type` and the lead maths needs `weightOz`.
 * Without a resolver this does nothing at all and says nothing, exactly like a pack with no
 * shoreline: an absent input must not become a claim.
 */
/**
 * WHERE ON THIS LEG THE WATER COMES UP TO `ceilingFt` OR SHALLOWER, in metres from the leg's start.
 *
 * "THE CHART DOES NOT SAY WHERE THE RISE IS" WAS TRUE UNTIL 2026-09-18 AND IS NOT TRUE NOW. The
 * drift carries `envelope_ft` -- the shallowest water within SIDE_ENVELOPE_M of the line, one value
 * per station -- and the leg carries it as `envelope` with `envelopeStepM`. Ryan read four warnings
 * on his 2026-09-19 plan that each ended by telling him the chart could not place the shallow spot
 * it had just measured. It can: the index IS the distance.
 *
 * -1 is the pipeline's uncharted marker and must not be read as shallow water; see the note on
 * `lineFt` in river-drifts.js. Returns [] when there is no envelope, and the sentence then falls
 * back to what it used to say, which is the honest answer for a pack without one.
 */
export function risesAtM(envelope, stepM, ceilingFt) {
  const step = Number(stepM);
  if (!Array.isArray(envelope) || !Number.isFinite(step) || step <= 0
      || !Number.isFinite(ceilingFt)) return [];
  const out = [];
  for (let i = 0; i < envelope.length; i++) {
    const v = Number(envelope[i]);
    if (Number.isFinite(v) && v > 0 && v <= ceilingFt) out.push(Math.round(i * step));
  }
  return out;
}

/**
 * "3,150 m into the pass", two of them, or the first and a count.
 *
 * ABOUT, NOT EXACTLY. The stations are 50 m apart and the slice is aligned to the one at or before
 * the leg's start, so the caller says "about" and this returns the station's own distance. A metre
 * here would be precision the resampling never had.
 */
export function riseSentence(marks) {
  if (!marks.length) return null;
  const m = (v) => `${v.toLocaleString('en-US')} m`;
  if (marks.length === 1) return `${m(marks[0])} into the pass`;
  if (marks.length === 2) return `${m(marks[0])} and ${m(marks[1])} into the pass`;
  return `${m(marks[0])} into the pass and at ${marks.length - 1} more places on it`;
}

function capBaitDepth(rods, deploy, ceilingFt, speedMph, lureByName, runId, warnings, fish,
                      legDepth = null, legLight = null, decisions = warnings) {
  // RETURNS WHAT THIS LEG FISHES; IT DOES NOT CHANGE THE BAG.
  //
  // This used to write `rod.leadFt = shorter` straight into the loadout, and the loadout is ONE
  // array shared by every leg -- plan-to-timeline.js:151 builds `rodsById` from it and looks each
  // leg's rods up by id. So the shallowest leg of the day set the lead for all of them.
  //
  // Ryan's 2026-08-30 Wateree plan is the whole bug in one line of its own warnings: "R2 on
  // wateree_lake#362: a Fluke / Soft Jerkbait on 80 ft of lead at 2 mph runs to 15 ft, and the
  // shallowest water on this leg is 6 ft -- shortened the lead to 24 ft so it clears". Leg 2 is
  // the 6 ft line and that cap is right FOR LEG 2. Legs 1 and 3 are the 24 ft line with the
  // stripers at 15-27 ft, and they inherited it: the fluke came out at 24 ft of lead running
  // 2-6 ft for 78 of the day's 115 trolling minutes, nine to twenty-one feet above the fish.
  // Nothing in the plan said so, because as far as the plan knew there was one lead.
  //
  // A lead IS per-pass -- you let line out on the deep leg and reel it in on the shallow one.
  // The loadout is the bag; the leg is what is behind the boat on that leg.
  if (typeof lureByName !== 'function' || !Number.isFinite(ceilingFt) || ceilingFt <= 0) return null;
  // THE WATER TODAY, NOT THE WATER THE CHART WAS SOUNDED IN. The caller hands `ceilingFt` and the
  // leg's depths already less the lake's measured drawdown (see poolOffsetFt()), and says so here
  // so every sentence quoting one of them can say what it is.
  const dd = Number(legDepth && legDepth.drawdownFt);
  const today = legDepth && legDepth.drawdownFt != null && Number.isFinite(dd) && dd !== 0
    ? ` (the chart ${dd > 0 ? 'less' : 'plus'} the ${Math.abs(dd)} ft the lake is `
      + `${dd > 0 ? 'below' : 'above'} the level its chart was made at today)` : '';
  const ids = [deploy && deploy.port, deploy && deploy.starboard].filter(Boolean);
  const forThisLeg = {};
  for (const id of ids) {
    const rod = rods.find((r) => r.id === id);
    if (!rod) continue;
    const lureAsBought = lureByName(rod.lure);
    if (!lureAsBought) continue;

    // Fit a head FIRST, or every number after this is about a bait with no mass. See fitJighead().
    //
    // Before the lead guard, not after: a paddle tail's lead is DERIVED from the head, so a rod
    // the model gave a depth and no lead is answerable here. Skipping it -- which is what the
    // guard used to do to every rod without a lead -- is the same silence that let a swimbait
    // fish a whole day at a weight nobody picked.
    // THE WEIGHT GOES ON BEFORE THE HEAD IS PRICED. `fitJighead` leads for the head it picks, and
    // a head picked against a bare bait is a head picked for a rig that is not on the line.
    const inlineOz = fitInlineWeight(lureAsBought, rod, speedMph, ceilingFt, id, runId, warnings);
    // AND THE DIVER GOES ON BEFORE ANYTHING IS PRICED (12/10): behind it, it is the diver that sets the depth, and a head
    // on a paddle tail is the one for its length, not one for depth (jigheadForSwimbait() reads the diver too).
    const onDiver = !!(rod.diver && DIVER);
    // ON HIS 2 OZ SNAP WEIGHT (1/1/27): a charted crank he rigged on it, or the plan put on it ("snapWeightOz").
    const snapOz = !onDiver && !inlineOz && Number(rod.snapWeightOz) > 0 && hasSnapChart(diveChartOf(lureAsBought))
      ? Number(rod.snapWeightOz) : null;
    const rigged = onDiver ? withDiver(lureAsBought)
      : inlineOz ? { ...lureAsBought, inlineWeightOz: inlineOz }
      : snapOz ? { ...lureAsBought, snapWeightOz: snapOz } : lureAsBought;
    // How the rig is said in every sentence below about this rod.
    const rigWords = onDiver ? ` behind the ${DIVER.name.replace(/^Luhr-Jensen /, '')}`
      : inlineOz ? ` behind the ${ozLabel(inlineOz)} inline weight`
      : snapOz ? ` on the ${ozLabel(snapOz)} snap weight at ${SNAP_AT_COLOURS} colours` : '';

    const fit = fitJighead(rigged, rod, speedMph, ceilingFt, id, runId, warnings);
    const lure = fit ? { ...rigged, weightOz: fit.weightOz } : rigged;
    let leadFt = fit ? fit.leadFt : rod.leadFt;
    if (inlineOz) forThisLeg[id] = { ...(forThisLeg[id] || {}), inlineWeightOz: inlineOz, ...(rod.spreader ? { spreader: true } : {}) };
    if (snapOz) forThisLeg[id] = { ...(forThisLeg[id] || {}), snapWeightOz: snapOz };
    if (onDiver) {
      forThisLeg[id] = { ...(forThisLeg[id] || {}), diver: true };
      // THE LINE OUT IS THE APP'S, AS A WEIGHTED BAIT'S IS: the depth asked for, or the maker's own line when none was.
      // Never past the most he runs; and, without Troll Master's curve for his line, never past the maker's line either
      // (the maker's point says nothing of more line). Said once for the day, like the weight's fit below.
      const asked = Array.isArray(rod.runsDepthFt) && rod.runsDepthFt.length === 2
        && rod.runsDepthFt.every(Number.isFinite) ? rod.runsDepthFt : null;
      const diverMostFt = DIVER.curve ? (FISHING_STYLE.rigging?.maxLeadFt ?? 120) : Number(DIVER.atLeadFt);
      const want = Math.min(diverMostFt,
        (asked ? leadWithin(rigged, (asked[0] + asked[1]) / 2, Infinity, speedMph) : null) || Number(DIVER.atLeadFt));
      if (Number.isFinite(want) && want > 0) {
        const at = depthWindow(lure, { speedMph, leadFt: want });
        const key = `${id}|${rod.lure}|diver|${want}|${speedMph}`;
        const saidFits = legDepth && legDepth.fitsSaid;
        if (!(saidFits && saidFits.has(key))) {
          if (saidFits) saidFits.add(key);
          decisions.push(`${id} on ${runId}${saidFits ? ' and every leg after it at this speed' : ''}: `
                      + `a ${rod.lure}${rigWords} goes on ${want} ft of line`
                      + `${asked ? ` for the ${asked[0]}-${asked[1]} ft the plan asked for` : ''}, and runs `
                      + `${at.min}-${at.max} ft on it — ${DIVER.curve
                        ? `Troll Master's numbers for the diver on your ${hisLine().name} (${diverSaid(DIVER)})`
                        : `the maker's ${DIVER.divesToFt} ft on ${DIVER.atLeadFt} ft`}, `
                      + `the bait up to a leader under it (an estimate, not measured on your boat).`);
        }
        leadFt = want;
        forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt };
      }
      if (diverSpeedOutside(rigged.diver, speedMph)) {
        const key = `${id}|diver-speed|${speedMph}`;
        const saidFits = legDepth && legDepth.fitsSaid;
        if (!(saidFits && saidFits.has(key))) {
          if (saidFits) saidFits.add(key);
          warnings.push(`${id} on ${runId}: the ${DIVER.name} is rated to its depth at ${DIVER.mph[0]}-${DIVER.mph[1]} mph, `
                      + `and this leg is fished at ${speedMph} mph — ${speedMph < DIVER.mph[0]
                        ? 'slower, it dives less than the card says' : 'faster, the maker says it dives deeper'}, `
                      + 'by how much nobody has measured.');
        }
      }
    }

    // ── A BAIT BEHIND A TROLLING WEIGHT IS LEADED TO THE DEPTH ASKED FOR, NOT THE LEAD ASKED FOR ──
    //
    // The prompt tells the model, for exactly these baits: "Say what depth you want it at and
    // leave the weight and the lead to the app" (depthNote() in plan-prompt.js). The weight was
    // fitted -- fitInlineWeight() above, off `runsDepthFt` -- and then the model's own `leadFt`
    // was used anyway, a number about a rig it was told not to price.
    //
    // Ryan's 2026-09-26 Wateree plan: R5, the 3/4oz Nichols behind the 2oz weight, asked for at
    // 12-16 ft on 90 ft of lead. 90 ft on that rig is 24-28 ft -- below the 19.7 ft anoxic line
    // measured on that lake -- and the card printed 24-28 on every deep leg. The depth was the
    // model's judgement and the lead is the app's arithmetic; this is the paddle-tail rule from
    // fitJighead() applied to the other bait whose weight the app picks.
    //
    // Only when the model named a depth. Without one there is nothing to fit to, and the lead it
    // gave stands, as it always did.
    const asked = Array.isArray(rod.runsDepthFt) && rod.runsDepthFt.length === 2
      && rod.runsDepthFt.every(Number.isFinite) ? rod.runsDepthFt : null;
    if (inlineOz && !fit && asked) {
      // No longer than he runs. fitInlineWeight() has already said out loud when even the
      // heaviest weight in the box cannot reach the asked depth inside that; the lead stops there
      // and the window below reports the depth it does reach, rather than a lead he will not set.
      const maxLead = FISHING_STYLE.rigging?.maxLeadFt ?? 120;
      const reach = leadWithin(rigged, (asked[0] + asked[1]) / 2, Infinity, speedMph);
      const want = Number.isFinite(reach) ? Math.min(reach, maxLead) : null;
      if (Number.isFinite(want) && want > 0 && want !== leadFt) {
        const was = Number.isFinite(leadFt) && leadFt > 0 ? leadFt : null;
        const at = depthWindow(rigged, { speedMph, leadFt: want });
        // SAID ONCE FOR THE DAY, NOT ONCE A LEG. It is the same fit on every leg fished at the same
        // speed -- a sentence per leg was four copies of one fact on the plan it was written for.
        const key = `${id}|${rod.lure}|${want}|${speedMph}`;
        const saidFits = legDepth && legDepth.fitsSaid;
        if (!(saidFits && saidFits.has(key))) {
          if (saidFits) saidFits.add(key);
          decisions.push(`${id} on ${runId}${saidFits ? ' and every leg after it at this speed' : ''}: `
                      + `a ${rod.lure} ${rod.spreader ? `on the spreader with the ${ozLabel(inlineOz)} weight`
                                                     : `behind the ${ozLabel(inlineOz)} inline weight`} `
                      + `goes on ${want} ft of lead for the ${asked[0]}-${asked[1]} ft the `
                      + `plan asked for, and runs ${at.min}-${at.max} ft on it`
                      + (was ? `. The ${was} ft of lead the plan named runs that rig to `
                               + `${depthWindow(rigged, { speedMph, leadFt: was }).max} ft` : '')
                      + '.');
        }
        leadFt = want;
        forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt };
      }
    }

    // A LEAD OF ZERO IS NOT A LEAD.
    //
    // Ryan's plan of 2026-08-31 quoted `DD2 Crankbait (16-20ft) @ 0ft` on every leg it was on.
    // The model had answered `leadFt: 0` for all three of its lipped baits, and it is easy to see
    // why: rule 7 tells it a bill sets how deep a crankbait runs and no length of lead lifts it,
    // which is true about DEPTH and says nothing about DISTANCE. At 0 ft the bait is at the rod
    // tip, in the boat's wake, which is not a thing to go and do.
    //
    // Nothing caught it. `0` is finite, so the guard below let it through; `depthWindow()` on a
    // rated bait reports the printed band whatever the lead, so the leg read 16-20 ft and every
    // check after it passed. The zero rode all the way to the card.
    //
    // The replacement is not a number anyone made up -- it is `leadForDepth()`, the same function
    // this file already uses to shorten a lead, asked for the depth the bait is built to run. A
    // lead-controlled bait with no lead still cannot be answered here (its window IS the lead, so
    // there is nothing to invert) and falls through to the skip below, as it always did.
    if (!fit && !(Number.isFinite(leadFt) && leadFt > 0)) {
      const rated = depthWindow(lure, { speedMph, leadFt: null });
      const full = rated.claimed && Number.isFinite(rated.max)
        ? leadForDepth(lure, rated.max, speedMph) : null;
      // NO FURTHER BACK THAN HE RUNS. See holdLeadsToTheLine(): 35 ft times the working ratio is
      // 182 ft for a DD4, and nothing measured stands behind that number.
      const want = Number.isFinite(full) ? Math.min(full, MAX_LEAD_FT) : null;
      if (Number.isFinite(want) && want > 0) {
        warnings.push(`${id} on ${runId}: the plan put a ${rod.lure} on `
                    + `${Number.isFinite(leadFt) ? `${leadFt} ft of lead` : 'no lead at all'}. The `
                    + 'bill sets how DEEP it runs, not how far BEHIND the boat it is — at the rod '
                    + `tip it is in the wake. Let out ${want} ft, `
                    + (want < full ? 'the most you run.'
                                   : `which is what it takes to work a bait rated to ${rated.max} ft.`));
        leadFt = want;
        forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt };
      }
    }
    // A BAIT THE LEAD SETS, ASKED FOR A DEPTH AND GIVEN NO LEAD, IS LEADED TO THAT DEPTH.
    //
    // Ryan's Moultrie plan for 12/21: R5, the A-rig on five 1/2 oz heads, asked for 22-26 ft with `leadFt: null`. The
    // card printed 22-26 ft and a blank lead, while the plan's own words said the app's lead holds the A-rig off the
    // bottom. The depth was asked for, so there is something to invert: the lead is the app's arithmetic, as for a bait
    // behind a weight above, and the checks below (the bottom, the anoxic line) still shorten it.
    if (!fit && asked && !(Number.isFinite(leadFt) && leadFt > 0)
        && depthWindow(rigged, { speedMph, leadFt: null }).mode === 'lead') {
      const reach = leadWithin(rigged, (asked[0] + asked[1]) / 2, Infinity, speedMph);
      const want = Number.isFinite(reach) ? Math.min(reach, MAX_LEAD_FT) : null;
      if (Number.isFinite(want) && want > 0) {
        const at = depthWindow(rigged, { speedMph, leadFt: want });
        const key = `${id}|${rod.lure}|no lead|${want}|${speedMph}`;
        const saidFits = legDepth && legDepth.fitsSaid;
        if (!(saidFits && saidFits.has(key))) {
          if (saidFits) saidFits.add(key);
          decisions.push(`${id} on ${runId}${saidFits ? ' and every leg after it at this speed' : ''}: `
                      + `the plan asked for the ${rod.lure}${rigWords} at ${asked[0]}-${asked[1]} ft and named no `
                      + `lead. ${want} ft of lead runs it ${at.min}-${at.max} ft (${at.depthFrom
                        ? `${at.depthFrom}: an estimate` : "the app's number"}, not measured on your boat).`);
        }
        leadFt = want;
        forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt };
      }
    }
    if (!Number.isFinite(leadFt)) continue;
    // AND NO LEAD THE APP WORKED OUT ITSELF GOES PAST IT EITHER. The model's own leads were held
    // to the line for the whole day before any leg was built (holdLeadsToTheLine()); what can still
    // be longer here is a lead this function computed -- a head that cannot make the depth inside
    // the line, which fitJighead() has already said out loud. The lead stops at the line and the
    // window below reports the depth it does reach there.
    if (leadFt > MAX_LEAD_FT) {
      leadFt = MAX_LEAD_FT;
      forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt };
    }
    // A fitted head is reported whether or not anything else about this leg had to move. It is
    // the number Ryan asked for and could not find: `jigWeight` was an empty string on every row
    // of every plan, because nothing had ever chosen one.
    if (fit) forThisLeg[id] = { ...(onDiver ? { diver: true } : {}), jigheadOz: fit.weightOz, leadFt };

    // ── AND NEVER UNDER THE ANOXIC LINE ──────────────────────────────────────────────────────────
    //
    // The oxygen floor is a MEASURED depth -- `oxygenFloorFt()` off the lake's own profile, the
    // same number the prompt's bait gate and the depth band's "clamped ... to the 19.7 ft anoxic
    // line" stand on. Nothing lives under it, so a bait whose deep end is below it is fishing
    // empty water. The band was clamped and the gate filtered, and then the lead that decides
    // where the bait actually runs was never checked against it: R5 on Ryan's 2026-09-26 Wateree
    // plan ran 24-28 ft on a lake measured anoxic below 19.7.
    //
    // Only a bait that lead can lift. A bill sets its own depth; trollableBaits() already refuses one
    // that can only fish below the floor, and one that merely reaches past it is not moved here.
    // No floor measured, nothing checked -- an absent input does not become a constraint.
    const oxy = Number(legDepth && legDepth.oxygenFloorFt);
    let underOxygenFrom = null;
    if (Number.isFinite(oxy) && oxy > 0 && Number.isFinite(leadFt) && leadFt > 0) {
      const at = depthWindow(lure, { speedMph, leadFt });
      if (at.mode === 'lead' && Number.isFinite(at.max) && at.max > oxy) {
        const up = leadWithin(lure, oxy, oxy, speedMph);
        if (Number.isFinite(up) && up > 0 && up < leadFt) {
          underOxygenFrom = { leadFt, max: at.max };
          const nw = depthWindow(lure, { speedMph, leadFt: up });
          decisions.push(`${id} on ${runId}: a ${rod.lure}`
                      + rigWords
                      + `${fit ? ` on a ${ozLabel(fit.weightOz)} head` : ''} on ${leadFt} ft of `
                      + `lead would run to ${at.max} ft, under the ${oxy} ft anoxic line measured `
                      + `on this water — nothing lives down there. Shortened to ${up} ft, which `
                      + `runs it ${nw.min}-${nw.max} ft.`);
          leadFt = up;
          forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt };
        }
      }
    }

    const w = depthWindow(lure, { speedMph, leadFt });

    // A BAIT WITH NO RUNNING DEPTH IS NOT A QUIET PASS, IT IS A ROD FISHING NOTHING.
    //
    // This was `continue` — silence — and silence is how a Fluke ended up on the starboard troll
    // rod for all three legs of Ryan's 2026-08-30 Wateree day. It is `trollable: false` in his own
    // inventory and `technique: 'Cast only'` in LURE_KNOWLEDGE, and nothing between the model and
    // the water said either of those out loud. His question when he found it: "and if it is
    // weightless you think a fluke at 2mph is even going to sink?" It does not. It planes.
    if (w.mode === 'none') {
      warnings.push(`${id} on ${runId}: a ${rod.lure} is a CAST-ONLY bait. It planes at `
                  + `${speedMph} mph instead of sinking, so it has no running depth and no lead `
                  + `puts it at one — that rod is fishing nothing on this leg.`);
      continue;
    }

    // SAME SYMPTOM, OPPOSITE ANSWER. A cast-only bait planing is a bait in the wrong place; a
    // spoon planing is a weight that is not on it, and the fix is in the tackle box. This branch
    // should be unreachable in practice -- `fitInlineWeight` runs above and supplies one -- so
    // reaching it means the box is empty or the fit refused, and that is worth saying rather
    // than falling through into a `continue` that reports nothing.
    if (w.mode === 'needs_weight') {
      warnings.push(`${id} on ${runId}: a ${rod.lure} has no inline trolling weight on it — `
                  + `${w.reason}. That rod is fishing the top of the water column on this leg.`);
      continue;
    }
    if (!Number.isFinite(w.max)) continue;

    // The model also CLAIMS a running depth. Nothing has ever checked that claim against the
    // lead it asked for in the same breath, and the two can disagree by a lot.
    //
    // THE TOLERANCE IS FOR AN ESTIMATE, AND A RATED BAIT IS NOT ONE. `> 4` exists because a
    // lead-controlled window is computed by inverting leadForDepth() numerically, so the model
    // being a couple of feet off is noise. A bait whose depth comes off the box is not estimated
    // at all -- `depthWindow()` marks it `claimed: true` and returns the manufacturer's own pair
    // -- so any restatement of it is the model writing a number nobody measured.
    //
    // Ryan, 2026-09-06, on an MR Crankbait the inventory rates 6-12 ft, printed on the card as
    // "6-10ft": "you want me to fish at 6-10 ft but give me a bait that is probably going to run
    // closer to 12". |10 - 12| is 2, so the tolerance swallowed it and the invented number went
    // to the card. On a rated bait the test is equality, which is not a threshold at all.
    const claimedTol = w.claimed === true ? 0 : 4;
    // Not when the anoxic line moved it: that decision above already names both numbers and why,
    // and "going with the app's number" beside it would be the same change said twice.
    if (!underOxygenFrom && Array.isArray(rod.runsDepthFt) && Number.isFinite(rod.runsDepthFt[1])
        && Math.abs(rod.runsDepthFt[1] - w.max) > claimedTol) {
      // "GOING WITH THE MEASURED NUMBER" WAS A LIE THIS FILE TOLD ABOUT ITS OWN ARITHMETIC.
      //
      // Nothing measured it. lure-knowledge.js says so three times in its own header -- "working
      // values, not measurements", "STILL UNCALIBRATED" -- and then this line called the output
      // measured and used that standing to overrule the model. The app's number is still the one
      // to go with, because it is at least computed from the lead and the rig rather than
      // recalled; but it is computed, and on the one rig Ryan has put a number to, it is his.
      // SETTLED, NOT WRONG. The model quoted a depth, the app worked the real one out of lead,
      // speed and weight, and the sentence ends "going with the app's number". There is nothing
      // in it for him to do, and there were three of these on his 2026-09-21 plan.
      decisions.push(`${id} on ${runId} says it runs to ${rod.runsDepthFt[1]} ft, but `
                  + `${leadFt} ft of lead at ${speedMph} mph`
                  + rigWords
                  + `${fit ? ` on a ${ozLabel(fit.weightOz)} head` : ''} puts a ${rod.lure} at `
                  + `${w.max} ft — going with the app's number, worked from ${w.controlledBy}`
                  + `${w.depthFrom ? ` (${w.depthFrom})` : ''}`);
      forThisLeg[id] = { ...(forThisLeg[id] || {}), runsDepthFt: [w.min, w.max] };
    }

    // ── THE APP'S NUMBER, RECORDED WHETHER OR NOT ANYTHING IS WRONG ────────────────────────
    //
    // `runsDepthFt` was written only inside the two failure branches, so the one case where the
    // computed window was never kept was the case where nothing was the matter with it. The card
    // then printed whatever the model had written in the spread row. Ryan, 2026-09-06, reading a
    // row that said 6-10 ft under a bait the inventory rates 6-12: "you want me to fish at 6-10
    // ft but give me a bait that is probably going to run closer to 12". Neither number came
    // from here; depthWindow() had both ends and was not asked.
    if (!(forThisLeg[id] && forThisLeg[id].runsDepthFt)) {
      forThisLeg[id] = { ...(forThisLeg[id] || {}),
                         runsDepthFt: [w.min, w.max], depthClaimed: w.claimed === true };
    }

    // ── TOO DEEP WAS CAUGHT AND TOO SHALLOW WAS INVISIBLE ──────────────────────────────────
    //
    // Everything else in this function asks one question: is the bait deeper than the bottom.
    // Nothing has ever asked whether it is anywhere near the FISH. On the Sep 6 Wateree plan the
    // legs were 26-36, 15-25, 21-31 and 39-49 ft of water and the port rod on four of the five
    // was a 6-12 ft crankbait -- twenty to thirty feet above the band, with no warning of any
    // kind, because it was not dragging.
    //
    // An interval test, not a threshold: the bait's window and the fish band either overlap or
    // they do not. And it is a WARNING, not a refusal -- a shallow bait at first light is a real
    // choice, which is why lightPromptBlock() exists. It states the two numbers and lets the
    // plan justify itself.
    //
    // Skipped entirely when the band is not a fish depth. `fishDepthWasStated()` decides that,
    // and when it is false the band is the depth of the WATER -- "above the fish" would be a
    // claim about a quantity nobody measured.
    //
    // AND WHEN THE BAND IS THE TABLE'S FISH RANGE, it is checked too and SAYS it is the table's --
    // see `fromTable` in assemblePlan(). A water depth is still never treated as a fish depth.
    if (fish && (fish.stated || fish.fromTable) && Array.isArray(fish.bandFt)
        && fish.bandFt.length === 2 && Number.isFinite(w.min) && Number.isFinite(w.max)) {
      const [fMin, fMax] = fish.bandFt;
      if (Number.isFinite(fMin) && Number.isFinite(fMax) && (w.max < fMin || w.min > fMax)) {
        const where = fish.stated
          ? `the fish are ${fMin}-${fMax} ft on this water`
          : `the built-in table puts the fish at ${fMin}-${fMax} ft on this lake (the research here `
            + 'gives the water depth, not the fish depth)';
        const light = legLight && legLight.state
          ? ` This leg starts ${legLight.from} in ${legLight.low ? 'low light' : 'full light, NOT low light'}.`
          : '';
        warnings.push(`${id} on ${runId}: a ${rod.lure} works ${w.min}-${w.max} ft and ${where}. `
                    + `Those do not overlap, so this rod is fishing `
                    + `${w.max < fMin ? `${Math.round(fMin - w.max)} ft ABOVE`
                                      : `${Math.round(w.min - fMax)} ft BELOW`} them.${light} Say `
                    + `why in the leg's notes or put a different bait on it.`);
      }
    }

    // ── AND WHETHER THE LIGHT ON THIS LEG IS THE LIGHT THE BAIT'S OWN RECORD NAMES ──────────
    //
    // Ryan, 2026-09-15: "make sure that the app is light aware through out the whole day... so that
    // techniques that work in low light or colors that should be used during low light are known".
    // The light is now measured per leg -- see lightOn() above -- and five of the baits in his bag
    // carry a light in their own recorded technique ('Surface troll at dawn'). Nothing had ever
    // compared the two.
    //
    // IT QUOTES THE RECORD AND ASSERTS NOTHING. Those technique lines are unsourced free text, the
    // standing problem with lure-knowledge.js, so the app is not entitled to say "topwater is a
    // low-light bait" -- only that its own note says dawn and this leg is measured not to be. That
    // is the shape Ryan asked for on the shoal the day before: "flag the rise and let me decide."
    //
    // And it is not a refusal in either direction. His own words on the case this must not get
    // wrong: "if it was an overcast day then topwater all day might be ok... i still say might
    // because you just never know with fish". An overcast leg IS low light here, by the sky rather
    // than the hour, so on that day this says nothing at all -- which is the point of measuring the
    // light instead of reading the clock.
    if (legLight && legLight.state) {
      const named = lightWindowFor(lure);
      const agrees = named ? lightAgrees(legLight, named.kinds) : null;
      if (agrees === false) {
        const sky = legLight.skyWord
          ? `${legLight.skyWord}${legLight.cloudPct != null ? ` at ${legLight.cloudPct}% cloud`
                                                           : ''}`
          : 'no sky forecast for that hour';
        warnings.push(`${id} on ${runId}: the app's own recorded technique for a ${rod.lure} is `
                    + `"${named.says}", and this leg starts ${legLight.from} in ${legLight.state} `
                    + `— ${sky}, so ${legLight.low ? 'low light' : 'NOT low light'}`
                    + `${legLight.changesTo ? `, turning ${legLight.changesTo} at `
                                            + `${legLight.changesAt}` : ''}. That note has no `
                    + `source behind it and this is not a refusal — say why the bait suits this `
                    + `light, or put it on a leg whose light it does.`);
      }
    }

    // ── ONE FLOOR, AND IT IS THE ONE THE LEG SUSTAINS ───────────────────────────────────────────
    //
    // `ceilingFt` is `maxRunDepthFt`, and since 2026-09-21 that is the shallowest depth two
    // consecutive soundings both clear -- and `depthMinFt` on the leg is now the SAME number.
    //
    // This function briefly carried both, refusing on the sustained floor while flagging the rise
    // against the shallowest single sounding. Ryan killed that split the same day: *"if the card
    // tells me that the shallowest is 2 feet i am going to question the baits being assigned...
    // the water is either 2 ft under my bait or it is not... it cannot be both"*. Two numbers for
    // one question is the app contradicting itself on the card he rigs from.
    //
    // SO A RISE IS A RISE ONLY WHERE TWO STATIONS AGREE IT IS. A lone sounding is not flagged and
    // not refused on, because 13 of 2,550 Congaree stations read 6 ft or more shallower than the
    // pack's own depth areas under the same point and nothing in the profile marks which 13 --
    // see sustainedMin() in plan-pieces.js. A shoal across 100 m survives into `ceilingFt` and is
    // flagged below exactly as before.
    //
    // ── AND A LEAD BAIT WHOSE DEEP END IS THE FLOOR IS ON THE BOTTOM, NOT CLEAR OF IT ─────────
    //
    // This read `if (w.max <= ceilingFt) continue;`, so a bait that ran to exactly the floor was
    // never lifted, while the card, asking bottomGapFt(), printed gap 0, taps, "rides right on the
    // 24 ft rise". Ryan's 10/5 Rowland plan (built 10/4): the 4" lipless on L1 on 100 ft, 20-24 over
    // a 24 ft floor, and the A-rig on L2 on 115 ft, 19-23 over 23 -- the hole the whole-pass rule
    // closed for a bait deeper than the floor, left open for one that lands on it. Asked to fix it:
    // *"you can fix the little things you found"*. A lead bait now has to be the foot off the bottom
    // the card can print as up. A bill bait whose deep end is the floor is left alone: `cannotUse`
    // offers it on that floor (`w.max > ceilingFt` there), and no lead lifts a bill anyway.
    const onFloor = w.max <= ceilingFt;
    if (onFloor && (w.mode !== 'lead' || bottomGapFt(ceilingFt, w.max) >= 1)) continue;

    // AIMING AT THE CEILING IS NOT CLEARING IT, and the first version of this did exactly that.
    //
    // `leadForDepth()` places the CENTRE of the window at the depth asked for; `depthWindow()`
    // reports a band either side. Measured on a 3" Lipless Crankbait: leadForDepth(18 ft, 2.0) is
    // 95 ft of lead, and 95 ft of lead runs **16-20 ft**. So asking for the ceiling leaves the
    // bottom of the bait's range 2 ft BELOW the shallowest water -- still dragging, and now with
    // a warning saying it had been fixed, which is worse than not fixing it.
    //
    // So the target walks down until the WINDOW clears, because that is the thing that has to be
    // true. Eight passes is far more than the band ever needs and bounds it against a lure whose
    // ratio makes it not converge.
    // Taken as a function because it is asked twice now: once for the lead that clears the water
    // the leg sustains (the correction below) and once for the lead that clears the rise (the flag
    // above). Same walk, different depth.
    // ── AND "CLEARS" MEANS OFF THE BOTTOM, NOT ON IT ────────────────────────────────────────────
    //
    // This walked until `got.max <= clear` -- the bait's deep end EQUAL to the shallowest water --
    // and the warning then said "shortened the lead to 42 ft so it clears". The card, reading the
    // same two numbers, said gap 0, taps, "rides right on the 14 ft rise". Ryan's 2026-09-26
    // Wateree plan carried nine of those, a 3/4oz bucktail "cleared" onto a 6 ft rise among them.
    //
    // So it walks until bottomGapFt() -- the card's own gap -- is at least a foot. That is not a
    // safety margin anybody chose: it is the smallest gap the card can print as "up", in the foot
    // the depth window is reported in. Each step aims the deep end half a foot under the water,
    // which is where that rounding turns a gap into a foot.
    const leadClearing = (clear) => {
      if (!Number.isFinite(clear) || clear <= 0) return null;
      for (let target = clear, i = 0; i < 8 && target > 0; i++) {
        const lead = leadForDepth(lure, target, speedMph);
        if (!Number.isFinite(lead) || lead <= 0) return null;
        const got = depthWindow(lure, { speedMph, leadFt: lead });
        if (!Number.isFinite(got.max)) return null;
        if (bottomGapFt(clear, got.max) >= 1) return lead;
        target -= Math.max(1, got.max - (clear - 0.5));
      }
      return null;
    };
    const shorter = leadClearing(ceilingFt);
    // On the floor rather than under it, and no shorter lead found: left as it was, not called the
    // wrong bait for a pass its deep end only touches.
    if (onFloor && !(shorter && shorter < leadFt)) continue;

    // Lead-controlled baits can be brought up by shortening the lead. A lipped or weighted bait
    // that dives on its own cannot, and there the honest answer is that it is the wrong bait for
    // this leg -- said plainly rather than corrected into something it is not.
    // ── ONE BAIT FOR THE WHOLE PASS: IT CLEARS THE SHALLOWEST WATER THE PASS SUSTAINS ───────────
    //
    // Ryan, 2026-10-01, asked whether to switch to this: *"sure go ahead"*. His words that set it:
    // *"a bait that can't clear shallow is a bait that is lost... either we have to use a bait that
    // works for the whole pass or break that pass up"* (2026-09-27, and splitting was measured out:
    // 39 passes and 38 bait changes over 10 legs), and his 8/30 rule, *"One run only if one bait
    // covers it."*
    //
    // WHAT IT REPLACES. From 2026-09-14 a lead bait that cleared the leg's MEDIAN kept the lead he
    // set and the rise was flagged with the lead that would clear it (*"flag the rise and let me
    // decide"*, on a lipless pulled off 17 ft to 11 across an 11-25 ft pass with a median of 20).
    // Then on 9/27 he read what the flag does on the water: *"warning me does what exactly... does
    // it tell me exactly when i am supposed to reel the bait in?"* It could not.
    //
    // WHY IT IS CHEAP NOW. The 9/14 pass had 9 ft between its median and its floor, and the old
    // Murray hump and ledge passes ran 10 -> 56 -> 14 ft. The 9/27 rebuild put the ceiling back on
    // those, and measured on the rebuilt lanes (`_scratch\rise_count_1001.mjs`) a pass's median sits
    // a typical 2-3 ft over its sustained floor, 9 in 10 within 5-6 ft: Wateree, Murray, Marion and
    // Greenwood, 15,144 fitted lanes, 9 of them 10 ft or more. So clearing the whole pass costs a
    // bait a few feet, and in exchange nothing on the card is dragging.
    //
    // THE FLOOR IS STILL THE SUSTAINED ONE. A lone sounding is not a rise (see "ONE FLOOR" above),
    // so a bait is never pulled up for one station the next one does not agree with.
    const medianFt = Number(legDepth && legDepth.medianFt);
    if (w.mode === 'lead' && shorter && shorter < leadFt) {
      // THE SENTENCE SAYS WHERE THE BAIT ENDS UP, in the same foot the card's clearance row prints,
      // so "clears" is never said about a bait that is on the bottom. See bottomGapFt().
      const nw = depthWindow(lure, { speedMph, leadFt: shorter });
      const gap = bottomGapFt(ceilingFt, nw.max);
      // SETTLED BY THE APP, SO IT IS SAID WITH THE OTHER THINGS THE APP SETTLED. Under the
      // whole-pass rule this is the ordinary case rather than the exception, and the leg card
      // prints the shortened lead; there is nothing in it for him to act on.
      decisions.push(`${id} on ${runId}: a ${rod.lure}`
                  + rigWords
                  + `${fit ? ` on a ${ozLabel(fit.weightOz)} head` : ''} `
                  + `on ${leadFt} ft of lead at ${speedMph} mph runs to ${w.max} ft, and this leg `
                  + `comes up to ${ceilingFt} ft${today} with a median of `
                  + `${Number.isFinite(medianFt) ? `${medianFt} ft` : 'no median on the pack'} — `
                  + `one bait for the whole pass, so the lead is shortened to `
                  + `${shorter} ft, which runs it ${nw.min}-${nw.max} ft: ${gap} ft off the bottom `
                  + `at the shallowest`);
      forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt: shorter,
                         runsDepthFt: Number.isFinite(nw.max) ? [nw.min, nw.max]
                                                              : (forThisLeg[id] || {}).runsDepthFt };
    } else if (w.mode === 'lead' && Number.isFinite(medianFt) && medianFt > ceilingFt
               && (() => { const m = leadClearing(medianFt); return m && m < leadFt; })()) {
      // ── NO LEAD CLEARS THE PASS: THE WRONG BAIT FOR IT, AND STILL NOT LEFT 30 FT DOWN ─────────
      //
      // Ryan's 2026-09-27 Murray plan, Leg 8: 1.5 ft at its shallowest that morning and 5.5 ft in
      // the middle, and a 1 oz swimbait left on 114 ft of lead running 26-30 ft -- in the mud the
      // whole pass, with a warning saying so. Under the whole-pass rule nothing that cannot clear
      // the pass belongs on it, so the sentence says that first. The lead still comes up to the
      // median, so a bait put out anyway is not printed at a lead set for 30 ft.
      const toMedian = leadClearing(medianFt);
      const nw = depthWindow(lure, { speedMph, leadFt: toMedian });
      warnings.push(`${id} on ${runId}: a ${rod.lure}`
                  + rigWords
                  + `${fit ? ` on a ${ozLabel(fit.weightOz)} head` : ''} `
                  + `runs to ${w.max} ft on ${leadFt} ft of lead at ${speedMph} mph, and this leg `
                  + `comes up to ${ceilingFt} ft${today} with a median of ${medianFt} ft. No lead `
                  + `keeps it off the shallowest water — it is the wrong bait for this pass. If it `
                  + `goes out anyway, the lead is shortened to ${toMedian} ft, which runs it `
                  + `${nw.min}-${nw.max} ft over the water the pass mostly is, and it will find the `
                  + `shallow part`);
      forThisLeg[id] = { ...(forThisLeg[id] || {}), leadFt: toMedian,
                         runsDepthFt: Number.isFinite(nw.max) ? [nw.min, nw.max]
                                                              : (forThisLeg[id] || {}).runsDepthFt };
    } else {
      // A LEAD BAIT CAN BE LIFTED, SO "LEAD WILL NOT LIFT IT" WAS FALSE ABOUT IT. What is true is
      // that no lead leaves it off this bottom -- on 2.6 ft of water, say -- and it is still the
      // wrong bait for the pass. A bill bait keeps the sentence it always had.
      warnings.push(`${id} on ${runId}: a ${rod.lure} runs to ${w.max} ft and the shallowest water `
                  + `on this leg is ${ceilingFt} ft${today}. `
                  + (w.mode === 'lead'
                      ? `No lead the app can set keeps it off that bottom`
                      : `Its depth is ${w.controlledBy}, so lead will not lift it`)
                  + ` — it is the wrong bait for this pass`);
    }
  }
  return Object.keys(forThisLeg).length ? forThisLeg : null;
}

/**
 * THE WINDOW A ROD IS FISHING ON THIS LEG, AND WHAT SETS IT.
 *
 * Read by sonarContingency() and by the wood rule (plan-wood.js), so the two can never disagree about
 * how deep one rod runs on one leg. It was sonarContingency()'s inner `windowFor()`, moved out whole.
 *
 * The numbers prefer capBaitDepth()'s answer, because on a deployed rod the cap may have shortened
 * the lead for this leg's ceiling and the bag's lead is then not what is behind the boat.
 *
 * `mode` NEVER comes from the cap. The first cut of this read it as "did the cap write a leadFt",
 * which is a question about whether this leg was shallow, not about what controls the bait -- so
 * the identical rod reported lead-controlled while it sat on the bench and NOT lead-controlled the
 * moment it was deployed, and leg 3 of Ryan's 2026-09-18 Congaree day said "nothing else in the
 * boat reaches them" over 13 ft of water while holding two lead-controlled baits that more line
 * would have taken straight down to the fish. What controls a bait is a property of the bait:
 * depthWindow() answers it ('lead', 'surface', a rated bill), and it is asked every time.
 *
 * @returns {{min:number, max:number, mode:string}|null} null when the lure does not resolve, or
 *          neither the cap nor depthWindow() gives a pair.
 */
/** A rod's bait as it is rigged on a leg: capBaitDepth()'s fit (`fit`) over what the rod itself carries. */
function riggedOnLeg(lure, rod, fit) {
  return asRigged(lure, {
    diver: !!(rod.diver || (fit && fit.diver)),
    jigheadOz: fit && fit.jigheadOz != null ? fit.jigheadOz : null,
    inlineWeightOz: (fit && fit.inlineWeightOz) ?? (Number(rod.inlineWeightOz) > 0 ? Number(rod.inlineWeightOz) : null),
    snapWeightOz: (fit && fit.snapWeightOz) ?? (Number(rod.snapWeightOz) > 0 ? Number(rod.snapWeightOz) : null),
  });
}

/**
 * THE LINE OUT IN WHOLE COLOURS (1/2/27). Ryan, 12/31: "no half of a color is difficult to judge... can we just use full
 * colors to get close?", and 1/2, of the list it was on: "lets do that build and the other fixes mentioned above". So a
 * rod's lead on a leg (capBaitDepth()'s `fit`, else the rod's own) goes to the nearest whole colour of his 10 m colour
 * line where the bait still rides a foot off the leg's shallowest water (`ceilingFt`, with the card's own gap,
 * bottomGapFt()), else the whole colour under it, never past the most line he runs, and its depth is worked again at that
 * line as he rigs it. {leadFt, colours, runsDepthFt?}; null with no lead, or where no whole colour keeps it off the
 * bottom (the lead stays in feet as fitted).
 */
export function wholeColourLead(rod, fit, speedMph, lureByName, ceilingFt) {
  if (!rod || typeof lureByName !== 'function') return null;
  const lure = lureByName(rod.lure);
  const leadFt = Number((fit && fit.leadFt) ?? rod.leadFt);
  if (!lure || !(leadFt > 0)) return null;
  const rigged = riggedOnLeg(lure, rod, fit);
  const most = Math.max(1, Math.floor((FISHING_STYLE.rigging?.maxLeadFt ?? 120) / COLOUR_FT + 0.05));
  const near = Math.min(most, Math.max(1, Math.round(leadFt / COLOUR_FT)));
  const down = Math.min(most, Math.max(1, Math.floor(leadFt / COLOUR_FT + 0.05)));
  for (const n of [...new Set([near, down])]) {
    const w = depthWindow(rigged, { speedMph, leadFt: n * COLOUR_FT });
    const clears = !(Number(ceilingFt) > 0) || !Number.isFinite(w.max) || bottomGapFt(ceilingFt, w.max) >= 1;
    if (clears) {
      return { leadFt: Math.round(n * COLOUR_FT), colours: n,
               ...(Number.isFinite(w.min) && Number.isFinite(w.max) ? { runsDepthFt: [w.min, w.max] } : {}) };
    }
  }
  return null;
}

/**
 * THE ROD HE SWAPS IN, ON A LEG: {leadFt, runsFt} -- the lead capBaitDepth() fitted it where it moved it (`fit`), else the
 * rod's own, and the depth it runs there as he rigs it (its weight, head, diver or snap weight). Null with no lead.
 */
export function swapLineOut(rod, fit, speedMph, lureByName) {
  if (!rod || typeof lureByName !== 'function') return null;
  const lure = lureByName(rod.lure);
  const leadFt = Number((fit && fit.leadFt) ?? rod.leadFt);
  if (!lure || !(leadFt > 0)) return null;
  if (fit && Array.isArray(fit.runsDepthFt) && fit.runsDepthFt.every(Number.isFinite)) return { leadFt, runsFt: fit.runsDepthFt };
  const w = depthWindow(riggedOnLeg(lure, rod, fit), { speedMph, leadFt });
  return Number.isFinite(w.min) && Number.isFinite(w.max) ? { leadFt, runsFt: [w.min, w.max] } : { leadFt };
}

export function rodWindowOnLeg(rod, rodPlan, speedMph, lureByName) {
  if (!rod || typeof lureByName !== 'function') return null;
  const lure = lureByName(rod.lure);
  if (!lure) return null;
  const planned = rodPlan && rodPlan[rod.id] ? rodPlan[rod.id] : null;
  const leadFt = (planned && planned.leadFt) ?? rod.leadFt;
  const headed = planned && planned.jigheadOz ? { ...lure, weightOz: planned.jigheadOz } : lure;
  const w = depthWindow(rod.diver && DIVER ? withDiver(headed) : headed, { speedMph, leadFt });
  const pair = planned && Array.isArray(planned.runsDepthFt)
               && planned.runsDepthFt.every((v) => Number.isFinite(v))
    ? planned.runsDepthFt : (Number.isFinite(w.min) && Number.isFinite(w.max) ? [w.min, w.max]
                                                                             : null);
  // Behind the diver on all the line it is counted for, more line does not go deeper (depthWindow()), so it is said.
  return pair ? { min: pair[0], max: pair[1], mode: w.mode, ...(w.diver && w.atCeiling ? { diverAtLine: true } : {}) } : null;
}

/**
 * WHAT THE PAIR IN THE WATER REACHES, AND WHAT IS IN THE BOAT THAT REACHES PAST IT.
 *
 * ── WHY THIS EXISTS AT ALL ────────────────────────────────────────────────────────────────────
 *
 * Ryan, 2026-09-18, on the day the app stopped claiming a fish depth it had no evidence for:
 * *"which is actually ok for it not to have a depth... as long as the app still routes over the
 * holes with a bait that is appropriate for that reach of river... if i go over a hole and see that
 * the fish are much deeper than what my current bait can do i can always turn around run back the
 * other way with a different rod... the plan is a mechanism to get me onto the fish with a high
 * probability of catching... but it can't know exactly where the fish are... if someone could invent
 * that they would be an instant billionaire... but i have the electronics on the kayak to tell me if
 * i need to change something... but a note in the plan that says hey check your sonar if fish are
 * deeper than x change to this bait... something like that"*
 *
 * The 93sv is the only instrument in this whole system that measures where the fish actually are.
 * Everything upstream of it -- the chart, the profile, the research band -- is where they PROBABLY
 * are. So the plan's job on a leg is not to be right about the depth; it is to hand him the two
 * numbers he needs the moment the sounder disagrees with it: how deep what is behind the boat
 * reaches, and which rod standing behind the seat reaches further.
 *
 * ── EVERY NUMBER IN HERE IS ALREADY OWNED ─────────────────────────────────────────────────────
 *
 * `x` is not a threshold anybody picked. It is the deeper end of the pair that is in the water,
 * which capBaitDepth() has already computed for this leg at this leg's speed with this leg's lead
 * (`rodPlan[id].runsDepthFt`), and which falls back to depthWindow() on the bag's own lead for a rod
 * the cap never had to touch. The rods offered are the rest of HIS loadout, priced through the same
 * depthWindow() at the same speed. Nothing here invents a number, and nothing here re-rigs a rod:
 * a bait that planes, or that wants an inline weight it has not been given, reports a null max and
 * is left out rather than talked up.
 *
 * `controlledBy` comes along because it is the difference between two answers he can act on. A
 * lead-controlled bait goes deeper on more line, with no rod change at all; a lipped bait's bill
 * sets its depth and no amount of line moves it. Telling him to swap rods when letting out line
 * would do is a worse answer than saying nothing.
 *
 * Returns undefined when the pair in the water has no measurable depth between them, because then
 * there is no `x` and the sentence would be about nothing.
 *
 * @param {Array}  rods         the loadout -- every rod in the boat, not just the two deployed
 * @param {object} deploy       { port, starboard } rod ids for this leg
 * @param {object|null} rodPlan capBaitDepth()'s per-leg answer, keyed by rod id
 * @param {number} speedMph     the leg's WATER speed, the same one capBaitDepth was priced at
 * @param {function} lureByName
 *
 * The water on the leg is deliberately NOT carried in here. The card already prints the leg's own
 * depth range, and how much more lead the shallow end of a leg leaves him is the call capBaitDepth()
 * hands to him on purpose -- "flag the rise and let me decide" -- not a number to re-answer here.
 */
function sonarContingency(rods, deploy, rodPlan, speedMph, lureByName) {
  if (typeof lureByName !== 'function' || !deploy) return undefined;
  const out = [deploy.port, deploy.starboard].filter(Boolean);

  // The window a rod is fishing on THIS leg, and what sets it. See rodWindowOnLeg().
  const windowFor = (rod) => rodWindowOnLeg(rod, rodPlan, speedMph, lureByName);

  const inWater = [];
  for (const id of out) {
    const rod = rods.find((r) => r.id === id);
    const w = rod && windowFor(rod);
    if (w) inWater.push({ rodId: id, lure: rod.lure, runsDepthFt: [w.min, w.max], mode: w.mode,
                          ...(w.diverAtLine ? { diverAtLine: true } : {}) });
  }
  if (!inWater.length) return undefined;

  const pairFt = [Math.min(...inWater.map((r) => r.runsDepthFt[0])),
                  Math.max(...inWater.map((r) => r.runsDepthFt[1]))];
  const floorFt = pairFt[1];

  const bench = [];
  for (const rod of rods) {
    if (out.includes(rod.id)) continue;
    const w = windowFor(rod);
    if (!w || !(w.max > floorFt)) continue;
    bench.push({ rodId: rod.id, lure: rod.lure, runsDepthFt: [w.min, w.max],
                 // The one fact that decides whether he swaps a rod or just lets line out.
                 leadWillGoDeeper: w.mode === 'lead' && !w.diverAtLine });
  }
  bench.sort((a, b) => a.runsDepthFt[1] - b.runsDepthFt[1]);

  const everyMax = [...inWater, ...bench].map((r) => r.runsDepthFt[1]);
  return {
    pairFt,
    // "check your sonar if fish are deeper than x" -- x, and it is the pair's own floor.
    ifDeeperThanFt: floorFt,
    // Can the pair itself be sent deeper on more line, before any rod comes out of the holder?
    pairLeadWillGoDeeper: inWater.some((r) => r.mode === 'lead' && !r.diverAtLine),
    // BOTH RODS WORKED ON TOP, which makes "if the sounder puts fish below 1 ft" a sentence about
    // nothing -- they are always below 1 ft. depthWindow() calls this mode 'surface' itself, so the
    // case is read off the bait and not off a depth anybody chose to call shallow.
    pairSurfaceOnly: inWater.every((r) => r.mode === 'surface'),
    reach: bench,
    deepestInBoatFt: Math.max(...everyMax),
  };
}

/**
 * THE DEPTH LADDER: FISH AT -> WHICH TWO RIGGED RODS, AT WHAT SPEED. One per troll leg.
 *
 * Ryan, 2026-11-09: "one day on the lake doesn't help us get depths of fish... for a-rigs or spoons it is simple to slow
 * down to drop the baits lower... but for plans that call for deep diving crank baits i can't make them just drop... so
 * we need to write the plan to have options that fit what i see on the sounder". Then, of the DD4: "the dd4 doesn't get
 * as low as it says... i let out all the line almost and wasn't getting bites", and his rule: "honestly for 25 and down
 * the safest bet is slowing down an a-rig, spoon, paddletail, or bucktail". The on-the-water tap was put to him and
 * dropped (*"lets skip number 3"*); the sonar is read after the trip.
 *
 * A row is a 5 ft band of fish depth and the pair that fishes it at one speed:
 *   - only rods this plan rigged to troll, each on this leg's own lead (held to the line he runs), head and weight;
 *   - 25 ft and deeper: only his four (DEEP_TYPES), slowed; a crankbait is never the answer there (his rule);
 *   - shallower: a crankbait counts at the shallow end of its box (the app's rule since 8/30) at a speed it dives at;
 *   - a weighted bait counts where the middle of its window sits in the band at that speed (the app's speed curve,
 *     MINE, not measured; the lead is a guess, so the speed is the lever he has);
 *   - no bait's deep end goes past this leg's shallowest water (the whole-pass rule, SETTLED 10/1);
 *   - never under 0.75 mph (his motor at 1%), and a bait's own slowest where it has one, except his four;
 *   - the pair kept closest to what is in the water, then to the leg's speed.
 * Rows run from the band the pair in the water starts in down to the leg's shallowest water.
 */
export const DEEP_TYPES = Object.freeze(['umbrella_rig', 'flutter_spoon', 'spoon_casting', 'swimbait_paddle', 'bucktail']);
const DEEP_FROM_FT = 25;
const LADDER_STEP_FT = 5;
const LADDER_ABOVE_FT = 5;
const LADDER_BELOW_FT = 2;
const MOTOR_MIN_MPH = 0.75;
const LADDER_SPEEDS = [MOTOR_MIN_MPH, ...Array.from({ length: 27 }, (_, i) => Number((0.8 + i * 0.1).toFixed(1)))];

export function depthLadder(rods, deploy, rodPlan, legMph, lureByName, ceilingFt) {
  if (typeof lureByName !== 'function' || !Array.isArray(rods) || !(ceilingFt > 0)) return undefined;
  const maxLead = FISHING_STYLE.rigging?.maxLeadFt ?? 120;
  const out = deploy ? [deploy.port, deploy.starboard].filter(Boolean) : [];
  // Each rod: how it sits in the water at a given speed, or null when it cannot be placed.
  const cands = [];
  for (const rod of rods) {
    if (!rod || !rod.lure || rod.staged || (rod.role && rod.role !== 'troll')) continue;
    const lure = lureByName(rod.lure);
    const k = lure && LURE_KNOWLEDGE[lure.type];
    if (!k || k.depthMode === 'none' || k.depthMode === 'surface') continue;
    const planned = rodPlan && rodPlan[rod.id] ? rodPlan[rod.id] : null;
    const onDiver = !!(rod.diver && DIVER);
    const lead = Math.min(maxLead, Number((planned && planned.leadFt) ?? rod.leadFt) || 0);
    // Behind the diver a crankbait is not rated: the diver and the line set its depth (12/10).
    const rated = !onDiver && k.depthMode !== 'lead' && !diveChartOf(lure);   // a charted crank: the line (12/31)
    if (!rated && !(lead > 0)) continue;
    const rigged = asRigged(lure, {
      diver: onDiver,
      jigheadOz: planned && planned.jigheadOz != null ? planned.jigheadOz : null,
      inlineWeightOz: planned && planned.inlineWeightOz != null ? planned.inlineWeightOz
        : rod.spreader && Number(rod.inlineWeightOz) > 0 ? Number(rod.inlineWeightOz) : null,   // the spreader's weight
      snapWeightOz: planned && planned.snapWeightOz != null ? planned.snapWeightOz
        : Number(rod.snapWeightOz) > 0 ? Number(rod.snapWeightOz) : null,   // his snap weight (1/1/27)
    });
    // A bait behind the diver is not one of his four slowed for 25 ft and down; it fishes the diver's own speeds.
    const deep = !onDiver && DEEP_TYPES.includes(lure.type);
    const spMin = onDiver ? Math.max(MOTOR_MIN_MPH, Number(DIVER.mph && DIVER.mph[0]) || MOTOR_MIN_MPH)
      : rated ? (k.speed && k.speed.min) || MOTOR_MIN_MPH
      : deep ? MOTOR_MIN_MPH : Math.max(MOTOR_MIN_MPH, (k.speed && k.speed.min) || MOTOR_MIN_MPH);
    const spMax = Math.min(CRANK_MAX_MPH, (k.speed && k.speed.max) || CRANK_MAX_MPH,
                           onDiver ? Number(DIVER.mph && DIVER.mph[1]) || CRANK_MAX_MPH : CRANK_MAX_MPH);
    const at = new Map();
    for (const v of LADDER_SPEEDS) {
      if (v < spMin - 1e-9 || v > spMax + 1e-9) continue;
      const w = rated ? ratedDepthOf(lure) : depthWindow(rigged, { speedMph: v, leadFt: lead });
      if (w && Number.isFinite(w.min) && Number.isFinite(w.max)) at.set(v, { min: w.min, max: w.max });
    }
    cands.push({ id: rod.id, lure: rod.lure, rated, deep, inWater: out.includes(rod.id), at });
  }
  if (!cands.length) return undefined;

  // `slack` widens the band for the second rod of a pair: up to LADDER_ABOVE_FT over the fish (they look up, his 8/11)
  // and LADDER_BELOW_FT under. Two baits on two leads rarely sit in one 5 ft band at one speed, and the speed is his
  // only lever, so the second rod is said with its own depth. Both numbers are MINE.
  const fits = (c, v, lo, hi, slack) => {
    const w = c.at.get(v);
    if (!w || w.max > ceilingFt + 1e-9) return false;
    if (lo >= DEEP_FROM_FT && !c.deep) return false;
    // A crankbait boxed at 25 ft and deeper is not counted at all: "the dd4 doesn't get as low as it says" (11/9).
    if (c.rated && w.min >= DEEP_FROM_FT) return false;
    const x = c.rated ? w.min : (w.min + w.max) / 2;
    return slack ? x >= lo - LADDER_ABOVE_FT - 1e-9 && x <= hi + LADDER_BELOW_FT + 1e-9
                 : x >= lo - 1e-9 && x <= hi + 1e-9;
  };
  const near = (v) => Math.abs(v - (Number(legMph) || 2.0));
  const lexLess = (a, b) => { for (let n = 0; n < a.length; n += 1) { if (a[n] !== b[n]) return a[n] < b[n]; } return false; };

  // From the band the pair in the water starts in, so the first rows are where he is now.
  const nowMin = Math.min(...cands.filter((c) => c.inWater)
    .map((c) => (c.at.get(Number(legMph)) || [...c.at.values()][0] || { min: Infinity }).min));
  let lo = Number.isFinite(nowMin) ? Math.max(LADDER_STEP_FT, Math.floor(nowMin / LADDER_STEP_FT) * LADDER_STEP_FT) : LADDER_STEP_FT;
  const rows = [];
  for (; lo < ceilingFt - 1e-9; lo += LADDER_STEP_FT) {
    const hi = Math.min(lo + LADDER_STEP_FT, ceilingFt);
    let best = null;
    for (let i = 0; i < cands.length; i += 1) {
      for (let j = i; j < cands.length; j += 1) {
        const pair = i === j ? [cands[i]] : [cands[i], cands[j]];
        for (const v of LADDER_SPEEDS) {
          const strict = pair.filter((c) => fits(c, v, lo, hi, false)).length;
          if (!strict || !pair.every((c) => fits(c, v, lo, hi, true))) continue;
          // Two rods before one; then both in the band before one; then the most of the pair already in the water;
          // then the speed nearest the leg's.
          const score = [-pair.length, -strict, -pair.filter((c) => c.inWater).length, near(v)];
          if (!best || lexLess(score, best.score)) best = { pair, v, score };
        }
      }
    }
    if (!best) continue;
    const ids = best.pair.map((c) => c.id);
    rows.push({ fromFt: lo, toFt: Math.round(hi * 10) / 10, mph: best.v,
                rods: best.pair.map((c) => {
                  const w = c.at.get(best.v);
                  return { id: c.id, lure: c.lure, runsFt: [Math.round(w.min), Math.round(w.max)], rated: c.rated };
                }),
                asRigged: ids.length === out.length && out.every((id) => ids.includes(id))
                  && Math.abs(best.v - (Number(legMph) || 0)) < 0.051,
                alone: best.pair.length === 1 });
  }
  if (!rows.length) return undefined;
  // THE SAME TWO RODS AT THE SAME SPEED READ AS ONE ROW: "15-25 ft", not two rows saying the same thing.
  const merged = [];
  const key = (r) => `${r.rods.map((x) => x.id).sort().join('+')}@${r.mph}`;
  for (const r of rows) {
    const last = merged[merged.length - 1];
    if (last && key(last) === key(r) && Math.abs(last.toFt - r.fromFt) < 1e-9) { last.toFt = r.toFt; continue; }
    merged.push({ ...r });
  }
  return { rows: merged, ceilingFt: Math.round(ceilingFt * 10) / 10, deepFromFt: DEEP_FROM_FT };
}

/** "06:00" → minutes since midnight. */
export function parseClock(s) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(s || ''));
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

export function formatClock(mins) {
  if (!Number.isFinite(mins)) return null;
  const t = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

const round2 = (v) => Number(Number(v).toFixed(2));

// THE RUN HOME IS DRAWN BY THE SAME RULE AS EVERY OTHER TRANSIT: whenever the joined path is longer
// than a metre, which is the test `p.distanceM > 1` the move to each leg already uses.
//
// It used to be HOME_TOLERANCE_M, 500 m, "a few minutes of pedalling", and nothing measured it. A day
// that ended 450 m out had no track home on the unit and no minutes or amp-hours for it, and since
// 2026-09-29 the app ends the day on a lane near the ramp on purpose, so that is now the common case.
// Ryan's rule: "Arbitrary numbers are an AI problem."
const homeOwed = (m) => Number.isFinite(m) && m > 1;

// The share of the day's distance that may be deadhead before the plan says so out loud.
//
// THIS IS A JUDGEMENT AND NOT A MEASUREMENT. Nothing measured where a day stops being a fishing
// trip and starts being a commute, and Ryan has never been asked to put a number on it. It is set
// at a third because the plan of 2026-08-09 came in at 46% — totalM 28040, fishingM 15250,
// transitM 12790 — and he called that stranded and wasteful, while the schema's own worked
// example in PLAN_SCHEMA_V2 sits at 18% (2697 of 14697) and reads as a normal day. A third is
// between them and nearer the good one. If a plan that is genuinely fine starts tripping this,
// that is this number and not the plan.
//
// It is a WARNING and never a filter. Some water is far apart and some days are worth the ride;
// the plan's job is to say what it costs, not to refuse it.
const TRANSIT_SHARE_WARN = 0.35;

// Three reties is where a rig plan stops being a plan. Ryan's own framing: a snap change is
// seconds, a fluoro leader is a knot with cold wet hands in a moving kayak.
const FLUORO_RETIE_WARN = 3;

// Sane bounds on a speed the model asked for. 5.0 mph was the old two-point fit's full-throttle
// anchor; on 2026-09-28 he measured 4.8 mph at full throttle (TOP_SPEED_MPH), and no trolling speed
// comes near either, so the bound stands. Outside 0.5-5.0 is not a speed this boat trolls at. Nothing upstream bounds it -- plan-prompt.js:369 only checks that it is a number -- so the
// range is enforced here.
const TROLL_MPH_MIN = 0.5;
const TROLL_MPH_MAX = 5.0;

/* ==============================================================================================
 * THE SPEED COMES FROM THE BAIT, AND ON A RIVER THE APP HOLDS THE PENCIL.
 *
 * Ryan, 2026-09-17, asked what is actually left to decide on a river once the app draws the path:
 * "so what should we leave to the LLM on river planning? bait choice? speed doesn't seem to make
 * sense unless you give it all that math you just gave me... where does that leave us?"
 *
 * It leaves the model the bait and leaves the app the number, because the number is arithmetic the
 * model cannot do from the prompt: the bait's window is a speed THROUGH THE WATER, the screen shows
 * speed over the GROUND, and on a river those differ by the current -- one way up, the other way
 * back. See gpsWindowFor() and sharedSpeedWindow() in lure-knowledge.js.
 *
 * SCOPED TO RIVERS, AND THAT IS A DECISION RATHER THAN A HALF-MEASURE. On still water the two speeds
 * are the same number, the box already prints each bait's rated range, and the model picking a pair
 * and a speed together is not wrong there. Nothing about the lake path is changed, including the
 * amp-hours: `ampHours()` and `ampHoursAlong()` agree exactly when there is nothing to resolve.
 * ============================================================================================== */

/**
 * The baits ACTUALLY IN THE WATER on a leg, with the rod each came from -- so a speed conflict can
 * be named rather than counted. Port first, then starboard; a rod with no known lure type has no
 * speed window and is skipped, which is the same silence the depth ceiling keeps.
 */
function deployedBaits(rods, deploy, lureByName) {
  const byId = new Map((rods || []).map((r) => [r.id, r]));
  const out = [];
  for (const side of ['port', 'starboard']) {
    const rod = byId.get(deploy && deploy[side]);
    if (!rod) continue;
    const lure = typeof lureByName === 'function' ? lureByName(rod.lure) : null;
    const k = lure && LURE_KNOWLEDGE[lure.type];
    if (!k || !k.speed) continue;
    out.push({ side, rodId: rod.id, name: rod.lure, type: lure.type, speed: k.speed });
  }
  return out;
}

/**
 * ONE PASS OVER ONE REACH, PRICED AT THE SPEED ITS BAITS WILL ACTUALLY BE TROLLED AT.
 *
 * Called twice and deliberately so: once by fitRiverDay() BEFORE any leg is built, to decide how many
 * reaches the window and the battery can still afford now that the speed is known, and once per leg
 * while they are built. Two assemblies of one measurement is the defect this project keeps finding,
 * so there is one.
 *
 * `mph` is null when this is not a river pass with baits in the water — a lake leg, or a river leg
 * with no measured current — and the caller falls back to whatever it fell back to before.
 *
 * @param {object}   c        the candidate, already one entry per pass (see travelOrder)
 * @param {boolean}  flipped  the boat travels the drawn line in reverse, i.e. UPSTREAM
 */
function riverPassNumbers(c, flipped, deploy, rods, lureByName) {
  const riverCur = (c.drift && Number.isFinite(Number(c.currentMph)) && Number(c.currentMph) > 0)
    ? Number(c.currentMph) : null;
  const baits = riverCur != null ? deployedBaits(rods, deploy, lureByName) : [];
  const baitBand = baits.length ? sharedSpeedWindow(baits.map((b) => b.speed)) : null;
  const upstream = !!flipped;
  const held = baitBand ? groundSpeedFor(baitBand, riverCur, upstream) : null;
  const coords = flipped
    ? (c.coordinates ? c.coordinates.slice().reverse() : null)
    : (c.coordinates || null);
  const mph = held ? held.mph : null;
  const min = mph != null ? minutesFor(c.lengthM, mph) : null;
  const ah = (mph != null && riverCur != null && coords && coords.length > 1)
    ? ampHoursAlong(coords, mph, { alongCurrentMph: upstream ? riverCur : -riverCur }).ah
    : (mph != null ? ampHours(c.lengthM, mph) : null);
  return { riverCur, baits, baitBand, upstream, held, coords, mph, min, ah };
}

/**
 * ── HOW FAR OUT THE DAY CAN GO ONCE THE BAITS ARE KNOWN ─────────────────────────────────────────
 *
 * riverDay() decides how many reaches to take, against the battery and the window, and it has to do
 * it BEFORE the model picks a bait -- so it prices the out-and-back at the app's 2.0 mph through the
 * water. The moment the speed follows from the bait that stops being the cost. On his 2026-09-17
 * Congaree bench the two reaches were budgeted at 541 minutes of a 540 minute window and came out at
 * 630, because a Whopper Plopper's window tops out at 2.0 and its best is 1.6.
 *
 *     reach A, 7,983 m, 0.44 mph of current
 *       riverDay, 2.0 mph both ways        298 min
 *       direction-aware at 2.0             313 min
 *       what the baits actually cost       397 min   (149 down at 2.0, 248 up at 1.2)
 *
 * SO THE DAY IS RE-FITTED HERE, WHERE THE SPEED IS REAL, AND WHOLE REACHES COME OFF THE FAR END.
 * Whole ones, because half a reach is incoherent on a path that comes back over itself: fishing B
 * out and not back leaves the boat 6.5 km from the ramp with the rods in. And from the FAR end,
 * because that is the water the turnaround was always going to give up first.
 *
 * This replaces a guard that used to live in the pass loop -- "asked for N passes, stopped after
 * N-1, pass N would end after <returnTime>". That loop does not run on a river any more, and
 * dropping the second pass of the last reach was the wrong shape anyway: it left him at the far end.
 *
 * NOTHING IS DROPPED WITHOUT SAYING SO, and the sentence names the reach and what it would have cost.
 *
 * @returns {{legs: object[], facing: object[], dropped: string[]}}
 */
/**
 * ── WHICH TWO RODS ARE IN THE WATER ON ONE PASS ─────────────────────────────────────────────────
 *
 * Ryan, 2026-09-17: *"but if it is only an up and back am i using the same rods all day long... no
 * matter what? that doesn't make sense... and this dashboard doesn't tell me to switch if they aren't
 * working or even mention the other 4 rods?"*
 *
 * He was reading the app correctly. `deploy` is keyed by `runId`, a river reach is fished out and
 * back, and both passes carry the same runId -- so the two rods on the run out were the two rods on
 * the run back BY CONSTRUCTION, with no way for a plan to say otherwise. The only tool for changing
 * the day was `changes`, which reties a lure on a deployed rod, and that is the EXPENSIVE move on the
 * water: a fluoro leader is a knot with cold wet hands in a moving kayak. The cheap move -- put the
 * two rods down and pick up two of the four already rigged behind the seat -- could not be expressed
 * at all, which is why the other four rods never got mentioned.
 *
 * `deployBack` is that second pair, one per reach, and it is OPTIONAL: absent, the run back keeps the
 * rods from the run out, which is what every plan before 2026-09-18 did and is still the right answer
 * on a day whose light and current do not change.
 */
function deployOn(o, c, pass) {
  if (!c) return null;
  const p = Number(pass ?? c.pass ?? 1);
  return (p === 2 && o.deployBack && o.deployBack[c.runId])
    || (o.deploy && o.deploy[c.runId]) || null;
}

function fitRiverDay(cands, launch, o, rods, windowMin, transitMph) {
  const n = Array.isArray(cands) ? cands.length : 0;
  if (!n) return { legs: cands || [], facing: [], dropped: [], droppedRuns: [] };
  const usableAh0 = Number(o.usableAh) > 0 ? Number(o.usableAh) : Infinity;

  // ── THE HOP TO THE WATER IS SPENT BEFORE A ROD GOES IN, SO IT COMES OFF THE BUDGET FIRST ────────
  //
  // `fromRampM` IS THE NEAR END AND `transitInM` IS NOT. `transitInM` is the distance to the reach's
  // `start` AS DRAWN, and a drift is drawn downstream -- so on a reach ABOVE the ramp that is the FAR
  // end. This read `transitInM` and on Ryan's 2026-09-18 Bates Bridge bench reserved 170 MINUTES for
  // a 49 m hop, because the first reach was upstream and its `transitInM` was 8,000. That reserve ate
  // the whole remainder and the second arm of his day was dropped as unaffordable while the budget
  // printed beside it showed 99 minutes and 50 Ah still unspent. A warning that contradicts the
  // number next to it is the tell.
  //
  // Charged BOTH WAYS: every arm of a river day starts and ends at the launch, so the same hop is
  // also the run home unless the arm ends on the launch, and reserving it when it turns out free is
  // the safe direction to be wrong in.
  const nearM = [cands[0].fromRampM, cands[0].transitInM, cands[0].transitOutM]
    .map(Number).filter((x) => Number.isFinite(x) && x >= 0);
  const hopM = nearM.length ? Math.min(...nearM) : 0;
  const hopMin = hopM > 0 ? 2 * minutesFor(hopM, transitMph) : 0;
  const hopAh = hopM > 0 ? 2 * ampHours(hopM, transitMph) : 0;
  const usableAh = usableAh0 - hopAh;
  const room0 = (Number.isFinite(windowMin) && windowMin > 0 ? windowMin : Infinity) - hopMin;

  // Each reach's own out-and-back, at the speed its own two baits will be held at. The orientation
  // comes from riverPassFlipped(), the same function travelOrder() lays the day out with.
  const costOf = (c) => {
    // EACH PASS AT ITS OWN PAIR'S SPEED. A plan may put a different two rods in the water for the run
    // back (`deployBack`, see deployOn), and two different baits are two different speed windows --
    // so pricing both halves off the outward pair would fit the day to a speed half of it is not
    // trolled at, and the half it got wrong is the half nearest the end of the battery.
    const out = riverPassNumbers(c, riverPassFlipped(c, true), deployOn(o, c, 1), rods, o.lureByName);
    const back = riverPassNumbers(c, riverPassFlipped(c, false), deployOn(o, c, 2), rods, o.lureByName);
    return { min: (out.min ?? 0) + (back.min ?? 0), ah: (out.ah ?? 0) + (back.ah ?? 0),
             // A reach with no priced pass is one this function cannot judge, so it is never cut on.
             priced: out.min != null && back.min != null };
  };
  const cost = cands.map(costOf);
  const total = (k) => cost.slice(0, k).reduce((t, x) => ({ min: t.min + x.min, ah: t.ah + x.ah }),
                                               { min: 0, ah: 0 });
  let keep = n;
  while (keep > 1) {
    const t = total(keep);
    if (t.min <= room0 && t.ah <= usableAh) break;
    keep -= 1;
  }
  if (keep === n) {
    const t = travelOrder(cands, launch);
    return { legs: t.legs, facing: t.facing, dropped: [], droppedRuns: [] };
  }

  // ── AND THE FIRST REACH THAT DOES NOT FIT WHOLE IS CUT, NOT BINNED ──────────────────────────────
  //
  // Dropping whole reaches alone left 142 of 540 minutes unspendable on his own bench -- two hours of
  // his day handed back because one 6.5 km reach would not fit. riverDay() already solved this shape
  // and the cut is its own: trimReach(), from the NEAR end, because the water given up is the water
  // furthest out. Below a tenth of a reach there is no leg worth drawing, which is riverDay's floor
  // and is here for its reason rather than a second opinion about it.
  const spent = total(keep);
  const left = { min: room0 - spent.min, ah: usableAh - spent.ah };
  let frac = 0;
  if (cost[keep].priced && cost[keep].min > 0) {
    frac = Math.max(0, Math.min(Number.isFinite(left.min) ? left.min / cost[keep].min : 1,
                                Number.isFinite(left.ah) && cost[keep].ah > 0
                                  ? left.ah / cost[keep].ah : 1));
  }
  const cut = frac >= 0.1 ? trimReach(cands[keep], frac) : null;

  // REBUILT THROUGH travelOrder(), NOT SPLICED OUT OF ITS OUTPUT. A river day can be TWO
  // out-and-backs from one launch -- riverDay fills the richer arm and carries on into the other --
  // and only travelOrder knows how to order that. Slicing a mirror was right for one arm and wrong
  // for two.
  const kept = cands.slice(0, keep);
  if (cut) kept.push(cut);
  const t = travelOrder(kept, launch);

  const dropped = [];
  for (let i = keep; i < n; i++) {
    const what = (i === keep && cut)
      ? `is cut to ${Math.round(100 * frac)}% of itself — ${cut.lengthM} m of ${Math.round(cands[i].lengthM)}`
      : 'is off the day';
    dropped.push(`${cands[i].runId} ${what}: with the baits chosen for it, trolling it out and `
               + `back whole costs ${Math.round(cost[i].min)} min and ${cost[i].ah.toFixed(1)} Ah, `
               + `and the day has neither. The reaches were chosen against 2.0 mph before a bait was `
               + `picked; this is the same day priced at the speed those baits are actually held at.`);
  }
  return { legs: t.legs, facing: t.facing, dropped,
           droppedRuns: cands.slice(cut ? keep + 1 : keep, n).map((c) => c.runId) };
}

/**
 * THE GROUND SPEED TO HOLD so the baits in the water are inside their own window, one direction at
 * a time.
 *
 * `held: false` is the case where no speed this boat can troll at puts them there -- the current is
 * faster than the bait's ceiling, or what is left after subtracting it is below the slowest speed
 * the motor holds. Then the floor is what it returns, because over-driven and fishing is a thing he
 * can see and correct and a ground speed of zero is not a troll.
 *
 * @param {?object} window     shared through-water window, from sharedSpeedWindow()
 * @param {number}  currentMph unsigned current along the leg
 * @param {boolean} upstream   which way the boat is pointed on this pass
 */
function groundSpeedFor(window, currentMph, upstream) {
  const g = gpsWindowFor(window, currentMph);
  const band = g && (upstream ? g.up : g.down);
  const clamp = (v) => Number(Math.min(TROLL_MPH_MAX, Math.max(TROLL_MPH_MIN, v)).toFixed(1));
  if (!band) return { mph: TROLL_MPH_MIN, held: false, band: null };
  const lo = Math.max(TROLL_MPH_MIN, band.min);
  const hi = Math.min(TROLL_MPH_MAX, band.max);
  if (hi < lo) return { mph: clamp(hi), held: false, band };
  return { mph: clamp(Math.min(hi, Math.max(lo, band.ideal))), held: true, band };
}

/**
 * @param {object}   o
 * @param {object[]} o.candidates  from selectCandidates(), IN THE ORDER THE MODEL CHOSE
 * @param {number[]} o.launch      [lon, lat] of the ramp
 * @param {object}   o.loadout     the model's six rods; copied, with any lead past the line he runs
 *                               held to it (holdLeadsToTheLine()), and otherwise untouched
 * @param {object}   [o.deploy]    { [runId]: {port, starboard} } — which two rods go in the water
 * @param {object} [o.deployBack]  the same, for the RUN BACK over a river reach. Optional, and
 *                               absent means the run back keeps the rods from the run out.
 *                               See deployOn().
 * @param {object[]} [o.stops]     [{runId, structureId, rods, durationMin, why, presentation,
 *                                 positioning}] — structureId names a pass the app supplied
 * @param {object[]} [o.changes]   [{beforeRunId, rodId, from, to, why}]
 * @param {number}   [o.trollMph]  DEFAULT ONLY, for a leg the model gave no `speedMph` for
 * @param {function} [o.lureByName] (name) => inventory lure, so the bait-depth ceiling can be
 *                                  checked. Absent = not checked, and nothing is claimed.
 * @param {function} [o.transit]   (fromLonLat, toLonLat) => {distanceM, coordinates} or null.
 *                                 MUST be supplied, backed by POST /water/<slug>/route. When it
 *                                 is missing, or answers null for a pair, the leg is a straight
 *                                 line, is marked `unrouted: true`, warns, and fails
 *                                 validatePlan() — a straight line between two leg ends
 *                                 understates cost on a reservoir and can cross land.
 */
export function assemblePlan(o) {
  // WHERE THE FISH ARE, FOR THE ONE CHECK THAT NEEDS IT.
  //
  // Read off `conditions.depthBand` rather than added as a new argument, because both planners
  // already build that object from the same describeDepthBand() and both already pass
  // `conditions` -- so there is one source and no new plumbing from the UI. `fishDepthStated` is
  // the field describeDepthBand() writes when the band and the water depth are the same pair;
  // false means the number is a WATER depth and "above the fish" is not a claim anyone can make.
  const _db = (o.conditions && o.conditions.depthBand) || null;
  // `fromTable`: THE BAND IS A FISH RANGE, JUST NOT THIS WATER'S OWN. Since f048dd8 a researched
  // season that gives holding and water depth but no fish depth takes its fish range from the
  // built-in table (`evidence: 'water-only'`). That band is a claim about the FISH, from the
  // table, and the check below skipped it as though it were a water depth. Lake Murray,
  // 2026-09-27 plan: table band 10-25 ft, a squarebill at 2-5 ft over 48-67 ft of water at
  // 10:34 and a spinnerbait at 6-10 ft over 93-102 ft at 2:18 PM, and not a word said.
  const fish = _db ? { bandFt: Array.isArray(_db.ft) ? _db.ft : null,
                       stated: _db.fishDepthStated !== false,
                       fromTable: _db.evidence === 'water-only' } : null;
  // THE LAKE'S MEASURED DRAWDOWN, TAKEN OFF THE CHART BEFORE A BAIT IS CHECKED AGAINST IT.
  //
  // Every depth on a leg is the chart's. poolOffsetFt() is the lake against the level that chart
  // was made at -- NOT against full pool since 2026-09-27, when his sounder showed Wateree's chart
  // was made about 2.3 ft below it, and null where no chart level is measured. Ryan's 2026-09-26
  // Wateree day was 3.40 ft down, and every bait check on it -- the shortened leads, the rise
  // flags, the card's bottom note -- compared against water 3.4 ft deeper than the water he was
  // in. The prompt has said "subtract it" since poolPromptBlock() was written; the app's own
  // arithmetic never did. Both planners hand this the same `waterState`, so one line here serves
  // Smart Plan and Pick Water alike. Null (no chart level measured, no level published, a river,
  // or the lake at its chart's level) changes nothing: the depths stand as the chart's.
  const poolOff = poolOffsetFt(o.waterState);
  // THE WOOD HE HAS GONE OVER, AND TODAY'S FEET BELOW FULL POOL TO BRING ITS TOPS TO. Both planners
  // read wood.geojson beside the rest of the pack and hand its features in as `o.wood`; most packs
  // have none, and none is no wood. The level is NOT poolOff: the wood's depths are his sounder's,
  // not the chart's, so they are brought to today by the feet below full pool alone. See plan-wood.js.
  const wood = woodPieces({ features: Array.isArray(o.wood) ? o.wood : [] });
  const belowToday = wood.length ? belowFullPoolTodayFt(o.waterState) : null;
  // THE MEASURED OXYGEN FLOOR, forwarded by both planners from the same oxygenFloorFt() the
  // prompt's bait gate reads. See capBaitDepth(): no bait lead can lift runs below it.
  const oxygenFloorFt = o.oxygenFloorFt != null && Number(o.oxygenFloorFt) > 0
    ? Number(o.oxygenFloorFt) : null;
  // Which lead fits capBaitDepth() has already reported today, so each is said once. See there.
  const fitsSaid = new Set();
  // THE BAG, WITH NO ROD FURTHER BACK THAN HE RUNS. Every reader below takes this one, the river
  // fit and the plan's own copy of the loadout included. See holdLeadsToTheLine().
  const held = holdLeadsToTheLine(o.loadout, o.lureByName);
  const trollMph = o.trollMph ?? 2.0;
  const transitMph = o.transitMph ?? 3.5;
  const launchMin = parseClock(o.launchTime) ?? 6 * 60;
  const returnMin = parseClock(o.returnTime);
  // `unrouted` travels with the geometry. Marking it here rather than at the call site is what
  // makes it impossible to forget: every straight line the assembler produces carries the flag,
  // whether it came from a missing router or from a router that could not answer this pair.
  const straight = (a, b) => ({ distanceM: metresBetween(a, b), coordinates: [a, b], unrouted: true });

  /**
   * MAKE THE TRANSIT ACTUALLY TOUCH WHAT IT CONNECTS.
   *
   * Ryan, 2026-08-09: "the transit legs do not actually connect to the trolling legs". Measured
   * off that plan's GPX: T1 ends 70 m from where L1 starts, L1 ends 77 m from T2, L2 ends 55 m
   * from T3. The dashed line stops short of the cyan one and nothing carries the boat the last
   * two hundred feet.
   *
   * The router walks the water graph and returns a path of CELL CENTROIDS, so its first and last
   * points are the centres of the cells containing the endpoints -- not the endpoints. That is
   * the same centroid-versus-geometry mistake as the old zigzag, surviving at the two ends after
   * being fixed in the middle.
   *
   * So the true endpoints are stitched back on. The joining hop is tens of metres between two
   * points already known to be on water -- a graph cell centre, and a vertex of a fitted trolling
   * line that lives inside its own depth band -- which is a far better bet than a visible gap the
   * boat is left to guess at. The distance is recomputed from the joined geometry so the budget
   * counts the metres it just added.
   */
  const joinEnds = (p, from, to) => {
    const c = (p.coordinates || []).slice();
    if (!c.length) return { ...p, coordinates: [from, to] };
    const same = (a, b) => a && b && metresBetween(a, b) < 1;
    if (!same(c[0], from)) c.unshift(from);
    if (!same(c[c.length - 1], to)) c.push(to);
    let d = 0;
    for (let i = 1; i < c.length; i++) d += metresBetween(c[i - 1], c[i]);
    return { ...p, coordinates: c, distanceM: d };
  };
  const transit = o.transit || straight;
  const candidates = o.candidates || [];

  // WHAT THE BOAT ACTUALLY DOES, IN ORDER — decided once, in plan-candidates.js. On a lake that is
  // the candidates as given with orientLegs' orientation; ON A RIVER IT IS ONE PATH OUT AND ONE PATH
  // BACK, so `legList` carries one entry per PASS and the hops between them are zero by construction.
  // See travelOrder(). prefetchTransits() calls the same function on the same list before it asks the
  // router for anything, so the pairs it fetched are exactly the pairs walked below. If this ever
  // stops matching, every flipped leg silently degrades to an unrouted straight line.
  //
  // READ HERE, ABOVE THE ROD-USAGE MAPS, because "is this rod ever used again" has to be asked of the
  // day the boat really does. On a river a reach appears twice, so a change before the second reach
  // is justified by the rods coming back over the first -- and asked of the unexpanded list it read
  // as wasted. That warning fired on his 2026-09-17 bench and was wrong.
  const t0 = travelOrder(candidates, o.launch);
  // AND ON A RIVER, RE-FITTED TO THE WINDOW NOW THAT THE SPEED IS KNOWN. See fitRiverDay(): the
  // reaches were chosen against 2.0 mph before a bait existed, and the bait is what sets the speed.
  // It takes the CANDIDATES and rebuilds through travelOrder(), because a river day can be two
  // out-and-backs from one launch and only that function knows how to order them.
  const riverDayPath = t0.river;
  const fitted = riverDayPath
    ? fitRiverDay(candidates, o.launch, o, (held.loadout && held.loadout.rods) || [],
                  returnMin != null ? returnMin - launchMin : Infinity, transitMph)
    : { legs: t0.legs, facing: t0.facing, dropped: [], droppedRuns: [] };
  const legList = fitted.legs;
  const facing = fitted.facing;

  const legs = [];
  const changes = [];
  const warnings = [];
  // ── WHAT THE APP SETTLED, KEPT APART FROM WHAT HE HAS TO SETTLE ────────────────────────────
  //
  // Ryan, 2026-09-21, handed a plan with eleven items above it: *"what is all this noise... if i
  // am going to get 11 things that are wrong on every plan we make out of here i will never read
  // any of it"*. Two of the eleven were things he had to act on. Four were the app reporting a
  // decision it had already made and stated -- "going with the app's number", "dropped a lure
  // change ... buys nothing". Three were the rise sentence, which is already printed on the leg
  // card it belongs to. Two were plain information.
  //
  // Nothing here is deleted, because all of it is true and he asked for it at the time. It is
  // SORTED: `warnings` is what needs him, `decisions` is what the app did, and the two surfaces
  // that render a plan show them differently. A list where nine of eleven need no action is a
  // list nobody reads, which costs the two that do.
  const decisions = [...held.notes];
  let cursor = o.launch;          // where the boat is
  // THE SPINE IS INTEGER METRES, accumulated from already-rounded leg lengths — not a float that
  // gets rounded on the way out. Round a running total and the reported starts drift a metre off
  // the reported lengths, so `startM + lengthM` stops equalling the next `startM` and the phone's
  // "what is next" lookup lands in the gap. Amp-hours and minutes still use the exact distance.
  let runM = 0;
  let clock = launchMin;
  let fishingM = 0, transitM = 0, ah = 0;
  let ti = 0, li = 0;

  // ── WHAT THE LIGHT IS ON THIS LEG ───────────────────────────────────────────────────────────
  //
  // Ryan, 2026-09-15: "lets go ahead and make sure that the app is light aware through out the
  // whole day... so that techniques that work in low light or colors that should be used during
  // low light are known". And the correction that sets how: "we need to be careful with just
  // saying hour blindness... it really is light blindness... meaning if it was an overcast day then
  // topwater all day might be ok".
  //
  // The clock is already here -- every leg's `estStartTime` comes off it -- so each leg knows WHEN
  // it is fished and has never known what that means. legLightFor() turns the when into the light,
  // from the almanac and that hour's own WMO code, and stamps it on the leg, so the card, the
  // export, the phone and the warning further down read one answer instead of four.
  //
  // Undefined when there is no almanac, and that silence is deliberate: a guess about first light
  // is worse than no sentence about it.
  const lightOn = (startMin, minutes) =>
    legLightFor(o.waterState, o.weatherByHour, formatClock(startMin), minutes) || undefined;

  // The app costed the day and cut what did not fit, and this sentence says by how much and why.
  // That is the arithmetic reported, not a problem raised.
  for (const w of fitted.dropped) decisions.push(w);

  // ── WHAT HAS ALREADY BEEN SAID ABOUT EACH REACH ─────────────────────────────────────────────
  //
  // A river reach is fished out and back, so a warning about the rig on it can arrive twice about one
  // decision -- and whether it SHOULD depends entirely on whether the thing it is about changed
  // between the two passes. This used to be answered two ad-hoc ways, both keyed on the pass: the
  // bait-ceiling answer was cached on the runId and copied onto the return pass, and the no-overlap
  // sentence was gated on `firstVisit`. Both are wrong now for the same reason -- the two passes can
  // carry DIFFERENT RODS (`deployBack`) and always carried DIFFERENT LIGHT, and capBaitDepth's light
  // check is exactly the one that catches a first-light topwater note being dragged back at two in
  // the afternoon. Keyed on the pass, that check never ran on the half of the day it was written for.
  //
  // So the rule is one rule, and it is about the sentence rather than the pass: identical news is
  // said once, different news is said twice, because two different sentences are two different facts.
  const saidForRun = new Map();

  const stopsByRun = new Map();
  for (const s of (o.stops || [])) {
    if (!stopsByRun.has(s.runId)) stopsByRun.set(s.runId, []);
    stopsByRun.get(s.runId).push(s);
  }
  const changeByRun = new Map();
  for (const c of (o.changes || [])) {
    if (!changeByRun.has(c.beforeRunId)) changeByRun.set(c.beforeRunId, []);
    changeByRun.get(c.beforeRunId).push(c);
  }
  // WHERE IS EACH ROD USED, AND HOW LATE?
  //
  // Ryan, 2026-08-09, on a plan that swapped R5 at 8,993 m: "has me change a lure for what
  // reason i can't tell... as there is no other stop and cast planned after it has me change
  // it." He was right -- the day's only stop was at 6,705 m, BEFORE the swap, and R5 was never
  // in the water or at a stop again. The reason given ("maintain vertical contact with fish
  // holding deeper") was a presentation argument for a rod that would not be presented.
  //
  // This is checkable without asking the model to behave better, so it is checked here: a change
  // is justified only if the rod it touches is deployed on, or cast at, a leg at or after the
  // one the change happens before. Stops are read RAW here, before structure resolution -- a
  // change justified by a stop that is later refused stays, because dropping a legitimate change
  // is a worse failure than keeping a marginal one.
  // WHERE IN THE DAY EACH PASS OF EACH RUN SITS, because that is where a change "before" it happens.
  //
  // KEYED BY RUN **AND PASS**, which is the whole of how a change gets a time on a river. A reach
  // appears twice in `legList` under one `runId`, so a Map keyed by runId alone can only ever point
  // at one of the two -- it pointed at the run out, and the run back could not be reached. The two
  // are hours and a light change apart. `c.pass` is undefined on every lake leg and resolves to 1, so
  // a lake day keys exactly as it did.
  const passKey = (runId, pass) => `${runId}\u0000${Number(pass ?? 1) === 2 ? 2 : 1}`;
  const legOrder = new Map();
  legList.forEach((c, i) => {
    const k = passKey(c.runId, c.pass);
    if (!legOrder.has(k)) legOrder.set(k, i);
  });
  const rodLastUsed = new Map();
  // WHAT IS ACTUALLY TIED ON EACH ROD RIGHT NOW.
  //
  // Nothing tracked this. `from` on a change was written as `ch.from ?? rod.lure`, and planArgsFrom
  // never sets `ch.from`, so it was always the BAG's lure -- which makes a second change on one rod
  // report the wrong bait it came off, and makes a change to the bait already on the rod
  // undetectable. Ryan's 2026-09-19 plan carried exactly that: C1 tied a 1/4oz Chatterbait onto R5,
  // which was already wearing a 1/4oz Chatterbait, and the app's own `buys` said `differs: []`.
  // Seeded from the bag and updated as each change is applied, in leg order.
  const useRod = (id, i) => {
    if (!id) return;
    if (!rodLastUsed.has(id) || rodLastUsed.get(id) < i) rodLastUsed.set(id, i);
  };
  legList.forEach((c, i) => {
    const d = deployOn(o, c) || {};
    useRod(d.port, i);
    useRod(d.starboard, i);
    for (const s of (stopsByRun.get(c.runId) || [])) for (const r of (s.rods || [])) useRod(r, i);
  });

  const planned = new Set(legList.map((c) => c.runId));
  for (const s of (o.stops || [])) {
    if (!planned.has(s.runId)) warnings.push(`dropped a stop on ${s.runId} — that run is not in the plan`);
  }
  // WHICH PASS EACH CHANGE LANDS ON, resolved once here so the leg loop below is a lookup and not a
  // decision. A change that names the run back on a stretch fished only once has no home, and it is
  // put on the one pass there is rather than silently vanishing -- a dropped change is a bait he does
  // not put on, which is worse than a change placed a few hours early.
  const changeAtPass = new Map();
  for (const c of (o.changes || [])) {
    if (c.beforeRunId && !planned.has(c.beforeRunId)) {
      warnings.push(`dropped a lure change before ${c.beforeRunId} — that run is not in the plan`);
      continue;
    }
    const asked = Number(c.pass ?? 1) === 2 ? 2 : 1;
    const has = legOrder.has(passKey(c.beforeRunId, asked));
    if (asked === 2 && !has) {
      warnings.push(`the lure change on ${c.rodId} asked to happen before the run back over `
                  + `${c.beforeRunId}, which is fished once — put it before the one pass instead`);
    }
    changeAtPass.set(c, has ? asked : 1);
  }

  const rods = (held.loadout && held.loadout.rods) || [];
  const rodTiedOn = new Map(rods.map((r) => [r.id, r.lure ?? null]));
  const sameLure = (x, y) => String(x ?? '').trim().toLowerCase()
                          === String(y ?? '').trim().toLowerCase();

  // ── WHAT THE REST OF THE DAY STILL OWES ─────────────────────────────────────────────────────
  //
  // Ryan's 2026-09-26 Wateree Pick Water plan: fourteen stretches, four of them fished back, and the
  // day ran 496 minutes against 480 -- the last leg started at 16:07. Each second pass was checked
  // against the return time ALONE, and at 08:32 a ten-minute pass does not end after 16:00, so every
  // one of them went in and the legs still to come paid for them at the far end of the day.
  //
  // A second pass is the one optional thing in the day. Every stretch he picked gets its first pass
  // before any stretch gets a second, so a pass goes in only while the rest of the day -- each later
  // leg once, its stops, the moves between them and the trip home -- still ends by the time he is due
  // off the water. A move uses the prefetched route where there is one and the straight line where
  // not, and a straight line can only UNDER-count, so this errs toward keeping a pass the budget
  // warning then flags, never toward refusing one the day had room for.
  const hopM = (a, b) => {
    const r = transit(a, b);
    return r && Number.isFinite(r.distanceM) ? r.distanceM : metresBetween(a, b);
  };
  const owedAfter = (ci, from) => {
    let min = 0;
    let at = from;
    for (let k = ci + 1; k < legList.length; k++) {
      const n = legList[k];
      const f = facing[k] || {};
      const coords = n.coordinates || [];
      const start = f.start || coords[0];
      const end = f.end || coords[coords.length - 1];
      if (Array.isArray(at) && Array.isArray(start)) min += minutesFor(hopM(at, start), transitMph);
      const want = Number(n.speedMph);
      const mph = want >= TROLL_MPH_MIN && want <= TROLL_MPH_MAX ? want : trollMph;
      min += minutesFor(n.lengthM, mph);
      if ((n.pass ?? 1) === 1) {
        for (const s of (stopsByRun.get(n.runId) || [])) min += s.durationMin ?? DEFAULT_STOP_MIN;
      }
      if (Array.isArray(end)) at = end;
    }
    // THE SAME RULE THE ROUTE HOME BELOW USES, so this and the plan's own clock agree.
    if (Array.isArray(at) && Array.isArray(o.launch) && homeOwed(metresBetween(at, o.launch))) {
      min += minutesFor(hopM(at, o.launch), transitMph);
    }
    return min;
  };

  for (const [ci, c] of legList.entries()) {
    // THE OUTWARD PASS OWNS THE STOPS AND THE LURE CHANGES. On a river a reach appears twice in this
    // list, and repeating a stop or a retie because the boat came back over the same water would
    // invent time and knots he never agreed to spend. Same rule the pass loop already applied when
    // the second pass was an inner loop; it just has to be said here now that it is a sibling.
    const firstVisit = (c.pass ?? 1) === 1;
    // A lure change happens where the boat is, before the leg starts — so it carries the current
    // cumulative distance, not a time. Cost comes from the rod's rig, not from the model's
    // opinion: a snap is seconds, a fluoro leader is a knot with wet hands. A change naming a rod
    // that is not in the loadout is a change to a seventh rod, and is refused.
    // A CHANGE HAPPENS BEFORE ONE PASS, NOT BEFORE A RUN. This used to be `firstVisit ? ... : []`,
    // which put every change on the run out and made a swap at the turnaround impossible -- see
    // changeAtPass above and `pass` in planArgsFrom().
    const thisPass = (c.pass ?? 1) === 2 ? 2 : 1;
    for (const ch of (changeByRun.get(c.runId) || [])
           .filter((ch) => (changeAtPass.get(ch) ?? 1) === thisPass)) {
      const rod = rods.find((r) => r.id === ch.rodId);
      if (!rod) { warnings.push(`dropped a lure change on ${ch.rodId} — no such rod in the loadout`); continue; }
      const usedAt = rodLastUsed.has(ch.rodId) ? rodLastUsed.get(ch.rodId) : -1;
      if (usedAt < (legOrder.get(passKey(c.runId, thisPass)) ?? 0)) {
        // Dropped, with the reason. The app did it; he does not have to.
        decisions.push(`dropped a lure change on ${ch.rodId} before ${c.runId} — that rod is `
                    + 'never trolled or cast again after it, so the swap costs a retie and '
                    + 'buys nothing');
        continue;
      }
      // ── DOES THE SWAP BUY ANYTHING? ────────────────────────────────────────────────────
      //
      // The test above asks whether the change is WASTED (the rod never fishes again). This one
      // asks whether it is EMPTY — whether the bait going on does anything different from the
      // bait coming off. See `presentationDelta()`, which is the first reader
      // `presentationSignature` has ever had.
      //
      // A WARNING, NOT A DROP, for the reason stated eighty lines up: dropping a legitimate
      // change is a worse failure than keeping a marginal one. A noise-and-flash change on a
      // slow day is a real thing to do. What Ryan cannot have is a plan that does it while
      // writing prose about suspended fish.
      // A CHANGE TO THE BAIT ALREADY ON THE ROD IS NOT A CHANGE.
      //
      // It is a retie of the identical lure: a job on the water that buys nothing at all, which is
      // the same test the "never fishes again" branch above applies for the same reason. Dropped
      // rather than warned, because there is nothing here for him to weigh -- keeping it cannot help.
      //
      // AND SAID WITH THE OTHER THINGS THE APP SETTLED, which is where the "never fishes again" drop
      // above already goes. This one was left in `warnings`, the list that is meant to need him, so
      // it took a slot there for a decision that was already made -- the 9/21 sort names "dropped a
      // lure change ... buys nothing" as exactly that kind of line. Found checking the 9/25 Wateree
      // plans (item 18).
      const tiedOn = rodTiedOn.has(ch.rodId) ? rodTiedOn.get(ch.rodId) : rod.lure;
      if (sameLure(tiedOn, ch.to)) {
        decisions.push(`dropped a lure change on ${ch.rodId} before ${c.runId} -- it ties on the `
                    + `${ch.to} that is already on that rod, so it is a retie of the same bait and `
                    + 'buys nothing');
        continue;
      }
      const nameOf = typeof o.lureByName === 'function' ? o.lureByName : null;
      const fromL = nameOf ? nameOf(tiedOn) : null;
      const toL = nameOf ? nameOf(ch.to) : null;
      const delta = fromL && toL
        ? presentationDelta(fromL, toL, { speedMph: trollMph, leadFt: rod.leadFt })
        : null;
      if (delta && !delta.differs.filter((f) => f !== 'noise' && f !== 'flash').length) {
        const [dl, dh] = delta.depth.to;
        // THE TAIL USED TO SAY "a change of sound" WHETHER OR NOT THE SOUND CHANGED. With an empty
        // `differs` the app has measured that nothing differs -- not depth, not profile, not noise,
        // not flash, not speed -- and then told him it was a change of sound anyway. Two different
        // baits that measure identical is a real thing to report; it is just not that.
        warnings.push(`the lure change on ${ch.rodId} before ${c.runId} `
                    + (delta.differs.length
                        ? `changes ${delta.differs.join(' and ')} and nothing else. Both baits run `
                          + `${dl}-${dh} ft on ${rod.leadFt} ft of lead, sit in the same part of the `
                          + `water column and troll at the same speed \u2014 so it is a change of `
                          + `sound, not of presentation.`
                        : `changes nothing this app can measure: a ${tiedOn} and a ${ch.to} both run `
                          + `${dl}-${dh} ft on ${rod.leadFt} ft of lead, take the same part of the `
                          + `water column, make the same noise and flash, and troll at the same `
                          + `speed.`)
                    + ` Keep it if that is the plan and say so; it is a job on the water either way.`);
      }

      changes.push({
        id: `C${changes.length + 1}`, atM: runM, rodId: ch.rodId,
        // NOT `rod.rig` ALONE. A bait tied to five feet of fluorocarbon behind a trolling
        // weight is a knot to change even though the snap is what the rod is wearing.
        cost: changeCostFor(toL ? toL.type : null, rod.rig),
        // THE BAIT IT ACTUALLY COMES OFF, which on a second change to one rod is not the bag's.
        from: ch.from ?? tiedOn ?? null, to: ch.to ?? null, why: ch.why ?? null,
        buys: delta ? { same: delta.same, differs: delta.differs } : null,
      });
      // AND THE ROD IS NOW WEARING IT, so the next change on this rod knows what it comes off and a
      // retie of the same bait two legs later is caught the same way as one at the first leg.
      if (ch.to) rodTiedOn.set(ch.rodId, ch.to);
    }

    const { flipped, start: legStart, end: legEnd,
            passes: legPasses = 1, finish: legFinish = legEnd } = facing[ci];

    // Transit to the head of the leg.
    // A leg that starts where the last one ended is not reached by a transit. Asked anyway, the
    // router's cell-centre answer made a 10-60 m spike and a "Run 0.0 mi" step between every pair
    // of legs on Ryan's 2026-10-04 Wateree export.
    const p = metresBetween(cursor, legStart) <= 1 ? straight(cursor, legStart)
      : joinEnds(transit(cursor, legStart) || straight(cursor, legStart), cursor, legStart);
    if (p.distanceM > 1) {
      const len = Math.round(p.distanceM);
      const mins = minutesFor(p.distanceM, transitMph);
      const a = ampHours(p.distanceM, transitMph);
      const tleg = {
        id: `T${++ti}`, type: 'transit',
        startM: runM, lengthM: len,
        speedMph: transitMph, batteryAh: round2(a),
        estDurationMin: Math.round(mins), estStartTime: formatClock(clock),
        light: lightOn(clock, mins),
        coordinates: p.coordinates,
      };
      // Troll legs are safe by provenance — they are stitched contour geometry out of
      // trolling_runs.geojson. Transits are not: a straight line between two leg ends is water
      // only by luck, and on Wateree it crosses points and islands. Say so on the leg and out
      // loud, rather than drawing it and hoping.
      if (p.unrouted) {
        tleg.unrouted = true;
        warnings.push(`${tleg.id} is a straight line, not a water-routed path — it can cross `
                    + 'land and it understates the amp-hours');
      }
      // A FLOOR THAT WAS ASKED FOR AND NOT HELD IS A THING HE HAS TO KNOW BEFORE HE GETS THERE.
      // The Worker relaxes `min_depth_ft` rather than refusing to route, which is right -- but a
      // relaxation nobody is told about is the same as never asking. See waterRouter().
      if (p.minDepthHeld === false) {
        tleg.minDepthHeld = false;
        tleg.shallowM = p.shallowM;
        // THE METRES, NOT THE VERDICT. The router spends the least shallow water it can rather
        // than abandoning the floor, so "40 m of it" is usually the boat leaving the bank and
        // "600 m of it" is a leg worth looking at. Saying only "the floor was dropped" made
        // those two read the same. See pathPreferringDepth() in Worker/water.js.
        warnings.push(`${tleg.id} crosses ${p.shallowM ?? '?'} m of water shallower than the `
                    + `${p.askedDepthFt ?? '?'} ft you asked for`
                    + (Number.isFinite(p.shallowestFt) ? `, down to ${p.shallowestFt} ft` : '')
                    + ' — it is the least shallow water there is between those two points, so '
                    + 'look at it before you run it.');
      }
      legs.push(tleg);
      runM += len; transitM += len; ah += a; clock += mins;
    }

    // WHICH TWO RODS GO IN THE WATER, read here rather than eighty lines down because on a river it
    // is what SETS THE SPEED -- see riverCur below. Everything else about it is unchanged.
    const deploy = deployOn(o, c);

    // ── ON A RIVER THE APP SETS THE SPEED, AND THE MODEL IS NOT ASKED FOR ONE ────────────────────
    //
    // `drift` exists only on the lines river-drifts.js lays out, and `currentMph` is Q/A off the
    // centreline's charted cross-section against the live discharge. Both present is a river leg
    // carrying a measured current, which is the only case where the GPS number and the bait's number
    // differ -- so it is the only case that takes this path. riverPassNumbers() is the same call
    // fitRiverDay() made a hundred lines up to decide this leg was affordable at all.
    const P = riverPassNumbers(c, flipped, deploy, rods, o.lureByName);
    const { riverCur, baits, baitBand } = P;
    // TWO RODS SHARE ONE BOAT, SO A PAIR WHOSE WINDOWS DO NOT MEET COSTS ONE OF THEM. Naming both
    // baits, because the fix is a bait change and that is the model's call. Through sayOnce(), so a
    // reach fished out and back says it once about one pair -- and TWICE where the two passes carry
    // different pairs, which is two pairs and therefore two decisions. The over-driven warning
    // further down is not deduped at all, on purpose: that one is about the direction, and the two
    // directions are genuinely different news.
    // WHAT THIS LEG MAY SAY, ONCE. See saidForRun: the two passes over one reach are siblings in
    // `legList`, so anything said about the rig has to decide whether it is one piece of news or two.
    if (!saidForRun.has(c.runId)) saidForRun.set(c.runId, new Set());
    const said = saidForRun.get(c.runId);
    // THE SAME NEWS AT A DIFFERENT MINUTE IS THE SAME NEWS. Several of these sentences quote the
    // leg's own start clock -- "this leg starts 09:12 in daylight" -- and the two passes over one
    // reach never start at the same minute, so comparing the rendered text would call every sentence
    // new and dedupe nothing. The clock is masked out of the KEY only: what is left is the light
    // words, the rod, the bait and the depths, which is the news. So a reach fished twice in the same
    // light says it once, and a reach fished once at dawn and once at noon says it twice, because
    // "low light" and "NOT low light" are different words and survive the mask.
    const newsOf = (w) => String(w).replace(/\b\d{1,2}:\d{2}\b/g, '\u00b7');
    const sayOnce = (w) => {
      const k = newsOf(w);
      if (!said.has(k)) { said.add(k); warnings.push(w); }
    };
    const sayOnceDecision = (w) => {
      const k = newsOf(w);
      if (!said.has(k)) { said.add(k); decisions.push(w); }
    };
    if (baitBand && baitBand.overlap === false) {
      const [slow, fast] = baits[0].speed.max <= baits[1].speed.max ? [baits[0], baits[1]]
                                                                    : [baits[1], baits[0]];
      sayOnce(`${c.runId} has no one speed that fishes both baits: ${fast.name} needs at `
                  + `least ${baitBand.needsAtLeast} mph through the water and ${slow.name} blows `
                  + `out above ${baitBand.max}. Held at ${baitBand.max} so nothing blows out, `
                  + `which leaves the ${fast.name} under its window all day -- pick a pair whose `
                  + `speed ranges overlap.`);
    }
    // WHICH WAY THE BOAT IS POINTED ON EACH PASS. A drift is drawn DOWNSTREAM -- 3DHP's
    // `flowdirection` sets vertex order, see river-drifts.js -- so the line as drawn is the
    // downstream run and `flipped` is the upstream one. Each further pass turns around again, so the
    // parity of the pass number is the rest of the answer.
    const upstreamOn = (np) => (np % 2 === 1 ? !!flipped : !flipped);

    // The trolling leg, AT THE SPEED THE MODEL SET FOR IT -- on still water. `trollMph` was a
    // scaffold from before the prompt asked for a speed at all, and it outlived its reason:
    // plan-prompt.js validates `speedMph` on every leg and rides it in on the candidate, and this
    // file used to overwrite it with one day-wide number -- so a day running one leg at 1.8 and the
    // next at 2.2 reported both at 2.0 and budgeted both at 2.0. It is a DEFAULT now, used only for
    // a leg the model gave no speed for, and the minutes and the amp-hours come from the leg's own
    // speed. A speed outside the bounds is refused the way everything else here is refused:
    // ignored, said out loud, fallen back from.
    let legMph = trollMph;
    let legHeld = null;
    if (P.mph != null) {
      legMph = P.mph; legHeld = P.held;
    } else if (c.speedMph != null) {
      const want = Number(c.speedMph);
      if (want >= TROLL_MPH_MIN && want <= TROLL_MPH_MAX) legMph = want;
      else warnings.push(`${c.runId} asked for ${c.speedMph} mph -- outside `
                       + `${TROLL_MPH_MIN}-${TROLL_MPH_MAX} mph, trolled at ${trollMph} instead`);
    }
    const legStartM = runM;
    const legLen = Math.round(c.lengthM);
    // Drawn the way it will be RUN, and priced the same way. The GPX, the map and the phone's "what
    // is next" all read this array in order, so a flipped leg whose geometry still ran the other way
    // would draw the boat backwards along its own track -- and cost the current the wrong way round.
    const trollCoords = P.coords && P.coords.length ? P.coords
      : (flipped ? (c.coordinates ? c.coordinates.slice().reverse() : [legStart, legEnd])
                 : (c.coordinates || [legStart, legEnd]));
    const mins = minutesFor(c.lengthM, legMph);
    // ── THE AMPS COME FROM THE WATER SPEED AND THE CLOCK FROM THE GROUND SPEED ───────────────────
    //
    // `ampHours()` uses its one speed argument for both, which is right on still water and wrong the
    // moment the water moves -- and it is WRONG IN THE DIRECTION THAT STRANDS HIM, because setting
    // the speed from the bait makes the upstream pass the SLOWER one over the ground, so a
    // current-blind cost reads the dearer direction as the cheaper. `ampHoursAlong()` walks the real
    // geometry and charges the draw at through-water speed; see its note in plan-candidates.js. No
    // wind here -- the assembler is never handed one -- and with nothing to resolve the two agree.
    const a = (P.ah != null && legMph === P.mph) ? P.ah
      : (riverCur != null
          ? ampHoursAlong(trollCoords, legMph,
                          { alongCurrentMph: upstreamOn(1) ? riverCur : -riverCur }).ah
          : ampHours(c.lengthM, legMph));
    if (legHeld && legHeld.held === false) {
      warnings.push(`${c.runId} cannot be trolled slow enough going `
                  + `${upstreamOn(1) ? 'upstream' : 'downstream'}: ${riverCur} mph of current puts `
                  + `the baits above their window at every speed this boat holds, so it runs at `
                  + `${legMph} mph over the ground and they are over-driven. Watch for blow-out.`);
    }
    // BOTH NAMES RESOLVE TO THE SAME PASS. `id` is the app's handle (`wateree_lake#412:p3`);
    // `structureId` is the lake's own name for the thing (`hump_7`) and is null for every type
    // the packs cannot name. The model is shown both and asked for `id`, so a stop that arrives
    // carrying the other one is a naming slip, not an invented structure — resolving it costs
    // one extra map and saves the stop. `id` wins on a collision; it is unique by construction.
    const byId = new Map();
    for (const h of (c.passes || [])) {
      if (h.structureId != null && !byId.has(h.structureId)) byId.set(h.structureId, h);
    }
    for (const h of (c.passes || [])) byId.set(h.id, h);

    const stops = [];
    for (const s of (firstVisit ? (stopsByRun.get(c.runId) || []) : [])) {
      const hit = byId.get(s.structureId);
      if (!hit) {
        // The model named something it was not handed. This is the whole guard: refuse it, say so,
        // and carry on — never place it at a guessed position.
        warnings.push(`dropped a stop on ${c.runId}: no structure "${s.structureId}" on that leg`);
        continue;
      }
      stops.push({
        id: `S${li + 1}.${stops.length + 1}`,
        // `hit.atM` is metres along the line AS DRAWN. Trolled the other way, the same piece of
        // structure sits the same distance from the OTHER end — so the mark has to be mirrored or
        // every stop on a flipped leg lands at its own reflection. `at` is a coordinate and does
        // not move; only the distance along does.
        atM: flipped ? Math.max(0, Math.round(c.lengthM - hit.atM)) : hit.atM,
        at: hit.at,
        structureId: hit.structureId,          // hump_2 / ledge_57, when the lake data names it
        structureRef: hit.id,                  // what the model asked for
        structureType: hit.type,
        structure: hit.what,
        // Depth comes from the structure, never a `?? 6`. That default once put a stop on a 41 ft
        // hump at six feet and then sized the jighead from it. Null is the honest answer when the
        // pipeline has no depth for that kind of feature.
        depthFt: hit.depthFt ?? null,
        offM: Math.round(hit.offM),
        rods: s.rods || [],
        durationMin: s.durationMin ?? DEFAULT_STOP_MIN,
        why: s.why ?? null,
        presentation: s.presentation ?? null,
        positioning: s.positioning ?? null,
      });
    }
    stops.sort((x, y) => x.atM - y.atM);
    stops.forEach((s, k) => { s.id = `S${li + 1}.${k + 1}`; });

    const stopMin = stops.reduce((t, s) => t + (s.durationMin || 0), 0);

    // A LEG WITH NOTHING IN THE WATER IS SAID OUT LOUD. IT IS NOT FILLED IN.
    //
    // Ryan, 2026-08-11: "i think baits are missing in a couple of lanes." Measured off that plan:
    // L1, L3, L5 and L7 carried rods; L2, L4 and L6 carried nothing. The model had rigged a DD2
    // (16-20 ft) and a DD3 (20-25 ft) and deployed them only where the WATER was 16-25 ft deep,
    // skipping the 30, 32 and 36 ft legs — it was matching bait depth to the lake bed.
    //
    // "the fish aren't on the bottom." A bait at 20 ft over 36 ft of water is right, and those
    // legs should have carried the same two rods. The fix belongs in the prompt (rules 6 and 7),
    // NOT here: carrying the previous leg's rods forward would paper over a wrong plan and make
    // it look complete, which is the one thing worse than an empty leg. So this reports and stops.
    if (!deploy) {
      warnings.push(`${c.runId} has no rods in the water for `
                  + `${(c.lengthM / 1609.34).toFixed(1)} mi. A leg is not fished by being in the `
                  + `list — check what got rigged and for what depth.`);
    }
    if (deploy) {
      for (const side of ['port', 'starboard']) {
        const id = deploy[side];
        if (id && !rods.some((r) => r.id === id)) {
          warnings.push(`${c.runId} deploys ${id} on the ${side} — no such rod in the loadout`);
        }
      }
    }

    // THE LIGHT THIS LEG IS FISHED IN, worked out before the rods are checked because the check
    // reads it: a bait whose own recorded technique names a light window is worth a word when the
    // leg is measured to be in another one. See capBaitDepth().
    const legLight = lightOn(clock, mins + stopMin);

    // No bait may run deeper than the shallowest water on this leg. See capBaitDepth().
    // `maxRunDepthFt` is preferred over `depthFt` because the two answer different questions:
    // the ceiling is the SHALLOWEST water on the leg, `depthFt` the MEDIAN. Both planners now
    // measure both from the same envelope profile — see waterBand() in plan-pieces.js — so the
    // fallback below only fires on a pack fitted before those profiles existed.
    // ── AND THE BAIT'S DEPTH IS SET BY THE WATER SPEED, NOT THE GROUND SPEED ────────────────────
    //
    // `capBaitDepth` runs the same physics the box does -- leadForDepth(), depthWindow() -- and every
    // one of those takes a speed THROUGH THE WATER, because that is the only speed a lip or a blade
    // or a lead responds to. It was handed `legMph`, which is now a GROUND speed on a river and is
    // out by the whole current in one direction and the whole current the other way: the same bait
    // on the same lead would have been reported running two different depths on the pass out and the
    // pass back, when in fact it runs the same depth both ways. That identity is also why `rodPlan`
    // may be copied onto pass 2 unchanged.
    const waterMph = riverCur != null
      ? Number((legMph + (upstreamOn(1) ? riverCur : -riverCur)).toFixed(2)) : legMph;
    // ── JUDGED ON EVERY PASS, AND SAID ONCE PER SENTENCE ────────────────────────────────────────
    //
    // The bait's DEPTH really is identical both ways on a river -- that is the whole point of handing
    // this the WATER speed rather than the ground speed, a few lines up -- so this was computed once
    // per reach and the answer copied onto the return pass, which stopped "put a Squarebill on no
    // lead at all" arriving twice about one rig.
    //
    // TWO THINGS IN HERE ARE NOT THE SAME ON BOTH PASSES, THOUGH. The rods can differ now
    // (`deployBack`), and the LIGHT never was the same: this call carries `legLight`, and the check it
    // feeds is the one that catches a bait whose own technique note says first light being dragged
    // back through full sun. Cached on the runId, the return pass inherited the outward answer and
    // that check never ran on the afternoon -- the half of the day it exists for.
    //
    // So it runs every pass, into a scratch list, and saidForRun decides what is news. Identical
    // sentences collapse; a sentence that differs because the hour or the pair differs is kept.
    // THE LEG'S ENVELOPE IN THE DIRECTION THE BOAT RUNS IT, computed once. The leg object below used
    // to flip this inline; capBaitDepth needs the same array to place a rise, and two flips of one
    // array in one function is one too many.
    const legEnvelope = c.envelope
      ? (flipped ? c.envelope.slice().reverse() : c.envelope) : null;
    // and the water on the line itself, the same way round (depthCues())
    const legEnvelopeLine = Array.isArray(c.envelopeLine) && c.envelopeLine.length
      ? (flipped ? c.envelopeLine.slice().reverse() : c.envelopeLine) : null;
    const fresh = [];
    const freshDecisions = [];
    // THE CHART'S RISE AND THE WATER OVER IT TODAY. See `poolOff` at the top of this function.
    const chartCeilingFt = Number(c.maxRunDepthFt ?? c.depthFt);
    const ceilingTodayFt = todayDepthFt(chartCeilingFt, poolOff);
    // A RISE THE DRAWDOWN HAS TAKEN OUT OF THE WATER is not a ceiling capBaitDepth() can check a
    // bait against -- it returns nothing for a ceiling at or under zero -- so it is said here.
    if (poolOff != null && chartCeilingFt > 0 && !(ceilingTodayFt > 0)) {
      fresh.push(`${c.runId}: the shallowest water on this leg is charted at ${chartCeilingFt} ft `
               + `and the lake is ${poolOff} ft below the level its chart was made at today, so that spot is dry or `
               + `awash — no bait on this leg was checked against it. Look at it before you run it.`);
    }
    // THE LEG'S OWN ENVELOPE, so a one-shoal ceiling can be told apart from water that is shallow all the way along. See
    // capBaitDepth. AND THE ENVELOPE ITSELF, so the rise can be placed rather than described as somewhere. Flipped here
    // once and reused by the leg below: `atM` on an upstream pass is measured from the end the boat actually starts at,
    // and a warning that quoted the drawn line's distance would be right about the wrong end of the leg.
    const legDepthArg = { medianFt: todayDepthFt(Number(c.depthFt), poolOff),
                          minFt: todayDepthFt(Number(c.depthMinFt), poolOff),
                          maxFt: todayDepthFt(Number(c.depthMaxFt), poolOff),
                          envelope: legEnvelope, stepM: c.envelopeStepM,
                          chartCeilingFt, drawdownFt: poolOff, oxygenFloorFt,
                          fitsSaid };
    let rodPlan = capBaitDepth(rods, deploy, ceilingTodayFt, waterMph,
                                 o.lureByName, c.runId, fresh, fish, legDepthArg, legLight,
                                 freshDecisions);
    // EVERY LINE OUT IN WHOLE COLOURS (1/2/27), the two out here and the one he swaps in below, where the planner asks for
    // it (`o.wholeColours`: both live planners do; the fitting above stays in feet). See wholeColourLead().
    if (o.wholeColours && deploy && typeof o.lureByName === 'function') {
      for (const id of [deploy.port, deploy.starboard].filter(Boolean)) {
        const rod = rods.find((r) => r.id === id);
        const wc = wholeColourLead(rod, rodPlan && rodPlan[id], waterMph, o.lureByName, ceilingTodayFt);
        if (wc) rodPlan = { ...(rodPlan || {}), [id]: { ...((rodPlan || {})[id] || {}), ...wc } };
      }
    }
    // THE ROD HE SWAPS IN GETS ITS LINE OUT TOO (1/2/27). His Lake Marion plan said "put R3 (PROBEROS Scale Spoon...) on in
    // place of R1" and no line out, and the plan's own 80 ft for that spoon on its 2 oz weight runs it 25-29 ft at 2 mph,
    // under the leg's 19.7 ft. So it is fitted the way the two out are, on the side it goes on, against this leg's
    // shallowest water, and said on the card's "If they are not producing" line. Its sentences would repeat the pair's, so
    // they are not said.
    const swap = (() => {
      const f = c.ifNotProducing;
      if (!f || !f.rodId || !f.insteadOf || !deploy || typeof o.lureByName !== 'function') return null;
      if (deploy.port === f.rodId || deploy.starboard === f.rodId) return null;
      const side = deploy.port === f.insteadOf ? 'port' : deploy.starboard === f.insteadOf ? 'starboard' : null;
      const rod = rods.find((r) => r.id === f.rodId);
      if (!side || !rod) return null;
      const fit = capBaitDepth(rods, { [side]: f.rodId }, ceilingTodayFt, waterMph, o.lureByName, c.runId, [], fish,
                               legDepthArg, legLight, []);
      const wc = o.wholeColours ? wholeColourLead(rod, fit && fit[f.rodId], waterMph, o.lureByName, ceilingTodayFt) : null;
      return wc ? { leadFt: wc.leadFt, colours: wc.colours, ...(wc.runsDepthFt ? { runsFt: wc.runsDepthFt } : {}) }
        : swapLineOut(rod, fit && fit[f.rodId], waterMph, o.lureByName);
    })();
    // THE WOOD THE LURES PASS OVER, AND WHAT IT IS TO EACH ROD IN THE WATER -- his rule, after the
    // cap, on the window the cap left each rod. A snag is a warning on the leg; the line stays where
    // it is. See plan-wood.js.
    const woodHere = deploy && wood.length
      ? woodOnLeg({ coords: trollCoords, pieces: wood, deploy, rods, belowTodayFt: belowToday,
                    windowFor: (rod) => rodWindowOnLeg(rod, rodPlan, waterMph, o.lureByName) })
      : [];
    for (const e of woodHere) {
      const w = woodWarning(c.runId, e, `about ${riseSentence([e.atM])}`);
      if (w) fresh.push(w);
    }
    for (const w of fresh) sayOnce(w);
    // Deduped the same way and by the same key, so a decision repeated across both passes of a
    // reach is still said once. It simply lands in the other list.
    for (const w of freshDecisions) sayOnceDecision(w);

    legs.push({
      id: `L${++li}`, type: 'troll',
      runId: c.runId, runIndex: c.runIndex,
      startM: legStartM, lengthM: legLen,
      // THE LEG IS A RANGE OF WATER AND SAYS SO. The median is what it is called; the two ends
      // are what a lure depth is judged against. Absent on a pack with no envelope profile.
      depthFt: c.depthFt, depthMinFt: c.depthMinFt ?? null, depthMaxFt: c.depthMaxFt ?? null,
      // HOW FAR THE LAKE IS BELOW THE LEVEL ITS CHART WAS MADE AT TODAY (poolOffsetFt()), which
      // every depth above is NOT adjusted for -- they are the chart's, and the leg is named by
      // them. The card's bait checks read this and take it off (see bottomClearance() in
      // plan-to-timeline.js). Absent when no chart level is measured, no level is published, or
      // the lake is at its chart's level, and then nothing is taken off anything.
      drawdownFt: poolOff ?? undefined,
      speedMph: legMph,
      // WHICH PASS OVER THIS WATER THIS IS. Stamped here for a river day, whose two passes are
      // siblings in `legList` rather than an inner loop, and by the pass loop below for a lake.
      pass: c.pass, ofPasses: c.ofPasses,
      deploy,
      // ── WHAT TO REACH FOR IF THESE TWO ARE NOT WORKING ─────────────────────────────────────
      //
      // Checked in planArgsFrom() against the pair this leg deploys, and checked AGAIN here against
      // the pair actually in the water on THIS PASS. The two can differ: `deployBack` may put a
      // different two rods on the run back, and a fallback that names a rod already out, or offers
      // to replace a rod that is not out, is worse than no sentence. Absent rather than adjusted,
      // because which rod is worth reaching for on the afternoon pass is a fishing call and not
      // arithmetic the app is entitled to make.
      ifNotProducing: (() => {
        const f = c.ifNotProducing;
        if (!f || !f.rodId || !f.insteadOf || !deploy) return undefined;
        const outThere = deploy.port === f.insteadOf || deploy.starboard === f.insteadOf;
        const alreadyIn = deploy.port === f.rodId || deploy.starboard === f.rodId;
        return outThere && !alreadyIn ? f : undefined;
      })(),
      // AND THE LINE OUT FOR IT ON THIS LEG, held off its shallowest water (1/2/27, `swap` above): {leadFt, colours?, runsFt?}
      ifNotProducingLine: (() => {
        const f = c.ifNotProducing;
        if (!swap || !f || !deploy) return undefined;
        const outThere = deploy.port === f.insteadOf || deploy.starboard === f.insteadOf;
        const alreadyIn = deploy.port === f.rodId || deploy.starboard === f.rodId;
        return outThere && !alreadyIn ? swap : undefined;
      })(),
      // WHAT THIS LEG ACTUALLY FISHES, where it differs from the bag. Only the rods capBaitDepth
      // had to move, keyed by rod id: { R2: { leadFt, runsDepthFt } }. Absent when the loadout's
      // own lead clears this leg, and every reader falls back to the rod.
      rodPlan: rodPlan || undefined,
      // ── AND WHAT THE SOUNDER IS FOR, WHEN THE PLAN CANNOT KNOW WHERE THE FISH ARE ──────────
      //
      // A sibling of `ifNotProducing` above, and deliberately not the same thing. That one answers
      // "these two baits are not getting bitten" and is the model's fishing call. This one answers
      // "the sonar says the fish are deeper than what I am pulling", which is arithmetic off his own
      // loadout, so the app owns it outright and states it on every troll leg whether or not
      // anything is wrong. See sonarContingency() for where each number comes from.
      //
      // Priced at the WATER speed, the same one capBaitDepth() judged the pair at, so the two can
      // never disagree about how deep the same rod is running on the same leg.
      sonarCheck: sonarContingency(rods, deploy, rodPlan, waterMph, o.lureByName),
      // FISH AT -> WHICH TWO RODS, WHAT SPEED, down to this leg's shallowest water today. See depthLadder().
      depthLadder: depthLadder(rods, deploy, rodPlan, waterMph, o.lureByName, ceilingTodayFt),
      // THE WOOD THE LURES PASS OVER, in the order the boat meets it, each piece with its top today
      // and each rod's verdict -- for the card, the cues and the exports. Absent when there is none.
      // Never a waypoint: "i just don't want to clutter up the screen with waypoints".
      wood: woodHere.length ? woodForLeg(woodHere) : undefined,
      batteryAh: round2(a),
      estDurationMin: Math.round(mins + stopMin), estStartTime: formatClock(clock),
      light: legLight,
      why: c.why ?? null,
      // WHICH WAY THE BOAT IS POINTED ON A RIVER, which is why the pass up and the pass back carry
      // two different `speedMph` over the same water. Read by laneTelemetry() in plan-builder.js,
      // which labels the leg with it; absent on a lake, where the question has no answer.
      heading: riverCur != null ? (upstreamOn(1) ? 'upstream' : 'downstream') : undefined,
      // Drawn the way it will be RUN -- see trollCoords, which is also what the leg was priced on.
      coordinates: trollCoords,
      trolledReversed: flipped || undefined,
      // The lap closed into itself with a wide turn, for the steering box (plan-areas.js). Only as laid: a leg run
      // the other way would go round it backwards.
      again: !flipped && Array.isArray(c.again) ? c.again : undefined,
      // a sweep's far end, likewise only as laid (plan-areas.js)
      sweep: !flipped && c.sweep && typeof c.sweep === 'object' ? c.sweep : undefined,
      // Reversed with the geometry, because station 0 is the start of the line AS DRAWN and a
      // flipped leg meets the stations the other way round. Absent on candidates that never
      // measured one, and every reader treats absent as "not known".
      envelope: legEnvelope || undefined,
      envelopeLine: legEnvelopeLine || undefined,
      envelopeStepM: c.envelopeStepM,
      stops,
      // WHAT THE LEG GOES BY, not just what the model chose to stop on.
      //
      // Ryan wants these on the Echomap as waypoints for a reason that is not navigation: "so i
      // can see them on the echomap to compare if they are actually showing where 1 garmin says
      // the structure is and 2 where the actual fish finder shows the structure is".
      //
      // That is a ground-truth loop, and it is the only instrument that can close the gaps this
      // project keeps writing down as unmeasurable. `near[]` carries no depth for timber, piles or
      // attractors, and how far a stand of wood rises off the bottom is "how tall is every tree
      // claude??? that is the answer lol" -- but a sounder passing over a marked stand answers it
      // one mark at a time. Same for whether the charted offsets are trustworthy at all.
      //
      // Mirrored on a flipped leg for the same reason `stops` are: `atM` is distance along the
      // line AS DRAWN, and the boat may run it the other way.
      marks: (c.passes || []).map((h) => ({
        id: h.id, type: h.type, what: h.what, at: h.at,
        // WHETHER `at` IS THE CHART'S POSITION OR JUST A POINT ON THE LINE. Set by the passes
        // builder in plan-candidates.js; the GPX note reads it so a pin the chart cannot place
        // stops claiming to be a charted position.
        charted: h.charted,
        // WHICH SIDE OF THE BEND, so the GPX waypoint can be called what it is. See markLabel().
        side: h.side,
        atM: flipped ? Math.max(0, Math.round(legLen - h.atM)) : h.atM,
        offM: h.offM,
        // Null stays null. A waypoint labelled with a guessed depth would poison the very
        // comparison it exists to enable.
        depthFt: h.depthFt ?? null,
        // A point or a cove sits at its tip; these say how deep the tip is and how far off it
        // `depthFt` is, so the mark's name can give both (planWaypoints in plan-tracks.js).
        shallowFt: h.shallowFt ?? null,
        deepWithinM: h.deepWithinM ?? null,
        worthFishing: h.weight === undefined ? undefined : h.weight > 0,
      })),
      // Reported, never scored. See catchSupport() in plan-candidates.js for why this is kept
      // out of the ranking, and why the resolution is "in this pocket" and not "on this line".
      yourHistory: historyForModel(c.support, c.markSupport),
    });
    const first = legs[legs.length - 1];
    runM += legLen; fishingM += legLen; ah += a; clock += mins + stopMin;

    // ── FISHING IT BACK ────────────────────────────────────────────────────────────────────────
    //
    // Ryan, 2026-08-31, on a Colonel Creek plan of seven legs and eight transits: "its because
    // they have no concept of running back the other direction... there should be almost no
    // deadheading there". He was right and it was structural, not a tuning problem: a runId could
    // appear once, so a pass could be fished once, and every return over water that had just
    // produced had to be spent as a transit to somewhere else. Measured off that plan's GPX, the
    // in-field deadhead was 2093 m against 4272 m fished; letting a leg be fished back takes it to
    // 1638 m against 5455 m. Clearwater went from 31% to 16% the same way.
    //
    // A pass is a piece of water, not an errand. `trollPasses` is the model's call -- the fishing
    // judgement about whether this stretch deserves a second look -- and everything below is the
    // arithmetic that call implies, which is the app's. Same split as orientLegs.
    //
    // EACH PASS IS A REAL LEG. It gets its own id, its own minutes, its own amp-hours and its own
    // geometry, because the boat really does run it and the budget really does pay for it. The
    // alternative -- one leg carrying a multiplier -- would have every reader of `lengthM`,
    // `coordinates` and `estDurationMin` quietly understating the day, and the GPX would draw one
    // track for two runs.
    //
    // STOPS AND LURE CHANGES BELONG TO THE FIRST PASS ONLY. A stop is a place he stops and casts;
    // repeating it because the trolling pass repeated would invent time he never agreed to spend.
    if (legPasses > 1) { first.pass = 1; first.ofPasses = legPasses; }
    for (let np = 2; np <= legPasses; np++) {
      const prev = legs[legs.length - 1];
      const passCoords = (prev.coordinates || []).slice().reverse();
      // ── AND ITS OWN SPEED, BECAUSE IT IS POINTED THE OTHER WAY ──────────────────────────────
      //
      // The pass back is not the pass out at the same number. On a river the bait's window is fixed
      // through the water and the current has changed sign, so the ground speed that holds it is a
      // different number -- and so are the minutes it takes and the amp-hours it costs. This is the
      // whole reason each pass is a real leg rather than one leg carrying a multiplier.
      const up = upstreamOn(np);
      const g = baitBand ? groundSpeedFor(baitBand, riverCur, up) : null;
      const passMph = g ? g.mph : legMph;
      const passMin = g ? minutesFor(c.lengthM, passMph) : mins;
      const passAh = riverCur != null
        ? ampHoursAlong(passCoords, passMph, { alongCurrentMph: up ? riverCur : -riverCur }).ah
        : a;
      // NO INVENTED CEILING ON THE PASS COUNT. What bounds the day is the time he has to be off
      // the water, which is already known here and already what the budget is judged against. So
      // the passes stop at the first one that would end after it, and say which one.
      if (returnMin != null && clock + passMin > returnMin) {
        warnings.push(`${c.runId} asked for ${legPasses} passes — stopped after ${np - 1}, `
                    + `pass ${np} would end after ${formatClock(returnMin)}`);
        break;
      }
      // AND NOT AT THE COST OF THE WATER STILL TO COME. See owedAfter(). An app decision, not
      // something he has to act on, so it is said with the other decisions.
      if (returnMin != null) {
        const passEnd = passCoords.length ? passCoords[passCoords.length - 1] : legFinish;
        const owed = owedAfter(ci, passEnd);
        if (clock + passMin + owed > returnMin) {
          const left = legList.length - ci - 1;
          decisions.push(`${c.runId} asked for ${legPasses} passes — stopped after ${np - 1}: pass `
                       + `${np} would end ${formatClock(clock + passMin)}, and the ${left} leg`
                       + `${left === 1 ? '' : 's'} still to come and the run home would then `
                       + `finish ${formatClock(clock + passMin + owed)}, after ${formatClock(returnMin)}`);
          break;
        }
      }
      // Once per direction, not once per pass: passes 3 and 4 repeat 1 and 2 and the warning with
      // them, and the same sentence four times reads as four problems.
      if (np === 2 && g && g.held === false) {
        warnings.push(`${c.runId} cannot be trolled slow enough going ${up ? 'upstream' : 'downstream'}: `
                    + `${riverCur} mph of current puts the baits above their window at every speed `
                    + `this boat holds, so pass ${np} runs at ${passMph} mph over the ground and they `
                    + `are over-driven. Watch for blow-out.`);
      }
      legs.push({
        ...first,
        id: `L${++li}`,
        startM: runM,
        speedMph: passMph,
        heading: riverCur != null ? (up ? 'upstream' : 'downstream') : undefined,
        batteryAh: round2(passAh),
        // No `stopMin`: the stops are on the first pass and are not repeated.
        estDurationMin: Math.round(passMin), estStartTime: formatClock(clock),
        // ITS OWN LIGHT, NOT THE FIRST PASS'S. A leg fished back is a later leg, and on a first-
        // light launch the pass down and the pass back are not in the same light at all.
        light: lightOn(clock, passMin),
        // Drawn the way it will be RUN, which is the way the pass before it was not.
        coordinates: passCoords,
        trolledReversed: prev.trolledReversed ? undefined : true,
        envelope: prev.envelope ? prev.envelope.slice().reverse() : undefined,
        envelopeLine: prev.envelopeLine ? prev.envelopeLine.slice().reverse() : undefined,
        // Mirrored off the pass before, for the same reason that one was mirrored off the line as
        // drawn: `atM` is distance along THIS pass, and this pass runs the other way.
        marks: (prev.marks || []).map((m) => ({
          ...m, atM: Math.max(0, Math.round(legLen - m.atM)),
        })),
        // The same wood, met the other way round: mirrored, and re-ordered by where this pass meets
        // it. The rods and the water are the same, so is every verdict.
        wood: prev.wood
          ? prev.wood.map((w) => ({ ...w, atM: Math.max(0, Math.round(legLen - w.atM)) }))
            .sort((x, y) => x.atM - y.atM)
          : undefined,
        stops: [],
        pass: np, ofPasses: legPasses,
      });
      runM += legLen; fishingM += legLen; ah += passAh; clock += passMin;
    }

    // WHERE THE BOAT STANDS WHEN THE LEG IS DONE. Fished an even number of times it is back at
    // the end it came in by, and the transit to the next leg is measured from there -- which is
    // the whole saving, and reading `legEnd` here would throw it away and route the next transit
    // from a place the boat is not.
    //
    // AND THAT IS THE END OF THE LAST PASS ACTUALLY RUN, NOT THE LAST PASS ASKED FOR. `legFinish`
    // was worked out from `trollPasses` before the loop above, and the loop stops early when a
    // pass would end after he is due back. Ryan's 2026-09-26 Wateree Pick Water day asked for two
    // passes on #1422, #1884 and #362, got one each, and the next transit left from the START of
    // each -- where the second pass would have finished -- so the plan and the GPX skipped about a
    // mile of water he would really have had to cover. The boat is where the last leg drawn ends.
    const ranPasses = legs.slice(legs.indexOf(first)).filter((l) => l.type !== 'transit');
    const lastRun = ranPasses[ranPasses.length - 1];
    const lastCoords = lastRun && lastRun.coordinates;
    cursor = lastCoords && lastCoords.length ? lastCoords[lastCoords.length - 1] : legFinish;
    // And the first pass says how many were really run, so "pass 1 of 2" is not printed on a leg
    // whose second pass was dropped.
    if (legPasses > 1 && ranPasses.length < legPasses) {
      for (const l of ranPasses) l.ofPasses = ranPasses.length;
      if (ranPasses.length === 1) { delete first.pass; delete first.ofPasses; }
    }
  }

  // ── THE ROUTE HOME ───────────────────────────────────────────────────────────────────────────
  //
  // Ryan, 2026-08-09, off the water: "this entire plan leaves me stranded miles from the ramp
  // with no timing included for getting home and no route to do it." Measured off that GPX: the
  // last leg ended 2.8 km from Clearwater Cove, and the plan carried no track home, no minutes
  // for it and no amp-hours for it. What it carried was a warning, in a list he never sees.
  //
  // THIS REVERSES A CLAUSE OF PLAN_SCHEMA_V2, ON PURPOSE, AND ONLY HALF OF IT. The schema says
  // "No return_to_launch ... when it does not [end at the ramp], the plan warns and adds
  // nothing", and it was right at the time: what it deleted was an INVENTED leg — a straight
  // line drawn from wherever the day finished back to the ramp, costed as if a kayak flies. That
  // stays deleted. What is added here is the same thing every other transit in the plan is: a
  // water-routed path from the transit router, with its own distance, its own amp-hours off the
  // curve and its own minutes, in `budget`, in `planRoute()` so it reaches the GPX, and on the
  // map. It is not a special kind of leg; it is a transit that happens to end at the ramp, and
  // `role: 'return'` is a label on it so the card can say "back to the ramp" and the map can
  // colour it, NOT a second leg type.
  //
  // When the router will not answer for this pair the straight line is still refused as a
  // finished answer: the leg is marked `unrouted`, validatePlan() fails it the way it fails any
  // other unrouted transit, and the warning says plainly that the way home has not been checked
  // for land. A straight line home is exactly the invention the schema deleted, so it is never
  // presented as a route — only as the shape of the problem.
  //
  // The over-battery and past-return-time checks below run on the budget AFTER this leg is in
  // it, which is the point: the trip home is now something the day can fail to afford.
  //
  // AND IT IS DRAWN HOWEVER SHORT IT IS. See homeOwed(): a 300 m run home is six minutes he spends
  // and a track his unit should carry, and leaving it off because it was short was a hand-picked
  // number deciding what he gets told.
  if (candidates.length && Array.isArray(o.launch)) {
    const gap = metresBetween(cursor, o.launch);
    if (homeOwed(gap)) {
      const p = joinEnds(transit(cursor, o.launch) || straight(cursor, o.launch),
                         cursor, o.launch);
      const len = Math.round(p.distanceM);
      const mins = minutesFor(p.distanceM, transitMph);
      const a = ampHours(p.distanceM, transitMph);
      const homeLeg = {
        id: `T${++ti}`, type: 'transit', role: 'return',
        startM: runM, lengthM: len,
        speedMph: transitMph, batteryAh: round2(a),
        estDurationMin: Math.round(mins), estStartTime: formatClock(clock),
        light: lightOn(clock, mins),
        coordinates: p.coordinates,
      };
      if (p.minDepthHeld === false) {
        homeLeg.minDepthHeld = false;
        homeLeg.shallowM = p.shallowM;
        warnings.push(`THE ROUTE HOME crosses ${p.shallowM ?? '?'} m of water shallower than the `
                    + `${p.askedDepthFt ?? '?'} ft you asked for`
                    + (Number.isFinite(p.shallowestFt) ? `, down to ${p.shallowestFt} ft` : '')
                    + ' — look at it before you run it.');
      }
      if (p.unrouted) {
        homeLeg.unrouted = true;
        warnings.push(`THE ROUTE HOME IS NOT WATER-ROUTED — ${homeLeg.id} is a straight line from `
                    + `the last leg to the ramp, ${(len / 1000).toFixed(1)} km of it. It can cross `
                    + 'land and it understates the amp-hours. Do not follow it.');
      }
      legs.push(homeLeg);
      runM += len; transitM += len; ah += a; clock += mins;
      cursor = o.launch;
    }
  }

  /* ── A ROD RIGGED AND NEVER PUT IN THE WATER IS A KNOT TIED FOR NOTHING ────────────────────────
   *
   * The mirror of "A LEG WITH NOTHING IN THE WATER IS SAID OUT LOUD", and nothing said it. Ryan,
   * 2026-09-18, reading a plan whose loadout carried a lipless crankbait: *"but a rod with a lipless
   * crankbait isnt offered on any leg?"* It was offered -- on the one reach the APP had removed.
   *
   * TWO DIFFERENT SENTENCES, BECAUSE THEY ARE TWO DIFFERENT FAULTS.
   *
   * A rod the MODEL rigged and then never deployed is its own miss, and it is the same currency as the
   * lure-change guard above: "a snap change is seconds, a fluoro leader is a knot with cold wet hands
   * in a moving kayak". The schema tells it that two rods is a complete answer and that rods it does
   * not name stay staged with whatever is already on them -- so naming a rod is asking for a retie.
   *
   * A rod stranded because fitRiverDay() CUT THE REACH IT WAS FOR is the app's doing, not the model's,
   * and saying "you rigged this for nothing" about it would be blaming him for our arithmetic. That
   * one names the reach that went, because the fix is a different day and not a different bait.
   *
   * A ROD THAT IS A LEG'S `ifNotProducing` IS NOT RIGGED FOR NOTHING. That field is the answer to
   * "these two are not working", and the schema calls it the reason the other four rods are aboard.
   * His Moultrie plan of 2026-10-04 named R4 as the fallback on seven of eight legs and was told
   * "R4 ... never goes in the water on any leg ... this one buys nothing", which reads as "do not
   * rig it" about the first rod he would reach for. Counted here only once it has survived the leg
   * check above (the fallback must name a rod not already out, in place of one that is).
   */
  const inWater = new Set();
  for (const l of legs) {
    for (const side of ['port', 'starboard']) {
      if (l.deploy && l.deploy[side]) inWater.add(l.deploy[side]);
    }
    for (const st of (l.stops || [])) for (const r of (st.rods || [])) inWater.add(r);
    if (l.ifNotProducing && l.ifNotProducing.rodId) inWater.add(l.ifNotProducing.rodId);
  }
  const strandedBy = new Map();
  for (const runId of (fitted.droppedRuns || [])) {
    // BOTH PAIRS, because a reach that came off the day may have had a second pair named for the run
    // back, and a rod rigged only for that is stranded by the cut exactly as an outward one is.
    for (const d of [(o.deploy && o.deploy[runId]) || {},
                     (o.deployBack && o.deployBack[runId]) || {}]) {
      for (const side of ['port', 'starboard']) {
        const id = d[side];
        if (id && !inWater.has(id) && !strandedBy.has(id)) strandedBy.set(id, runId);
      }
    }
  }
  // A PLAN WITH NO WATER IN IT HAS NOTHING TO DEPLOY ON, and saying "this rod never fishes" six times
  // about an empty day is noise on top of the one thing that matters. The emptiness is already the
  // story -- `assemblePlan({candidates: []})` must warn about nothing, which is its own test.
  const anyFished = legs.some((l) => l.type === 'troll');
  // A ROD KEPT AS HE TIED IT IS NO RETIE (1/2/27). His Lake Marion plan kept all six rods as tied and fished two, and
  // said of R2, R4 and R6 "a rod this plan names is a retie it is asking for" -- three warnings about knots nobody asked
  // him to tie. `fromLast.kept` is planArgsFrom()'s word that the bait named is the one already on the rod.
  for (const r of (anyFished ? rods : [])) {
    if (!r || r.staged || !r.id || inWater.has(r.id)) continue;
    if (r.fromLast && r.fromLast.kept === true) continue;
    const lure = r.lure ? `a ${r.lure}` : 'a bait';
    if (strandedBy.has(r.id)) {
      warnings.push(`${r.id} is rigged with ${lure} and its only water came off the day — it was `
                  + `deployed on ${strandedBy.get(r.id)} and nothing else. THAT IS THE APP'S DOING, `
                  + `not a bad pick: re-plan with a shorter day or a later return and it fishes.`);
    } else {
      warnings.push(`${r.id} is rigged with ${lure} and never goes in the water on any leg. Two rods `
                  + `is a complete answer and the other four stay staged with whatever is on them, so `
                  + `a rod this plan names is a retie it is asking for — and this one buys nothing.`);
    }
  }

  const windowMin = returnMin != null ? returnMin - launchMin : null;
  const plan = {
    planVersion: 2,
    meta: {
      water: o.water ?? null, slug: o.slug ?? null, ramp: o.ramp ?? null, date: o.date ?? null,
      launchTime: formatClock(launchMin),
      returnTime: returnMin != null ? formatClock(returnMin) : null,
      species: o.species || [],
    },
    conditions: o.conditions || {},
    loadout: held.loadout,
    legs,
    changes,
    budget: {
      totalM: runM, fishingM, transitM,
      usableAh: o.usableAh ?? null, plannedAh: round2(ah),
      windowMin, estPlannedMin: Math.round(clock - launchMin),
    },
    safety: o.safety || {},
    warnings,
    decisions,
  };

  // Say when the plan does not fit, rather than presenting it as if it does.
  if (o.usableAh && plan.budget.plannedAh > o.usableAh) {
    warnings.push(`needs ${plan.budget.plannedAh} Ah of ${o.usableAh} usable — over budget`);
  }
  if (windowMin && plan.budget.estPlannedMin > windowMin) {
    warnings.push(`estimated ${plan.budget.estPlannedMin} min against a ${windowMin} min window`);
  }
  // AND THE OTHER DIRECTION, WHICH NOTHING CHECKED. The over case above has been here since the
  // schema; a plan that fills a QUARTER of the window went through silently -- 131 minutes of 540
  // on Lake Wateree, 2026-09-14, finished at 08:12 on a day that runs to 15:00.
  //
  // THE THRESHOLD IS THE PLAN'S OWN SHORTEST LEG, not a number somebody picked. If the time left
  // over is at least as long as the shortest leg already in the plan, then one more leg of the
  // kind it already chose would have fit, and that is a fact about this plan rather than a rule
  // about days in general. A plan that leaves less than one leg of slack is simply full.
  if (windowMin && plan.budget.estPlannedMin < windowMin - DAY_SPARE_MIN) {
    const spans = legs
      .filter((l) => l && l.type !== 'transit')
      .map((l) => Number(l.estDurationMin))
      .filter((n) => Number.isFinite(n) && n > 0);
    const shortest = spans.length ? Math.min(...spans) : 0;
    const unspent = windowMin - DAY_SPARE_MIN - plan.budget.estPlannedMin;
    if (shortest > 0 && unspent >= shortest) {
      warnings.push(`fills ${plan.budget.estPlannedMin} of ${windowMin} min (its last hour kept back) — ${unspent} unspent, `
        + `and the shortest leg in it runs ${Math.round(shortest)} min, so about `
        + `${Math.floor(unspent / shortest)} more like it would have fit. A short day is a fine `
        + 'answer; an unexplained one is not.');
    }
  }
  // The old warning that lived here -- "last leg ends 2.8 km from the ramp ... not in the plan"
  // -- is gone because the thing it warned about is now in the plan. `cursor` is the ramp by
  // the time it gets here.
  // HOW MUCH OF THE DAY IS SPENT GETTING THERE. The budget has separated fishingM from transitM
  // since the schema was written and nothing ever read the split back. The ordering is the
  // model's (PLAN_SCHEMA_V2, "MODEL DECIDES: which runId, in which order") and it is now shown
  // the inter-leg distances to order on — see `transitToM` in plan-candidates.js — so this is
  // the check on whether it used them, in the plan where Ryan will see it rather than in a
  // console.
  if (plan.budget.totalM > 0 && transitM / plan.budget.totalM > TRANSIT_SHARE_WARN) {
    const pct = Math.round((transitM / plan.budget.totalM) * 100);
    warnings.push(`${pct}% of the day is deadheading — ${(transitM / 1000).toFixed(1)} km of `
                + `${(plan.budget.totalM / 1000).toFixed(1)} km with nothing in the water. `
                + 'The legs are good ones; the order they are in is expensive.');
  }
  const fluoro = changes.filter((c) => c.cost === 'fluoro').length;
  if (fluoro >= FLUORO_RETIE_WARN) {
    warnings.push(`${fluoro} fluoro reties — each one is a knot in a moving kayak`);
  }
  // TWO RODS THAT CAN BE SLOWED DOWN TO FISH AT 25 FT AND DEEPER, on any day that trolls water that deep. His rule,
  // 11/9: "for 25 and down the safest bet is slowing down an a-rig, spoon, paddletail, or bucktail". The prompt asks
  // for it; this says so when the plan did not do it, so the depth ladder's deep rows are not one rod or none.
  if (typeof o.lureByName === 'function') {
    const deepWater = (plan.legs || []).some((l) => l && l.type === 'troll'
      && Number(l.depthMaxFt ?? l.depthFt) >= DEEP_FROM_FT);
    const deepRods = rods.filter((r) => r && !r.staged && (!r.role || r.role === 'troll'))
      .filter((r) => { const l = o.lureByName(r.lure); return l && DEEP_TYPES.includes(l.type); });
    if (deepWater && deepRods.length < 2) {
      warnings.push(deepRods.length
        ? `This day trolls water ${DEEP_FROM_FT} ft and deeper, and only one rod rigged to troll can be slowed down to fish `
          + `that deep: ${deepRods[0].id} (${deepRods[0].lure}). Rig a second of the A-rig, a spoon, a paddletail or a `
          + 'bucktail before you leave.'
        : `This day trolls water ${DEEP_FROM_FT} ft and deeper, and no rod rigged to troll is an A-rig, a spoon, a `
          + `paddletail or a bucktail, the baits that reach fish at ${DEEP_FROM_FT} ft and deeper by slowing down. Rig two `
          + 'before you leave.');
    }
  }

  return plan;
}

/**
 * The day's route as one line, in order, for GPX and for drawing. Walks `legs` — there is no
 * separate route object to fall out of sync with the plan.
 */
export function planRoute(plan) {
  const out = [];
  for (const leg of (plan.legs || [])) {
    for (const p of (leg.coordinates || [])) {
      const last = out[out.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
    }
  }
  return out;
}

/** Every stop and change in the order the boat meets them, keyed on distance. */
export function planCues(plan) {
  const cues = [];
  for (const leg of (plan.legs || [])) {
    for (const s of (leg.stops || [])) {
      cues.push({ atM: leg.startM + s.atM, kind: 'stop', legId: leg.id, ref: s.id,
                  what: s.structure, rods: s.rods, depthFt: s.depthFt });
    }
  }
  for (const c of (plan.changes || [])) {
    cues.push({ atM: c.atM, kind: 'change', ref: c.id, what: `${c.rodId} → ${c.to}`, cost: c.cost });
  }
  cues.push(...depthCues(plan));
  cues.push(...woodCues(plan));
  return cues.sort((a, b) => a.atM - b.atM);
}

/**
 * THE WOOD, ANNOUNCED ONE SPREAD-LENGTH BEFORE IT, target and snag alike.
 *
 * The same lead as depthCues() and for the same reason: the baits trail the boat by about a spread,
 * so a cue fired one spread-length early arrives while there is still water between the baits and
 * the wood -- time to pick a rod up over a snag, or to watch the rod tips over a target. Read off
 * `leg.wood`, which assemblePlan() wrote from his rule (plan-wood.js). A target reads like "wood
 * under you, top 7 ft, your lures at 2".
 */
export function woodCues(plan, { spreadM = 27 } = {}) {
  const out = [];
  for (const leg of ((plan && plan.legs) || [])) {
    for (const e of (leg.wood || [])) {
      out.push({
        atM: (leg.startM || 0) + Math.max(0, e.atM - spreadM),
        kind: 'wood', legId: leg.id, ref: `${leg.id}:w:${e.id}`,
        woodId: e.id, topFt: e.topTodayFt,
        verdict: e.rods.some((r) => r.verdict === 'snag') ? 'snag' : 'target',
        aheadM: spreadM,
        what: woodCueText(e, spreadM),
      });
    }
  }
  return out;
}

/**
 * THE SHALLOW SPOT, ANNOUNCED BEFORE YOU REACH IT.
 *
 * Ryan's notification list: "depth change, lure change, weather warnings, stop and cast coming
 * up". Three of those already exist as cues. This is the fourth, and it is the one only the
 * envelope can answer — the sounder finds a shoal when the boat is on it, which is late, because
 * THE BAITS ARE STILL BEHIND THE BOAT.
 *
 * WHICH IS WHERE THE LEAD COMES FROM, and it is derived rather than invented. The spread runs
 * 60–100 ft behind — "a number the app already sets" — so a bait reaches a spot roughly one
 * spread-length after the boat does. Firing the cue one spread-length early means the warning
 * arrives while there is still water between the baits and the shoal. No reaction-time constant
 * is guessed at; if he wants more warning that is a longer spread, and the number moves with it.
 *
 * WHAT COUNTS AS A CHANGE is measured against the leg's own water, not a constant. A 6 ft rise on
 * a leg that runs 40 ft deep is scenery; the same rise on a leg that holds 12 ft is the spot that
 * decides the whole pass. So the trigger is the shallowest station on the leg and anything within
 * a stone's throw of it, which is exactly the water `holdsFt` was already reporting.
 *
 * Silent when the leg carries no envelope. Absent is not flat.
 */
export function depthCues(plan, { spreadM = 27 } = {}) {
  const out = [];
  // ONLY WHERE A BAIT COULD TOUCH (2026-12-22, Wateree). Ryan on the water: "I am still getting way too many shallow
  // water cards". The day had 52, twelve on Sweep 2's way out, every one 20-28 ft, under baits that run to 20: the sweeps
  // are laid over water no shallower than his deepest crankbait runs (bait-floor.js), so hugging that water put most of
  // each leg within 2 ft of its shallowest. His: "Lol I thought the sweeps were made not to run shallower than the
  // lure?" So with the day's trolled baits known (the loadout's runsDepthFt), a card comes only where the water on the
  // line is no deeper than the deepest of them runs. A plan with no such baits keeps the leg's-shallowest rule below.
  const deepest = deepestTrolledFt(plan);
  for (const leg of ((plan && plan.legs) || [])) {
    // ON THE LINE, NOT BESIDE IT (2026-12-21). Ryan, on Moultrie with the box holding the line within a few metres:
    // "I keep getting shallow water ahead but I am pretty sure it is talking about water way off to the side". He was
    // right: `envelope` is the shallowest water within the wander (25 m) either side, and where the cards said 17-20 ft
    // his sounder read 32-48 ft on the line (the box's logs). So the card reads the water on the line itself where the
    // leg carries it (`envelopeLine`), and the wander only on a leg that does not.
    const env = Array.isArray(leg.envelopeLine) && leg.envelopeLine.length >= 3 ? leg.envelopeLine : leg.envelope;
    const step0 = leg.envelopeStepM;
    if (!Array.isArray(env) || env.length < 3 || !(step0 > 0)) continue;
    // WHERE A STATION IS (12/22). A loop's or a sweep's stations were taken with every vertex kept (densify()), closer
    // than the step, so index x step put a card up to half as far again along the leg as its water: Sweep 2's way out,
    // 3.29 km, read as 4.76 km. Plans laid from now take a station every step along (everyM()), whose stations x step is
    // never more than one step past the leg's end. One saved before, whose stations x step runs further past its own
    // length than that, has them spread over that length instead.
    const lenM = Number(leg.lengthM);
    const step = Number.isFinite(lenM) && lenM > 0 && (env.length - 1) * step0 > lenM + step0
      ? lenM / (env.length - 1) : step0;
    const real = env.filter((d) => d >= 0);
    if (!real.length) continue;
    if (deepest) {
      let firedAt = -Infinity;
      for (let i = 0; i < env.length; i++) {
        if (env[i] < 0 || env[i] > deepest.ft) continue;
        const spotM = i * step;
        if (spotM - firedAt < spreadM * 3) continue;   // one card a shoal, as below
        firedAt = spotM;
        out.push({
          atM: (leg.startM || 0) + Math.max(0, spotM - spreadM),
          kind: 'depth', legId: leg.id, ref: `${leg.id}:d${i}`,
          depthFt: env[i], baitFt: deepest.ft, bait: deepest.lure,
          aheadM: spreadM,
          what: `${env[i]} ft in ${spreadM} m, and your ${deepest.lure} runs to ${deepest.ft} ft: it can touch`,
        });
      }
      continue;
    }
    const min = Math.min(...real);
    // A DEPTH-CHANGE CUE HAS TO FIRE ON A CHANGE, and the first version did not check for one.
    // `min` is the shallowest station, so on FLAT water every station is the shallowest and it
    // fired at all of them -- a 30 ft leg announcing "30 ft ahead, the shallowest water on this
    // leg" every 40 m, which is noise dressed as a warning.
    //
    // The bar is 2 ft below the leg's own median, and 2 ft is not a preference: the chart is
    // contoured in feet, the corridor spans 1-4 ft on Wateree, and the pool sits about two feet
    // down. A rise smaller than that is inside the measurement, not a shoal.
    const sorted = real.slice().sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    if (min > median - 2) continue;
    // Within 2 ft of the shallowest is the same spot as far as a bait is concerned.
    let fired = -Infinity;
    for (let i = 0; i < env.length; i++) {
      if (env[i] < 0 || env[i] > min + 2) continue;
      const spotM = i * step;
      // One cue per shoal, not one per station: consecutive stations are the same shallow water.
      if (spotM - fired < spreadM * 3) continue;
      fired = spotM;
      const atM = Math.max(0, spotM - spreadM);
      out.push({
        atM: (leg.startM || 0) + atM,
        kind: 'depth', legId: leg.id, ref: `${leg.id}:d${i}`,
        depthFt: env[i],
        aheadM: spreadM,
        what: `${env[i]} ft in ${spreadM} m — the shallowest water on this leg, and your baits `
            + `are still behind you`,
      });
    }
  }
  return out;
}

/**
 * The deepest any trolled bait of the day runs, from the loadout (`runsDepthFt` [shallow, deep] on each rod): rods to
 * troll only (no cast rods), none staged. `{ft, lure}`, or null when the plan carries no such depths.
 */
export function deepestTrolledFt(plan) {
  const rods = (plan && plan.loadout && Array.isArray(plan.loadout.rods)) ? plan.loadout.rods : [];
  let best = null;
  for (const r of rods) {
    if (!r || r.staged || (r.role && r.role !== 'troll')) continue;
    const d = Array.isArray(r.runsDepthFt) ? Number(r.runsDepthFt[1]) : NaN;
    if (Number.isFinite(d) && d > 0 && (!best || d > best.ft)) best = { ft: d, lure: String(r.lure || 'bait') };
  }
  return best;
}

/**
 * WEATHER — THE ONE LEGITIMATE EXCEPTION TO DISTANCE-INDEXING, AND IT SAYS SO.
 *
 * PLAN_SCHEMA_V2 is emphatic that every trigger is metres, because "the clock starts drifting the
 * moment he hooks a fish, and it never catches up". That reasoning is about the BOAT. Weather does
 * not care where the boat is: a storm arrives at two o'clock whether he has covered three miles or
 * eight, so a distance-keyed storm warning would fire late on exactly the day he stopped to fish.
 *
 * So these carry `atHour` and no `atM`, deliberately. Do not "fix" this by deriving a distance —
 * that would reintroduce the drift the schema exists to keep out, pointing the other way.
 *
 * THUNDER IS NOT WEATHER, IT IS AN EVACUATION. Ryan: "not just wind... thunderstorms/rain would be
 * a big one too". Lightning is the one hazard a pedal kayak has no answer to.
 *
 * AND THE LEAD TIME IS DERIVED, not chosen — the same move as the spread-length lead on a depth
 * cue. Getting off the water takes as long as the run home takes, and the plan knows the furthest
 * point of the day from the ramp. So the warning is "leave by", computed from that distance at
 * transit speed. It uses the FURTHEST point rather than a guess at where he will be, because
 * where he will be depends on the clock and the clock is the thing that cannot be trusted. A
 * bound, not a prediction.
 */
export function weatherCues(plan, weatherByHour, o = {}) {
  const transitMph = o.transitMph ?? 3.5;
  const out = [];
  // The furthest any leg gets from the ramp: the worst run home this plan can owe.
  let farthestM = 0;
  for (const leg of ((plan && plan.legs) || [])) {
    for (const key of ['transitFromRampM', 'transitToRampM']) {
      const v = Number(leg[key]);
      if (Number.isFinite(v) && v > farthestM) farthestM = v;
    }
  }
  if (!farthestM && Number.isFinite(o.farthestM)) farthestM = o.farthestM;
  const homeMin = Math.round(minutesFor(farthestM, transitMph));
  const hhmm = (h) => `${String(Math.floor(((h % 24) + 24) % 24)).padStart(2, '0')}:`
                    + `${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

  // ── NWS WATCHES, WARNINGS AND ADVISORIES ────────────────────────────────────────────────
  //
  // Ryan, 2026-08-25: *"the weather alerts absolutely need to be included in the
  // notifications.js that sends alerts from my phone to the garmin echomap ... but are these
  // current alerts or forecasted?"*
  //
  // BOTH, AND `severity` IS WHICH. Measured off the live layer the same day:
  //
  //     Flash Flood Watch   issued 12:17   onset 14:00 same day     1h43m out
  //     Flash Flood Watch   issued 12:17   onset 12:00 NEXT DAY      ~24h out
  //     Fire Weather Watch  issued 10:39   onset 12:00 in TWO DAYS   ~2 days out
  //
  // A Warning is in effect. A Watch is a forecast. An Advisory is in effect and milder. So a
  // Watch gets the same treatment as forecast thunder -- the leave-by, computed from the run
  // home -- and a Warning already in effect fires on the next tick because its hour is behind us.
  // One formula covers both: the cue's hour is the hazard's start minus the run home.
  //
  // ONLY TODAY'S. A watch whose onset is noon on Thursday must not fire a notification on
  // Tuesday, and hour-of-day alone cannot tell those apart -- the date has to be read.
  const nowMs = Number.isFinite(o.now) ? o.now : Date.now();
  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const today = dayKey(new Date(nowMs));
  const SEVERITY = { Warning: 'stop', Watch: 'stop', Advisory: 'note', Statement: 'note' };

  for (const h of (o.hazards || [])) {
    if (!h || !h.begins) continue;
    const begins = new Date(h.begins);
    if (!Number.isFinite(begins.getTime())) continue;
    // Already over. A lapsed warning is not a warning.
    if (h.ends) {
      const ends = new Date(h.ends);
      if (Number.isFinite(ends.getTime()) && ends.getTime() < nowMs) continue;
    }
    const begun = begins.getTime() <= nowMs;
    if (!begun && dayKey(begins) !== today) continue;   // a future day is not today's cue

    // A STATEMENT IS A NOTE UNTIL ITS OWN TEXT SAYS THUNDERSTORM.
    //
    // This is the only lightning signal available to this app. NWS publishes no strike data and
    // NOAA's GOES strike-density service was retired in 2023, so what is left is the forecaster
    // saying so in a Special Weather Statement -- issued for exactly the storm that throws
    // lightning without clearing the severe bar. `storm` is read from the CAP text in the Worker.
    //
    // NULL IS NOT FALSE. An unreadable statement stays a note rather than being escalated on a
    // guess or dismissed as fog; the label says the text could not be read, so the silence is
    // visible instead of being mistaken for an all-clear.
    let sev = SEVERITY[h.severity] || 'note';
    let unread = false;
    if (h.severity === 'Statement') {
      if (h.storm === true) sev = 'stop';
      else if (h.storm !== false) unread = true;
    }
    const startH = begins.getHours() + begins.getMinutes() / 60;
    // In effect already -> its own hour, which is behind us, so the next tick fires it.
    // Still coming -> back it off by the run home, the same arithmetic the thunder cue uses.
    const atHour = begun ? startH : Math.max(0, startH - homeMin / 60);
    const label = (h.type || `${h.severity || 'Weather'} in effect`)
      + (unread ? ' (statement text could not be read — check it)' : '');
    out.push({
      atHour, kind: 'hazard', severity: sev, code: h.id || null,
      what: begun
        ? `${label} IN EFFECT now${h.ends ? ` until ${hhmm(new Date(h.ends).getHours()
            + new Date(h.ends).getMinutes() / 60)}` : ''}. Issued by NWS for this point.`
        : `${label} from ${hhmm(startH)}. The furthest this plan gets from the ramp is `
          + `${(farthestM / 1609.34).toFixed(1)} mi, which is ${homeMin} min home at `
          + `${transitMph} mph — so leave by ${hhmm(atHour)}.`,
    });
  }

  let saidThunder = false;
  for (const w of (weatherByHour || [])) {
    if (!w || !Number.isFinite(w.hour)) continue;
    if (w.thunder && !saidThunder) {
      saidThunder = true;                       // one evacuation notice, not one per stormy hour
      const leaveBy = w.hour - homeMin / 60;
      out.push({
        atHour: Math.max(0, leaveBy), kind: 'weather', severity: 'stop', code: w.code,
        what: `Thunderstorms forecast from ${hhmm(w.hour)}. The furthest this plan gets from the `
            + `ramp is ${(farthestM / 1609.34).toFixed(1)} mi, which is ${homeMin} min home at `
            + `${transitMph} mph — so leave by ${hhmm(leaveBy)} to be off the water before it. `
            + `You cannot outrun lightning in a kayak.`,
      });
    } else if (w.rain && (w.chancePct == null || w.chancePct >= 50)) {
      out.push({
        atHour: w.hour, kind: 'weather', severity: 'note', code: w.code,
        what: `Rain likely around ${hhmm(w.hour)}`
            + (w.chancePct != null ? ` (${w.chancePct}%)` : '')
            + ` — visibility and comfort, not a reason to come in.`,
      });
    }
  }
  // Rain hours run in blocks; the first of each block is the useful one.
  const seen = new Set();
  return out.filter((c) => {
    // A hazard is one notice about one product, never a block of hours to thin out.
    if (c.kind === 'hazard') return true;
    if (c.severity === 'stop') return true;
    const k = Math.floor(c.atHour);
    if (seen.has(k - 1) || seen.has(k - 2)) { seen.add(k); return false; }
    seen.add(k);
    return true;
  });
}

/** A plan whose distance spine is broken cannot drive the phone. Returns a list of problems. */
export function validatePlan(plan) {
  const bad = [];
  let expect = 0;
  for (const leg of (plan.legs || [])) {
    if (leg.startM !== expect) bad.push(`${leg.id} starts at ${leg.startM}, expected ${expect}`);
    expect = leg.startM + leg.lengthM;
    for (const s of (leg.stops || [])) {
      // +1 m of slack: a pass sits at an integer metre along the unrounded window, and the leg
      // length is that window rounded, so the last structure on a leg can land one metre past it.
      if (s.atM < 0 || s.atM > leg.lengthM + 1) bad.push(`${s.id} at ${s.atM} m is outside ${leg.id}`);
      if (!Array.isArray(s.at) || s.at.length !== 2) bad.push(`${s.id} has no position`);
    }
    if (!Array.isArray(leg.coordinates) || leg.coordinates.length < 2) {
      bad.push(`${leg.id} has no geometry`);
    }
    // NAVIGABILITY. "A plan is emitted only if every vertex of every leg lies in navigable
    // water", and "leg" means every entry in plan.legs, transits included. The full test — every
    // vertex, and every vertex densified at 60 m along a transit, resolved against the pack's
    // water_graph.bin — lives in Worker/water.js:839-857 and needs the graph, which the browser
    // does not have. What IS knowable here is provenance: a routed leg came off the graph, an
    // unrouted one is a straight line nothing water-tested. That is the assertion, and it is not
    // a stand-in for the vertex test: it is the half that can be made without inventing data.
    if (leg.unrouted) {
      bad.push(`${leg.id} is not water-routed — a straight line between two leg ends is never a `
             + 'valid transit');
    }
  }
  if (plan.budget && plan.budget.totalM !== expect) {
    bad.push(`budget.totalM ${plan.budget.totalM} does not match the legs (${expect})`);
  }
  return bad;
}
