/**
 * plan-to-timeline.js — a v2 plan, in the shape the rest of the Plan tab already reads.
 *
 * WHY THIS EXISTS
 * ---------------
 * 2026-08-08. Ryan on the first v2 plan he ran: "you bolted this thing on, didn't replace the old
 * version, it looks visually different in smart plan doesn't work with the json, html or preview
 * buttons... it is pretty much an after thought and worse than what i had before by a lot."
 *
 * Preview, Print, ⬇JSON and ⬇HTML never read v2's markup — they read `collectPlan()`, and
 * `collectPlan()` reads `window._smartPlanTimeline`. So the plan is converted here into the one
 * shape the tab already understands, and drawn by the renderer that draws everything else.
 *
 * WHAT CHANGED ON 2026-08-09, AND WHY
 * -----------------------------------
 * The first version of this file walked `plan.legs` and keyed everything on time. PLAN_SCHEMA_V2
 * says the opposite twice:
 *
 *   "THE PLAN IS INDEXED BY DISTANCE, NOT TIME"
 *   "planCues(plan) — every stop and change in the order the boat meets them, keyed on distance
 *    along the day. The timeline and the phone's notifications read this, not the legs directly."
 *
 * Ryan's reason for the rule: "every time i catch a fish i am going to slow down or stop
 * completely so more like it needs to be a distance from thing not a time to thing." The clock
 * starts drifting the moment he hooks a fish and never catches up.
 *
 * The old adapter computed the spine correctly upstream and then deleted it at this boundary. Not
 * one metre value survived into the timeline, the exported JSON or the HTML. What DID survive was
 * `routeContext.etaMin` — and it was not even the stop's own position, it was the whole leg's
 * `estDurationMin` copied onto every stop on that leg, so two stops three kilometres apart
 * carried the same number and the cards read "~45min in" for both.
 *
 * So this version:
 *
 *   - takes stop and change order, and every absolute `atM`, from `planCues(plan)`;
 *   - puts `atM` and `legId` on EVERY entry, and sorts on `atM` and nothing else;
 *   - emits `changes` as entries. A day with three lure swaps used to ship as a day with none:
 *     the change objects were built correctly by the assembler and then dropped here;
 *   - carries `parentLegId` on a stop, and `stopIds` on its leg, because a stop is a pause
 *     INSIDE a leg. The array is a render ORDER, not a claim that a stop is a peer of a leg;
 *   - numbers `step` on LEGS ONLY. A stop keeps the schema's own `S<leg>.<n>` identity and is
 *     never renumbered into a flat sequence;
 *   - names every time-shaped field `est*`. The prefix exists so no code can treat an estimate
 *     as authoritative without the name arguing back, and that protection was being lost one hop
 *     downstream the moment `estDurationMin` was copied into a key called `etaMin`.
 *
 * WHAT READS WHAT (measured, not assumed)
 * ---------------------------------------
 *   plan-builder.js:121   collectPlan()          <- window._smartPlanTimeline
 *   plan-builder.js:445   buildPlanPreviewHtml() <- p.timeline
 *   plan-builder.js:231   castingStops           <- window._smartPlanStopCandidates
 *   plan-builder.js:264   p.routeRods            <- window._smartPlanRouteRods
 *   plan-builder.js:329   p.rationale            <- window._smartPlanRationale
 *   plan-builder.js:114   p.trolling.phaseSpeeds <- window._smartPlanPhaseRoutes
 *   smart-plan-ui.js:534  the timeline cards     <- the `unified` argument
 *
 * `_groqPlanTimeline` must be cleared. plan-builder.js:194 falls back to it when the unified
 * timeline is empty and assigns the raw generator timeline straight through — entries with no
 * `step`, no `key`, and `speed` where `speedMph` is expected. A stale one from a v1 run in the
 * same session would quietly render instead of this.
 *
 * Pure. No DOM, no window. The caller installs the result — see smart-plan-v2-wiring.js.
 */

import { planCues, risesAtM, riseSentence, bottomGapFt } from './plan-assemble.js';
import { todayDepthFt } from '../utils/water-conditions.js';
import { HIS_CLEAR_FT } from '../utils/wood.js';
import { ozLabel } from '../utils/oz.js';
import { lightLabel } from '../utils/light-state.js';
import { castHeadOz } from '../utils/cast-head.js';
import { DIVER } from '../data/tackle-inventory.js';
import { SNAP_AT_COLOURS } from '../data/dive-charts.js';
import { colourSay } from '../utils/in-the-water.js';
import { trollGroups, sweepsOf, sweepsSaid } from '../utils/one-troll.js';

/** His diver as the cards name it (12/10): "Jet Diver 20". */
const DIVER_SHORT = DIVER ? DIVER.name.replace(/^Luhr-Jensen /, '') : 'diver';

// THE MAP AND THE CARD SHARE ONE PALETTE, and this is where it lives.
//
// Ryan, 2026-08-09: "the 2 routes and the transits need to be in different colors... i can't
// tell what is what." On the map they were all the same magenta, because map-init.js coloured a
// track by matching its NAME against v1's phase names ("Phase 1 Dawn") and every v2 track is
// called `L1 · 22.4 ft` or `T2 · transit`, so all of them fell through to the default. On the
// card stack they already had these colours. Exporting them is what lets a line on the water and
// a card on the screen be the same colour, which is the whole of what he asked for.
/**
 * ONE COLOUR PER TROLL LEG, AND CONSECUTIVE LEGS MUST NOT BE THE SAME COLOUR FAMILY.
 *
 * 36dbb56 gave every leg its own entry from this list and that was necessary, not sufficient.
 * The list it gave them was `#00e5ff, #00bcd4, #ffb300, #ff9800, ...` — cyan then a darker cyan,
 * amber then a slightly redder amber. A two-leg day therefore drew two cyan lines, which are two
 * different hex values and one colour to the eye at 2.5 px on a chart in daylight. Ryan,
 * 2026-08-09, after 36dbb56 shipped: "the 2 trolling lanes themselves need to be different colors
 * from each other."
 *
 * So the ORDER is the fix, not the count. The six hues below are spread around the wheel and then
 * sequenced so that every consecutive pair is at least 75 degrees of hue apart — legs 1 and 2 are
 * 160 degrees apart, which is as far as two colours get. The near-twins that caused this are
 * gone. Positions 5 and 6 exist so a long day does not wrap early; a plan has never had more than
 * three troll legs.
 *
 * The 75-degree floor IS A JUDGEMENT AND NOT A MEASUREMENT. Nothing tested how far apart two
 * lines have to be to read as different on the water; 75 is simply comfortably past the 10 and 30
 * degrees that produced the complaint, and it is asserted in plan-tracks.test.js so a future
 * addition to this list cannot quietly reintroduce a twin.
 *
 *   1 cyan   2 orange   3 violet   4 green   5 pink   6 yellow
 */
export const LEG_COLORS = ['#00e5ff', '#ff6d00', '#7c4dff', '#76ff03', '#ff4081', '#ffea00'];
/**
 * ONE COLOUR A LOOP, NOT ONE A LEG.
 *
 * A day built by "Plan it as one troll" is one to four loops from the ramp, each a leg out and a
 * leg home (`runId` `<slug>#loopN-out` / `#loopN-back`, plan-troll-loop.js). Coloured one per leg
 * off LEG_COLORS, every loop's out and home were two unrelated colours, and a four-loop day has
 * eight legs against six colours, so loop 4 came round in loop 1's cyan and orange. Ryan,
 * 2026-10-03, on a four-loop Moultrie day: "the color on these lanes confuse me... it is really
 * hard looking at the map to figure out which lane is which... a bunch look to start and end in
 * the same place? are the out and back of loops the same color?" Offered one colour a loop, home
 * dashed and in the darker shade of it: "yeah go ahead".
 *
 * Each pair is a Garmin bright colour and its own dark twin (parsers.js GARMIN_COLORS), so the
 * shade a line has on the map is the shade it has on the ECHOMAP, and the cue lines and ADM
 * boundaries made from a leg's colour follow without being told about loops. Green is left out
 * because its dark twin is the run home's. The 8/09 rule -- lanes side by side must not share a
 * colour family -- still holds BETWEEN loops: in this order every loop is at least 120 degrees of
 * hue from the next (asserted in plan-tracks.test.js). Within a loop the out and home share a hue
 * on purpose; that is the change he asked for.
 *
 *   loop 1 magenta   loop 2 yellow   loop 3 cyan   loop 4 red      [out, home]
 */
export const LOOP_COLORS = [
  ['#e040fb', '#9c27b0'],
  ['#ffea00', '#c6a700'],
  ['#00e5ff', '#0097a7'],
  ['#ff1744', '#c62828'],
];

/** `{ n, half }` for a leg of a loop day, from its runId; null for any other leg. */
export function loopOf(leg) {
  const m = /#loop(\d+)-(out|back)$/.exec(String((leg && leg.runId) || ''));
  return m ? { n: Number(m[1]), half: m[2] } : null;
}

/** The colour a loop's leg draws in -- the loop's colour, the dark shade on the way home -- or null. */
export function loopColor(leg) {
  const l = loopOf(leg);
  if (!l || !(l.n >= 1)) return null;
  const pair = LOOP_COLORS[(l.n - 1) % LOOP_COLORS.length];
  return l.half === 'back' ? pair[1] : pair[0];
}

/** A deadhead: grey, because nothing is in the water and it should recede. */
export const TRANSIT_COLOR = '#78909c';
/** The run home: its own colour, and not one the leg cycle reaches in a normal day. */
export const RETURN_COLOR = '#00e676';
const CHANGE_COLOR = '#ffd54f';

const M_PER_MILE = 1609.34;

const miles = (m) => (Number(m) || 0) / M_PER_MILE;
const clean = (s) => (s == null ? '' : String(s));

/** "1.24 mi" — how far into the day this is. The only sort key, and the only cue the phone needs. */
export function markMi(atM) {
  return `${miles(atM).toFixed(2)} mi`;
}

/**
 * Rod ids to the display shape `rodSlotHtml()` and the preview both read.
 *
 * `side` is what the preview prints, and it is positional in the card renderer: rods[0] is the
 * port slot and rods[1] starboard, regardless of what `side` says. So the ORDER here matters more
 * than the label does.
 */
/**
 * The one sentence per leg that his technique cannot supply.
 *
 * "let out a bunch of line if the rod tips starts bouncing it is tapping bottom... reel up" finds
 * the bottom, and on a leg where the baits are meant to be well above it that is the wrong place
 * to end up. This says which leg is which, out of the numbers already on the rods -- it states the
 * bottom and where the baits run and lets those speak, rather than inventing a "well above" line
 * to be over or under.
 */
function bottomNote(rods, leg) {
  const withGap = (rods || []).filter((r) => r && r.clearance);
  if (!withGap.length) return '';
  const floorFt = withGap[0].clearance.floorFt;
  // THE BOTTOM TODAY, AND WHERE THAT NUMBER CAME FROM. On a lake that publishes a level the floor
  // is the chart less the drawdown (see bottomClearance()), and the sentence says so -- a figure
  // that disagrees with the leg's own charted range and does not say why is a figure he will not
  // trust. With no offset it says the number is the chart's.
  const c0 = withGap[0].clearance;
  const chartFloorFt = c0.chartFloorFt ?? floorFt;
  const bottomIs = c0.drawdownFt != null
    ? `Bottom is ${floorFt} ft here today — the chart's ${chartFloorFt} ft `
      + `${c0.drawdownFt > 0 ? 'less' : 'plus'} the ${Math.abs(c0.drawdownFt)} ft the lake is `
      + `${c0.drawdownFt > 0 ? 'below' : 'above'} the level its chart was made at — and`
    // No offset is also every lake whose chart level his sounder has not measured, and the chart
    // there is only the chart (2026-09-27, poolOffsetFt()) -- so it says whose number it is.
    : `Bottom is ${floorFt} ft here on the chart and`;
  const taps = withGap.filter((r) => r.clearance.taps);
  const runs = withGap.map((r) => r.depth).filter(Boolean).join(' and ');
  if (taps.length) {
    // AND WHAT TO DO ABOUT IT IF HE WANTS THE BAIT OFF THE RISE. From 2026-09-14 to 2026-10-01 a
    // bait that cleared the water the pass mostly is kept the lead he set and the rise was flagged
    // here with the lead that would clear it. Since 2026-10-01 capBaitDepth() shortens the lead
    // so one bait clears the whole pass ("sure go ahead", item 28), so a bait still tapping on the
    // card is one no lead lifts, and `clearsAt` is null for it. Kept for that case and for plans
    // saved before the change. One number, whichever bait is deepest into the rise.
    // `> 0` AND NOT JUST FINITE, for the reason spelled out on `clearsAt` in clearanceOf(): a lead
    // of zero is a bait in the wake, not a lead. Both ends check it because both ends print it.
    const lifts = taps.map((r) => r.clearance.clearsAt)
      .filter((n) => Number.isFinite(n) && n > 0);
    // ── AND THE CHART DOES SAY WHERE. IT HAS SAID SO SINCE THE DRIFT SHIPPED AN ENVELOPE ───────
    //
    // Ryan, 2026-09-21: *"unless you are going to give me a way in the app to know where these
    // station numbers are it is useless to mention them to me as i have no idea where they are"*.
    //
    // This sentence ended "the chart does not say where on the leg it is" — hardcoded, and false.
    // The leg carries `envelope` (`envelope_line_ft`, sliced to this window) and `envelopeStepM`,
    // and the index IS the distance. selectCandidates() says so in as many words where it cuts the
    // slice, and capBaitDepth's warning has located the rise off those two fields since 2026-09-19
    // — after Ryan read the "does not say where" line four times on one plan. The card, which is
    // the thing he reads while rigging, went on claiming ignorance of a number sitting on the leg
    // it was handed. A value the app computed and addressed to nobody, for the sixth time.
    //
    // `floorFt` is the depth the clearance rows were measured against, so the stations at or under
    // it are the rise those rows are about — the same ceiling, read out of the same array.
    // The envelope is the chart's, so the rise is looked up at the chart's number for it.
    const where = riseSentence(risesAtM(leg && leg.envelope, leg && leg.envelopeStepM,
                                        chartFloorFt));
    const lift = lifts.length
      ? ` Shorten to ${Math.min(...lifts)} ft if you want it up over the rise instead.` : '';
    // "about", because the stations are 50 m apart and the slice is aligned to the one at or
    // before the leg's start. Pretending to the metre would be precision the resampling never had.
    const at = where ? ` It is about ${where}.` : ' The chart does not place it on the leg.';
    return `${bottomIs} the ${taps.length > 1 ? 'baits' : taps[0].lure} `
         + `${taps.length > 1 ? 'find' : 'finds'} it — let it tap and come up, that rise is the `
         + `spot.${at}${lift}`;
  }
  // NOT "this is not a leg to fish down", WHICH IS A JUDGEMENT WITH A THRESHOLD BEHIND IT.
  //
  // Measured off Ryan's Sep 1 plan, Leg 4: 28 ft of water with a bucktail riding 3 ft off the
  // bottom, and the sentence said "this is not a leg to fish down" — while the bait was already
  // as good as down. Telling the two apart needs a line between "well up" and "near enough", and
  // there is no such line in anything measured; drawing one would be an invented number in the
  // one sentence that exists to be trusted.
  //
  // So it says what tapping would COST, in feet, and lets that carry the weight. Eleven feet under
  // the spread reads as a mistake and three feet reads as nothing, without either being ruled on
  // here.
  const nearest = withGap.reduce((a, b) => (a.clearance.gap <= b.clearance.gap ? a : b));
  const g = nearest.clearance.gap;
  return `${bottomIs} the deepest bait rides ${g} ft off it — let it tap and `
       + `you are ${g} ft under your own spread.`;
}

/**
 * WHERE THIS BAIT SITS AGAINST THE BOTTOM HE IS GOING TO FEEL.
 *
 * Ryan, 2026-08-31, asked how much line he lets out for each crankbait: "i don't have a ruler...
 * there is literally no way for me to answer these questions". And then how he actually does it:
 * "cast it out let out a bunch of line if the rod tips starts bouncing it is tapping bottom...
 * reel up... that works for just about every bait i own".
 *
 * So the lead was never the instruction. It is an intermediate the app reasons with -- it is how
 * capBaitDepth() knows a DD3 will drag a 19 ft leg -- and it was printing on the card as though
 * it were a setting to dial in. His own plan of that morning quoted one swimbait at 85, 76, 74,
 * 67, 63 and 99 ft across a single day, four feet apart in places, none of it settable.
 *
 * What his technique CANNOT tell him is the one thing the app knows: whether bottom is where he
 * wants to be. Let it tap and reel up on a 36 ft leg with the fish suspended and he is fifteen
 * feet under them, and nothing in the rod tip says so.
 *
 * The test is the app's own and adds no new number: capBaitDepth() already treats the shallowest
 * water on the leg as the ceiling, and a bait whose run depth clears it clears it. Above the
 * ceiling it taps; below it, the gap is how far up it is riding.
 */
function bottomClearance(runs, leg, over) {
  const chartFloorFt = Number(leg && (leg.depthMinFt ?? leg.depthFt));
  const deep = Array.isArray(runs) ? Number(runs[1]) : NaN;
  if (!Number.isFinite(chartFloorFt) || !Number.isFinite(deep)) return null;
  // THE BOTTOM HE WILL FEEL IS TODAY'S, NOT THE CHART'S. `depthMinFt` is the chart's, and
  // Ryan's 2026-09-26 Wateree day was 3.40 ft down: a charted 15 ft rise was 11.6 ft of water and
  // this row said the bait rode a foot or more higher off it than it did. `drawdownFt` is the lake's
  // own measured level, stamped on the leg by assemblePlan() from the same poolOffsetFt() the bait
  // checks there use; absent (no level, or at full pool) the chart's number stands untouched.
  const dd = leg && leg.drawdownFt != null && Number.isFinite(Number(leg.drawdownFt))
    ? Number(leg.drawdownFt) : null;
  const floorFt = todayDepthFt(chartFloorFt, dd);
  const today = dd != null ? { chartFloorFt, drawdownFt: dd } : {};
  // THE SAME GAP capBaitDepth() FITS TO, so a lead it says clears cannot land here as `taps`.
  const gap = bottomGapFt(floorFt, deep);
  // WHAT WOULD LIFT IT, ON THE ROW THAT SAYS IT IS DOWN THERE.
  //
  // capBaitDepth() stopped shortening the lead for a whole pass to clear one rise -- Ryan,
  // 2026-09-14: "flag the rise and let me decide" -- and put the lead that WOULD clear on the leg
  // as `clearsAt`. (Since 2026-10-01 it shortens again, one bait for the whole pass, so it no
  // longer writes `clearsAt`; plans saved between the two still carry it.) A number the app computed and nobody reads is the failure this pipeline keeps
  // making, and the decision it was computed for is made on the water, off this card. So it rides
  // with the clearance, which is the field already saying the bait is into the bottom.
  // AND `Number(null)` IS 0, WHICH IS FINITE. capBaitDepth writes `clearsAt: null` whenever no
  // lead clears the rise -- a bill bait, or a lead bait whose window will not come up that far --
  // and this read it as the number zero and printed "0 ft of lead clears it" on the card. Measured
  // on Ryan's 2026-09-21 Pack's Landing plan: Leg 1's squarebill and Leg 4's swimbait both carried
  // `clearsAt: 0`, and bottomNote turned it into "Shorten to 0 ft if you want it up over the rise".
  //
  // The prompt already says what a zero lead is, in as many words: "A lead of 0, or a token few
  // feet, is not 'the bill decides the depth', it is a bait hanging off the rod tip in the wake."
  // So a non-positive lead is the ABSENCE of an answer and says so, rather than being an answer of
  // zero. It surfaced now because the rise flag fires on every bait mode since 6834c12; the
  // coercion was always wrong.
  const clearsRaw = over == null ? null : over.clearsAt;
  const clearsNum = clearsRaw == null ? NaN : Number(clearsRaw);
  const clearsAt = Number.isFinite(clearsNum) && clearsNum > 0 ? clearsNum : null;
  const lift = clearsAt ? ` — ${clearsAt} ft of lead clears it` : '';
  if (gap < 0) {
    return { gap, floorFt, ...today, taps: true, clearsAt,
             note: `digs into the ${floorFt} ft rise${lift}` };
  }
  if (gap === 0) {
    return { gap, floorFt, ...today, taps: true, clearsAt,
             note: `rides right on the ${floorFt} ft rise${lift}` };
  }
  return { gap, floorFt, ...today, taps: false, clearsAt: null,
           note: `${gap} ft up off the bottom` };
}

function rodView(rod, side, over, leg) {
  if (!rod) return null;
  // `over` is leg.rodPlan[id] -- what capBaitDepth had to change FOR THIS LEG. It used to write
  // straight into the rod, and the rod is one object shared by every leg through `rodsById`
  // below, so the shallowest leg of the day set the lead for all of them. Ryan's 2026-08-30
  // Wateree plan: leg 2 is the 6 ft line and correctly shortened the fluke to 24 ft; legs 1 and 3
  // are the 24 ft line with the fish at 15-27 ft and inherited it.
  const leadFt = over && over.leadFt != null ? over.leadFt : rod.leadFt;
  const runs = (over && over.runsDepthFt) || rod.runsDepthFt;
  // THE HEAD THE PLAN FITTED. Ryan, 2026-08-30: "for the jig head with a 4.6in swimbait... what
  // weight jig head is it using for the lead, speed, and depth calculations?" It was 1oz by
  // accident and this field was an empty string on every row of every plan, so there was nowhere
  // to look it up. capBaitDepth() picks the head now; this is where it becomes readable.
  const head = over && over.jigheadOz != null ? ozLabel(over.jigheadOz) : '';
  // THE WEIGHT AHEAD OF THE BAIT, for the same reason the head is here. Ryan, 2026-09-14: "is
  // the spoon depths assuming that i am using the 2oz trolling weight rig?" He had to ASK,
  // because the number the rig produced was on the card and the rig was not. It is the third
  // thing on this line beside the frame and the head, and all three answer one question: what is
  // on the line ahead of the lure, and therefore what the lead means.
  const inline = over && over.inlineWeightOz != null ? ozLabel(over.inlineWeightOz) : '';
  return {
    side,
    rod: rod.id || '',
    lure: clean(rod.lure),
    color: colorWithBag(rod),
    lead: leadFt ?? '',
    // `18–18` is one depth written twice. A rated bait pinned to a single foot -- which is most
    // of the crankbaits -- was printing its band as a range against itself.
    depth: Array.isArray(runs) ? (runs[0] === runs[1] ? String(runs[0]) : runs.join('–')) : '',
    reel: '',
    trailerSize: trailersSaid(rod.trailers), arigWeight: '', jigWeight: head, inlineWeight: inline,
    // A BAIT ON A SPREADER (11/22): the weight is on the spreader's short arm, not inline ahead of the bait.
    ...((over && over.spreader) || rod.spreader ? { spreader: true } : {}),
    // A BAIT BEHIND HIS DIVER (12/10): the card says what is ahead of it, as it does a weight.
    ...((over && over.diver) || rod.diver ? { diver: DIVER_SHORT } : {}),
    // ON HIS SNAP WEIGHT (1/1/27): "2oz at 2 colours", the line out counted from the lure.
    ...((over && over.snapWeightOz != null) || Number(rod.snapWeightOz) > 0
      ? { snapWeight: `${ozLabel((over && over.snapWeightOz) || Number(rod.snapWeightOz))} at ${SNAP_AT_COLOURS} colours` } : {}),
    notes: clean(rod.why),
    // Where it sits against the bottom, which is the part he can act on. Null when the leg has no
    // depth profile or the bait has no running depth — absent, never guessed at.
    clearance: bottomClearance(runs, leg, over),
  };
}

/**
 * One v2 plan -> everything the Plan tab's export path needs.
 *
 * @param {object} plan          from assemblePlan()
 * @param {object} [o]
 * @param {number[]} [o.depthBand] [min, max] ft the species is using, for the depth column
 * @returns {{timeline, routeRods, routeSpeeds, phaseRoutes, castRods, stopCandidates, rationale, cards}}
 *
 * ── `rationale` IS READ OFF THE PLAN NOW, NOT HANDED IN ─────────────────────────────────────────
 *
 * It used to be an option, and all three callers computed the identical expression --
 * `(plan.notes && (plan.notes.scoutNotes || plan.notes.sonar)) || ''` -- which is three copies of one
 * rule about an object this function is already holding. Worse, it took ONE of the notes the prompt
 * asks for and the other three were dropped at that line: `structureFocus`, `adjustmentTip` and
 * `fishfinderNarrative` were written on every plan and never reached a screen, an export or a print.
 * `notes.adjustmentTip` is now `ifNotProducing` on each leg, where it is actionable; `structureFocus`
 * is gone, because the narrative covers it properly; and the narrative itself is joined on here under
 * its own heading, so it reaches everything that already reads the rationale rather than needing a
 * new field in five places.
 */
/**
 * "If they are not producing, put R2 (a Squarebill) on in place of R1 -- it runs shallower."
 *
 * Ryan, 2026-09-17, on a plan that rigged two rods and said nothing else: *"this dashboard doesn't
 * tell me to switch if they aren't working or even mention the other 4 rods?"* assemblePlan stamps
 * `ifNotProducing` on the leg, already checked against the two rods in the water there; this is the
 * sentence. The lure comes off the loadout because the rod id alone is not something anybody can act
 * on with four rods standing behind the seat.
 */
/**
 * "In the water: 6-13 ft. Sonar below 13 ft: R3 (DD22 Crankbait) runs 16-20 ft."
 *
 * Ryan, 2026-09-18, asking for exactly this: *"a note in the plan that says hey check your sonar if
 * fish are deeper than x change to this bait... something like that"*. assemblePlan stamps
 * `sonarCheck` on every troll leg -- see sonarContingency() there for where each number comes from;
 * none of them is invented and none of them is a threshold.
 *
 * THE LEAD CASE COMES FIRST WHEN IT APPLIES, because letting line out is not a rod change. A rod
 * swap offered when more lead would do it is a worse answer than none.
 */
function sonarLine(leg) {
  const s = leg && leg.sonarCheck;
  if (!s || !Array.isArray(s.pairFt) || !Number.isFinite(s.ifDeeperThanFt)) return '';
  const ft = (a) => `${a[0]}\u2013${a[1]} ft`;
  const first = (s.reach || [])[0];

  // TWO SURFACE BAITS HAVE NO "BELOW x" TO OFFER -- every fish in the river is below 1 ft. What the
  // sounder changes on a topwater pass is whether he is fishing the column at all, so the sentence
  // says that instead of quoting a number that is true of everything. depthWindow() calls the mode
  // 'surface' itself; no depth here was chosen by anybody as the line between shallow and not.
  const bits = [s.pairSurfaceOnly ? 'Both rods are worked on top here.'
                                  : `In the water here: ${ft(s.pairFt)}.`];

  // MORE LEAD BEFORE A ROD CHANGE, when the baits already out there are the lead-controlled kind.
  // Reeling in to swap a rod that would have gone deeper on more line is a worse answer than none.
  if (s.pairLeadWillGoDeeper) {
    bits.push(`If the sounder puts fish below ${s.ifDeeperThanFt} ft, more lead takes what is `
            + `already out there deeper${first ? ', or' : '.'}`);
  }

  if (first) {
    const rod = `${first.rodId} (${clean(first.lure)})`;
    const runs = `runs ${ft(first.runsDepthFt)}`
               + `${first.leadWillGoDeeper ? ' and takes more lead' : ''}`;
    bits.push(s.pairLeadWillGoDeeper ? `${rod} ${runs}.`
            : s.pairSurfaceOnly
              ? `Anything the sounder shows down in the column wants ${rod}, which ${runs}.`
              : `If the sounder puts fish below ${s.ifDeeperThanFt} ft, ${rod} ${runs}.`);
  } else if (!s.pairLeadWillGoDeeper) {
    bits.push(s.pairSurfaceOnly
      ? `Nothing else in the boat fishes below the top \u2014 ${s.deepestInBoatFt} ft is the `
        + `deepest thing you have rigged.`
      : `If the sounder puts fish below ${s.ifDeeperThanFt} ft, nothing else in the boat reaches `
        + `them \u2014 ${s.deepestInBoatFt} ft is the deepest thing you have rigged.`);
  }
  return bits.join(' ');
}

/**
 * "Wood under this pass: 3 pieces, 2 of them a snag to a rod in the water, 1 a target."
 *
 * The leg's own list, from his rule (plan-wood.js). Each snag is said in full with the plan's
 * warnings, and each piece is cued as the boat comes to it; this is the count, on the card.
 */
function woodLine(leg) {
  const w = (leg && leg.wood) || [];
  if (!w.length) return '';
  const snags = w.filter((e) => (e.rods || []).some((r) => r.verdict === 'snag')).length;
  const targets = w.length - snags;
  const parts = [snags ? `${snags} a snag to a rod in the water` : '',
                 targets ? `${targets} a target with your lures ${HIS_CLEAR_FT} ft or more over it` : '']
    .filter(Boolean);
  return `Wood under this pass: ${w.length} piece${w.length === 1 ? '' : 's'}, ${parts.join(', ')}.`;
}

// THE HEAD A CAST-ONLY PADDLE TAIL GOES ON: castHeadOz() in utils/cast-head.js, re-exported for the readers here.
export { castHeadOz };

// WHAT IS ON A ROD AT A STOP: its lure, colour, and the head or weight on it at that point of the day -- the same facts
// the rod card and Rods At Launch give, so a stop that names a rod says what is tied to it. The head is the one fitted
// on the stop's own leg, or on the last leg before it that fitted one (a head stays on until it is changed), or, for a
// rod that is only cast, castHeadOz().
function headAt(id, leg, legs) {
  const upto = legs.slice(0, Math.max(0, legs.indexOf(leg)) + 1).reverse();
  for (const l of upto) {
    const over = l && l.rodPlan && l.rodPlan[id];
    if (over && (over.jigheadOz != null || over.inlineWeightOz != null || over.diver || over.snapWeightOz != null)) return over;
  }
  return null;
}
/**
 * A ROD'S COLOUR AS THE CARDS PRINT IT: a soft plastic's with the bag it is in. Ryan, 11/22: "for the ones that were in
 * a package with a brand, color and size it would be really nice if it called that out... i need to know what to grab".
 */
export function colorWithBag(rod) {
  const c = clean(rod && rod.color);
  return rod && rod.bag && c ? `${c} (${clean(rod.bag)})` : c;
}

/**
 * AN A-RIG'S TRAILERS IN ONE LINE: the four outside and the middle, or "5 ×" when they are one bait. Ryan, 11/22: "it
 * tells me the weight of the jig head but not which of the million soft plastics i have to put on it".
 */
export function trailersSaid(t) {
  if (!t) return '';
  const one = (x) => (x ? `${clean(x.lure).replace(/\s*[–-]\s*Jighead$/, '')}, ${clean(x.color) || 'colour not named'}`
    + `${x.bag ? ` (${clean(x.bag)})` : ''}` : '');
  const o = one(t.outside), m = one(t.middle);
  if (o && m && o === m) return `5 × ${o}`;
  return [o ? `4 outside: ${o}` : '', m ? `middle: ${m}` : ''].filter(Boolean).join('; ');
}

export function stopRodLine(r, leg, legs) {
  if (!r || !r.lure) return '';
  const over = leg && Array.isArray(legs) ? headAt(r.id, leg, legs) : null;
  const castOz = !over && r.role === 'cast' ? castHeadOz(r.lure) : null;
  const diverSaid = (over && over.diver) || r.diver ? `behind the ${DIVER_SHORT}` : '';
  const weight = diverSaid && over && over.jigheadOz != null ? `on the ${ozLabel(over.jigheadOz)} head ${diverSaid}`
    : diverSaid ? diverSaid
    : over && over.jigheadOz != null ? `on the ${ozLabel(over.jigheadOz)} head`
    : over && over.inlineWeightOz != null ? (over.spreader || r.spreader ? `on the spreader with the ${ozLabel(over.inlineWeightOz)} weight`
      : `behind the ${ozLabel(over.inlineWeightOz)} inline weight`)
    : (over && over.snapWeightOz != null) || Number(r.snapWeightOz) > 0
      ? `on the ${ozLabel((over && over.snapWeightOz) || Number(r.snapWeightOz))} snap weight at ${SNAP_AT_COLOURS} colours`
    : castOz != null ? `on the ${ozLabel(castOz)} head` : '';
  return [`${r.id}: ${clean(r.lure)}`, colorWithBag(r), weight, r.trailers ? `trailers ${trailersSaid(r.trailers)}` : ''].filter(Boolean).join(' · ');
}

// THE LADDER AS THE CARDS PRINT IT. `rows` keep the assembler's numbers; `text` is the one sentence a row is, so the
// planner card, the report and the phone say it the same way. Ryan, 11/9: "we need to write the plan to have options
// that fit what i see on the sounder".
const mphLabel = (v) => (Math.abs(v - 0.75) < 1e-9 ? '0.75' : Number(v).toFixed(1));
export function ladderRowText(row) {
  const rods = row.rods.map((r) => `${r.id} ${clean(r.lure)}${r.rated ? '' : ` (about ${r.runsFt[0]}\u2013${r.runsFt[1]} ft)`}`);
  return `Fish at ${row.fromFt}\u2013${row.toFt} ft: ${rods.join(' + ')}, ${row.asRigged ? `as rigged at ${mphLabel(row.mph)} mph`
    : `at ${mphLabel(row.mph)} mph`}${row.alone ? ' (the only rigged rod that gets there on this leg)' : ''}.`;
}
function ladderFor(leg, rodsById) {
  const L = leg && leg.depthLadder;
  if (!L || !Array.isArray(L.rows) || !L.rows.length) return null;
  const rows = L.rows.map((row) => ({ ...row,
    rods: row.rods.map((r) => ({ ...r, color: clean((rodsById.get(r.id) || {}).color) })) }));
  const deepest = rows[rows.length - 1].toFt;
  const water = Number(todayDepthFt(leg.depthMaxFt ?? leg.depthFt, leg.drawdownFt));
  return { rows: rows.map((row) => ({ ...row, text: ladderRowText(row) })), ceilingFt: L.ceilingFt,
           // Deeper than this, nothing goes on this leg: its shallowest water would take the bait (one bait, the whole pass).
           note: Number.isFinite(water) && water > deepest + 2
             ? `Deeper than ${deepest} ft: this leg's shallowest water is about ${L.ceilingFt} ft, so no bait goes deeper on it.`
             : '' };
}

function fallbackLine(leg, rodsById) {
  const f = leg && leg.ifNotProducing;
  if (!f || !f.rodId || !f.insteadOf) return '';
  const r = rodsById.get(f.rodId);
  const what = r && r.lure ? `${f.rodId} (${clean(r.lure)})` : f.rodId;
  const why = clean(f.why);
  // ON ITS OWN LINE OUT (1/2/27): the lead the app fitted it on this leg, held off its shallowest water (plan-assemble.js).
  const at = (leg && leg.ifNotProducingLine) || {};
  const line = Number(at.leadFt) > 0 ? `, on ${colourSay(at.leadFt)}` : '';
  const runs = Array.isArray(at.runsFt) && at.runsFt.length === 2 && at.runsFt.every(Number.isFinite)
    ? ` to run about ${at.runsFt[0]}\u2013${at.runsFt[1]} ft` : '';
  return `If they are not producing: put ${what} on in place of ${f.insteadOf}${line}${runs}`
       + `${why ? ` \u2014 ${why}` : ''}.`;
}

export function planToTimeline(plan, o = {}) {
  const empty = { timeline: [], routeRods: {}, routeSpeeds: {}, phaseRoutes: [],
                  castRods: [], stopCandidates: [], rationale: '', cards: [] };
  if (!plan || !Array.isArray(plan.legs)) return empty;

  const rodsById = new Map(((plan.loadout && plan.loadout.rods) || []).map((r) => [r.id, r]));
  const band = Array.isArray(o.depthBand) && o.depthBand.length === 2 ? o.depthBand : null;
  // WHAT THE FISH ARE DOING, and WHAT THE APP ALREADY KNOWS IS WRONG WITH THIS LEG.
  //
  // The band alone does not tell a reader whether 15-27 ft is a column to fish or a bottom to
  // follow -- that is `holding`, and the card never had it. And assemblePlan's warnings went to
  // `console.warn` on the Pick Water path (plan-water-ui.js:884) and NOWHERE ELSE, so "R1 on
  // wateree_lake#362: a DD3 Crankbait (20-25ft) runs to 25 ft and the shallowest water on this
  // leg is 6 ft ... it is the wrong bait for this pass" fired three times into a console while
  // the card drew a confident spread. The app was not blind, it was mute.
  const holding = o.holding || null;
  // 'stated' | 'one-number' | 'no-citation' | 'quote-has-no-depth', from fishDepthEvidence().
  // Absent means the caller did not say, and a band nobody vouched for must not read as one that
  // was measured -- so anything other than 'stated' is treated as not stated.
  const bandEvidence = o.fishDepthEvidence || null;
  const bandStated = bandEvidence === 'stated';
  const legWarnings = Array.isArray(o.warnings) ? o.warnings : [];

  const routeRods = {};
  const routeSpeeds = {};
  const phaseRoutes = [];
  const cards = [];
  const stopCandidates = [];

  // Legs first, keyed by their own start on the day's spine. `step` counts legs and only legs.
  const legEntries = [];
  const legById = new Map();
  let trollN = 0;

  for (const leg of plan.legs) {
    const key = leg.id;                                   // 'L3' / 'T2' — unique by construction
    const mi = miles(leg.lengthM);
    const mark = markMi(leg.startM);
    legById.set(leg.id, leg);

    const common = {
      key, legId: leg.id, legType: leg.type,
      atM: leg.startM, startM: leg.startM, lengthM: leg.lengthM,
      endM: leg.startM + leg.lengthM,
      estDurationMin: leg.estDurationMin, estStartTime: leg.estStartTime || null,
      stats: { distMi: mi.toFixed(1), estTimeMin: leg.estDurationMin },
      stopIds: (leg.stops || []).map((s) => s.id),
    };

    if (leg.type === 'transit') {
      // TRANSIT IS SHOWN, NOT SWALLOWED. Ryan, on the one part of v2 he did like: "i pretty much
      // hate all of it except the return leg." A run between legs is real time, real battery and
      // real distance, and hiding it is how a plan starts lying about the day.
      //
      // It rides in as a `troll` entry because the preview branches `if (e.type === 'troll')` and
      // renders anything else as a stop row (plan-builder.js:448). `legType` says what it really
      // is, and BOTH renderers now branch on it.
      //
      // 2026-08-09, off the water. They did not, and the card read:
      //
      //     ➡️ TROLL — Run — 0.8 mi
      //     Target Depth —
      //     Spread / Leads   Port —ft · Stbd —ft
      //     🔵 Port — no lure assigned
      //     🔴 Stbd — no lure assigned
      //
      // Ryan: "if this is the leg to get to the start of the first troll run it doesn't need this
      // information." Four fields, every one of them a dash, describing a spread that does not
      // exist — under a heading that calls a deadhead a troll. `unrouted` comes along so the card
      // can say when the line is straight because the router would not answer.
      // The run home is a transit like any other, and it is also the one he asked for by name,
      // so it is labelled as itself: "1.7 mi to the ramp", not the third "Run 1.7 mi" on the card
      // stack. `role` rides along for the renderer's heading and for the map's colour.
      const home = leg.role === 'return';
      const card = {
        ...common,
        label: home ? `${mi.toFixed(1)} mi to the ramp` : `Run ${mi.toFixed(1)} mi`,
        shortLabel: home ? `Home ${mi.toFixed(1)}mi` : `Run ${mi.toFixed(1)}mi`,
        role: leg.role || null,
        unrouted: !!leg.unrouted,
        icon: home ? '🏁' : '➡️', color: home ? RETURN_COLOR : TRANSIT_COLOR,
        desc: `From ${mark} in · ${home ? 'back to the launch' : 'deadhead'} at ${leg.speedMph} mph`
            + ` · ${leg.batteryAh} Ah · est ${leg.estDurationMin} min`
            // On the run home this is the one number that matters more than the amp-hours: a
            // return leg that ends after civil dusk is a return leg in the dark.
            + (lightLabel(leg.light) ? ` · ${lightLabel(leg.light)}` : ''),
        longDesc: leg.unrouted
          ? (home ? 'THE ROUTE HOME IS A STRAIGHT LINE — not water-routed, do not follow it'
                  : 'Moving between legs — STRAIGHT LINE, not water-routed')
          : (home ? 'The run back to the ramp, nothing in the water'
                  : 'Moving between legs, nothing in the water'),
        speedMph: leg.speedMph,
      };
      cards.push(card);
      routeSpeeds[key] = leg.speedMph;
      legEntries.push({
        ...card, type: 'troll', rods: [],
        depthMin: null, depthMax: null,
        // The same object the troll entry carries. A transit has no spread, but it has a time and
        // therefore a light, and the run home is the one where that matters most.
        light: leg.light || null,
        port: '', starboard: '', portColor: '', starboardColor: '',
        portLeadFt: '', starboardLeadFt: '',
        why: card.longDesc, phaseName: card.label,
      });
      continue;
    }

    trollN += 1;
    const port = rodsById.get(leg.deploy && leg.deploy.port);
    const stbd = rodsById.get(leg.deploy && leg.deploy.starboard);
    const rp = leg.rodPlan || {};
    const rods = [rodView(port, 'Port', rp[leg.deploy && leg.deploy.port], leg),
                  rodView(stbd, 'Stbd', rp[leg.deploy && leg.deploy.starboard], leg)].filter(Boolean);

    // WHAT IS UNDER THE BOAT, NOT WHAT THE CONTOUR IS CALLED.
    //
    // This said "The 26.9 ft line", and Ryan took the fitted lanes apart to show why that is a
    // lie: measured on Wateree they sit a median 29-51 m off the contour they are named for, and
    // up to 224 m. Told the fitting is deliberate — a traced contour makes "very short very curved
    // and unfollowable lines" — he wrote the replacement himself:
    //
    //   > your second thought is more honest... it runs from 25-32 ft median 29 shallowest is
    //   > 25ft deepest is 32 allows me to know that the lure depth that is chosen is right or wrong
    //
    // So the sentence is the range and the middle of it. The species band stays in the depth
    // column under its own name; these two are never the same number and never share a label.
    //
    // AND IT IS TODAY'S WATER, NOT THE CHART'S. The three numbers are the chart's, and on
    // Ryan's 9/27 Murray plan the lake was 5.56 ft down: this line said "27–54 ft under the boat"
    // directly above a bottom note that said 21.4 ft. `drawdownFt` is stamped on the leg by
    // assemblePlan() from the lake's measured level; absent, the chart stands and the line does
    // not claim a "today" it does not know. It SAYS it is the chart: absent is also every water
    // whose chart level his sounder has not measured (2026-09-27, poolOffsetFt()), and Ryan's call
    // for those was the chart as it stands, said so.
    const dd = leg.drawdownFt != null && Number.isFinite(Number(leg.drawdownFt)) && Number(leg.drawdownFt) !== 0
      ? Number(leg.drawdownFt) : null;
    const tw = (ft) => todayDepthFt(ft, dd);
    const under = dd != null ? 'ft under the boat today' : 'ft on the chart';
    const waterPhrase = (leg.depthMinFt != null && leg.depthMaxFt != null)
      ? (leg.depthMinFt === leg.depthMaxFt
          ? `${tw(leg.depthMinFt)} ${under}`
          : `${tw(leg.depthMinFt)}–${tw(leg.depthMaxFt)} ${under} · median ${tw(leg.depthFt)}`)
      : (leg.depthFt != null ? `${tw(leg.depthFt)} ${under}` : '');
    // SAY WHEN IT IS THE SAME WATER AGAIN. A leg fished back is its own leg — its own id, its own
    // track, its own minutes — so on a timeline it would otherwise read as a second stretch that
    // happens to be the same length and depth as the one above it. Even passes run the opposite
    // direction to the first, so "fished back" is literally what they are.
    const again = leg.pass > 1
      ? (leg.pass % 2 === 0 ? ' · fished back' : ` · pass ${leg.pass}`)
      : '';
    const samePhrase = leg.pass > 1 ? `same water as Leg ${trollN - 1}, the other way · ` : '';
    // WHICH LOOP, ON THE CARD AS WELL AS IN THE COLOUR: the card is where he reads which line is which.
    const lp = loopOf(leg);
    const loopWord = lp ? ` · loop ${lp.n} ${lp.half === 'back' ? 'home' : 'out'}` : '';
    // A RUN OR A MOVE ON A DAY IN THE AREAS SAYS SO (12/1): it is the piece where something is different -- the divers
    // out at the run's speed -- and not a "leg" of anything. Ryan: "they aren't legs none of this is legs".
    const runWord = /#run-out$/.test(String(leg.runId || '')) ? 'Run out with the divers'
      : /#run-home$/.test(String(leg.runId || '')) ? 'Run home with the divers'
      : /#run-across$/.test(String(leg.runId || '')) ? 'Run across with the divers'
      : /#area\d+-move\d+$/.test(String(leg.runId || '')) ? 'Move with the divers' : '';
    const card = {
      ...common,
      label: runWord ? `${runWord} — ${mi.toFixed(1)} mi` : `Leg ${trollN} — ${mi.toFixed(1)} mi${again}${loopWord}`,
      shortLabel: leg.pass > 1 ? `Leg ${trollN}${leg.pass % 2 === 0 ? ' back' : ` p${leg.pass}`}`
                               : `Leg ${trollN}`,
      icon: '🎣', color: loopColor(leg) || LEG_COLORS[(trollN - 1) % LEG_COLORS.length],
      desc: samePhrase + (waterPhrase ? `${waterPhrase} · ` : '')
          + `from ${mark} in · ${leg.speedMph} mph · ${leg.batteryAh} Ah`
          // THE LIGHT ON THIS LEG, beside the water and the speed, because it belongs with them.
          // Ryan, 2026-09-15: "make sure that the app is light aware through out the whole day".
          // assemblePlan stamps it from the almanac and the hour's own sky; lightLabel() is the
          // short form, and it is empty rather than a dash when there is no almanac.
          + (lightLabel(leg.light) ? ` · ${lightLabel(leg.light)}` : ''),
      // ── AND WHAT TO REACH FOR IF THESE TWO ARE NOT WORKING ────────────────────────────────
      //
      // On the card's own sentence rather than in a field of its own, so it reaches the panel, the
      // print, the HTML export and the phone without five readers having to learn a new name. The
      // rod's own lure is named from the loadout, because "put R2 on" is not an instruction anybody
      // can follow with four rods behind the seat.
      // THE LADDER REPLACES THE ONE-LINE SONAR CHECK where the leg has one: it answers the same question ("the sounder
      // shows fish deeper than what I am pulling") for every 5 ft, by speed, which is the lever he has (11/9).
      // Two surface baits keep their sentence: the ladder has no row for a bait worked on top.
      longDesc: [clean(leg.why), fallbackLine(leg, rodsById),
                 leg.depthLadder && !(leg.sonarCheck && leg.sonarCheck.pairSurfaceOnly) ? '' : sonarLine(leg),
                 woodLine(leg)]
        .filter(Boolean).join(' '),
      ifNotProducing: leg.ifNotProducing || null,
      // Carried as well as said, because the panel draws the depths and wants the numbers, not the
      // sentence. Same rule as `ifNotProducing` beside it.
      sonarCheck: leg.sonarCheck || null,
      // The wood under the pass, for the panel and the exports. Never a waypoint.
      wood: leg.wood || null,
      speedMph: leg.speedMph,
      // Carried so every reader downstream can tell a second pass from a second stretch without
      // re-deriving it from a repeated runId.
      pass: leg.pass, ofPasses: leg.ofPasses,
    };
    cards.push(card);
    routeRods[key] = rods;
    routeSpeeds[key] = leg.speedMph;
    // phaseRoutes is the legacy shape: the route builder's depth inputs and the notification
    // band labels read it, and both want a RANGE. The species band stays here for them. What the
    // user reads -- the leg card and every export -- gets the contour, below.
    phaseRoutes.push({
      phase: trollN, phaseName: card.label, legId: leg.id,
      depthMin: band ? band[0] : leg.depthFt, depthMax: band ? band[1] : leg.depthFt,
      depthFt: leg.depthFt ?? null,
      speed: leg.speedMph, estWindow: leg.estStartTime ? `${leg.estStartTime}+` : '',
    });

    // THE LEG HEADER SHOWS THE WATER THE LEG CROSSES, NOT THE SPECIES BAND.
    //
    // Ryan's document carried three target depths: 15–27 ft on the timeline (the band), 25–35 ft
    // in the sonar table and the summary, 18–28 ft in the reasoning box (two hardcoded literals
    // the HTML fell back to). Two of the three were wrong and none was the depth the boat is
    // actually on. What belongs on the leg is the water under it. That was the charted contour
    // until 2026-08-30, when the contour turned out to be a name rather than a measurement — it
    // now comes from the depth profile along the line the boat will actually steer, so a leg that
    // crosses 25 to 32 ft says so instead of claiming a single figure. The band is what the fish
    // are using; it rides along under its own name so nothing has to guess which is which.
    legEntries.push({
      ...card, type: 'troll', rods,
      // FISH AT -> WHICH TWO RODS, WHAT SPEED (depthLadder() in plan-assemble.js), with each rod's colour for the card.
      ladder: ladderFor(leg, rodsById),
      depthMin: leg.depthMinFt ?? leg.depthFt ?? (band ? band[0] : null),
      depthMax: leg.depthMaxFt ?? leg.depthFt ?? (band ? band[1] : null),
      depthFt: leg.depthFt ?? null,
      speciesBandFt: band,
      holding,
      // The band alone cannot be read: 15-27 ft off a quote that says "15 to 27 feet down" and
      // 0-5 ft off one with no number in it are different claims and used to render identically.
      bandEvidence,
      bandStated,
      // THE LIGHT AS AN OBJECT, not only as words inside `desc`. A reader that has to parse a
      // sentence to get a fact back is the shape this file already fixed once for the depth band.
      light: leg.light || null,
      // The warnings that name THIS leg, by the runId they were written with.
      warnings: leg.runId ? legWarnings.filter((w) => String(w).includes(leg.runId)) : [],
      pass: leg.pass, ofPasses: leg.ofPasses,
      // WHETHER TAP-AND-REEL-UP IS THE RIGHT MOVE ON THIS LEG. His technique finds bottom by
      // feel; this says whether bottom is where the plan wants him. No threshold is invented --
      // it reads the clearances already computed above, which use capBaitDepth()'s own ceiling.
      bottomNote: bottomNote(rods, leg),
      // the swap rod's sentence on its own, with its line out, for the one-page report (1/2/27, plan-one-page.js)
      fallbackSaid: fallbackLine(leg, rodsById),
      port: rods[0] ? rods[0].lure : '', starboard: rods[1] ? rods[1].lure : '',
      portColor: rods[0] ? rods[0].color : '', starboardColor: rods[1] ? rods[1].color : '',
      portLeadFt: rods[0] ? rods[0].lead : '', starboardLeadFt: rods[1] ? rods[1].lead : '',
      // THE CARD'S WHOLE SENTENCE, NOT JUST THE MODEL'S. `longDesc` above carries the leg's reason,
      // the "if they are not producing" line and the sonar check, and the comment on it says it is
      // there "so it reaches the panel, the print, the HTML export and the phone". It reached none
      // of them: the panel, the print and the export all read THIS field, and this field was
      // `clean(leg.why)` alone. Since 2026-09-18 (b469ade, 369006f) every fallback the model wrote
      // was validated, stored and never shown -- 8 of 10 legs on Ryan's 9/27 Murray plan -- while
      // the tests read `cards[].longDesc`, which nothing renders. The transit entry above already
      // did it this way.
      why: card.longDesc, phaseName: card.label,
    });
  }

  // ── ONE TROLL, ONE CARD (12/1, one-troll.js) ──────────────────────────────────────────────────
  //
  // Ryan, the first time he saw a day of sweeps on this tab: "i do not like it broke into legs... they aren't legs
  // none of this is legs... if i am not changing baits or doing something different then it is just 1 long troll".
  // The lap legs of a troll stay in the timeline -- the phone's popups, the box and the saved file read them a leg at a
  // time -- but the troll's first entry carries the whole troll (its length, time, water, sweeps, warnings), every
  // other one says `trollCont` (the first's id), and every reader that draws the day shows the first and skips the
  // rest. They carry the same rods, because plan-from-water.js rigs a troll once.
  for (const g of trollGroups(plan.legs)) {
    const gl = g.map((i) => plan.legs[i]);
    const es = gl.map((l) => legEntries.find((e) => e.legId === l.id));
    if (es.some((e) => !e)) continue;
    const e0 = es[0], last = es[es.length - 1];
    const lengthM = gl.reduce((a, l) => a + (Number(l.lengthM) || 0), 0);
    const minutes = gl.reduce((a, l) => a + (Number(l.estDurationMin) || 0), 0);
    const ah = gl.reduce((a, l) => a + (Number(l.batteryAh) || 0), 0);
    const lows = es.map((e) => e.depthMin).filter((v) => v != null && Number.isFinite(Number(v))).map(Number);
    const highs = es.map((e) => e.depthMax).filter((v) => v != null && Number.isFinite(Number(v))).map(Number);
    const lo = lows.length ? Math.min(...lows) : null, hi = highs.length ? Math.max(...highs) : null;
    const dd = gl[0].drawdownFt != null && Number.isFinite(Number(gl[0].drawdownFt)) && Number(gl[0].drawdownFt) !== 0
      ? Number(gl[0].drawdownFt) : null;
    const under = dd != null ? 'ft under the boat today' : 'ft on the chart';
    const water = lo != null && hi != null
      ? (lo === hi ? `${todayDepthFt(lo, dd)} ${under}` : `${todayDepthFt(lo, dd)}–${todayDepthFt(hi, dd)} ${under}`) : '';
    const sw = sweepsOf(gl);
    const isSweeps = sw.some((x) => x.sweep);
    const lit0 = lightLabel(gl[0].light), lit1 = lightLabel(gl[gl.length - 1].light);
    const lit = lit0 && lit1 && lit0 !== lit1 ? `${lit0} to ${lit1}` : (lit0 || lit1 || '');
    const n = sw.length;
    const label = `${miles(lengthM).toFixed(1)} mi · ${n} ${isSweeps ? 'sweep' : 'lap'}${n === 1 ? '' : 's'}`;
    // the wood under every lap, not only the first: the rest of the card is the troll's
    const wood = [...new Set(gl.slice(1).map((l) => woodLine(l)).filter(Boolean))];
    const why = [e0.why, ...wood].filter(Boolean).join(' ');
    const warnings = [...new Set(es.flatMap((e) => e.warnings || []))];
    const span = {
      label, shortLabel: 'Troll', lengthM, endM: last.endM, estDurationMin: Math.round(minutes),
      stats: { distMi: miles(lengthM).toFixed(1), estTimeMin: Math.round(minutes) },
      depthMin: lo, depthMax: hi, depthFt: null,
      desc: [water, `from ${markMi(e0.startM)} in`, `${e0.speedMph} mph`, `${Math.round(ah * 100) / 100} Ah`, lit]
        .filter(Boolean).join(' · '),
      stopIds: es.flatMap((e) => e.stopIds || []),
      sweeps: sw, sweepsSaid: sweepsSaid(sw), sweepsWord: isSweeps ? 'Sweeps' : 'Laps',
      trollLegIds: gl.map((l) => l.id), warnings, why, phaseName: label,
    };
    Object.assign(e0, span);
    const c0 = cards.find((c) => c.key === e0.key);
    if (c0) Object.assign(c0, { label, shortLabel: 'Troll', longDesc: why, trollLegIds: span.trollLegIds, stats: span.stats,
                                lengthM, estDurationMin: span.estDurationMin });
    // and one speed line for it in the plan's document (Preview's "Target Trolling Speed"), not one a lap: 12/4, Ryan,
    // of "Leg 1 — 2.1 mi: 2 mph · Leg 2 — 2.2 mi: 2 mph · ...", "where are these legs? i thought we went to 1 leg"
    const pr = phaseRoutes.filter((x) => span.trollLegIds.includes(x.legId));
    if (pr.length) {
      Object.assign(pr[0], { phaseName: `Troll · ${label}`, depthMin: Math.min(...pr.map((x) => x.depthMin).filter(Number.isFinite)),
                             depthMax: Math.max(...pr.map((x) => x.depthMax).filter(Number.isFinite)) });
      for (const x of pr.slice(1)) x.trollCont = e0.legId;
    }
    for (const e of es.slice(1)) {
      Object.assign(e, { trollCont: e0.legId, label: 'Troll', shortLabel: 'Troll', color: e0.color, phaseName: 'Troll' });
      const c = cards.find((x) => x.key === e.key);
      if (c) Object.assign(c, { label: 'Troll', shortLabel: 'Troll', color: e0.color, trollCont: e0.legId });
    }
  }

  // Stops and changes come from planCues(), which is the schema's named read interface for
  // exactly this: "every stop and change in the order the boat meets them, keyed on distance
  // along the day. The timeline and the phone's notifications read this, not the legs directly."
  // The cue carries the ORDER and the absolute `atM`; the id resolves back to the object.
  const stopById = new Map();
  for (const leg of plan.legs) {
    for (const s of (leg.stops || [])) stopById.set(s.id, { stop: s, leg });
  }
  const changeById = new Map(((plan.changes) || []).map((c) => [c.id, c]));
  const legAt = (atM) => plan.legs.find((l) => atM >= l.startM && atM <= l.startM + l.lengthM) || null;

  const cueEntries = [];
  for (const cue of planCues(plan)) {
    if (cue.kind === 'stop') {
      const found = stopById.get(cue.ref);
      if (!found) continue;
      const { stop: s, leg } = found;
      const at = Array.isArray(s.at) && s.at.length === 2 ? s.at : null;
      const card = legEntries.find((e) => e.legId === leg.id);
      const entry = {
        // A STOP IS NOT A PEER OF A LEG. `parentLegId` says which leg it is a pause inside, and
        // the leg carries `stopIds` back the other way. The array below is a render ORDER.
        legId: leg.id, parentLegId: leg.id, key: leg.id,
        type: 'stop_and_cast', subType: 'v2', id: s.id,
        atM: cue.atM, atLegM: s.atM, mark: markMi(cue.atM),
        estDurationMin: s.durationMin ?? null,
        name: s.structure || s.structureType || `Structure ${s.id}`,
        targetStructure: clean(s.structureType),
        // v2 refuses to invent a depth for a feature type the packs cannot sound, and that `null`
        // is load-bearing — rule 5 of the prompt tells the model to say so rather than guess. The
        // v1 shape defaults this to 6 ft, so it is passed through as null and the renderer's own
        // fallback handles the display. Do not "fix" it to a number here.
        targetDepth: s.depthFt,
        presentation: clean(s.presentation),
        recommendedLures: (s.rods || []).map((id) => {
          const r = rodsById.get(id);
          return r && r.lure ? stopRodLine(r, leg, plan.legs) : id;
        }),
        tacticalNote: clean(s.why),
        positioning: clean(s.positioning) || clean(s.why),
        lat: at ? at[1] : null,
        lon: at ? at[0] : null,
        // `lat` and `lon` must be set together or neither — plan-builder.js:461 guards only on
        // `lat != null` and then calls Number(e.lon).toFixed(4), which turns a null lon into
        // "0.0000" and an undefined one into "NaN".
        //
        // NO etaMin AND NO progressPct. A notification that fires on the clock while the boat is
        // still two miles back is the exact failure PLAN_SCHEMA_V2 lists as impossible by design.
        routeContext: { trackName: card ? card.label : leg.id, legId: leg.id,
                        atM: cue.atM, atLegM: s.atM, mark: markMi(cue.atM),
                        distFromRouteFt: Math.round((s.offM || 0) * 3.28084) },
        score: null, reason: clean(s.why), typeDetail: clean(s.structureType),
      };
      if (entry.lat == null || entry.lon == null) { entry.lat = null; entry.lon = null; }
      cueEntries.push(entry);
      if (entry.lat != null) stopCandidates.push(entry);
      continue;
    }

    // A CHANGE IS AN EVENT WITH A COST, AND IT USED TO SHIP AS NOTHING AT ALL. The assembler
    // builds these correctly — the cost is always read off the rod's own rig, never from the
    // model — and the old adapter never looked at `plan.changes`, so a day with three lure swaps
    // reached the water as a day with none.
    const c = changeById.get(cue.ref);
    if (!c) continue;
    const leg = legAt(c.atM);
    cueEntries.push({
      legId: leg ? leg.id : null, type: 'change', id: c.id,
      atM: c.atM, mark: markMi(c.atM),
      rodId: c.rodId, cost: c.cost, from: clean(c.from), to: clean(c.to),
      why: clean(c.why),
      label: `${c.rodId} → ${clean(c.to)}`,
      icon: '🔁', color: CHANGE_COLOR,
      // A snap is seconds; a fluoro retie is a knot with cold wet hands in a moving kayak. That
      // difference is the whole reason changes are modelled as events at all.
      costLabel: c.cost === 'fluoro' ? 'retie — 20 lb fluoro leader' : 'swivel snap',
    });
  }

  // ONE SORT KEY, AND IT IS DISTANCE. At the same metre: a change happens where the boat is
  // before the next leg starts, then the leg, then anything sitting on it.
  const rank = (e) => (e.type === 'change' ? 0 : e.type === 'troll' ? 1 : 2);
  const timeline = [...legEntries, ...cueEntries]
    .sort((a, b) => (a.atM - b.atM) || (rank(a) - rank(b)));

  // `step` numbers LEGS ONLY. A stop is not a step of its own — it is a pause inside one, and it
  // keeps the assembler's `S<leg>.<n>` identity. Renumbering stops into a flat sequence is how
  // "a stop is a pause INSIDE a leg" turned into "a stop is a step beside one" on every card.
  let stepN = 0;
  for (const e of timeline) if (e.type === 'troll') e.step = ++stepN;

  // Rods the plan never puts in the water are the ones to rig at the truck. `staged` is set by
  // seatRods() for exactly that: chosen, not deployed.
  const castRods = ((plan.loadout && plan.loadout.rods) || [])
    .filter((r) => r.role === 'cast' || r.staged)
    .map((r) => ({ rod: r.id, lure: clean(r.lure), rigging: r.rig === 'fluoro'
                     ? '20 lb fluoro leader — tie direct' : 'swivel snap',
                   jigheadWeight: r.role === 'cast' && castHeadOz(r.lure) != null ? ozLabel(castHeadOz(r.lure)) : '',
                   presentation: clean(r.why) }));

  // ONE PROSE BLOCK, BOTH HALVES, EACH LABELLED. Written as two paragraphs rather than two fields
  // because every reader of the scout report -- the panel, the print, the HTML export, the saved plan
  // -- reads `rationale`, and a second field would have had to be added to each of them.
  const notes = (plan.notes && typeof plan.notes === 'object') ? plan.notes : {};
  const rationale = [
    clean(notes.scoutNotes || notes.sonar),
    clean(notes.fishfinderNarrative)
      ? `WHAT THE SONAR SHOULD SHOW\n${clean(notes.fishfinderNarrative)}` : '',
  ].filter(Boolean).join('\n\n');

  return { timeline, routeRods, routeSpeeds, phaseRoutes: phaseRoutes.filter((x) => !x.trollCont), castRods, stopCandidates,
           rationale, cards };
}

/**
 * Put it on `window` where the export path looks.
 *
 * Separate from the pure function above so the whole conversion can be tested with no browser,
 * which is the only reason the seam between six modules stayed honest the first time.
 */
export function installTimeline(w, built) {
  if (!w || !built) return;
  w._smartPlanTimeline = built.timeline;
  w._smartPlanRouteRods = built.routeRods;
  w._smartPlanRouteSpeeds = built.routeSpeeds;
  w._smartPlanPhaseRoutes = built.phaseRoutes;
  w._smartPlanCastRods = built.castRods;
  w._smartPlanStopCandidates = built.stopCandidates;
  w._smartPlanRationale = built.rationale;
  // MUST be cleared, not left. plan-builder.js:194 uses it as the fallback when the unified
  // timeline is empty, and assigns it to `p.timeline` unnormalised. A leftover from a v1 run
  // earlier in the same session would render instead of this one, silently.
  w._groqPlanTimeline = null;
}
