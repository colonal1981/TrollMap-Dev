/**
 * plan-from-water.js — the water is already chosen. Build the day around it.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * ITEM 10, AND WHAT IT DELETES
 *
 * THE_FISHERMAN_CHOOSES § 12:
 *
 *   > It receives the CHOSEN routes and spots plus the conditions, and assigns baits, speeds and
 *   > presentation. It stops reading candidate lists, stops picking runIds, stops choosing water.
 *   > That deletes a family of failures where the model chose badly, and CANDIDATE_LIMIT = 12
 *   > goes with it.
 *
 * So this path never calls `selectCandidates()`. Not as an optimisation — as the point. Windowing
 * a run by score is how the app decides which water to fish, and the whole premise of Pick Water
 * is that Ryan has already decided. Re-deriving it would quietly hand a leg back that he did not
 * tick, and the difference would be invisible on the map.
 *
 * A piece already carries everything a leg needs: its geometry, its length, the water depth it
 * holds, and what it passes. Everything else here is arithmetic the app owns — distance,
 * amp-hours, the clock, which end to start from.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * ONE ORDERING SINCE 2026-09-26
 *
 * § 14 made the day's order a SEARCH order — most diagnostic first, with Ryan keeping a veto — and
 * § 9 checked the battery against the cheapest ordering. The veto never reached the page, and on
 * his 9/27 Murray plan the search order ran him 2.1 km out of the middle of the day. Asked, he
 * picked "Always shortest-first", so the day and the battery check are now the same ordering: the
 * cheapest one dayCost() finds. See dayOrder().
 *
 * The battery is still the only refusal. § 9: "if they are going to run out of battery because of
 * choice they shouldn't be able to make that choice."
 */

import { ampHoursAlong, minutesFor, metresBetween, cumulative, worstWind, resolveStructure,
         lookupKind, RESOLVE_MARGIN_M, catchSupport, historyForModel } from './plan-candidates.js';
import { assemblePlan, DEFAULT_STOP_MIN } from './plan-assemble.js';
import { buildPlanRequest, parsePlanResponse, planArgsFrom, MODEL_LEG_FIELDS, modelAnswer,
         cannotUseBreaks, correctedRequest, withRodsFrom, stopsSkipped } from './plan-prompt.js';
import { prefetchTransits, assembleSettled } from './smart-plan-v2.js';
import { trollShape, asTrolled } from './plan-troll-day.js';
import { launchRouteFor } from '../data/launch-reach.js';
import { trollGroups } from '../utils/one-troll.js';
import { dayCost, dayOrder, priceSpots, TROLL_MPH, TRANSIT_MPH } from './plan-water.js';
import { LURE_KNOWLEDGE } from '../data/lure-knowledge.js';
import { asRigged } from '../utils/as-rigged.js';

/** The point on a line nearest a given position, and how far along the line it is. */
function positionOn(coords, cum, fraction) {
  const i = Math.max(0, Math.min(coords.length - 1, Math.round(fraction * (coords.length - 1))));
  return { at: coords[i], atM: Math.round(cum[i]) };
}

/**
 * A picked piece, in the shape assemblePlan already consumes.
 *
 * Deliberately NOT a call into selectCandidates — see the header. The fields below are the ones
 * plan-assemble.js actually reads, and each is either carried by the piece or computed here from
 * geometry the app owns.
 *
 * @param {?{mph:number,deg:number}} wind  the day's worst hour, or null when nothing was forecast
 */
/**
 * Whether two marks are the same thing on the water: the same charted structure, or the same kind
 * within 15 m. The rule a cast spot is folded into a pass by (legFrom()), and the one a later leg's
 * pass is called a repeat of an earlier leg's by (markRepeats()) -- one rule, so the two cannot
 * disagree about whether a hump is the hump.
 */
export function sameMark(h, s) {
  if (!h || !s) return false;
  if (h.structureId && s.structureId && h.structureId === s.structureId) return true;
  return h.type === s.type && Array.isArray(h.at) && Array.isArray(s.at) && metresBetween(h.at, s.at) <= 15;
}

/**
 * THE SAME HUMP ON TWO LEGS IS ONE HUMP. On a day of loops round the same water a later leg passes
 * what an earlier one already passed, and each leg lists it under its own id. Ryan's 10/5 Rowland
 * plan (built 10/4): S5.1 was S1.1's 18 ft hump and S6.1 was S3.1's point -- 27 of the day's 67
 * stop minutes on second looks the model could not know were second looks (`lake_marion#0:p7` and
 * `#4:p18`), and it wrote the hump up the second time as "the best stack of the day". Each pass on
 * a later leg that is the same thing (sameMark()) as one on an earlier leg carries `passedBefore`:
 * that leg and the id it was first listed under. Nothing is dropped and nothing is ranked: going
 * back to a spot is the model's call, made knowing it. Ryan: *"you can fix the little things you
 * found"*.
 *
 * @param {object[]} legs  legFrom() output, in the day's order -- changed in place
 */
export function markRepeats(legs) {
  const seen = [];
  for (const l of (legs || [])) {
    const mine = [];
    for (const h of (l.passes || [])) {
      const first = seen.find((e) => sameMark(e, h));
      if (first) h.passedBefore = { runId: first.runId, id: first.id };
      mine.push({ structureId: h.structureId, type: h.type, at: h.at, runId: l.runId, id: h.id });
    }
    seen.push(...mine);
  }
  return legs;
}

/** How far along a line the vertex nearest `at` sits, and how far off the line that vertex is. */
function alongLine(coords, cum, at) {
  let best = 0, bestM = Infinity;
  for (let k = 0; k < coords.length; k++) {
    const m = metresBetween(at, coords[k]);
    if (m < bestM) { bestM = m; best = k; }
  }
  return { atM: Math.round(cum[best] || 0), offM: Math.round(bestM) };
}

/**
 * @param {object} [extra]
 * @param {object} [extra.structures]  structureIndex() of the pack -- pins each mark on the thing
 * @param {object[]} [extra.spots]     the cast spots on this leg, priced, see planFromWater()
 * @param {Set}    [extra.chosenKeys]  the spot keys he ticked himself
 */
function legFrom(piece, i, ramp, slug, wind, extra = {}) {
  const coords = piece.coords || [];
  const cum = cumulative(coords);
  const lengthM = piece.lengthM;
  // The chart under the centreline over this piece's own stations. Null on a pack too old to have
  // been fitted with envelope profiles, and every reader below falls back to `holdsFt` for that.
  const line = (piece.water && piece.water.line) || null;
  const near = piece.near || [];
  const total = cum[cum.length - 1] || lengthM || 1;

  // `near` records metres along the ORIGINAL lane, and a piece is a trimmed stretch of it, so the
  // fraction is taken against the lane's own length where the piece knows it and against the
  // piece otherwise. Approximate on purpose: a pass mark is a place to slow down, not a waypoint.
  const laneM = piece.laneLengthM || total;
  const passes = near
    .filter((n) => n.s != null && n.s <= laneM)
    .map((n, k) => {
      const { at: onLine, atM } = positionOn(coords, cum, n.s / laneM);
      // THE PIN GOES WHERE THE THING IS, NOT WHERE THE LINE IS -- the fix plan-candidates.js got
      // on 2026-09-19, which this path never did. `at` was the point on the line at that distance,
      // so on Ryan's 2026-09-27 Murray export every flag sat on his trolling line 52-100 m from
      // the point, hump or hole it named, and still said "charted position -- compare with the
      // sounder". The point stop was 308 ft from the point. Same resolver, same search radius.
      // Where nothing resolves, the line point is still the honest answer and `charted: false`
      // makes the GPX say so.
      const s = extra.structures
        ? resolveStructure(onLine, lookupKind(n.t), Math.round(n.d) * 1.25 + RESOLVE_MARGIN_M,
                           extra.structures)
        : null;
      return {
        id: `${slug || 'water'}#${i}:p${k}`,
        structureId: s ? s.id : null,
        type: n.t,
        atM,
        at: s ? [s.lon, s.lat] : onLine,
        charted: !!s,
        side: s ? s.bendSide : undefined,
        offM: Math.round(n.d),
        // From the structure or not at all. `near` carries no depth, and for timber, piles and
        // attractors none exists anywhere in the packs -- "how tall is every tree claude???"
        depthFt: s ? s.depthFt : null,
        // A point or a cove: the tip's own depth and how far off it the deep number is. See
        // structureIndex() in plan-candidates.js.
        shallowFt: s ? (s.shallowFt ?? null) : null,
        deepWithinM: s ? (s.deepWithinM ?? null) : null,
        what: s ? s.what : String(n.t).replace(/_/g, ' '),
        weight: (n.t === 'hazard' || n.t === 'obstruction') ? 0 : 1,
      };
    });

  // ── THE CAST SPOTS ON THIS WATER ARE STOPS HE CAN BE GIVEN ───────────────────────────────────
  //
  // Pick Water found 29 cast spots within 1-50 m of his 2026-09-27 Murray route -- ledges, scour
  // holes, a submerged roadbed, creek channels, a bridge, Fish Attractor #8, an offshore hump --
  // and the plan could stop at none of them. They reached the model as a separate list naming each
  // leg by the tab's own key (`w123`), which is none of the leg names it was given, and carrying no
  // id; and the assembler only places a stop on an id it finds among a leg's passes. So the model
  // stopped at two of the passes and the structure he had been pointing at all evening was on the
  // page and out of reach. A spot he ticks himself had the same fate.
  //
  // So each spot on this leg becomes one of its passes: an id the model can return, the spot's own
  // position, how far along the leg it comes up and how far off the line it is. A spot that is a
  // mark already on the list (same structure, or the same kind within 15 m) is that mark, not a
  // second one.
  let sk = 0;
  for (const s of (extra.spots || [])) {
    if (!Array.isArray(s.at)) continue;
    const same = passes.find((h) => sameMark(h, s));
    const chosen = !!(extra.chosenKeys && extra.chosenKeys.has(s.key));
    if (same) {
      same.spotKey = s.key;
      if (chosen) same.chosen = true;
      continue;
    }
    const where = alongLine(coords, cum, s.at);
    passes.push({
      id: `${slug || 'water'}#${i}:s${sk++}`,
      structureId: s.structureId || null,
      type: s.type,
      atM: where.atM,
      at: s.at,
      charted: true,
      offM: where.offM,
      depthFt: Number.isFinite(s.depthFt) ? s.depthFt : null,
      what: s.what || String(s.type).replace(/_/g, ' '),
      weight: (s.type === 'hazard' || s.type === 'obstruction') ? 0 : 1,
      spotKey: s.key,
      chosen: chosen || undefined,
    });
  }
  passes.sort((a, b) => a.atM - b.atM);

  const a = coords[0], b = coords[coords.length - 1];
  // Walked both ways along the piece's real geometry rather than resolved against the chord between
  // its ends -- see ampHoursAlong() in plan-candidates.js for why a bending leg needs a sum.
  // At the speed the day is laid for (o.trollMph, 12/27), else TROLL_MPH.
  const trollMph = Number(extra.trollMph) > 0 ? Number(extra.trollMph) : TROLL_MPH;
  const legBand = ampHoursAlong(coords, trollMph, { wind });
  const legBandBack = ampHoursAlong([...coords].reverse(), trollMph, { wind });
  const dearer = legBand.ah >= legBandBack.ah ? legBand : legBandBack;
  return {
    runId: piece.runId || piece.key,
    // WHAT HE PICKED, TO THE METRE. Not a re-derived window.
    coordinates: coords,
    // A LAP CLOSED INTO ITSELF WITH A WIDE TURN, for the steering box when he stays on it (plan-areas.js). Only the
    // box reads it (autopilot-route.js); it is not fished, priced or drawn.
    again: piece.again || undefined,
    // A SWEEP'S FAR END (plan-areas.js, 2026-11-30): across or farther, his to pick on the water. Only the steering panel
    // reads it; it is not fished, priced or drawn with the legs.
    sweep: piece.sweep || undefined,
    // THE TWO ENDS, NAMED. `orientLegs()` is documented to take `{start, end}[]` and both
    // assemblePlan() and prefetchTransits() read the pair back off it. This function computed
    // `a` and `b` for the ramp transits and then never emitted them, so every leg built from
    // picked water reached the assembler with `start: undefined, end: undefined`.
    //
    // That one omission produced Ryan's whole failure on 2026-08-11, and none of it named the
    // cause. orientLegs()'s hop() guards with Array.isArray and so returns silently; the
    // assembler then asked the water router to route to `undefined`, which the worker rejected
    // 400 eight times; `cursor` advanced to `undefined`; and the run home finally called
    // metresBetween(undefined, launch) -- "Cannot read properties of undefined (reading '1')",
    // thrown three modules away from the field that was missing.
    start: a,
    end: b,
    lengthM,
    // THE LINE THIS LEG FOLLOWS, WHICH IS NOT THE SHOALEST SPOT ON IT.
    //
    // This was `piece.holdsFt` and so was `maxRunDepthFt` below — one number doing two jobs, and
    // wrong at the first. `holdsFt` is a THRESHOLD: the shallowest water within a wander anywhere
    // along the stretch, set by one spot. Pick Water's own row text says so in the same breath it
    // reports it: "nothing may run deeper than 6 ft here — that is the shallowest water within a
    // wander anywhere on the 1.2 mi, AND IT IS ONE SPOT, NOT THE WHOLE STRETCH".
    //
    // Measured on wateree_lake#362, the leg Ryan brought back on 2026-08-30. The pack says
    // `depth_ft: 15.1`, `shallowest_ft: 7.0`, `deepest_ft: 24.9`, `mean_depth_ft: 20.0`, and the
    // corridor medians read 17–24 ft. `holdsFt` is 6. The plan called it "The 6 ft line" and the
    // card printed "Target Depth 6ft" over 17–24 ft of water — then warned three times that every
    // crankbait aboard was "the wrong bait for this pass", which is what a 6 ft ceiling means.
    // Ryan: "if the water is only 20 feet how is the target 20-25ft".
    //
    // plan-water-ui.js:216 already learned this for the tab's own rows -- "HOW DEEP THIS WATER IS
    // -- from the corridor, not from holdsFt... announced a stretch of 17-24 ft water as '8 ft or
    // deeper', which is true and useless". The PLAN never learned it. Smart Plan never had the
    // bug: plan-candidates.js:1240 sets `depthFt: p.depth_ft`, the charted contour. Same number
    // now on both paths.
    // Ryan, 2026-08-30, on being shown that the lane is fitted rather than traced and so has no
    // single depth: "it runs from 25-32 ft median 29 shallowest is 25ft deepest is 32 allows me to
    // know that the lure depth that is chosen is right or wrong". The median is the leg's one
    // number where one is wanted; the two ends ride with it so nothing has to pretend the water
    // is flat. `chartedFt` -- the name of the contour the pass was cut from -- is gone: measured
    // on Wateree it reads 7 ft off the water under the boat (#289: contour 23, line 27-32).
    depthFt: line ? line.medianFt : piece.holdsFt,
    // The sustained floor, the same one `maxRunDepthFt` below uses -- one floor, said once. See
    // the note on `depthMinFt` in plan-candidates.js.
    depthMinFt: line ? (line.sustainedMinFt ?? line.minFt) : null,
    depthMaxFt: line ? line.maxFt : null,
    // THE CEILING ON HOW DEEP A BAIT MAY RUN HERE — OFF THE LINE, NOT OFF THE BANK.
    //
    // This was `holdsFt`, which is derived from `envelope_ft`: the shallowest water within 25 m
    // of the line. That is a wander warning. It is not the water under the boat, and sizing a
    // bait with it means sizing it for the bank you are steering away from.
    //
    // wateree_lake#362 is the case. Its line never comes above 13 ft — `shallowest_line_ft` is
    // 12.1, the on-line median is 20 — and 25 m to the shallow side it touches 7 ft. It is a
    // channel edge; there is always shallower water beside one, which is what makes it worth
    // fishing. The ceiling came out at 6 ft and condemned every crankbait aboard.
    //
    // Not one lane: across Wateree's 305 fitted lanes the shallow side reads 4+ ft shallower
    // than the line on 237 of them, 78%, median 7 ft. Deepest bait that runs 800 m unbroken,
    // median across 250 lanes: 22 ft off the shallow side, 26 ft off the line.
    //
    // `shallowest_line_ft` is the pack's own stamped answer to "how shallow does this line get".
    // No margin invented here — how close he steers is his, and `envelope_ft` still feeds the
    // depth cue that warns him before the shallow side arrives. See depthCues().
    //
    // Now measured on THIS PIECE rather than the whole pass. `shallowest_line_ft` is the pack's
    // answer for the pass end to end, and a piece is a trim of that pass -- on 41 of Wateree's 70
    // pieces the two differ, by up to 8 ft, always in the direction of condemning baits over water
    // the leg never crosses. #157 is the case: the pass touches 8 ft, the piece never comes above
    // 45. Same field, same rule, measured where the boat actually goes. See waterBand().
    // Sustained, not the shallowest sample -- the same split plan-candidates.js draws and for the
    // same measurement; `depthMinFt` above is still the true minimum.
    maxRunDepthFt: line ? (line.sustainedMinFt ?? line.minFt) : piece.holdsFt,
    passes,
    transitInM: ramp ? Math.round(metresBetween(ramp, a)) : 0,
    transitOutM: ramp ? Math.round(metresBetween(b, ramp)) : 0,
    // COSTED AGAINST THE SAME WIND THE DAY IS. This was `ampHours(lengthM, TROLL_MPH)` -- a flat-calm
    // price -- while dayCost() sixty lines down priced the whole picked set against the worst hour of
    // the forecast. So the model was told a leg costs X and a budget that said the day costs rather
    // more than the sum of its legs, with nothing to explain the difference. "a field that reaches
    // one planner and not the other is this project's most repeated defect" -- and this was the same
    // field disagreeing with itself on one path.
    //
    // THE DEARER OF THE TWO DIRECTIONS, because which way this piece gets trolled is not settled
    // here -- orientLegs() decides it after the model has chosen the order -- and the battery is the
    // one thing allowed to say no. Same rule, same reason, as selectCandidates().
    batteryAh: Number(dearer.ah.toFixed(2)),
    // On the nose, in mph, length-weighted along the piece's own line. Null when nothing was
    // forecast: a piece nobody forecast is not calm, it is unknown.
    headwindMph: wind ? dearer.headwindMph : null,
    estMin: Math.round(minutesFor(lengthM, piece.run && Number(piece.run.mph) > 0 ? Number(piece.run.mph) : trollMph)),
    // A RUN TO OR FROM AN AREA (plan-areas.js): trolled at its own speed with the two deep divers it names.
    run: piece.run || undefined,
    runLedges: null,
    support: null,
    // THE ENVELOPE RIDES ALONG so the day can warn about a shallow spot before the sounder finds
    // it. It is the shallowest water within the wander at every station, which is the number that
    // decides whether a bait clears -- see plan-pieces.js.
    envelope: piece.envelope,
    envelopeStepM: piece.envelopeStepM,
    // AND THE WATER ON THE LINE ITSELF, station for station (12/21): the shallow-spot card is about the water the boat
    // and its baits go over, not the shallowest within the wander either side (depthCues() in plan-assemble.js).
    envelopeLine: Array.isArray(piece.envelopeLine) && piece.envelopeLine.length ? piece.envelopeLine : undefined,
    // Carried so the prompt can say what this water offers without recomputing it.
    offers: piece.offers,
    partners: (piece.partners || []).length,
    reasons: piece.reasons,
    waterKey: piece.key,
  };
}

/**
 * A LEG AS THE TROLL RUNS IT. Ryan's Wateree day for 2026-10-04, built from "Plan it as one troll":
 * *"definitely doesn't work on wateree"*. The troll had strung eleven pieces into one line -- ten of
 * the eleven gaps trolled with the baits in, each piece entered at the end nearest the last -- and the
 * build kept only the ORDER. Every piece went back to its own drawn direction (the app then turned
 * them for passes that never ran, see assembleSettled()), and every gap the troll had trolled was
 * priced as a 3.5 mph run with nothing in the water: 23.7 km of 37.5 with the lines up.
 *
 * So the leg is built the way the troll ran it:
 *   - TURNED the way the troll entered it, its marks mirrored with it, and held there
 *     (`fixedDirection`, see orientLegs());
 *   - and where the troll trolled the gap to the next piece, RUN ON to that piece's first point. The
 *     same two rods stay in across the gap, so the gap is part of this leg: its metres, its minutes
 *     and its amp-hours at trolling speed, and its shallowest charted water -- which trollDay()
 *     sounded and found no shallower than the shallower of the two pieces -- is this leg's floor if
 *     it is lower. The next leg then starts where this one ends and nothing is run between them.
 *
 * @param {object} leg    legFrom() output, changed in place
 * @param {object} s      trollShape() entry for its piece
 */
function trollLeg(leg, s, ramp, wind, trollMph = TROLL_MPH) {
  if (!s) return;
  if (s.reversed) {
    const c = leg.coordinates || [];
    const cum = cumulative(c);
    const len = cum[cum.length - 1] || 0;
    leg.coordinates = c.slice().reverse();
    [leg.start, leg.end] = [leg.end, leg.start];
    [leg.transitInM, leg.transitOutM] = [leg.transitOutM, leg.transitInM];
    leg.passes = (leg.passes || []).map((h) => ({ ...h, atM: Math.max(0, Math.round(len - h.atM)) }))
      .sort((a, b) => a.atM - b.atM);
    if (Array.isArray(leg.envelope)) leg.envelope = leg.envelope.slice().reverse();
  }
  leg.fixedDirection = true;
  if (!Array.isArray(s.onTo) || !(s.onM > 0)) return;
  const from = leg.end;
  leg.coordinates = [...leg.coordinates, s.onTo];
  leg.end = s.onTo;
  leg.lengthM = (leg.lengthM || 0) + s.onM;
  const mph = leg.run && Number(leg.run.mph) > 0 ? Number(leg.run.mph) : trollMph;
  leg.estMin = Math.round(minutesFor(leg.lengthM, mph));
  leg.batteryAh = Number((leg.batteryAh + ampHoursAlong([from, s.onTo], mph, { wind }).ah).toFixed(2));
  leg.transitOutM = ramp ? Math.round(metresBetween(s.onTo, ramp)) : 0;
  leg.trollsOnM = Math.round(s.onM);
  const low = Number(s.onShallowestFt);
  if (Number.isFinite(low)) {
    if (!Number.isFinite(leg.maxRunDepthFt) || leg.maxRunDepthFt > low) leg.maxRunDepthFt = low;
    if (Number.isFinite(leg.depthMinFt) && leg.depthMinFt > low) leg.depthMinFt = low;
  }
}

/**
 * Build the day from the water Ryan ticked.
 *
 * @param {object}   o
 * @param {object[]} o.picked      pieces from offerWater(), in ANY order
 * @param {object[]} [o.spots]     cast spots from offerWater()
 * @param {number[]} o.ramp        [lon, lat]
 * @param {number}   o.usableAh    LiFePO4 reserve already removed
 * @param {object[]} [o.windByHour] the day's hourly wind; dayCost() costs against its worst hour
 * @param {number[]} [o.order]     a given order, built as given. Absent = shortest-first.
 * @param {object[]} [o.troll]     trollDay()'s `steps` for that order: each piece turned the way the
 *                                 troll runs it, and run on to the next where the troll trolls the gap
 * @param {function} o.askModel    ({system,user}) => Promise<string|{content, meta}>
 * @param {function} [o.routeWater] transit router; a straight line is marked `unrouted`
 */
/**
 * HOW MUCH A TROLL TURNS EACH WAY: the bends along its lines in the order fished, and at each join. {left, right} in whole
 * degrees, and `mostly` 'left' or 'right' where one way is half again the other and at least a quarter turn, else null.
 * Mine: a bend under 5 degrees between two points is the line wandering, not a turn.
 */
export function turnsEachWay(lines) {
  const brg = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180), b[1] - a[1]) * 180) / Math.PI;
  const pts = [];
  for (const line of lines || []) for (const q of line || []) if (Array.isArray(q) && q.length >= 2) pts.push(q);
  let left = 0, right = 0, prev = null;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][0] === pts[i - 1][0] && pts[i][1] === pts[i - 1][1]) continue;
    const b = brg(pts[i - 1], pts[i]);
    if (prev != null) {
      const d = ((b - prev + 540) % 360) - 180;
      if (d >= 5) right += d; else if (d <= -5) left -= d;
    }
    prev = b;
  }
  left = Math.round(left); right = Math.round(right);
  const mostly = right >= 90 && right >= 1.5 * left ? 'right' : left >= 90 && left >= 1.5 * right ? 'left' : null;
  return { left, right, mostly };
}

/** What a rod's bait weighs as rigged, in ounces, where it is a bait that sinks (the line sets its depth); else null. */
export function sinkingOz(rod, lureByName) {
  if (!rod || rod.diver || typeof lureByName !== 'function') return null;
  const lure = lureByName(rod.lure);
  const k = lure && LURE_KNOWLEDGE[lure.type];
  if (!k || k.depthMode !== 'lead') return null;
  const r = asRigged(lure, { inlineWeightOz: Number(rod.inlineWeightOz) > 0 ? Number(rod.inlineWeightOz) : null,
                             snapWeightOz: Number(rod.snapWeightOz) > 0 ? Number(rod.snapWeightOz) : null });
  const oz = (Number(r.weightOz) || 0) + (Number(r.inlineWeightOz) || 0) + (Number(r.snapWeightOz) || 0);
  return oz > 0 ? Math.round(oz * 100) / 100 : null;
}

/**
 * HIS HEAVIEST SINKING BAIT ON THE OUTSIDE OF EACH TROLL'S TURNS (12/30): swaps the pair's sides on every leg of a troll
 * that turns mostly one way with the heavier sinking bait on the inside. Changes `deploy` in place; returns what it said.
 */
export function heavyToTheOutside(legs, deploy, rods, lureByName) {
  if (!deploy || typeof lureByName !== 'function') return [];
  const rodsById = new Map((rods || []).map((r) => [r.id, r]));
  const troll = new Map();
  for (const l of legs || []) {
    if (!l || !l.oneTroll) continue;
    if (!troll.has(l.oneTroll.firstRunId)) troll.set(l.oneTroll.firstRunId, []);
    troll.get(l.oneTroll.firstRunId).push(l);
  }
  const said = [];
  for (const [first, g] of troll) {
    const d = deploy[first];
    if (!d || !d.port || !d.starboard) continue;
    const way = turnsEachWay(g.map((l) => l.coordinates || []));
    const outside = way.mostly === 'right' ? 'port' : way.mostly === 'left' ? 'starboard' : null;
    if (!outside) continue;
    const po = sinkingOz(rodsById.get(d.port), lureByName), so = sinkingOz(rodsById.get(d.starboard), lureByName);
    if (po == null && so == null) continue;
    const heavySide = so == null || (po != null && po > so) ? 'port' : po == null || so > po ? 'starboard' : null;
    if (!heavySide || heavySide === outside) continue;
    const { port, starboard } = d;
    for (const l of g) {
      const x = deploy[l.runId];
      if (x && x.port === port && x.starboard === starboard) deploy[l.runId] = { port: starboard, starboard: port };
    }
    const heavy = rodsById.get(heavySide === 'port' ? port : starboard);
    const other = way.mostly === 'right' ? 'left' : 'right';
    said.push(`The heaviest sinking bait on the outside of the turns (yours, 12/30): ${heavy.id} (${heavy.lure}) goes `
      + `${outside}, because this troll turns ${way.mostly} ${way[way.mostly]}° and ${other} ${way[other]}°.`);
  }
  return said;
}

export async function planFromWater(o) {
  const picked = o.picked || [];
  if (!picked.length) {
    return { plan: null, problems: ['No water picked — tick some on the Water tab first'] };
  }

  // THE DAY'S ORDER IS THE SHORTEST ONE. Ryan, 2026-09-26: "Always shortest-first" -- see dayOrder().
  // It is the same call the Water tab's total makes, so the order and the minutes he saw beside the
  // tick boxes are the day he is handed. `o.order` still prices and builds a given order as given.
  const wind = o.wind || worstWind(o.windByHour);
  // AND THE STOPS HE ASKED FOR, priced exactly as the Water tab's card prices them. The card counted
  // them and this did not, so on 2026-09-26 the prompt told the model it had 82 minutes spare when
  // his four stops had already spent 60 of them. Blank on the card means no stops were asked for.
  const stopsAsked = Number(o.castStopsWanted ?? (o.planArgs || {}).castStopsWanted);
  const stopMin = Number.isFinite(stopsAsked) && stopsAsked > 0 ? stopsAsked * DEFAULT_STOP_MIN : 0;
  // THE DAY AS LAID, AT A SPEED (1/2/27): the order, the price, the legs and their spots, from the pieces laid. Once for the
  // laying the model is shown, and again where the sweeps are laid again at the speed it returns (below).
  const dayFrom = (picked, oOrder, oTroll, mphIn, mphWhyIn) => {
    const chosen = dayOrder(picked, { ramp: o.ramp, usableAh: o.usableAh, windowMin: o.windowMin,
                                      wind, stopMin });
    const overridden = Array.isArray(oOrder) && oOrder.length === picked.length;
    const order = overridden ? oOrder : chosen.order;
    const ordered = order.map((i) => picked[i]);

    // THE ONLY REFUSAL, and it is checked against the CHEAPEST possible ordering, not this one --
    // so "it does not fit" means no ordering fits, and the answer is to drop water rather than to
    // shuffle it. § 9.
    // ONE READER OF "WHICH HOUR IS THIS DAY COSTED AGAINST". Reduced here and handed to both the
    // refusal and every leg, rather than letting dayCost() reduce it privately and legFrom() price in
    // calm -- which is exactly how the budget and the legs came to disagree.
    const cheapest = chosen.cheapest;
    // WHAT THE DAY AS BUILT COSTS -- the order above, not the cheapest one. This is the number the
    // prompt quotes as the app's price for the water.
    // THE DAY AS ONE TROLL, when that is what was built: trollDay()'s own steps, so each piece is run
    // the way the troll reaches it and a gap the troll crossed with the baits in is trolled, not run.
    // Absent, or not matching this order piece for piece, and the day is built exactly as before.
    const shape = overridden && Array.isArray(oTroll) ? trollShape(oTroll) : null;
    const trolled = !!(shape && ordered.length && ordered.every((p) => shape.has(p.key)));
    const asBuilt = trolled
      ? dayCost(ordered.map((p) => asTrolled(p, shape.get(p.key))),
                { ramp: o.ramp, usableAh: o.usableAh, windowMin: o.windowMin, wind,
                  order: ordered.map((_, i) => i), stopMin })
      : overridden
      ? dayCost(picked, { ramp: o.ramp, usableAh: o.usableAh, windowMin: o.windowMin, wind, order,
                          stopMin })
      : chosen.cost;

    // Spots priced against the water he actually picked -- a spot in a picked corridor is a free
    // stop, one outside every corridor is a trip. § 6. Priced BEFORE the legs are built now, because
    // each leg carries the spots on it as passes the model can stop at. See legFrom().
    const spots = priceSpots(o.spots || [], picked, { ramp: o.ramp });
    const freeSpots = spots.filter((s) => s.free);
    // HIS PICKS OUTRANK THE APP'S OFFER. A spot he ticked is part of the day whether it sits on the
    // water he chose or costs a run out to it -- that was his call and the plan carries it.
    const chosenKeys = new Set(o.chosenSpotKeys || []);
    const chosenSpots = spots.filter((s) => chosenKeys.has(s.key));
    // Which leg each spot belongs to: the piece whose corridor it sits in, and for a spot he ticked
    // off every picked corridor, the picked piece nearest it -- that is the leg he leaves to go to it.
    const spotsOn = new Map();
    const nearestPiece = (s) => {
      let best = null, bestM = Infinity;
      for (const p of picked) {
        for (const c of (p.coords || [])) {
          const m = metresBetween(s.at, c);
          if (m < bestM) { bestM = m; best = p.key; }
        }
      }
      return best;
    };
    for (const s of spots) {
      const key = s.onPiece || (chosenKeys.has(s.key) ? nearestPiece(s) : null);
      if (!key) continue;
      if (!spotsOn.has(key)) spotsOn.set(key, []);
      spotsOn.get(key).push(s);
    }

    // THE SPEED THE DAY WAS LAID FOR (12/27): its legs are timed and priced at it.
    const trollMph = Number(mphIn) > 0 ? Number(mphIn) : TROLL_MPH;
    const legs = ordered.map((p, i) => legFrom(p, i, o.ramp, o.slug, wind, {
      structures: o.structures || null, spots: spotsOn.get(p.key) || [], chosenKeys, trollMph,
    }));
    if (trolled) legs.forEach((l, i) => trollLeg(l, shape.get(ordered[i].key), o.ramp, wind, trollMph));
    markRepeats(legs);
    // ONE TROLL, ONE CEILING (12/1, one-troll.js): the lap legs of a day in the areas follow on with the lines in, and he
    // rigs them once, so every bait on them clears the shallowest water of the whole troll, and each leg says which troll
    // it is a piece of (the prompt rigs the first and the rest follow, below).
    trollGroups(legs).forEach((g, n) => {
      const floors = g.map((i) => Number(legs[i].maxRunDepthFt ?? legs[i].depthFt)).filter(Number.isFinite);
      const low = floors.length ? Math.min(...floors) : null;
      g.forEach((i, k) => {
        legs[i].oneTroll = { troll: n + 1, legs: g.length, first: k === 0, firstRunId: legs[g[0]].runId, mph: trollMph,
                             ...(mphWhyIn ? { mphWhy: mphWhyIn } : {}),
                             // laid again at the speed the model returns (1/2/27): the prompt's clock is then the app's
                             ...(typeof o.relayAt === 'function' ? { laidAgain: true } : {}) };
        if (low != null) legs[i].maxRunDepthFt = low;
      });
    });
    // HIS FISH ON EACH LEG, AND THE WEATHER THEY CAME IN. `support` was null on every leg this planner
    // built, so neither the model nor the plan card heard what he had caught along the water -- only
    // the loop's own count did. catchSupport() is the lane list's own reader, so a leg here says it the
    // way a lane there does. His catches of the day's species, on this water's chart (`o.catches`).
    if (Array.isArray(o.catches) && o.catches.length) {
      for (const l of legs) {
        l.support = catchSupport(l.coordinates || [], o.catches,
                                 { species: o.catchSpecies, month: o.month });
      }
    }
    // Which pass each spot became, so the prompt's spot lists name a leg and an id the model can
    // return, rather than the tab's own piece key.
    const passOfSpot = new Map();
    for (const l of legs) {
      for (const h of (l.passes || [])) if (h.spotKey) passOfSpot.set(h.spotKey, { id: h.id, runId: l.runId });
    }

    // What the ordering costs, leg to leg, for the order actually chosen -- and what it costs if the
    // leg is fished back, when he finishes at the end he came in by.
    for (let i = 0; i < legs.length; i++) {
      const to = {}, back = {};
      const co = legs[i].coordinates;
      for (let j = 0; j < legs.length; j++) {
        if (i === j) continue;
        const start = legs[j].coordinates[0];
        to[legs[j].runId] = Math.round(metresBetween(co[co.length - 1], start));
        back[legs[j].runId] = Math.round(metresBetween(co[0], start));
      }
      legs[i].transitToM = to;
      // A troll fishes each piece once -- turning back is the next piece over -- so there is no
      // second-pass table to offer. See trollLeg().
      legs[i].transitToMIfFishedBack = trolled ? undefined : back;
    }
    return { chosen, overridden, order, ordered, cheapest, shape, trolled, asBuilt, spots, freeSpots, chosenKeys, chosenSpots,
             spotsOn, trollMph, legs, passOfSpot };
  };
  let D = dayFrom(picked, o.order, o.troll, o.trollMph, o.trollMphWhy);
  if (!D.cheapest.fits) {
    return {
      plan: null,
      problems: [`${D.cheapest.reason}. That is the best possible ordering, so no order of this `
               + `water fits the battery — drop a piece.`],
      dayCost: D.cheapest,
    };
  }
  let { chosen, overridden, order, ordered, cheapest, shape, trolled, asBuilt, spots, freeSpots, chosenKeys, chosenSpots,
        spotsOn, trollMph, legs, passOfSpot } = D;

  // THE ROUTER IS ASYNC AND THE ASSEMBLER IS NOT, SO THE ROUTES ARE FETCHED FIRST.
  //
  // assemblePlan() calls `transit(from, to)` inline and tests the result with `|| straight(...)`.
  // Hand it `waterRouter()` directly and every call returns a PROMISE -- which is truthy, so the
  // straight-line fallback never fires, `p.coordinates` is undefined, and the transit silently
  // becomes a two-point line with `distanceM: undefined`. It does not throw and it does not warn;
  // the day just quietly stops being water-routed.
  //
  // smart-plan-v2.js:142 has always done this correctly -- `o.transit || await prefetchTransits(...)`
  // -- and this path was written without it, so `o.routeWater` was documented in the signature
  // above and then never read. One resolver, both paths.
  //
  // A router that answers for nothing returns null, and assemblePlan falls back to straight lines
  // that mark themselves `unrouted`. That is a worse plan, not a broken one, and it says so.

  // THESE FOUR WERE WRITTEN AS `o.x ?? null` AFTER `...o.planArgs`, and plan-water-ui.js puts all
  // four INSIDE planArgs -- so the spread filled them and the next lines nulled them again. Ryan's
  // 2026-09-26 Wateree Pick Water prompt went out with no bait gate ("WHAT EACH OF THESE COVERS"), no
  // light block and no pattern facts, which Smart Plan's prompt for the same water carried. A field
  // handed in directly still wins; one that arrives in planArgs is no longer thrown away.
  const pa = o.planArgs || {};
  const req = buildPlanRequest({
    ...o.planArgs,
    // THE BUDGET, AND THE APP'S OWN PRICE FOR THE WATER HE PICKED. `cheapest` is dayCost() twenty
    // lines up -- the same number that decides the battery refusal -- so nothing is re-estimated
    // to say this. Until 2026-09-05 the model was handed "06:00" and "15:00" and no minutes at
    // all, and the Sep 6 Wateree day came back at 792 against a 540 minute window.
    windowMin: o.windowMin,
    dayMin: Number.isFinite(asBuilt && asBuilt.min) ? asBuilt.min : undefined,
    // The part of `dayMin` that is his stops, so the prompt can say they are already counted.
    dayStopMin: stopMin,
    // HOW MANY STOPS HE ASKED FOR, handed in directly or in planArgs; none asked is none made (12/28).
    castStopsWanted: o.castStopsWanted ?? pa.castStopsWanted ?? null,
    // So the prompt can say HOW each bait reaches a depth rather than leaving the model to read
    // one off the lure's name. Same resolver the assembler already gets, one line further up.
    lureByName: o.lureByName,
    // THE BAIT GATE'S ONE MEASURED INPUT, AND THE BOX IT FILTERS. Both forwarded rather than
    // rebuilt: Pick Water and Smart Plan must offer the model the SAME list, or the two planners
    // disagree about what is in the tackle box.
    oxygenFloorFt: o.oxygenFloorFt ?? pa.oxygenFloorFt ?? null,
    // THE PROFILE'S LIGHT-TAGGED SOURCED FACTS, for lightPromptBlock(). Forwarded for the same
    // reason as the line above: one prompt, and the two planners must fill the same fields of it.
    lightFacts: o.lightFacts || pa.lightFacts || null,
    // AND THE PROFILE'S FISHING-PATTERN FACTS, for patternFactsBlock(). Forwarded for exactly the
    // same reason: one prompt, and the two planners must fill the same fields of it.
    patternFacts: o.patternFacts || pa.patternFacts || null,
    // ── AND THE ONE FIELD PICK WATER GENUINELY CANNOT FILL YET, NAMED RATHER THAN ABSENT ──────────
    //
    // `riverCurrent` carries the channel velocity and the battery turnaround to riverPromptBlock().
    // Smart Plan builds it from the DRIFTS it lays out on the centreline. Pick Water never will,
    // and as of 2026-09-17 that is a DECISION rather than a gap: findWater() refuses a river before
    // it offers a single piece. Ryan, on being shown that up one bank and back down the other beats
    // every other river shape and that 43 of the 57 rivers are too narrow to have a side worth
    // picking: "up one side and down the other is probably the right answer... so for rivers
    // pickwater will just not be applicable that is more of a lake thing anyways."
    //
    // So this stays null permanently, and the prompt block prints nothing when it is null, which is
    // correct rather than merely safe. It is not waiting on anything.
    //
    // IT IS NAMED, AS null, ON PURPOSE. one-prompt-two-planners.test.js exists because a prompt field
    // that reaches one planner and not the other is this project's most repeated defect -- it caught
    // this the moment the field was added, which is the test working. An explicit null with the reason
    // beside it makes the gap visible in the code; leaving the key out makes it invisible again.
    riverCurrent: null,
    inventory: o.inventory || pa.inventory || null,
    candidates: legs.map((l) => ({
      runId: l.runId,
      depthFt: l.depthFt,
      depthMinFt: l.depthMinFt ?? undefined,
      depthMaxFt: l.depthMaxFt ?? undefined,
      maxRunDepthFt: l.maxRunDepthFt,
      // WHICH TROLL THIS LEG IS A PIECE OF (one-troll.js): rigged on the first, the rest follow. See the AREA DAY block.
      oneTroll: l.oneTroll || undefined,
      lengthM: l.lengthM,
      estMin: l.estMin,
      batteryAh: l.batteryAh,
      // WHAT IS ON THE NOSE WHILE HE FISHES IT, the same field Smart Plan's forModel() sends. The
      // safety section rules on wind, and until both planners sent this it ruled on one day-level
      // number with no idea which legs faced into it.
      headwindMph: l.headwindMph ?? undefined,
      transitFromRampM: l.transitInM,
      transitToRampM: l.transitOutM,
      // THE TWO TABLES THE PROMPT DESCRIBES, WHICH THIS PLANNER NEVER SENT. The prompt tells the
      // model to add up `transitToM` for each hop and to weigh `transitToMIfFishedBack` against it
      // before fishing a leg back; Pick Water computed the first twenty lines up and sent neither.
      // Claude, handed the 9/27 Murray request: "I cannot total the hops myself because the
      // per-leg transit table was not in the data." Straight lines, the same measure as
      // `transitFromRampM` above and as dayCost(); the transits the plan draws are routed over the
      // water afterwards and run a little longer.
      transitToM: l.transitToM,
      transitToMIfFishedBack: l.transitToMIfFishedBack,
      // THE LAST METRES OF THIS LEG ARE THE GAP TO THE NEXT PIECE, trolled with the same two rods.
      // `maxRunDepthFt` above already includes it. Only on a day built as one troll.
      trollsOnM: l.trollsOnM || undefined,
      // THE RUN TO OR FROM AN AREA: its speed and the two baits that go out on it. See the AREA DAY block.
      theRun: l.run ? { mph: l.run.mph, baits: l.run.rods, floorFt: l.run.floorFt, to: l.run.to || undefined } : undefined,
      structures: l.passes.map((h) => ({ id: h.id, type: h.type, atM: h.atM, offM: h.offM,
                                         what: h.what, depthFt: h.depthFt,
                                         worthFishing: h.weight > 0 || undefined,
                                         // A spot he ticked on the Water tab -- a stop, not an option.
                                         heTickedIt: h.chosen || undefined,
                                         // The same thing an earlier leg passes. See markRepeats().
                                         passedBefore: h.passedBefore || undefined })),
      structuresShown: l.passes.length,
      structuresTotal: l.passes.length,
      // The reasons the app already computed, so the model is arguing with the same facts Ryan saw.
      whyThisWater: l.reasons ? { for: l.reasons.for, against: l.reasons.against } : undefined,
      ladderPartners: l.partners || undefined,
      // His own fish along this leg: how many, and each of the species with when, on what, how deep
      // and the weather it came in -- for the model to set against today's. See historyForModel().
      yourHistory: historyForModel(l.support),
    })),
    // THE WATER AND THE ORDER ARE DECIDED. Said in the prompt, not just implied by the list
    // length -- a model handed N legs will otherwise rank them out of habit.
    waterIsChosen: true,
    orderIsChosen: true,
    // AND THE ORDER IS ONE TROLL, not the shortest route, when that is what he pressed.
    trolled: trolled || undefined,
    // EVERY free spot goes over, not a best-N. Which water is worth stopping on is a fishing
    // judgement -- "There is water that is worth stopping on today and water that is not" -- so
    // the app supplies the positions and the count he asked for, and the model does the choosing.
    // Truncating here would be the app quietly making that call by ranking.
    // EACH ONE NAMED BY THE LEG IT IS ON AND THE ID THAT STOPS THERE. These went out keyed by the
    // tab's own piece key (`w123`), which matched none of the runIds the model was given, and with
    // no id -- so not one could become a stop. They are passes on their legs now (see legFrom()),
    // and the id here is the one a stop returns.
    freeCastSpots: freeSpots.map((s) => {
      const p = passOfSpot.get(s.key);
      return { id: p ? p.id : undefined, what: s.what, onLeg: p ? p.runId : undefined,
               offM: s.detourM };
    }),
    chosenCastSpots: chosenSpots.length
      ? chosenSpots.map((s) => {
        const p = passOfSpot.get(s.key);
        return { id: p ? p.id : undefined, what: s.what, depthFt: s.depthFt,
                 onLeg: p ? p.runId : undefined, offM: s.detourM, free: s.free };
      })
      : undefined,
    // THE REASONS HE PICKED BY ARE IN TODAY'S WATER. See todayView() in plan-water.js; the prompt
    // says so beside `whyThisWater`, because everything else it quotes is the chart.
    whyThisWaterOffsetFt: Number(o.todayOffsetFt) || 0,
  });

  // modelAnswer() takes the bare text or modelAsker()'s {content, meta} -- see it for the night
  // this path read "[object Object]". `meta` rides out as `exchange`, the same field smart-plan-v2
  // returns, so a Pick Water day records how its call ended as well.
  let res, answer = null;
  try {
    answer = modelAnswer(await o.askModel(req));
    res = parsePlanResponse(answer.content);
  } catch (e) {
    return { plan: null, problems: [`The model did not answer usably: ${e.message}`], dayCost: cheapest,
             exchange: answer ? answer.meta : null };
  }

  // ── A BAIT THE LEG WAS TOLD IT CANNOT USE GOES BACK, ONCE ─────────────────────────────────────
  //
  // Ryan's 2026-09-27 Murray plan put the MR Crankbait out on three legs whose `cannotUse` named
  // it: a 10.5 ft rise, a 4.5 ft rise and a leg that was 1.5 ft at its shallowest that morning. The
  // app wrote three warnings and the crankbait went on the card anyway. Same rule as the cast-only
  // re-ask in smart-plan-v2.js: one round trip to fix a slip, and the second answer is taken only
  // when it breaks the rule less. A break that survives is left to capBaitDepth()'s warning.
  const broke = cannotUseBreaks(res, req.cannotUse);
  if (broke.length) {
    const lines = broke.map((b) => `- ${b.runId}: ${b.rod} carries the ${b.lure}`).join('\n');
    // With its own answer in hand, at low effort -- see correctedRequest().
    const ask2 = correctedRequest(req.system, req.user, answer.content,
      'On these legs you put in the water a bait that the leg lists under `cannotUse` -- the rise '
      + 'on it is shallower than the bill takes that bait, no lead lifts a bill, and it drags:\n'
      + `${lines}\n`
      + 'On each of those legs deploy rods whose baits are not on that leg\'s `cannotUse`.');
    const corrected = ask2.user;
    try {
      const again = modelAnswer(await o.askModel(ask2));
      // Only its rods are taken -- see withRodsFrom().
      const res2 = withRodsFrom(res, parsePlanResponse(again.content));
      if (cannotUseBreaks(res2, req.cannotUse).length < broke.length) {
        res = res2;
        answer = again;
        req.user = corrected;
      }
    } catch {
      // an unreadable second answer is not a reason to lose the first
    }
  }

  // THE MODEL'S ANSWER IS RAW UNTIL planArgsFrom() HAS BEEN OVER IT, AND THIS PATH SKIPPED IT.
  //
  // `parsePlanResponse()` is a JSON.parse and nothing more. The model returns `legs: [{runId,
  // speedMph, deploy:{port,starboard}}]` — deploy lives INSIDE each leg — and it is planArgsFrom()
  // that turns those into the `{[runId]: {port, starboard}}` map the assembler consumes, seats
  // every lure on a rod that can carry it, and resolves lure names against the actual bag.
  //
  // This path read `res.deploy`, which the model never sends and which is therefore ALWAYS
  // undefined. Ryan, 2026-08-11: "didn't assign baits at all". Measured off his saved plan:
  // routeRods was {L1..L9: []} — nine legs, not one rod on any of them, while castRods filled in
  // normally because stops are top-level and survived. Every leg reached the timeline with
  // `deploy: null`, `rodsById.get(undefined)` returned undefined, and the spread came out empty.
  //
  // ITS `candidates` ARE DELIBERATELY DISCARDED. planArgsFrom() reorders to the model's leg list,
  // and on this path the order is already Ryan's — see the header. `deploy` is keyed by runId so
  // it does not care about order, which is what makes taking one and not the other safe.
  //
  // And its `problems` are returned instead of thrown away. A model that names a rod the boat
  // does not carry, or a lure that is not in the bag, said so all along and nobody was listening.
  // AND WHICH BAITS GO ON A SNAP ROD FIRST (the A-rig, 11/6). Handed in by plan-water-ui.js and, until 11/6 evening,
  // dropped here: the one-troll Build the day, the path his 11/8 Moultrie plan was built on, seated the A-rig by the
  // model's order on a leader rod all the same.
  // THE MODEL'S ANSWER ON THE DAY AS LAID (1/2/27): a function, so the same answer goes on the sweeps laid again (below).
  const riggedOn = (D, res) => {
    const { legs, trolled, trollMph, chosenSpots, passOfSpot } = D;
    const args = planArgsFrom(res, legs, { tackle: o.tackle, connectionOf: o.connectionOf, snapFirstOf: o.snapFirstOf, trollMph,
                                          // no casting stops unless he asked for them (12/28, stopsSkipped())
                                          skipStops: stopsSkipped({ castStopsWanted: stopsAsked, chosenCastSpots: chosenSpots }),
                                          // what is tied on now (11/28), handed in with the prompt's fields
                                          tiedOn: o.tiedOn || pa.tiedOn || null });

    // A SPOT HE TICKED IS A STOP, WHETHER OR NOT THE MODEL WROTE ONE FOR IT. The prompt calls them
    // "not yours to drop", and a prompt is a request. One the model left out goes in at the default
    // length with no rod named -- the card says so -- rather than vanishing from a day he built
    // around it.
    const stopped = new Set((args.stops || []).map((s) => `${s.runId}|${s.structureId}`));
    for (const s of chosenSpots) {
      const p = passOfSpot.get(s.key);
      if (!p || stopped.has(`${p.runId}|${p.id}`)
          || (s.structureId && stopped.has(`${p.runId}|${s.structureId}`))) continue;
      args.stops = [...(args.stops || []), {
        runId: p.runId, structureId: p.id, rods: [], durationMin: DEFAULT_STOP_MIN,
        why: 'You ticked this spot yourself. The model wrote no stop for it, so it is here at the '
           + 'default length with no rod named — pick the cast rod on the day.',
        presentation: null, positioning: null,
      }];
      args.problems = [...(args.problems || []), `the model left out a spot you ticked (${s.what}) — `
                     + `put in as a ${DEFAULT_STOP_MIN} min stop on ${p.runId} with no rod named`];
    }

    // A LEG THE MODEL NEVER MENTIONED IS A LEG TROLLED EMPTY, AND NOTHING SAID WHY.
    //
    // Ryan, 2026-08-31, on a nine-piece Pick Water day: five legs came back with no rods in the
    // water, `wateree_lake#46` among them at 2.0 miles -- the longest piece he picked. The app's
    // problem list said nothing about any of them, because planArgsFrom() can only complain about
    // legs the model DID list: a leg named with a broken `deploy` is refused out loud, and a leg
    // the model simply skipped is invisible to it.
    //
    // On the Smart Plan path that cannot happen -- the day IS the model's leg list, so a leg it
    // omits is water it declined and nothing is missing. HERE the day is Ryan's list and the
    // model's answer is only the rigging for it, so an omission is a hole in the middle of a day he
    // chose. Same silence, opposite meaning, and only this path can tell them apart.
    //
    // It reports and stops there. Carrying the previous leg's rods forward would paper over a wrong
    // plan and make it look complete, which is the one thing worse than an empty leg -- the same
    // call assemblePlan() made in 2026-08-11 and for the same reason.
    const answered = new Set((Array.isArray(res.legs) ? res.legs : [])
      .map((l) => l && l.runId).filter(Boolean));
    // A LEG OF A TROLL WHOSE FIRST LEG WAS ANSWERED IS RIGGED BY IT (the one-troll rule below), so it is no hole (1/2/27).
    const skipped = legs.filter((l) => !answered.has(l.runId)
      && !(l.oneTroll && !l.oneTroll.first && answered.has(l.oneTroll.firstRunId)));
    if (skipped.length) {
      args.problems.push(`the model rigged ${legs.length - skipped.length} of the ${legs.length} `
        + `pieces you picked and never mentioned ${skipped.map((l) => l.runId).join(', ')} — `
        + `${(skipped.reduce((t, l) => t + l.lengthM, 0) / 1609.34).toFixed(1)} mi of the day is in `
        + 'the plan with nothing in the water. It was asked to rig every one.');
    }

    // HIS ORDER, THE MODEL'S ANSWERS. Both, which is the thing this path was not doing.
    //
    // planArgsFrom() returns `candidates` with the model's per-leg answers merged on, in the
    // MODEL'S order -- and the order here is Ryan's, off a map, and is not the model's to change.
    // So this path took `deploy`, which is keyed by runId and therefore order-blind, and threw the
    // rest away. It threw the answers away with the ordering.
    //
    // Measured off his plan of 2026-08-31: the model asked for a second pass on `#1762`, `#1480`
    // and `#1422` and the day fished every leg once, and it wrote a sentence of `why` for all ten
    // legs and every card came out blank. Both had been computed, validated, and discarded one line
    // apart from the `deploy` map that was kept.
    //
    // Keyed by runId for the same reason `deploy` is: a runId is what a leg IS, and the order it
    // sits in is a separate fact. MODEL_LEG_FIELDS is the list, and it lives where the fields are
    // set so the next one added cannot be lost here the way these were.
    const said = new Map((args.candidates || []).map((c) => [c.runId, c]));
    const candidates = legs.map((l) => {
      const c = said.get(l.runId);
      if (!c) return l;
      const out = { ...l };
      for (const k of MODEL_LEG_FIELDS) {
        // ONE PASS EACH ON A TROLL. A second pass on a leg that runs on into the next piece would
        // troll back over the gap and leave him a run across the water he just fished.
        if (trolled && k === 'trollPasses') continue;
        if (c[k] !== undefined) out[k] = c[k];
      }
      return out;
    });

    // ── ONE TROLL, RIGGED ONCE (12/1, one-troll.js) ───────────────────────────────────────────────
    //
    // The prompt asks for the troll's pair, speed, reason and "if they are not producing" on its first leg and nothing
    // different on the rest. A prompt is a request, so here the first leg's go onto every leg of the troll whatever came
    // back, and a lure change the model put inside a troll goes: a change is his, made on the water when the two out are
    // not producing. Said in the plan's decisions when it moved anything.
    const followOf = new Map(candidates.filter((c) => c.oneTroll && !c.oneTroll.first).map((c) => [c.runId, c.oneTroll.firstRunId]));
    if (followOf.size) {
      const byRun = new Map(candidates.map((c) => [c.runId, c]));
      const moved = new Set();
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i], f = followOf.get(c.runId);
        const first = f ? byRun.get(f) : null;
        if (!first) continue;
        const d0 = args.deploy && args.deploy[f], d = args.deploy && args.deploy[c.runId];
        if (d0 && args.deploy) {
          if (!d || d.port !== d0.port || d.starboard !== d0.starboard) moved.add(c.runId);
          args.deploy[c.runId] = { port: d0.port, starboard: d0.starboard };
        }
        if (first.speedMph !== undefined && c.speedMph !== first.speedMph) moved.add(c.runId);
        candidates[i] = { ...c, why: first.why, ifNotProducing: first.ifNotProducing, speedMph: first.speedMph };
      }
      const changes = Array.isArray(args.changes) ? args.changes : [];
      const kept = changes.filter((ch) => !followOf.has(ch.beforeRunId));
      args.changes = kept;
      const said = [];
      if (moved.size) said.push(`${moved.size} of its legs came back with other rods or another speed and now carry the first leg's`);
      if (kept.length < changes.length) said.push(`${changes.length - kept.length} lure change${changes.length - kept.length === 1 ? '' : 's'} inside it dropped (a change is yours, when the two out are not producing)`);
      if (said.length) args.decisions = [...(args.decisions || []), `One troll, rigged once: ${said.join('; ')}.`];
    }
    return { args, candidates };
  };
  let { args, candidates } = riggedOn(D, res);

  // ── THE SWEEPS LAID AGAIN AT THE SPEED THE PLAN FISHES (1/2/27) ──────────────────────────────────────────────────────
  //
  // Ryan, 12/30, of a Wateree day laid at 2.0 mph and fished at 1.8 for 50°F water and a front (23 minutes longer, 8 of
  // them out of his hour): "which is why you can't choose a speed based on lures or whatever when there is more to it than
  // that... the one button should do it all in whatever order makes the most sense... probably laying the sweeps last so
  // that they are layed at the actual speed". The first laying (at the speed his A-rig needs, plan-water-ui.js) shows the
  // model the water; the model picks the baits, the line out and the speed; the laps are laid again at that speed, so how
  // many fit and how far the last one goes are the day's, and everything after (the floor each lead clears, the clock,
  // the battery) is worked on what was laid. The model's answer is kept: one troll is rigged once, on its first leg.
  // Mine: 0.05 mph is a change worth laying again for.
  let relaid = null;
  const fishedMph = (() => {
    const f = candidates.find((c) => c && c.oneTroll && c.oneTroll.first && Number(c.speedMph) > 0);
    return f ? Math.round(Number(f.speedMph) * 100) / 100 : null;
  })();
  if (typeof o.relayAt === 'function' && trolled && fishedMph && Math.abs(fishedMph - trollMph) >= 0.05) {
    let again = null;
    try { again = await o.relayAt(fishedMph); } catch (e) {
      console.warn('[plan-from-water] laying the sweeps again:', e && e.message);
      again = null;
    }
    const D2 = again && Array.isArray(again.picked) && again.picked.length
      ? dayFrom(again.picked, again.order, again.troll, fishedMph, again.trollMphWhy || null) : null;
    if (D2 && D2.trolled && D2.cheapest.fits && D2.legs.some((l) => l.oneTroll && l.oneTroll.first)) {
      const have = new Set(D2.legs.map((l) => l.runId));
      const R2 = riggedOn(D2, { ...res, legs: (Array.isArray(res.legs) ? res.legs : []).filter((l) => l && have.has(l.runId)) });
      // the troll's first leg still answered, or the troll would go out with nothing on it
      if (R2.candidates.some((c) => c.oneTroll && c.oneTroll.first && Number(c.speedMph) > 0)) {
        const lapsOf = (d) => d.legs.filter((l) => /-lap\d+-out$/.test(String(l.runId))).length;
        const minOf = (d) => Math.round(d.legs.reduce((t, l) => t + (Number(l.estMin) || 0), 0));
        relaid = { fromMph: trollMph, mph: fishedMph, lapsBefore: lapsOf(D), laps: lapsOf(D2), minBefore: minOf(D), min: minOf(D2) };
        if (typeof again.commit === 'function') again.commit();
        D = D2;
        ({ chosen, overridden, order, ordered, cheapest, shape, trolled, asBuilt, spots, freeSpots, chosenKeys, chosenSpots,
           spotsOn, trollMph, legs, passOfSpot } = D2);
        args = R2.args;
        candidates = R2.candidates;
        const moved = relaid.laps !== relaid.lapsBefore || Math.abs(relaid.min - relaid.minBefore) >= 5;
        args.decisions = [...(args.decisions || []), `The sweeps were laid again at the ${relaid.mph} mph the plan fishes `
          + `(laid first at ${relaid.fromMph} mph to show the water): ${relaid.laps} sweep${relaid.laps === 1 ? '' : 's'}, `
          + `about ${relaid.min} min on the water${moved ? `, where ${relaid.lapsBefore} at ${relaid.fromMph} mph took about ${relaid.minBefore}` : ''}.`];
      }
    }
    if (!relaid) {
      args.decisions = [...(args.decisions || []), `The plan fishes at ${fishedMph} mph and the sweeps could not be laid `
        + `again at it, so they stay as laid at ${trollMph} mph.`];
    }
  }

  // ── THE HEAVIEST SINKING BAIT ON THE OUTSIDE OF THE TURNS (his, 12/30) ───────────────────────────────────────────────
  //
  // Ryan, 12/30 on Moultrie, after two snags in left turns with the A-rig on the left rod: "The a rig is on the left side
  // so a turn to that side makes it drop deeper as well", then "Or keep the a rig on the outside of turns". Put to him: the
  // app knows which way each bend goes before launch, so where the day's turns mostly go one way the A-rig starts on the
  // other side and stays. His: "Works for me... And that goes for whatever heavy sinking lure I have on... Heaviest to the
  // outside makes sense if it is achievable". So on each troll the turning of its legs is added up each way, and where it
  // goes mostly one way the heavier of the two baits that sink (as rigged: head, weight or snap weight) goes on the other
  // side for the whole troll. Mixed turns leave the sides as the model set them. See sinkingOz() and turnsEachWay().
  if (trolled && args.deploy) {
    const moved = heavyToTheOutside(legs, args.deploy, (args.loadout && args.loadout.rods) || [], o.lureByName);
    if (moved.length) args.decisions = [...(args.decisions || []), ...moved];
  }

  // THE ROUTER IS ASKED AFTER THE MODEL HAS ANSWERED, NOT BEFORE.
  //
  // This was prefetched off `legs` before `askModel`, which was fine while a leg was a leg. A leg
  // fished an even number of times ends where it STARTED, so the transit out of it leaves from
  // the other end -- and a pair prefetched from the wrong end simply misses, dropping that
  // transit to an unrouted straight line. prefetchTransits() reads the pass counts through
  // orientLegs(), so it has to see them.
  // AND THE LEG OFF THE RAMP, which the water graph cannot answer on a water like the Congaree:
  // the river's graph does not reach Lake Marion and Marion's has no through-channel down the
  // railroad canal. build_ramp_reach.py measured that route over the charted water and now
  // writes it into the pack. See prefetchTransits().
  const rampRoute = await launchRouteFor(o.slug, o.ramp && o.ramp[1], o.ramp && o.ramp[0]);
  const routeFor = async (cands) => o.transit
               || await prefetchTransits(cands, o.ramp, o.routeWater, rampRoute);

  // ASSEMBLED, THEN TURNED AND ROUTED AGAIN FOR THE PASSES THAT RAN. See assembleSettled().
  const { plan } = await assembleSettled(candidates, o.ramp, routeFor, (cands, transit) => assemblePlan({
    // IN THE ORDER ALREADY DECIDED. assemblePlan documents `candidates` as "IN THE ORDER THE MODEL
    // CHOSE"; on this path the model chose nothing and the array is already the day.
    candidates: cands,
    launch: o.ramp,
    loadout: args.loadout,
    deploy: args.deploy,
    // THE RUN-BACK PAIR. Always empty on this path, because Pick Water refuses a river before it
    // fetches anything and `deployBack` exists only for a reach fished out and back. Wired anyway:
    // the field is part of the assembler's contract, and a planner that names every other field and
    // silently omits one is the exact shape of the three bugs one-prompt-two-planners.test.js exists
    // to catch. If this path ever plans moving water it is already correct.
    deployBack: args.deployBack,
    stops: args.stops,
    changes: args.changes,
    launchTime: o.launchTime,
    returnTime: o.returnTime,
    usableAh: o.usableAh,
    // THE ALMANAC AND THE SKY, so every leg can carry the light it is fished in.
    //
    // Both already go to buildPlanRequest for lightPromptBlock(); the ASSEMBLER had neither, so a
    // leg knew its own start time and nothing about what that time means. Ryan, 2026-09-15: "make
    // sure that the app is light aware through out the whole day". The card, the export and the
    // phone all read the leg, so the leg is where the light belongs.
    waterState: (o.planArgs && o.planArgs.waterState) ?? o.waterState ?? null,
    weatherByHour: (o.planArgs && o.planArgs.weatherByHour) ?? o.weatherByHour ?? null,
    transit,
    // So the assembler can check what the model's lead and speed actually put the bait at
    // against the shallowest water on each leg. See capBaitDepth().
    lureByName: o.lureByName,
    // AND EVERY LINE OUT IN WHOLE COLOURS, where the planner asks (1/2/27, wholeColourLead() in plan-assemble.js).
    wholeColours: !!o.wholeColours,
    // AND THE MEASURED ANOXIC LINE, so no lead the app fits runs a bait under it. Smart Plan
    // passes the same field. See capBaitDepth(). Read from `planArgs` first, because that is where
    // plan-water-ui.js puts it -- the same place `waterState` two fields up is read from.
    oxygenFloorFt: (o.planArgs && o.planArgs.oxygenFloorFt) ?? o.oxygenFloorFt ?? null,
    // WHAT THE PLAN IS OF. assemblePlan writes `meta` from exactly these five, and this path sent
    // none of them -- every Pick Water day came out with `meta: {water: null, slug: null,
    // ramp: null, date: null, species: []}` and `conditions: {}`. They are all in `o.planArgs`,
    // which this function already spreads into the PROMPT twelve lines up, so the model was told
    // the water and the plan object was not. Same five names Smart Plan passes.
    slug: o.slug ?? null,
    water: (o.planArgs && o.planArgs.water) ?? null,
    ramp: (o.planArgs && o.planArgs.ramp) ?? null,
    date: (o.planArgs && o.planArgs.date) ?? null,
    species: (o.planArgs && o.planArgs.species) || [],
    conditions: (o.planArgs && o.planArgs.conditions) || {},
    // THE MODEL MAY CALL A NO-GO ON THIS PATH TOO, AND ITS ANSWER WAS BEING THROWN AWAY.
    //
    // planArgsFrom() returns `safety` -- `isGo`, `warning`, `rampEvaluation` -- and Smart Plan
    // spreads the whole of `args` into this call so it arrives. This path picks fields out of
    // `args` one at a time (see the note above about candidates) and `safety` was not one of
    // them, so `plan.safety` was `{}` on every Pick Water day and planIssuesHtml()'s NO-GO banner
    // could never fire. Over 15 sustained is a no-go for a 12.5 ft kayak whichever tab picked
    // the water.
    safety: args.safety,
    // THE WOOD UNDER THE PASSES, read with the pack in plan-water-ui.js, for his rule. Smart Plan
    // passes the same field. See plan-wood.js.
    wood: o.wood || [],
  }));

  plan.notes = args.notes;
  // What planArgsFrom() settled while reading the answer goes with what the assembler settled.
  if (args.decisions && args.decisions.length) {
    plan.decisions = [...(plan.decisions || []), ...args.decisions];
  }

  return {
    plan,
    // THE EXCHANGE, so the saved plan can show what was sent and what came back.
    //
    // collectPlan() reads `request`/`response` off `window._planV2Result`, which plan-water-ui.js
    // sets from this object -- and this path built both and returned neither, so a Pick Water day
    // saved a `model` block with two nulls in it and the one question it was added to answer went
    // unanswered. smart-plan-v2.js has returned them since it was written; this is the same two
    // fields on the other path.
    request: req,
    response: res,
    exchange: answer.meta,
    // WHAT THE MODEL GOT WRONG, SAID OUT LOUD. This was a hardcoded empty array, so a rod that is
    // not on the boat, a lure that is not in the bag and a leg with no rods deployed all arrived
    // silently. smart-plan-v2.js has always returned these.
    problems: [...(args.problems || []), ...(plan.warnings || [])],
    dayCost: cheapest,
    order,
    // So the UI can say "the app put them in this order, and here is why" rather than silently
    // reordering what he ticked.
    orderWasOverridden: Array.isArray(o.order) && o.order.length === picked.length,
    // Built as one troll: each piece the way the troll runs it, the trolled gaps trolled.
    trolled,
    spots,
    // the sweeps laid again at the speed the plan fishes (1/2/27), or null
    relaid,
  };
}
