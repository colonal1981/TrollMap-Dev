/**
 * Plan Builder — the Plan tab form, save/load, preview rendering,
 * and lake/river dropdown management.
 *
 * The single biggest module in the app (about 1,200 lines). It contains
 * collectPlan() (read form to object), loadPlanIntoForm() (write object
 * to form + the entire plan-preview HTML generator), renderPlanStats()
 * (the stats bar), and the lake/river dropdown population logic.
 */

import { state, CF_WORKER_URL } from "../core/state.js";
import { alertsFromSaved, boxPlanFromSaved } from "./saved-plan-alerts.js";
import { keepPlan, trackLegIds } from "../utils/kept-day.js";
import { trollGroups, lapOfRun } from "../utils/one-troll.js";
import { esc } from "../utils/escape.js";
import { planIssuesHtml } from "./plan-issues.js";
import { renderSmartPlanUI } from "./smart-plan-ui.js";
import { planOnePageHtml } from "./plan-one-page.js";
import { lakeDbEntryFor, workerBase } from "../data/lake-registry.js";
import { renderSpread } from "./spread-builder.js";
import { newRodRow } from "../utils/rod-row.js";
import { renderAll } from "../core/map-init.js";
import { COASTAL_ZONES, isCoastalKey } from "../data/coastal-zones.js";
import { landOnCoastalZone, focusRamp } from "../utils/viewport-cull.js";
import { bucketWaters, STATE_ORDER, TYPE_ORDER, sortForDisplay,
         pickerLabel } from '../data/water-picker.js';
import { resolveR2Key } from "../data/lake-keys.js";
import { launchReach, listingAt, shallowAt, reachLabel, samePlace, offMainAt }
         from "../data/launch-reach.js";
// The band is defined once, where the cue line that carries it is built.
import { HAND_STEER_BAND_FT, optionOfTrack, optionColor, OPTION_SYMBOL } from "./plan-tracks.js";
import { loopColor, loopOf } from "./plan-to-timeline.js";
import { AMPS_REF_A, AMPS_EXP, MEASURED_DRAW } from "./plan-candidates.js";
import { makePredicate } from "../data/water-filter.js";
import { loadAccessIndex, registryRecordFor } from "../data/access-index.js";
// distFt() was CALLED below and never imported -- a latent ReferenceError predating the
// registry refactor. renderPlanStats() died at the distance line whenever a track had two or
// more points, so planDist and planGroups never filled in. Found 2026-08-02 by a scope check
// over the modules that refactor touched, not by the refactor itself.
//
// fetchDamLevels() was the other one, and it is gone rather than fixed -- Module F now reads
// /conditions, which resolves every operator from water_bindings.json instead of four
// hand-written substring matchers. See Module F for what that replaced.
import { todayDepthFt } from "../utils/water-conditions.js";
import { distFt } from "../utils/geo.js";
import { solunarFor } from "../utils/solunar.js";
import { get as dbGet, put as dbPut, getAll as dbGetAll, del as dbDel, isReady as dbIsReady } from '../utils/db.js';

/** A sweep's far end as saved: its points rounded to a centimetre, like the rings (2026-11-30). */
function sweepSaved(sw) {
  const r = (q) => [Math.round(q[0] * 1e7) / 1e7, Math.round(q[1] * 1e7) / 1e7];
  const line = (o) => (o && Array.isArray(o.coords) && o.coords.length > 1
    ? { ...o, coords: o.coords.map(r), ...(Array.isArray(o.farEnd) ? { farEnd: r(o.farEnd) } : {}) } : null);
  return { arm: sw.arm, lineFt: sw.lineFt, outM: sw.outM,
           farEnd: Array.isArray(sw.farEnd) ? r(sw.farEnd) : null, start: Array.isArray(sw.start) ? r(sw.start) : null,
           cross: line(sw.cross), farther: line(sw.farther),
           fetchM: sw.fetchM && typeof sw.fetchM === 'object' ? sw.fetchM : null };
}

// ─────────────────────────────────────────────────────────────
// LANE TELEMETRY, READ OFF THE PLAN.
//
// What was here before computed its own numbers. It walked `state.DATA.tracks`, measured each
// track's polyline itself, and priced every one of them at a single speed taken from
// `#planSpeed` or from a v1 `Ph<n>` phase-speed table that the v2 path never writes. On the
// report Ryan generated on 2026-08-09 that produced a table which contradicted the timeline
// standing three inches above it:
//
//     every lane at 1.8 mph, INCLUDING the transits, which the plan runs at 3.5
//     L1 at 5.0 mi, where the plan's own leg says 4.5
//     T2 at 224 min, where the plan says 103
//
// This is the same disease as the three-conflicting-depths bug fixed in bb980af, and the rule
// from that fix applies unchanged: anything in this document that can be read off the plan MUST
// be, and anything that cannot be read off the plan and cannot be measured stays empty. So there
// is no track walking here and no fallback speed. Legs, or no table.
//
// `estDurationMin` on a troll leg already includes its cast stops -- see assemblePlan(). That is
// why a leg's run time can exceed its distance divided by its speed, and it is the number the
// timeline shows, which is the point.
export function laneTelemetry(plan) {
  const legs = (plan && Array.isArray(plan.legs)) ? plan.legs : [];
  const out = [];
  const depthOf = new Map(legs.map((l) => [l.id, Number(l.depthFt)]));
  const lapsOf = (ids) => new Set(ids.map((id) => { const l = legs.find((x) => x.id === id); const lp = l && lapOfRun(l.runId); return lp ? lp.lap : id; })).size;
  // one troll, one row (byTroll()): its laps' distance, time and battery added up, its speed the laps' own
  const troll = (rows, ids) => {
    const sum = (k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const n = lapsOf(ids), sweeps = legs.some((l) => ids.includes(l.id) && l.sweep);
    const mph = [...new Set(rows.map((r) => r.speedMph))];
    return { id: trollName(ids), kind: `One troll · ${n} ${sweeps ? 'sweep' : 'lap'}${n === 1 ? '' : 's'} · ${span(ids.map((id) => depthOf.get(id)))} ft`,
             distMi: (rows.reduce((a, r) => a + Number(r.distMi), 0)).toFixed(2), speedMph: mph.join('–'),
             mins: rows.every((r) => Number.isFinite(Number(r.mins))) ? Math.round(sum('mins')) : '—',
             batteryAh: rows.every((r) => Number.isFinite(Number(r.batteryAh))) ? sum('batteryAh').toFixed(2) : '—', transit: false };
  };
  for (const l of legs) {
    const lengthM = Number(l.lengthM);
    if (!Number.isFinite(lengthM)) continue;
    const mph = Number(l.speedMph);
    const mins = Number(l.estDurationMin);
    const ah = Number(l.batteryAh);
    out.push({
      id: l.id,
      // The label the leg already carries. `role: 'return'` is a label on a transit, not a third
      // leg type -- see the route-home block in plan-assemble.js.
      kind: l.type === 'transit'
        ? (l.role === 'return' ? 'Transit — back to the ramp' : 'Transit — nothing in the water')
        // `heading` is on a river leg only, and it is what tells the two rows over the same water
        // apart: the pass up and the pass back carry two different `speedMph` because the bait's
        // window is fixed through the water and the current has changed sign. See plan-assemble.js.
        : (l.depthFt != null ? `Troll · ${l.depthFt} ft` : 'Troll')
          + (l.heading ? ` · ${l.heading}` : ''),
      distMi: (lengthM / 1609.34).toFixed(2),
      speedMph: Number.isFinite(mph) ? mph.toFixed(1) : '—',
      mins: Number.isFinite(mins) ? mins : '—',
      batteryAh: Number.isFinite(ah) ? ah.toFixed(2) : '—',
      transit: l.type === 'transit',
    });
  }
  return byTroll(plan, out, troll);
}

// ─────────────────────────────────────────────────────────────

function normalizedPhaseSpeeds(phaseSpeeds) {
  return Array.isArray(phaseSpeeds)
    ? phaseSpeeds.filter((pass) => Number.isFinite(Number(pass?.phase)) && Number(pass?.speed) > 0)
      .map((pass) => ({ ...pass, phase: Number(pass.phase), speed: Number(pass.speed) }))
    : [];
}

/**
 * The v2 plan itself, if one has been generated this session.
 *
 * WHY THIS IS HERE. collectPlan() rebuilt `meta` and `trolling` from form fields, and
 * `#planTargetDepth` is a hidden input only v1 ever wrote (smart-plan.js:1214). On the v2 path it
 * is empty, so the HTML fell through to hardcoded literals -- '25–35' in the sonar table and the
 * summary row, '18–28' in the AI-reasoning box -- while the timeline said 15–27. Ryan got a
 * document with three different target depths in it, none of which was the depth the legs
 * actually follow.
 *
 * A plan is a document about one day. Anything in it that can be read off the plan MUST be, and
 * anything that cannot be read off the plan and cannot be measured stays empty.
 */
function planV2() {
  try { return (typeof window !== 'undefined' && window._planV2) || null; } catch { return null; }
}

/**
 * THE WHOLE RESULT, not just the plan: the prompt that was sent, the answer that came back, and
 * every problem the app raised reading it.
 *
 * Ryan, 2026-08-31, on a plan with four legs trolled empty and no idea why: "the plan doesn't
 * show what the models get sent to them????" It did not, and every part of it was already in
 * memory. buildSmartPlanV2() returns `{plan, candidates, request, response, problems}` and the
 * wiring parks the lot on `window._planV2Result` -- and then collectPlan() read `window._planV2`
 * and saved the plan alone. So a saved plan carried the assembler's warnings and nothing about
 * the exchange that produced them: whether the model left `deploy` off a leg, or named a rod the
 * app then refused, read identically in the file. Both are one line in `problems`.
 */
function planV2Result() {
  try { return (typeof window !== 'undefined' && window._planV2Result) || null; } catch { return null; }
}

/** "22.4" for one contour, "22.4–31" for several. Never a band the species is using. */
function contourRange(plan) {
  const ft = (plan.legs || []).filter((l) => l.type === 'troll' && l.depthFt != null)
    .map((l) => Number(l.depthFt)).filter(Number.isFinite);
  if (!ft.length) return '';
  const lo = Math.min(...ft), hi = Math.max(...ft);
  return lo === hi ? String(lo) : `${lo}–${hi}`;
}

/**
 * THE SAME WALK AS contourRange(), KEPT PER LEG.
 *
 * `Sonar Setup > Alarms > Contour` takes a Shallow and a Deep limit in feet and sounds when the
 * transducer leaves the band -- the manual: "calling attention when encountering a steep drop-off
 * or a sudden shallow area." `Layers > Chart > Depth > Depth Shading` takes a pair too and
 * paints the water between them. One band, heard and seen, per leg.
 *
 * BUT THE TWO READ DIFFERENT DEPTHS. The alarm reads the sounder, which is today's water. The
 * shading paints Garmin's chart, and the unit has no level offset for Garmin's own chart (the
 * UHD2 manual's offsets are for Quickdraw only). So where the lake is off its chart's level the
 * shading pair is the chart's number and the alarm pair is today's -- measured on Wateree,
 * 2026-09-27, about a foot apart on 9/28 (js/data/chart-levels.js). Where no offset applies they
 * are the same pair.
 *
 * The half-width is HAND_STEER_BAND_FT and it is Ryan's, not a tuning: "i would probably give at
 * least 5 ft offset because i am hand steering."
 */
function contourBands(plan) {
  const bands = (plan.legs || [])
    .filter((l) => l.type === 'troll' && l.depthFt != null && Number.isFinite(Number(l.depthFt)))
    .map((l) => {
      // THE ALARM READS THE SOUNDER, SO ITS BAND IS TODAY'S WATER. `depthFt` is the chart;
      // `drawdownFt` is the lake against the chart's own level, stamped by assemblePlan() from
      // poolOffsetFt(). The same rule as the cue names in plan-tracks.js.
      const dd = Number(l.drawdownFt);
      const d = Math.round(Number(todayDepthFt(Number(l.depthFt), Number.isFinite(dd) ? dd : null)));
      const c = Math.round(Number(l.depthFt));
      return { legId: l.id, depthFt: d,
               shallow: d - HAND_STEER_BAND_FT, deep: d + HAND_STEER_BAND_FT,
               shadeShallow: c - HAND_STEER_BAND_FT, shadeDeep: c + HAND_STEER_BAND_FT };
    });
  return byTroll(plan, bands, (rows, ids) => ({
    legId: trollName(ids), depthFt: span(rows.map((b) => b.depthFt)),
    shallow: Math.min(...rows.map((b) => b.shallow)), deep: Math.max(...rows.map((b) => b.deep)),
    shadeShallow: Math.min(...rows.map((b) => b.shadeShallow)), shadeDeep: Math.max(...rows.map((b) => b.shadeDeep)),
  }));
}

/**
 * ONE TROLL, ONE ROW (12/4). Ryan, of the plan's document after the day became one troll (12/1): "where are these legs?
 * i thought we went to 1 leg", of its speed line, its Lane Telemetry ("Every Leg") and its sonar settings ("Nothing on the
 * unit reminds you at a leg change"), each still a row a lap. The rows of a troll's laps (one-troll.js trollGroups()) are
 * one row, made by `merge(rows, ids)`; every other row as it was.
 */
function byTroll(plan, rows, merge) {
  const legs = (plan && plan.legs) || [];
  const groups = trollGroups(legs).map((g) => g.map((i) => legs[i].id));
  const groupOf = new Map();
  groups.forEach((ids) => ids.forEach((id) => groupOf.set(id, ids)));
  const out = [];
  const done = new Set();
  for (const r of rows) {
    const ids = groupOf.get(r.legId ?? r.id);
    if (!ids) { out.push(r); continue; }
    if (done.has(ids)) continue;
    done.add(ids);
    const mine = rows.filter((x) => ids.includes(x.legId ?? x.id));
    out.push(merge(mine, ids));
  }
  return out;
}
const trollName = (ids) => (ids.length > 1 ? `Troll (${ids[0]}–${ids[ids.length - 1]})` : `Troll (${ids[0]})`);
const span = (v) => { const a = v.filter(Number.isFinite); if (!a.length) return '—'; const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? String(lo) : `${lo}–${hi}`; };

/** The day's speeds as a range. There is no plan-level trolling speed -- each leg has its own. */
function speedRange(plan) {
  const v = (plan.legs || []).filter((l) => l.type === 'troll')
    .map((l) => Number(l.speedMph)).filter((n) => Number.isFinite(n) && n > 0);
  if (!v.length) return '';
  const lo = Math.min(...v), hi = Math.max(...v);
  return lo === hi ? String(lo) : `${lo}–${hi}`;
}

export function collectPlan(){
  function gV(id, fb = '') { const el = document.getElementById(id); return el ? el.value : fb; }
  // AND IT MUST BE THIS DAY'S PLAN.
  //
  // `window._planV2` is a global that any surface can leave behind, and for months only one
  // surface set it. A stale plan here is not a cosmetic mismatch: budget, legs, warnings and the
  // safety verdict all come from it, so the document says one day and its own timeline says
  // another, with no way for a reader to tell which is real.
  //
  // The tracks in state.DATA are written by materialisePlan for the run being exported and are
  // named `L1 · …` / `T1 · transit`, so their leg ids are the ground truth for what is on screen.
  // If the plan does not describe those legs, it is somebody else's plan and none of its numbers
  // belong in this file.
  const v2raw = planV2();
  const v2 = (() => {
    if (!v2raw || !Array.isArray(v2raw.legs)) return null;
    // An option's own track (`Option 2 · 31-46 ft`) is not a leg of the plan: a day laid as options
    // carries one per option beside the plan's legs, and counting them left every such day's file
    // without its plan block (his plans of 10/6, Murray from Hilton). Drawn again from a saved plan, the
    // track has only its name to say so.
    // (one troll's track draws all of its laps: trackLegIds())
    const onScreen = new Set((state.DATA.tracks || []).filter((t) => !t.option && !optionOfTrack(t.name, v2raw.options))
      .flatMap(trackLegIds).filter(Boolean));
    if (!onScreen.size) return v2raw;           // nothing drawn to check against
    const planned = new Set(v2raw.legs.map((l) => l.id));
    const shared = [...onScreen].filter((id) => planned.has(id)).length;
    if (shared === onScreen.size) return v2raw;
    console.warn('[plan-builder] _planV2 describes legs '
      + `[${[...planned].join(', ')}] but the day on screen is [${[...onScreen].join(', ')}] — `
      + 'omitting the plan block rather than exporting another day\'s numbers.');
    return null;
  })();
  // the laps one troll's track draws, which have no track of their own (trackLegIds())
  const inTroll = new Set((state.DATA.tracks || []).flatMap((t) => (Array.isArray(t.trollLegIds) ? t.trollLegIds : [])));
  const species = [...document.querySelectorAll('#planSpeciesChecks input:checked')].map(c=>c.value);
  const lakeVal = gV('planLake');
  // isRiverWater, NOT isPlanRiverValue. The prefix only ever marked the six curated entries, and
  // the picker no longer emits it at all -- so this asked "is this one of six" and got `false` for
  // the other 52 river rows even before tonight. isRiverWater asks the registry.
  const isRiv = isRiverWater(lakeVal);
  const coastalKey = resolveR2Key(lakeVal);
  const isCoastal = isCoastalKey(coastalKey);
  const phaseSpeeds = normalizedPhaseSpeeds(window._smartPlanPhaseRoutes);

  // ── Unified Timeline capture (single source of truth) ────────────────────
  // window._smartPlanTimeline is built by smart-plan-ui.js buildUnifiedTimeline()
  // It already interleaves troll passes and stop-and-cast stops in chronological order.
  let unifiedTimeline = null;
  try {
    if (Array.isArray(window._smartPlanTimeline) && window._smartPlanTimeline.length) {
      // Deep clone for JSON but preserve key fields for bait recommendations and positioning notes
      unifiedTimeline = window._smartPlanTimeline.map(e => {
        if (e.type === 'troll') {
          return {
            step: e.step,
            type: e.type,
            key: e.key,
            // THE SPINE, EXPORTED. Every derived entry carries `atM` and `legId`; without them
            // the phone cannot answer "what is next" from a GPS position and the exported plan
            // is a list of times that are wrong by 09:00. `step` numbers legs and only legs.
            legId: e.legId ?? e.key,
            legType: e.legType || 'troll',
            // The run home is a transit with a name. Without this the printed report calls it
            // TRANSIT and the map has nothing to colour it by.
            role: e.role || null,
            atM: e.atM ?? null,
            startM: e.startM ?? null,
            lengthM: e.lengthM ?? null,
            endM: e.endM ?? null,
            stopIds: Array.isArray(e.stopIds) ? e.stopIds.slice() : [],
            estDurationMin: e.estDurationMin ?? null,
            estStartTime: e.estStartTime ?? null,
            label: e.label,
            shortLabel: e.shortLabel,
            icon: e.icon,
            color: e.color,
            desc: e.desc,
            // ONE TROLL (12/1, one-troll.js): the first entry carries it, the rest say whose they are
            ...(e.trollCont ? { trollCont: e.trollCont } : {}),
            ...(Array.isArray(e.trollLegIds) ? { trollLegIds: e.trollLegIds.slice(), sweepsSaid: e.sweepsSaid || '',
                                                 sweepsWord: e.sweepsWord || '', sweeps: e.sweeps || [] } : {}),
            speedMph: e.speedMph,
            depthMin: e.depthMin,
            depthMax: e.depthMax,
            port: e.port,
            starboard: e.starboard,
            portColor: e.portColor,
            starboardColor: e.starboardColor,
            portLeadFt: e.portLeadFt,
            starboardLeadFt: e.starboardLeadFt,
            why: e.why,
            phaseName: e.phaseName,
            pass: e.pass, ofPasses: e.ofPasses,
            // THE ROD TO REACH FOR IF THESE TWO ARE NOT WORKING, as a field and not only as the
            // sentence in `why`. The rigging list reads it to say "tie it on" about a rod that is
            // only ever the fallback; on his 10/4 Moultrie plan that was R4, on seven legs.
            ifNotProducing: e.ifNotProducing || null,
            // and its sentence with the line out for it (1/2/27), which the one-page report prints
            fallbackSaid: e.fallbackSaid || '',
            // THE LADDER -- fish at -> which two rigged rods, what speed (depthLadder() in plan-assemble.js, item 84).
            // Drawn on the card when the plan is built and LEFT OUT OF THIS COPY until 2026-11-10, so the plan he saved
            // for Wateree 11/11 and loaded anywhere else had no "If the sounder shows fish at" block. This copy is what a
            // saved plan, the phone and the report all read.
            ladder: e.ladder || null,
            // Whether tap-and-reel-up is the right move on this leg. See bottomNote() in
            // plan-to-timeline.js — it is the thing his own technique cannot tell him.
            bottomNote: e.bottomNote,
            stats: e.stats,
            // rods hold full spread info for this pass
            rods: (e.rods||[]).map(r=>({
              side: r.side,
              lure: r.lure,
              color: r.color,
              depth: r.depth,
              lead: r.lead,
              reel: r.reel,
              rod: r.rod,
              trailerSize: r.trailerSize,
              arigWeight: r.arigWeight,
              jigWeight: r.jigWeight,
              // The inline weight ahead of a spoon is what sets its depth. plan-to-timeline.js puts
              // it on the row and this capture dropped it, so the rigging list could not say it.
              inlineWeight: r.inlineWeight,
              ...(r.snapWeight ? { snapWeight: r.snapWeight } : {}),
              ...(r.spreader ? { spreader: true } : {}),
              ...(r.diver ? { diver: r.diver } : {}),
              // How this bait sits against the bottom he will feel. Carried rather than
              // recomputed: the report and the on-screen card must not be able to disagree.
              clearance: r.clearance,
              notes: r.notes,
            })),
          };
        } else if (e.type === 'change') {
          // A lure change is an event with a cost, at a distance. It was built by the assembler
          // and dropped at the timeline boundary, so a day with three swaps exported as a day
          // with none.
          return {
            type: e.type,
            id: e.id,
            legId: e.legId ?? null,
            atM: e.atM ?? null,
            mark: e.mark || null,
            rodId: e.rodId,
            cost: e.cost,
            costLabel: e.costLabel || null,
            from: e.from,
            to: e.to,
            why: e.why,
          };
        } else {
          // stop_and_cast — a pause INSIDE a leg, so it carries `parentLegId` and no step of its
          // own. It keeps the assembler's S<leg>.<n> identity rather than being renumbered into
          // the leg sequence.
          return {
            type: e.type,
            subType: e.subType,
            id: e.id,
            legId: e.legId ?? null,
            parentLegId: e.parentLegId ?? null,
            atM: e.atM ?? null,
            atLegM: e.atLegM ?? null,
            mark: e.mark || null,
            estDurationMin: e.estDurationMin ?? null,
            name: e.name,
            targetStructure: e.targetStructure,
            targetDepth: e.targetDepth,
            presentation: e.presentation,
            recommendedLures: Array.isArray(e.recommendedLures) ? e.recommendedLures.slice() : [],
            tacticalNote: e.tacticalNote,
            positioning: e.positioning || e.tacticalNote,
            lat: e.lat,
            lon: e.lon,
            routeContext: e.routeContext || null,
            score: e.score,
            reason: e.reason,
            typeDetail: e.typeDetail,
          };
        }
      });
    }
  } catch (err) {
    console.warn('[plan-builder] unifiedTimeline capture failed', err.message);
  }

  // Fallback for older plans or when timeline not yet built — use raw Groq timeline if available
  if (!unifiedTimeline) {
    try {
      const raw = window._smartPlanTimeline || window._smartPlanRouteRods ? null : null;
      // try to pull from last groq plan if stored elsewhere
      if (window._groqPlanTimeline && Array.isArray(window._groqPlanTimeline)) {
        unifiedTimeline = window._groqPlanTimeline;
      }
    } catch (_) {
      // Audited 2026-08-04 -- reading optional window globals another module may never have
      // set. There is nothing to report: no timeline is a normal state, and the caller
      // already handles it.
    }
  }

  // Capture stop candidates with positioning and bait recs as separate field for backward compat
  // New: always include timeline stop_and_cast entries, even if geographic candidates are empty.
  let castingStops = [];
  try {
    const fromTimeline = [];
    if (Array.isArray(unifiedTimeline)) {
      for (const e of unifiedTimeline) {
        if (e.type === 'stop_and_cast' || e.type === 'stop' || e.type === 'cast') {
          fromTimeline.push({
            name: e.name,
            type: e.type,
            subType: e.subType || null,
            lat: e.lat ?? null,
            lon: e.lon ?? null,
            targetStructure: e.targetStructure || null,
            targetDepth: e.targetDepth ?? null,
            presentation: e.presentation || null,
            score: e.score ?? null,
            reason: e.reason || e.tacticalNote || '',
            structureType: e.targetStructure || e.typeDetail || null,
            routeContext: e.routeContext || null,
            recommendedLures: Array.isArray(e.recommendedLures) ? e.recommendedLures.slice() : [],
            tacticalNote: e.tacticalNote || e.positioning || e.reason || '',
          });
        }
      }
    }
    const src = window._smartPlanStopCandidates || [];
    const fromCandidates = src.map(s=>({
      name: s.name,
      type: s.type,
      lat: s.lat,
      lon: s.lon,
      targetStructure: s.structureType || s.targetStructure || null,
      targetDepth: s.targetDepth ?? null,
      presentation: s.presentation || null,
      score: s.score,
      reason: s.reason,
      structureType: s.structureType,
      routeContext: s.routeContext || null,
      recommendedLures: s.recommendedLures || [],
      tacticalNote: s.tacticalNote || s.reason || '',
    }));
    // Merge, prefer timeline entries (they have full presentation data), dedup by name+lat/lon
    const seen = new Map();
    const merged = [...fromTimeline, ...fromCandidates];
    for (const s of merged) {
      const key = `${(s.name||'').toLowerCase()}|${s.lat ?? ''}|${s.lon ?? ''}`;
      if (!seen.has(key)) seen.set(key, s);
    }
    castingStops = [...seen.values()];
  } catch (err) {
    // Not optional data: this is the merged casting-stop list the plan is built from, and an
    // empty one silently produces a plan with no stops in it.
    console.warn('[plan-builder] could not assemble casting stops:', err);
  }

  // Route rods capture per key
  let routeRodsCapture = null;
  try {
    if (window._smartPlanRouteRods) {
      routeRodsCapture = {};
      for (const k of Object.keys(window._smartPlanRouteRods)) {
        routeRodsCapture[k] = (window._smartPlanRouteRods[k]||[]).map(r=>({
          side: r.side,
          lure: r.lure,
          color: r.color,
          depth: r.depth,
          lead: r.lead,
          reel: r.reel,
          rod: r.rod,
          trailerSize: r.trailerSize,
          arigWeight: r.arigWeight,
          jigWeight: r.jigWeight,
        }));
      }
    }
  } catch (err) {
    // Same reasoning as the casting stops above -- the plan still renders, just without the
    // rod setup the user configured, which looks like the app forgot it.
    console.warn('[plan-builder] could not capture route rods:', err);
  }

  return {
    meta:{
      name: gV('planName', 'Fishing Plan'),
      date: gV('planDate'),
      lake: lakeVal,
      waterbodyType: isRiv ? 'river' : (isCoastal ? 'coastal' : 'lake'),
      waterbodyLabel: isRiv ? (getPlanRiverDef(lakeVal)?.label || lakeVal) : lakeVal,
      ramp: gV('planRamp'),
      riverSummary: gV('planRiverSummary'),
      riverSafety: gV('planRiverSafety'),
      riverFlow: gV('planRiverFlow'),
      riverGauge: gV('planRiverGauge'),
      riverTemp: gV('planRiverTemp'),
      riverRise: gV('planRiverRise'),
      riverSurgeEta: gV('planRiverSurgeEta'),
      riverSchedule: gV('planRiverSchedule'),
      launchTime: gV('planLaunchTime', '06:00'),
      returnTime: gV('planReturnTime', '12:00'),
      waterTemp: gV('planWaterTemp'),
      fullPool: (isRiv || isCoastal) ? '' : gV('planFullPool'),
      poolLevel: (isRiv || isCoastal) ? '' : gV('planPoolLevel'),
      // THE DRAWDOWN IS ITS OWN NUMBER, not `poolLevel - fullPool`. Brookfield's Chilhowee and
      // Calderwood publish feet-below-full-pool and no absolute elevation at all, so a
      // subtraction returns nothing on exactly the lakes that stated the answer outright.
      belowFullPool: (isRiv || isCoastal) ? '' : gV('planBelowFullPool'),
      // FEET, ALWAYS. This was `getPlanLakeLevelUnit()`, which returned "% full pond" for nine
      // hardcoded Duke names and "ft" for everything else -- so the trip decision, the level
      // row and the stage line all carried a units branch, and two lakes could not be compared.
      // The percent was never a measurement: Duke hangs a hundred-foot band under full pond, so
      // 98.00 IS two feet down, and normalizeDukeRow converts it in the Worker.
      poolUnit: (isRiv || isCoastal) ? '' : 'ft',
      weather: gV('planWeather'),
      clarity: gV('planClarity', 'Clear'),
      motor: gV('planMotor', 'NK180 Pro 24V, 100Ah LiFePO4'),
      sonar: gV('planSonar', 'Garmin ECHOMAP UHD2 93sv'),
      // The HTML renders a full solunar table while meta.solunar exported as an empty string,
      // which is the same contract violation as the depths: the document computing what the plan
      // already knows. conditions.solunar is on the plan; use it when the form is empty.
      solunar: gV('planSolunar') || (v2 && v2.conditions && v2.conditions.solunar
        ? `Majors ${(v2.conditions.solunar.majors || []).join(', ')} · `
          + `Minors ${(v2.conditions.solunar.minors || []).join(', ')}` : ''),
      structure: gV('planStructure'),
      lakeIntel: gV('planLakeIntel'),
      clarityIntel: gV('planClarityIntel'),
      species,
    },
    trolling:{
      // ONE DEPTH, AND IT IS THE CONTOUR THE LEGS FOLLOW. `targetDepth` used to come from a
      // hidden input only v1 wrote, so on the v2 path it was empty and the HTML printed
      // literals. The species band is a different fact and is exported under its own name --
      // it is what the fish are using, not what the boat is following.
      speed: speedRange(v2 || {}) || gV('planSpeed', '2.4'),
      phaseSpeeds,
      targetDepth: contourRange(v2 || {}) || gV('planTargetDepth'),
      bands: contourBands(v2 || {}),
      speciesBandFt: (v2 && v2.conditions && v2.conditions.depthBand
                      && v2.conditions.depthBand.ft) || null,
      legSpeeds: v2 ? (v2.legs || []).map((l) => ({ legId: l.id, type: l.type, speedMph: l.speedMph })) : null,
      pattern: gV('planPattern', 'Straight lanes'),
    },
    spread: (state.SPREAD || []).slice(),
    tackle: gV('planTackle'),
    safety: gV('planSafety'),
    notes: gV('planNotes'),
    rationale: window._smartPlanRationale || document.getElementById('planSmartPlanOutput')?.value || '',
    // ── Unified timeline (single chronological source) ────────────────────
    // This is the new canonical field per refactor brief: captures full
    // trip order including trolling spreads/leads/speeds and stop-and-cast
    // structure/depth/baits/positioning notes, no duplicate rendering.
    timeline: unifiedTimeline,
    unifiedTimeline: unifiedTimeline, // alias for forward compatibility
    castingStops,
    castRods: window._smartPlanCastRods || [],
    routeRods: routeRodsCapture,
    routeSpeeds: window._smartPlanRouteSpeeds || null,
    // THE PLAN, AS THE SCHEMA DEFINES IT. Everything above is the form's view of the day;
    // this is the plan's own. budget, conditions, meta, safety and warnings had no route into
    // any export at all -- the budget reached the screen as a status one-liner and nothing else,
    // and every warning the assembler produced died at the boundary. `coordinates` are left off
    // the legs on purpose: the geometry ships as tracks in the GPX, and duplicating it here
    // would be a second copy to fall out of sync with.
    plan: v2 ? {
      planVersion: v2.planVersion,
      meta: v2.meta,
      conditions: v2.conditions,
      budget: v2.budget,
      safety: v2.safety,
      warnings: Array.isArray(v2.warnings) ? v2.warnings.slice() : [],
      legs: (v2.legs || []).map((l) => ({
        id: l.id, type: l.type, runId: l.runId ?? null,
        // `role: 'return'` is a label on a transit, not a leg type. Carried so the report can say
        // "back to the ramp" instead of printing the way home as an anonymous deadhead.
        role: l.role ?? undefined,
        startM: l.startM, lengthM: l.lengthM,
        depthFt: l.depthFt ?? null, speedMph: l.speedMph,
        batteryAh: l.batteryAh, estDurationMin: l.estDurationMin, estStartTime: l.estStartTime ?? null,
        unrouted: l.unrouted === true ? true : undefined,
        // WHICH TIME OVER THIS WATER THIS IS. Without it the saved plan shows the same runId on
        // two legs and nothing on the file says why — which is exactly the shape of a bug, and
        // this is the file Ryan exports and reads back.
        pass: l.pass ?? undefined, ofPasses: l.ofPasses ?? undefined,
        stopIds: (l.stops || []).map((x) => x.id),
        // WHAT THE STEERING BOX AND THE POPUPS NEED THAT THE REST OF THE FILE DOES NOT CARRY (2026-11-28; Ryan, on a
        // reload leaving the box with no plan: "lets do that..."). Each lap gone round again, the water under the leg
        // (the shallowest-water popup) and the wood on it. The leg's line is its track and its stops are the
        // timeline's, so those are not written twice; boxPlanFromSaved() puts the three together again. A tenth of a
        // micro-degree is a centimetre: the rings are rounded to it, the file is synced and capped at 900 KB.
        again: Array.isArray(l.again) && l.again.length > 2
          ? l.again.map((q) => [Math.round(q[0] * 1e7) / 1e7, Math.round(q[1] * 1e7) / 1e7]) : undefined,
        // AND WHAT A SWEEP'S FAR END OFFERS (2026-11-30): its far end, across, and farther, for the steering panel.
        sweep: l.sweep && typeof l.sweep === 'object' ? sweepSaved(l.sweep) : undefined,
        // A LAP OF ONE TROLL HAS NO TRACK OF ITS OWN (12/3): the troll's one track draws all of its laps, so each lap's
        // line goes on the leg, rounded as the rings are, for the box to be sent it again (boxPlanFromSaved()).
        coordinates: Array.isArray(l.coordinates) && l.coordinates.length > 1 && inTroll.has(l.id)
          ? l.coordinates.map((q) => [Math.round(q[0] * 1e7) / 1e7, Math.round(q[1] * 1e7) / 1e7]) : undefined,
        envelope: Array.isArray(l.envelope) && l.envelope.length ? l.envelope : undefined,
        // the water on the line itself, for the shallow-spot card (12/21, depthCues())
        envelopeLine: Array.isArray(l.envelopeLine) && l.envelopeLine.length ? l.envelopeLine : undefined,
        envelopeStepM: Array.isArray(l.envelope) && l.envelope.length ? (l.envelopeStepM ?? undefined) : undefined,
        wood: Array.isArray(l.wood) && l.wood.length ? l.wood : undefined,
      })),
      changes: (v2.changes || []).slice(),
      // EVERY ROD, NOT ONLY THE ONES THAT GO IN THE WATER. The seated loadout: each id, its rig,
      // its lure, and `staged` for a rod the plan left alone. Without it the saved file could say
      // which rods trolled and nothing about the one rigged and never used, and "what is on all
      // six rods" -- the first thing he does at the ramp -- had no answer in the file he exports.
      loadout: v2.loadout ? { ...v2.loadout,
        rods: (v2.loadout.rods || []).map((r) => ({ ...r })) } : null,
    } : null,
    // The one caveat every amp-hour figure in this document needs, carried WITH the figures.
    batteryCurve: v2 ? `amps(mph) = ${AMPS_REF_A.toFixed(2)} * (mph/2.0)**${AMPS_EXP.toFixed(3)} - `
                     + `fitted to ${MEASURED_DRAW.length} readings of his own motor on 2026-09-28 (BMS log `
                     + 'against the GPX track, and 25 A at 4.8 mph full throttle); speed over the ground, '
                     + 'mostly into the wind' : null,
    gpx: {
      waypoints: state.DATA.waypoints.length,
      tracks: state.DATA.tracks.length,
      trackPoints: state.DATA.tracks.reduce((a,t)=>a+t.pts.length,0),
      // Interleaved waypoint list now includes stop-and-cast CAST: waypoints in route order (from smart-plan-ui sorting)
      waypointList: state.DATA.waypoints.map(w=>({
        name:w.name, lat:w.lat, lon:w.lon,
        sym: w.sym || 'Waypoint',
        castingStop: !!w.castingStop,
        depth: w.depth || null,
        structureType: w.structureType || null,
        tacticalNote: w.tacticalNote || null,
      })),
      // THE LINE THE BOAT RUNS, IN THE FILE THAT DESCRIBES THE DAY.
      //
      // `points` was a count and nothing else, so a saved plan could say L5 was 1080 m long and
      // had 52 vertices without saying where any of them were -- nothing about an ordering, an
      // orientation or a deadhead could be measured out of the one file the app hands him.
      //
      // NOT a copy on the legs, which is what it looks like it wants to be. The comment on
      // `plan.legs` above is right and stands: two copies of one geometry in one file is two
      // things to drift. This is not a second copy -- `state.DATA.tracks` is the single source
      // the GPX itself is written from, and `trackList` is already its projection. It was
      // projecting the length of each track and throwing away the track.
      //
      // `pts` is [lat, lon], the way GPX writes it and the way `state.DATA.tracks` holds it --
      // NOT the [lon, lat] the plan uses everywhere else. It is in the `gpx` block, beside the
      // count it belongs to, for exactly that reason.
      // one troll's track says which laps it draws (12/3), so a plan read back is the plan the map shows
      trackList: state.DATA.tracks.map(t=>({name:t.name, points:t.pts.length, pts:t.pts,
        ...(Array.isArray(t.trollLegIds) && t.trollLegIds.length ? { trollLegIds: t.trollLegIds.slice() } : {})})),
      // No `routeList`: it carried the cue lines, the routes he made boundaries from, and those went
      // on 2026-11-28 (plan-tracks.js; the phone's popups say it now).
    },
    // ── WHAT THE MODEL WAS SENT AND WHAT IT SENT BACK ──────────────────────────────────────────
    //
    // Guarded on identity, not on existence: `_planV2Result` is a global like `_planV2`, and a
    // stale one would attach yesterday's prompt to today's plan -- the same failure the block
    // above rejects a whole plan over. `=== v2raw` is exact and free.
    //
    // `problems` is the union the screen shows -- what the app refused reading the answer, plus
    // the assembler's warnings, plus validatePlan(). `plan.warnings` above is only the middle
    // third, which is why a leg with no rods in the water was in the file and the reason for it
    // was not. Nothing here is a credential or a key: the request is candidate geometry and the
    // day's rules, the response is the model's own JSON.
    model: (() => {
      const r = planV2Result();
      if (!r || !v2 || r.plan !== v2raw) return null;
      return {
        request: r.request || null,
        response: r.response || null,
        // WHAT THE CALL COST AND HOW IT ENDED. Added 2026-09-04 -- modelAsker() used to keep
        // `message.content` and drop finish reason and usage one line before they are needed, so
        // an answer cut off mid-JSON was indistinguishable from an answer that was nonsense.
        exchange: r.exchange || null,
        problems: Array.isArray(r.problems) ? r.problems.slice() : [],
        // HOW LONG EACH STEP TOOK, the model's asks among them -- see step-timer.js.
        timings: r.timings || null,
      };
    })(),
    savedAt: new Date().toISOString()
  };
}


function loadPlanIntoForm(p){
  if(!p) return;
  function sV(id, val) { const el = document.getElementById(id); if (el) el.value = val ?? ''; }
  const m=p.meta||{};
  sV('planName', m.name);
  sV('planDate', m.date);
  populatePlanLakeDropdown();
  sV('planLake', m.lake);
  setLakeOnlyFieldsVisible(!isRiverWater(m.lake||''));
  populatePlanRampDropdown(m.lake||'');
  sV('planRamp', m.ramp);
  sV('planSmartPlanOutput', p.rationale);
  sV('planRiverSummary', m.riverSummary);
  sV('planRiverSafety', m.riverSafety);
  sV('planRiverFlow', m.riverFlow);
  sV('planRiverGauge', m.riverGauge);
  sV('planRiverTemp', m.riverTemp);
  sV('planRiverRise', m.riverRise);
  sV('planRiverSurgeEta', m.riverSurgeEta);
  sV('planRiverSchedule', m.riverSchedule);
  sV('planLaunchTime', m.launchTime || '06:00');
  sV('planReturnTime', m.returnTime || '12:00');
  sV('planWaterTemp', m.waterTemp);
  sV('planFullPool', m.fullPool);
  sV('planPoolLevel', m.poolLevel);
  sV('planBelowFullPool', m.belowFullPool);
  sV('planWeather', m.weather);
  if(m.clarity) sV('planClarity', m.clarity);
  sV('planMotor', m.motor || 'NK180 Pro 24V, 100Ah LiFePO4');
  sV('planSonar', m.sonar || 'Garmin ECHOMAP UHD2 93sv');
  sV('planSolunar', m.solunar);
  sV('planStructure', m.structure);
  sV('planLakeIntel', m.lakeIntel);
  sV('planClarityIntel', m.clarityIntel);
  document.querySelectorAll('#planSpeciesChecks input').forEach(c=> c.checked = (m.species||[]).includes(c.value));
  if(p.trolling){
    sV('planSpeed', p.trolling.speed || '2.4');
    if (normalizedPhaseSpeeds(p.trolling.phaseSpeeds).length) {
      // Preserve pass speeds when a saved Smart Plan is loaded and then saved
      // again, even if Smart Plan is not re-run first.
      window._smartPlanPhaseRoutes = normalizedPhaseSpeeds(p.trolling.phaseSpeeds);
    }
    sV('planTargetDepth', p.trolling.targetDepth);
    sV('planPattern', p.trolling.pattern || 'Straight lanes');
  }
  // Robust load using the fixed newRodRow (which now includes rod + trailerSize + arigWeight + jigWeight)
  // This ensures swimbait trailer profile, full A-rig rows, and rod selections persist.
  // FIX (2026-07-03): plans saved while the rod-row default bug was live have
  // rod:'' explicitly stored. Since {...base, ...r} spreads the saved row
  // last, that stored empty string was clobbering the now-restored default
  // right back to blank on every load — old broken saves would stay broken
  // forever even after the underlying bug was fixed. Only let a saved row
  // override rod if it actually has a real (non-empty) value.
  state.SPREAD = (p.spread || []).map(r => {
    const base = newRodRow(r);
    const merged = { ...base, ...r };
    if (!merged.rod && base.rod) merged.rod = base.rod;
    return merged;
  });
  renderSpread();
  const sVBot = (id, v) => { const e = document.getElementById(id); if(e) e.value = v || ''; };
  sVBot('planTackle', p.tackle);
  sVBot('planSafety', p.safety);
  sVBot('planNotes', p.notes);
  // The form is back; now the day itself. A failure here leaves the form loaded, which is what a
  // load did before, and says so in the console rather than taking the form down with it.
  try { restorePlanView(p); } catch (err) {
    console.warn('[plan-builder] the saved plan could not be redrawn:', err);
  }
}

/**
 * A SAVED PLAN COMES BACK AS THE PLAN, NOT AS A FORM.
 *
 * Ryan, 2026-09-27, the night before a Wateree trip: "i refreshed the page which cleared the plan
 * i imported the json but it didn't rebuild the plan on the plan tab and it doesn't show in saved
 * plans". loadPlanIntoForm() put back the lake, the ramp, the date and the rods, and nothing of
 * the day: no leg cards and no lines on the map. Every piece of it was in the file:
 *
 *   - the leg cards are the timeline's troll entries (planToTimeline() builds each entry from its
 *     card, so the card is the entry);
 *   - the lines are `gpx.trackList`, named `L1 · 17 ft` / `T1 · transit`, so each takes its
 *     card's colour by leg id;
 *   - the marks are `gpx.waypointList`;
 *   - the plan block is `plan`, and the exchange with the model is `model`.
 *
 * NOTHING IS RE-ASKED. The model is not called and the assembler does not run; this draws what was
 * saved, with the renderer that drew it the first time.
 *
 * AND IT ARMS THE TRIP ALERTS, which until 2026-10-01 it did not (item 20). They need each leg's
 * own geometry and stops, and the file carries those as tracks and timeline stops rather than on
 * the legs; alertsFromSaved() reads them back. The watch is one per fishing day, so loading
 * tomorrow's plan arms tomorrow and touches no other day. A day that has gone by is not armed.
 *
 * Returns true when the plan was redrawn. A file saved without a timeline or a plan block gets the
 * form alone, exactly as before.
 */
function restorePlanView(p) {
  const unified = Array.isArray(p.unifiedTimeline) && p.unifiedTimeline.length ? p.unifiedTimeline
    : (Array.isArray(p.timeline) && p.timeline.length ? p.timeline : null);
  if (!unified || !p.plan || !Array.isArray(p.plan.legs) || !p.plan.legs.length) return false;

  // A LOOP DAY SAVED BEFORE 2026-10-03 carries one colour a leg, the colours Ryan could not read
  // ("are the out and back of loops the same color?"). The loop is on each leg's runId in the plan
  // block, so the colour is put back from it -- one a loop, home the darker shade -- and the card
  // says which loop. Nothing else of the saved day is touched, and a day that is not loops is not.
  const legOf = new Map(p.plan.legs.map((l) => [l.id, l]));
  const asLoop = (e) => {
    const leg = legOf.get(e.legId || e.key);
    const lc = loopColor(leg), lp = loopOf(leg);
    if (!lc) return e;
    const label = e.label && !/· loop \d/.test(e.label)
      ? `${e.label} · loop ${lp.n} ${lp.half === 'back' ? 'home' : 'out'}` : e.label;
    return { ...e, color: lc, label };
  };
  const unifiedLoops = unified.map((e) => (e.type === 'troll' ? asLoop(e) : e));

  const cardDefs = unifiedLoops.filter((e) => e.type === 'troll')
    .map((e) => ({ ...e, longDesc: e.longDesc || e.why || '' }));
  const cardFor = new Map(cardDefs.map((c) => [c.legId || c.key, c]));

  window._smartPlanCastRods = Array.isArray(p.castRods) ? p.castRods : [];
  window._smartPlanRationale = p.rationale || '';
  window._groqPlanTimeline = null;
  renderSmartPlanUI({
    routeRods: p.routeRods || {}, routeSpeeds: p.routeSpeeds || {},
    speedMph: cardDefs[0] ? cardDefs[0].speedMph : 2.0,
    stopCandidates: Array.isArray(p.castingStops) ? p.castingStops : [],
    scoutReport: p.rationale || '',
    solunar: (p.meta && p.meta.solunar) || '',
    cardDefs, unified: unifiedLoops,
    rodsSource: p,
  });

  // THE LINES AND THE MARKS, owned the way materialisePlan() owns them: flagged as the plan's, so
  // the next plan built replaces them, and nothing the user loaded is touched. Set AFTER the
  // renderer, which writes its own CAST: waypoints -- the saved list is the plan's, and the plan is
  // the last writer, exactly as on the build path.
  if (!state.DATA) state.DATA = { waypoints: [], tracks: [] };
  const tracks = ((p.gpx && p.gpx.trackList) || [])
    .filter((t) => Array.isArray(t.pts) && t.pts.length > 1)
    .map((t) => {
      const legId = String(t.name || '').split('·')[0].trim();
      // ONE TROLL IS ONE TRACK, "Troll" or "Troll 2" (plan-tracks.js): its card is the troll's first
      const trollCards = cardDefs.filter((x) => Array.isArray(x.trollLegIds));
      const tm = /^Troll(?: (\d+))?$/.exec(legId);
      const c = cardFor.get(legId) || (tm ? trollCards[(Number(tm[1]) || 1) - 1] : null);
      // ANOTHER OPTION OF A DAY LAID AS OPTIONS: no card, so its colour and number from the plan's list.
      const op = !c && p.plan ? optionOfTrack(t.name, p.plan.options) : null;
      if (op) {
        return { name: t.name, pts: t.pts, scoutRoute: true, smartPlan: true, legId,
                 option: op.n, like: !op.own, color: optionColor(op) };
      }
      // the laps a troll's track draws, from the file or its card (a file saved before 12/3 has them on the card only)
      const trollLegIds = Array.isArray(t.trollLegIds) && t.trollLegIds.length ? t.trollLegIds
        : tm && c && Array.isArray(c.trollLegIds) ? c.trollLegIds : null;
      return { name: t.name, pts: t.pts, scoutRoute: true, smartPlan: true, legId,
               ...(trollLegIds ? { trollLegIds: trollLegIds.slice() } : {}),
               color: c ? c.color : undefined, dashed: !!c && c.legType === 'transit',
               loopHome: (loopOf(legOf.get(legId)) || {}).half === 'back' };
    });
  // ONLY THE LAUNCH, THE CASTING STOPS AND THE OPTIONS' FLAGS COME BACK (12/30): what planWaypoints() writes now. A file
  // saved before then carries the charted structure and a pin per lure change, his "Clutter" (plan-tracks.js), and
  // reloading it would put them on the map and the unit again.
  const waypoints = ((p.gpx && p.gpx.waypointList) || [])
    .filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon)
      && (w.castingStop || w.sym === 'Boat Ramp' || w.sym === OPTION_SYMBOL))
    .map((w) => ({ ...w, scoutWaypoint: true }));
  if (tracks.length) {
    state.DATA.tracks = [...(state.DATA.tracks || []).filter((t) => !t.scoutRoute && !t.smartPlan),
                         ...tracks];
  }
  if (waypoints.length) {
    state.DATA.waypoints = [...(state.DATA.waypoints || []).filter((w) => !w.scoutWaypoint
                              && !w.castingStop && !w.chartMark), ...waypoints];
  }
  // A FILE SAVED BEFORE 2026-11-28 CARRIES ITS CUE LINES (`routeList`), the routes he made boundaries from. They are
  // not put back: Ryan, 11/28, "make sure the boundary files and routes that could build them go away as well". Any
  // left from the last plan go too.
  state.DATA.routes = (state.DATA.routes || []).filter((r) => !r.smartPlan);

  // The plan block and the exchange, as the build path leaves them, so a Save of this restored
  // plan writes the same `plan` and `model` blocks back out. collectPlan() matches the result to
  // the plan by identity, which is why both point at the one object.
  const m = p.model || null;
  // THE PLAN THE STEERING BOX FOLLOWS, not only the plan block: each leg's line, its stops, each lap's ring and the
  // day's timeline, read back from the file (boxPlanFromSaved()), so a loaded day can be sent to the box and its
  // popups come up. A file with no line for any leg keeps the block as it is. Kept on the phone too (kept-day.js).
  const box = boxPlanFromSaved(p);
  const planBack = box || p.plan;
  window._planV2 = planBack;
  keepPlan(planBack);
  // His own marks on this water, for the GPX Send the plan saves (1/1/27, marks-for-the-unit.js).
  import('./marks-for-the-unit.js').then((m) => m.readyMarksForTheUnitLater(planBack)).catch(() => {});
  window._planV2Result = {
    plan: planBack, request: (m && m.request) || null, response: (m && m.response) || null,
    exchange: (m && m.exchange) || null, problems: (m && Array.isArray(m.problems)) ? m.problems : [],
    timings: (m && m.timings) || null,
  };

  const out = document.getElementById('smartPlanUIContainer');
  if (out) {
    const issues = planIssuesHtml(p.plan, (m && m.problems) || []);
    const when = p.savedAt ? new Date(p.savedAt).toLocaleString() : '';
    out.insertAdjacentHTML('afterbegin',
      `<div class="muted" style="font-size:11px;margin-bottom:8px">Loaded from a saved plan`
      + `${when ? ` (saved ${esc(when)})` : ''}. Nothing was asked again. `
      + `<span id="savedPlanAlerts">Trip alerts: checking.</span></div>` + (issues || ''));
  }
  try { renderAll(); } catch (e) { console.warn('[plan-builder] map redraw failed:', e && e.message); }
  armSavedPlan(p);
  return true;
}

/**
 * THE TRIP ALERTS FOR A LOADED PLAN, armed the way the build path arms them.
 *
 * The same call smart-plan-v2-wiring.js makes after a build, with what the file holds: the plan
 * with its lines and stops put back, the ramp at the plan's own first point, the trip's date and
 * return time, and the solunar windows computed for that date and place -- arithmetic, the same
 * solunarFor() both build paths call. The forecast is not saved, so the hour-by-hour weather cues
 * a build carries are not here; the Worker's watch still polls the weather for the day itself.
 *
 * Imported when it is needed rather than at the top, because notifications.js wires itself to
 * `window` as it loads and the tests that import this file run without one.
 */
function armSavedPlan(p) {
  const say = (t) => { const el = document.getElementById('savedPlanAlerts'); if (el) el.textContent = t; };
  const a = alertsFromSaved(p);
  if (!a.plan) { say(`Trip alerts not armed: ${a.why}.`); return; }
  import('./notifications.js').then((n) => {
    const sol = solunarFor(a.date, a.launch.lat, a.launch.lon);
    const got = n.loadSessionFromPlan(a.plan, {
      worker: CF_WORKER_URL, launch: a.launch, date: a.date, solunar: sol,
      returnTime: a.returnTime, water: a.water, slug: a.slug,
    });
    say(n.isEnabled()
      ? `Trip alerts re-armed for ${a.date}: ${got.positionCues} on-the-water cue(s), the bite `
        + 'windows and the return time.'
      : 'Trip alerts are off on this device, so nothing was armed.');
  }).catch((e) => {
    console.warn('[plan-builder] trip alerts for the loaded plan failed:', e && e.message);
    say('Trip alerts could not be armed for the loaded plan.');
  });
}

/**
 * THE REPORT IS ONE PAGE (1/2/27): at the ramp, the day, the warnings that ask him to do something, and a short why. See
 * plan-one-page.js for his words and for what went. Preview, Print and the saved HTML all draw it.
 */
export async function buildPlanPreviewHtml(p){
  // THE BITE WINDOWS FOR THE ALERTS, as Preview has always left them: notifications.js reads window._trollmapSolunar when
  // the bell is turned on (loadSessionFromSmartPlan()), and trollmapLoadSolunarNotifications() arms them if it is on.
  const lake = (p.meta && (p.meta.waterbodyLabel || p.meta.lake)) || '';
  const lakeEntry = lakeDbEntryFor(lake) || lakeDbEntryFor(lake.split(',')[0].trim());
  if (lakeEntry && p.meta && p.meta.date && typeof window !== 'undefined') {
    const sol = solunarFor(p.meta.date, lakeEntry.center[0], lakeEntry.center[1]);
    window._trollmapSolunar = { major1: sol.major1, major2: sol.major2, minor1: sol.minor1, minor2: sol.minor2 };
    if (window.trollmapLoadSolunarNotifications) window.trollmapLoadSolunarNotifications(sol);
  }
  return planOnePageHtml(p, esc);
}


export function renderPlanStats(){
  document.getElementById('planWpts').textContent=state.DATA.waypoints.length;
  document.getElementById('planTrks').textContent=state.DATA.tracks.length;
  const pts=state.DATA.tracks.reduce((a,t)=>a+t.pts.length,0);
  document.getElementById('planPts').textContent=pts;
  let dist=0;
  state.DATA.tracks.forEach(t=>{ 
    for(let i=1;i<t.pts.length;i++) dist+=distFt(t.pts[i-1],t.pts[i]); 
  });
  document.getElementById('planDist').textContent=(dist/6076.12).toFixed(2);
  const groups={};
  state.DATA.waypoints.forEach(w=>{ 
    const k=(w.name||'').replace(/\d.*$/,'').trim()||'(other)'; 
    groups[k]=(groups[k]||0)+1; 
  });
  const el=document.getElementById('planGroups');
  if(el) el.innerHTML=Object.keys(groups).sort().map(k=>`<span class="pill">${esc(k)}: ${groups[k]}</span>`).join(' ') || '<span class="muted">No groups</span>';
}

/* Plan UI wiring lives in plan-tab-wiring.js, which says so in its own header: "Replaces the
   old 3-tab (Builder / Preview / Library) wiring in plan-builder.js". The replacement landed
   and the original did not leave, so BOTH bound the same buttons. The old one toggled
   #plan-builder hidden unless the tab was called `builder`, and the first tab is called
   `plan` -- so every click on Smart Plan hid the Smart Plan panel, and the only reason the
   tab worked is that plan-tab-wiring.js is imported second and un-hid it on the same click.
   The old backToBuilderBtn handler queried `[data-plansub="builder"]`, which has matched
   nothing since the rebuild, and called .click() on it with no `?.` -- a TypeError on every
   press of a button that appeared to work, because a throw in one listener does not stop the
   others. Deleted 2026-08-30. One owner. */


/* ---------- Plan tab lake/ramp dropdowns (lakes + rivers merged) ---------- */

/**
 * `slug` ADDED 2026-08-14, AND IT IS WHAT STOPS THESE BEING LISTED TWICE.
 *
 * These six entries predate the registry serving rivers. They are not chartpacks -- selecting
 * one switches the tab into river mode, filling gauge, flow, rise, surge ETA and schedule, and
 * carrying a parent lake for level data plus ramps annotated by hand ("Lugoff, just below dam").
 * None of that exists anywhere else. (William Dennis also carried "temporarily closed" by hand.
 * It came off 2026-10-01: a plan now asks Google whether its launch is open -- launch-status.js.)
 *
 * Then the live DNR ramps reached the planner filter (e098c9d) and the registry rows for the
 * SAME water started passing it, because they finally had ramps. Ryan, 2026-08-14: "planning one
 * has the hard coded rivers still in it so they are actually in there twice." Two entries per
 * river, same name, one with gauges and no contours and one with contours and no gauges.
 *
 * His call was to MERGE rather than pick a winner, which is right -- they are complementary, not
 * redundant. So the river entry now names its registry slug, the picker drops the registry row
 * that a river entry already claims, and the pack resolves through resolveR2Key(). One
 * entry, tailwater conditions AND trolling lanes.
 *
 * THE COOPER IS ONE WATER, DAM TO HARBOUR, AND HAS BEEN SINCE 2026-08-17. Ryan: *"the tailrace
 * canal is just the upper portion of the cooper from the dam to whatever line someone has drawn"*
 * and *"just use the cooper polygon for the whole system"*. merge_duplicate_waters.py folded
 * `tail_race_canal` and `wadboo_creek` into `cooper_river` that day. This row kept the retired
 * slug until 2026-10-01, so getPlanRiverDef() never matched the Cooper the picker offers, and its
 * curated ramps, map centre and river panel never attached. 3DHP agrees there is no line to draw:
 * one river-area polygon from the dam to the harbour, and its names leave 2.6 km unnamed between
 * where "Tailrace Canal" ends (33.2154) and "West Branch Cooper River" begins at Wadboo Creek.
 */
// The key->slug mapping now exists in two files: here, where the picker and the curated ramps
// are, and js/data/lake-keys.js, where every resolver already is. Two copies of a mapping that
// nothing compares is how the first one rots, so a test reads this table OUT OF THE SOURCE and
// asserts the resolver agrees on every row -- source rather than an import, because this module
// touches `document` at load and a DOM stub to read six rows is a worse trade than a regex.
const PLAN_RIVERS = [
  { key:'wateree', slug:'wateree_river', label:'Wateree River', worker:'wateree', center:[34.24,-80.65,11], lakeKey:'Lake Wateree', ramps:[
    {name:'Lugoff (just below dam)', lat:34.33346, lon:-80.69973},
    {name:'Highway 1 (Camden / USGS gauge)', lat:34.24486, lon:-80.65403},
    {name:'WT Billy Tolar (mid-river)', lat:33.94721, lon:-80.62891},
  ]},
  { key:'congaree', slug:'congaree_river', label:'Congaree River', worker:'congaree', center:[33.99,-81.05,11], ramps:[
    {name:'Barney Jordan (Columbia)', lat:33.96490, lon:-81.03570},
    {name:'Thomas H Newman (Columbia)', lat:33.94915, lon:-81.02951},
    {name:'Bates Bridge (near Wateree confluence)', lat:33.75342, lon:-80.64513},
  ]},
  { key:'saluda', slug:'saluda_river_lower_saluda', label:'Lower Saluda River (cold tailwater)', worker:'saluda', center:[34.02,-81.19,12], lakeKey:'Lake Murray', ramps:[
    {name:'Hope Ferry', lat:34.04600, lon:-81.19128},
    {name:'Saluda Shoals Park', lat:34.04679, lon:-81.19058},
    {name:'Saluda Shoals Lower Boat Ramp', lat:34.04333, lon:-81.16340},
  ]},
  { key:'broad', slug:'broad_river_2', label:'Broad River', worker:'broad', center:[34.59,-81.42,11], ramps:[
    {name:'Pick Hill Access', lat:35.04108, lon:-81.49538},
    {name:'99 Island', lat:35.02678, lon:-81.48986},
    {name:"Dalton's Landing", lat:34.93595, lon:-81.47303},
    {name:'Woods Ferry Recreation Area', lat:34.70321, lon:-81.45383},
    {name:'Sandy & Broad River', lat:34.57281, lon:-81.42221},
    {name:'Shelton Ferry', lat:34.48854, lon:-81.42429},
  ]},
  { key:'santee', slug:'santee_river', label:'Santee River', worker:'santee', center:[33.42,-80.01,11], lakeKey:'Lake Marion', ramps:[
    {name:'Wilsons (near Marion dam)', lat:33.44829, lon:-80.15833},
    {name:'Highway 52', lat:33.49487, lon:-79.96049},
    {name:'Arrowhead Landing', lat:33.40441, lon:-79.86331},
    {name:'Lenuds', lat:33.30431, lon:-79.67896},
    {name:'McConnels', lat:33.24514, lon:-79.52085},
  ]},
  { key:'cooper', slug:'cooper_river', label:'Cooper River (Pinopolis tailrace → Charleston Harbor)', worker:'cooper', center:[33.04,-79.95,11], lakeKey:'Lake Moultrie', fishingSystem:'Cooper River system (Pinopolis tailrace → Charleston Harbor)', ramps:[
    {name:'William Dennis (Pinopolis tailrace)', lat:33.21311, lon:-79.97347},
    {name:'Rembert C Dennis (Wadboo Creek)', lat:33.19601, lon:-79.95324},
    {name:'Huger Park (upper Cooper)', lat:33.13111, lon:-79.81111},
    {name:'John R Bettis (Goose Creek)', lat:32.93278, lon:-80.02266},
    {name:'Bushy Park - Fresh Water (Back River)', lat:32.96781, lon:-79.93751},
    {name:'Bushy Park - Salt Water (Cooper)', lat:32.96708, lon:-79.93709},
    {name:"R. M. Hendrick's / Virginia Av. Park (Charleston harbor)", lat:32.89113, lon:-79.97103},
  ]},
];
window.PLAN_RIVERS = PLAN_RIVERS;
export function isPlanRiverValue(v){ return String(v||'').startsWith('river:'); }

/**
 * Picker value -> R2 key, for the three places that ask what pack the selection means.
 *
 * `resolveR2Key('river:wateree')` is null -- it has never seen that shape -- so every river
 * selection resolved to no pack at all. That was invisible while rivers had no packs; now they
 * do, and it is the difference between the merged entry loading contours and not.
 */
/**
 * IS THE SELECTED WATER A RIVER -- all 90 of them, not the 6 with a hardcoded entry.
 *
 * Ryan, 2026-08-14: "all rivers should show gauges not just those 5 what is the point of having
 * them" and "river mode should be for all rivers".
 *
 * `isPlanRiverValue` answers a narrower question than its name suggests: it tests for the
 * `river:` VALUE PREFIX, which only the six PLAN_RIVERS entries carry. Every other river in the
 * registry -- Great Pee Dee, Edisto, Lynches, the Catawba, 84 more -- selected as an ordinary
 * lake and got the pool-level fields and no river panel, which is wrong about all of them.
 *
 * It stays as it is, because `getPlanRiverDef()` depends on that prefix meaning exactly what it
 * says. This is the separate question, asked of the registry, and it drives the MODE.
 *
 * THE PANEL WILL BE EMPTY FOR MOST OF THEM UNTIL THE BINDER RUNS, and that is the honest state
 * rather than a reason to keep hiding it: 90 river rows, ZERO with a usgs/duke/dominion
 * binding, and water_bindings.json holds two lakes from 2026-08-06. An empty gauge box on the
 * Edisto is a visible missing binding; the pool-level box was a wrong one.
 */
export function isRiverWater(v){
  if (isPlanRiverValue(v)) return true;
  const rec = registryRecordFor(v || '');
  return !!rec && rec.featureType === 'river';
}

// planWaterKey() STOOD HERE and it is gone, 2026-09-15. It translated `river:<key>` to a slug and
// fell through to resolveR2Key() for everything else -- and resolveR2Key() now understands the
// prefix itself, so this was a second resolver answering the identical question for four callers
// while twenty others asked the wrong one and got null. See RIVER_VALUE_ALIASES in
// js/data/lake-keys.js for what moved and why it moved there rather than being wired into the
// four places that already had it.
/**
 * The curated-ramp entry for a water, or undefined.
 *
 * MATCHES ON THE SLUG FIRST, because the picker no longer emits `river:<key>` -- it emits the
 * registry name like every other water, so the thing arriving here is "Congaree River (to SC-601)
 * (Richland Co, SC)" and not "river:congaree". resolveR2Key() turns either into the slug.
 *
 * The key and worker matches stay for a value stored before 2026-09-15, and because
 * PLAN_RIVERS[].worker is what the river gauge panel asks the Worker for.
 */
export function getPlanRiverDef(v){
  const slug = resolveR2Key(v || '');
  if (slug) { const bySlug = PLAN_RIVERS.find(r => r.slug === slug); if (bySlug) return bySlug; }
  const key = String(v||'').replace(/^river:/,'');
  return PLAN_RIVERS.find(r=>r.key===key||r.worker===key);
}
// isDukePlanLakeName() and getPlanLakeLevelUnit() were here. They were the FOURTH copy of the
// nine-name Duke list in this codebase, matched with `clean.includes(k)||k.includes(clean)` --
// so "mountain island" also claimed anything containing it -- and what they decided was the
// UNIT the whole plan rendered in. Levels are feet on every lake now, from /conditions.
function getPlanRiverRamps(def){
  if(!def) return [];
  if(def.fishingSystem && typeof window.getFishingRamps === 'function'){
    const overlay = window.getFishingRamps(def.fishingSystem);
    if(overlay && overlay.length){
      return overlay.map(r=>({
        name: r.note ? `${r.name} (${r._annotation || r._scdnrKey || ''}) ${r.note}`
             : r._annotation ? `${r.name} (${r._annotation})`
             : r._scdnrKey ? `${r.name} (${r._scdnrKey})`
             : r.name,
        lat:r.lat, lon:r.lon
      }));
    }
  }
  return def.ramps || [];
}
function getSelectedPlanRiverRamp(){
  const def = getPlanRiverDef(document.getElementById('planLake')?.value);
  const name = document.getElementById('planRamp')?.value;
  if(!def || !name) return null;
  return getPlanRiverRamps(def).find(r => r.name === name)
      || getPlanRiverRamps(def).find(r => r.name.toLowerCase().includes(String(name||'').toLowerCase()) || String(name||'').toLowerCase().includes(r.name.toLowerCase().split(' (')[0]))
      || null;
}
function setLakeOnlyFieldsVisible(show){
  ['planFullPool','planPoolLevel'].forEach(id=>{
    const el=document.getElementById(id);
    // Only hide the parent if it's a visible container, not the whole inputs card
    if(el && el.parentElement && el.type !== 'hidden') el.parentElement.style.display = show ? '' : 'none';
  });
  const box=document.getElementById('utilityAssessmentBox');
  if(box && !show) box.style.display='none';
  const riverBox=document.getElementById('planRiverFields');
  if(riverBox) riverBox.style.display = show ? 'none' : 'block';
  const title=document.querySelector('#conditionsCard h4');
  if(title) title.innerHTML = show ? '🌊 Live Water Conditions &amp; Pool Elevation' : '🌊 Live River Conditions, Dam Schedule &amp; Kayak Safety';
  const btn=document.getElementById('syncDukeBtn');
  if(btn) btn.textContent = show ? '⚡ Live Utility Sync' : '⚡ Live River Sync';
}
export async function populatePlanLakeDropdown(){
  const sel = document.getElementById('planLake');
  if(!sel) return;
  const current = sel.value;
  sel.innerHTML = '<option value="">— choose lake or river —</option>';
  // THE THREE WAYS THIS USED TO GET ITS NAMES are gone with the groups they fed:
  // getUniversalLakeNamesAsync, getUniversalLakeNames and lakeNamesForPicker, tried in turn. The
  // first of those AWAITED the worker fetch, and that await is the only reason the picker was ever
  // populated at boot.
  //
  // I removed it and wrote "this is called after loadAccessIndex() has resolved" in its place.
  // That was an assumption and it was wrong: main.js calls this from boot without awaiting it, so
  // the index was still empty and the log read
  //
  //     [plan] picker offers 1 water(s)
  //
  // printed BEFORE access-index's own "registry contributed 163 lakes" line, which is the proof.
  // The map picker never had this problem because populateLakeSelect() awaits loadAccessIndex()
  // and always did.
  //
  // So the index is awaited here and PASSED IN, rather than bucketWaters reaching for whatever
  // happens to be loaded when it runs. A function that silently returns one row instead of 261
  // when it is called a moment too early is a function with an invisible precondition.
  const idx = await loadAccessIndex();

  // THIS DROPDOWN HAD NO FILTER OF ANY KIND ON IT.
  //
  // `#lakeSelect` on the map toolbar has had state, size, has-ramp and well-charted controls for
  // weeks. `#planLake` — the one you build a day from — took every name the access index returned,
  // 1,196 of them, including the 424 that carry no registry record at all because they arrive
  // live from the DNR ramp feeds. Ryan, 2026-08-11: "i dont think the DNR feeds are going through
  // your filter... then once you fix that in all 3 places i will probably be happy."
  //
  // The planner preset is stricter than the map's on purpose: you cannot plan a trolling day on
  // water with no contours and nowhere to launch, and every such name here is a dead end you have
  // to click to discover. KEEP_ALWAYS still runs first inside the predicate.
  //
  // ── AND IT NOW BUILDS THE SAME GROUPS THE MAP DOES ────────────────────────────────────────
  //
  // Ryan, 2026-09-15: "the plan picker does not mirror the map picker here for rivers... there are
  // a lot less rivers in the plan tab than the map tab", and then: "i want the exact same 355
  // bodies of water to be possible in the picker but filtered as appropriate."
  //
  // They were the same waters all along. What differed was the grouping: this built one "Lakes"
  // group holding every inland name, plus a hardcoded six-row "Rivers / Tailwaters" group. So the
  // OTHER 52 river rows in the registry -- Edisto, Cooper, Catawba, Black River, Great Pee Dee --
  // sat under "Lakes", because nothing here asked the registry what they were. The map has asked
  // since it was rebuilt: `typeOf()` returns `rec.featureType` when there is a record.
  //
  // bucketWaters() is that map builder, extracted. The predicate is the only thing this varies.
  //
  // THE `river:` VALUE SCHEME IS GONE WITH IT. Those six entries existed to mark a water as a
  // river without asking the registry; once the registry is asked, the prefix has no job. It was
  // also the cause of "No chartpack for river:congaree" -- see RIVER_VALUE_ALIASES in
  // js/data/lake-keys.js, which still resolves it so a session saved before tonight still opens.
  //
  // PLAN_RIVERS stays for its CURATED RAMPS -- three named launches on the Wateree that no feed
  // lists -- and stops being a source of picker rows. getPlanRiverDef() matches on slug now, so
  // those ramps attach to the registry row the picker offers.
  const plannable = makePredicate('planner', null);
  const buckets = bucketWaters((rec, lakeName) => plannable(rec, lakeName), { index: idx });
  let offered = 0;
  for (const stateCode of STATE_ORDER) {
    for (const [type, typeLabel] of TYPE_ORDER) {
      const names = buckets.get(`${stateCode}|${type}`);
      if (!names?.length) continue;
      const grp = document.createElement('optgroup');
      grp.label = `${stateCode} — ${typeLabel} (${names.length})`;
      for (const name of sortForDisplay(names)) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = pickerLabel(name);
        grp.appendChild(opt);
      }
      sel.appendChild(grp);
      offered += names.length;
    }
  }
  console.info('[plan] picker offers %d water(s) — the registry\'s own list, filtered by the '
             + 'planner preset', offered);

  // THE COASTAL APPENDER STOOD HERE and is gone, 2026-09-15. It read the generated catalog on the
  // stated grounds that "the worker access index only indexes inland DNR boat ramps and has no
  // coastal coverage" -- true when written, untrue since lake_index.json gained all 13 `coast_`
  // rows, which carry 14 to 72 ramps each. bucketWaters() emits them under their own state
  // alongside its lakes and rivers, and emits each one ONCE. The map removed the same duplicate
  // source after Ryan reported the zones appearing twice on 2026-08-23.

  if(current) sel.value = current;
  setLakeOnlyFieldsVisible(!isRiverWater(sel.value));
}

// ── EVERY LANDING THAT REACHES THIS WATER, AND HOW FAR IT IS BY WATER ────────────────────
//
// `launches.json` in the pack, from build_ramp_reach.py: the charted water walked outward from
// the river's own centreline, so each landing carries the distance a boat travels rather than
// the one a crow flies. On the Congaree that is Pack's Landing at 1,801 m of water against
// 2,367 straight -- SHORTER, because the route follows the canal along the railroad instead of
// cutting the swamp. Ryan fishes that canal on the way in and nothing in the app could see it:
// the ramp binding is name-first, so a landing SCDNR files under "Lake Marion" never reached
// the Congaree however close it sat.
//
// ANNOTATED, NOT FILTERED, which is Ryan's call: *"If you can have these ramps be both river
// and lake I do not see the downside"*, and then annotate over filter. So there is no cutoff
// anywhere in here -- the list carries the distance and the choice gets made in the boat. The
// only bound is the search window build_ramp_reach uses, and on the Congaree that window ends
// inside a hole the data already had: nothing sits between 3,073 m and 6,044 m.
// The loader, the label and the position match all live in js/data/launch-reach.js, because the
// map tab fills its own dropdown from lake-ramp-select.js and the first cut of this put the
// reach list in only one of the two. Ryan: *"Just to confirm they show on both the plan and map
// tabs?"* -- they did not. One module both import cannot drift the way two copies would.
function launchReachFor(waterbodyName){
  return launchReach(waterbodyName, (_got, name) => {
    // Only redraw if the user is still on this water. Filling a dropdown for a water they have
    // already left is how a select ends up holding a value from somewhere else.
    const lakeSel = document.getElementById('planLake');
    if (lakeSel && lakeSel.value === name) populatePlanRampDropdown(name);
  });
}

export function populatePlanRampDropdown(waterbodyName){
  const sel = document.getElementById('planRamp');
  if(!sel) return;
  const current = sel.value;
  sel.innerHTML = '<option value="">— select ramp / launch —</option>';
  // THE LANDINGS THAT REACH THIS WATER, APPENDED TO WHICHEVER LIST CAME FIRST.
  //
  // This used to live inside the curated branch alone, so the Plan tab offered the reach
  // landings on six hand-written rivers and on nothing else -- 51 rivers and every lake got
  // none, while the map tab, which appends in one place for everything, had them everywhere.
  // Ryan saw it from the outside and named the cause: *"it did not hit the plan tab at all...
  // i think this goes back to the 6 rivers that were hard coded way back when"*. He was right.
  // Measured before the fix: Great Pee Dee held 32 reachable landings in the cache and showed
  // 0 of them; Saluda showed 0; the Congaree, curated, showed 15.
  //
  // One function called from both branches, so a third branch cannot quietly be the one
  // without it. `placed` is whatever that branch already put in the list, and it is pushed to
  // as we go because a second feed's copy of one landing is not a second row.
  // FETCHED ONCE, READ TWICE -- to APPEND the landings that reach this water, and to LABEL the
  // rows that were already here. Both are the same question and it is asked of one list: 73 of
  // the 211 semi-private landings across the 355 packs ALSO arrive down the live state feed, so
  // they are already in `kept` by the time the append runs and the append skips them. A marker
  // that rode only on the appended rows would leave Raysville Marina, Sinclair Marina and
  // Nottely Marina reading like state ramps.
  const reach = launchReachFor(waterbodyName);
  // ONE LABELLER FOR EVERY OPTION IN THIS SELECT -- the hand-written six, the merged access
  // index and the reach list. The value is untouched: `#planRamp` is restored from a saved plan
  // by assigning that exact string back, and a `<select>` handed a value none of its options
  // hold silently goes blank. That is the 2026-09-17 failure, and it is why the note goes on the
  // TEXT and the value stays what it always was.
  // AND HOW MUCH OF THE WAY OUT IS UNDER HIS MOTOR, on the text for the same reason -- see
  // shallowAt() in launch-reach.js.
  const optText = (value, lat, lon) => {
    const notes = [listingAt(reach, Number(lat), Number(lon)),
                   shallowAt(reach, Number(lat), Number(lon))].filter(Boolean);
    return notes.length ? `${value} · ${notes.join(' · ')}` : value;
  };
  const appendReach = (placed) => {
    reach.forEach((r) => {
      if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) return;
      // Same spot as one already listed? samePlace() is the one copy of that question.
      if (placed.some((p) => samePlace(p, r))) return;
      const opt = document.createElement('option');
      opt.value = reachLabel(r); opt.textContent = optText(opt.value, r.lat, r.lon);
      opt.dataset.lat = r.lat; opt.dataset.lon = r.lon;
      if (Number.isFinite(r.water_m)) opt.dataset.waterM = r.water_m;
      sel.appendChild(opt);
      placed.push(r);
    });
  };
  // THE CURATED LIST, WHERE THERE IS ONE -- a different question from "is this a river". Six
  // waters carry hand-placed launches no feed lists (three on the Wateree); the other 52 river
  // rows fall through to the access index below, same as every lake.
  const curated = getPlanRiverDef(waterbodyName);
  if(curated){
    getPlanRiverRamps(curated).forEach(r=>{
      const opt=document.createElement('option');
      opt.value=r.name; opt.textContent=optText(r.name, r.lat, r.lon);
      // THE COORDS RIDE ON THE OPTION HERE TOO, for the reason spelled out on the access-index
      // branch below -- and this branch not doing it cost a whole river plan on 2026-09-17.
      // These six curated rivers carry HAND-WRITTEN launch names; the map's own ramp dropdown
      // carries the live DNR feed's spellings. `onRampChange()` in lake-ramp-select.js assigned
      // the feed's name straight into this select, no option matched it, and a `<select>` whose
      // value is set to a string it does not hold SILENTLY BECOMES "" -- so picking a ramp on the
      // map left the Plan tab blank on exactly these six waters and nowhere else.
      if (Number.isFinite(r.lat)) opt.dataset.lat = r.lat;
      if (Number.isFinite(r.lon)) opt.dataset.lon = r.lon;
      sel.appendChild(opt);
    });
    // AND THEN THE ONES THAT REACH IT. The curated six are hand-written and stop at three or
    // four launches apiece; the Congaree's three did not include Low Falls, 254 m of water
    // away, because SCDNR files it under Lake Marion. Appended rather than merged into the
    // list above so the hand-placed names stay first and keep their exact spelling -- 2026-09-17
    // cost a whole river plan to a select being handed a name no option held.
    appendReach(getPlanRiverRamps(curated)
      .filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon)));
    if(current) sel.value = current;
    return;
  }
  // THE ACCESS INDEX IS FOR EVERY WATER, NOT JUST COASTAL ONES.
  //
  // This branch used to be gated on `isCoastalKey`, so a lake fell through to
  // `lakeDbEntryFor(...).ramps` -- and that getter is `r.ramps?.curated || r.ramps?.natl || []`,
  // a first-match chain that never reaches `osm` at all and, on any lake carrying a curated
  // list, never reaches `natl` either. Measured against the shipped index on 2026-08-12: the
  // 38 lakes with a curated list showed 97 launches here while hiding 456 `natl` and 381 `osm`.
  // Lake Sidney Lanier offered TWO ramps out of 106. Thurmond four out of 73.
  //
  // Meanwhile `access-index.js` already merges the live Worker `/ramps` feed -- SCDNR, NCWRC,
  // GA WRD and TWRA, ~2,040 state-agency launches -- with `natl`, `osm` and the registry into
  // one `byLake` map, and `lake-ramp-select.js` and `smart-plan-v2-wiring.js` have both been
  // reading it that way all along. This was one module on the narrow path while three were on
  // the wide one; it is not new machinery, it is the same call the branch above already makes.
  //
  // Order of preference, unchanged in spirit: the loaded index first, then whatever static list
  // the water has, so a picker opened before the index finishes loading still offers something.
  const coastalKey = resolveR2Key(waterbodyName || '');
  const isCoastal = isCoastalKey(coastalKey);
  let accessPoints = [];
  if (waterbodyName && window.getLoadedAccessIndex) {
    const idx = window.getLoadedAccessIndex();
    // THE SAME TWO GATES THE MAP TAB'S DROPDOWN APPLIES, and they are here because this select
    // is filled by a different function and that is exactly how the two drifted apart before.
    //
    //   launch !== false  -- /bank-pier reads through the access index from 2026-09-22 so the map
    //                        can draw one pin per landing instead of three. Ryan's ruling stands:
    //                        "a bank/pier point is not a launch".
    //   offMainAt         -- an agency row on water this one cannot reach. SCDNR files Debutary
    //                        under Lake Wateree and it is across the Cedar Creek dam.
    accessPoints = (idx?.byLake?.get(waterbodyName) || [])
      .filter((p) => p.launch !== false)
      .filter((p) => !offMainAt(waterbodyName, Number(p.lat), Number(p.lon)));
  }

  if (!accessPoints.length) {
    // Fallbacks, only until the index is loaded: the coastal zone's own list, or the registry
    // record. `lakeDbEntryFor` stays the lake fallback so a cold picker is never empty.
    if (isCoastal) {
      const zone = COASTAL_ZONES[coastalKey];
      accessPoints = Object.entries((zone && zone.ramps) || {})
        .map(([name, coords]) => ({ name, lat: coords[0], lon: coords[1] }));
    } else {
      const wbEntry = waterbodyName ? lakeDbEntryFor(waterbodyName) : null;
      accessPoints = Object.entries((wbEntry && wbEntry.ramps) || {})
        .map(([name, coords]) => ({ name, lat: coords[0], lon: coords[1] }));
    }
  }

  // FOUR SOURCES MERGED MEANS THE SAME RAMP ARRIVES MORE THAN ONCE. The state agency, the
  // national layer and OSM all name Dreher Island; a dropdown that lists it three times is
  // worse than one that lists it once. Collapse on the name, and on position within ~60 m for
  // the case where two agencies spell it differently -- keeping the FIRST, because
  // access-index.js already adds the registry and live-feed points in preference order.
  const seenName = new Set();
  const kept = [];
  for (const p of accessPoints) {
    const nm = String((p && p.name) || '').trim();
    if (!nm) continue;
    const key = nm.toLowerCase();
    if (seenName.has(key)) continue;
    if (Number.isFinite(p.lat) && Number.isFinite(p.lon)
        && kept.some((q) => Number.isFinite(q.lat)
          && Math.hypot((p.lon - q.lon) * 111 * Math.cos(p.lat * Math.PI / 180),
                        (p.lat - q.lat) * 111) < 0.06)) {
      continue;
    }
    seenName.add(key);
    kept.push({ ...p, name: nm });
  }
  kept.sort((a, b) => a.name.localeCompare(b.name));

  kept.forEach((point) => {
    const opt = document.createElement('option');
    opt.value = point.name; opt.textContent = optText(point.name, point.lat, point.lon);
    // The coords ride ON THE OPTION. The change handler used to look the name back up in
    // `lakeDbEntryFor(...).ramps`, which only works while the names in the dropdown come from
    // that same object -- the moment a launch arrives from the live DNR feed the lookup misses
    // and the map does not move. dataset is how the coastal branch already carried them.
    if (Number.isFinite(point.lat)) opt.dataset.lat = point.lat;
    if (Number.isFinite(point.lon)) opt.dataset.lon = point.lon;
    sel.appendChild(opt);
  });
  appendReach(kept.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)));
  if(current) sel.value = current;
}

document.getElementById('planLake')?.addEventListener('change', e=>{
  const v=e.target.value;
  const isRiver=isRiverWater(v);
  const coastalKey=resolveR2Key(v);
  const isCoastal=isCoastalKey(coastalKey);
  setLakeOnlyFieldsVisible(!isRiver && !isCoastal);
  populatePlanRampDropdown(v);
  if(isRiver){
    ['planFullPool','planPoolLevel'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
    const def=getPlanRiverDef(v);
    if(def && state.MAP_OK) state.MAP.setView([def.center[0], def.center[1]], def.center[2]||11);
    if(window.syncPlanRiverData) window.syncPlanRiverData();
  } else if (isCoastal) {
    ['planFullPool','planPoolLevel'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
    ['planRiverSafety','planRiverFlow','planRiverGauge','planRiverTemp','planRiverRise','planRiverSurgeEta','planRiverSchedule','planRiverSummary'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
    const zone = COASTAL_ZONES[coastalKey];
    if (zone && state.MAP_OK) {
      landOnCoastalZone(state.MAP, zone);
    }
    // Auto-run lake intelligence and clarity forecast
    if(window.syncLakeIntelData) setTimeout(window.syncLakeIntelData, 500);
    if(window.syncClarityIntelData) setTimeout(window.syncClarityIntelData, 800);
  } else {
    ['planRiverSafety','planRiverFlow','planRiverGauge','planRiverTemp','planRiverRise','planRiverSurgeEta','planRiverSchedule','planRiverSummary'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
    // Was LAKE_DB[v] -- an exact-key hit against the 50 curated names, so selecting any of
    // the other ~380 shipped lakes left the map wherever it was. Registry lookup covers all
    // of them; center is derived from the registry geometry, so guard it rather than trust it.
    const lk = lakeDbEntryFor(v);
    if(lk && Number.isFinite(lk.center[0]) && Number.isFinite(lk.center[1]) && state.MAP_OK)
      state.MAP.setView([lk.center[0], lk.center[1]], lk.center[2]||11);
    // Trigger utility sync (Duke/USGS lake levels) when lake changes
    if(window.syncUtilityData) {
      setTimeout(window.syncUtilityData, 300);
    } else {
      setTimeout(()=>{ document.getElementById('syncDukeBtn')?.click(); }, 300);
    }
    // Auto-run lake intelligence and clarity forecast
    if(window.syncLakeIntelData) setTimeout(window.syncLakeIntelData, 500);
    if(window.syncClarityIntelData) setTimeout(window.syncClarityIntelData, 800);
  }
});

document.getElementById('planRamp')?.addEventListener('change', e=>{
  const waterbodyName = document.getElementById('planLake').value;
  const rampName = e.target.value;
  // Pairs with the curated branch in populatePlanRampDropdown: these options carry no dataset
  // coordinates, so they are followed through getSelectedPlanRiverRamp rather than the option.
  if(getPlanRiverDef(waterbodyName)){
    const ramp = getSelectedPlanRiverRamp();
    if(ramp && state.MAP_OK) focusRamp(state.MAP, ramp.lat, ramp.lon);
    if(window.syncPlanRiverData) window.syncPlanRiverData();
    return;
  }
  if(!waterbodyName || !rampName) return;
  // The selected option carries its own coordinates (see populatePlanRampDropdown). Read them
  // first: a launch from the live DNR feed is not in `lakeDbEntryFor(...).ramps` and never will
  // be, so a name lookup there silently fails to move the map. Keep the lookup as a fallback for
  // an option rendered before this change shipped.
  const optEl = e.target.selectedOptions && e.target.selectedOptions[0];
  const dLat = optEl ? Number(optEl.dataset.lat) : NaN;
  const dLon = optEl ? Number(optEl.dataset.lon) : NaN;
  const coords = (Number.isFinite(dLat) && Number.isFinite(dLon))
    ? [dLat, dLon]
    : lakeDbEntryFor(waterbodyName)?.ramps?.[rampName];
  if(coords && state.MAP_OK) state.MAP.setView(coords, 15);
});

/** "11:48 PM" in Eastern time, from an epoch -- Duke's times are Eastern and so is the reader. */
export function clockET(epochMs){
  if(!Number.isFinite(epochMs)) return '';
  return new Date(epochMs).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'});
}

window.syncPlanRiverData = async function syncPlanRiverData(){
  const sel = document.getElementById('planLake');
  const def = getPlanRiverDef(sel?.value);
  if(!def) return null;
  setLakeOnlyFieldsVisible(false);
  const statusEl = document.getElementById('utilitySyncStatus');
  const btn = document.getElementById('syncDukeBtn');
  const worker = workerBase();
  const ramp = getSelectedPlanRiverRamp();
  function put(id, val){ const el=document.getElementById(id); if(el) el.value = val == null ? '' : String(val); }
  try{
    if(statusEl){ statusEl.textContent='Syncing river…'; statusEl.style.color='var(--accent2)'; }
    if(btn){ btn.style.background='var(--accent)'; btn.style.color='#000'; }
    let url = `${worker}/river?river=${encodeURIComponent(def.worker)}`;
    if(ramp) url += `&lat=${encodeURIComponent(ramp.lat)}&lon=${encodeURIComponent(ramp.lon)}`;
    const res = await fetch(url);
    if(!res.ok) throw new Error(`Worker HTTP ${res.status}`);
    const d = await res.json();
    const primary = (d.gauges||[]).find(g=>g.primary) || (d.gauges||[])[0] || {};
    const assess = d.kayak_assessment || {};
    let effectiveStatus = assess.status || 'unknown';
    let tripWindowNote = '';
    // If the only river concern is a scheduled surge that arrives well after
    // the planned return time, display it as informational instead of forcing
    // the whole trip to CAUTION.
    try {
      const dateStr = document.getElementById('planDate')?.value;
      const retStr = document.getElementById('planReturnTime')?.value || '12:00';
      if(dateStr && d.user_location?.surge_arrival_epoch && effectiveStatus === 'caution'){
        const tripEnd = new Date(`${dateStr}T${retStr}:00`).getTime();
        const surgeEpoch = d.user_location.surge_arrival_epoch;
        const hasOnlySurgeCaution = (assess.reasons||[]).some(r=>/dam surge/i.test(r)) && !(assess.reasons||[]).some(r=>/RAPID RISE|DANGER zone|PUSHY|cold-water/i.test(r));
        if(hasOnlySurgeCaution && surgeEpoch > tripEnd + 60*60*1000){
          effectiveStatus = 'go';
          tripWindowNote = 'Scheduled surge is after planned return window; verify if trip runs late.';
        }
      }
    } catch (err) {
      // Dam-surge timing relative to the trip window. Failing here leaves the stricter
      // original status in place, which is the safe direction -- but say why it was not
      // relaxed rather than letting it look like the surge was never considered.
      console.warn('[plan-builder] surge-window check failed, keeping the stricter status:', err);
    }
    const status = effectiveStatus ? effectiveStatus.toUpperCase() : 'UNKNOWN';
    const icon = effectiveStatus==='no-go' ? '🛑 ' : effectiveStatus==='caution' ? '⚠️ ' : effectiveStatus==='go' ? '✅ ' : '';
    put('planRiverSafety', icon + status);
    put('planRiverFlow', primary.streamflow_cfs != null ? `${primary.streamflow_cfs} cfs` : '');
    put('planRiverGauge', primary.gage_height_ft != null ? `${primary.gage_height_ft} ft` : '');
    put('planRiverTemp', primary.water_temperature_F != null ? `${primary.water_temperature_F} °F` : '');
    put('planRiverRise', primary.rate_of_rise_ft_per_hr != null ? `${primary.rate_of_rise_ft_per_hr} ft/hr` : '');
    if(primary.water_temperature_F != null) put('planWaterTemp', primary.water_temperature_F);
    let surge = '';
    if(d.user_location?.surge_arrival_epoch){
      const mins=d.user_location.minutes_until_surge_at_user;
      const when=new Date(d.user_location.surge_arrival_epoch).toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',minute:'2-digit'});
      surge = `${when} ET (${mins>0?'in ':''}${Math.round(mins)} min, ${d.user_location.surge_severity_label} severity)`;
    } else if(d.dam_schedule?.next?.arrivalEpoch){
      const mins=Math.round((d.dam_schedule.next.arrivalEpoch-Date.now())/60000);
      const when=new Date(d.dam_schedule.next.arrivalEpoch).toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',minute:'2-digit'});
      surge = `${when} ET at ${d.dam_schedule.next.mileMarkerName} (${mins>0?'in ':''}${mins} min)`
            + (d.dam_schedule.next.recedesEpoch ? `, passed by ${clockET(d.dam_schedule.next.recedesEpoch)}` : '');
    }
    // PASSING NOW OUTRANKS WHAT IS DUE. Duke's recession time was parsed and read by nothing, so a
    // surge that had arrived vanished from this line for the hours it was passing -- the Worker
    // now sends `passing_now` and this says so, with when it will have passed.
    const passingNow=(d.dam_schedule?.passing_now||[])[0];
    if(passingNow){
      surge = `PASSING ${passingNow.mileMarkerName} NOW — passed by ${clockET(passingNow.recedesEpoch)} ET`
            + (surge ? `; next: ${surge}` : '');
    }
    put('planRiverSurgeEta', surge);
    const scheduleLines=[];
    if(d.dam_schedule?.type==='duke_flow_arrivals'){
      scheduleLines.push('Duke scheduled flow arrivals:');
      (d.dam_schedule.passing_now||[]).forEach(ev=>{
        scheduleLines.push(`• passing ${ev.mileMarkerName} now (${ev.damName}), passed by ${clockET(ev.recedesEpoch)} ET`);
      });
      (d.dam_schedule.upcoming||[]).slice(0,6).forEach(ev=>{
        const when=new Date(ev.arrivalEpoch).toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',minute:'2-digit'});
        scheduleLines.push(`• ${when} ET — ${ev.mileMarkerName} (${ev.damName})`
          + (ev.recedesEpoch ? `, passed by ${clockET(ev.recedesEpoch)}` : ''));
      });
    } else if(d.dam_schedule?.type==='dominion_color_status'){
      scheduleLines.push(`Dominion Lower Saluda color status: current ${d.dam_schedule.currentColor||'n/a'}, planned ${d.dam_schedule.plannedColor||'n/a'}`);
      if(d.dam_schedule.currentRange) scheduleLines.push(d.dam_schedule.currentRange);
    }
    if(d.user_location){
      scheduleLines.push(`Your selected launch: river mile ${d.user_location.river_mile_from_dam}, nearest ${d.user_location.nearestWaypoint}, surge severity ${d.user_location.surge_severity_label}.`);
      if(tripWindowNote) scheduleLines.push(`Trip-window note: ${tripWindowNote}`);
    } else if(ramp){
      scheduleLines.push(`Selected launch: ${ramp.name}. Worker did not return location-specific surge ETA; verify ramp coordinates / river centerline coverage.`);
    } else {
      scheduleLines.push('Pick a river ramp/launch to calculate location-specific surge ETA.');
    }
    if(assess.reasons?.length){
      scheduleLines.push('Kayak safety reasons:');
      assess.reasons.forEach(r=>scheduleLines.push(`• ${r}`));
    }
    const summary = `${def.label}${ramp?` @ ${ramp.name}`:''}\nStatus: ${icon}${status}\n${scheduleLines.join('\n')}`;
    put('planRiverSchedule', scheduleLines.join('\n'));
    put('planRiverSummary', summary);
    if(statusEl){ statusEl.textContent=`✓ River synced: ${status}`; statusEl.style.color=effectiveStatus==='no-go'?'var(--bad)':effectiveStatus==='caution'?'var(--warn)':'var(--accent2)'; }
    return d;
  } catch(err){
    console.warn('River sync failed', err);
    if(statusEl){ statusEl.textContent='River sync error'; statusEl.style.color='var(--bad)'; }
    put('planRiverSchedule', `River sync failed: ${err.message}`);
    return null;
  } finally {
    if(btn) setTimeout(()=>{ btn.style.background=''; btn.style.color=''; }, 1000);
  }
};


// Expose river helpers for cross-module use
window.isRiverWater = isRiverWater;
window.getPlanRiverDef = getPlanRiverDef;


// ── Button wiring (was in monolith, extracted here) ──────────────────────────

/**
 * A name for the plan, built from what the form already knows.
 *
 * ONE DERIVATION, TWO CALLERS -- the 🏷 Auto button and Save. Save used to refuse an unnamed plan
 * outright, which was survivable while the name field was visible and impossible once it was not.
 * Refusing is the wrong answer either way: the app knows the water, the ramp, the date and the
 * launch time, so it can name the thing itself and let the fisherman rename it if he cares.
 */
export function autoPlanName() {
  const lake = document.getElementById('planLake')?.value.split(',')[0] || 'Lake';
  const ramp = document.getElementById('planRamp')?.value.split(' ')[0] || '';
  const date = document.getElementById('planDate')?.value;
  const time = document.getElementById('planLaunchTime')?.value;
  const hour = time ? parseInt(time.split(':')[0]) : 6;
  const session = hour < 10 ? 'AM' : hour < 14 ? 'MID' : 'PM';
  const dateShort = date ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  return `${lake}${ramp ? ' – ' + ramp : ''} ${session} Troll${dateShort ? ' ' + dateShort : ''}`;
}

document.getElementById('autoNameBtn')?.addEventListener('click', () => {
  const el = document.getElementById('planName');
  if (el) el.value = autoPlanName();
});

// STRAIGHT TO A RENDERED PREVIEW, NOT TO THE PREVIEW SUBTAB.
//
// Ryan, 2026-08-09: "you wired in a different button the one next to the json html and that went
// straight to a preview instead of the preview tab... this morning or last night when you tied
// smartplan v2 into those buttons is when it started going back to the preview tab."
//
// The `#panel-plan .subtabs [data-plansub="preview"]` pane has been broken since SmartPlan first
// landed, and this button existed precisely to route around it. Pointing it back at that pane
// when v2 was wired in undid the workaround and handed him the blank tab again.
//
// So it opens the built document in its own window, the same HTML the export writes to disk.
// Nothing on the Plan tab is touched and the broken pane is not involved.
document.getElementById('buildPreviewBtn')?.addEventListener('click', async () => {
  const p = collectPlan();
  const w = window.open('', '_blank');
  if (w) w.document.write('<p style="font:14px system-ui;color:#888;padding:20px">Building preview…</p>');
  const inner = await buildPlanPreviewHtml(p);
  const doc = `<!DOCTYPE html><html><head><meta charset="utf-8">`
            + `<title>${p.meta?.name || 'Fishing Plan'}</title></head>`
            + `<body style="background:#f3f6f9;margin:0;padding:20px">${inner}</body></html>`;
  if (w) { w.document.open(); w.document.write(doc); w.document.close(); return; }
  // Popup blocked. Fall back to the in-page pane rather than losing the preview entirely, and
  // say which one happened so a blank tab is never the only signal.
  console.warn('[plan-builder] preview popup was blocked — falling back to the in-page pane');
  const previewEl = document.getElementById('planPreviewHtml');
  if (previewEl) previewEl.innerHTML = inner;
  document.querySelector('#panel-plan .subtabs button[data-plansub="preview"]')?.click();
});

document.getElementById('printPlanBtn')?.addEventListener('click', async () => {
  const p = collectPlan();
  const previewEl = document.getElementById('planPreviewHtml');
  if (previewEl) previewEl.innerHTML = '<p style="color:#888;padding:20px">⏳ Building preview…</p>';
  document.querySelector('#panel-plan .subtabs button[data-plansub="preview"]')?.click();
  if (previewEl) previewEl.innerHTML = await buildPlanPreviewHtml(p);
  setTimeout(() => window.print(), 400);
});

document.getElementById('importPlanFile')?.addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = async (ev) => {
    let p;
    try { p = JSON.parse(ev.target.result); } catch (err) { alert('Invalid JSON: ' + err.message); return; }
    loadPlanIntoForm(p);
    // AND AN IMPORTED PLAN IS KEPT. Ryan, 2026-09-27: "it doesn't show in saved plans" -- the
    // import only ever filled the form, so the next refresh lost it again. Saved the way the Save
    // button saves, and a second import of the same file replaces its own copy instead of
    // stacking a duplicate: the same name and the same `savedAt` is the same plan.
    let kept = false;
    if (dbIsReady()) {
      try {
        const all = await dbGetAll('plans');
        const same = all.find((x) => x && x.meta && p.meta && x.meta.name === p.meta.name
                                     && x.savedAt === p.savedAt);
        const rec = { ...p };
        if (same) rec.id = same.id; else delete rec.id;
        await dbPut('plans', rec);
        kept = true;
        refreshPlanLibrary();
        if (window.pushItemOnSave) window.pushItemOnSave('plan', planSyncKey(rec), rec);
      } catch (err) {
        console.error('[plan-builder] the imported plan could not be saved:', err);
      }
    }
    document.querySelector('#planSubtabs button[data-plansub="plan"]')?.click();
    alert(kept ? 'Plan imported and saved.' : 'Plan imported, but it could not be saved on this device.');
  };
  r.readAsText(f);
  e.target.value = '';
});

/**
 * The D1 sync key for a plan. ONE definition, because push and delete must agree.
 *
 * They did not. The save path used `p.meta.name.replace(...) || 'plan'`, so a name made only
 * of punctuation fell back to the literal 'plan'. The delete path used
 * `(p.meta?.name || p.name || String(id)).replace(...)` with no fallback, so the same plan
 * produced an EMPTY key -- and `/sync/item/plan/` does not match the worker's item route at
 * all. Two derivations of one identifier is one too many.
 */
function planSyncKey(p, id) {
  const raw = p?.meta?.name || p?.name || (id == null ? '' : String(id));
  return raw.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'plan';
}

document.getElementById('savePlanBtn')?.addEventListener('click', async () => {
  const p = collectPlan();
  // NAME IT RATHER THAN REFUSE IT. This was `alert('Give the plan a name first.'); return;`,
  // which is a reasonable guard next to a visible name box and a dead end without one -- and the
  // box had been `type="hidden"` since July. The name is also the sync key, so an empty one would
  // collide in D1; autoPlanName() gives every plan a distinct, meaningful one from the water,
  // ramp and date, and the box above is right there to change it.
  if (!p.meta.name) {
    p.meta.name = autoPlanName();
    const el = document.getElementById('planName');
    if (el) el.value = p.meta.name;
  }
  try {
    await dbPut('plans', p);
    alert('Plan saved.');
    refreshPlanLibrary();
    // Push to cloud sync. Stable key so re-saves update the same D1 record.
    if (window.pushItemOnSave) window.pushItemOnSave('plan', planSyncKey(p), p);
  } catch (e) { alert('Save failed: ' + e); }
});

export async function refreshPlanLibrary() {
  const host = document.getElementById('planLibraryList');
  if (!host) return;
  let plans = [];
  if (dbIsReady()) {
    try {
      plans = await dbGetAll('plans');
    } catch (err) {
      // An unreadable plan store renders "No saved plans yet", which is indistinguishable
      // from having none. The user's own saved work deserves better than that.
      console.error('[plan-builder] could not read saved plans:', err);
    }
  }
  if (!plans.length) { host.innerHTML = '<p class="muted">No saved plans yet.</p>'; return; }
  plans.reverse();
  host.innerHTML = plans.map((p) => `
    <div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line);padding:6px 0">
      <div><b>${esc(p.meta?.name || 'Unnamed')}</b> <span class="muted">${esc(p.meta?.lake || '')} • ${esc(p.meta?.date || '')}</span><br>
      <span class="muted">${(p.spread || []).length} rods • ${p.gpx?.waypoints || 0} wpts</span></div>
      <div>
        <button class="small" onclick="window.loadPlanById(${p.id})">Load</button>
        <button class="small" onclick="window.deletePlanById(${p.id})">Delete</button>
      </div>
    </div>
  `).join('');
}

window.loadPlanById = async function (id) {
  if (!dbIsReady()) return;
  const p = await dbGet('plans', id);
  if (p) {
    loadPlanIntoForm(p);
    // The tab is called `plan`, not `builder`; `builder` is the id of the DIV. This selector
    // had the two confused and quietly matched nothing, so loading a plan left you looking at
    // the library it came from.
    document.querySelector('#planSubtabs button[data-plansub="plan"]')?.click();
    alert('Plan loaded.');
  }
};

window.deletePlanById = async function (id) {
  if (!confirm('Delete plan?')) return;
  // Read the plan BEFORE deleting -- the sync key is derived from its name.
  const p = await dbGet('plans', id).catch(() => null);
  await dbDel('plans', id);
  // Tombstone in D1 so it doesn't come back on the next pull.
  //
  // This used to be a hand-rolled fetch with `X-Sync-Token: 'trollmap-sync-9a8b7c6d5e'` -- a
  // literal that appears nowhere else in the app. The worker's isAuthorized() is a strict
  // equality check against SYNC_TOKEN ('trollmap2026'), so every one of these came back 401,
  // and `.catch(() => {})` threw the error away. The plan disappeared from the library, the
  // server never learned it was deleted, and pullUpdatesOnLoad() put it straight back on the
  // next page load. cloud-sync.js owns the token and now owns the tombstone too.
  if (p && window.deleteItemOnDelete) window.deleteItemOnDelete('plan', planSyncKey(p, id));
  refreshPlanLibrary();
};

// ── Expose river helpers for cross-module use ────────────────────────────────
window.isRiverWater = isRiverWater;
window.getPlanRiverDef = getPlanRiverDef;

// ── Button wiring ─────────────────────────────────────────────────────────────
















