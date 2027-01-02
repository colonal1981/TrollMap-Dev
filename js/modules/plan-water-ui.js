/**
 * plan-water-ui.js — the Water tab. The screen where the fisherman chooses.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE ONE THING THIS FILE IS FOR
 *
 *   > the problem is you keep coding things that should be decided by the conditions not by some
 *   > algorithm
 *
 * So nothing here picks water. It draws what `plan-water.js` measured, writes the reasons beside
 * it, keeps a running total of what the day costs, and gets out of the way. The only thing it
 * ever refuses is the battery, because that is the only thing Ryan said should be able to refuse:
 *
 *   > if they are going to run out of battery because of choice they shouldn't be able to make
 *   > that choice
 *
 * Everything else — a long day, a piece with nothing on it, water outside the band — is said out
 * loud and left to him.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * ALL DOM KNOWLEDGE LIVES HERE
 *
 * `plan-water.js` has no `document` in it and runs its whole path in a test. This file is the
 * boundary. It also owns every piece of SVG, which is where the last version of this went wrong:
 *
 *   `stroke-linecap=round/>` — HTML allows `/` inside an unquoted attribute value, so the tag
 *   never self-closed and 287 paths nested inside one another. It rendered as a single line and
 *   cost an hour of reasoning that one look at getBBox() would have settled.
 *
 * EVERY ATTRIBUTE IN THIS FILE IS QUOTED. Not a style preference — an unquoted one has already
 * eaten an afternoon.
 */

import { state, CF_WORKER_URL } from '../core/state.js';
import { resolveR2Key } from '../data/lake-keys.js';
import { getSeason, seasonNote } from '../data/species-intel.js';
import { depthBandFor, usableAhFrom, researchIntel, describeDepthBand, conditionsFrom, oxygenFloorFt,
         fetchRegistrySpecies, registryIdentity, thermoclineNormFor, saysRiver } from './plan-inputs.js';
import { solunarFor } from '../utils/solunar.js';
import { registryRecordFor } from '../data/access-index.js';
import { packFetcher } from './smart-plan-v2.js';
// THE PACK'S OWN FACTS, DERIVED HERE RATHER THAN READ OUT OF A PROFILE. Pure, and it takes the
// layers this function already fetched. See researchIntel() in plan-inputs.js and
// THE_PROFILE_BECAME_A_CACHE_AND_NOBODY_MOVED_THE_READS_2026-09-01.md.
import { packDerivedFacts } from '../utils/pack-facts.js';
import { fetchForecast,
         fetchWaterState, fetchClarityAtRamp, regulationStateFor,
         detectCoastalZone, fogNote, fetchMovingWater, movingWaterNote } from './plan-preflight.js';
import { lakeSurfaceTemp, poolOffsetFt, belowFullPoolTodayFt } from '../utils/water-conditions.js';
import { woodAsDepth } from '../utils/wood.js';
import { landingsFor } from '../data/launch-reach.js';
import { closureFor } from '../data/landing-closures.js';
import { rampWater, poolsFor, sameWaterLandings, cutOffPool, poolOnlyState, cutOffNote } from '../data/lake-pools.js';
import { closerLanding, closerLandingNote } from './closer-landing.js';
import { askLaunchStatus, launchStatusNote } from './launch-status.js';
import { askGuideReports, savedGuide } from './guide-reports.js';
import { askThisWeek, turnsFromReports, rampsByReports, areasFromReports, endsFromReports, withEnds } from './reports-this-week.js';
import { layAreas, optionLoop, optionLines, runCrankbaits, RUN_MPH, AREA_R_M, hm, landingSaid,
         areasFromCatches, withYourFish, areaCountSaid, startOption, comesStraightIn } from './plan-areas.js';
import { shoreRays, roughLegs } from '../utils/wind-waves.js';
import { inshoreSeasonFor } from '../data/inshore-season.js';
import { seabedHabitatFor } from '../data/seabed-habitat.js';
import { depthSampler, shorelineIndex, waterMask } from './plan-water-index.js';
import { offerWaterAsync, dayCost, dayOrder, priceSpots, waterRange, reasons, TROLL_MPH, TRANSIT_MIN_DEPTH_FT, SPOT_KINDS, todayFt } from './plan-water.js';
import { joinedPiece } from './plan-pieces.js';
import { planFromWater } from './plan-from-water.js';
import { trollShape, asTrolled } from './plan-troll-day.js';
import { marksForPlan } from './garmin-marks.js';
import { readyMarksForTheUnit } from './marks-for-the-unit.js';
import { loadTurnSpots, turnSpotsFor, linesInFor, launchFor } from './turn-spots.js';
import { soundingFeatures } from '../data/his-soundings.js';
import { hisDepthFeatures } from '../utils/his-depths.js';
import { baitFloorFrom } from '../utils/bait-floor.js';
import { getAll as dbGetAll, isReady as dbIsReady } from '../utils/db.js';
import { trollLoopAsync, loopPieces, loopSteps, loopLine, linesSaid, marksAlong, SAME_WATER_M } from './plan-troll-loop.js';
import { ACROSS_M, MIN_ACROSS_M } from './plan-turns.js';
import { hasPosition, oneFishEach } from '../utils/catch-pins.js';
import { DEFAULT_STOP_MIN, DAY_SPARE_MIN } from './plan-assemble.js';
import { buildSmartPlanV2, modelAsker, waterRouter } from './smart-plan-v2.js';
import { claudeFirstAsker } from './claude-bridge.js';
import { poiSpotFeatures, attractorSpotFeatures, dockSpotFeatures, chartedGrid, chartedHazards,
         structureIndex } from './plan-candidates.js';
import { planToTimeline, installTimeline } from './plan-to-timeline.js';
import { renderSmartPlanUI, syncSpread } from './smart-plan-ui.js';
import { lightFactsFrom, patternFactsFrom } from './plan-prompt.js';
import { syncClarityIntelData } from './lake-intel.js';
import { planIssuesHtml } from './plan-issues.js';
import { materialisePlan, HAND_STEER_BAND_FT } from './plan-tracks.js';
import { keepPlan } from '../utils/kept-day.js';
import { loadSessionFromPlan, isEnabled, launchFrom } from './notifications.js';
import { renderAll } from '../core/map-init.js';
import { TACKLE_INVENTORY, lureByName, lureNamed } from '../data/tackle-inventory.js';
import { FISHING_STYLE } from '../data/fishing-style-profile.js';
import { connectionFor, snapEligibleFrom, snapFirst, depthWindow, speedForDepth, LURE_KNOWLEDGE } from '../data/lure-knowledge.js';
const LURE_KNOWLEDGE_SPEED_MIN = (l) => { const k = LURE_KNOWLEDGE[l.type]; return k && k.speed && Number(k.speed.min) > 0 ? Number(k.speed.min) : null; };
import { readInputs, rampCoords, preparePlanInputs, keepToThePool } from './smart-plan-v2-wiring.js';
import { esc } from '../utils/escape.js';
import { stepTimer, timingNote } from '../utils/step-timer.js';
import { tiedOnNow } from '../utils/tied-on.js';
import { boatForPlan } from './on-the-boat-ui.js';
import { hisSonarFor, hisWaterTempFor, loadTrips } from './trip-sonar.js';
import { sonarFloor } from '../utils/trip-summary.js';
// THE WATER HIS OWN FISH WERE OVER (12/27): his trips' fish by the arch pick the water where they can.
import { hisFishWaterFor, fishOverHisWater } from './trip-sonar.js';
import { satelliteSeenFor } from './satellite-seen.js';
import { tempSeenSaid, sweepSeenSaid } from '../utils/satellite-water.js';
import { hisFishWaterSaid } from '../utils/trip-summary.js';
import { pastTheDocks, byTheLane } from '../utils/ramp-line.js';

const $ = (id) => document.getElementById(id);
const mi = (m) => m / 1609.34;
const fmtMi = (m) => `${mi(m).toFixed(mi(m) < 1 ? 2 : 1)} mi`;
const fmtHm = (min) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;

/** Everything the tab is currently looking at. Not on `window`; the module owns it. */
const T = { pieces: [], picked: new Set(), ramp: null, rampName: '', usableAh: 0,
            windowMin: null, band: null, holding: null, sortBy: 'ramp', lake: '', limit: 25,
            spots: [], species: '', r2Key: '', dateStr: '', waterTempF: null,
            launchTime: '', returnTime: '',
            // WHAT THE RESEARCH SAID, carried across the two halves of this tab. findWater()
            // loads the profile; buildFromPicked() is the one that writes the prompt, and they
            // are different functions -- so the profile has to survive the gap or the prompt is
            // written without it. That gap is exactly what shipped.
            intel: null, hazards: [],
            windByHour: null, weatherByHour: null, pickedSpots: new Set(),
            // WHICH KINDS OF SPOT HE WANTS TO SEE. Empty means all of them, which is what it
            // did before there was a filter. See paintSpots().
            spotKinds: new Set(),
            // How many spot rows to draw. 573 ledges behind a fixed 30 is the same trapdoor the
            // kind filter just opened; "show more" steps it.
            spotLimit: 30,
            // The water-depth filter. null means no bound — see inDepthBand().
            depthMin: null, depthMax: null };

// ─────────────────────────────────────────────────────────────────────────────────────────────
// THE STRIP — distance along the water against depth.
//
// Ryan, on the mock: "i liked the graph from depth strip... it really shows where the bottom is
// and where every thing is". It is a sounder screen, which is the one picture he reads without
// thinking, and it exists because a map is a plan view and all of this is vertical.
//
// THREE DEPTHS, THREE KINDS OF KNOWING, AND THEY MUST NOT BE DRAWN THE SAME WAY:
//
//   the bottom   MEASURED    — filled, hard edge. Shallowest within the wander, which is the one
//                              that decides whether a bait clears.
//   the line     MEASURED    — thin dashed. What the chart says under the centreline, drawn ONLY
//                              so the gap to the shallow side stays visible. Nothing decides on it.
//   the fish     RESEARCHED  — shaded band, no edges. A range with a citation, never a number.
//
// There is deliberately no bait curve. That would need a lead and a speed, neither of which
// exists yet at pick time, and: "my sonar isn't going to show where my bait is... i do not have
// live sonar". A crisp line for something never verified is a lie told in a picture.
// ─────────────────────────────────────────────────────────────────────────────────────────────
function strip(p, band, w = 560, h = 96) {
  // Drawn in TODAY'S water, the same as the row above it -- see todayView() in plan-water.js.
  const env = (p.envelope || []).map(tf);
  const step = p.envelopeStepM || 40;
  const n = env.length;
  if (n < 2) return '';
  const real = env.filter((d) => d >= 0);
  const line = (p.envelopeLine || []).map(tf);
  const deepAll = [...real, ...(p.envelopeDeep || []).map(tf).filter((d) => d >= 0),
                   ...(band || [0, 0])];
  const maxFt = Math.max(10, Math.ceil((Math.max(...deepAll) + 4) / 5) * 5);
  const X = (i) => (i / (n - 1)) * w;
  const Y = (ft) => (ft / maxFt) * h;

  // The floor, as a filled area. Uncharted stations BREAK it rather than interpolating across —
  // a smooth line over water nobody sounded is exactly the lie that costs a lure.
  const segs = [];
  let cur = [];
  env.forEach((d, i) => {
    if (d >= 0) cur.push([X(i), Y(d)]);
    else { if (cur.length > 1) segs.push(cur); cur = []; }
  });
  if (cur.length > 1) segs.push(cur);
  const floor = segs.map((s) =>
    `<path d="M ${s[0][0].toFixed(1)} ${h} L ${s.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' L ')} `
    + `L ${s[s.length - 1][0].toFixed(1)} ${h} Z" fill="#1d3b57" stroke="#4a9fd8" stroke-width="1.2" />`).join('');

  // Where nobody sounded it, say so, rather than leaving a gap that reads as deep water.
  const gaps = [];
  let g0 = null;
  env.forEach((d, i) => {
    if (d < 0 && g0 === null) g0 = i;
    if (d >= 0 && g0 !== null) { gaps.push([g0, i]); g0 = null; }
  });
  if (g0 !== null) gaps.push([g0, n - 1]);
  const unch = gaps.map(([a, b]) =>
    `<rect x="${X(a).toFixed(1)}" y="0" width="${Math.max(2, X(b) - X(a)).toFixed(1)}" height="${h}" `
    + `fill="url(#wgHatch)" />`).join('');

  const centre = line.length === n
    ? `<polyline points="${line.map((d, i) => (d >= 0 ? `${X(i).toFixed(1)},${Y(d).toFixed(1)}` : ''))
        .filter(Boolean).join(' ')}" fill="none" stroke="#9fd4ff" stroke-width="1" `
      + `stroke-dasharray="3 3" opacity="0.75" />`
    : '';

  const fish = Array.isArray(band) && band.length === 2
    ? `<rect x="0" y="${Y(band[0]).toFixed(1)}" width="${w}" `
      + `height="${Math.max(1, Y(band[1]) - Y(band[0])).toFixed(1)}" fill="#76ff03" opacity="0.13" />`
    : '';

  // Structure, at the metre it comes up, coloured by whether it is worth fishing. NOT by whether
  // it is a threat — that depends on where it sits against baits that do not exist yet.
  const marks = (p.near || []).filter((q) => q.s != null && q.s <= n * step).map((q) => {
    const x = X(Math.min(n - 1, q.s / step));
    const avoid = q.t === 'hazard' || q.t === 'obstruction';
    return `<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${h}" `
         + `stroke="${avoid ? '#ff5252' : '#ffd54f'}" stroke-width="1" opacity="0.55" />`
         + `<title>${esc(q.t.replace(/_/g, ' '))} — ${Math.round(q.d)} m off the line</title>`;
  }).join('');

  const ticks = [];
  for (let ft = 10; ft < maxFt; ft += 10) {
    ticks.push(`<line x1="0" y1="${Y(ft).toFixed(1)}" x2="${w}" y2="${Y(ft).toFixed(1)}" `
             + `stroke="#2b4a68" stroke-width="0.5" />`
             + `<text x="2" y="${(Y(ft) - 2).toFixed(1)}" font-size="8" fill="#6d8fae">${ft}</text>`);
  }

  return `<svg class="wg-strip" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" `
       + `aria-label="depth along this water">`
       + `<defs><pattern id="wgHatch" width="6" height="6" patternUnits="userSpaceOnUse">`
       + `<path d="M 0 6 L 6 0" stroke="#c98b2e" stroke-width="1" opacity="0.5" /></pattern></defs>`
       + `<rect x="0" y="0" width="${w}" height="${h}" fill="#0d1a2a" />`
       + ticks.join('') + fish + unch + floor + centre + marks
       + `<text x="${w - 3}" y="10" font-size="8" fill="#6d8fae" text-anchor="end">`
       + `${fmtMi(n * step)} · deepest ${maxFt} ft</text></svg>`;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// THE MAP — THE ACTUAL CHART, NOT A BOX WITH LINES IN IT.
//
// Ryan, 2026-08-30: "the whole pickwater concept is broken... i should be able to see the map...
// know what it looks like as i am picking it... not a representation of what is under me the
// actual contours and colors but i dont know how that would work for real." And when it was
// still a black rectangle a day later: "this is useless".
//
// It works, and the reason it works is the annoying part: THIS TAB ALREADY DOWNLOADS THE CHART.
// `depth_areas.geojson` is fetched a few hundred lines below to sample depths with, and the
// picture was thrown away every time -- 6,697 depth-banded polygons for Wateree, which is what a
// Garmin unit draws. The shoreline is already here too. No new fetch, no pipeline change.
//
// CANVAS, NOT SVG. The old map was an SVG of the lane polylines over a filled rect, which was
// fine for 109 paths. The chart is 6,697 filled polygons plus the shoreline plus the lanes, and
// as SVG that is a DOM node per polygon and a repaint per pick.
// ─────────────────────────────────────────────────────────────────────────────────────────────

// Shallow to deep, the way a chart reads: pale sand through to a navy channel. Not a rainbow --
// the point is to see the shape of the bottom at a glance, and a hue ramp hides it.
const DEPTH_STOPS = [[0, '#f4ebd9'], [2, '#e7e2c9'], [5, '#cfe0c8'], [8, '#a9d6ce'],
                     [12, '#7fc6d2'], [18, '#54aecb'], [25, '#3690bc'], [32, '#2472a6'],
                     [42, '#1b578c'], [55, '#143f6e'], [70, '#0e2b52']];
function depthColour(ft) {
  if (!(ft >= 0)) return '#8fb6c4';
  for (let i = DEPTH_STOPS.length - 1; i >= 0; i--) if (ft >= DEPTH_STOPS[i][0]) return DEPTH_STOPS[i][1];
  return DEPTH_STOPS[0][1];
}

/** Fit the listed pieces, then draw the whole chart under them. */
function mapCanvas(w = 560, h = 420) {
  // THE WHEEL ZOOMS AND A DRAG MOVES IT, THE WAY THE MAIN MAP DOES. Ryan, 10/4: "for pickwater to
  // be better i would want the map where i tick lanes to be scrollable with my scroll wheel on my
  // mouse just like the main map is... i think that would fix that issue" -- the issue being "the
  // zoomed out view where i can't even see what i am clicking". Scrolling back out to the whole
  // pick is the way home, so there is no extra button.
  return `<canvas id="wgMap" width="${w}" height="${h}" `
       + `style="width:100%;display:block;border-radius:8px;cursor:pointer"></canvas>`
       + `<div class="wg-dim" style="font-size:11px;margin-top:4px">Scroll to zoom, drag to move.</div>`;
}

/**
 * WHERE THE MAP IS LOOKING. `b` is the whole pick with its air round it (zoom 1); `view` is his
 * zoom and centre from the wheel and the drag, or null for the whole pick. The painter and the
 * mouse both ask this, so a wheel tick that lands before the last one has been painted still
 * zooms about the point under the cursor.
 */
function frameOf(b, view) {
  let { lo0, lo1, la0, la1 } = b;
  if (view && view.z > 1 && view.c) {
    const hl = (lo1 - lo0) / 2 / view.z, hb = (la1 - la0) / 2 / view.z;
    lo0 = view.c[0] - hl; lo1 = view.c[0] + hl; la0 = view.c[1] - hb; la1 = view.c[1] + hb;
  }
  const { w, h } = b;
  const kx = 111320 * Math.cos(((la0 + la1) / 2) * Math.PI / 180), ky = 110540;
  const wM = (lo1 - lo0) * kx, hM = (la1 - la0) * ky;
  const s = Math.min((w - 8) / Math.max(1, wM), (h - 8) / Math.max(1, hM));
  const ox = (w - wM * s) / 2, oy = (h - hM * s) / 2;
  return {
    lo0, lo1, la0, la1, kx, ky, s,
    centre: [(lo0 + lo1) / 2, (la0 + la1) / 2],
    X: (c) => ox + (c[0] - lo0) * kx * s,
    Y: (c) => h - oy - (c[1] - la0) * ky * s,
    at: (px, py) => [lo0 + (px - ox) / (kx * s), la0 + (h - oy - py) / (ky * s)],
  };
}

function paintMap(pieces, picked, ramp) {
  const cv = $('wgMap');
  if (!cv || !cv.getContext) return;
  const all = pieces.flatMap((p) => p.coords || []);
  if (all.length < 2) return;

  const box = cv.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(320, Math.round(box.width)) || 560;
  const h = Math.round(w * 0.75);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.height = h + 'px';
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const lons = all.map((c) => c[0]), lats = all.map((c) => c[1]);
  let lo0 = Math.min(...lons), lo1 = Math.max(...lons);
  let la0 = Math.min(...lats), la1 = Math.max(...lats);
  // A LITTLE AIR ROUND THE PICK. Fitting the listed pieces exactly puts them against the edge
  // with none of the water that makes them mean anything -- the cove a lane sits in is the point.
  const padLo = Math.max((lo1 - lo0) * 0.18, 0.004), padLa = Math.max((la1 - la0) * 0.18, 0.003);
  lo0 -= padLo; lo1 += padLo; la0 -= padLa; la1 += padLa;
  // The whole pick, and then his view of it -- see frameOf().
  T.mapBase = { lo0, lo1, la0, la1, w, h };
  const F = frameOf(T.mapBase, T.view);
  ({ lo0, lo1, la0, la1 } = F);
  const { X, Y } = F;
  T.mapHit = { X, Y, w, h };

  ctx.fillStyle = '#0b1622';
  ctx.fillRect(0, 0, w, h);

  // Cull by bounding box. At cove zoom that is most of the lake skipped, and it is the only
  // reason drawing every depth band on every pick is affordable.
  const inView = (bb) => !(bb[2] < lo0 || bb[0] > lo1 || bb[3] < la0 || bb[1] > la1);
  const ringBox = (r) => {
    let a = 180, b = 90, c = -180, d = -90;
    for (const p of r) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1];
                         if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; }
    return [a, b, c, d];
  };
  const tracePoly = (rings) => {
    ctx.beginPath();
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const x = X(r[i]), y = Y(r[i]);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    }
  };

  for (const f of (T.daFeatures || [])) {
    const g = f.geometry;
    if (!g || g.type !== 'Polygon') continue;
    if (!f._bb) f._bb = ringBox(g.coordinates[0]);
    if (!inView(f._bb)) continue;
    ctx.fillStyle = depthColour(Number((f.properties || {}).depth_max_ft));
    tracePoly(g.coordinates);
    ctx.fill('evenodd');
  }

  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(232,239,244,.45)';
  for (const f of (T.shoreFeatures || [])) {
    const g = f.geometry; if (!g) continue;
    const parts = g.type === 'LineString' ? [g.coordinates]
                : g.type === 'MultiLineString' ? g.coordinates : null;
    if (!parts) continue;
    for (const c of parts) {
      if (c.length < 2) continue;
      if (!inView(ringBox(c))) continue;
      ctx.beginPath();
      for (let i = 0; i < c.length; i++) { const x = X(c[i]), y = Y(c[i]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.stroke();
    }
  }

  // The lanes last, so a pick is never buried under a depth band.
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const p of pieces) {
    const on = picked.has(p.key);
    ctx.lineWidth = on ? 4.5 : 2.4;
    ctx.strokeStyle = on ? '#76ff03' : '#ff9d2e';
    ctx.beginPath();
    const co = p.coords || [];
    for (let i = 0; i < co.length; i++) { const x = X(co[i]), y = Y(co[i]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    // The row number, so the list and the chart are the same object seen twice.
    const mid = co[Math.floor(co.length / 2)];
    const n = T.rowOf && T.rowOf.get(p.key);
    if (mid && n) {
      const x = X(mid), y = Y(mid);
      ctx.fillStyle = on ? '#76ff03' : 'rgba(11,22,34,.82)';
      ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill();
      ctx.fillStyle = on ? '#0b1622' : '#ff9d2e';
      ctx.font = '600 10px ui-monospace, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(n), x, y);
    }
  }

  if (ramp) {
    ctx.beginPath(); ctx.arc(X(ramp), Y(ramp), 5.5, 0, 7);
    ctx.fillStyle = '#ffd54f'; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#0d1a2a'; ctx.stroke();
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// A ROW
// ─────────────────────────────────────────────────────────────────────────────────────────────
/**
 * HOW DEEP THIS WATER IS -- from the water on the line, not from `holdsFt`.
 *
 * `holdsFt` is the shallowest point the whole stretch clears, set by one shoal somewhere along it.
 * Leading a row with it announced a stretch of 17-24 ft water as "8 ft or deeper", which is true
 * and useless. The shoal is still named, as a reason against, because it is what decides how deep
 * he can fish the whole pass -- it is just not what the water IS.
 */
function water(p) {
  const o = corridorOf(p);
  if (!o || o.fromFt == null) return '';
  return o.toFt - o.fromFt >= 2 ? ` of ${o.fromFt}\u2013${o.toFt} ft water`
                                : ` of about ${o.fromFt} ft water`;
}

/**
 * THIS SWEEP'S SURFACE AS LANDSAT LAST SAW IT (12/29, his "Sure" to each sweep's water as seen): the warm and cold water
 * along its line, with the pass's day. Nothing when there is no pass a plan may use.
 */
function seenRow(p) {
  const s = T.satellite && Array.isArray(p.coords) ? sweepSeenSaid(T.satellite, p.coords) : '';
  return s ? `<div class="wg-seen" style="font-size:11px;color:var(--muted);margin:2px 0">${esc(s)}</div>` : '';
}

function row(p, i) {
  const on = T.picked.has(p.key);
  const r = p.reasons || { for: [], against: [] };
  const ramp = p.rampM && T.rampName in p.rampM ? p.rampM[T.rampName] : null;
  return `<div class="wg-row${on ? ' picked' : ''}" data-key="${esc(p.key)}">
    <div class="wg-head">
      <label class="wg-tick"><input type="checkbox" data-pick="${esc(p.key)}"${on ? ' checked' : ''}>
        <b>${i + 1}.</b> ${fmtMi(p.lengthM)}${water(p)}</label>
      <span class="wg-meta">${ramp != null ? `${fmtMi(ramp)} from the ramp · ` : ''}
        ${Math.round(p.lengthM / (TROLL_MPH * 1609.34) * 60)} min to troll it${
        p.partners.length ? ` · ${p.partners.length} to turn onto` : ''}</span>
    </div>
    ${joinsHtml(p)}
    ${strip(p, T.band)}
    ${seenRow(p)}
    <ul class="wg-for">${r.for.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
    <ul class="wg-against">${r.against.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
  </div>`;
}

/**
 * CARRY ON INTO THE NEXT PIECE.
 *
 * Ryan, on three legs the app drew across water he fishes as one line: "blue and purple to me are
 * pretty much one line / see how i routed around that shallow spot and combined the 2 lines...
 * that is how i would fish that."
 *
 * THE COST IS ON THE BUTTON, not inferred from it. A join buys length and can spend bait depth,
 * and which of those matters is the day's call -- "and its not always about the longest line
 * either". So each one says what it makes, what it costs and what it crosses, and the list is in
 * the order joinsFor() ranked them: deepest bait first, which is deepestUsable()'s own ranking.
 *
 * Three at most. A piece with nine joins is a menu, and the row is already long.
 *
 * DIRECTLY UNDER THE TICK, NOT AT THE FOOT OF THE ROW. The first cut put these after both reason
 * lists, so on a lake with 25 rows they sat below every argument for and against every piece.
 * Ryan: "You buried the buttons at the bottom of 25 trolling lanes..." Taking a join is an
 * ALTERNATIVE TO TICKING THIS PIECE -- it is the same decision, made differently -- so it belongs
 * beside the tick and above the evidence, not after it.
 */
function joinsHtml(p) {
  const js = (p.joins || []).slice(0, 3);
  if (!js.length) return '';
  return `<div class="wg-joins">${js.map((j) => {
    const cost = j.costFt > 0 ? ` · costs ${j.costFt} ft of bait depth` : ' · no cost in bait depth';
    // BY ITS ROW NUMBER, and by its length when it is not on screen. A piece can be filtered out
    // by the depth slider or fall past the row limit and still be perfectly joinable, so the
    // button has to be readable either way rather than naming something he cannot look up.
    // ROW NUMBER FIRST, THE LANE'S ID SECOND, because the two are read in different places. The
    // row number is how he finds it in this list; the id is what the map tooltip says when he
    // hovers the line -- which is how he found it at all: "oh they do if i hover over the map".
    // A piece can also be filtered out by the depth slider or fall past the row limit and still
    // be perfectly joinable, so the button stays readable when there is no row to point at.
    const n = T.rowOf && T.rowOf.get(j.otherKey);
    const id = String(j.otherRunId || '').split('#').pop();
    const who = n ? `row ${n} (${id})`
                  : `${id}, a ${fmtMi(j.otherLengthM || 0)} piece not in this list`;
    return `<button type="button" class="wg-join" data-join="${esc(String(j.idx))}">`
         + `carry on into ${esc(who)} — ${fmtMi(j.lengthM)} `
         + `on one ${tf(j.baitFt)} ft bait${cost}`
         + `<span class="wg-join-meta">${j.gapM} m of water between them, ${j.turnDeg}° turn`
         + `${j.floorFt ? `, floor ${tf(j.floorFt.minFt)}\u2013${tf(j.floorFt.maxFt)} ft` : ''}</span>`
         + `</button>`;
  }).join('')}</div>`;
}

/**
 * A CAST SPOT, PRICED BY WHERE IT LANDS.
 *
 * § 6: "A spot inside a chosen route's corridor IS the stop-and-cast, at no extra travel. A spot
 * away from every chosen route is a destination that costs the trip. Same object, priced by where
 * it lands." So the row changes as he ticks water, and `free` is never a property of the spot.
 *
 * How long a spot is worth working is NOT here. § 7 lists it, and it is a fishing judgement with
 * no number behind it -- the model gets the spot and says, or Ryan decides on the water.
 */
function spotRow(s, i) {
  const on = T.pickedSpots.has(s.key);
  const d = s.depthFt != null ? ` · ${Math.round(tf(s.depthFt))} ft` : '';
  const where = s.free
    ? `<span class="wg-ok">on water you picked, ${s.detourM} m off the line</span>`
    : `${fmtMi(s.detourM)} off your nearest picked water`;
  return `<div class="wg-spot${on ? ' picked' : ''}">
    <label class="wg-tick"><input type="checkbox" data-spot="${esc(s.key)}"${on ? ' checked' : ''}>
      <b>${i + 1}.</b> ${esc(s.what)}${d}</label>
    <span class="wg-meta">${where}${s.structureId ? ` · ${esc(s.structureId)}` : ''}</span>
  </div>`;
}

/**
 * One chip per kind of spot actually present, with how many there are.
 *
 * FIVE THOUSAND SPOTS AND A WINDOW ONTO THIRTY OF THEM. Ryan, doing a Pick Water on Wateree:
 * "the entire screen is full of humps and points and no way to find any other structure —
 * 5020 cast spots · 16 on water you have picked · showing 30".
 *
 * The list is ordered free-first then nearest and then cut at 30, which is the right ordering and
 * a trapdoor: whichever kind happens to be commonest near the picked water fills the window, and
 * every other kind is behind it with no way to reach it. Wateree carries humps, ledges, points,
 * coves, creek mouths, timber, brush piles, charted attractors, DNR brushpiles and two kinds of
 * dock line, and eight of those were unreachable.
 *
 * A filter is the whole fix, and the counts have to be on it — "brush pile 41" is the difference
 * between choosing and guessing. Nothing is hidden by default: an empty selection is every kind,
 * exactly as before.
 */
export function spotKindCounts(priced) {
  const by = new Map();
  for (const s of (priced || [])) {
    if (!s || !s.type) continue;
    // THE KIND'S LABEL, NOT THE SPOT'S OWN NAME. A DNR brushpile carries its published name --
    // "Fish Attractor #4 Lake Wateree" -- which is right on a row and absurd on a chip: the
    // filter came up offering a button labelled with one attractor's name and a count of 3,898.
    // SPOT_KINDS is the vocabulary; a spot's `what` is only a fallback for a kind not in it.
    const label = SPOT_KINDS[s.type] || s.what || s.type;
    const e = by.get(s.type) || { type: s.type, what: label, n: 0, free: 0 };
    e.n += 1;
    if (s.free) e.free += 1;
    by.set(s.type, e);
  }
  // Kinds with spots on water already picked lead, then the commonest. A kind with nothing free
  // is still listed -- it is the one he is hunting for when he opens the filter at all.
  return [...by.values()].sort((a, b) => b.free - a.free || b.n - a.n || a.type.localeCompare(b.type));
}

function spotKindChips(priced) {
  const rows = spotKindCounts(priced);
  if (rows.length < 2) return '';      // one kind is not a choice
  const any = T.spotKinds.size > 0;
  return `<div class="wg-kinds">`
    + `<button type="button" data-kind="" class="wg-kind${any ? '' : ' on'}">all ${priced.length}</button>`
    + rows.map((e) => `<button type="button" data-kind="${esc(e.type)}" `
        + `class="wg-kind${T.spotKinds.has(e.type) ? ' on' : ''}${e.free ? ' has-free' : ''}" `
        + `title="${e.free} on water you have picked">${esc(e.what)} ${e.n}`
        + `${e.free ? ` <i>${e.free}</i>` : ''}</button>`).join('')
    + `</div>`;
}

/** The spots, priced against what is currently ticked, best-value first. */
function paintSpots() {
  const el = $('wgSpots');
  if (!el) return [];
  const picked = T.pieces.filter((p) => T.picked.has(p.key));
  const priced = priceSpots(T.spots, picked, { ramp: T.ramp });
  const chips = spotKindChips(priced);
  // The filter narrows WHAT IS LISTED, never what is priced -- the chips' counts and the totals
  // below have to keep describing the whole water or the numbers change meaning under him.
  const shown = T.spotKinds.size ? priced.filter((x) => T.spotKinds.has(x.type)) : priced;
  // Free ones first, then nearest. A spot that costs a mile of paddling is still offered -- § 9,
  // "feasibility is feedback, not a gate" -- it just does not lead.
  const show = shown.slice(0, T.spotLimit);
  const free = priced.filter((x) => x.free).length;
  const filtered = T.spotKinds.size
    ? ` · ${shown.length} of the kind${T.spotKinds.size > 1 ? 's' : ''} you picked` : '';
  const more = shown.length - show.length;
  el.innerHTML = chips
    + `<div class="wg-count">${priced.length} cast spots · ${free} on water you have `
    + `picked${filtered}${more > 0 ? ` · showing ${show.length}` : ''}</div>`
    + (show.length ? show.map(spotRow).join('')
                   : `<div class="wg-dim">Nothing of that kind on this water.</div>`)
    + (more > 0 ? `<button type="button" class="wg-more" data-more="1">`
                + `show ${Math.min(more, 60)} more of ${more}</button>` : '');
  return priced;
}

/** How many stop-and-casts he typed into the box; blank is none asked for (priced as zero). */
/** What the day is not laid into (12/30): his stops, and the last hour of his day (DAY_SPARE_MIN, his). */
function heldBackMin() { return stopsWanted() * DEFAULT_STOP_MIN + DAY_SPARE_MIN; }

function stopsWanted() {
  const raw = ($('wgStops')?.value ?? '').trim();
  if (!raw) return 0;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** The running total. Feedback for everything, refusal for the battery alone. */
function total() {
  const picked = T.pieces.filter((p) => T.picked.has(p.key));
  const el = $('wgTotal');
  if (!el) return null;
  if (!picked.length) {
    el.innerHTML = `<span class="wg-dim">Nothing picked yet. Tick the water you want to fish and `
                 + `this says what the day costs.</span>`;
    return null;
  }
  // THE DAY AS IT WILL BE BUILT, NOT THE CHEAPEST DAY THESE PIECES COULD MAKE. dayOrder() is the
  // same call planFromWater() makes, so the order and the minutes here are the plan's. Ryan's
  // 2026-09-26 Wateree pick read 466 min here and came out at 639: this showed the cheapest
  // ordering while the plan used the search order, and it left out the stops he had asked for.
  const wanted = stopsWanted();
  const trolled = trollOrderOf(picked);
  const od = trolled
    ? (() => {
        // PRICED AS TROLLED: each piece the way the troll runs it, and a gap it trolls is trolling.
        const shape = trollShape(T.trollSteps);
        const run = trolled.map((i) => asTrolled(picked[i], shape.get(picked[i].key)));
        const cost = dayCost(run, { ramp: T.ramp, usableAh: T.usableAh, windowMin: T.windowMin,
                                    windByHour: T.windByHour, stopMin: wanted * DEFAULT_STOP_MIN,
                                    order: run.map((_, i) => i) });
        return { order: trolled, cost, cheapest: cost };
      })()
    : dayOrder(picked, { ramp: T.ramp, usableAh: T.usableAh, windowMin: T.windowMin,
                         windByHour: T.windByHour, stopMin: wanted * DEFAULT_STOP_MIN });
  const d = od.cost;
  // THE MOVING NUMBERS ARE FLOORS AND THEY NOW LOOK LIKE FLOORS.
  //
  // dayCost() prices the deadhead as a straight line — deliberately, because routing every
  // candidate ordering while he is still ticking boxes would be dozens of round trips. That is
  // the right trade and the wrong presentation: "6.2 mi moving · 6h 26m" reads as a measurement.
  // On his 2026-08-11 Wateree day the routed answer was 17.9 mi and 9h 52m.
  //
  // A trailing "+" is the whole fix. It costs one character and it stops the estimate from
  // reading like the answer, which is exactly the failure the note underneath was already trying
  // to prevent in prose and losing to a number set in bold.
  const bits = [
    `<b>${picked.length}</b> piece${picked.length > 1 ? 's' : ''}`,
    `${fmtMi(d.trollM)} trolling`,
    `${fmtMi(d.moveM)}+ moving`,
    `${fmtHm(d.min)}+${wanted ? ` with ${wanted} stop${wanted > 1 ? 's' : ''}` : ''}`,
    `<b>${d.ah} Ah</b> of ${T.usableAh || '?'}`,
  ];
  // WHAT THE ORDER WOULD HAVE TO BE. The refusal is only useful if it comes with the fix, and the
  // fix is almost always an ordering: "yes, if you fish it second instead of last."
  const order = od.order.map((k) => T.pieces.indexOf(picked[k]) + 1).join(' → ');
  const notes = [];
  // SHORTEST-FIRST, and said as that. Ryan, 2026-09-26: "Always shortest-first" -- see dayOrder().
  if (!od.cheapest.fits) {
    notes.push(`<span class="wg-stop">Over the battery — ${esc(od.cheapest.reason)}. `
             + `Shortest order is ${order} and it still does not fit; drop one.</span>`);
  } else {
    notes.push(trolled
      ? `<span class="wg-ok">Trolled in one line, in this order: ${order}.</span>`
      : `<span class="wg-ok">Built shortest-first: ${order}.</span>`);
  }
  if (d.overWindowMin > 0) {
    notes.push(`<span class="wg-warn">${fmtHm(d.overWindowMin)} past your return time — `
             + `that is yours to spend, not a refusal.</span>`);
  }
  // CAST SPOTS ARE PRICED BY WHAT IS TICKED, so they belong in the running total and nowhere else.
  // § 6: "A spot inside a chosen route's corridor IS the stop-and-cast, at no extra travel."
  const free = priceSpots(T.spots, picked, { ramp: T.ramp }).filter((s) => s.free);
  if (free.length) {
    const kinds = {};
    for (const s of free) kinds[s.what] = (kinds[s.what] || 0) + 1;
    const list = Object.entries(kinds).sort((a, b) => b[1] - a[1])
      .map(([w, n]) => `${n} ${w}${n > 1 ? 's' : ''}`).join(', ');
    notes.push(`<span class="wg-ok">${free.length} cast spot${free.length > 1 ? 's' : ''} already `
             + `on this water — ${esc(list)} — so working them costs only the minutes.</span>`);
  } else {
    notes.push(`<span class="wg-dim">No charted cast spots inside this water; anything worth `
             + `stopping on would be a detour.</span>`);
  }
  // WHAT THE TICKED SPOTS ADD. A spot on picked water costs only the minutes spent on it; one
  // off it costs the run out and back, and that is the number worth seeing before committing.
  if (T.pickedSpots.size) {
    const priced = priceSpots(T.spots, picked, { ramp: T.ramp });
    const chosen = priced.filter((x) => T.pickedSpots.has(x.key));
    const away = chosen.filter((x) => !x.free);
    const detourM = away.reduce((a, x) => a + x.detourM * 2, 0);
    notes.push(`<span class="${away.length ? 'wg-warn' : 'wg-ok'}">${chosen.length} cast spot`
             + `${chosen.length > 1 ? 's' : ''} picked — ${chosen.length - away.length} free on `
             + `your water` + (away.length
               ? `, ${away.length} off it costing about ${fmtMi(detourM)} of paddling there and back`
               : `, nothing extra to paddle`) + `.</span>`);
  }
  notes.push(`<span class="wg-dim">Moving distance is straight-line, so it is the optimistic `
           + `number; the plan re-checks it over the water graph.</span>`);
  el.innerHTML = `<div class="wg-sum">${bits.join(' · ')}</div>${notes.join(' ')}`;
  return d;
}

/**
 * The rows currently on screen, in the chosen order.
 *
 * A lake returns 200+ pieces and a list that long is not a choice, it is a haystack. So the list
 * is capped and THE CAP SAYS SO -- see the count under the heading. It is not a filter on quality:
 * the sort is his, and the cap takes the top of whatever he sorted by.
 */
/**
 * THE DEPTH FILTER, AND WHY IT IS THE CORRIDOR AND NOT `holdsFt`.
 *
 * Ryan's first complaint on seeing this tab live, 2026-08-11: "no slider to decide how deep of
 * water to display."
 *
 * The obvious number to filter on is `holdsFt`, and it is the wrong one. `holdsFt` is a THRESHOLD
 * — the shallowest point the whole stretch clears, set by one shoal somewhere along it — so a
 * piece running 22–31 ft of water with a single 18 ft rise reads as "18 ft" and a filter asking
 * for 20 ft and deeper would throw it away. That is water he wants, hidden by its worst metre.
 *
 * `waterRange()` gives the water: the shallowest to the deepest on the line, the same two numbers
 * the plan card prints for the leg. Until 2026-10-01 this was optionality()'s two medians, which
 * stopped being a range once ledge and hump passes ran on into deeper water (a 10 -> 56 -> 14 ft
 * leg read "18.4-28.4 ft"). Ryan, 2026-09-27: "pick water showing the shallowest to deepest is
 * fine". A piece is kept when its water OVERLAPS the asked-for band at all, not when it sits
 * wholly inside — asking for 20–30 ft should still show you a piece running 25–40.
 *
 * Cached on the piece: `shown()` runs on every repaint.
 */
function corridorOf(p) {
  if (p._corr === undefined) {
    // TODAY'S WATER, which is what he picks by -- see todayView() in plan-water.js. The slider,
    // the filter and the row headline all read this, so they agree with the reasons under them.
    const c = waterRange(p);
    p._corr = { ...c, fromFt: tf(c.fromFt), toFt: tf(c.toFt) };
  }
  return p._corr;
}

/** A charted depth as today's water on this lake, or unchanged where no level is published. */
function tf(ft) { return todayFt(ft, T.offsetFt); }

function inDepthBand(p) {
  const lo = T.depthMin, hi = T.depthMax;
  if (lo == null && hi == null) return true;
  const c = corridorOf(p);
  // A piece with no envelope cannot demonstrate its depth, and a filter must not delete water on
  // the strength of a missing measurement — the same rule `charted: null` follows.
  if (c.fromFt == null) return true;
  if (hi != null && c.fromFt > hi) return false;
  if (lo != null && c.toFt < lo) return false;
  return true;
}

function shown() {
  const sorted = [...T.pieces].filter(inDepthBand).sort((a, b) => {
    if (T.sortBy === 'length') return b.lengthM - a.lengthM;
    if (T.sortBy === 'deep') return b.holdsFt - a.holdsFt;
    if (T.sortBy === 'laps') return b.partners.length - a.partners.length || b.lengthM - a.lengthM;
    const x = a.rampM?.[T.rampName] ?? Infinity, y = b.rampM?.[T.rampName] ?? Infinity;
    return x - y;
  });
  // Anything ticked stays visible even if the sort would have pushed it off the end -- a choice
  // that disappears when you change the sort is a choice you cannot check.
  const top = sorted.slice(0, T.limit);
  const keys = new Set(top.map((p) => p.key));
  return top.concat(sorted.filter((p) => T.picked.has(p.key) && !keys.has(p.key)));
}

/**
 * THE SLIDER'S RANGE COMES FROM THE WATER, NOT FROM A NUMBER I PICKED.
 *
 * A 0–100 ft slider on a lake whose deepest corridor is 34 ft spends two thirds of its travel
 * doing nothing, and tells him the lake is shallow before he has looked at anything. The ends are
 * the shallowest and deepest corridor actually present, so every position on it means something —
 * the same rule the rest of this tab follows: if the answer would be a number he has to make up,
 * measure it and show it instead.
 *
 * Built in JS rather than added to index.html so the whole filter is one thing in one file, the
 * way the research picker's toggles are.
 */
function buildDepthFilter() {
  const anchor = $('wgCount');
  if (!anchor || !anchor.parentNode || $('wgDepthBar')) return;
  const bar = document.createElement('div');
  bar.id = 'wgDepthBar';
  bar.style.cssText = 'margin:6px 0;font-size:0.82em;color:var(--muted,#888);display:flex;'
                    + 'align-items:center;gap:8px;flex-wrap:wrap;';
  bar.innerHTML = '<span>Water depth</span>'
    + '<input type="range" id="wgDepthLo" style="width:110px;vertical-align:middle;">'
    + '<input type="range" id="wgDepthHi" style="width:110px;vertical-align:middle;">'
    + '<span id="wgDepthLabel" style="min-width:120px;"></span>'
    + '<button id="wgDepthClear" style="background:none;border:1px solid var(--line,#333);'
    + 'color:var(--muted,#888);border-radius:3px;font-size:0.9em;padding:1px 7px;cursor:pointer;">all</button>';
  anchor.parentNode.insertBefore(bar, anchor.nextSibling);
  const lo = $('wgDepthLo'), hi = $('wgDepthHi');
  const sync = (fromLo) => {
    // The two handles cannot cross. Push the other one rather than clamping the one he is
    // dragging — clamping fights the mouse and feels broken.
    if (+lo.value > +hi.value) { if (fromLo) hi.value = lo.value; else lo.value = hi.value; }
    T.depthMin = +lo.value <= +lo.min ? null : +lo.value;
    T.depthMax = +hi.value >= +hi.max ? null : +hi.value;
    paint();
  };
  lo.addEventListener('input', () => sync(true));
  hi.addEventListener('input', () => sync(false));
  $('wgDepthClear').addEventListener('click', () => {
    lo.value = lo.min; hi.value = hi.max; T.depthMin = null; T.depthMax = null; paint();
  });
}

/** Set the slider's ends from the corridors actually present, and reset it to wide open. */
function fitDepthFilter() {
  buildDepthFilter();
  const lo = $('wgDepthLo'), hi = $('wgDepthHi');
  if (!lo || !hi) return;
  const d = T.pieces.map((p) => corridorOf(p)).filter((c) => c.fromFt != null);
  const bar = $('wgDepthBar');
  if (!d.length) { if (bar) bar.style.display = 'none'; return; }
  if (bar) bar.style.display = 'flex';
  const min = Math.floor(Math.min(...d.map((c) => c.fromFt)));
  const max = Math.ceil(Math.max(...d.map((c) => c.toFt)));
  for (const el of [lo, hi]) { el.min = String(min); el.max = String(max); el.step = '1'; }
  lo.value = String(min); hi.value = String(max);
  T.depthMin = null; T.depthMax = null;
}

function paint() {
  const l = $('wgDepthLabel');
  if (l) {
    l.textContent = (T.depthMin == null && T.depthMax == null)
      ? `all (${$('wgDepthLo')?.min ?? '?'}–${$('wgDepthHi')?.max ?? '?'} ft here)`
      : `${T.depthMin ?? $('wgDepthLo')?.min}–${T.depthMax ?? $('wgDepthHi')?.max} ft`;
  }
  const list = shown();
  // WHICH ROW IS WHICH, so a join can name the piece the way the tab does. Ryan: "your buttons
  // say to carry into x but the numbers dont exist anywhere in the pickwater" -- and they did
  // not: the button was quoting the lane's id out of the chartpack, which appears in no row, no
  // header and no tooltip. Rows are numbered by their position in this list, so the number he
  // reads is the number that has to come back at him.
  T.rowOf = new Map(list.map((p, i) => [p.key, i + 1]));
  const el = $('wgList');
  if (el) el.innerHTML = list.map(row).join('');
  // THE MAP DRAWS WHAT THE LIST DRAWS. Drawing all 211 pieces while listing 12 of them put the
  // whole lake on screen with the twelve invisible inside it -- the map has to answer "where is
  // row 4", and it cannot do that at lake scale.
  const map = $('wgMap')?.parentElement;
  if (map) { map.innerHTML = mapCanvas(); paintMap(list, T.picked, T.ramp); }
  paintSpots();
  const n = $('wgCount');
  if (n) {
    // SAY WHAT THE DEPTH FILTER REMOVED, SEPARATELY FROM WHAT THE CAP REMOVED. They are different
    // kinds of hiding: the cap is "there is more of this", the filter is "you asked me not to
    // show that". Collapsing them into one number is how a filter reads as an empty lake.
    const passing = T.pieces.filter(inDepthBand).length;
    const cut = T.pieces.length - passing;
    const band = (T.depthMin != null || T.depthMax != null)
      ? ` · ${T.depthMin ?? 0}–${T.depthMax ?? '∞'} ft hides ${cut}`
      : '';
    n.textContent = (passing > T.limit
      ? `showing ${T.limit} of ${passing} — change the sort to see different water`
      : `${passing} piece${passing === 1 ? '' : 's'}`) + band;
  }
  total();
}

/** Read the pack, measure the water, put it up. */
export async function findWater() {
  const say = (m, bad) => {
    const s = $('wgStatus');
    if (s) { s.textContent = m; s.style.color = bad ? 'var(--warn)' : 'var(--muted)'; }
  };
  const inp = readInputs();
  if (!inp.lakeName) return say('Pick a lake first', true);
  if (!inp.species.length) return say('Check a species — the band comes from the research', true);

  const r2Key = resolveR2Key(inp.lakeName);
  if (!r2Key) return say(`No chartpack for ${inp.lakeName}`, true);
  // WHERE HE LAUNCHES, if he has set it for this landing (turn-spots.js, 12/5: the Shaw rec area beside Clearwater Cove,
  // "It's not public", so it is his, not the pack's): the day runs out from there and home to there.
  let launchAt = null;
  try { launchAt = launchFor(await loadTurnSpots(), r2Key, inp.rampName); } catch (_) { launchAt = null; }
  const ramp = launchAt || rampCoords(inp.lakeName, inp.rampName);
  if (!ramp) return say('Could not place that ramp', true);

  // ── PICK WATER IS A LAKE THING, AND ON A RIVER IT STOPS HERE ─────────────────────────────────
  //
  // Ryan, 2026-09-17, after being shown that up one bank and back down the other beats every other
  // river shape on his own packs -- 145 holes against 91 for the best single line -- and that 43 of
  // the 57 rivers have a median channel under 80 m, narrower than the corridor his rods cover:
  // "up one side and down the other is probably the right answer... that is probably the easiest...
  // so for rivers pickwater will just not be applicable that is more of a lake thing anyways."
  //
  // THIS TAB'S WHOLE SHAPE IS THE WRONG SHAPE FOR A RIVER. It lays out pieces and he ticks the ones
  // he wants; a river day is ONE path, up until the battery or the clock turns him around and back
  // down the other side, and there is nothing to tick. Offering contour-shaped pieces on moving
  // water is the same wrong object Smart Plan stopped using -- see river-drifts.js.
  //
  // REFUSED BEFORE A SINGLE FETCH, and with the reason, because a tab that quietly produces a worse
  // plan is more expensive than one that says it is the wrong tab. The registry row is already in
  // hand and answers synchronously; Smart Plan asks the same question of the live waterState and
  // both go through saysRiver(), because two spellings of one question is how they would come to
  // disagree about the same water.
  //
  // COASTAL ZONES ARE NOT CAUGHT BY THIS. `feature_type` is river, lake or coastal, and only the
  // first is refused.
  if (saysRiver(registryRecordFor(inp.lakeName))) {
    return say(`${inp.lakeName} is a river — Pick Water lays out pieces to tick, and a river day is `
             + `one path up one side and back down the other. Use Smart Plan for this one.`, true);
  }

  const species = inp.species[0];
  const date = new Date(`${inp.dateStr}T12:00:00`);

  // THE BOOK, BEFORE ANY OF THE REST OF IT. This tab never opened it, until 2026-09-04: Smart Plan
  // refused a closed species and Pick Water laid out five legs for it. Ryan: "both options should
  // have the exact same information and work the exact same way with the exception that v2 the
  // model picks the routes and pickwater i pick the routes." The regulations, the tables the
  // prompt build reads, the research profile and the law are ONE call now, preparePlanInputs() in
  // smart-plan-v2-wiring.js -- the sequence this tab and Smart Plan each wrote out until 2026-09-25.
  say('Checking the regulations…');
  const { researched, legality, roster } = await preparePlanInputs(inp, species, date, ramp);
  if (!legality.legal) {
    return say(`${species} not legal here today — `
             + `${legality.reason || 'closed season or closed water'}`, true);
  }
  // A POOL CUT OFF FROM THE MAIN LAKE, which none of the lake's gauges reads -- same check, same
  // consequence, as the Smart Plan path (cutOffPool() in lake-pools.js). Before the depth band,
  // whose season is decided on the water temperature the form holds.
  const cut = cutOffPool(await poolsFor(r2Key), ramp);
  if (cut) keepToThePool(inp);

  // THE RESEARCHED PROFILE FIRST — the same source the Smart Plan tab reads.
  //
  // This argument was `null`, which meant Pick Water could never reach the research pipeline and
  // fell to SPECIES_BEHAVIOR_V2 for every lake on the card. That table covers FOUR lakes, its
  // `preferredDepth` numbers predate the fish-depth/water-depth split, and on Wateree in summer
  // above 84 F it returns [14, 16] while its own notes on the same object say the thermocline
  // sits at 18-24 ft and the fish drop to its edge. Ryan, 2026-08-11: "the 4 lake hard code needs
  // to go away... that is what the research pipeline is for."
  //
  // Absence is still normal and still silent — `depthBandFor` falls back exactly as before, and
  // says which source it used in `basis`. What changes is that a researched lake now gets its
  // researched answer here as well as there.
  // The trip's date, so an oxygen cast from another month does not cut the band (request 21).
  // AND HIS OWN SONAR OVER IT, when a trip on this water in the last two weeks has fish depths (12/18,
  // trip-summary.js): "the fish depths feeding the next plan on that water". The band it replaces is kept and said.
  const depth = await hisSonarFor(depthBandFor(species, inp.lakeName, getSeason(date, inp.waterTempF),
                                               inp.waterTempF, researched, date),
                                  { lakeName: inp.lakeName, when: date, species });

  say('Reading the pack…');
  const get = packFetcher(CF_WORKER_URL);
  // THREE LAYERS, IN PARALLEL, AND TWO OF THEM ARE OPTIONAL.
  //
  // depth_areas gives which side the bottom rises on; garmin_shoreline gives where the land is.
  // Both already ship in every pack and are already in R2 — no refit and no pipeline change, which
  // I offered twice before checking the bucket. 385 packs carry a shoreline against 543 carrying
  // runs, so the shoreline is genuinely absent a lot and its absence must stay silent rather than
  // become a claim of open water.
  const [fcAll, daFc, slFc, wfAll, stAll, poAll, dkAll, poolsFile, koFc, channelsFile, woodFc] = await Promise.all([
    get(`/${r2Key}/trolling_runs.geojson`),
    get(`/${r2Key}/depth_areas.geojson`).catch(() => null),
    get(`/${r2Key}/garmin_shoreline.geojson`).catch(() => null),
    get(`/${r2Key}/water_features.geojson`).catch(() => null),
    get(`/${r2Key}/structure.geojson`).catch(() => null),
    // SAME GAP AS SMART PLAN, SAME FIX. castSpots() says it in its own comment: "Timber, piles
    // and attractors exist only in near[] and have no such file, so they keep the estimate".
    // They have a file. It is this one, and neither planner was fetching it.
    get(`/${r2Key}/pois.geojson`).catch(() => null),
    // DOCKS. 2,796 of them on Wateree and not one was reachable: groupDocks() chains them by
    // distance along a trolling lane, and this file was never fetched here at all. Ryan: "docks
    // need to be there... they would be a primary target for casting for largemouth".
    get(`/${r2Key}/docks.geojson`).catch(() => null),
    // WHICH WATER THIS RAMP CAN REACH -- Scripts/build_pools.py, lakes only; see lake-pools.js.
    get(`/${r2Key}/pools.json`).catch(() => null),
    // THE WATER BEHIND A DAM'S BUOYS -- Scripts/build_keep_out_zones.py. Most packs have none, and
    // "none" is the answer then, not a failure: trollForMe() just has no zone to keep out of.
    get(`/${r2Key}/keep_out.geojson`).catch(() => null),
    // WHERE EACH LANE RUNS IN A CHANNEL (Scripts/stamp_channels.mjs), the same file Smart Plan reads:
    // one of the things trollForMe()'s options measure water by. A pack without it measures without it.
    get(`/${r2Key}/channels.json`).catch(() => null),
    // THE WOOD HE HAS GONE OVER -- Scripts/build_wood.py. The plan's wood rule reads it (plan-wood.js).
    // Most packs have none, and none is no wood, not a failure.
    get(`/${r2Key}/wood.geojson`).catch(() => null),
  ]);
  // ── THE WATER THIS RAMP LAUNCHES ONTO, AND NOTHING BEHIND A DIKE ──────────────────────────────
  //
  // Ryan, 2026-10-02: *"the app needs to be prevented from running plans from a ramp on a part of
  // the lake the ramp can't access... the ramp needs to be listed so that i can choose to launch
  // from the ramp and plan/fish the accessible area from that ramp"*. From the 99 ramp this page
  // offered 3 pieces on Monticello's Recreational Lake, across SC-99. Every layer a piece or a cast
  // spot comes from is cut to the ramp's own pool here, where the layers land. The depth areas and
  // the shoreline are not: they describe the bottom and the bank, and offer nothing.
  const water = rampWater(poolsFile, ramp);
  const [fc, wfFc, stFc, poFc, dkFc] = [fcAll, wfAll, stAll, poAll, dkAll].map(water.fc);
  if (water.dropped()) {
    console.log(`[pick-water] ${r2Key}: ${water.dropped()} charted features left out, on water `
              + `${water.pool ? `other than the ${water.acres}-acre pool this ramp launches onto`
                              : 'this ramp cannot reach'}`);
  }
  const lanes = (fc && fc.features) || [];
  if (!lanes.length) {
    return say(water.dropped() && ((fcAll && fcAll.features) || []).length
      ? `${inp.lakeName} has no trolling runs on the water ${inp.rampName || 'this ramp'} launches onto`
      : `${inp.lakeName} has no trolling runs in its chartpack`, true);
  }

  // FOUR REASONS A LAKE CAN COME BACK EMPTY, AND THEY WANT FOUR DIFFERENT ANSWERS.
  //
  // The first cut of this collapsed the last three into "every contour here is a closed ring",
  // which was wrong the very first time it fired: Wateree came back empty on 2026-08-11 because
  // R2 was still holding the 2026-08-09 pack, two days before the envelope was stamped. Telling
  // Ryan his lake was all closed rings would have sent him looking at the fitter.
  //
  // So the diagnosis is read off the data rather than assumed.
  const props = lanes.map((f) => (f && f.properties) || {});
  const fitted = props.filter((p) => p.fitted);
  const enveloped = fitted.filter((p) => Array.isArray(p.envelope_ft));
  if (!enveloped.length) {
    const stale = `Re-run the fitter and upload — see FIT_TROLLING_RUNS_RUNBOOK.`;
    return say(!fitted.length
      // Nothing fitted at all. Either the pack predates the fitter, or every lane is a closed
      // ring — and `kept_closed` is by far the commoner of the two: 294,493 lanes card-wide.
      ? `${inp.lakeName}: ${lanes.length} charted lanes, none of them fitted. On a small water `
        + `every contour is usually a ring around the whole pond, and a ring has no two ends to `
        + `troll between. If this lake is not small, its pack predates the fitter. ${stale}`
      // Fitted but no envelope: the pack was fitted BEFORE fe37479 stamped the wander envelope.
      // This is the R2-is-behind case and it is the one that will keep happening until the
      // card-wide upload lands.
      : `${inp.lakeName}: ${fitted.length} fitted lanes but none carry a wander envelope, so this `
        + `pack was fitted before the envelope was measured. The copy in R2 is older than the one `
        + `on the pipeline machine. ${stale}`, true);
  }

  const minM = Math.max(1, Math.round(Number($('wgMinPass')?.value || 0.5) * 1609.34));
  // THE WIND BELONGS TO THE WATER, NOT JUST TO THE BATTERY. A crosswind on a line you steer by
  // hand is a reason against that piece, so the forecast has to be in hand BEFORE the reasons are
  // written. Failure is silence: no forecast means the wind is not mentioned, never mentioned as calm.
  // WHAT THE REGISTRY KNOWS SWIMS HERE. Same source and same fallback as the Smart Plan tab.
  const regRow = registryRecordFor(inp.lakeName);
  const regSpecies = await fetchRegistrySpecies(CF_WORKER_URL, inp.lakeName,
                                                (regRow || {}).state || '', species,
                                                (regRow || {}).slug || '');
  const regId = registryIdentity(regRow);
  say('Checking the forecast…');
  // WHEN THE WATER WAS BEING PULLED (item 46), asked beside the forecast; see fetchMovingWater().
  // Not from a cut-off pool, which those gauges do not read.
  const movingAsk = cut ? null : fetchMovingWater(r2Key, { worker: CF_WORKER_URL }).catch(() => null);
  const forecast = await fetchForecast(inp.lakeName, inp.dateStr,
    { launchTime: inp.launchTime, returnTime: inp.returnTime }).catch(() => null);
  // ── THE CLARITY AT HIS LAUNCH, THE SAME WAY THE OTHER TAB GETS IT ────────────────────────────
  //
  // One prompt, two planners: `clarity` is a field buildPlanRequest reads and both tabs must fill
  // it the same way, or Pick Water plans on the lake-wide mean while Smart Plan plans on his zone.
  // `inp.clarity` is the Water Clarity select, which holds whatever syncClarityIntelData() last
  // wrote — on a reload with the ramp already chosen, the mean. See fetchClarityAtRamp().
  const clarityAtRamp = await fetchClarityAtRamp(inp.lakeName, inp.dateStr,
    { worker: CF_WORKER_URL, rampName: inp.rampName,
      point: ramp ? { lat: ramp[1], lon: ramp[0] } : undefined });
  if (clarityAtRamp && clarityAtRamp.select) inp.clarity = clarityAtRamp.select;
  // ── AND THE BRIEFING ON THE CARD IS REGENERATED WITH THAT RAMP, BEFORE THE PLAN IS COLLECTED ──
  //
  // #planClarityIntel is a snapshot: written whenever syncClarityIntelData last ran, saved into the
  // plan from there, and read back onto the card. It runs on lake change, tab switch, app load and a
  // button — and a restored form fires no change event, so on a reload the only run is at +1000ms
  // while the ramp dropdown is still filling. Ryan had Clearwater Cove selected the whole time and
  // the briefing still carried no line about it, because it was rendered before the box had it.
  //
  // Handed the payload fetchClarityAtRamp already fetched, so this is a re-render and not a second
  // request. Awaited, because collectPlan() reads that textarea.
  if (clarityAtRamp && clarityAtRamp.payload) {
    await syncClarityIntelData({ rampName: inp.rampName, payload: clarityAtRamp.payload })
      .catch((e) => console.warn('[plan] clarity briefing refresh failed:', e && e.message));
  }
  // THE SURFACE AS LANDSAT LAST SAW IT (12/29, his "Sure"), for the prompt and each sweep's row. Null says nothing. No
  // satellite clarity: measured against the state's readings it did no better than the station's own average (satellite-water.js).
  const seenFromSpace = await satelliteSeenFor({ lakeName: inp.lakeName, when: inp.dateStr });
  if (forecast) {
    // The line goes in the form field; the HOURS go to the model. Same two writes the Smart Plan
    // path makes -- `inp.weather` is what conditionsFrom() reads for `conditions.forecast`, and
    // this path was building the reasons off the forecast and then not telling the model there
    // was one.
    inp.weather = forecast.summary;
    const wEl = $('planWeather');
    if (wEl) wEl.value = forecast.summary;
  }

  // SCDNR / NCWRC / GA DNR WRD / TWRA, live from the Worker. Awaited rather than read off
  // gis-toggles' cache: that cache only fills when the map button is clicked, and which layers
  // were toggled first must not decide what a plan can see. Failure is [] and a log.
  const dnrRows = await (window.getFishAttractors?.() ?? Promise.resolve([]))
    .catch((e) => { console.warn('[pick-water] DNR attractor feed unavailable:', e?.message); return []; });
  // Everywhere this pack has charted anything -- the runs, the depth areas, the shoreline, the
  // features, the structure. An attractor outside all of it is on another lake.
  const onWater = chartedGrid([lanes, (daFc && daFc.features) || [], (slFc && slFc.features) || [],
                               (wfFc && wfFc.features) || [], (stFc && stFc.features) || []]);
  const dnrSpots = attractorSpotFeatures(dnrRows, poiSpotFeatures(poFc),
                                         { onWater, where: `pick-water ${r2Key}` })
    .filter(water.keep)
    .map((f) => ({ type: 'dnr_attractor', at: f.geometry.coordinates,
                   what: f.properties.name || 'DNR brushpile' }));
  if (dnrSpots.length) console.log(`[pick-water] ${dnrSpots.length} state attractors listed`);

  // ── TODAY'S LEVEL, BEFORE A SINGLE DEPTH IS WRITTEN ──────────────────────────────────────────
  //
  // Ryan, 2026-09-26, on the Murray day built off this tab: a pass it called 6-15 ft of water was
  // about 1.5-9.5 ft that morning, because the lake was 5.54 ft below full pool and every depth on
  // this page was the chart at full pool. The plan subtracted the drawdown; the page he picked
  // from did not. So the level is read here, and the reasons, the rows, the slider and the depth
  // strips all read today's water. The pieces keep their charted numbers -- see todayView().
  // The same call buildFromPicked() makes. Failure is no offset, which is what a lake with no
  // published level gets too: the charted depths, said to be charted.
  say('Reading the lake level…');
  const lakeState = await fetchWaterState(inp.lakeName, inp.dateStr, {
    worker: CF_WORKER_URL, launchTime: inp.launchTime, species,
    point: ramp ? { lat: ramp[1], lon: ramp[0] } : undefined,
  }).catch(() => null);
  // From a cut-off pool there is no level to read -- see poolOnlyState().
  const levelState = cut ? poolOnlyState(lakeState) : lakeState;
  const offsetFt = poolOffsetFt(levelState);
  T.offsetFt = offsetFt || 0;
  // THE OPERATOR'S ACCESS NOTICES, kept for every landing check below (landing-closures.js; Ryan, 11/22: "The app should
  // be pulling these from duke?"). Empty where the operator publishes none or the read failed.
  T.accessAlerts = lakeState && Array.isArray(lakeState.accessAlerts) ? lakeState.accessAlerts : [];

  say('Measuring the water…');
  // Let the status line paint before the work starts, and keep answering while it runs -- see
  // offerWaterAsync(). Ryan, 2026-09-26: "pickwater is causing the browser to hang".
  await new Promise((res) => setTimeout(res, 0));
  const STEP_SAYS = {
    pieces: 'Measuring the water… which side the bottom rises on',
    sides: 'Measuring the water… which side the bottom rises on',
    joins: 'Measuring the water… where two pieces run on into one',
    reasons: 'Measuring the water… writing the reasons',
    spots: 'Measuring the water… the cast spots',
  };
  // HIS OWN SONAR IN PLACE OF THE CHART where the two disagree (his-depths.js, 12/21: "go ahead and make the changes",
  // after his Dec 22 Wateree plan took his Deep Hit Sticks off for two 19 ft chart stretches): from every trip the PC
  // read, each on the chart's level by its own day's median difference. None where he has no trips here.
  let hisSq = [];
  try {
    if (daFc && Array.isArray(daFc.features) && daFc.features.length) {
      let w = 180, s = 90, e = -180, n = -90;
      for (const f of daFc.features) {
        const r = f && f.geometry && f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : null;
        if (r) for (const p of r) { if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0]; if (p[1] < s) s = p[1]; if (p[1] > n) n = p[1]; }
      }
      hisSq = hisDepthFeatures(await loadTrips(), depthSampler(daFc.features), { bbox: [w, s, e, n] });
    }
  } catch (e) { console.warn('[pick-water] his depths:', e && e.message); hisSq = []; }
  // ONE SAMPLER, KEPT. The joins sound their gaps with it, and so does trollForMe() later. The chart, with his sounder's
  // bottom where it read shallower (his-soundings.js) and his sonar's squares where it disagreed (his-depths.js), so the
  // water a leg is said to cross, and the ceiling its baits get, are the bottom he has measured where he has.
  const depthAt = daFc && daFc.features ? depthSampler([...daFc.features, ...soundingFeatures(r2Key), ...hisSq]) : null;
  let out;
  try {
    out = await offerWaterAsync(lanes, {
      minM,
      fishBandFt: depth ? depth.band : null,
      holding: depth ? depth.holding : null,
      todayOffsetFt: offsetFt,
      windByHour: forecast ? forecast.windByHour : null,
      depthAt,
      // WATER-VERSUS-LAND, COARSE AND FAST. Same layer, a different question -- see waterMask().
      // trimDeadEnd() walks sixteen bearings off every lane end, which the exact sampler cannot
      // afford at sixty microseconds a lookup.
      inWater: daFc && daFc.features ? waterMask(daFc.features) : null,
      shoreIndex: slFc && slFc.features ? shorelineIndex(slFc.features) : null,
      // The real points, coves, creek mouths, humps and ledges, so a cast spot snaps to the thing
      // itself rather than to a guess at where along a lane it sat. See castSpots().
      spotFeatures: [...((wfFc && wfFc.features) || []), ...((stFc && stFc.features) || []),
                     ...poiSpotFeatures(poFc), ...dockSpotFeatures(dkFc)],
      // The state's brushpiles, deduped against the buoys Garmin already charted. Listed whether
      // or not a trolling lane happens to pass one -- see the note in castSpots().
      extraSpots: dnrSpots,
      // Local time, for "the sun is behind the bank from 07:00". getTimezoneOffset() is minutes
      // WEST of UTC and positive for the Americas, so the sign flips — EDT is +240 there and -4
      // here. Taken from the machine because Ryan plans at the computer the night before, on the
      // water he is about to fish.
      dateUTC: Date.UTC(...inp.dateStr.split('-').map((n, i) => (i === 1 ? +n - 1 : +n))),
      tzOffset: -new Date(`${inp.dateStr}T12:00:00`).getTimezoneOffset() / 60,
      ramps: [{ name: inp.rampName || 'launch', lonLat: ramp }],
    }, (step) => { if (STEP_SAYS[step]) say(STEP_SAYS[step]); });
  } catch (e) { return say(e.message, true); }

  Object.assign(T, {
    view: null,                // a new Find water starts at the whole pick
    pieces: out.pieces, spots: out.spots || [], picked: new Set(),
    // HOW FAR BELOW FULL POOL THE LAKE IS, and the record it came from, so the status line can say
    // it and the plan built from these pieces can tell the model the reasons are in today's water.
    offsetFt: offsetFt || 0,
    levelFt: levelState && Number.isFinite(Number(levelState.levelFt)) ? Number(levelState.levelFt) : null,
    fullPoolFt: levelState && Number.isFinite(Number(levelState.fullPoolFt))
      ? Number(levelState.fullPoolFt) : null,
    // THE PACK'S STRUCTURE, INDEXED THE WAY SMART PLAN INDEXES IT, so a mark on a picked leg is
    // pinned where the thing is and not at the point on the line beside it. Same four layers,
    // same order, as smart-plan-v2.js. See legFrom() in plan-from-water.js.
    structures: structureIndex((stFc && stFc.features) || [], (wfFc && wfFc.features) || [],
                               (dkFc && dkFc.features) || [], poiSpotFeatures(poFc)),
    // THE CHART, KEPT RATHER THAN THROWN AWAY. Both were fetched above to measure with and were
    // dropped the moment the numbers came out of them -- which is why the map was a black box.
    // AND HIS OWN SOUNDER'S BOTTOM where it read shallower than the chart (his-soundings.js, 12/5: the humps the Deep Hit
    // Sticks found at 17-19 ft where the chart said 21+), laid over it so the shallower wins and the sweeps keep off them;
    // and the wood, as deep as its top less his 5 ft (wood.js woodAsDepth(), 12/6: "i should be able to troll a lure
    // without loosing it as long as our numbers for how deep it runs are right").
    daFeatures: [...((daFc && daFc.features) || []), ...soundingFeatures(r2Key), ...hisSq,
                 ...woodAsDepth(woodFc, { belowTodayFt: belowFullPoolTodayFt(levelState), offsetFt: offsetFt || 0 })],
    shoreFeatures: (slFc && slFc.features) || [],
    // FOR trollForMe(): the sampler the joins used, the zones a hop may not enter, which lanes are
    // structure chords rather than contours, how often the pack sounded its lanes, and the water the
    // research says the fish are over. A new Find starts the troll over.
    depthAt,
    koFeatures: (koFc && koFc.features) || [],
    // THE WOOD, whole, for the assembler's wood rule when the day is built. See plan-wood.js.
    woodFeatures: (woodFc && woodFc.features) || [],
    // WHAT THE OPTIONS MEASURE WATER BY (plan-options.js): the layers above as this ramp's pool has
    // them, whole -- the lanes with their channel stretches, the structure, the water features, the
    // POIs and the docks.
    packLayers: {
      runs: lanes, channels: (channelsFile && channelsFile.runs) || null,
      structure: (stFc && stFc.features) || [], waterFeatures: (wfFc && wfFc.features) || [],
      pois: (poFc && poFc.features) || [], docks: (dkFc && dkFc.features) || [],
    },
    chordRuns: new Set(lanes.filter((f) => f && f.properties && f.properties.seed_kind)
                            .map((f) => f.properties.id)),
    stepM: (lanes.find((f) => f && f.properties && f.properties.envelope_step_m) || {})
      .properties?.envelope_step_m || 40,
    waterDepthFt: depth && Array.isArray(depth.waterDepthFt) ? depth.waterDepthFt : null,
    trollOrder: null,
    trollSteps: null,
    // A FISH THE RESEARCH DOES NOT PLACE IN THIS WATER -- preparePlanInputs()'s note, for
    // buildFromPicked() to put first on the plan. See the note there.
    roster: roster || null,
    // WHERE TWO OF THESE ARE ONE RUN -- see joinsFor() in plan-pieces.js. Held whole because
    // joinedPiece() indexes into the piece array these were measured against, so the pair and
    // the array have to stay together.
    joins: out.joins || [], joinsTaken: 0, minM: out.minM,
    ramp, rampName: inp.rampName || 'launch',
    species, r2Key, dateStr: inp.dateStr, windByHour: forecast ? forecast.windByHour : null,
    // THE POOL NO GAUGE READS, carried to buildFromPicked(), which reads the water again.
    cutOff: cut,
    // CARRIED FOR THE SEASON, which now asks the water rather than the calendar. findWater()
    // reads the inputs; buildFromPicked() writes the prompt, and without this the second half
    // would fall back to the month on its own -- the two halves of one tab disagreeing about
    // which season it is, which is exactly the class of bug `dateStr` is carried for.
    waterTempF: inp.waterTempF,
    weatherByHour: forecast ? forecast.weatherByHour : null,
    // THE PROFILE'S LIGHT-TAGGED SOURCED FACTS, carried across the same gap `weatherByHour` is
    // carried across: `researched` exists in findWater() and does not exist in buildFromPicked(),
    // which writes the prompt. Selected here, where the profile is.
    lightFacts: lightFactsFrom(researched),
    // AND THE ONES ABOUT WHERE THE FISH SIT, which carry no light word and so have no other way
    // into the prompt. Same gap, same reason, same profile -- see patternFactsFrom().
    patternFacts: patternFactsFrom(researched),
    // WHAT IS CAUGHT INSHORE IN THIS STATE IN THIS WAVE, carried across the same gap: `inp` and
    // `date` exist in findWater() and not in buildFromPicked(), which writes the prompt. The
    // state comes off regulationStateFor(), which is the SAME derivation the legality check above
    // used -- two readers of "which state is this water in" is how they drift.
    inshoreSeason: inshoreSeasonFor(regulationStateFor(inp.lakeName, ramp), species, date),
    // THE ZONE, NOT THE STATE -- the ENC bottom is filed per coastal zone. Null inland,
    // which is exactly when the block must not print.
    seabedHabitat: seabedHabitatFor(detectCoastalZone(inp.lakeName), species),
    launchTime: inp.launchTime, returnTime: inp.returnTime,
    usableAh: usableAhFrom(inp.motor), band: depth ? depth.band : null,
    holding: depth ? depth.holding : null, lake: inp.lakeName,
    // THE WEATHER, BUILT WHERE THE WEATHER IS. `inp`, `ramp` and `forecast` all exist here and
    // none of them do in buildFromPicked(), which is how this path came to send the model a
    // `conditions` object holding one field.
    //
    // conditionsFrom() was private to smart-plan-v2-wiring.js. It is in plan-inputs.js now and
    // both tabs call it, so clarity, water temperature, pool level, the hour-by-hour wind, the
    // sunrise and the solunar windows reach the prompt whichever tab picked the water. The
    // forecast was already fetched twenty lines up -- to write the reasons on the map -- and then
    // not passed on.
    //
    // Solunar was not computed on this path at all; `solunarFor` is pure arithmetic on the date
    // and the ramp position, so it costs nothing and there is no reason one tab should have it.
    conditions: conditionsFrom(inp, ramp, solunarFor(inp.dateStr, ramp[1], ramp[0]), forecast,
                               clarityAtRamp, await movingAsk),
    // Carried on the tab state so buildFromPicked() — which writes the plan and does not have
    // `clarityAtRamp` in scope — can put the resolved verdict on the plan for the card to read.
    clarityAtRamp,
    // And Landsat's surface, for each sweep's row (row()) and the surface line in the prompt (buildFromPicked()).
    satellite: seenFromSpace,
    // The windows themselves, for notifications.js. loadSessionFromPlan() arms the major/minor
    // alerts off this and the Pick Water call handed it `undefined` -- "This path computes no
    // solunar, so it hands over none", which was true and did not have to be.
    solunar: solunarFor(inp.dateStr, ramp[1], ramp[0]),
    // THE WHOLE BAND OBJECT, NOT JUST ITS TWO EASIEST FIELDS.
    //
    // buildFromPicked() calls `describeDepthBand(T.depth, ...)` and NOTHING HAS EVER SET T.depth.
    // `T.depthMin`/`T.depthMax` are the map's depth slider and are a different quantity entirely,
    // so the name looked taken and the object was dropped here instead.
    //
    // describeDepthBand(undefined) does not throw. It returns `ft: null`, `basis: null`,
    // `holding: 'unknown'` and the unknown-holding note -- "The research does not say whether
    // Striped Bass are on the bottom or suspended here in Summer... Treat the depths as less
    // certain than usual." Every Pick Water prompt has carried that sentence, on every lake,
    // including the ones whose profile says `suspended` in a sourced quote -- and the water on
    // screen was picked BY that same holding rule three hundred lines up.
    //
    // `band` and `holding` stay because the map, the strip and reasons() read them by those
    // names; this is the object the prompt needs, which carries `basis`, `generic`,
    // `waterDepthFt` and `sourceQuote` as well.
    depth,
    // DERIVED HERE because this is where the profile, the species and the date all exist. The
    // profile was being loaded twelve lines above, spent on depthBandFor() alone, and dropped.
    // THE CHART THIS PLAN IS BEING BUILT ON, not the chart that was current the day somebody
    // clicked research. stFc, wfFc, daFc and poFc are the layers fetched at the top of this
    // function; the same derivation the research run makes is free here and cannot be stale.
    //
    // NO BOUNDARY AND NO CONTOURS ON PURPOSE. Neither is fetched on a plan run and neither is
    // worth a request: deriveDepthStatistics falls back to a three-band bar when there is no
    // boundary ring, so max and average depth still land, and contours are only consulted for
    // packs that carry no depth areas at all. What is skipped is the shoreline-complexity
    // summary, which the profile keeps supplying where it has one.
    // THE PACK'S FACTS AND THE REGISTRY'S SPECIES, through the one door researchIntel() opens.
    // `regSpecies` is four registry files keyed by this water's slug and is null when the
    // registry cannot identify it -- see fetchRegistrySpecies(). Same call the Smart Plan tab
    // makes; a species list is not a property of which tab picked the water.
    // A CLOSURE, NOT A STRING, AND FOR THE SAME REASON THE SMART PLAN TAB USES ONE.
    //
    // Everything below is known HERE -- the profile, the species, the season, and the pack this
    // function just fetched. The operator's seasonal drawdown is not: fetchWaterState() runs in
    // buildFromPicked(), after the water has been ticked. A string built now cannot carry it, and
    // re-fetching the conditions here to make one would be a second call for a fact the other
    // half already has.
    //
    // THE PACK'S MEASUREMENT WINS OVER THE REGISTRY'S STAMP, and both beat the profile. This tab
    // HAS the depth areas in hand, so where it measured a depth that number is newer than
    // anything the pipeline wrote down.
    // The estimate that runs ONLY where no cast answered -- see thermoclineNormFor().
    thermoclineNormFor: (pf) => thermoclineNormFor(researched, Date.now(), pf),
    // ONE PROMPT, TWO PLANNERS -- the sixth field to come through here after intel,
    // thermoclineNorm, the depth band, hazards and weatherByHour. The bait gate in
    // plan-prompt.js stands on this one number and nothing else; without it Pick Water would
    // keep offering the whole box while Smart Plan filtered it, which is two apps.
    // With the trip's date: a cast only stands for its own month -- see oxygenFloorFt().
    // And not where his own sonar on this water had fish below it (sonarFloor(), trip-summary.js, 12/19).
    oxygenFloorFor: (pf) => sonarFloor(depth, oxygenFloorFt(researched, pf, date)),
    // THE SAME READING getSeason() IS KEYED ON, HANDED TO THE BLOCK THAT NEEDS IT. The squeeze
    // needs the live surface temperature and its provenance -- a tailwater gauge is not the lake
    // and the sentence says so rather than quietly treating it as one.
    intelFor: (extra) => researchIntel(researched, species, getSeason(date, inp.waterTempF),
      Date.now(), (() => {
        const pf = packDerivedFacts({ lakeName: inp.lakeName, structGeo: stFc, featGeo: wfFc,
                                      depthGeo: daFc, poiGeo: poFc,
                                      boundaryGeo: null, contourGeo: null });
        return {
          ...pf,
          ...(regId ? { identity: { ...regId, ...(pf.identity || {}) } } : {}),
          ...(regSpecies ? { biology: regSpecies } : {}),
          ...(extra || {}),
        };
      })(),
      { tempF: inp.waterTempF, tempFrom: inp.waterTempFrom || null, when: date.toISOString() }),
    // THE CHART FIRST, THE RESEARCH SECOND -- same order and same reason as Smart Plan. `poFc` is
    // the pois.geojson this function already fetched for the cast spots.
    // The charted POI layer only -- researchHazards() is gone with the navigation agent.
    hazards: chartedHazards(poFc),
    windowMin: (() => {
      const p = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
      const a = p(inp.launchTime), b = p(inp.returnTime);
      return a != null && b != null && b > a ? b - a : null;
    })(),
  });
  // Re-fit the depth slider to THIS lake before the first paint. A range left over from the
  // previous water would silently hide half of this one.
  fitDepthFilter();
  paint();
  const withLaps = out.pieces.filter((p) => p.partners.length).length;
  const extras = [
    daFc && daFc.features ? null : 'no depth areas, so nothing can say which way the wind sets you',
    slFc && slFc.features ? null : 'no shoreline in this pack, so no lee and no sun-behind-the-bank',
  ].filter(Boolean);
  // WHERE THE DEPTH BAND CAME FROM, SAID OUT LOUD.
  //
  // `depthBandFor` has always returned `basis`, `source` and `generic`, and nothing has ever shown
  // any of them. So a band derived from Ryan's own researched profile and a band read off a
  // four-lake table written by hand looked identical on screen — which is how [14, 16] ft sat in
  // front of him for a week reading like a finding.
  //
  // Ryan, 2026-08-11, on why the band is worth displaying at all: "it is nice to see to confirm
  // that the program/llm gets it right." He cannot confirm a number whose provenance is invisible.
  // 60 of the card's waters carry a verified profile; every other one is still answered from the
  // table, and that difference should be legible at a glance rather than by reading source.
  const bandNote = depth && Array.isArray(depth.band)
    ? ` Fish at ${depth.band[0]}–${depth.band[1]} ft — ${depth.source === 'research'
        ? `your researched profile for ${inp.lakeName}`
        : `${depth.basis}${depth.generic ? ', NOT specific to this lake' : ''}`}.`
    : '';
  say(`${out.laneCount} charted lanes → ${out.pieces.length} pieces of water, `
    + `${withLaps} with somewhere to turn onto. Depths are MINIMUM WATER DEPTH, not bait depth.`
    // WHICH WATER THE NUMBERS ARE. Today's, where the lake publishes a level; the chart's where it
    // does not, and said so rather than left to be assumed.
    // AND THE OFFSET IS THE LAKE AGAINST THE CHART'S OWN LEVEL, not against full pool -- measured
    // on Wateree against his sounder, 2026-09-27; see poolOffsetFt() and js/data/chart-levels.js.
    + (T.offsetFt > 0
      ? ` Every depth here is TODAY'S water: the chart less ${T.offsetFt} ft, the lake's level `
        + `against the level its chart was made at, which his sounder measured.`
      : T.offsetFt < 0
      ? ` Every depth here is TODAY'S water: the chart plus ${-T.offsetFt} ft, because the lake is `
        + `above the level its chart was made at.`
      : ` Depths are Garmin's chart as it stands, not corrected for today's level — the level this `
        + `chart was made at has not been measured on this water, or the lake is at it.`)
    + bandNote
    + (extras.length ? ` — ${extras.join('; ')}.` : ''));
  return out;
}

/** What the picked water is, for the plan to be built from. */
/** The water he ticked, in the order the app would fish it. Exported so a test can read it. */
export function pickedWater() {
  const picked = T.pieces.filter((p) => T.picked.has(p.key));
  const order = trollOrderOf(picked) || dayOrder(picked, { ramp: T.ramp, usableAh: T.usableAh,
                                                           windowMin: T.windowMin,
                                                           windByHour: T.windByHour }).order;
  return { lake: T.lake, ramp: T.ramp, rampName: T.rampName, band: T.band, holding: T.holding,
           order, pieces: order.map((i) => picked[i]), spots: T.spots };
}

/**
 * The troll's order as indexes into `picked`, while what is ticked is still exactly the set
 * trollForMe() ticked; otherwise null, and the tab goes back to shortest-first.
 */
function trollOrderOf(picked) {
  const order = T.trollOrder;
  if (!Array.isArray(order) || order.length !== picked.length) return null;
  const at = new Map(picked.map((p, i) => [p.key, i]));
  const idx = order.map((k) => at.get(k));
  return idx.every((i) => i !== undefined) ? idx : null;
}

/**
 * THE DAY TROLLED THE WAY HE TROLLS IT: one line from the ramp and back. See plan-troll-loop.js.
 *
 * Ryan, 2026-10-03: *"my problem is i am basically having to draw out how i troll for every lake we
 * talk about... there doesn't seem to be an automated way to troll"*. The first answer strung Find
 * water's pieces end to end (trollDay(), plan-troll-day.js); on his Wateree day for 10/4 that was
 * fifteen pieces laddered back and forth over one strip -- *"how is this one continuous troll? this is
 * just joining a bunch of random lines together... there are double backs and sharp turns... doesn't
 * start or end at the ramp at all"*. His own unit's log for his four Wateree days, and the loop he drew
 * round Moultrie's dam basin, are what this builds instead: loops from the ramp, out along one edge
 * and back on other water, on the contour one steering band deeper than the deepest bait needs, and
 * where there is a choice, past the most of his own catches of the day's species, then the most
 * charted structure.
 *
 * WHAT IT TAKES FROM THE TAB, and nothing new:
 *   the deepest bait  the deep edge of the fish band (the spread is stacked through the band and the
 *                     deepest rod touches first); on a day the research puts the fish ON THE BOTTOM,
 *                     the band's shallow edge. Compared with TODAY'S water, as everything on this tab is.
 *   what to pass      his catches of this species in the journal, and the cast spots Find water listed.
 *   where to turn     a spot or a piece he ticked: a loop turns there.
 *   the guide's water what the research says the fish are over (`waterDepthFt`) is SAID, never a gate.
 *
 * The loop's legs go into the list as pieces L1, L2... ticked, in order, with how the troll runs them,
 * so "Build the day" builds it the way every picked day is built. Every tick stays his to change.
 */
/** "2 h 10 min" / "45 min", for the loop status line. */
function fmtHours(min) {
  const m = Math.round(Number(min) || 0);
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
}

export async function trollForMe(opts = {}) {
  const say = (m, bad) => {
    const el = $('wgStatus');
    if (el) { el.textContent = m; el.style.color = bad ? 'var(--warn)' : 'var(--muted)'; }
  };
  // WHY THERE IS NO LOOP, kept for the map (loop-on-map.js), which says it where he is looking.
  // `noWater` marks a reason no turn he clicks can fix -- the pack or the research -- so the map
  // hands the day to the lane plan instead of asking him to click somewhere else.
  T.lastLoop = null; T.loopWhy = null; T.loopNoWater = false;
  const fail = (m, noWater = false) => { T.loopWhy = m; T.loopNoWater = noWater; say(m, true); return null; };
  if (!T.pieces.length) return fail('Press Find water first — the loop is laid on the water it reads.', true);
  if (!T.depthAt || !(T.daFeatures && T.daFeatures.length)) {
    return fail(`${T.lake || 'This lake'}'s pack has no depth areas, so the water under a line cannot be `
             + 'read.', true);
  }
  const band = Array.isArray(T.band) && T.band.length === 2 ? T.band : null;
  const guide = Array.isArray(T.waterDepthFt) ? T.waterDepthFt : null;

  // The water Find water laid out, without a loop from an earlier press.
  const found = T.pieces.filter((p) => !p.loop);
  // WHERE THE REPORTS SAY TO FISH, FIRST (11/6). Ryan: "the entire point of this was to fix the fact that the app has
  // no idea what actual water use unless i have catches", and "even with catches i dont like it... because i am telling
  // the app where to tell me to fish instead of the app telling me". So where the water's reports name places for this
  // time of year, the loops turn at the ones named most for his fish within a day's reach, on the water those reports
  // put his fish over, and his catches choose nothing: they are counted along the loops he is given, as notes.
  const rep = await reportTurns();
  T.reportTurns = rep && rep.turns.length ? rep.turns : [];
  const byReports = T.reportTurns.length > 0;
  // THE REPORTS' DEPTH WITHOUT A PLACE: they talk about his fish around this date and give the water it is over, but name
  // no place for it that a day from this ramp reaches (Moultrie from Short Stay, stripers, 11/6). His catches still choose
  // nothing ("i am telling the app where to tell me to fish instead of the app telling me"): the loops ride that depth.
  const byReportDepth = !byReports && !!(rep && rep.mentioned && rep.waterFt);
  const reportsLead = byReports || byReportDepth;
  // THE DAY IS SPENT IN THE AREAS THE REPORTS NAME, NOT TURNED AT THEM (plan-areas.js; Ryan, 11/6: "just because a
  // place is mentioned in a report why would there be a turn there?", and of the dam and the Bonneau flats: "those are
  // 2 different areas to concentrate in"). Where they name places for his fish and the water they put it over, each
  // place is an area to choose, and the day is laps inside it; a run to it is trolled at 3 mph with two deep divers.
  // Turns he clicks on the map are not asked for here: the loop through them is laid as before.
  T.areaDay = null; T.areaSaid = null;
  // laid again at the speed the plan fishes only from an area day laid by this press (1/2/27, below)
  T.relayAt = null;
  const clicked = Array.isArray(opts.via) && opts.via.length > 0;
  // AND WHERE THE REPORTS NAME NO PLACE BUT DO GIVE THE WATER, THE DAY IS SWEEPS FROM THE RAMP (2026-11-30). Ryan: "make
  // sure this replaces what is currently used for routes in the app". The ramp is the one area: the sweeps go out from
  // where its lines go in, one way then the other, and he decides at each far end and each pass (plan-areas.js).
  const RA = T.reportAreas && T.reportAreas.turns.length ? T.reportAreas : null;
  const rampWater = !RA && rep && Array.isArray(rep.waterFt) && Array.isArray(T.ramp) ? rep.waterFt : null;
  // THE WATER HIS OWN FISH WERE OVER (12/27, trip-summary.js hisFishWater()). Ryan, of a Moultrie day the reports laid over
  // 23-34 ft out and 34-45 back: "looks pretty shallow"; of his sonar counting his fish by the arch and picking the water:
  // "Go ahead". Where his trips here this time of year trolled enough of it, the day is laid over the water where they had
  // the most fish his lures reach, and the edge just shallower; the areas are still the reports'. Else the reports' water.
  const his = !clicked && !opts.noAreas && Array.isArray(T.ramp) ? await hisFishWaterFor({ lakeName: T.lake, when: T.dateStr }) : null;
  T.hisWater = his;
  if (!clicked && !opts.noAreas && (RA || rampWater || his)) {
    const reportsWater = (RA && RA.waterFt) || (rep && rep.waterFt) || null;
    const waterFt = his ? his.waterFt : reportsWater;
    const reportsFish = RA ? RA.fishFt : (rep && rep.fishFt) || null;
    say(`Measuring the areas the reports name from ${T.rampName || 'the ramp'}…`);
    await new Promise((res) => setTimeout(res, 0));
    let day = null;
    // The landings on his water, each with any closure known for it: an area names the one nearest it (plan-areas.js).
    let landings = [];
    try {
      landings = sameWaterLandings(await poolsFor(T.r2Key), T.ramp, await landingsFor(T.r2Key))
        .filter((l) => Number.isFinite(Number(l.lon)) && Number.isFinite(Number(l.lat)))
        .map((l) => ({ name: l.name, at: [Number(l.lon), Number(l.lat)], closed: closedNow(l) }));
    } catch (e) { console.warn('[pick-water] landings for the areas:', e && e.message); }
    // AND WHERE HIS OWN FISH CAME FROM IN THESE WEEKS, as one more area, listed after the reports' (plan-areas.js,
    // areasFromCatches(); Ryan, 11/22: "how bout if there are catches in an area by me within 3 weeks?", and of the
    // reports staying first, "that last one seems to be the best"). The day still starts on a reports' area.
    // WHERE HE TURNS HIS SWEEPS from this landing (turn-spots.js, 12/1): set on the map, kept with his data.
    // and where his lines go in from it (the same, 12/1), and where he launches for it (12/5): set since the last Find,
    // it moves the day's start and end here too.
    let turnSpots = [], linesIn = null;
    try {
      const recs = await loadTurnSpots();
      turnSpots = turnSpotsFor(recs, T.r2Key, T.rampName);
      linesIn = linesInFor(recs, T.r2Key, T.rampName);
      const launchAt = launchFor(recs, T.r2Key, T.rampName);
      if (launchAt) T.ramp = launchAt;
    } catch (_) { turnSpots = []; linesIn = null; }
    const rampPlace = [{ at: T.ramp, name: `From ${T.rampName || 'the ramp'}`, n: 0, why: 'where you launch' }];
    let places = RA ? RA.turns : rampPlace;
    try {
      const yours = areasFromCatches(catchesOnThisWater(), { date: T.dateStr, ramp: T.ramp, reachM: T.runReachM ?? Infinity,
                                                             radiusM: AREA_R_M, landings });
      places = withYourFish(RA ? RA.turns : rampPlace, yours, AREA_R_M);
    } catch (e) { console.warn('[pick-water] his fish as an area:', e && e.message); }
    // THE SWEEPS NO SHALLOWER THAN HIS CRANKBAITS RUN (bait-floor.js, 12/21: "the crankbaits that i used last time dont
    // work here?"): the deepest bill bait on the plan of his last day on this water, and on this day's if he saved one.
    // Where no day fits with that floor, the day is laid on the reports' water alone, as before.
    let bait = null;
    try {
      bait = dbIsReady() ? baitFloorFrom(await dbGetAll('plans'), { slug: T.r2Key, date: T.dateStr },
                                         lureByName, (l) => depthWindow(l, { speedMph: 2.0, leadFt: null })) : null;
    } catch (e) { console.warn('[pick-water] his crankbaits for the floor:', e && e.message); bait = null; }
    // THE BAITS AND THE SPEED FIRST, THEN THE SWEEPS (12/27). Ryan, of a day whose sweeps were timed at 2 mph and fished at
    // 1.6 to get the A-rig down: "sounds like we need to lay the baits and speeds before we lay the sweeps... that way they
    // actually fit the day?", and "i would never run an a-rig at 2mph before i made this app... i was always told to troll
    // them close to 1.5mph". So the sweeps are timed at the speed his A-rig needs to reach the middle of the fish's depth
    // on his longest line, never faster than TROLL_MPH; where the fish are shallower than it runs at that, TROLL_MPH as
    // before. The A-rig because it is the slowest of the baits he slows down for deep fish (11/9: "an a-rig, spoon,
    // paddletail, or bucktail") -- the others reach the same depth at its speed with less line or a lighter weight.
    // Mine: the five 1/2 oz heads rig (his 12/21 striper's), the middle of the band, his 120 ft.
    const aimDepth = his ? fishOverHisWater(T.depth, his, { species: T.species }) : T.depth;
    const aimBand = aimDepth && Array.isArray(aimDepth.band) && aimDepth.band.length === 2 ? aimDepth.band : null;
    const arig = TACKLE_INVENTORY.find((l) => l.type === 'umbrella_rig' && /five 1\/2oz heads/.test(l.name)) || null;
    const need = aimBand && arig ? speedForDepth(arig, (aimBand[0] + aimBand[1]) / 2,
      { maxLeadFt: FISHING_STYLE.rigging?.maxLeadFt ?? 120, fastestMph: TROLL_MPH }) : null;
    // Deeper than it reaches even at its slowest: its slowest, and the plan says the rest.
    const arigMin = arig ? Number((LURE_KNOWLEDGE_SPEED_MIN(arig))) : null;
    T.layMph = need ? need.mph : (aimBand && arigMin ? arigMin : TROLL_MPH);
    const mid = aimBand ? Math.round((aimBand[0] + aimBand[1]) / 2) : null;
    T.layMphWhy = need && need.mph < TROLL_MPH
      ? `the speed his ${arig.name} needs to run ${mid} ft, the middle of the ${aimBand[0]}-${aimBand[1]} ft the fish are at, on ${need.leadFt} ft of line`
      : !need && aimBand && arigMin
        ? `the slowest his ${arig.name} is trolled, and it still runs above the ${aimBand[0]}-${aimBand[1]} ft the fish are at on his longest line`
        : '';
    // THE RUNS' TWO DIVERS AIM AT THE SAME FISH (12/29). Ryan: "for lakes where my sonar has been are the reports even used
    // at this point?" They were, here: with his sonar laying the water and aiming the day's baits, the two deep divers for
    // a run to an area were still picked for the reports' fish depth (Wateree, Dec 30: the reports' 13-17 ft put 14-19 ft
    // baits on a run; his sonar's fish 10 ft or more off the bottom over that water are 22-29 ft). Where his sonar aims the
    // baits, it aims these too; else the reports' depth, as before.
    const hisAim = aimDepth && aimDepth.overHisWater ? aimBand : null;
    // THE SHORE THE HOUR'S WIND IS MEASURED AGAINST (12/29, his "We can try it" to the far sweeps in the calm hours and the
    // windy hours near the ramp): the water's own outline, read once a water, the same one Build the day measures each leg on.
    // Without it the sweeps are laid as before.
    if (T.raysKey !== T.r2Key) {
      const bd = await packFetcher(CF_WORKER_URL)(`/${T.r2Key}/boundary.geojson`).catch(() => null);
      T.rays = bd ? shoreRays(bd) : null;
      if (bd) T.raysKey = T.r2Key;
    }
    const lay = (withBait, mph = T.layMph) => layAreas({
      windByHour: T.windByHour, rays: T.rays,
      ramp: T.ramp, rampOut: pastTheDocks(T.ramp), daFeatures: T.daFeatures, koFeatures: T.koFeatures, shoreFeatures: T.shoreFeatures,
      offsetFt: T.offsetFt || 0, places, waterFt, fishFt: hisAim || reportsFish,
      windowMin: T.windowMin, stopMin: heldBackMin(), cranks: runCrankbaits(TACKLE_INVENTORY), trollMph: mph,
      marks: T.spots, launchTime: T.launchTime, landings, turnSpots, linesIn,
      // his fish of the day's species on this water, any date: a sweep going over his turn spot goes over the ones by it
      fishAt: catchesOnThisWater().map((c) => [parseFloat(c.lon), parseFloat(c.lat)]),
      ...(withBait && bait ? { baitFloorFt: bait.ft, baitFloorBait: bait.bait } : {}),
    });
    let usedBait = true;
    try {
      day = lay(true);
      if (bait && (!day || day.error || !(day.options || []).length)) { day = lay(false); usedBait = false; }
    } catch (e) { console.warn('[pick-water] the day in the areas could not be laid:', e); day = { error: e.message }; }
    if (day && !day.error && day.options.length) {
      T.areaDay = day;
      T.areaDay.reports = RA ? { anyFish: !!RA.anyFish, waterN: RA.waterN, fishN: RA.fishN }
        : { anyFish: false, waterN: (rep && rep.waterN) || 0, fishN: (rep && rep.fishN) || 0, fromRamp: true };
      T.areaDay.fishFrom = hisAim ? 'his-sonar' : 'reports';
      T.areaDay.hisWater = his ? { ...his, reportsWaterFt: reportsWater, reportsFishFt: reportsFish } : null;
      // AND THE BAITS AIMED AT THE FISH OVER THAT WATER (12/27, fishOverHisWater()): "if we are fishing deeper water but
      // still putting the baits no where near the fish how many fish will i catch". Without his water, the band as it came.
      T.depth = fishOverHisWater(T.depth, his, { species: T.species });
      if (his && T.depth && T.depth.overHisWater) console.log(`[plan] fish depth over his water: ${T.depth.band.join('-')} ft`);
      const key = `${T.r2Key}|${T.rampName}|${T.dateStr}`;
      const keep = T.areaPickKey === key && Number.isInteger(T.areaPick) && T.areaPick < day.options.length ? T.areaPick : startOption(day);
      T.areaPickKey = key;
      // THE SWEEPS LAID AGAIN AT THE SPEED THE PLAN FISHES (1/2/27; plan-from-water.js calls it once the model has answered).
      // Ryan, 12/30: "the one button should do it all in whatever order makes the most sense... probably laying the sweeps
      // last so that they are layed at the actual speed". The same areas, water and places, the option the day is on, laid at
      // that speed. Nothing on the tab changes until `commit()`, so a laying that is not used leaves the day as it was.
      const meta = { reports: T.areaDay.reports, fishFrom: T.areaDay.fishFrom, hisWater: T.areaDay.hisWater };
      T.relayAt = (mph) => {
        let d = null;
        try { d = lay(usedBait, mph); } catch (e) { console.warn('[pick-water] laying the sweeps again:', e && e.message); return null; }
        if (!d || d.error || !(d.options || []).length) return null;
        Object.assign(d, meta);
        const i = Number.isInteger(T.areaPick) && T.areaPick < d.options.length ? T.areaPick : startOption(d);
        const got = optionPieces(d, i);
        if (!got) return null;
        const why = 'the speed the plan fishes';
        return { picked: got.pieces, order: got.pieces.map((_, k) => k), troll: got.steps, trollMphWhy: why,
                 commit: () => { T.areaDay = d; T.layMph = mph; T.layMphWhy = why; applyAreaOption(d, i, got); } };
      };
      return layAreaOption(keep);
    }
    T.areaSaid = day && day.error ? day.error
      : day && day.left && day.left.length ? day.left.map((a) => `${a.name}: ${a.left}`).join('; ')
      : 'no area the reports name leaves time for a lap after the run there and back';
    // NO DAY RATHER THAN ANOTHER PLANNER'S (12/28). Ryan: "if the lake doesn't have that depth of water near the ramp then the
    // planner should just fail... Or we are asking for the wrong depth for that particular lake for that species". So where
    // the areas could not be laid, the loop through them is not laid in their place: the day fails and says why.
    const wf = Array.isArray(waterFt) && waterFt.length === 2 ? `${Math.round(waterFt[0])}-${Math.round(waterFt[1])} ft` : null;
    const fromWhat = his ? 'your own sonar on your trips here' : RA ? "the reports' areas" : 'the reports';
    const water = /ft water/.test(T.areaSaid) && wf
      ? ` Either ${T.lake || 'this lake'} has too little ${wf} water within reach of this landing, or that depth (from ${fromWhat}) is wrong for ${T.species || 'the fish'} here.`
      : '';
    return fail(`No day from ${T.rampName || 'this ramp'}: ${T.areaSaid}.${water}`, true);
  }
  // WHERE HE SAID TO TURN: where he clicked the water on the main map (loop-on-map.js), exactly
  // there; or on Pick Water, a spot he ticked, or the middle of a piece he ticked. On the map the report turns are
  // laid there as numbered turns he can take off or add to; on Pick Water they are the turns when he ticked none.
  const fromMap = Array.isArray(opts.via);
  const ticked = [
    ...T.spots.filter((sp) => T.pickedSpots.has(sp.key)).map((sp) => sp.at),
    ...found.filter((p) => T.picked.has(p.key)).map((p) => p.coords[Math.floor(p.coords.length / 2)]),
  ];
  // From the map with no turn yet, the report turns are laid (and drawn there as his turns); once he has taken them all
  // off (opts.noReportTurns), they are not laid again until the water or the ramp changes.
  const reportVia = T.reportTurns.map((t) => t.at);
  // Whether the turns are the reports' (said as theirs), or his own clicks and ticks (said as his).
  const viaFromReports = fromMap ? !(opts.via.length || opts.noReportTurns) || (opts.via.length > 0
    && opts.via.every((v) => reportVia.some((r) => r[0] === v[0] && r[1] === v[1]))) : !ticked.length;
  const via = (fromMap ? (opts.via.length || opts.noReportTurns ? opts.via : reportVia) : ticked.length ? ticked : reportVia)
    .filter(Array.isArray).slice(0, 4);   // a day is at most four loops (trollLoop's maxPetals)
  // HIS CATCHES OF THIS FISH: each fish once (two photos of one fish are one catch), each with the
  // chart under its pin -- null off the chart, which the loop does not count (Ryan, 10/4: "fish with
  // either no position or incorrect position should not make it into the app"). The loop counts only
  // those within reach of the ramp, by water (trollLoopSteps()).
  const want = String(T.species || '').trim().toLowerCase();
  const catches = oneFishEach((state.CATCHES || [])
    .filter((c) => c && String(c.species || '').trim().toLowerCase() === want && hasPosition(c)))
    .map((c) => {
      const at = [parseFloat(c.lon), parseFloat(c.lat)];
      const ft = T.depthAt(at);
      // HIS SOUNDER UNDER THE FISH, where the journal has it from the waypoint he marked it at: the
      // depth an option holds is read from these first (plan-options.js, rule 1).
      const sd = c.depthSource === 'sounder_at_waypoint' ? Number(c.depth) : NaN;
      return { at, date: c.date || null, time: c.time || null,
               chartFt: ft != null && Number.isFinite(Number(ft)) ? Number(ft) : null,
               sounderFt: Number.isFinite(sd) && sd > 0 ? sd : null };
    });
  // EVERY PLACE HE HAS FISHED HERE, any fish: no option goes on water more open than these (rule 3).
  // And his labelled sounder marks, which say the depth under a fish caught beside one that day.
  const allCatches = (state.CATCHES || []).filter((c) => c && hasPosition(c))
    .map((c) => ({ at: [parseFloat(c.lon), parseFloat(c.lat)] }));
  const sounderMarks = marksForPlan(state.GARMIN_MARKS)
    .map((m) => ({ at: [Number(m.lon), Number(m.lat)], date: m.date || null, datetime: m.datetime || null,
                   depthFt: m.depthFt == null ? null : Number(m.depthFt) }));

  // WHAT DEPTH OF WATER THE FIRST LOOP RIDES when none of his catches within reach says: the research's
  // water, then the band. With his catches the loop decides, from the ones within reach. See loopLine().
  // LAID BY THE REPORTS, the water they put his fish over this time of year, lake-wide, before the research's.
  const steer = HAND_STEER_BAND_FT;
  const repWater = reportsLead && rep.waterFt ? rep.waterFt : null;
  let fallback = loopLine({ waterFt: repWater || guide, band, holding: T.holding, steerFt: steer });
  if (fallback && repWater) fallback = { ...fallback, from: 'reports', n: rep.waterN };
  // No depth in the reports, the research or the band: the water under his catches gives the depth, and only the depth.
  if (reportsLead && !fallback) fallback = loopLine({ catches, depthAt: T.depthAt, offsetFt: T.offsetFt || 0, steerFt: steer });
  if (!fallback && !catches.some((c) => c.chartFt != null)) {
    return fail('No catches of this fish on this lake, no water the research names and no fish band, so nothing '
             + 'says what depth to troll.', true);
  }

  say(`Laying the loop from ${T.rampName || 'the ramp'}…`);
  await new Promise((res) => setTimeout(res, 0));
  let loop;
  try {
    loop = await trollLoopAsync({
      ramp: T.ramp, daFeatures: T.daFeatures, shoreFeatures: T.shoreFeatures, koFeatures: T.koFeatures,
      offsetFt: T.offsetFt || 0,
      lineFt: fallback ? fallback.lineFt : undefined, lineFrom: fallback ? fallback.from : undefined,
      lineRangeFt: fallback ? fallback.rangeFt : undefined,
      windowMin: T.windowMin, stopMin: heldBackMin(), minM: T.minM,
      marks: T.spots, catches: reportsLead ? [] : catches, via, contourOnly: reportsLead,
      ...(T.packLayers || {}), allCatches, sounderMarks,
      // every turn with the lines out wide, as on an area day (plan-turns.js; Ryan, 11/28: "anything that is going
      // to give me an actual route for the steering box to steer while i am fishing needs the gentle turns")
      wideTurns: true,
    }, (n, step) => say(step === 'opt'
      ? `Laying the options from ${T.rampName || 'the ramp'}… measuring the water like your fish's`
      : `Laying the loop from ${T.rampName || 'the ramp'}… ${n} turn-arounds tried`));
  } catch (e) { return fail(e.message); }
  if (!loop || loop.error) {
    // With turns asked for, the turns may be why; without, no click can make one.
    return fail(`No loop: ${(loop && loop.error) || 'nothing came back'}.`, !via.length);
  }

  const pieces = loopPieces(loop, {
    depthAt: T.depthAt, spots: T.spots, slug: T.r2Key, rampName: T.rampName,
    shoreIndex: T.shoreFeatures && T.shoreFeatures.length ? shorelineIndex(T.shoreFeatures) : null,
    reasonsWith: { minM: T.minM || 805, fishBandFt: band, holding: T.holding, todayOffsetFt: T.offsetFt || 0 },
  });
  const keys = pieces.map((p) => p.key);
  T.pieces = [...pieces, ...found];
  T.picked = new Set(keys);
  T.pickedSpots = new Set();
  T.trollOrder = keys.slice();
  T.trollSteps = loopSteps(loop, pieces, { depthAt: T.depthAt });
  paint();
  const onGuide = guide ? pieces.filter((p) => {
    const lo = todayFt(p.water.line.minFt, T.offsetFt), hi = todayFt(p.water.line.maxFt, T.offsetFt);
    return !(lo > guide[1] || hi < guide[0]);
  }).length : 0;
  const zones = (T.koFeatures || []).length;
  const n = loop.petals.length;
  const ln = loop.line || {};
  const sp = T.species || '';
  // His catches along the loops the reports laid: a note, never the reason. Each fish once, within 100 m of a loop.
  if (reportsLead) {
    const onChart = catches.filter((c) => c.chartFt != null);
    const along = new Set();
    for (const p of loop.petals || []) {
      const coords = [...(p.out || []), ...(p.back || [])].filter((c) => Array.isArray(c) && c.length >= 2);
      for (const a of marksAlong(coords, onChart, SAME_WATER_M)) along.add(a.mark);
    }
    loop.byReports = { turns: T.reportTurns, depthOnly: byReportDepth, anyFish: !!rep.anyFish, yourFish: along.size,
                       yourFishOnChart: onChart.length };
  }
  const lineFrom = ln.from === 'reports' && ln.rangeFt
    ? `the middle of the ${ln.rangeFt[0]}–${ln.rangeFt[1]} ft of water the fishing reports put your ${sp} over around this date `
      + `(${rep.waterN} depth${rep.waterN === 1 ? '' : 's'} stated)`
    : ln.from === 'catches'
    ? `the depth with the most of your ${ln.n} ${sp} catch${ln.n === 1 ? '' : 'es'} within reach of this ramp inside the `
      + `${steer} ft you steer either side of it: ${ln.inBand} of the ${ln.n}, caught over ${Math.round(ln.rangeFt[0])}–${Math.round(ln.rangeFt[1])} ft`
    : ln.from === 'research' && ln.rangeFt
      ? `the middle of the ${ln.rangeFt[0]}–${ln.rangeFt[1]} ft of water the research says the fish are over — `
        + 'none of your catches of this fish are within reach of this ramp'
      : ln.from === 'band' && ln.rangeFt
        ? `one steering band under the ${ln.rangeFt[0]}–${ln.rangeFt[1]} ft fish band, where the deepest bait runs`
          + `${T.holding === 'bottom' ? ' with fish on the bottom' : ''} — none of your catches of this fish are within reach `
          + 'of this ramp and the research names no water'
        : 'the depth given';
  const cu = loop.catches || { used: 0, offWater: 0, outOfReach: 0 };
  const passes = (loop.score && loop.score.passes) || 0;
  // Catches off this water's chart are other water's, or a pin on the bank: not this day's to name.
  // Those on it but out of reach are, so he knows why a fish he remembers here did not count.
  const leftOut = cu.outOfReach
    ? `. ${cu.outOfReach} more of your ${sp} catches on this chart ${cu.outOfReach === 1 ? 'is' : 'are'} farther by water than half `
      + `the day reaches (${fmtMi(cu.reachM)}), so ${cu.outOfReach === 1 ? 'it does' : 'they do'} not count`
    : '';
  // THE DAY AS OPTIONS (plan-options.js): Option 1 is the loop the plan is built from, and the rest are
  // water like his fish's, numbered on the map for him to choose from on the water.
  // WHERE THE REPORTS COULD NOT LAY THE DAY, the status says why first, and which ramp they would have.
  const adv = rampAdviceSaid(T.rampAdvice, T.rampName, sp);
  const notByReports = reportsLead ? '' : `${T.reportSaid ? `Not laid by the fishing reports: ${T.reportSaid}. ` : ''}${adv ? `${adv} ` : ''}`;
  if (loop.mode === 'options') {
    say(notByReports + optionsSaid(loop, { rampName: T.rampName, species: sp, steer, zones, leftOut }) + wideSaid(loop));
    T.lastLoop = loop;
    T.lastVia = [];
    return loop;
  }
  // THE DAY THE REPORTS LAID, said first and in their words.
  const repSaid = byReports
    ? `Laid by the fishing reports for this time of year: ${T.reportTurns.length} place${T.reportTurns.length === 1 ? '' : 's'} `
      + `the reports name most${rep.anyFish ? ` (none names a place for ${sp} around this date, so for any fish)` : ` for ${sp}`} `
      + `within a day's reach of ${T.rampName || 'the ramp'}, a loop turning at each: `
      + T.reportTurns.map((t, i) => `turn ${i + 1}, ${t.why}`).join('; ')
      + `. ${loop.byReports.yourFish ? `The loops pass ${loop.byReports.yourFish} of your ${loop.byReports.yourFishOnChart} ${sp} catches on this chart, ` : `None of your ${sp} catches is along them; `}`
      + 'your catches did not choose this water. '
      + (adv ? `${adv} ` : '')
    : byReportDepth
    ? `Laid on the fishing reports' depth: ${T.reportSaid}, so the loops ride the water they put ${sp} over around this date, `
      + 'where the day has time. '
      + `${loop.byReports.yourFish ? `The loops pass ${loop.byReports.yourFish} of your ${loop.byReports.yourFishOnChart} ${sp} catches on this chart, ` : `None of your ${sp} catches is along them; `}`
      + 'your catches did not choose this water. '
      + (adv ? `${adv} ` : '')
    : '';
  // WHERE THE REPORTS' AREAS COULD NOT BE LAID AS A DAY, the loop says why first (layAreas()).
  const areasNot = T.areaSaid ? `The areas the reports name could not be laid as a day (${T.areaSaid}), so this is the loop through them. ` : '';
  say(areasNot + repSaid + notByReports + `${n} loop${n === 1 ? '' : 's'} from ${T.rampName || 'the ramp'} and back: ${fmtMi(loop.trolledM)} trolled, `
    + `${fmtMi(loop.runM)} with the lines up (out of the cove and back in)`
    // Where a line had to come back within 100 m of water the day already trolled, it says how much.
    + (loop.sharedM > 0 ? `; ${fmtMi(loop.sharedM)} of it is back over water the day already trolled` : '')
    + '. '
    + `Loop 1 on ${linesSaid(loop, { first: `the ${Math.round(loop.lineFt)} ft line — ${lineFrom}` })}`
    // EACH LOOP'S OWN EDGE, not one floor for the day: the shallow edge of the Contour alarm its flag sets.
    + `; no loop goes shallower than the shallow edge of its own Contour alarm, its line less the ${steer} ft you steer `
    + `within (${[...new Set(loop.petals.map((p) => Math.round(p.edgeFt != null ? p.edgeFt : p.lineFt - steer)))].map((e) => `${e} ft`).join(', ')})`
    + (zones ? `; out of ${zones} keep-out zone${zones === 1 ? '' : 's'}` : '')
    + (reportsLead ? `. It passes ${loop.score.structure} charted mark${loop.score.structure === 1 ? '' : 's'}`
      : `. It passes ${loop.score.fish} of your ${cu.used} ${sp} catch${cu.used === 1 ? '' : 'es'} within reach`
        + (passes > loop.score.fish ? `, ${passes} times over` : '')
        + ` and ${loop.score.structure} charted mark${loop.score.structure === 1 ? '' : 's'}`)
    + (via.length && !(byReports && viaFromReports) ? `, and turns at the ${via.length === 1 ? 'water' : `${via.length} places`} you ${fromMap ? 'clicked' : 'ticked'}` : '')
    + leftOut
    + (guide ? `. ${onGuide} of its ${pieces.length} legs cross the ${guide[0]}–${guide[1]} ft of water the research says the fish are over` : '')
    // THE DOCKS CLOSED THE CANAL AT THE APP'S 25 m GRID, so the way out was found on the depth bands
    // alone (Rowland Subdivision, 2026-10-03). It is lines up and his eyes on the water; say so.
    // A DAY SHORTER THAN THE TIME HE HAS, because the loops past the most of his fish do not fill it.
    // Says what filling it would have taken, so the choice is his: Rowland Subdivision, 2026-10-03.
    // With water trolled twice in it, the day is measured on the water it trolls once, as it was chosen;
    // and only a day that leaves time over says the rest of the day is his.
    + (loop.fillsDay === false
      ? `. ${loop.sharedM > 0 ? `Trolled once, that is about ${fmtHours(loop.onceMinutes)}` : `That is about ${fmtHours(loop.minutes)}`}`
        + ` of the ${fmtHours(loop.budgetMin)} before your last hour: `
        + (loop.fillingDay ? `filling the day would take ${loop.fillingDay.petals === 1 ? 'a loop' : `${loop.fillingDay.petals} loops`} of ${fmtMi(loop.fillingDay.m)} past ${loop.fillingDay.score.fish} of your fish`
                           : 'no loop from here fills it')
        + (loop.fillsTime ? '' : ', so the rest of the day is yours to go round it again or turn where you choose')
      : '')
    + (loop.coveCrossesShore ? `. The way out of the cove runs past charted docks and shore lines that close it on the app's ${loop.grid && loop.grid.cellM ? `${loop.grid.cellM} m` : ''} grid, so it is drawn on the depth chart alone — steer it by eye` : '')
    + (fromMap ? '.' : '. Tick a spot or a piece and press it again to make a loop turn there.')
    + wideSaid(loop));
  T.lastLoop = loop;
  T.lastVia = via;
  return loop;
}

/**
 * ONE OF THE AREA DAY'S OPTIONS, LAID AS THE DAY (plan-areas.js): its legs go into the list as the pieces Build the day
 * builds from, in the order he fishes them -- the run out with two deep divers, the laps, the run home -- and the map
 * draws it. Another option is one press away: nothing is measured again.
 */
export function layAreaOption(i) {
  const day = T.areaDay;
  if (!day || !day.options[i]) return null;
  const got = optionPieces(day, i);
  if (!got) return null;
  applyAreaOption(day, i, got);
  return got.loop;
}

/** Option `i` of an area day as the pieces Build the day builds from, and the troll's steps: {loop, pieces, steps}, or null. */
function optionPieces(day, i) {
  if (!day || !day.options[i]) return null;
  const loop = optionLoop(day, i);
  if (!loop) return null;
  const band = Array.isArray(T.band) && T.band.length === 2 ? T.band : null;
  const pieces = loopPieces(loop, {
    depthAt: T.depthAt, spots: T.spots, slug: T.r2Key, rampName: T.rampName,
    shoreIndex: T.shoreFeatures && T.shoreFeatures.length ? shorelineIndex(T.shoreFeatures) : null,
    reasonsWith: { minM: T.minM || 805, fishBandFt: band, holding: T.holding, todayOffsetFt: T.offsetFt || 0 },
  });
  // Named for what each leg is, so the plan says "run-out" and "area1-lap2-back", not loop numbers; a run carries its
  // speed and its two baits (planArgsFrom() holds the speed; the prompt names the baits).
  pieces.forEach((p, k) => {
    const leg = loop.legs[k];
    p.runId = `${T.r2Key || 'water'}#${leg.name}`;
    if (leg.run) p.run = leg.run;
    if (leg.area) p.area = leg.area;
    if (leg.upBefore) p.upBefore = true;
    // the lap closed into itself with a wide turn, for the box when he stays on it (plan-areas.js, wideRing())
    if (leg.again) p.again = leg.again;
    // what a sweep's far end offers instead (plan-areas.js, sweepsFrom()), for the steering panel
    if (leg.sweep) p.sweep = leg.sweep;
  });
  return { loop, pieces, steps: loopSteps(loop, pieces, { depthAt: T.depthAt }) };
}

/** That option on the tab: the pieces ticked in the troll's order, the map and the status line. */
function applyAreaOption(day, i, { loop, pieces, steps }) {
  const found = T.pieces.filter((p) => !p.loop);
  const keys = pieces.map((p) => p.key);
  T.pieces = [...pieces, ...found];
  T.picked = new Set(keys);
  T.pickedSpots = new Set();
  T.trollOrder = keys.slice();
  T.trollSteps = steps;
  T.areaPick = i;
  T.lastLoop = loop;
  T.lastVia = [];
  T.loopWhy = null; T.loopNoWater = false;
  paint();
  const el = $('wgStatus');
  if (el) { el.textContent = areaDaySaid(day, i, { rampName: T.rampName, species: T.species, loop }); el.style.color = 'var(--muted)'; }
}

const miles = (m) => `${((Number(m) || 0) / 1609.344).toFixed(1)} mi`;
/** "area1-lap3-out" as "lap 3, on the way out"; "area1-move2" as "move 2"; "run-home" as "the run home". */
// EVERY TURN WITH THE LINES OUT IS A WIDE ONE (plan-turns.js; Ryan, 11/28: "big wide turns always"), and where the
// water leaves no room for one, he is told where to have the lines in. An area day's loops and a loop day's alike.
const wideSaid = (loop) => (loop && loop.turns ? ` Every turn with the lines out is wide: ${loop.turns} of them, ${ACROSS_M} m across where the water holds it and never under ${MIN_ACROSS_M} m.` : '')
  + (loop && loop.linesIn && loop.linesIn.length
    ? ` Lines in to turn at ${loop.linesIn.map((t) => `${legSaid(t.leg)}, ${miles(t.legAtM)} in (a ${Math.abs(t.deg)}° bend with no room to turn wide)`).join('; ')}.`
    : '');
const legSaid = (name) => {
  const m = /lap(\d+)-(out|back)$/.exec(String(name || ''));
  if (m) return `lap ${m[1]}, on the way ${m[2]}`;
  const l = /^loop(\d+)-(out|back)$/.exec(String(name || ''));
  if (l) return `loop ${l[1]}, on the way ${l[2]}`;
  const v = /move(\d+)$/.exec(String(name || ''));
  return v ? `move ${v[1]}` : String(name || '').replace(/-/g, ' ');
};


/** Whether a landing is shut on the plan's day: the operator's notices first, then what no feed carries. */
function closedNow(l) {
  return closureFor(T.r2Key, l, { alerts: T.accessAlerts || [], date: T.dateStr || null });
}

/** The area day in words: the areas, then the option chosen, step by step. For the status line and the prompt. */
export function areaDaySaid(day, i, { rampName = '', species = '', loop = null } = {}) {
  const op = day.options[i];
  const sp = species || 'fish';
  const rep = day.reports || {};
  const downSaid = (f) => (f[0] === f[1] ? `about ${f[0]}` : `${f[0]}–${f[1]}`);
  const areas = day.areas.map((a) => `${a.name} (${areaCountSaid(a)}; ${a.near ? 'by the ramp' : `${miles(a.run.lengthM)} by water, about ${hm(a.runMin)} at ${RUN_MPH} mph`}`
    + `${a.tooFar ? ', too far to leave a lap in this window' : ''}${a.landing ? `; ${landingSaid(a.landing)}` : ''})`).join('; ');
  const ls = day.lines.map((l) => `${l}`);
  const lines = ls.length > 1 ? `the ${ls.slice(0, -1).join(', ')} and ${ls[ls.length - 1]} ft lines` : `the ${ls[0]} ft line`;
  const theirs = day.areas.filter((a) => !a.mine), yours = day.areas.filter((a) => a.mine);
  return `Laid by the fishing reports for this time of year: ${theirs.length} area${theirs.length === 1 ? '' : 's'} they name`
    + `${rep.anyFish ? ' (none names a place for your fish around this date, so for any fish)' : ` for ${sp}`} within 3 weeks of this date`
    + `${yours.length ? `, and ${yours.length === 1 ? 'one' : yours.length} where your own ${sp} came from in the same weeks` : ''}, `
    + `each the water within ${Math.abs(day.radiusM - 2414) < 20 ? '1.5 miles' : miles(day.radiusM)} of the place: ${areas}. `
    + `The day is ${op.label}: ${optionLines(day, op).join('; ')}. `
    + (day.hisWater
      ? `${hisFishWaterSaid(day.hisWater, sp)} The loops ride ${lines}, inside it`
        + (day.hisWater.reportsWaterFt ? ` (the reports put your ${sp} over ${day.hisWater.reportsWaterFt[0]}–${day.hisWater.reportsWaterFt[1]} ft)` : '')
      : `The loops ride ${lines}, inside the ${day.waterFt[0]}–${day.waterFt[1]} ft of water the reports put your ${sp} over`
        + `${rep.waterN ? ` (${rep.waterN} depth${rep.waterN === 1 ? '' : 's'} stated)` : ''}`)
    + ', each out one side and back the other, '
    + 'each on new water before any is gone round again; stay on one where they bite. '
    + (day.fishFt
      ? (day.fishFrom === 'his-sonar'
        ? `Your sonar's fish over it, the ones the baits are aimed at, were ${downSaid(day.fishFt)} ft down, and a run's two divers are picked for that`
          + `${day.hisWater && day.hisWater.reportsFishFt ? ` (the reports put the fish ${downSaid(day.hisWater.reportsFishFt)} ft down)` : ''}. `
        : `The reports put the fish ${downSaid(day.fishFt)} ft down. `)
      : '')
    + `A run is trolled at ${RUN_MPH} mph with two deep divers that clear its water, lines up out of the cove; so is a move `
    + 'from one loop to the next, over water they clear, and one that cannot avoid shallower water is lines up from its start. '
    + (yours.length ? 'Your catches chose only the area named for them; the day starts on the reports\' area unless you pick yours.'
                    : 'Your catches did not choose any of this.')
    + (day.left.length ? ` Left out: ${day.left.map((a) => `${a.name}, ${a.left}`).join('; ')}.` : '')
    + wideSaid(loop)
    + (day.coveCrossesShore ? ` The way out of ${rampName || 'the ramp'} runs past charted docks and shore lines, so it is drawn on the depth chart alone — steer it by eye.` : '');
}

/**
 * The water's reports for the day, read once a water and day (askThisWeek: the gated /research/reports), and the turns
 * they give from this ramp (turnsFromReports). Null where the water has no reports, they could not be read, or none
 * names a place for this time of year: then the day is laid as before, from his catches or the chart, and says why.
 */
async function reportTurns() {
  T.reportSaid = null;
  T.reportAreas = null;
  if (!T.r2Key || !T.dateStr || !Array.isArray(T.ramp)) return null;
  const key = `${T.r2Key}|${T.dateStr}`;
  if (T.reportTwKey !== key) {
    T.reportTwKey = key;
    T.reportTw = await askThisWeek({ worker: CF_WORKER_URL, slug: T.r2Key, date: T.dateStr }).catch((e) => ({ error: String(e && e.message || e) }));
  }
  const tw = T.reportTw;
  if (!tw || tw.error) { T.reportSaid = `the fishing reports could not be read (${(tw && tw.error) || 'no answer'})`; return null; }
  if (tw.none) { T.reportSaid = 'no fishing reports are kept for this water'; return null; }
  const budgetMin = Math.max(0, (Number(T.windowMin) || 0) - heldBackMin());
  const budgetM = (budgetMin * TROLL_MPH * 1609.344) / 60;
  const reachM = budgetM / 2;
  const r = turnsFromReports(tw, T.species, { ramp: T.ramp, reachM, budgetM });
  // THE AREAS: every place for his fish a run at RUN_MPH reaches and comes back from with an hour left to fish it.
  const runReachM = Math.max(0, (budgetMin - 60) / 2) * (RUN_MPH * 1609.344 / 60);
  T.runReachM = runReachM;
  T.reportAreas = areasFromReports(tw, T.species, { ramp: T.ramp, reachM: runReachM });
  // AND THE ENDS OF THE LAKE THEY NAME, where he has named the ends (water-ends.js; Ryan, 11/22: "i bet there are
  // reports that say at the lower end or by the dam"): each is an area with the places, most-named first.
  try {
    const ends = endsFromReports(tw, T.species, T.r2Key, { ramp: T.ramp, reachM: runReachM });
    if (ends.length) T.reportAreas = { ...T.reportAreas, turns: withEnds(T.reportAreas.turns, ends) };
  } catch (e) { console.warn('[pick-water] the ends the reports name:', e && e.message); }
  if (!r.turns.length) {
    T.reportSaid = r.mentioned
      ? `the reports talk about ${T.species || 'this fish'} around this date, but none of them names a place for it that a day from ${T.rampName || 'this ramp'} can reach`
      : `no fishing report names a place within a day's reach of ${T.rampName || 'this ramp'} around this date`;
  }
  // AND WHICH RAMP: the landings on the same water, by the same reports (rampsByReports). Never throws the day away.
  T.rampAdvice = null;
  try {
    // A shut landing is never the one to launch from instead.
    const landings = sameWaterLandings(await poolsFor(T.r2Key), T.ramp, await landingsFor(T.r2Key)).filter((l) => !closedNow(l));
    T.rampAdvice = rampsByReports(tw, T.species, landings, { reachM, budgetM, current: T.ramp, slug: T.r2Key });
  } catch (e) { console.warn('[pick-water] ramps by the reports:', e && e.message); }
  return r;
}

/** The ramp heads-up in words, or ''. */
export function rampAdviceSaid(adv, rampName, species) {
  if (!adv || !adv.better) return '';
  const b = adv.better, m = adv.mine || { score: 0 };
  const list = (spots) => spots.map((x) => `${x.name} ${x.n}`).join(', ');
  return `A ramp nearer what the reports name: from ${b.name}, ${b.score} reports of ${species || 'fish'} around this date name `
    + `places within a day's reach (${list(b.spots)}), against ${m.score} from ${rampName || 'your ramp'}`
    + `${m.spots && m.spots.length ? ` (${list(m.spots)})` : ''}. Your pick stands; pick ${b.name} and press Plan it as one troll again to see it.`;
}

/** What Option 1 is, in his words for it. */
export function optionShapeSaid(op) {
  const info = op.info || {};
  if (op.shape === 'river') {
    return `down the river in the deepest water, turning where it shallows to ${info.turnFt} ft, and back up the other side`;
  }
  if (op.shape === 'around') return `all the way around the ${info.islandAcres}-acre island your fish are round`;
  if (op.shape === 'along') return `along the ${info.islandAcres}-acre island your fish are by, out one side and back the other`;
  return 'a lap along the water your fish came from, out one side and back the other';
}

/** Where an option's depth came from. */
export function bandFromSaid(op, readings) {
  if (op.bandFrom === 'deepest') return 'the deepest water';
  if (op.bandFrom === 'sounder') return `your sounder at ${readings} of your fish`;
  if (op.bandFrom === 'chart') return 'the chart under your fish, none of them with a sounder reading';
  return 'the same depth against the bottom there as your fish';
}

/** The status line for a day laid as options. */
export function optionsSaid(loop, { rampName, species, steer, zones = 0, leftOut = '' }) {
  const ops = loop.options || [];
  const o1 = ops[0];
  const k0 = (loop.kinds || [])[0] || {};
  const cu = loop.catches || { used: 0 };
  const sp = species || '';
  const band = o1 && o1.bandFrom !== 'deepest' ? `, holding ${Math.round(o1.band[0])}–${Math.round(o1.band[1])} ft` : '';
  // The options after the first: his own other water first, then water like it (as lakeOptions() numbers them).
  const nums = (list) => {
    const n = list.map((o) => o.n);
    if (!n.length) return '';
    const said = n.length === 1 ? `${n[0]} is` : n[n.length - 1] - n[0] === n.length - 1 ? `${n[0]}–${n[n.length - 1]} are`
      : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]} are`;
    return `Option${n.length === 1 ? '' : 's'} ${said}`;
  };
  const own = ops.filter((o) => o.n > 1 && o.own), like = ops.filter((o) => o.n > 1 && !o.own);
  const dropped = (loop.dropped || []).length, longer = (loop.longer || []).length;
  // LINES IN AS SOON AS THE WATER IS DEEP ENOUGH (his words, 10/6): the cove is run with the lines up.
  const lines = loop.coveM > 0
    ? `, from the ramp and back: lines up for the ${fmtMi(loop.runM)} out of the cove and back in, until the water reaches your depth, and in the rest of the way`
    : ', from the ramp and back with the lines in the whole way';
  return `${ops.length} option${ops.length === 1 ? '' : 's'} from ${rampName || 'the ramp'}, numbered on the map. `
    + `Option 1 is the day: ${optionShapeSaid(o1)}${lines}; `
    + `${fmtMi(loop.trolledM)} trolled, in about ${fmtHours(loop.minutes)} of the ${fmtHours(loop.budgetMin)} before your last hour${band}`
    + ` (from ${bandFromSaid(o1, k0.readings || 0)})`
    + `. It passes ${loop.score.fish} of your ${cu.used} ${sp} catch${cu.used === 1 ? '' : 'es'} within reach`
    + ` and ${loop.score.structure} charted mark${loop.score.structure === 1 ? '' : 's'}`
    + (o1.runs ? `, with ${o1.runs} run${o1.runs === 1 ? '' : 's'} off it to fish it does not pass` : '')
    + (o1.pins ? `; ${o1.pins} of your fish ${o1.pins === 1 ? 'is' : 'are'} too far for the day and stay${o1.pins === 1 ? 's' : ''} pins` : '')
    + (own.length ? `. ${nums(own)} the other water your fish came from` : '')
    + (like.length ? `. ${nums(like)} water like the water your fish came from, no more open than water you have fished here` : '')
    + (own.length || like.length ? '. Each is laid from the ramp too, out along one side of the way there at your depth, round a lap where the water '
      + 'holds one or turned at the end of your depth, and back down the other side, and none is a longer troll than Option 1' : '')
    + (longer ? `. ${longer} other place${longer === 1 ? '' : 's'} your fish came from ${longer === 1 ? 'is' : 'are'} a longer troll from this ramp than Option 1, and left out` : '')
    + (dropped ? `; ${dropped} more place${dropped === 1 ? ' was' : 's were'} like it but more open than any water you have fished here, and left out` : '')
    + (zones ? `. Out of ${zones} keep-out zone${zones === 1 ? '' : 's'}` : '')
    + leftOut
    + (o1.bandFrom === 'deepest' ? '.'
      : `. No option goes shallower than its depth less the ${steer} ft you steer within, except to get out of a cove.`);
}

/**
 * HIS CATCHES OF THE DAY'S FISH ON THIS WATER, whole journal records: each fish once, with a position on
 * this water's chart. The same set the loop counts (trollForMe()), with everything the journal holds
 * about each one, for the legs to hand the model.
 */
function catchesOnThisWater() {
  const want = String(T.species || '').trim().toLowerCase();
  if (!want || typeof T.depthAt !== 'function') return [];
  return oneFishEach((state.CATCHES || [])
    .filter((c) => c && String(c.species || '').trim().toLowerCase() === want && hasPosition(c)))
    .filter((c) => {
      const ft = T.depthAt([parseFloat(c.lon), parseFloat(c.lat)]);
      return ft != null && Number.isFinite(Number(ft));
    });
}

/**
 * WHAT THE MAIN MAP NEEDS TO DRAW THE LOOP JUST LAID -- see loop-on-map.js. The loop, the turns it
 * was asked for, and the names the bar on the map reads them under.
 */
export function loopForMap() {
  return {
    loop: T.lastLoop || null, via: T.lastVia || [], why: T.loopWhy || null, noWater: !!T.loopNoWater,
    pieces: T.pieces,   // the water Find water read -- a new array each time it reads any
    slug: T.r2Key || null, lake: T.lake || null, rampName: T.rampName || null, ramp: T.ramp || null,
    species: T.species || null, status: $('wgStatus')?.textContent || '',
    // the turns the fishing reports gave (trollForMe), and why there were none
    reportTurns: T.reportTurns || [], reportSaid: T.reportSaid || null,
    // the areas the reports name, and the option the day is laid as (layAreaOption)
    areaDay: T.areaDay || null, areaPick: Number.isInteger(T.areaPick) ? T.areaPick : null, areaSaid: T.areaSaid || null,
    rampAdvice: T.rampAdvice ? rampAdviceSaid(T.rampAdvice, T.rampName, T.species) : '',
  };
}

/**
 * THE SAME "IS THIS A RIVER" FIND WATER ASKS, before it is pressed: a river day is one path up one
 * bank and back down the other, which the Smart Plan path lays (river-drifts.js), not a loop.
 */
export function riverHere() {
  const inp = readInputs();
  return !!(inp.lakeName && saysRiver(registryRecordFor(inp.lakeName)));
}

/**
 * THE SMART PLAN TAB'S "PLAN IT AS ONE TROLL": Find water, Troll it for me, Build the day, in a row.
 *
 * The same form drives both tabs, so this is nothing new -- the three buttons he would otherwise
 * press on the Pick Water tab, pressed for him, with the Pick Water status line shown on this tab
 * while they run. The water comes out ticked on the Pick Water tab, so he can open it and change any
 * of it and build again.
 */
export async function trollPlan() {
  const show = () => {
    const src = $('wgStatus'), dst = $('smartPlanStatus');
    if (src && dst) { dst.textContent = src.textContent; dst.style.color = src.style.color; }
  };
  const watch = setInterval(show, 250);
  try {
    const before = T.pieces;
    await findWater();
    if (T.pieces === before || !T.pieces.length) return;     // Find water said why, on the status line
    await trollForMe();
    if (!T.trollOrder || !T.picked.size) return;
    await buildFromPicked();
  } finally {
    clearInterval(watch);
    show();
  }
}

/**
 * TURN THE TICKED WATER INTO A DAY.
 *
 * Everything about which water and in what order is already settled before this runs. The model
 * is called once, for tackle -- see plan-from-water.js and THE_FISHERMAN_CHOOSES § 12.
 *
 * The plan is then handed to the SAME renderer, timeline and globals the Smart Plan tab uses.
 * That is not laziness: `collectPlan()` reads `window._smartPlanTimeline`, so Preview, Print,
 * the GPX export and both download buttons all read from there. A plan that draws its own markup
 * into its own container is a plan that cannot leave the app -- which is exactly what v2 did
 * before ONE_PATH_TO_THE_SCREEN, and every export came up empty.
 */
export async function buildFromPicked() {
  // WHERE THE MINUTES GO, marked off the status line -- see step-timer.js.
  const timer = stepTimer();
  const say = (m, bad) => {
    timer.mark(m);
    const el = $('wgStatus');
    if (el) { el.textContent = m; el.style.color = bad ? 'var(--warn)' : 'var(--muted)'; }
  };
  const picked = T.pieces.filter((p) => T.picked.has(p.key));
  if (!picked.length) return say('Tick some water first — this builds the day around what you pick.', true);

  // ON THE BOAT (11/30): what he says is tied on, and the trays. A plan for a later day (he plans the night before) reads
  // every tray and keeps which to load; a plan for today reads the trays ticked. Untouched until he sets it up.
  const onBoat = await boatForPlan(TACKLE_INVENTORY.filter((l) => l.trollable || l.castable), { date: T.dateStr });
  const castable = onBoat.inventory;

  // SAME PROMPT AS THE SMART PLAN TAB, because there is no reason a plan should carry less just
  // for having been chosen off the map. Without this, picking water inside a coastal zone got a
  // prompt that had never been told this is a 12.5 ft kayak on an estuary — two plans behaving
  // differently on the same boat on the same water, which is the divergence this file's own
  // header warns about.
  // IS THE LAUNCH OPEN, by Google's listing -- same check, same sentence, as the Smart Plan path
  // (launch-status.js). Asked now, read after the model answers.
  const launchStatus = askLaunchStatus({ worker: CF_WORKER_URL, lonLat: T.ramp });
  // The guides' monthly reports, for the prompt. He picked the water, so they choose nothing here;
  // the model reads them. See guide-reports.js.
  const guideAsk = askGuideReports({ worker: CF_WORKER_URL, slug: T.r2Key, date: T.dateStr });
  say('Reading the water…');
  const lakeState = await fetchWaterState(T.lake, T.dateStr, {
    worker: CF_WORKER_URL, launchTime: T.launchTime, species: T.species,
    point: T.ramp ? { lat: T.ramp[1], lon: T.ramp[0] } : undefined,
  });
  // From a cut-off pool, only what no gauge measured -- see poolOnlyState().
  const waterState = T.cutOff ? poolOnlyState(lakeState) : lakeState;
  // HIS OWN TRANSDUCER'S WATER TEMPERATURE BESIDE THE GAUGE'S (12/28, his "Sure" to #4). Null says nothing.
  if (waterState) waterState.waterTempHis = await hisWaterTempFor({ lakeName: T.lake, when: T.dateStr });
  // AND THE SURFACE AS LANDSAT LAST SAW IT (12/29), said beside both: the warm and cold water then, not today's number.
  if (waterState) waterState.waterTempSeen = tempSeenSaid(T.satellite);

  say('Asking the model for baits and speeds…');
  let r;
  try {
    r = await planFromWater({
      picked,
      // THE TROLL'S ORDER, while what is ticked is still exactly what trollForMe() ticked. Change
      // one tick and this is undefined, and planFromWater() goes back to shortest-first.
      order: trollOrderOf(picked) || undefined,
      // AND HOW THE TROLL RUNS EACH PIECE, under the same condition. See trollLeg().
      troll: trollOrderOf(picked) ? T.trollSteps : undefined,
      // AND THE SPEED THE DAY WAS LAID FOR (12/27), so its legs are timed at it and the model is told why.
      trollMph: trollOrderOf(picked) && T.areaDay ? T.layMph : undefined,
      trollMphWhy: trollOrderOf(picked) && T.areaDay ? T.layMphWhy : undefined,
      // AND LAID AGAIN AT THE SPEED THE MODEL RETURNS (1/2/27): see T.relayAt in trollForMe() and plan-from-water.js.
      relayAt: trollOrderOf(picked) && T.areaDay && typeof T.relayAt === 'function' ? T.relayAt : undefined,
      spots: T.spots,
      // WHAT HE TICKED, not what the app thinks is nearby. A spot he chose is a commitment the day
      // has to carry; the rest are still sent so the model can suggest one, but only these are his.
      chosenSpotKeys: [...T.pickedSpots],
      // So each leg's marks are pinned on the structure itself -- see legFrom().
      structures: T.structures || null,
      // THE WOOD HE HAS GONE OVER, for the assembler's wood rule. Smart Plan passes the same field.
      wood: T.woodFeatures || [],
      // So the prompt can say the reasons he picked by were written in today's water.
      todayOffsetFt: T.offsetFt || 0,
      ramp: T.ramp,
      slug: T.r2Key,
      // HIS CATCHES OF THIS FISH ON THIS WATER'S CHART, whole records -- the loop took only their
      // positions -- so each leg can tell the model when he caught them there and in what weather.
      catches: catchesOnThisWater(),
      catchSpecies: T.species ? [T.species] : undefined,
      month: Number(String(T.dateStr || '').split('-')[1]) || undefined,
      usableAh: T.usableAh,
      windowMin: T.windowMin,
      // THE SAME FORECAST THE CARD PRICED THE DAY WITH. The Water tab's cost card has called
      // dayCost() with `T.windByHour` since the hourly forecast existed; planFromWater() called it
      // without, so the card and the refusal were two prices for one day and the card's was the
      // dearer. A budget that disagrees with the number beside the tick boxes is worse than no
      // budget, because both look measured.
      windByHour: T.windByHour,
      launchTime: T.launchTime,
      returnTime: T.returnTime,
      planArgs: {
        // Blank is null and a typed 0 is 0; since 12/28 both mean no stops (stopsSkipped() in
        // plan-prompt.js, his "We can drop the casting spots for now"). A typed number asks for them.
        castStopsWanted: (() => {
          const raw = ($('wgStops')?.value ?? '').trim();
          if (!raw) return null;
          const n = parseInt(raw, 10);
          return Number.isFinite(n) && n >= 0 ? n : null;
        })(),
        water: T.lake, ramp: T.rampName, date: T.dateStr,
        launchTime: T.launchTime, returnTime: T.returnTime,
        species: [T.species], usableAh: T.usableAh,
        guideReports: await guideAsk,
        tackle: castable.map((l) => l.name),
        // THE THREE FIELDS buildPlanRequest READS THAT THIS PATH NEVER SENT.
        //
        // Ryan, 2026-08-30, on a Pick Water plan for Lake Wateree: "so that note shows up but the
        // plan actually shows the research profile". Both halves are true and that is the bug.
        // The plan card's briefing is assembled by lake-intel from the profile; the PROMPT got
        // `intel: undefined`, fell to "NOTHING. No researched profile exists for this water", and
        // the model dutifully wrote it into the rationale: "Since no profile exists for this
        // water, rely on sonar". Wateree's profile is v140.0 at 96% confidence, 66 ft max depth,
        // a 27 ft summer thermocline, and Pick Water was loading it -- for `depthBandFor` only,
        // three lines up -- and then throwing it away.
        //
        // Smart Plan has sent `intel` since 2026-08-07. Two planners, one prompt, one of them
        // filling it.
        // THE OPERATOR'S SEASONAL CURVE, from whichever of USACE, TVA or Duke runs this water --
        // see the `pool` block in fetchWaterState(). Null on a water nobody manages, which is
        // the honest answer for a natural lake.
        intel: T.intelFor ? T.intelFor(
          (waterState && waterState.pool && Number.isFinite(waterState.pool.seasonalDrawdownFt))
            ? { limnology: { seasonalDrawdownFt: waterState.pool.seasonalDrawdownFt } } : null)
          : null,
        // THE FOURTH FIELD, AND IT WENT IN THE SAME WAY THE OTHER THREE DID. Smart Plan reaches
        // buildPlanRequest through buildSmartPlanV2, which resolves `thermoclineNormFor` for it;
        // Pick Water calls buildPlanRequest itself from plan-from-water.js, so a callback left
        // here unread means the prompt gets `thermoclineNorm: undefined` and the block never
        // prints. one-prompt-two-planners.test.js caught it the same day it went in -- which is
        // the whole reason that test exists, and it names the three that got here before it.
        thermoclineNorm: T.thermoclineNormFor ? T.thermoclineNormFor(
          (waterState && waterState.pool && Number.isFinite(waterState.pool.seasonalDrawdownFt))
            ? { limnology: { seasonalDrawdownFt: waterState.pool.seasonalDrawdownFt } } : null)
          : null,
        // THE DEEPEST OXYGENATED WATER, MEASURED -- the only number the bait gate stands on.
        oxygenFloorFt: T.oxygenFloorFor ? T.oxygenFloorFor(null) : null,
        inventory: castable,
        hazards: T.hazards,
        // ONE PROMPT, TWO PLANNERS -- the fifth field to get here after intel,
        // thermoclineNorm and the depth band. lightPromptBlock() reads it.
        weatherByHour: T.weatherByHour,
        // AND THE SEVENTH, for the same block. The hourly sky says what the light IS; this says
        // what anybody has published about fishing it, with the source on each line.
        lightFacts: T.lightFacts || null,
        // AND WHERE THE FISH SIT, off the same profile. seasonalDepth, waterDepthUnderFish,
        // holdingPattern and seasonalPattern are the four fact categories nothing else in this
        // prompt carries -- the rest are printed off the structured profile by researchIntel().
        patternFacts: T.patternFacts || null,
        // AND THE EIGHTH. Resolved in findWater() where the state and the date are; forwarded
        // here for the same reason every field above it is.
        inshoreSeason: T.inshoreSeason || null,
        seabedHabitat: T.seabedHabitat || null,
        snapEligible: snapEligibleFrom(castable),
        // `castable` is `trollable || castable` -- the whole bag. Which half may go behind the
        // boat has to be said, or a cast-only soft plastic looks like a crankbait to the model.
        trollable: castable.filter((l) => l.trollable).map((l) => l.name),
        // THE SAME OBJECT SMART PLAN SENDS, from the same builder. This was `{ ft, holding,
        // meaning }` -- the word "suspended" with nothing attached to it, and no `note`, which
        // is the only place the prompt is told what holding MEANS. Ryan, 2026-08-30: "this thing
        // still has no understanding of suspended fish."
        // FROM `T`, BECAUSE `date` LIVES IN findWater() AND THIS IS NOT findWater().
        //
        // It was `getSeason(date)` and it threw "date is not defined" on every press of Build the
        // day from what I picked -- a ReferenceError, so the whole build died before it reached
        // the model. Ryan found it the first time he pressed the button after I added the line.
        // `T.dateStr` is what findWater() stored for exactly this, and line 618 builds the same
        // Date from it the same way.
        // WHAT IS TIED ON NOW (11/28): his newest saved plan for this water and this day. A toss-up keeps it; a rod
        // changes only for a bait clearly more likely to catch fish. Null picks fresh. See tied-on.js.
        // ON THE BOAT FIRST (11/30): what he said is on each rod; with nothing said, the last saved plan as before.
        tiedOn: onBoat.tiedOn || await tiedOnNow({ slug: T.r2Key, water: T.lake, date: T.dateStr }),
        conditions: { ...(T.conditions || {}),
                      depthBand: describeDepthBand(T.depth, T.species,
                                                   getSeason(new Date(`${T.dateStr}T12:00:00`),
                                                             T.waterTempF)) },
        waterState,
      },
      // CLAUDE ON THIS PC WHEN IT IS RUNNING, GEMINI WHEN IT IS NOT -- see claude-bridge.js.
      askModel: claudeFirstAsker(modelAsker(CF_WORKER_URL), { say }),
      // FOR planArgsFrom(), which validates the model's answer before the assembler sees it.
      // `tackle` is what the bag actually holds, so a lure the model invented is caught by name;
      // `connectionOf` is how a lure gets seated on a rod that can carry it — tie-only lures onto
      // the fluoro rods, snap-friendly onto the snap rods. Without both, that pass runs blind.
      tackle: castable.map((l) => l.name),
      connectionOf: (name) => {
        const hit = lureNamed(name);   // his A-rig built on the rod too (1/2/27, lureNamed() in tackle-inventory.js)
        return hit ? connectionFor(hit.type) : null;
      },
      // and which of those go on a snap rod first: the A-rig (snapFirst in lure-knowledge.js, 11/6)
      snapFirstOf: (name) => {
        const hit = lureNamed(name);
        return !!hit && snapFirst(hit.type);
      },
      // The loadout carries a lure NAME; the depth maths needs the inventory object, because
      // LURE_KNOWLEDGE is keyed by `type` and the lead ratio scales on `weightOz`. Without this
      // the bait-depth ceiling is simply not checked — see capBaitDepth() in plan-assemble.js.
      // His A-rig built head by head on the rod is not in TACKLE_INVENTORY: see lureNamed() for the plan it cost (1/2/27).
      lureByName: lureNamed,
      // Every line out in whole colours of his colour line (1/2/27; his 12/31: "no half of a color is difficult to judge").
      wholeColours: true,
      // `routeWater`, NOT `transit`. `transit` is the SYNCHRONOUS lookup the assembler walks leg
      // by leg; `routeWater` is the async fetcher planFromWater() prefetches every pair with.
      // Handing the fetcher over as `transit` is half of what broke the build on 2026-08-11 —
      // see the note in plan-from-water.js.
      // HIS FLOOR, ASKED FOR DIRECTLY. See waterRouter() for why nobody had ever sent one.
      // and out between the docks where they are measured, home in between them (ramp-line.js, 12/22)
      // and straight into where the lines go in, not past it and back (plan-areas.js comesStraightIn(), 12/26)
      routeWater: byTheLane(comesStraightIn(waterRouter(CF_WORKER_URL, T.r2Key, { minDepthFt: TRANSIT_MIN_DEPTH_FT }), T.depthAt,
                                            { floorFt: TRANSIT_MIN_DEPTH_FT }), T.ramp, pastTheDocks(T.ramp)),
    });
  } catch (e) { return say(`Failed: ${e.message}`, true); }

  if (!r.plan) return say((r.problems && r.problems[0]) || 'No plan', true);

  // A FISH THE RESEARCH DOES NOT PLACE IN THIS WATER, ahead of the notes added here -- same line,
  // same place, as the Smart Plan path (rosterNote() in species-selector.js).
  //
  // FROM T, NOT FROM SCOPE. `roster` is a local of findWater() -- preparePlanInputs() hands it back
  // there -- and db25a58 wrote this line here, where no `roster` exists, so every Build the day threw
  // "roster is not defined" after the model had already answered (Ryan, 2026-10-03). findWater() now
  // carries it across the gap on the tab state, the way every other fact this function needs is.
  if (T.roster) r.problems = [T.roster, ...(r.problems || [])];

  // WHAT THE MODEL GOT WRONG, ON SCREEN. Every one of these was being computed and discarded:
  // a rod the boat does not carry, a lure the bag does not hold, a leg with no rods deployed, a
  // bait shortened to clear a shoal. The Smart Plan tab has always shown them.
  // AN OVERRIDE THAT HAPPENS SILENTLY IS THE SAME AS NO OVERRIDE. Same note, same reason, as the
  // Smart Plan path: when the water overrules the calendar it changes the depth band, the
  // structure weights and which research entry was read, and he has to be able to see it.
  const sn = seasonNote(new Date(`${T.dateStr}T12:00:00`), T.waterTempF);
  if (sn) r.problems = [...(r.problems || []), sn];

  // WHICH WIND THE SAFETY CALL WAS MADE ON. Same note, same reason, as the Smart Plan path: a
  // daily maximum cannot tell a calm dawn from a blown-out noon, and the model was asked to rule
  // on wind for a 12.5 ft kayak either way. Never silent about which one it had.
  if (!(T.windByHour && T.windByHour.length)) {
    r.problems = [...(r.problems || []),
      'no hourly wind for this water — the safety call was made on a daily maximum, '
      + 'which cannot tell a calm dawn from a blown-out noon'];
  }
  // FOG HOLDS THE LAUNCH, AND UNTIL WHEN. Same note, same source, as the Smart Plan path -- see
  // fogNote() in plan-preflight.js (change request 23).
  const fog = fogNote(T.weatherByHour, {
    launchTime: T.launchTime,
    waterTempF: lakeSurfaceTemp(waterState, T.waterTempF).tempF,
  });
  if (fog) r.problems = [...(r.problems || []), fog];
  // AND WHEN THE WATER WAS BEING PULLED -- same line as the Smart Plan path (item 46).
  const movingNote = movingWaterNote(T.conditions && T.conditions.movingWater);
  if (movingNote) r.problems = [...(r.problems || []), movingNote];
  // Or, from a cut-off pool, that no gauge reads it -- same line as the Smart Plan path.
  const cutNote = cutOffNote(T.cutOff);
  if (cutNote) r.problems = [...(r.problems || []), cutNote];
  // ANOTHER LANDING CLOSER TO THE WATER HE PICKED. Same check, same router, as the Smart Plan
  // path -- see closer-landing.js (change request 10). A failure costs the plan nothing.
  say('Checking the other landings…');
  const closer = await closerLanding({
    plan: r.plan, launch: T.ramp,
    // Only the landings on the pool his ramp launches onto -- see sameWaterLandings().
    landings: sameWaterLandings(await poolsFor(T.r2Key), T.ramp, await landingsFor(T.r2Key)).filter((l) => !closedNow(l)),
    route: waterRouter(CF_WORKER_URL, T.r2Key, { minDepthFt: TRANSIT_MIN_DEPTH_FT }),
  }).catch((e) => { console.warn('[pick-water] closer landing check failed:', e && e.message); return null; });
  const closerNote = closerLandingNote(closer, T.rampName);
  if (closerNote) r.problems = [...(r.problems || []), closerNote];
  const ls = launchStatusNote(await launchStatus, T.rampName);
  if (ls.warning) r.problems = [...(r.problems || []), ls.warning];
  if (ls.decision && r.plan) r.plan.decisions = [...(r.plan.decisions || []), ls.decision];
  // What the plan read from the guides goes with the plan, so the trip report shows the same thing.
  // Of the years of reports, only the block it was given (savedGuide), not some hundreds of them.
  const guide = await guideAsk;
  if (guide && r.plan) r.plan.guideReports = savedGuide(guide, [T.species], T.dateStr);
  // THE BOXES TO LOAD: the trays as they stood, for the rigging list (traysToLoad() in rods-at-launch.js).
  if (onBoat.snapshot && r.plan) r.plan.onBoat = onBoat.snapshot;
  // THE WIND ACROSS THE WATER HE PICKED (change request 22). Each troll leg is stamped with its
  // roughest hour, and one that reaches his own 1 ft says so -- see wind-waves.js. He chose this
  // water himself, so it is said, never re-ordered. No boundary, no measurement, nothing said.
  const boundaryFc = await packFetcher(CF_WORKER_URL)(`/${T.r2Key}/boundary.geojson`);
  const rough = roughLegs(r.plan, shoreRays(boundaryFc), T.windByHour);
  if (rough.length) r.problems = [...(r.problems || []), ...rough];
  // HOW LONG IT TOOK AND WHERE, from the press of Build -- same line as the Smart Plan path.
  r.timings = timer.report();
  const took = timingNote(r.timings);
  if (took && r.plan) r.plan.decisions = [...(r.plan.decisions || []), took];

  if (r.problems && r.problems.length) {
    console.warn('[pick-water] the plan came back with %d problem(s):', r.problems.length);
    for (const p of r.problems) console.warn('  •', p);
  }

  const built = planToTimeline(r.plan, {
    depthBand: T.band,
    holding: T.holding || null,
    warnings: r.problems || [],
  });
  installTimeline(window, built);
  renderSmartPlanUI({
    routeRods: built.routeRods, routeSpeeds: built.routeSpeeds,
    speedMph: built.cards[0] ? built.cards[0].speedMph : TROLL_MPH,
    stopCandidates: built.stopCandidates,
    scoutReport: built.rationale,
    // THE MAJORS, ON THE CARD. Same line the Smart Plan tab draws, from the same windows this day
    // was built with -- see `T.solunar`.
    solunar: T.solunar
      ? `Majors ${(T.conditions && T.conditions.solunar
                   ? T.conditions.solunar.majors : []).join(', ')}` : '',
    cardDefs: built.cards, unified: built.timeline,
    rodsSource: { plan: r.plan, timeline: built.timeline, castRods: built.castRods },
  });
  syncSpread(built.cards, built.routeRods, built.routeSpeeds);

  // THE MODEL'S NO-GO, AND EVERYTHING ELSE IT WANTED TO SAY, ON SCREEN.
  //
  // planIssuesHtml() had one call site and it was in smart-plan-v2-wiring.js. It draws two
  // things: the red NO-GO panel when the model rules the day unsafe for a 12.5 ft kayak, and the
  // "N things the plan wants to tell you" list. Neither had ever appeared on this tab. Over 15
  // sustained or 20 gusting is a no-go whichever tab picked the water.
  //
  // AFTER renderSmartPlanUI, not before: that function sets innerHTML on the container, so
  // anything inserted first is wiped. Same order as the Smart Plan path, and the same reason.
  const issues = planIssuesHtml(r.plan, r.problems);
  const uiOut = document.getElementById('smartPlanUIContainer');
  if (issues && uiOut) uiOut.insertAdjacentHTML('afterbegin', issues);

  // THE PLAN HAS TO LEAVE THE APP OR IT IS NOT A PLAN, and this path had no way out.
  //
  // materialisePlan() had exactly one call site, in smart-plan-v2-wiring, so a day built from
  // picked water rendered on screen and wrote NOTHING to state.DATA -- no tracks, no waypoints,
  // and every export silently empty. That is the same failure the v2 comment records against its
  // own earlier self: `"gpx": { "tracks": 0, "trackPoints": 0 }` on a day describing miles of
  // trolling.
  //
  // PUBLISH THE PLAN THIS DAY WAS BUILT FROM.
  //
  // window._planV2 was written by smart-plan-v2-wiring and by nothing else, and plan-builder's
  // exporter reads it unconditionally. So a Pick Water day exported with the PREVIOUS Smart Plan
  // run's budget, legs, warnings and safety attached: measured on two exports of the same lake,
  // the Pick Water file carried 5 legs / 7,349 m / 14.08 Ah / 131 min against its own timeline of
  // 8 legs / 29,284 m, and a warning naming `wateree_lake#304`, a leg that day never had.
  //
  // materialisePlan() is already being handed r.plan on the next line, so the plan was here the
  // whole time — it simply was not the one anything downstream could see.
  // A DAY LAID AS OPTIONS AND BUILT AS IT WAS LAID: Option 1 is these legs, and the others go on the
  // unit beside them (optionTracks() in plan-tracks.js). The plan keeps what each one is, not its line
  // -- the line is the track -- so a saved plan draws them again in their colours.
  const laid = T.lastLoop && T.lastLoop.mode === 'options' && trollOrderOf(picked) ? T.lastLoop.options || [] : [];
  if (laid.length && r.plan) r.plan.options = laid.map(({ coords, ring, ...what }) => what);
  window._planV2 = r.plan;
  window._planV2Result = r;
  // Kept on the phone, so a reload on the water still has the plan to send the box (kept-day.js).
  keepPlan(r.plan);
  const gpx = materialisePlan(r.plan, { launch: T.ramp, win: window, options: laid });
  window._planV2Gpx = gpx;
  // HIS OWN MARKS ON THIS WATER, ready for the GPX Send the plan saves (1/1/27, marks-for-the-unit.js), off the chart
  // the day was laid on.
  try { readyMarksForTheUnit(r.plan, T.depthAt); } catch (e) { console.warn('[pick-water] his marks:', e && e.message); }
  renderAll();

  // WHAT THE DAY HAS TO SAY, HANDED TO THE THING THAT CAN SAY IT. The phone is not the interface:
  // "other than using it to take photos i really do not use it much... that is why we have the
  // notifications being sent to the echomap". notifications.js forwards to the Echomap over
  // ActiveCaptain and had zero importers, so every cue this plan produces had nowhere to go.
  // THE LIVE HAZARD POLL WAS NEVER STARTED ON THIS PATH. `loadSessionFromPlan` only arms it
  // when it is handed a worker URL and somewhere to ask about, and this call passed neither --
  // so `pollHazards()` returned on its first line, every five minutes, forever, while the Smart
  // Plan path a few files away polled correctly. Two entry points into one feature and only one
  // of them switched it on; found 2026-08-25 auditing the alert chain, which had never run in
  // the field. `T.ramp` is the launch this day was costed from, so it is the right place to ask
  // about until the boat reports a position of its own.
  const cues = loadSessionFromPlan(r.plan, {
    weatherByHour: T.weatherByHour,
    worker: CF_WORKER_URL,
    launch: launchFrom(T.ramp),
    date: T.dateStr || T.date || null,
    // THE SAME `sol` THIS DAY WAS BUILT WITH. It used to say "this path computes no solunar, so
    // it hands over none" -- true, and it did not have to be: solunarFor() is arithmetic on the
    // date and the ramp position, both of which findWater() has. The major and minor windows are
    // an alert the Echomap can act on, and one tab was arming them and the other was not.
    solunar: T.solunar || null,
    returnTime: T.returnTime || null,
  });

  // SAY THE ORDER OUT LOUD. The app reorders what he ticked, shortest-first, and says so.
  const seq = r.relaid ? '' : r.order.map((i) => T.pieces.indexOf(picked[i]) + 1).join(' → ');
  // THE REAL CLOCK, OFF THE ASSEMBLED PLAN, NOT THE STRAIGHT-LINE ESTIMATE.
  //
  // Ryan, 2026-08-11: "the picked water doesn't take into account transit time so it told me 6
  // hours of time but when i got the plan tab i was at almost 10 hours on the water."
  //
  // dayCost() DOES count transit — but at straight-line distance, against the CHEAPEST ordering,
  // and it says so in its own source: "A straight line is always the OPTIMISTIC answer." On
  // Wateree that understates it badly. Measured off his own saved plan: 6.2 mi of straight-line
  // moving became 17.9 mi over the water graph, 2.9x, because a lake with 257 km of shoreline
  // makes every straight line cross a peninsula. 306 minutes of transit against 286 of trolling —
  // the deadheading was the longer half of the day and the tab had quoted 100 minutes of it.
  //
  // The estimate stays where it is: it is instant, it is what makes ticking boxes feel live, and
  // it is honestly labelled a floor. But once the plan is BUILT the routed answer exists, so this
  // reports that one and names the gap rather than leaving two numbers to be discovered.
  const realMin = (r.plan.legs || []).reduce((s, l) => s + (l.estDurationMin || 0), 0);
  const est = r.dayCost.min;
  const clock = realMin > 0
    ? `${fmtHm(realMin)} on the water${realMin - est >= 20
        ? ` — ${fmtHm(realMin - est)} more than the ${fmtHm(est)} estimate, because the transits `
          + `are routed round the points rather than straight through them`
        : ''}. `
    : '';
  // A NO-GO IS THE HEADLINE OR IT IS NOT A NO-GO. The banner is already above the timeline; the
  // status line has to agree with it, or the sentence he actually reads says "Built 5 legs".
  // Same flag and same wording as the Smart Plan path, and `_planV2NoGo` is what anything asking
  // "did the app tell him not to launch" reads.
  if (r.plan.safety && r.plan.safety.isGo === false) {
    window._planV2NoGo = true;
    say(`🚨 NO-GO — ${r.plan.safety.warning || 'unsafe conditions for a kayak'}`, true);
    document.querySelector('#planSubtabs button[data-plansub="plan"]')?.click();
    return r;
  }
  window._planV2NoGo = false;

  say(`${r.relaid
    ? `Built ${(r.plan.legs || []).filter((l) => l.type === 'troll').length} legs, the sweeps laid again at the ${r.relaid.mph} mph the plan fishes`
    : `Built ${picked.length} legs, fished shortest-first: ${seq}`}. `
    + `${clock}${r.dayCost.ah} Ah of ${T.usableAh}. ${gpx.tracks} tracks and ${gpx.waypoints} waypoints `
    + `for the Echomap — the charted structure is in there to check against the sounder. `
    + `${cues.positionCues} alerts loaded`
    + `${cues.weatherCues ? ` and ${cues.weatherCues} weather` : ''}`
    + `${isEnabled() ? '' : ' (turn alerts on to get them)'}. `
    + `Open the Smart Plan tab to see it.`);
  document.querySelector('#planSubtabs button[data-plansub="plan"]')?.click();
  return r;
}

export function initWaterTab() {
  // SAY WHAT THE TAB IS BEFORE IT HAS ANYTHING TO SHOW. An empty panel with one button reads as
  // broken -- which is exactly how it read on 2026-08-11 when the panel really was broken, and
  // the blankness gave no way to tell the two apart.
  const s = $('wgStatus');
  if (s) {
    s.textContent = 'Set the lake, ramp, date and species on the Smart Plan tab \u2014 this reads '
      + 'the same form \u2014 then press Find water. Depths here are MINIMUM WATER DEPTH, not '
      + 'bait depth.';
  }
  total();
  $('wgFind')?.addEventListener('click', () => findWater());
  $('wgBuild')?.addEventListener('click', () => buildFromPicked());
  $('wgTroll')?.addEventListener('click', () => trollForMe());
  // ONE BUTTON: the loop on the main map, turns clicked on the water, then Build. A dynamic import,
  // because loop-on-map.js reads this module (findWater, trollForMe, buildFromPicked).
  $('runTrollPlanBtn')?.addEventListener('click', async () => {
    try { (await import('./loop-on-map.js')).planAsOneTroll(); }
    catch (e) { console.error('[plan-water-ui] loop on the map failed to load', e); trollPlan(); }
  });
  $('wgSort')?.addEventListener('change', (e) => { T.sortBy = e.target.value; paint(); });
  // The total counts the stops he asks for, so it moves when he changes them.
  $('wgStops')?.addEventListener('input', () => total());
  $('wgLimit')?.addEventListener('change', (e) => {
    T.limit = Math.max(1, parseInt(e.target.value, 10) || 25); paint();
  });
  // The chips repaint the list, so they are a click and not a change. Repainting loses nothing:
  // T.pickedSpots is the source of truth for a tick and spotRow() reads it back.
  $('wgSpots')?.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-more]')) { T.spotLimit += 60; paintSpots(); return; }
    const btn = e.target?.closest?.('[data-kind]');
    if (!btn) return;
    // Changing the kind starts the window over -- 300 rows of ledge then 30 of cove would be
    // the old trapdoor wearing the filter's clothes.
    T.spotLimit = 30;
    const k = btn.dataset.kind;
    if (!k) T.spotKinds.clear();
    else if (T.spotKinds.has(k)) T.spotKinds.delete(k);
    else T.spotKinds.add(k);
    paintSpots();
  });
  $('wgSpots')?.addEventListener('change', (e) => {
    const k = e.target?.dataset?.spot;
    if (!k) return;
    if (e.target.checked) T.pickedSpots.add(k); else T.pickedSpots.delete(k);
    e.target.closest('.wg-spot')?.classList.toggle('picked', e.target.checked);
    total();
  });
  $('wgList')?.addEventListener('change', (e) => {
    const k = e.target?.dataset?.pick;
    if (!k) return;
    if (e.target.checked) T.picked.add(k); else T.picked.delete(k);
    // Repaint the map and the total, NOT the list — rebuilding the list under a click loses the
    // scroll position, and on 200 rows that is the difference between usable and infuriating.
    // Repaint only -- the canvas does not have to be rebuilt to change one lane's colour.
    paintMap(shown(), T.picked, T.ramp);
    e.target.closest('.wg-row')?.classList.toggle('picked', e.target.checked);
    // Spots are priced against the ticked water, so ticking water reprices every one of them.
    paintSpots();
    total();
  });
  // TAKING A JOIN. The two halves come off the list and the run they make goes on, ticked --
  // because the thing he chose is the run, not a pair of pieces he now has to remember belong
  // together. joinedPiece() builds it in the same shape buildPieces() does, so nothing below
  // this line knows a join happened.
  $('wgList')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button.wg-join');
    if (!btn) return;
    const j = T.joins[Number(btn.dataset.join)];
    if (!j) return;
    const merged = joinedPiece(T.pieces, j);
    if (!merged) return;
    const key = `j${T.joinsTaken++}`;
    // Everything row() reads that a fresh piece does not carry. `partners` is [] rather than
    // recomputed: ladderPartners() ranks the pieces it was given, and this run was not one of
    // them -- claiming a lap onto water measured against its halves would be a guess.
    const piece = { ...merged, key, partners: [],
                    shallowSide: null, shoreAspect: null,
                    reasons: reasons(merged, { minM: T.minM, fishBandFt: T.band,
                                               holding: T.holding, partners: [],
                                               todayOffsetFt: T.offsetFt }),
                    joins: [] };
    T.pieces.push(piece);
    for (const p of T.pieces) {
      if (p.runId === merged.joinedFrom[0] || p.runId === merged.joinedFrom[1]) T.picked.delete(p.key);
    }
    T.picked.add(key);
    paint();
  });

  const mapPx = (e, cv) => {
    const r = cv.getBoundingClientRect();
    const sx = T.mapHit.w / r.width;                       // CSS pixels -> the paint's own space
    return [(e.clientX - r.left) * sx, (e.clientY - r.top) * sx, sx];
  };
  let frame = 0;
  const repaintMap = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; paintMap(shown(), T.picked, T.ramp); });
  };
  // THE POINT UNDER THE CURSOR STAYS PUT, as it does on the main map.
  document.addEventListener('wheel', (e) => {
    const cv = e.target;
    if (!cv || cv.id !== 'wgMap' || !T.mapHit || !T.mapBase) return;
    e.preventDefault();
    const [px, py] = mapPx(e, cv);
    const F = frameOf(T.mapBase, T.view);
    const z0 = (T.view && T.view.z) || 1;
    const z1 = Math.min(64, Math.max(1, z0 * (e.deltaY < 0 ? 1.25 : 1 / 1.25)));
    if (z1 === z0) return;
    const c0 = F.centre, at = F.at(px, py), k = z0 / z1;
    T.view = z1 > 1 ? { z: z1, c: [at[0] + (c0[0] - at[0]) * k, at[1] + (c0[1] - at[1]) * k] } : null;
    repaintMap();
  }, { passive: false });
  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    const cv = e.target;
    if (!cv || cv.id !== 'wgMap' || !T.mapBase || e.pointerType === 'touch') return;
    drag = { x: e.clientX, y: e.clientY, F: frameOf(T.mapBase, T.view), moved: false, cv };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || !T.view || !(T.view.z > 1)) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const sx = mapPx(e, drag.cv)[2], { F } = drag;
    T.view = { z: T.view.z, c: [F.centre[0] - (dx * sx) / (F.kx * F.s), F.centre[1] + (dy * sx) / (F.ky * F.s)] };
    repaintMap();
  });
  // The click that ends a drag comes after this, so let it see the drag before it is forgotten.
  document.addEventListener('pointerup', () => { if (drag) setTimeout(() => { drag = null; }, 0); });

  // CLICKING THE WATER IS THE SAME ACT AS TICKING THE ROW, and on a canvas that means finding
  // the lane yourself. The SVG version read `data-key` off the path under the cursor; there are
  // no paths now, so the click is projected back through the same X/Y the paint used and the
  // nearest lane inside a finger's width wins. Anything further away is a click on the chart,
  // which is not a pick -- it should not silently tick the lane on the other side of the cove.
  document.addEventListener('click', (e) => {
    const cv = e.target;
    if (!cv || cv.id !== 'wgMap' || !T.mapHit) return;
    if (drag && drag.moved) return;                         // the end of a drag is not a click
    const [px, py, sx] = mapPx(e, cv);
    const { X, Y } = T.mapBase ? frameOf(T.mapBase, T.view) : T.mapHit;
    // TO THE LINE, NOT ITS CORNERS. Zoomed in, a lane's points can be a thumb apart on screen,
    // and a click on the line between two of them is still a click on the lane.
    const toSeg = (a, b) => {
      const ax = X(a), ay = Y(a), bx = X(b), by = Y(b);
      const L = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L)) : 0;
      return Math.hypot(ax + t * (bx - ax) - px, ay + t * (by - ay) - py);
    };
    let best = null, bd = 14 * sx;
    for (const q of shown()) {
      const cs = q.coords || [];
      for (let i = 0; i < cs.length; i++) {
        const d = i ? toSeg(cs[i - 1], cs[i]) : Math.hypot(X(cs[0]) - px, Y(cs[0]) - py);
        if (d < bd) { bd = d; best = q.key; }
      }
    }
    if (!best) return;
    const box = document.querySelector(`input[data-pick="${CSS.escape(best)}"]`);
    if (box) { box.checked = !box.checked; box.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  console.log('[plan-water-ui] ready');
}
