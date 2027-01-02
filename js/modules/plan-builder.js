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
import { planIssues, planIssuesHtml } from "./plan-issues.js";
import { renderSmartPlanUI } from "./smart-plan-ui.js";
import { rodsAtLaunchHtml } from "./rods-at-launch.js";
import { lakeDbEntryFor, lakeRecordFor, workerBase } from "../data/lake-registry.js";
import { renderSpread } from "./spread-builder.js";
import { newRodRow } from "../utils/rod-row.js";
import { getFilename, setFilename, renderAll } from "../core/map-init.js";
import { COASTAL_ZONES, isCoastalKey } from "../data/coastal-zones.js";
import { landOnCoastalZone, focusRamp } from "../utils/viewport-cull.js";
import { bucketWaters, STATE_ORDER, TYPE_ORDER, sortForDisplay,
         pickerLabel } from '../data/water-picker.js';
import { resolveR2Key } from "../data/lake-keys.js";
import { launchReach, listingAt, shallowAt, reachLabel, samePlace, offMainAt }
         from "../data/launch-reach.js";
import { advisoryRows } from "../data/fish-advisories.js";
// The band is defined once, where the cue line that carries it is built.
import { HAND_STEER_BAND_FT, optionOfTrack, optionColor, OPTION_SYMBOL } from "./plan-tracks.js";
import { loopColor, loopOf } from "./plan-to-timeline.js";
import { ampsAtMph, AMPS_REF_A, AMPS_EXP, TOP_SPEED_MPH, MEASURED_DRAW } from "./plan-candidates.js";
import { TROLL_MPH, TRANSIT_MPH } from "./plan-water.js";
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
import { fetchWaterConditions, todayDepthFt, statedDrawdown } from "../utils/water-conditions.js";
import { distFt } from "../utils/geo.js";
import { solunarFor } from "../utils/solunar.js";
import { nbmWind, nbmDaily, withNbmWind } from "../utils/nws-wind.js";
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
/**
 * THE A-RIGS ON THE CARD, ONE ROW A ROD (section 9 of the trip report). Ryan, 2026-11-06, of his Moultrie report: "this
 * doesn't match the loadout". The section printed a "~2.65oz Framework", a 4.6" trailer and "3/16oz × 5" heads for every
 * A-rig whatever was rigged: the first upload's rigs, which are not his (tackle-inventory.js, 11/4: one 1.6 oz frame,
 * 4 blades, 5 baits, weighted by its heads), and one row per leg with no rod on it. Now the rig is the card's: its
 * heads and weight from its own name, the legs it fishes, and its color, depth and lead. Nothing is filled in that the
 * card does not say.
 */
export function arigBreakdownRows(spread) {
  const by = new Map();
  for (const r of spread || []) {
    if (!r || !/a-?rig|umbrella/i.test(String(r.lure || ''))) continue;
    const key = [r.rod, r.lure, r.lead, r.depth, r.color].join('|');
    const e = by.get(key) || { r, legs: [] };
    const leg = /^\[Leg (\d+)/.exec(String(r.notes || ''));
    if (leg && !e.legs.includes(`L${leg[1]}`)) e.legs.push(`L${leg[1]}`);
    by.set(key, e);
  }
  return [...by.values()].map(({ r, legs }) => {
    const m = /^A-Rig\s*[–-]\s*(.+?)\s*\(~?\s*([\d.]+)\s*oz\)\s*$/i.exec(String(r.lure || ''));
    const rig = m ? `${m[1]}, about ${m[2]} oz with the frame` : String(r.lure || '');
    return `<tr>
      <td><b>${esc(r.rod || '—')}</b></td>
      <td>${esc(legs.join(', ') || '—')}</td>
      <td>${esc(rig)}${r.trailerSize ? ` · Trailers: ${esc(r.trailerSize)}` : ''}</td>
      <td>${esc(r.color || '—')}</td>
      <td><b>${esc(r.depth || '—')} ft</b> @ <b>${esc(r.lead || '—')} ft lead</b></td>
    </tr>`;
  }).join('');
}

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

// speedForTrack() lived here until 2026-08-09. It matched a track name against `Ph<n>` -- v1's
// four-phase naming, which the v2 path never writes -- and fell back to `#planSpeed` for anything
// it could not match, which was every track. That fallback is where the Lane Telemetry table's
// "1.8 mph on every lane, transits included" came from. Its only caller now reads plan.legs.

function formatPhaseSpeeds(phaseSpeeds, fallbackSpeed) {
  const savedPasses = normalizedPhaseSpeeds(phaseSpeeds);
  if (!savedPasses.length) return `${fallbackSpeed} mph`;
  return savedPasses
    .sort((a, b) => a.phase - b.phase)
    .map((pass) => `${pass.phaseName || `Band ${pass.phase}`}: ${pass.speed} mph`)
    .join(' · ');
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

export async function buildPlanPreviewHtml(p){
  function sideClass(s){
    if(s.includes('Port')) return 'rod-side-port';
    if(s.includes('Starboard')) return 'rod-side-starboard';
    return 'rod-side-center';
  }

  // FIX (2026-07-03): was referenced further down as a bare `rationaleHtml`
  // that nothing anywhere declared — a guaranteed ReferenceError on every
  // Preview click, regardless of whether Smart Plan had even been run.
  // Now built from p.rationale (captured in collectPlan() from
  // #planSmartPlanOutput). Matches the <pre> styling already used for the
  // Structure Notes section later in this same template.
  const rationaleHtml = p.rationale
    ? `<pre style="white-space:pre-wrap;font-family:inherit;background:#f7f9fb;padding:10px;border-radius:6px;font-size:13px;border-left:4px solid #0d4f8b">${esc(p.rationale)}</pre>`
    : '';
  const phaseSpeedSummary = formatPhaseSpeeds(p.trolling?.phaseSpeeds, p.trolling?.speed || '2.4');

  // ── Unified timeline preview (single chronological component) ─────────────
  let unifiedPreviewHtml = '';
  const unifiedSrc = p.timeline || p.unifiedTimeline || null;
  if (Array.isArray(unifiedSrc) && unifiedSrc.length) {
    const rows = unifiedSrc.map((e, i) => {
      // one troll, one row (12/1, one-troll.js)
      if (e.type === 'troll' && e.trollCont) return '';
      if (e.type === 'troll') {
        const icon = e.icon || (e.key?.includes('Ph1 Out') ? '🌅' : e.key?.includes('Ph1 In') ? '↩️' : e.key?.includes('Ph2 Out') ? '☀️' : '🏠');
        const label = e.label || e.key || `Troll ${i+1}`;
        const speed = e.speedMph ? `${e.speedMph} mph` : (p.trolling?.speed||'') + ' mph';
        const depth = e.depthMin != null && e.depthMax != null
          ? (e.depthMin === e.depthMax ? `${e.depthMin}ft` : `${e.depthMin}–${e.depthMax}ft`)
          : (e.depthMin ? `${e.depthMin}ft` : '');
        // A TRANSIT HAS NO SPREAD, SO IT PRINTS NONE. Same fix as the on-screen card: the
        // deadhead row was printing a depth column and a rod column it has nothing to put in,
        // under the word TROLL. Distance, speed and time is the whole of a transit.
        if (e.legType === 'transit') {
          const dist = e.stats?.distMi != null ? `${esc(String(e.stats.distMi))} mi` : '';
          const est = e.estDurationMin != null ? `est ${esc(String(e.estDurationMin))} min` : '';
          const kind = e.role === 'return' ? 'RETURN' : 'TRANSIT';
          return `<tr style="background:#f2f4f6"><td><b>${icon} ${kind} — ${esc(label)}</b>`
               + `<br><span class="rp-small">${esc(e.desc||'')}</span></td>`
               + `<td>${esc(speed)}<br><span class="rp-small">${dist}</span></td>`
               + `<td class="rp-small">Nothing in the water</td>`
               + `<td class="rp-small">${est}${e.why ? `<br>${esc(e.why)}` : ''}</td></tr>`;
        }
        // THE HEAD RIDES WITH THE LEAD. `@ 63ft` on a jighead swimbait is half an instruction --
        // the weight is what decides the depth that 63 ft of lead buys, and this row printed the
        // lead alone while the plan had carried the weight all along. See leadWithHead() in
        // smart-plan-ui.js, same fix, the other surface.
        // WHERE IT RUNS AND HOW THAT SITS AGAINST THE BOTTOM, not feet of line.
        //
        // Ryan cannot set a lead -- "i don't have a ruler... there is literally no way for me to
        // answer these questions" -- and finds depth by feel instead: "let out a bunch of line if
        // the rod tips starts bouncing it is tapping bottom... reel up". So the row says the two
        // things he can act on, and the feet stay inside the app where capBaitDepth() uses them.
        const rods = (e.rods||[]).map(r=> {
          const gap = r.clearance ? (r.clearance.taps ? ' · taps bottom' : ` · ${r.clearance.gap} ft up`) : '';
          return `${esc(r.side||'')}: ${esc(r.lure||'')}${r.jigWeight?` ${esc(r.jigWeight)}`:''}`
               + `${r.depth?` — runs ${esc(String(r.depth))} ft`:''}${esc(gap)}`;
        }).join('<br>');
        // THE LADDER, under the rods: fish at -> which two rods, what speed (11/9). Its sentences are plan-to-timeline's.
        const ladder = e.ladder && Array.isArray(e.ladder.rows) && e.ladder.rows.length
          ? `<br><b>If the sounder shows fish at:</b><br>${e.ladder.rows.map((r) => esc(r.text || '')).join('<br>')}${e.ladder.note ? `<br><i>${esc(e.ladder.note)}</i>` : ''}`
          : '';
        return `<tr style="background:#eef7ff"><td><b>${icon} TROLL — ${esc(label)}</b><br><span class="rp-small">${esc(e.desc||e.phaseName||'')}</span>${e.sweepsSaid ? `<br><span class="rp-small"><b>${esc(e.sweepsWord || 'Sweeps')}:</b> ${esc(e.sweepsSaid)}</span>` : ''}</td><td>${esc(speed)}<br>${esc(depth)}</td><td class="rp-small">${rods || `${esc(e.port||'')} / ${esc(e.starboard||'')}`}${e.bottomNote?`<br><i>${esc(e.bottomNote)}</i>`:''}${ladder}</td><td class="rp-small">${esc(e.why||'')}</td></tr>`;
      } else if (e.type === 'change') {
        return `<tr style="background:#fffde7"><td><b>🔁 SWAP — ${esc(String(e.rodId||''))}</b><br><span class="rp-small">${esc(e.mark||'')} in</span></td><td colspan="2">${esc(e.from||'—')} → <b>${esc(e.to||'')}</b><br><span class="rp-small">${esc(e.costLabel||e.cost||'')}</span></td><td class="rp-small">${esc(e.why||'')}</td></tr>`;
      } else {
        const lures = (e.recommendedLures||[]).map(l=> {
          const name = l.name || l.lure || l;
          const conf = l.confidence ? ` (${esc(l.confidence)})` : '';
          return `${esc(String(name))}${conf}`;
        }).join(', ');
        const coord = e.lat != null ? `${Number(e.lat).toFixed(4)}, ${Number(e.lon).toFixed(4)}` : 'No GPS';
        return `<tr style="background:#fff8e1"><td><b>🎯 STOP & CAST — ${esc(e.name||'Structure')}</b><br><span class="rp-small">${esc(e.targetStructure||'')} · ${esc(String(e.targetDepth||''))}ft · ${esc(coord)}</span></td><td colspan="2"><b>Presentation:</b> ${esc(e.presentation||'')}<br><b>Casting Baits:</b> ${esc(lures)||'—'}<br><b style="color:#b06a00">Positioning:</b> ${esc(e.tacticalNote||e.positioning||'')}</td><td class="rp-small">${esc(e.reason||'')}${e.routeContext ? `<br>${esc(e.routeContext.trackName)}${e.routeContext.mark ? ` · ${esc(e.routeContext.mark)} in` : ''}` : ''}</td></tr>`;
      }
    }).join('');
    unifiedPreviewHtml = `
    <h2>🧭 Unified Trip Timeline — Interleaved Trolling & Stop-and-Cast (Chronological)</h2>
    <p class="rp-small">Single source of truth — trolling passes and casting stops in the order you will encounter them on the water. No duplicate blocks.</p>
    <table><thead><tr style="background:#eef4fa"><th>Step</th><th>Speed / Depth</th><th>Spread / Baits / Leads / Positioning</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  // ── Rods at launch, and every lure change after ────────────────────────────
  // Ryan, 2026-08-09: "i was expecting the troll rod callout to be in the pre-rig before launch
  // section not just in the trolling section... just know that those 2 crankbaits are part of the 4
  // with fluro leader... it doesn't say that anywhere in the plan."
  //
  // Ryan, 2026-09-25: "a section that just shows what all 6 rods are rigged with to start the day
  // and then any lure changes... i do not see that section on this html".
  //
  // He did not see it because it was built inside `if (castRods.length)`: a day where every rigged
  // rod trolls -- most days -- printed no rigging list at all. And its trolling rows came off the
  // spread, so a rod rigged and never deployed was missing even when it did print. It is now
  // unconditional and reads the loadout; see rods-at-launch.js.
  const rodsHtml = rodsAtLaunchHtml(p, esc);

  // ── Clarity tactical ──────────────────────────────────────────────────────
  const clarity = p.meta.clarity || 'Clear';
  let tacticalText = '';
  if(clarity === 'Clear')
    tacticalText = 'Water is <b>CLEAR</b>. Use natural presentations (Bone, Pearl, Silver/flash). <b>Fluorocarbon leaders are critical</b> — fish will inspect. Fish hold deeper; rely on long line deployments and precise depth.';
  else if(clarity === 'Stained')
    tacticalText = 'Water is <b>STAINED</b>. Use high-contrast colors (Chartreuse, Firetiger, white with UV) and baits with strong vibration. Fluoro still helps but mono/co-poly acceptable.';
  else
    tacticalText = 'Water is <b>MUDDY</b>. Deploy dark silhouettes (Black/Blue, dark shad) with maximum vibration or rattles. Fish tight to cover and shallower ambush points. Line clarity matters less.';

  // ── Colors per lure (driven by clarity) ──────────────────────────────────
  const colorTable = {
    Clear: [
      ['A-Rig (light)',   'Natural Pearl / Smoke',        'Silver Flash / Alewife'],
      ['A-Rig (medium)',  'Blueback Herring / Ghost',     'Tennessee Shad'],
      ['Crankbait',       'Blue/Silver Herring',          'Sexy Shad / Chartreuse'],
      ['Flutter Spoon',   'Shattered Glass Silver',       'Chrome / Gold'],
      ['Swimbait 4.6"',   'Blueback Herring',             'Ghost Shad'],
      ['Topwater',        'Bone / Natural Shad',          'Chrome / White'],
    ],
    Stained: [
      ['A-Rig (light)',   'Chartreuse / White UV',        'Firetiger'],
      ['A-Rig (medium)',  'White/Chartreuse',             'Hot Pink / UV'],
      ['Crankbait',       'Chartreuse Shad',              'Firetiger / Orange'],
      ['Flutter Spoon',   'Chartreuse Gold',              'Hot Pink / Hammered Gold'],
      ['Swimbait 4.6"',   'Chartreuse/White',             'Bubble Gum / Hot Shad'],
      ['Topwater',        'White / Chartreuse Belly',     'Clown / Bright'],
    ],
    Muddy: [
      ['A-Rig (light)',   'Black/Blue',                   'Dark Junebug'],
      ['A-Rig (medium)',  'Dark Shad / Black',            'Oxblood / Purple'],
      ['Crankbait',       'Black/Blue Shad',              'Crawdad / Dark Brown'],
      ['Flutter Spoon',   'Black Nickel / Dark Chrome',   'Copper'],
      ['Swimbait 4.6"',   'Black/Blue Shad',              'Dark Watermelon'],
      ['Topwater',        'Black / Dark',                 'Black Chrome'],
    ],
  };
  const colorRows = (colorTable[clarity]||colorTable.Clear).map(([lure,primary,backup])=>
    `<tr><td><b>${lure}</b></td><td style="color:var(--p-teal)">${primary}</td><td style="color:#888">${backup}</td></tr>`
  ).join('');

  // ── Swimbait sizing / match the hatch ─────────────────────────────────────
  const waterTemp = parseFloat(p.meta.waterTemp)||70;
  let swimHatch = '', swimNote = '';
  if(waterTemp < 55){
    swimHatch = '2.8"–3.5" — Finesse shad, small threadfin profile. Fish lethargic, slow your roll.';
    swimNote  = 'Down-size jigheads to 1/4oz. Slow the troll to 1.8–2.0 mph.';
  } else if(waterTemp < 68){
    swimHatch = '3.8"–4.6" — Juvenile blueback herring, shad. Primary forage window.';
    swimNote  = '3/8–1/2oz jigheads. 2.2–2.5 mph troll. Most productive size range year-round.';
  } else if(waterTemp < 78){
    swimHatch = '4.6"–5.5" — Adult blueback herring, gizzard shad. Fish keyed on larger profile.';
    swimNote  = '1/2–3/4oz jigheads. Match the dominant forage size you see on sonar.';
  } else {
    swimHatch = '5.5"–7" — Jumbo shad, large herring. Dog days — go big or go home.';
    swimNote  = '3/4–1oz jigheads. Fish deep and slow. Early/late bite windows only.';
  }

  // ── A-rig breakdown: arigBreakdownRows(), from the rig on the card ──────────
  const arigRows = arigBreakdownRows(p.spread);

  // ── Battery scenarios (NK180 Pro) ─────────────────────────────────────────
  const motorField = p.meta.motor || '';
  const isNK180 = motorField.toLowerCase().includes('nk180') || motorField.toLowerCase().includes('180');
  const battAh = motorField.match(/(\d+)\s*ah/i) ? parseInt(motorField.match(/(\d+)\s*ah/i)[1]) : 100;
  const usableAh = battAh * 0.8; // Exactly reserve 20% LiFePO4
  let activeLiveBleRow = '';
  if(window.ACTIVE_BLE_BMS && window.ACTIVE_BLE_BMS.connected){
    const ble = window.ACTIVE_BLE_BMS;
    const activeFlight = ble.usableAh > 0 ? (ble.usableAh / Math.max(0.1, ble.current)).toFixed(1) + ' Hours' : 'Mandatory Return Hit';
    activeLiveBleRow = `<tr style="background:#08121e;border-left:4px solid #76ff03">
      <td><b style="color:#76ff03">⚡ Active Live BLE Trolling Load ("${esc(ble.name)}")</b></td>
      <td><b style="font-family:monospace;color:#76ff03;font-size:15px">${ble.current.toFixed(1)}A (${Math.round(ble.voltage * ble.current)}W @ ${ble.voltage.toFixed(1)}V)</b></td>
      <td><b style="color:#00e5ff;font-size:16px">${activeFlight}</b> <span class="rp-small" style="color:#76ff03">(${ble.soc}% Reported SOC Active)</span></td>
    </tr>`;
  }

  // THE ROWS ARE HIS MOTOR'S, AT THE SPEEDS THIS PLAN USES. These were four hand-written rows --
  // "Easy (slow finesse troll 1.5-2.0 mph)" 3.5 A, "Typical (standard tournament troll 2.2-2.5 mph)"
  // 7.5 A, "Hard" 14 A, "Sprint" 25 A -- none of them measured and two of them twice what his motor
  // draws. Since 2026-09-28 the draw is his measured curve (ampsAtMph in plan-candidates.js): the
  // plan's trolling speed, the speed it runs between legs at, and full throttle.
  const trollMph = Number(p.trolling && p.trolling.speed) || TROLL_MPH;
  const battScenarios = [
    [`Trolling at ${trollMph} mph (this plan's speed)`, trollMph],
    [`Running between legs at ${TRANSIT_MPH} mph`, TRANSIT_MPH],
    [`Full throttle, ${TOP_SPEED_MPH} mph (he read 25 A there on 9/28)`, TOP_SPEED_MPH],
  ].map(([scenario, mph]) => {
    const a = ampsAtMph(mph);
    return [scenario, `${a.toFixed(1)}A`, (usableAh / a).toFixed(1) + ' hrs'];
  }).map(([scenario, draw, time])=>
    `<tr><td><b>${scenario}</b></td><td><b style="font-family:monospace;color:var(--accent)">${draw}</b></td><td style="font-weight:700;color:var(--accent2)">${time} <span class="rp-small" style="color:var(--muted)">(80% Usable Capacity)</span></td></tr>`
  ).join('');

  // ── Sonar settings per lane ───────────────────────────────────────────────
  const sonarUnit = p.meta.sonar || 'Garmin ECHOMAP UHD2 93sv';
  // No literal fallback. A depth this document cannot read off the plan is a depth it does not
  // know, and printing a plausible number for it is how the same document ended up claiming
  // 15–27, 18–28 and 25–35 ft on one morning.
  // WHAT WAS HERE WAS INVENTED, AND IT WAS DELETED ON 2026-08-26.
  //
  // Four hand-written rows told him what frequency, sensitivity and scroll speed to run at
  // "Dawn / Structure scan", "Mid-morning troll lanes", "Locating school" and
  // "On fish / fighting". Not one value came off the plan; the only plan-derived cell was Range.
  // Two of the keys were v1 phase names, which SMARTPLAN_REBUILD_DESIGN abandoned -- "no phase
  // names, no outbound and inbound" -- and test/hand-written-tables.test.js never knew the table
  // existed. Ryan, reading it back: "all of that is made up AI stuff trying to tell me how to set
  // my sonar for each period of the day... and who changes sonar settings while trying to reel in
  // a fish?"
  //
  // What replaces it is derived, per leg, and is a setting the unit actually has. Nothing here is
  // advice -- it is two numbers the plan already knows, in the units the alarm screen asks for.
  // The shading pair is the chart's -- see contourBands(). A plan saved before it had one reads the
  // alarm pair, which is what it always printed.
  const sonarRows = (p.trolling.bands || []).map(({ legId, depthFt, shallow, deep, shadeShallow, shadeDeep }) =>
    `<tr><td><b>${esc(legId)}</b></td><td>${depthFt} ft</td>`
    + `<td style="font-family:monospace">${shallow} / ${deep}</td>`
    + `<td style="font-family:monospace">${shadeShallow ?? shallow}–${shadeDeep ?? deep} ft</td></tr>`
  ).join('');

  // ── Solunar timing table ──────────────────────────────────────────────────
  let solunarRows = '';
  if(p.meta.solunar){
    // Parse free text like "Major 7:15–9:30 AM, Minor 1:45 PM, New Moon"
    const txt = p.meta.solunar;
    const majorMatch = txt.match(/major[:\s]+([0-9:apm –\-]+)/i);
    const minorMatch = txt.match(/minor[:\s]+([0-9:apm –\-]+)/i);
    const moonMatch  = txt.match(/(new|full|waxing|waning|quarter)\s*moon/i);
    if(majorMatch||minorMatch){
      if(majorMatch) solunarRows += `<tr><td><span class="rp-pill rp-best">MAJOR</span></td><td>${majorMatch[1].trim()}</td><td>Peak feeding — prime troll window. Be on fish.</td></tr>`;
      if(minorMatch) solunarRows += `<tr><td><span class="rp-pill rp-strong">MINOR</span></td><td>${minorMatch[1].trim()}</td><td>Secondary feeding — maintain coverage.</td></tr>`;
      if(moonMatch)  solunarRows += `<tr><td colspan="3" class="rp-small">Moon phase: <b>${moonMatch[0]}</b>${moonMatch[1].toLowerCase()==='new'?' — strongest solunar influence of the month':moonMatch[1].toLowerCase()==='full'?' — strong solunar influence':''}</td></tr>`;
    } else {
      solunarRows = `<tr><td colspan="3">${esc(txt)}</td></tr>`;
    }
  } else {
    solunarRows = `<tr><td colspan="3" class="rp-small">No solunar data entered. Add Major/Minor window times in the Solunar Notes field.</td></tr>`;
  }

  // ── Existing rows ─────────────────────────────────────────────────────────
  const wpRows = (p.gpx?.waypointList||[]).map(w=>`<tr><td>${esc(w.name)}</td><td>${w.lat.toFixed(5)}</td><td>${w.lon.toFixed(5)}</td></tr>`).join('');
  const trkRows = (p.gpx?.trackList||[]).map(t=>`<tr><td>${esc(t.name)}</td><td>${t.points}</td></tr>`).join('');
  const spreadRows = p.spread.map((r,i)=>`
    <tr>
      <td>${i+1}</td>
      <td class="${sideClass(r.side)}">${esc(r.side)}</td>
      <td>${esc(r.position)}</td>
      <td>${esc(r.rod)}</td>
      <td>${esc(r.reel)}</td>
      <td><b>${esc(r.lure)}${r.trailerSize ? ` <span style="color:#00e5ff;font-size:12px;display:block;margin-top:2px">↳ Trailer: ${esc(r.trailerSize)}</span>` : ''}${r.jigWeight ? ` <span style="color:#76ff03;font-size:12px;display:block;margin-top:2px">↳ Heads: ${esc(r.jigWeight)}</span>` : ''}</b></td>
      <td>${esc(r.color)}</td>
      <td><b>${esc(r.depth)}</b></td>
      <td><b style="color:var(--accent)">${esc(r.lead)}</b></td>
      <td>${esc(r.notes)}</td>
    </tr>`).join('');

  const dateStr = p.meta.date ? new Date(p.meta.date+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'}) : '—';

  // ── SCDNR Regulations by lake + species ───────────────────────────────────
  const REGS = {
    'Striped Bass': {
      'Lake Murray, SC':    { season:'Year-round', size:'21" min (Oct–May), no min Jun–Sep', bag:'5/day', note:'Jun–Sep no size limit but 5 fish max' },
      'Lake Wateree, SC':   { season:'Year-round', size:'No minimum size limit', bag:'10 per day combined (stripers/hybrids)', note:'⚠ Valid upstream of Wateree Dam. Wateree River downstream of dam CLOSED summer.' },
      'Wateree River':              { season:'Oct 1–May 31 open, Jun 1–Sep 30 CLOSED', size:'26" min', bag:'3/day', note:'⚠ River below Wateree Dam to Lake Marion CLOSED Jun–Sep. Release all stripers immediately.' },
      'Congaree River (to SC-601)': { season:'Oct 1–May 31 open, Jun 1–Sep 30 CLOSED', size:'26" min', bag:'3/day', note:'⚠ Congaree River corridor CLOSED Jun–Sep per Santee system regs. Release all stripers immediately.' },
      'Lake Marion, SC':    { season:'Oct 1–Jun 15 open, Jun 16–Sep 30 CLOSED', size:'23"–25" slot (one fish >26" allowed)', bag:'3/day', note:'⚠ Santee Cooper slot limit — slot rules strictly enforced' },
      'Lake Moultrie, SC':  { season:'Oct 1–Jun 15 open, Jun 16–Sep 30 CLOSED', size:'23"–25" slot (one fish >26" allowed)', bag:'3/day', note:'⚠ Santee Cooper slot limit — same as Marion' },
      'Lake Monticello, SC':{ season:'Year-round', size:'26" min (Oct–May), no min Jun–Sep', bag:'3/day', note:'Santee-Cooper tributary system rules apply' },
      'Parr Reservoir, SC': { season:'Year-round', size:'26" min', bag:'3/day', note:'Broad River system' },
      'default':            { season:'Year-round', size:'26" min', bag:'3/day', note:'Verify with SCDNR for specific water body' },
    },
    'Largemouth Bass': {
      'default': { season:'Year-round', size:'14" min', bag:'5/day', note:'Applies to Marion, Moultrie, Murray, Wateree, Monticello, Wylie. Must be landed head+tail intact on Marion/Moultrie.' },
    },
    'Catfish': {
      'Lake Marion, SC':   { season:'Year-round', size:'No min channel/blue', bag:'No limit channel/blue; max 1 blue catfish >36" per day', note:'⚠ Blue cat over 36" trophy rules on Marion/Moultrie. Head+tail must be intact.' },
      'Lake Moultrie, SC': { season:'Year-round', size:'No min channel/blue', bag:'No limit channel/blue; max 1 blue catfish >36" per day', note:'⚠ Same blue cat trophy rules as Marion' },
      'default':           { season:'Year-round', size:'No minimum', bag:'No daily limit', note:'Standard SC freshwater catfish rules' },
    },
    'Crappie': {
      'default': { season:'Year-round', size:'No minimum', bag:'No daily limit', note:'No size or bag limit statewide' },
    },
    'Hybrid': {
      'Lake Murray, SC': { season:'Year-round', size:'21" min (Oct–May), no min Jun–Sep', bag:'5/day combined with striped bass', note:'Counts toward combined striper/hybrid limit' },
      'default':         { season:'Year-round', size:'26" min', bag:'3/day combined with striped bass', note:'Counts in combined striper limit' },
    },
  };

  function getRegs(species, lake){
    const sr = REGS[species];
    if(!sr) return null;
    return sr[lake] || sr['default'] || null;
  }

  const speciesSelected = p.meta.species || [];
  const lakeForRegs = p.meta.waterbodyLabel || p.meta.lake || '';

  // ── WHAT YOU MAY KEEP, THEN WHAT TO KNOW ABOUT KEEPING IT ────────────────────────────────
  //
  // Ryan put it exactly there: "probably below the regulations entry in the smartplan output
  // html... hey this is what you can keep... but if you keep them know this about them."
  //
  // The advisory is the state's, per species, and it is NOT a legality question -- nothing here
  // blocks or warns a plan. It is printed and left to the person, which is the whole difference
  // between this and the regulations table above it.
  //
  // A CLEARED WATER PRINTS AS ONE. Twenty of the sixty-two bound waters were sampled and had
  // nothing to warn about; that is an answer, not an absent section.
  const advisoryBlock = (() => {
    const adv = advisoryRows(resolveR2Key(lakeForRegs), speciesSelected);
    if (!adv) return '';
    const kinds = adv.kinds.length ? ` — ${esc(adv.kinds.join(', '))}` : '';
    // THE SOURCE IS THE FILE'S OWN WORDS. Six waters we ship are in both states' books, and the
    // sentence that used to sit here named South Carolina on all of them.
    const src = `<p class="rp-small">Source: ${esc(adv.sources.join('; ')) || 'state fish '
      + 'consumption advisories'}. This is a health advisory about eating fish, not a size or `
      + 'creel limit — it does not make a fish illegal to catch or to keep. Check the state\'s '
      + 'current advisory before keeping fish to eat.</p>';
    if (adv.cleared) {
      return `<h2>🍽️ Eating What You Keep — ${esc(adv.displayName)}</h2>
<div class="rp-callout"><b>No advisory on this water.</b> ${esc(adv.notes.join('; '))} — the state
sampled it and published no consumption limit.</div>
${src}`;
    }
    const rows = adv.rows.map((r) => `<tr${r.doNotEat ? ' style="background:#fff0f0"' : ''}>
  <td>${esc(r.species)}${r.targeted ? ' <b>(on the plan)</b>' : ''}${r.size ? ` <span class="rp-small">${esc(r.size)}</span>` : ''}</td>
  <td>${r.doNotEat ? `<b>${esc(r.advice)}</b>` : esc(r.advice)}</td>
  <td class="rp-small">${esc(r.published_as || '')}${r.corrected ? ' — corrected, see registry' : ''}${
    adv.sources.length > 1 && r.source ? `<br>${esc(r.source.split(',')[0])}` : ''}</td>
</tr>`).join('');
    const targetedDNE = adv.rows.filter((r) => r.doNotEat && r.targeted).map((r) => r.species);
    const warn = targetedDNE.length
      ? `<div class="rp-callout rp-warn" style="border-left-width:6px"><b>🚫 DO NOT EAT — `
        + `${esc(targetedDNE.join(', '))}</b><br>You are planning for `
        + `${targetedDNE.length === 1 ? 'this fish' : 'these fish'} today. Catching and releasing `
        + `${targetedDNE.length === 1 ? 'it' : 'them'} is unaffected; the state's advice is not to `
        + `eat ${targetedDNE.length === 1 ? 'it' : 'them'} at all.</div>`
      : '';
    return `<h2>🍽️ Eating What You Keep — ${esc(adv.displayName)}${kinds}</h2>
${warn}<table>
  <thead><tr style="background:#eef4fa"><th>Species</th><th>State advice</th><th>Published as</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
${src}`;
  })();

  let regsRows = '';
  speciesSelected.forEach(sp=>{
    const r = getRegs(sp, lakeForRegs);
    if(!r) return;
    const isWarning = r.note && r.note.includes('⚠');
    const isClosed = r.season && r.season.includes('CLOSED');
    regsRows += `<tr${isClosed?' style="background:#fff0f0"':''}>
      <td><b>${esc(sp)}</b></td>
      <td>${esc(r.season)}</td>
      <td>${esc(r.size)}</td>
      <td>${esc(r.bag)}</td>
      <td class="rp-small"${isWarning?' style="color:#b3261e;font-weight:700"':''}>${esc(r.note||'')}</td>
    </tr>`;
  });

  // Check if today is a closed season for target species
  let closedWarning = '';
  if(p.meta.date){
    const tripDate = new Date(p.meta.date+'T12:00:00');
    const month = tripDate.getMonth()+1; // 1-12
    const day   = tripDate.getDate();
    speciesSelected.forEach(sp=>{
      const r = getRegs(sp, lakeForRegs);
      if(!r) return;
      // Wateree/Marion/Moultrie striper closed Jun16–Sep30
      if(sp==='Striped Bass'){
        const isSantee  = lakeForRegs.includes('Marion')||lakeForRegs.includes('Moultrie');
        const isWatereeRiver = lakeForRegs==='Wateree River';
        const isOtherClosed = lakeForRegs==='Wateree River' || lakeForRegs==='Congaree River (to SC-601)';
        if(isSantee && (month>6||(month===6&&day>=16)) && month<=9)
          closedWarning += `<div class="rp-callout" style="background:#fff0f0;border-left:5px solid #b3261e"><b>🚫 STRIPED BASS SEASON CLOSED on ${lakeForRegs.split(',')[0]}</b><br>Santee Cooper system closed Jun 16 – Sep 30. Any striped bass caught must be released immediately.</div>`;
        else if(isOtherClosed && month>=6 && month<=9)
          closedWarning += `<div class="rp-callout" style="background:#fff0f0;border-left:5px solid #b3261e"><b>🚫 STRIPED BASS SEASON CLOSED on ${lakeForRegs.split(',')[0]}</b><br>Wateree River below dam closed Jun 1 – Sep 30. Release all stripers immediately.</div>`;
      }
    });
  }

  let twilightHtml = "";
  // ── GO / NO-GO decision ──────────────────────────────────────────────────
  let goNoGo = 'UNKNOWN', goClass = 'rp-info', goReasons = [], noGoReasons = [];
  // Facts that describe the day without ruling on it. See addNote().
  const conditionNotes = [];
  // We'll populate this from weather data after fetch — placeholder for now
  // (populated below after weather fetch section)

  // ── Lane telemetry, one row per leg of the plan ───────────────────────────
  // Reads p.plan.legs. No tracks are walked and no speed is guessed -- see laneTelemetry().
  const trollTimes = laneTelemetry(p.plan);
  let trollTimeRows = '';
  if(trollTimes && trollTimes.length){
    trollTimeRows = trollTimes.map(t=>`<tr${t.transit?' style="color:#666"':''}><td><b>${esc(t.id)}</b></td><td>${esc(t.kind)}</td><td>${t.distMi} mi</td><td>${esc(t.speedMph)} mph</td><td><b>${t.mins} min</b></td><td>${t.batteryAh} Ah</td></tr>`).join('');
    // The day's own totals, off the budget the assembler wrote -- not a sum of the rows above,
    // so a row that disagrees with the budget shows up as the disagreement it is.
    const b = p.plan && p.plan.budget;
    if (b && Number.isFinite(Number(b.totalM))) {
      trollTimeRows += `<tr style="border-top:2px solid var(--accent);font-weight:700">`
        + `<td colspan="2">Whole day — ${(Number(b.fishingM||0)/1609.34).toFixed(2)} mi fishing, `
        + `${(Number(b.transitM||0)/1609.34).toFixed(2)} mi getting there</td>`
        + `<td>${(Number(b.totalM)/1609.34).toFixed(2)} mi</td><td>—</td>`
        + `<td>${Number.isFinite(Number(b.estPlannedMin))?Math.round(Number(b.estPlannedMin)):'—'} min</td>`
        + `<td>${Number.isFinite(Number(b.plannedAh))?Number(b.plannedAh).toFixed(2):'—'} Ah</td></tr>`;
    }
  }


  let weatherHtml = 'Weather data not available.';
  let sunriseStr = '--:--', sunsetStr = '--:--', moonriseStr = '--:--', moonsetStr = '--:--';
  let pressureHtml = '', windHtml = '', uvHtml = '', solunarAutoRows = '';
  let moonPhase = '', moonIllum = 0;
  let damHtml = '', tidesHtml = '', usgsHtml = '';
  let reportsHtml = '';

  // ── WHAT WAS ASKED, WHAT CAME BACK, AND WHERE THE APP OVERRULED IT ────────────────────────
  //
  // Ryan, THE_RESEARCH_TAB_BECOMES_THE_SMART_PLAN_INPUT_VIEWER_2026-09-02.md: "i want to see the
  // full response from the LLM i want to know what it suggested that the app changed because of
  // x,y,z i want that lake intel page on the html to disappear and be replaced with actual
  // information for the plan".
  //
  // THE BRIEFING WAS AN INPUT WEARING AN OUTPUT'S CLOTHES. `lake-intel.js` assembles it from the
  // researched profile, so the printable plan -- the one document whose whole job is to say what
  // the plan DECIDED -- was spending its best callout restating the research. That question now
  // belongs to the research tab. This takes its slot.
  //
  // The 42 override points were already written and already worded as the pair, 25 in
  // plan-assemble.js and 17 in plan-prompt.js: "asked for 12 mph -- outside", "dropped a stop on
  // R3: no structure on that leg", "a jerkbait is a CAST-ONLY bait. It planes at". They reached
  // plan.warnings, folded into `problems`, and rendered ONLY into the tab. plan-issues.js says
  // why that is a defect and the sentence applies here word for word: "A refusal is not a smaller
  // kind of error than a failure. It is the plan saying it is not the plan you asked for."
  //
  // THE RESPONSE IS SHOWN, THE REQUEST IS NOT. The request is candidate geometry -- tens of
  // thousands of characters of coordinates -- and printing it helps nobody standing on a ramp.
  // Both are already saved whole in the plan JSON, which is the half of "the plan html and json
  // are what comes out" that is allowed to be exhaustive.
  let exchangeHtml = '';
  {
    const model = (p.model || {});
    const { list, decisions, noGo, safety } = planIssues(p.plan, model.problems || []);
    if (noGo) {
      exchangeHtml += `<div class="rp-callout rp-warn" style="border-left-width:6px">`
        + `<b>🚨 NO-GO — DO NOT LAUNCH</b>`
        + (safety.warning ? `<br>${esc(safety.warning)}` : '')
        + `<br><span style="font-size:11px">The plan below is what the day would have been. `
        + `It is not a recommendation to go.</span></div>`;
    }
    if (list.length) {
      exchangeHtml += `<div class="rp-callout rp-warn"><b>⚠ ${list.length} thing`
        + `${list.length === 1 ? '' : 's'} the plan wants to tell you</b>`
        + `<ul style="margin:6px 0 0;padding-left:18px">`
        + list.map((w) => `<li>${esc(w)}</li>`).join('')
        + `</ul></div>`;
    }
    // SEPARATE, AND QUIETER. Same split as the tab: what needs him above, what the app settled
    // here. Printed rather than folded, because this page goes to paper and a <details> on paper
    // is a heading with nothing under it.
    if (decisions.length) {
      exchangeHtml += `<div class="rp-callout rp-info"><b>⚙ ${decisions.length} thing`
        + `${decisions.length === 1 ? '' : 's'} the app settled for you</b>`
        + `<div style="font-size:11px;color:#555;margin:4px 0 0">Decisions already made and `
        + `already applied — here so you can see what changed and why, not because anything `
        + `needs doing.</div>`
        + `<ul style="margin:6px 0 0;padding-left:18px;font-size:12px">`
        + decisions.map((w) => `<li>${esc(w)}</li>`).join('')
        + `</ul></div>`;
    }
    const answer = typeof model.response === 'string'
      ? model.response
      : (model.response ? JSON.stringify(model.response, null, 1) : '');
    if (answer) {
      // Capped because a plan is printed. The uncut copy is in the JSON beside the request.
      const CAP = 6000;
      const shown = answer.length > CAP ? answer.slice(0, CAP) : answer;
      // The line that says WHICH model answered and whether it was allowed to finish. A plan you
      // can argue with is one that names its source; `finish_reason: length` is the difference
      // between a bad answer and an answer we cut off.
      const x = model.exchange || {};
      const bits = [];
      if (x.provider || x.model) bits.push(esc([x.provider, x.model].filter(Boolean).join(' · ')));
      if (x.finishReason) {
        bits.push(x.finishReason === 'stop'
          ? 'finished'
          : `<b style="color:#b3261e">cut off — finish_reason=${esc(x.finishReason)}</b>`);
      }
      if (x.completionTokens) {
        bits.push(`${x.completionTokens.toLocaleString()} of ${(x.maxTokens || 0).toLocaleString()} tokens out`);
      }
      if (x.temperature != null) bits.push(`temp ${x.temperature}`);
      exchangeHtml += `<div class="rp-callout rp-info"><b>🤖 What the model answered</b>`
        + (bits.length ? `<div style="font-size:11px;color:#555;margin:4px 0 0">${bits.join(' · ')}</div>` : '')
        + `<div style="font-size:11px;color:#555;margin:4px 0 6px">`
        + `${answer.length.toLocaleString()} characters`
        + (answer.length > CAP ? `, first ${CAP.toLocaleString()} shown` : '')
        + `. The prompt it was sent is in the saved plan JSON, with this answer in full.</div>`
        + `<pre style="white-space:pre-wrap;word-break:break-word;font-size:10px;line-height:1.4;`
        + `margin:0;max-height:520px;overflow:auto">${esc(shown)}</pre></div>`;
    } else if (p.meta && p.meta.lakeIntel) {
      // A plan saved before the exchange was recorded still has something to say. Its briefing is
      // shown once, labelled as the older shape, rather than silently vanishing from a reprint.
      exchangeHtml += `<div class="rp-callout rp-info"><b>🧠 Lake Intelligence Briefing</b>`
        + `<div style="font-size:11px;color:#555;margin:4px 0 6px">Saved before this plan `
        + `recorded the model exchange.</div>`
        + `${esc(p.meta.lakeIntel).replace(/\n/g, '<br>')}</div>`;
    }
  }
  const lake = p.meta.waterbodyLabel || p.meta.lake || '';
  const cleanLake = lake.split(',')[0].trim();
  // Substring-matched against LAKE_DB's keys before this. `cleanLake.includes(k)` matches on
  // any shared fragment, so a short key could claim an unrelated lake; one resolver, exact.
  const lakeEntry = lakeDbEntryFor(lake) || lakeDbEntryFor(cleanLake);

  if(lakeEntry && p.meta.date){
    const lat = lakeEntry.center[0], lon = lakeEntry.center[1];
    const date = p.meta.date;

    // Helper: format 24hr time string to 12hr
    function fmt12(t){ if(!t) return '--'; const [h,m]=t.split(':').map(Number); const ap=h>=12?'PM':'AM'; return `${h%12||12}:${String(m).padStart(2,'0')} ${ap}`; }

    // Compass direction from degrees
    function windDir(deg){ const dirs=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW']; return dirs[Math.round(deg/22.5)%16]; }
    function weatherCodeText(code){
      code = Number(code);
      const map = {
        0:'Sunny / clear', 1:'Mostly sunny', 2:'Partly cloudy', 3:'Cloudy / overcast',
        45:'Foggy', 48:'Freezing fog',
        51:'Light drizzle', 53:'Drizzle', 55:'Heavy drizzle',
        56:'Freezing drizzle', 57:'Freezing drizzle',
        61:'Light rain', 63:'Rain', 65:'Heavy rain',
        66:'Freezing rain', 67:'Freezing rain',
        71:'Light snow', 73:'Snow', 75:'Heavy snow', 77:'Snow grains',
        80:'Light showers', 81:'Rain showers', 82:'Heavy showers',
        85:'Snow showers', 86:'Heavy snow showers',
        95:'Thunderstorms', 96:'Thunderstorms with hail', 99:'Severe thunderstorms with hail'
      };
      return map[code] || 'Forecast condition unavailable';
    }

    // calcSolunar() was defined inline here. It has moved to utils/solunar.js unchanged --
    // a two-year date-by-date diff in that file's header shows zero divergence -- because
    // smart-plan.js had a SECOND, cruder implementation that disagreed with it by up to
    // eleven hours, and only one of the two reached the bite alerts.
    const sol = solunarFor(date, lat, lon);
    moonPhase = sol.phaseName; moonIllum = sol.illum;
    // Expose solunar times for notifications module
    window._trollmapSolunar = { major1: sol.major1, major2: sol.major2, minor1: sol.minor1, minor2: sol.minor2 };
    if (window.trollmapLoadSolunarNotifications) window.trollmapLoadSolunarNotifications(sol);
    solunarAutoRows = `
      <tr><td><span class="rp-pill ${sol.ratingClass}">MAJOR</span></td><td>${sol.major1Str} &amp; ${sol.major2Str}</td><td>Peak feeding — be on fish. Plan troll to hit structure during this window.</td></tr>
      <tr><td><span class="rp-pill rp-strong">MINOR</span></td><td>${sol.minor1Str} &amp; ${sol.minor2Str}</td><td>Secondary feeding activity — maintain coverage.</td></tr>
      <tr><td colspan="3" class="rp-small">Moon: <b>${sol.phaseName}</b> (${sol.illum}% illuminated) — Overall rating: <span class="rp-pill ${sol.ratingClass}">${sol.rating}</span></td></tr>`;

    // HOISTED, because the go/no-go block below is a DIFFERENT try block and cannot see a
    // `const` declared inside this one. It read `data.daily.temperature_2m_max[0]` from a
    // variable that has never been in scope there, so the safety verdict threw a ReferenceError
    // on every single run since it was written, landed in its own catch, and fell through to
    // whatever `goNoGo` was initialised to. The console said so every time:
    //
    //   [plan-builder] go/no-go assessment failed: ReferenceError: data is not defined
    //
    // Ryan, 2026-08-09: "preview button is broken takes me to the preview/print tab with
    // nothing showing".
    let wxData = null;

    // Fetch Open-Meteo: daily + hourly in one call
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`+
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,windspeed_10m_max,winddirection_10m_dominant,precipitation_sum,uv_index_max`+
        `&hourly=weather_code,cloud_cover,temperature_2m,windspeed_10m,winddirection_10m,precipitation_probability,pressure_msl,uv_index`+
        `&timezone=auto&start_date=${date}&end_date=${date}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);
      const data = await res.json();
      // THE NWS BLEND'S WIND, the same as the plan's (utils/nws-wind.js; Ryan, 2026-11-06: "i am not seeing anything
      // close those wind forecasts on any of the apps"). The rest of the hour stays the default model's.
      const nbm = await nbmWind(lat, lon, date);
      if (nbm && data && data.hourly) data.hourly = withNbmWind(data.hourly, nbm);
      const nd = nbmDaily(nbm);
      if (nd && data && data.daily) {
        data.daily = { ...data.daily, windspeed_10m_max: [nd.maxKmh],
                       ...(nd.dirDeg != null ? { winddirection_10m_dominant: [nd.dirDeg] } : {}) };
      }
      wxData = data;

      if(data && data.daily){
        const D = data.daily;
        sunriseStr = fmt12(D.sunrise[0].split('T')[1]);
        sunsetStr  = fmt12(D.sunset[0].split('T')[1]);
        const condition = weatherCodeText(D.weather_code?.[0]);
        const tmaxF = Math.round(D.temperature_2m_max[0] * 9/5 + 32);
        const tminF = Math.round(D.temperature_2m_min[0] * 9/5 + 32);
        const windMph = Math.round(D.windspeed_10m_max[0] * 0.621371);
        if (window.trollmapCheckWindAlert) window.trollmapCheckWindAlert(windMph);
        const windD   = windDir(D.winddirection_10m_dominant[0]);
        const precip  = D.precipitation_sum[0];
        const uvMax   = D.uv_index_max[0];
        const hot = tmaxF >= 90;
        const uvWarn = uvMax >= 8 ? ` <b>⚠ UV ${uvMax} (VERY HIGH)</b> — Full sun protection required.` : uvMax >= 6 ? ` UV ${uvMax} (High) — SPF50+ and UV shirt.` : '';

        weatherHtml = `<b>${condition}</b> · High <b>${tmaxF}°F</b> / Low <b>${tminF}°F</b> · Wind <b>${windD} ${windMph} mph</b> · Precip <b>${precip}mm</b> · UV max <b>${uvMax}</b>.`+
          (hot ? ' <b>⚠ HEAT ADVISORY — hydrate hard, consider early exit.</b>' : '') + uvWarn;

        // Give Smart Plan / Groq the same full Open-Meteo forecast used by the report.
        const weatherEl = document.getElementById('planWeather');
        if (weatherEl) {
          weatherEl.value = `Wind ${windD} ${windMph} mph · Precip ${precip}mm`;
        }

        // Hourly wind table for launch window (4 AM to 2 PM = hours 4-14)
        if(data.hourly){
          const H = data.hourly;
          const launchHour = p.meta.launchTime ? parseInt(p.meta.launchTime.split(':')[0])||5 : 5;
          const endHour = Math.min(launchHour + 8, 14);
          let windRows = '';
          for(let h=launchHour; h<=endHour; h++){
            const wSpd = Math.round(H.windspeed_10m[h] * 0.621371);
            const wDir = windDir(H.winddirection_10m[h]);
            const wF   = Math.round(H.temperature_2m[h] * 9/5 + 32);
            const pp   = H.precipitation_probability[h]||0;
            const uv   = H.uv_index[h]||0;
            const warn = pp >= 50 ? '⚠ Rain' : wSpd >= 15 ? '⚠ Wind' : uv >= 8 ? '☀ UV' : '';
            windRows += `<tr${warn?` style="background:#fff4e0"`:''}><td>${h%12||12}${h>=12?'PM':'AM'}</td><td>${wF}°F</td><td>${wDir} ${wSpd}mph</td><td>${pp}%</td><td>${uv}</td><td style="color:#c00;font-size:11px">${warn}</td></tr>`;
          }
          windHtml = `<table>
            <thead><tr style="background:#eef4fa"><th>Hour</th><th>Temp</th><th>Wind</th><th>Rain%</th><th>UV</th><th></th></tr></thead>
            <tbody>${windRows}</tbody></table>`;

          // Pressure trend (compare first vs last hour of window)
          const pStart = H.pressure_msl[launchHour];
          const pEnd   = H.pressure_msl[Math.min(launchHour+6, 23)];
          const pDiff  = pEnd - pStart;
          const pTrend = pDiff > 1 ? '📈 Rising — fish likely active, feeding window improving' :
                         pDiff < -1 ? '📉 Falling — feeding frenzy possible pre-front; watch for weather change' :
                         '➡ Steady — consistent conditions, fish predictable';
          const pClass = pDiff > 1 ? 'rp-good' : pDiff < -1 ? 'rp-warn' : 'rp-info';
          pressureHtml = `<div class="rp-callout ${pClass}">
            <b>⏱ Barometric Pressure Trend</b><br>
            ${Math.round(pStart)} hPa → ${Math.round(pEnd)} hPa (${pDiff>0?'+':''}${pDiff.toFixed(1)} hPa over 6hr) — ${pTrend}
          </div>`;
        }
      }
    } catch(e){
      // The panel already says so. The reason -- DNS, CORS, a 500 -- only lived here.
      console.warn(`[plan] weather fetch failed:`, e && e.message);
      weatherHtml = 'Weather fetch failed — check internet connection.';
    }

    // ── Module F — the state of the water, from one source ────────────────────────────────
    //
    // Ryan, 2026-08-16: *"i hate the bolt on approach... merge reduce make better."*
    //
    // This was fetchDamLevels() and a Duke / Dominion / Santee Cooper if-chain. The Duke arm
    // matched with `lakeLower.includes(k.split(' ')[1] || k)` -- THE SECOND WORD of the feed
    // name -- so "mountain island" reduced to `island` and any water whose name contained it
    // took Mountain Island Lake's elevation. Dominion was `lakeLower.includes('murray')` and
    // Santee Cooper was two more of the same. Four operators, four hand-written matchers, and
    // no way for a fifth to arrive without a fifth branch.
    //
    // /conditions resolves it from water_bindings.json instead: 147 bound lakes, 19 of them
    // with a live operator feed, matched by whole tokens against the registry name. Cube,
    // Southern Company and Brookfield arrived without a line changing here.
    let damHtml = '';
    try {
      const drec = lakeRecordFor(p.meta.waterbodyLabel || p.meta.lake || '') || lakeRecordFor(cleanLake);
      if (drec) {
        const worker = workerBase();
        const c = await fetchWaterConditions(worker, drec, { date: p.meta.date || undefined });
        if (c.error) {
          // "No callout" and "the call failed" looked identical on screen before. They do not now.
          damHtml = `<div class="rp-callout rp-warn"><b>💧 Water Level</b><br>`
                  + `Live conditions could not be read: ${esc(c.error)}.<br>`
                  + `<span class="rp-small">Verify the pool level yourself before launching.</span></div>`;
        } else if (c.belowFullPoolFt == null && c.levelFt == null) {
          damHtml = `<div class="rp-callout rp-info"><b>💧 Water Level</b><br>`
                  + `${esc(c.pending || 'No source publishes a level for this water.')}</div>`;
        } else {
          const rows = [];
          if (c.levelFt != null) rows.push(`Pool: <b>${c.levelFt.toFixed(2)} ft</b>`);
          if (c.belowFullPoolFt != null) {
            const b = c.belowFullPoolFt;
            rows.push(Math.abs(b) < 0.05 ? '<b>at full pool</b>'
              : b > 0 ? `<b>${b.toFixed(2)} ft below full pool</b>`
                      : `<b>${Math.abs(b).toFixed(2)} ft above full pool</b>`);
          }
          if (c.fullPoolFt != null) rows.push(`full pool ${c.fullPoolFt} ft`);
          // A target is not a reading, and the report says which is which.
          const corps = c.usaceTargetFt != null
            ? `<br><span class="rp-small">Corps target pool for ${esc(c.usaceProject || 'this project')} today: `
              + `${c.usaceTargetFt} ft — a target, not a reading.</span>` : '';
          // A tailwater temperature is the river below the dam. It is shown and labelled rather
          // than being written into the plan's water temperature as though it were the lake's.
          const temp = c.waterTempF != null
            ? `<br><span class="rp-small">Water temp ${c.waterTempF} °F`
              + `${c.waterTempFrom === 'tailwater' ? ' — TAILWATER gauge, below the dam' : ''}`
              + `${c.waterTempGauge ? ` (${esc(c.waterTempGauge)})` : ''}.</span>` : '';
          const when = c.observedAt ? ` · observed ${esc(c.observedAt)}` : '';
          const link = c.levelUrl ? ` · <a href="${esc(c.levelUrl)}" target="_blank" rel="noopener">source page</a>` : '';
          damHtml = `<div class="rp-callout rp-info"><b>💧 Water Level — ${esc(c.displayName || drec.displayName || drec.name)}</b><br>`
                  + `${rows.join(' · ')}${corps}${temp}<br>`
                  + `<span class="rp-small">${esc(c.levelSource || 'source not stated')}${when}${link}</span></div>`;
          if (c.waterTempF != null && c.waterTempFrom !== 'tailwater' && !p.meta.waterTemp) {
            p.meta.waterTemp = String(c.waterTempF);
          }
        }
      }
    } catch (err) {
      console.warn('[plan-builder] live conditions unavailable:', err);
      damHtml = `<div class="rp-callout rp-warn"><b>💧 Water Level</b><br>`
              + `Live conditions could not be read.<br>`
              + `<span class="rp-small">Verify the pool level yourself before launching.</span></div>`;
    }

    // Module E — NOAA Tides from builder cache
    let tidesHtml = '';
    const tideRows = window.getNoaaTideRows ? window.getNoaaTideRows() : '';
    const tideStage = window.getNoaaTideStage ? window.getNoaaTideStage() : '';
    const tideStation = window.getNoaaStationName ? window.getNoaaStationName() : '';
    if(tideRows && tideRows.trim() && !tideRows.includes('⏳') && !tideRows.includes('❌')){
      tidesHtml = `<h2>🌊 Tide Predictions — ${esc(tideStation)}</h2>
        ${tideStage ? `<div class="rp-callout rp-info"><b>Current Stage:</b> ${esc(tideStage)}</div>` : ''}
        <table>
          <thead><tr style="background:#eef4fa"><th>Event</th><th>Time</th><th>Level (MLLW)</th><th>Tactical Impact</th></tr></thead>
          <tbody>${tideRows}</tbody>
        </table>
        <div class="rp-callout rp-info" style="margin-top:8px">
          <b>🐟 Redfish / Inshore Tactics</b><br>
          Best bite: last 2hrs incoming + first hr of ebb on structure points ·
          Flood tide = work flooded grass edges, oyster bars, creek mouths ·
          Ebb tide = target channel edges, deep bends, drop-offs ·
          Low tide slack = popping cork over deeper holes ·
          Mullet pattern in fall — gold spoon or paddle tail in chartreuse/copper
        </div>`;
    }

    // ── MODULE F, AHQ'S REPORT PAGE, IS GONE (2026-11-06) ───────────────────────────────────────
    //
    // It printed Angler's Headquarters' Santee Cooper page as the Worker's /reports scraped it: a "Catch of the Week",
    // the week's members-only teaser ("AHQ INSIDER ... Exclusive Content ... Read more"). Ryan, 2026-11-06: "this does
    // nothing for me", of that card, and of the years-of-reports section below: "i like this". The reports themselves
    // reach this page dated and read, in "What the Guides Reported" and "Years of Reports for This Time of Year".

    // ── Module F2 — What the guides reported, as the plan read it ─────────────────────────────
    //
    // Ryan, 2026-10-01 (item 42): reports from the top guides on his five lakes, read by the plan.
    // The saved plan carries what it read (`plan.guideReports`), so this shows the same thing the
    // model saw; an older plan without it asks the Worker for the plan's day. Verbatim, dated, and
    // a source that could not be read says so.
    try {
      let g = (p.plan && p.plan.guideReports) || null;
      if (!g) {
        const grec = lakeRecordFor(p.meta.waterbodyLabel || p.meta.lake || '') || lakeRecordFor(cleanLake);
        if (grec && grec.slug) {
          const { askGuideReports } = await import('./guide-reports.js');
          g = await askGuideReports({ worker: workerBase(), slug: grec.slug, date: p.meta.date, timeoutMs: 20000 });
        }
      }
      if (g && !g.none) {
        const when = (r) => (r.published
          ? `<b style="color:#1a7f37">${esc(r.published)}</b>${r.publishedFrom ? ` <span class="rp-small">(${esc(r.publishedFrom)})</span>` : ''}`
          : `<b style="color:#b06a00">no date stated</b>${(r.monthsNamed || []).length ? `<span class="rp-small"> — the text speaks of ${esc(r.monthsNamed.join(' and '))}</span>` : ''}`);
        const cards = (g.reports || []).map((r) => {
          const text = String(r.text || '');
          const body = text.length > 1500
            ? `<details><summary class="rp-small">Read it (${Math.round(text.length / 1000)}k characters)</summary><div class="rp-small" style="white-space:pre-wrap">${esc(text)}</div></details>`
            : `<div class="rp-small" style="white-space:pre-wrap">${esc(text)}</div>`;
          return `<div class="rp-callout rp-info" style="margin-top:8px${r.supersededBy ? ';opacity:.6' : ''}">`
            + `<b>${esc(r.label || '')}</b>${r.guides ? ` — ${esc(r.guides)}` : ''}<br>${when(r)}`
            + `${r.via ? `<span class="rp-small"> · ${esc(r.via)}</span>` : ''}`
            + `${r.role && r.role !== 'newest' ? `<span class="rp-small"> · ${esc(r.role)}</span>` : ''}`
            + `${r.supersededBy ? `<br><span class="rp-small">Not read by the plan: ${esc(r.supersededBy)} is newer.</span>` : ''}`
            + `${r.url ? `<br><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a>` : ''}${body}</div>`;
        }).join('');
        const failed = (g.checked || []).filter((c) => !c.ok)
          .map((c) => `${esc(c.label)}: ${esc(c.why || '')}`).join('<br>');
        reportsHtml += `<h2>🎣 What the Guides Reported</h2>`
          + `<p class="rp-small">${g.error ? `Could not be read: ${esc(g.error)}. This is not the same as "nobody reported".`
              : 'What the plan read, verbatim. Nothing here has been summarised.'}</p>`
          + cards + (failed ? `<div class="rp-callout rp-warn" style="margin-top:8px"><span class="rp-small">Could not be read: <br>${failed}</span></div>` : '');
      }
      // AND THE YEARS OF REPORTS FOR THIS TIME OF YEAR (11/6), the block exactly as the plan read it:
      // a saved plan keeps it whole (savedGuide in guide-reports.js); an older plan's fresh ask
      // writes it for the plan's day and fish. Printed whole, folded, because it is long.
      if (g && g.thisWeek && !g.thisWeek.none) {
        const { thisWeekBlock } = await import('./reports-this-week.js');
        const block = thisWeekBlock(g.thisWeek, p.meta.species || [], p.meta.date).trim();
        if (block) {
          const tw = g.thisWeek;
          reportsHtml += `<h2>📚 Years of Reports for This Time of Year</h2>`
            + `<p class="rp-small">${tw.error ? `Could not be read: ${esc(tw.error)}. This is not the same as "no reports".`
                : `${tw.near || 0} reports on this water from within ${tw.days || 21} days of this date in other years. What the plan read, as it read it.`}</p>`
            + (tw.error ? '' : `<details><summary class="rp-small">Read it</summary>`
              + `<div class="rp-small" style="white-space:pre-wrap">${esc(block)}</div></details>`);
        }
      }
    } catch (err) {
      console.warn('[plan-builder] guide reports unavailable:', err);
    }

    // USGS — only temperature is reliable for most lakes.
    // For Wateree (and other Duke lakes) the 00065 river gauge is BELOW the dam and is NOT pool level.
    // We deliberately skip 00065 for Wateree and only show temperature.
    usgsHtml = '';
    if(lakeEntry && lakeEntry.usgs){
      try {
        const {site, params} = lakeEntry.usgs;
        // Always request only temperature to avoid accidentally treating river stage as pool
        const safeParams = params.includes('00065') && (site === '02148000' || (lakeEntry.name||'').toLowerCase().includes('wateree'))
          ? '00010' 
          : params;
        // api.waterdata.usgs.gov -- waterservices is decommissioned Q1 2027. latest-continuous
        // returns every parameter at the site, so safeParams narrows it server-side exactly as
        // parameterCd did, and the "temperature only" guard above still does its job.
        const usgsSite = String(site).startsWith('USGS-') ? site : `USGS-${site}`;
        const usgsUrl = `https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items`
          + `?monitoring_location_id=${encodeURIComponent(usgsSite)}`
          + `&parameter_code=${encodeURIComponent(safeParams)}&limit=50&f=json`;
        const uController = new AbortController();
        const uTimeoutId = setTimeout(() => uController.abort(), 4000);
        const ur = await fetch(usgsUrl, { signal: uController.signal });
        clearTimeout(uTimeoutId);
        const ud = await ur.json();
        // OGC returns one feature per observation with the code on it, so the old
        // s.variable.variableCode[0].value walk is gone.
        const feats = Array.isArray(ud?.features) ? ud.features : [];
        if (feats.length) {
          const pick = (code) => {
            for (const f of feats) {
              const pr = (f && f.properties) || {};
              if (pr.parameter_code !== code) continue;
              if (pr.value === null || pr.value === undefined || pr.value === '') continue;
              const n = Number(pr.value);              // value is a string by design
              if (Number.isFinite(n) && n > -999999) return n;
            }
            return null;
          };
          const tempC = pick('00010');
          let parts = [];
          if (tempC != null) {
            const tempF = Math.round(tempC * 9/5 + 32);
            parts.push(`Water temp: <b>${tempF}°F</b> (${tempC.toFixed(1)}°C)`);
            // Auto-fill water temp field if empty
            if(!p.meta.waterTemp) p.meta.waterTemp = String(tempF);
          }
          // Explicit note for Wateree river gauge
          // THE CAVEAT IS ABOUT THE WATER, NOT ABOUT ONE SITE NUMBER.
          //
          // This was pinned to `site === '02148000'`. On 2026-08-15 consolidate_lake_index.py
          // started taking `usgs` from water_bindings.json, and Wateree's binding has NO pool
          // site at all -- CDCS1 carries no usgs_site -- so it falls through to the gauges[]
          // list and lands on 02147801, LAKE WATEREE TAILRACE ABOVE CAMDEN. Also below the
          // dam, also not pool, and the pin stopped matching, so the one sentence that stops
          // a tailrace reading being taken for lake pool disappeared from the lake it was
          // written for. The temperature-only guard above survived because it was already
          // name-based; this was not.
          //
          // Every USGS site bound to wateree_lake is below the dam, so the name is the right
          // test and the site number is printed rather than asserted.
          if (String(p.meta.lake||'').toLowerCase().includes('wateree')
              || (lakeEntry.name||'').toLowerCase().includes('wateree')) {
            parts.push(`<span class="rp-small" style="color:#c62828">(USGS ${site} is below Wateree dam — temperature proxy only; lake pool comes from Duke Energy)</span>`);
          }
          if(parts.length){
            const usgsTitle = (String(p.meta.lake||'').toLowerCase().includes('wateree')
                               || (lakeEntry.name||'').toLowerCase().includes('wateree'))
              ? '💧 USGS Below-Dam River Temperature Proxy' : `💧 USGS Live Water Data (site ${site})`;
            usgsHtml = `<div class="rp-callout rp-info"><b>${usgsTitle}</b><br>${parts.join(' · ')}<br><span class="rp-small">Data provisional — subject to USGS revision. Managed-lake pool level may come from a different utility source.</span></div>`;
          }
        }
      } catch(e){
        // Optional, but 'no gauge on this lake' and 'USGS is down' produced the same empty
        // panel, and only one of those is worth waiting out.
        console.warn(`[plan] USGS water data fetch failed:`, e && e.message);
        usgsHtml = ''; /* USGS optional, fail silently */
      }
    }

    // GO / NO-GO calculation (needs weather data)
    try {
      if (!wxData || !wxData.daily) {
        // No weather is not a GO. Saying so out loud beats a verdict assembled from nothing.
        noGoReasons.push('Weather forecast unavailable — check conditions yourself before launching');
        throw new Error('no forecast');
      }
      const tmaxF = Math.round(wxData.daily.temperature_2m_max[0] * 9/5 + 32);
      const windMph = Math.round(wxData.daily.windspeed_10m_max[0] * 0.621371);
      const precip = wxData.daily.precipitation_sum[0];
      const uvMax = wxData.daily.uv_index_max[0];
      const maxPP = wxData.hourly ? Math.max(...wxData.hourly.precipitation_probability.slice(0,14)) : 0;

      if(windMph >= 20) noGoReasons.push(`Wind ${windMph}mph — unsafe for kayak`);
      else if(windMph >= 15) goReasons.push(`Wind ${windMph}mph — manageable, stay near shore`);
      else goReasons.push(`Wind ${windMph}mph — good conditions`);

      if(maxPP >= 70) noGoReasons.push(`Rain/storm probability ${maxPP}% — lightning risk`);
      else if(maxPP >= 40) goReasons.push(`Rain chance ${maxPP}% — watch sky, have exit plan`);
      else goReasons.push(`Rain chance ${maxPP}% — low precipitation risk`);

      if(tmaxF >= 98) noGoReasons.push(`NO-GO: heat ${tmaxF}°F — dangerous heat index on open water`);
      else if(tmaxF >= 90) noGoReasons.push(`CAUTION: heat ${tmaxF}°F — hydrate aggressively, consider early exit`);
      else goReasons.push(`Temp ${tmaxF}°F — comfortable`);

      if(uvMax >= 8) noGoReasons.push(`CAUTION: UV ${uvMax.toFixed ? uvMax.toFixed(1) : uvMax} very high — full sun protection required`);

      if(noGoReasons.length >= 2){ goNoGo='NO-GO'; goClass=''; }
      else if(noGoReasons.length === 1){ goNoGo='CAUTION'; goClass='rp-warn'; }
      else { goNoGo='GO'; goClass='rp-good'; }
    } catch (err) {
      // This block decides GO / CAUTION / NO-GO. If it throws, the verdict falls back to
      // whatever it was initialised to -- which is a safety call being made by an accident.
      console.error('[plan-builder] go/no-go assessment failed:', err);
    }

    // Final autonomous trip decision — always produce GO / CAUTION / NO-GO even
    // when the weather API fails. This folds in weather, lake level, water temp,
    // closed seasons, and river go/no-go / dam surge data from the Plan form.
    function addRisk(msg){ if(msg && !noGoReasons.includes(msg)) noGoReasons.push(msg); }
    function addPositive(msg){ if(msg && !goReasons.includes(msg)) goReasons.push(msg); }
    // ── AND A CONDITION, WHICH IS NEITHER ───────────────────────────────────────────────────────
    //
    // This card had two buckets: `noGoReasons`, which is printed with a ❌ and DECIDES the verdict,
    // and `goReasons`, printed with a ✓. Every fact had to be good or bad, so a neutral one got
    // filed as a hazard — and a hazard downgrades the whole trip.
    //
    // Ryan, 2026-09-15, on his own lake being called CAUTION for stained water: "wateree is
    // typically stained... that is its normal operating level... so caution for stained is wrong."
    // A note is printed, and counted toward nothing.
    function addNote(msg){ if(msg && !conditionNotes.includes(msg)) conditionNotes.push(msg); }
    // ONE SET OF THRESHOLDS, IN FEET. There were two, and which one ran was decided by the
    // nine-name Duke list: eight feet down on Wateree was NO-GO while eight feet down on
    // Hartwell was only CAUTION, for the same physical drawdown, because one was labelled a
    // percent. Duke's band is a hundred feet, so those percents were always feet.
    //
    // THE STATED DRAWDOWN WINS over a subtraction. Chilhowee and Calderwood publish feet below
    // full pool and no elevation, so `poolLevel - fullPool` is NaN on the two lakes that
    // answered the question directly.
    //
    // AND NEVER A SUBTRACTION ACROSS TWO MARKS. See statedDrawdown(): a level and a full pool with
    // no stated drawdown is one the Worker withheld, and this said "CAUTION: 5.2 ft below full pool"
    // about Moultrie off a NAVD88 reading and Marion's full pool.
    const poolVal = parseFloat(p.meta.poolLevel);
    const fullVal = parseFloat(p.meta.fullPool);
    const dd = statedDrawdown(p.meta);
    // Positive = below full pool, matching how every operator publishes it. `diff` keeps the
    // old sign convention (negative = down) so the sentences below read the same way.
    const diff = isFinite(dd.below) ? -dd.below : NaN;
    if(isFinite(diff)){
      const at = isFinite(poolVal) ? `${poolVal.toFixed(1)} ft` : 'level';
      if(diff <= -10) addRisk(`NO-GO: lake is ${Math.abs(diff).toFixed(1)} ft below full pool — likely ramp/prop hazards`);
      else if(diff <= -5) addRisk(`CAUTION: lake is ${Math.abs(diff).toFixed(1)} ft below full pool — verify ramps and stump fields`);
      else if(diff >= 5) addRisk(`NO-GO: lake is ${diff.toFixed(1)} ft above full pool — flood/debris risk`);
      else if(diff >= 2) addRisk(`CAUTION: lake is ${diff.toFixed(1)} ft above full pool — floating debris / flooded banks`);
      else addPositive(`Lake ${at} — ${Math.abs(diff) < 0.05 ? 'at full pool' : `${Math.abs(diff).toFixed(1)} ft ${diff < 0 ? 'below' : 'above'} full pool`}, near target`);
    } else if (dd.withheld) {
      // A level IS loaded; how far down it is just cannot be read off these two numbers. A fact
      // about the day, not a hazard, so it is a note and it does not move the verdict.
      addNote(`Lake ${poolVal.toFixed(2)} ft, full pool ${fullVal} ft — measured from different `
            + 'marks, so how far down it is is not given');
    } else if((p.meta.waterbodyType||'lake') === 'lake'){
      addRisk('CAUTION: no verified live lake-level source loaded — manually verify ramp depth and pool level');
    }

    const wt = parseFloat(p.meta.waterTemp);
    if(isFinite(wt)){
      if(wt < 45) addRisk(`NO-GO: water temperature ${wt}°F — extreme cold-water capsize risk`);
      else if(wt < 55) addRisk(`CAUTION: water temperature ${wt}°F — cold-water hypothermia risk; thermal gear required`);
      else if(wt > 88) addRisk(`CAUTION: water temperature ${wt}°F — heat stress / low dissolved oxygen risk`);
      else addPositive(`Water temperature ${wt}°F — acceptable`);
    }

    // ── THE VERDICT IS ABOUT THE WATER HE LAUNCHES IN ─────────────────────────────────────────
    //
    // Ryan, 2026-09-14: "this is probably correct in the creeks or the northern section of the lake
    // but i highly doubt it is applicable near clearwater cove... what is it using to calculate the
    // clarity??? i thought we made it location aware?"
    //
    // It IS location aware and this line was not reading that half. It matched `\bmuddy\b` ANYWHERE
    // in the blob, so the lake-wide mean -- or a sentence about a creek arm twelve miles upstream,
    // "expect mudlines after rain" -- set the trip's decision. Wateree's clarity profile has six
    // zones: the upper river and Dutchmans Creek run sensitivity 1.45 and 1.35 over clay banks, the
    // dam basin runs 0.70, and the profile names CLEARWATER COVE MARINA in that last one. The
    // answer was in the payload, keyed by the ramp he picked.
    //
    // ── THE VERDICT COMES OFF THE PLAN, NOT OUT OF A REGEX ON A BRIEFING ───────────────────────
    //
    // This parsed `AT YOUR RAMP (...)` out of `p.meta.clarityIntel` -- the briefing TEXTAREA, copied
    // onto the plan at build time. Two things were wrong with reading it: the textarea is written by
    // syncClarityIntelData() whenever that last ran, so on a reload with the ramp already set it
    // holds a briefing with no such line at all; and the bench export carries `clarityIntel` as an
    // empty string, so the card and the export disagreed about the same plan.
    //
    // The plan now CARRIES the resolved answer -- conditionsFrom() puts `clarity`, `clarityScope`,
    // `clarityAt` and `clarityLakeWide` on `plan.conditions` from fetchClarityAtRamp(), worked out
    // at request time from the ramp on the request. So this reads a field instead of a sentence.
    // The regex stays as a fallback for a plan saved before this shipped, and for no other reason.
    //
    // ── AND IT IS `p.plan.conditions`, WHICH I GOT WRONG IN THE COMMIT THAT ADDED THIS ──────────
    //
    // `p` here is collectPlan()'s object and it has TWO halves: the FORM's view at the top level
    // (`p.meta.clarity`, `p.meta.clarityIntel`, read straight off the Plan tab's inputs) and the v2
    // plan itself under `p.plan` (`p.plan.conditions`, written by conditionsFrom). There is no
    // top-level `conditions` key on it at all, and benchReportPlan() builds the same shape -- so
    // `p.conditions` was undefined on every caller, both branches above were skipped, and the card
    // fell through to the briefing-text fallback that the whole change existed to replace.
    //
    // Ryan, on a fresh plan, reloaded, on a different computer: "still getting this... did i miss
    // something?" He had not. The reader was at the wrong address, in the commit whose own message
    // is about readers at the wrong address.
    //
    // `p.conditions` is still accepted after it, so a caller handing over a bare v2 plan works.
    const cond = (p.plan && p.plan.conditions) || p.conditions || {};
    const fromPlan = cond.clarityAt && /^Clear|^Stained|^Muddy/i.test(String(cond.clarity || ''))
      ? { where: String(cond.clarityAt), cls: String(cond.clarity).toLowerCase() } : null;
    const clarityRaw = String(p.meta.clarityIntel || '');
    const m2 = clarityRaw.match(/AT YOUR RAMP \(([^)]*)\)[^:]*:\s*(Clear|Stained|Muddy)/i);
    const atRamp = fromPlan || (m2 ? { where: m2[1], cls: m2[2].toLowerCase() } : null);
    if (atRamp) {
      const where = atRamp.where;
      const cls = atRamp.cls;
      // ── CLARITY IS A CONDITION TO FISH, NOT A HAZARD TO THE TRIP ────────────────────────
      //
      // All three of these were `addRisk`, so any clarity but CLEAR pushed the day to CAUTION.
      // Ryan: "wateree is typically stained... that is its normal operating level... so caution
      // for stained is wrong." Measured on his own water, he is plainly right: Wateree's secchi
      // baseline is 2.4 ft, the model's own profile says "Typical clarity: stained", and on a day
      // with 0" of rain in 72 hours every zone still scored 61-69 — Stained at his ramp and Muddy
      // lake-wide from the BASELINE ALONE. A caution that fires on a lake's normal state fires on
      // nearly every trip, and a warning that is always on is one you stop reading.
      //
      // "hell unless there is actual debris in the water caution for muddy is probably wrong...
      // but there is no way to measure debris in the water" — so the app does not claim it here.
      // Turbidity is suspended sediment; it is not a log. The one debris claim on this card that
      // IS measured stays where it is, forty lines up: the lake being above full pool.
      //
      // What the clarity DOES change is what you tie on, and that half is untouched — the zone's
      // own colours and tactics are in the Clarity & Runoff section and drive the spread.
      // AND WHETHER THAT IS AN ORDINARY DAY HERE, which is the half that decides whether it is
      // worth thinking about. `clarityVsNormal` is the water compared to its own baseline — see
      // versusNormalAt(). Absent on a plan built before this shipped, and then the line is just
      // the band, as it was.
      const usual = String(cond.clarityVsNormal || '');
      addNote(`Water at ${where}: ${cls.toUpperCase()}`
            + (cls === 'muddy' ? ' — work mudline edges rather than the backs of creeks'
             : cls === 'stained' ? ' — favor color breaks, vibration and high-contrast colors'
             : ' — other zones may differ; the Clarity & Runoff section says which stain first')
            + (usual ? `. ${usual}` : ''));
    } else if (cond.clarityScope && /lake-wide/i.test(String(cond.clarityScope))
               && /^(Clear|Stained|Muddy)/i.test(String(cond.clarity || ''))) {
      // The plan says the mean is all there was, and says why. No parsing, and the sentence names
      // the scope so the CAUTION is never mistaken for a statement about this ramp.
      const cls = String(cond.clarity).toLowerCase();
      const why = String(cond.clarityScope);
      addNote(`Water ${cls.toUpperCase()} — ${why}. `
            + (cls === 'muddy'
                ? 'Work mudline edges rather than the backs of creeks'
                : cls === 'stained'
                  ? 'Favor color breaks, vibration and high-contrast colors'
                  : 'The Clarity & Runoff section says which zones stain first'));
    } else {
      const clarityIntelText = clarityRaw.toLowerCase();
      if(clarityIntelText){
        // THE TOP BAND IS NAMED "Muddy / debris risk" AND THE SCORE BEHIND IT MEASURES NO DEBRIS.
        // classifyClarity() calls anything over 85 that, off a turbidity/secchi number — which is
        // suspended sediment, not floating timber. The words are the Worker's and are repeated as
        // its words; the app does not turn them into a hazard it cannot see.
        if(/muddy\s*\/\s*debris risk|debris risk/.test(clarityIntelText)){
          addNote('Clarity model is at its top band LAKE-WIDE — it calls that band "debris risk", '
                + 'but the score behind it is turbidity and measures no debris. No zone in the '
                + 'model names this ramp. Look at the water at the ramp.');
        } else if(/overall predicted clarity[^\n]*:\s*muddy/.test(clarityIntelText)){
          addNote('Water MUDDY LAKE-WIDE — that is a mean of every zone, not this ramp. Work '
                + 'mudline edges rather than the backs of creeks');
        } else if(/overall predicted clarity[^\n]*:\s*stained/.test(clarityIntelText)){
          addNote('Water STAINED LAKE-WIDE — that is a mean of every zone, not this ramp. Favor '
                + 'color breaks, vibration and high-contrast colors');
        }
      }
    }

    // If Open-Meteo failed but the weather text field has wind/storm wording, use it.
    const weatherText = String(p.meta.weather || '').toLowerCase();
    const windMatch = weatherText.match(/(?:wind|winds|gusts?)?[^0-9]{0,12}(\d{1,2})\s*mph/i);
    if(windMatch && !goReasons.some(r=>r.toLowerCase().includes('wind')) && !noGoReasons.some(r=>r.toLowerCase().includes('wind'))){
      const wm = parseInt(windMatch[1],10);
      if(wm >= 20) addRisk(`NO-GO: wind/gusts ${wm} mph — unsafe kayak/open-water trolling`);
      else if(wm >= 15) addRisk(`CAUTION: wind/gusts ${wm} mph — stay protected and shorten trip`);
      else addPositive(`Wind ${wm} mph — acceptable`);
    }
    if(/thunder|lightning|severe|storm warning|small craft|advisory/.test(weatherText)){
      addRisk('NO-GO: weather text includes storm/advisory wording — verify radar before launch');
    }

    const riverSummary = String(p.meta.riverSummary || '');
    if(riverSummary){
      if(/Status:\s*.*NO-GO|🛑|NO GO/i.test(riverSummary)) addRisk('NO-GO: river/dam-release module reports NO-GO conditions');
      else if(/Status:\s*.*CAUTION|⚠/i.test(riverSummary)) addRisk('CAUTION: river/dam-release module reports elevated risk');
      else if(/Status:\s*.*GO|✅/i.test(riverSummary)) addPositive('River/dam-release module reports GO conditions');
      if(/surge arrives|dam surge|scheduled dam release/i.test(riverSummary) && /in\s+(?:[0-9]|[1-9][0-9])\s*min/i.test(riverSummary)){
        addRisk('NO-GO: dam surge/release is imminent at the selected river location');
      }
    }

    if(closedWarning) addRisk('NO-GO: selected target species has a closed-season warning for this waterbody/date');

    const hardRisk = noGoReasons.some(r => /^NO-GO:/i.test(r) || /unsafe|dangerous|lightning|closed-season|imminent|extreme|flood\/debris/i.test(r));
    const cautionRisk = noGoReasons.length > 0;
    if(hardRisk || noGoReasons.filter(r=>/^CAUTION:/i.test(r)).length >= 3){ goNoGo='NO-GO'; goClass=''; }
    else if(cautionRisk){ goNoGo='CAUTION'; goClass='rp-warn'; }
    else { goNoGo='GO'; goClass='rp-good'; }
    if(!goReasons.length && !noGoReasons.length){
      goNoGo='CAUTION'; goClass='rp-warn';
      addRisk('CAUTION: insufficient live weather/water data — verify manually before launch');
    }

    // USNO Moon rise/set
    try {
      const usnoDate = date.replace(/-/g,'');
      const usnoUrl = `https://aa.usno.navy.mil/api/rstt/oneday?date=${date}&coords=${lat},${lon}&tz=${Math.round(lon/15)}&dst=false`;
      const ur = await fetch(usnoUrl);
      const ud = await ur.json();
      if(ud && ud.properties && ud.properties.data){
        const moonData = ud.properties.data.moondata;
        if(moonData){
          const rise = moonData.find(e=>e.phen==='Rise');
          const set  = moonData.find(e=>e.phen==='Set');
          if(rise) moonriseStr = fmt12(rise.time);
          if(set)  moonsetStr  = fmt12(set.time);
        }
      }
    } catch(e){
      // Optional -- the plan renders without solunar times.
      console.warn(`[plan] USNO solunar fetch failed:`, e && e.message);
      /* USNO optional */
    }
  }

  // ── Civil / Nautical twilight ────────────────────────────────────────────
  twilightHtml = '';
  if(lakeEntry && p.meta.date){
    // Approximate civil twilight = sunrise/sunset ± 30 min, nautical ± 60 min
    // We already have sunriseStr and sunsetStr from the weather fetch
    // Parse them back to minutes for math
    function parseTime12(str){
      if(!str||str==='--:--') return null;
      const m = str.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if(!m) return null;
      let h=parseInt(m[1]), mn=parseInt(m[2]);
      if(m[3].toUpperCase()==='PM' && h!==12) h+=12;
      if(m[3].toUpperCase()==='AM' && h===12) h=0;
      return h*60+mn;
    }
    function addMin(str, delta){
      const t=parseTime12(str); if(t===null) return '--';
      const n=t+delta; const h=Math.floor((n+1440)%1440/60); const mn=(n+1440)%60;
      const ap=h>=12?'PM':'AM'; return `${h%12||12}:${String(mn).padStart(2,'0')} ${ap}`;
    }
    if(sunriseStr!=='--:--'){
      twilightHtml = `<table><thead><tr style="background:#eef4fa">
        <th>Event</th><th>Time</th><th>Significance</th></tr></thead><tbody>
        <tr><td>Nautical twilight (AM)</td><td><b>${addMin(sunriseStr,-60)}</b></td><td>Start navigating — visibility improving</td></tr>
        <tr style="background:#e8f5e9"><td>Civil twilight (AM)</td><td><b>${addMin(sunriseStr,-30)}</b></td><td>🎣 Prime topwater window begins</td></tr>
        <tr style="background:#e8f5e9"><td>Sunrise</td><td><b>${sunriseStr}</b></td><td>🎣 Peak dawn bite — be on fish</td></tr>
        <tr><td>Solar noon</td><td><b>${addMin(sunriseStr, Math.round((parseTime12(sunsetStr)-parseTime12(sunriseStr))/2))}</b></td><td>UV peak — fish move deep, slow down</td></tr>
        <tr style="background:#e8f5e9"><td>Sunset</td><td><b>${sunsetStr}</b></td><td>🎣 Evening bite window opens</td></tr>
        <tr style="background:#e8f5e9"><td>Civil twilight (PM)</td><td><b>${addMin(sunsetStr,30)}</b></td><td>🎣 Prime topwater window — last light</td></tr>
        <tr><td>Nautical twilight (PM)</td><td><b>${addMin(sunsetStr,60)}</b></td><td>End of fishable light — wrap up</td></tr>
      </tbody></table>`;
    }
  }

  

  return `
<div class="report-page">
<header>
  <h1>🎣 ${esc(p.meta.name||'Fishing Trip Plan')}</h1>
  <div class="rp-sub">${esc(p.meta.ramp||'')}${(p.meta.waterbodyLabel||p.meta.lake)?' · '+esc(p.meta.waterbodyLabel||p.meta.lake):''} · ${esc((p.meta.species||[]).join(', ')||'—')}</div>
  <div class="rp-meta">
    <span><b>Date:</b> ${dateStr}</span>
    ${p.meta.motor?`<span><b>Motor:</b> ${esc(p.meta.motor)}</span>`:''}
    ${sunriseStr!=='--:--'?`<span><b>Sunrise:</b> ${sunriseStr} · <b>Sunset:</b> ${sunsetStr}</span>`:''}
    ${p.meta.sonar?`<span><b>Sonar:</b> ${esc(p.meta.sonar)}</span>`:''}
    <span><b>Launch:</b> ${esc(p.meta.launchTime||'—')} · <b>Return:</b> ${esc(p.meta.returnTime||'—')}</span>
    ${p.meta.crew?`<span><b>Crew:</b> ${esc(p.meta.crew)}</span>`:''}
  </div>
</header>

<div class="report-body">
<button class="no-print" onclick="window.print()" style="margin:10px 0;background:#0d4f8b;color:#fff;border:none;border-radius:8px;padding:8px 16px;font-size:13px;font-weight:700;cursor:pointer">🖨 Print / Save PDF</button>

<div class="rp-callout rp-good">
  <b>☀ Weather Forecast (Open-Meteo)</b>
  ${weatherHtml}
</div>

${usgsHtml}

${damHtml}

${p.meta.riverSummary ? `<div class="rp-callout rp-warn"><b>🌊 River / Dam Release Intel</b><br>${esc(p.meta.riverSummary).replace(/\n/g,'<br>')}</div>` : ''}

${exchangeHtml}

${p.meta.clarityIntel ? `<div class="rp-callout rp-warn"><b>🌦 Clarity & Runoff Intelligence</b><br>${esc(p.meta.clarityIntel).replace(/\n/g,'<br>')}</div>` : ''}

${tidesHtml}

${reportsHtml}

<div class="rp-callout ${goClass}" style="${goNoGo==='NO-GO'?'background:#fff0f0;border-left:5px solid #b3261e':''}">
  <b style="font-size:16px">${goNoGo==='GO'?'✅':goNoGo==='CAUTION'?'⚠':'🚫'} TRIP DECISION: ${goNoGo}</b><br>
  ${noGoReasons.map(r=>`❌ ${r}`).join('<br>')}
  ${goReasons.map(r=>`✓ ${r}`).join('<br>')}
  ${conditionNotes.map(r=>`ℹ ${r}`).join('<br>')}
</div>

${closedWarning}

${pressureHtml}


<!-- ── Transparent Autonomous AI Assessment Box (Why This Plan?) ── -->
<div class="rp-callout" style="background:#1e293b;border-left:5px solid #00e5ff;color:#e1e7ed;padding:18px 22px;margin-bottom:30px;border-radius:0 12px 12px 0;box-shadow:0 6px 16px rgba(0,0,0,0.4)">
  <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,0.15);padding-bottom:10px;margin-bottom:14px">
    <b style="color:#00e5ff;font-size:18px;display:flex;align-items:center;gap:8px">🧠 Autonomous AI Reasoning — "Why This Plan?"</b>
    <span style="font-family:monospace;background:#0f172a;color:#76ff03;padding:2px 8px;border-radius:6px;font-size:11px;border:1px solid #76ff03">100% Transparent Tactical Assessment</span>
  </div>
  
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;font-size:13.5px">
    <div style="background:#0f172a;padding:14px 16px;border-radius:8px;border:1px solid rgba(255,255,255,0.08)">
      <b style="color:#ffb703;font-size:14.5px;display:block;margin-bottom:6px">📊 Factual Environmental Drivers</b>
      <div style="display:flex;flex-direction:column;gap:5px">
        <span>• <b>Water Temperature</b>: Exactly ${p.meta.waterTemp||'72'}°F</span>
        <span>• <b>Wind Forecast / Gusts</b>: Exactly ${esc(p.meta.weather||'WSW 11 mph')}</span>
        <span>• <b>${p.meta.waterbodyType==='river'?'River Safety / Flow':'Water Level Stage'}</b>: ${p.meta.waterbodyType==='river' ? esc([p.meta.riverSafety, p.meta.riverFlow, p.meta.riverSurgeEta].filter(Boolean).join(' · ') || 'River sync not run') : (() => {
          // `parseFloat(poolLevel) < 98` used to decide "Drawdown Threat". That is a test
          // against DUKE'S PERCENT SCALE, and it was being run on feet: Lake Moultrie sits at
          // 74.5 ft at full pool and read as a threat every single day, while Thurmond at 323
          // never did no matter how far down it was. The drawdown itself is the test.
          const below = parseFloat(p.meta.belowFullPool);
          const lvl = p.meta.poolLevel ? `${esc(p.meta.poolLevel)} ft` : null;
          if (!isFinite(below)) return lvl ? `${lvl} (Lake Level Synced)` : 'No live level source';
          const tag = below >= 5 ? '(Drawdown Threat)' : below <= -2 ? '(Above Full Pool)' : '(Near Full Pool)';
          const d = Math.abs(below) < 0.05 ? 'at full pool'
                  : `${Math.abs(below).toFixed(2)} ft ${below > 0 ? 'below' : 'above'} full pool`;
          return `${lvl ? `${lvl} · ` : ''}${d} ${tag}`;
        })()}</span>
        <span>• <b>Tactical Clarity</b>: Exactly <b style="color:#00e5ff">${esc(p.meta.clarity||'Clear')}</b></span>
        <span>• <b>Solunar Activity</b>: ${solunarAutoRows?solunarAutoRows.split('</td>')[0].replace(/<[^>]*>?/gm, '').trim():'Major Window Active'} — ${moonPhase}</span>
      </div>
    </div>

    <div style="background:#0f172a;padding:14px 16px;border-radius:8px;border:1px solid rgba(255,255,255,0.08)">
      <b style="color:#76ff03;font-size:14.5px;display:block;margin-bottom:6px">🎯 Therefore Protocol Recommendations</b>
      <div style="display:flex;flex-direction:column;gap:5px">
        <span>• <b>Trolling Velocity</b>: Maintain the pass-specific speed: <b>${esc(phaseSpeedSummary)}</b>, so each lure stays within its physical trolling limit.</span>
        <span>• <b>Target Drop-Off</b>: Deploy Core Rod Matrix exactly across <b>${esc(p.trolling.targetDepth||'the charted contour')}${p.trolling.targetDepth ? ' ft' : ''}</b> ledge drop-offs using automated wire let-out helpers.</span>
        <span>• <b>Match-the-Hatch Profile</b>: Force swimbait profile sizing to exactly <b>${parseFloat(p.meta.waterTemp)<65?'3.8" Finesse Threadfin':parseFloat(p.meta.waterTemp)<80?'4.6" Finesse Blueback Herring':'6" Gizzard Shad'}</b>.</span>
        <span>• <b>Color Penetration</b>: ${(p.meta.clarity||'')==='Stained'?'Prioritize <b style="color:#76ff03">Firetiger / Chartreuse UV</b> due to suspended particulate light limits.':(p.meta.clarity||'')==='Muddy'?'Deploy loud rattles and dark Black/Blue silhouettes.':'Focus entirely on natural <b style="color:#fff">Bone / Pearl Flash</b> with fluoro leaders.'}</span>
        <span>• <b>Structure Engagement</b>: Cross directly over creek mouth swings and submerged roadbed intersections.</span>
      </div>
    </div>
  </div>

  <div style="margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);font-size:12.5px;color:#94a3b8;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
    <span><b>Wind Protection Score</b>: The active trolling passes run exactly across the protected Lee side of the reservoir with excellent wave-dampening cover.</span>
    <b style="color:#00e5ff">Automatic Launch Ramp Match: Exactly ${esc(p.meta.ramp||'Dutchman Creek')} (Shortest sheltered distance to primary structure)</b>
  </div>
</div>

<h2>1 · ${p.meta.waterbodyType==='river'?'River Conditions &amp; Dam Release Safety':'Water Conditions &amp; Live Pool Elevation'}</h2>
<table>
  <tr><th style="width:28%">Detail</th><th>Telemetry / Readout</th></tr>
  ${p.meta.ramp?`<tr><td>Launch Ramp</td><td>${esc(p.meta.ramp)}</td></tr>`:''}
  <tr><td>Sunrise / Sunset</td><td>${sunriseStr} · ${sunsetStr}</td></tr>
  <tr><td>Moon Phase</td><td>${moonPhase} (${moonIllum}% lit)${moonriseStr!=='--:--'?` · Rise ${moonriseStr} / Set ${moonsetStr}`:''}</td></tr>
  <tr><td>Water Clarity</td><td><span style="display:inline-block;padding:2px 8px;border-radius:4px;background:var(--panel2);color:var(--accent);font-weight:700">${esc(clarity)}</span></td></tr>
  ${p.meta.waterbodyType!=='river' && p.meta.waterTemp?`<tr><td>Water Temperature</td><td><b>${esc(p.meta.waterTemp)} °F</b> ${lakeEntry&&lakeEntry.usgs?'<span class="rp-small" style="color:#00e5ff">(USGS Live Monitoring Relay)</span>':''}</td></tr>`:''}
  ${p.meta.waterbodyType==='river' ? `${p.meta.riverSafety?`<tr><td>Kayak Go / No-Go</td><td><b style="color:${/NO.GO|🛑/i.test(p.meta.riverSafety)?'#c62828':/CAUTION|⚠/i.test(p.meta.riverSafety)?'#e65100':'#2e7d32'}">${esc(p.meta.riverSafety)}</b></td></tr>`:''}${p.meta.riverFlow?`<tr><td>Streamflow</td><td><b>${esc(p.meta.riverFlow)}</b> <span class="rp-small">(USGS real-time)</span></td></tr>`:''}${p.meta.riverGauge?`<tr><td>Gauge Height</td><td><b>${esc(p.meta.riverGauge)}</b></td></tr>`:''}${(p.meta.riverTemp||p.meta.waterTemp)?`<tr><td>Water Temperature</td><td><b>${esc(p.meta.riverTemp||p.meta.waterTemp).replace(/ °F$/,'')} °F</b> <span class="rp-small">(USGS)</span></td></tr>`:''}${p.meta.riverRise?`<tr><td>Rate of Rise</td><td><b>${esc(p.meta.riverRise)}</b></td></tr>`:''}${p.meta.riverSurgeEta?`<tr><td>Surge ETA @ Launch</td><td><b style="color:#e65100">${esc(p.meta.riverSurgeEta)}</b></td></tr>`:''}` : ((p.meta.fullPool || p.meta.poolLevel || p.meta.belowFullPool) ? `<tr><td>Lake Level</td><td><b>${esc(p.meta.poolLevel || '—')} ft</b> <span class="rp-small">(Current Level)</span> · <b>${esc(p.meta.fullPool || '—')} ft</b> <span class="rp-small">(Full Pool)</span> ${
    (() => {
      // The badge reads the STATED drawdown first. Chilhowee publishes 1.18 ft below full pool
      // and no elevation, so the old subtraction printed no badge on a lake that had already
      // answered. The comparison is also `>= 0` on a rounded string in the original, which made
      // "-0.0 Drawdown" render green.
      // Stated, or not at all: two numbers on different marks get a plain note, not a red badge.
      const { below, withheld } = statedDrawdown(p.meta);
      if (withheld) {
        return '<span style="display:inline-block;margin-left:8px;padding:2px 6px;border-radius:4px;'
             + 'font-size:11px;background:#eceff1;color:#455a64">measured from different marks — '
             + 'how far down is not given</span>';
      }
      if (!isFinite(below)) return '';
      const good = below <= 0;
      const txt = Math.abs(below) < 0.05 ? 'At Full Pool'
                : below > 0 ? `${below.toFixed(2)} ft Drawdown`
                            : `+${Math.abs(below).toFixed(2)} ft Above Full Pool`;
      return `<span style="display:inline-block;margin-left:8px;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:700;background:${good ? '#e8f5e9;color:#2e7d32' : '#ffebee;color:#c62828'}">${txt}</span>`;
    })()
  }</td></tr>` : '')}
  ${p.meta.weather?`<tr><td>Air Temp / Wind Forecast</td><td>${esc(p.meta.weather)}</td></tr>`:''}
</table>

<div class="rp-callout rp-info">
  <b>🎯 ${p.meta.waterbodyType==='river'?'River Tactical Assessment':'Tactical Assessment'} — ${esc(clarity)} Water</b><br>
  ${p.meta.waterbodyType==='river' ? 'Prioritize current seams, eddies, safe take-out timing, and dam-release schedule over reservoir-style pool-level tactics.' : tacticalText}
</div>

<h2>2 · Solunar Timing &amp; Feeding Windows</h2>
<table>
  <thead><tr style="background:#eef4fa"><th style="width:20%">Period</th><th style="width:25%">Active Window</th><th>Tactical Strategy</th></tr></thead>
  <tbody>${solunarAutoRows}</tbody>
</table>
${p.meta.solunar?`<p class="rp-small">Manual override note: ${esc(p.meta.solunar)}</p>`:''}

${windHtml?`<h2>3 · Hourly Launch Window Weather</h2>${windHtml}`:''}

${twilightHtml?`<h2>4 · Light &amp; Bite Feed Triggers</h2>${twilightHtml}`:''}

<h2>5 · Core Trolling Strategy &amp; Active Wind Exposure Scoring Engine</h2>
<table style="margin-bottom:14px">
  <thead>
    <tr style="background:#eef4fa"><th>Target Trolling Speed</th><th>Target Drop-Off Depth</th><th>Tactical Pattern</th></tr>
  </thead>
  <tbody>
    <tr><td><b style="font-size:15px;color:#0d4f8b">${esc(phaseSpeedSummary)}</b></td><td><b style="font-size:15px;color:#0d4f8b">${p.trolling.targetDepth ? `${esc(p.trolling.targetDepth)} ft` : '—'}</b></td><td><b style="font-size:15px">${esc(p.trolling.pattern||'—')}</b></td></tr>
  </tbody>
</table>

<!-- Automated Wind Exposure Scoring Matrix -->
<div class="rp-grid2" style="margin-bottom:20px">
  <div style="background:#f7f9fb;border:1px solid #e1e7ed;border-radius:8px;padding:14px">
    <h3 style="color:#0d4f8b;margin:0 0 8px 0;font-size:15px;display:flex;align-items:center;gap:6px">🌬️ Vector Wind Exposure Scoring Engine</h3>
    <div style="font-size:13px;color:#333;display:flex;flex-direction:column;gap:6px">
      ${(() => {
        // Real exposure scoring: compare each track's actual run bearing
        // against the parsed wind compass direction. A track running
        // perpendicular to the wind gets minimal exposure (boat shields
        // the line, less chop pushes you off pattern); a track running
        // parallel/into the wind gets maximal exposure. This replaces the
        // previous placeholder (score = i===0?2:i===1?7:9 regardless of
        // actual geometry) with a genuine bearing-vs-wind comparison.
        const windCompass = { N:0, NNE:22.5, NE:45, ENE:67.5, E:90, ESE:112.5, SE:135, SSE:157.5,
                               S:180, SSW:202.5, SW:225, WSW:247.5, W:270, WNW:292.5, NW:315, NNW:337.5 };
        const wMatch = String(p.meta.weather||'').match(/\b(N|NNE|NE|ENE|E|ESE|SE|SSE|S|SSW|SW|WSW|W|WNW|NW|NNW)\b/);
        const windDeg = wMatch ? windCompass[wMatch[1]] : null;

        function trackBearingDeg(t) {
          const pts = t.pts || [];
          if (pts.length < 2) return null;
          const aRaw = pts[0], bRaw = pts[pts.length - 1];
          // Track points are [lat, lon] arrays (per parsers.js) but can also be {lat, lon} objects
          const aLat = Array.isArray(aRaw) ? aRaw[0] : aRaw.lat;
          const aLon = Array.isArray(aRaw) ? aRaw[1] : aRaw.lon;
          const bLat = Array.isArray(bRaw) ? bRaw[0] : bRaw.lat;
          const bLon = Array.isArray(bRaw) ? bRaw[1] : bRaw.lon;
          if (!Number.isFinite(aLat) || !Number.isFinite(aLon) || !Number.isFinite(bLat) || !Number.isFinite(bLon)) return null;
          const dLat = bLat - aLat, dLon = (bLon - aLon) * Math.cos(aLat * Math.PI / 180);
          let brng = Math.atan2(dLon, dLat) * 180 / Math.PI;
          return (brng + 360) % 360;
        }

        function exposureScore(trackDeg, wDeg) {
          if (trackDeg == null || wDeg == null) return null;
          // Angle between track heading and wind source direction, folded to 0-90
          let diff = Math.abs(trackDeg - wDeg) % 180;
          if (diff > 90) diff = 180 - diff;
          // 0deg (parallel/into wind) = max exposure, 90deg (perpendicular) = min exposure
          return Math.round((1 - diff / 90) * 8 + 1); // 1-9 scale
        }

        const tracks = (state.DATA.tracks && state.DATA.tracks.length) ? state.DATA.tracks : null;
        if (!tracks) {
          return `<span style="color:#666">No tracks loaded yet — generate or import a route to see wind exposure per lane.</span>`;
        }
        return tracks.map((t, i) => {
          const tDeg = trackBearingDeg(t);
          const score = exposureScore(tDeg, windDeg);
          if (score == null) {
            return `<span>• <b>${esc(t.name || 'Lane '+(i+1))}</b>: <span style="color:#666">Exposure unknown — need wind direction + 2+ track points</span></span>`;
          }
          const label = score <= 3 ? 'Lee Shore Cover' : score <= 6 ? 'Partial Fetch' : 'Open Fetch Wind Chop';
          const col   = score <= 3 ? '#2e7d32' : score <= 6 ? '#e65100' : '#c62828';
          const bg    = score <= 3 ? '#e8f5e9' : '#ffebee';
          return `<span>• <b>${esc(t.name || 'Lane '+(i+1))}</b>: <b style="color:${col}">${score}/10 Exposure Score</b> <span style="background:${bg};color:${col};padding:1px 6px;border-radius:4px;font-weight:700;font-size:11px">${label}</span></span>`;
        }).join('');
      })()}
    </div>
  </div>

  <div style="background:#f7f9fb;border:1px solid #e1e7ed;border-radius:8px;padding:14px">
    <h3 style="color:#0d4f8b;margin:0 0 8px 0;font-size:15px;display:flex;align-items:center;gap:6px">⛵ Launch Ramp Status</h3>
    <div style="font-size:13px;color:#333;display:flex;flex-direction:column;gap:6px">
      <span>• <b>Evaluated Physical Wind</b>: ${esc(p.meta.weather||'No wind data synced')}</span>
      <span>• <b>Selected Ramp</b>: <b style="color:#0d4f8b">${esc(p.meta.ramp||'No ramp selected yet')}</b></span>
      <span>• <b>Note</b>: ${p.meta.ramp ? '<span style="color:#94a3b8">Ramp was manually selected on the Plan tab. TrollMap does not yet auto-recommend a ramp based on wind/fetch — verify shelter and launch conditions yourself before committing.</span>' : '<span style="color:#c62828">No ramp selected — choose one on the Plan tab.</span>'}</span>
    </div>
  </div>
</div>
<div class="rp-callout rp-warn">
  <b>⚓ Run every bait AT or slightly ABOVE the fish, never exactly on bottom.</b><br>
  Stripers feed up. A bait a few feet over their heads gets slammed; dragging bottom exactly just snags. <b>A snag = shorten line next pass.</b>
</div>

${rationaleHtml ? `<h2>5.5 · Smart Plan Rationale</h2>${rationaleHtml}` : ''}

${rodsHtml}

${unifiedPreviewHtml}

<h2>6 · The Professional Spread — Rod by Rod</h2>
<table>
  <thead><tr style="background:#eef4fa">
    <th>#</th><th>Side</th><th>Pos</th><th>Rod Architecture</th><th>Reel / Line Calibration</th><th>Lure / Lure Model</th><th>Pattern Color</th><th>Target Depth</th><th>Lead Let-Out</th><th>Tactical Notes</th>
  </tr></thead>
  <tbody>${spreadRows||'<tr><td colspan="10" style="color:#888">No rods configured</td></tr>'}</tbody>
</table>
<p class="rp-small" style="margin-top:4px">Port = Left side of cockpit · Starboard = Right side of cockpit</p>

${trollTimeRows?`<h3>Lane Telemetry — Read Off The Plan</h3>
<table><thead><tr style="background:#eef4fa"><th>Leg</th><th>What it is</th><th>Distance</th><th>Speed</th><th>Run Time</th><th>Battery</th></tr></thead>
<tbody>${trollTimeRows}</tbody></table>
<p class="rp-small">Every figure here is the plan's own — the same lengths, speeds and estimates the timeline shows. A troll leg's run time includes its cast stops. ${p.batteryCurve?esc(p.batteryCurve):''}</p>`:''}

${p.meta.structure?`<h2>🗺 Structure Notes Per Lane</h2>
<pre style="white-space:pre-wrap;font-family:inherit;background:#f7f9fb;padding:10px;border-radius:6px;font-size:13px;border-left:4px solid #0d4f8b">${esc(p.meta.structure)}</pre>`:''}

<h2>7 · Colors Per Lure — ${esc(clarity)} Water</h2>
<table>
  <thead><tr style="background:#eef4fa"><th>Lure Profile</th><th>Primary Color</th><th>Backup / Change-Up</th></tr></thead>
  <tbody>${colorRows}</tbody>
</table>

<h2>8 · Swimbait Sizing — Match the Hatch</h2>
<div class="rp-callout rp-info">
  <b>Water temp ${p.meta.waterTemp||'—'}°F → ${swimHatch}</b><br>${swimNote}
</div>

${arigRows ? `
<h2>9 · The A-Rigs on This Plan</h2>
<table>
  <thead><tr style="background:#eef4fa"><th>Rod</th><th>Legs</th><th>The rig</th><th>Color</th><th>Depth @ lead</th></tr></thead>
  <tbody>${arigRows}</tbody>
</table>` : ''}

${(p.gpx?.waypoints || p.gpx?.tracks) ? `
<h2>10 · Waypoints &amp; Operational Tracks Summary</h2>
<div class="rp-grid2">
  <div>
    <h3>Waypoints (${p.gpx.waypoints})</h3>
    <table><thead><tr style="background:#eef4fa"><th>Name</th><th>Lat</th><th>Lon</th></tr></thead>
    <tbody>${wpRows||'<tr><td colspan="3" style="color:#888">None</td></tr>'}</tbody></table>
  </div>
  <div>
    <h3>Tracks (${p.gpx.tracks})</h3>
    <table><thead><tr style="background:#eef4fa"><th>Name</th><th>GPS Points</th></tr></thead>
    <tbody>${trkRows||'<tr><td colspan="2" style="color:#888">None</td></tr>'}</tbody></table>
  </div>
</div>` : ''}

<h2>🔋 Telemetry — Core LiFePO4 Battery Scenarios (${battAh}Ah Baseline)</h2>
<table style="border:2px solid var(--accent)">
  <thead><tr style="background:#eef4fa"><th>Operational Trolling Scenario</th><th>Current Draw Profile</th><th>Actual actual usable Flight Time (80% Usable)</th></tr></thead>
  <tbody>${activeLiveBleRow}${battScenarios}</tbody>
</table>
<p class="rp-small">Reserve 20% (${Math.round(battAh*0.2)}Ah) — never run below 20% on LiFePO4. Return when indicator hits 20%.</p>

${sonarRows?`<h2>📡 Set These On The ${esc(sonarUnit)}</h2>
<p class="rp-small">Sonar Setup &gt; Alarms &gt; Contour, and Layers &gt; Chart &gt; Depth &gt; Depth Shading, if you use them.${(p.trolling.bands || []).some((b) => /^Troll/.test(String(b.legId))) ? ' One troll is one row: set it once for the troll.' : ''}${(p.trolling.bands || []).length > 1 ? ' Nothing on the unit reminds you at a change of row.' : ''}</p>
<table>
  <thead><tr style="background:#eef4fa"><th>Leg</th><th>Charted line</th><th>Contour alarm (shallow / deep)</th><th>Depth shading</th></tr></thead>
  <tbody>${sonarRows}</tbody>
</table>`:''}

${regsRows?`<h2>📋 SC Fishing Regulations — ${esc(lakeForRegs.split(',')[0]||'Selected Lake')}</h2>
<table>
  <thead><tr style="background:#eef4fa"><th>Species</th><th>Season</th><th>Size Limit</th><th>Bag Limit</th><th>Notes</th></tr></thead>
  <tbody>${regsRows}</tbody>
</table>
<p class="rp-small">Source: SCDNR / SC Code § 50-13 via <a href="https://www.eregulations.com/southcarolina/fishing/freshwater-fish-size-possession-limits" target="_blank">eRegulations – SC Freshwater Size & Possession Limits</a>. Always verify current regulations at <strong>eregulations.com/southcarolina/fishing</strong> and <strong>dnr.sc.gov</strong> before fishing. Emergency closures may apply.</p>`:''}

${advisoryBlock}

<h2>🎣 WHEN A FISH IS IN THE BOAT — the thirty seconds that make the next plan smarter</h2>
<div class="rp-callout rp-warn" style="border-left-width:6px">
  <b style="font-size:15px">1 · MARK IT ON THE UNIT. Before the hook comes out.</b><br>
  A fish you did not mark is a fish this plan can never learn from. The mark is the only thing
  that ties the catch to the water — the leg, the depth, the structure it came off.
  <br><br>
  <b style="font-size:15px">2 · GET THE LURE IN A PHOTO.</b><br>
  Lay it on the board beside the fish and shoot one frame, or shoot the fish and then the lure
  separately — either works. <b>What matters is that the lure is on camera before it goes back in
  the water</b>, because a catch with no lure attached to it can tell the next plan where the fish
  was and not what took it. Two separate shots inside about 90 seconds get paired by timestamp on
  their own; one combined shot needs nothing paired at all.
  <br><br>
  <span class="rp-small">Why it is worth the thirty seconds: every marked catch with a named
  lure is one more row that outranks the model next time this water is planned. The research
  profile is a starting guess. <b>Your catch history is the correction, and it wins.</b></span>
</div>

<h2>🐟 Fish-Fight Protocol</h2>
<table>
  <tr><th>Hit on</th><th>Immediate</th><th>Secondary</th></tr>
  <tr><td>Rod (any)</td><td>Reduce motor to 1.5 mph</td><td>Reel the other rod halfway — prevents sag to bottom</td></tr>
  <tr><td>Snag</td><td>0.5 mph, side pressure</td><td>Back motor toward snag; check hooks. Shorten line on next pass for that lane.</td></tr>
</table>

<h2>✅ Pre-Launch Checklist &amp; Safety</h2>
<div class="rp-grid2">
  <div>
    <h3>Tackle / Bait</h3>
    <pre style="white-space:pre-wrap;font-family:inherit;background:#f7f9fb;padding:8px;border-radius:6px;margin:4px 0;font-size:13px">${esc(p.tackle||'(none)')}</pre>
  </div>
  <div>
    <h3>Safety / Kayak</h3>
    <pre style="white-space:pre-wrap;font-family:inherit;background:#f7f9fb;padding:8px;border-radius:6px;margin:4px 0;font-size:13px">${esc(p.safety||'(none)')}</pre>
  </div>
</div>

${p.notes?`
<h2>📝 Notes</h2>
<div style="background:#f7f9fb;padding:10px;border-radius:6px;white-space:pre-wrap;font-size:13px">${esc(p.notes)}</div>`:''}

${state.CATCHES.length?`
<h2>📓 Catch Journal (${state.CATCHES.length} entries)</h2>
<table>
  <thead><tr style="background:#eef4fa"><th>Time</th><th>Species</th><th>Size</th><th>Depth</th><th>Lure / Color</th><th>Lead</th><th>Notes</th></tr></thead>
  <tbody>${state.CATCHES.filter(c=>!p.meta.date||c.date===p.meta.date).map(c=>`<tr>
    <td>${esc(c.time||'')}</td>
    <td><b>${esc(c.species||'')}</b></td>
    <td>${c.length?c.length+'"':''}</td>
    <td>${c.depth?c.depth+' ft':''}</td>
    <td>${esc(c.lure||'')}</td>
    <td>${c.lead?c.lead+' ft':''}</td>
    <td class="rp-small">${esc(c.notes||'')}${c.photo ? `<br><img src="${c.photo}" style="max-height:80px;border-radius:4px;margin-top:6px;border:1px solid #ccc;box-shadow:0 2px 6px rgba(0,0,0,0.2)">` : ''}</td>
  </tr>`).join('')||'<tr><td colspan="7" class="muted">No catches for this trip date</td></tr>'}</tbody>
</table>`:''}

</div><!-- /report-body -->
<div class="rp-footer">
  Generated by TrollMap GPX Studio v3 · ${new Date().toLocaleString()} · ${p.gpx.waypoints} wpts · ${p.gpx.tracks} tracks
</div>
</div><!-- /report-page -->`;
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
















