/**
 * THE DAY IS A LOOP, AND IT IS LAID ON THE MAIN MAP.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-10-04, after Pick Water's ticks and three buttons kept handing him something other
 * than a loop: "we keep adding stuff and none of it actually works the way i want", and on the
 * answer -- one button that replaces Pick Water and Generate Smart Plan, not a fifth way -- "lets
 * try it... if i just have to click something and not actually draw an entire route i will give a
 * chance... will it actually still use all of the structure and my catch history to build the loop
 * in areas that are fishy?"
 *
 * So "Plan it as one troll" does this, and nothing else:
 *   1. On a river it hands the day to the river plan (up one bank and back down the other) -- the
 *      loop is a lake thing, the same split Pick Water made (riverHere()).
 *   2. On a lake it reads the water (findWater), lays the loop (trollForMe) and draws it on the MAIN
 *      map at once, with the old plan taken off it, so what is on the screen is never last week's day.
 *   3. A click on the water is where a loop turns -- exactly there, not the middle of some lane -- and
 *      the loop is laid again through it. A click on a numbered turn takes it off. A turn no loop can
 *      reach on water deep enough says so on its marker instead of being dropped quietly.
 *   4. "Build this loop" asks the model for baits, stops and times (buildFromPicked) and the plan
 *      replaces the loop on the map.
 *
 * THE DAY IS OPTIONS FROM HIS FISH. Where his catches of this species are within reach, the day is laid
 * as options (plan-options.js; Ryan, 10/5: "It should never have been built around 1 depth"): Option 1
 * from the ramp over his fish and back, the rest water like theirs, every one numbered on the map and in
 * the GPX. A click on the water is not a turn then -- the options are laid from his fish. Where none of
 * his fish are within reach it is the contour loop, and a click is where a loop turns. The bar says what
 * each option or loop is.
 */

import { state } from '../core/state.js';
import { LOOP_COLORS, TRANSIT_COLOR } from './plan-to-timeline.js';
import { turnsReached } from './plan-troll-loop.js';
import { findWater, trollForMe, buildFromPicked, loopForMap, riverHere, optionShapeSaid, bandFromSaid, layAreaOption } from './plan-water-ui.js';
import { optionLines, RUN_MPH, hm, landingSaid, areaCountSaid, spotsOffSaid, overSpotSaid } from './plan-areas.js';
import { optionColor, optionBadge } from './plan-tracks.js';
import { hisFishWaterSaid } from '../utils/trip-summary.js';
import { turnSpotRecord, turnSpotsFor, linesInRecordFor, launchRecordFor, loadTurnSpots, saveTurnSpot, deleteTurnSpot, TURN_KIND, LINES_IN_KIND, LAUNCH_KIND } from './turn-spots.js';

const MAX_TURNS = 4;           // a day is at most four loops (trollLoop's maxPetals)
const S = {
  turns: [],                   // [{ at: [lon, lat], reached, offM }] in the order he clicked them
  key: null,                   // the water and ramp the turns were clicked on
  on: false,                   // the loop is on the map and a click on the water is a turn
  busy: false, again: false,   // laying a loop; and a click came in while it was
  building: false,
  hidOld: false,
  lines: null, marks: null, bar: null, barEl: null, watch: 0, clickTimer: 0, wired: false,
  lineFt: null,
  options: false,              // the day on the map is laid as options: a click is not a turn
  areas: false,                // ... in the areas the reports name (plan-areas.js)
  reportsCleared: false,       // he took every report turn off: they are not laid again on this water and ramp
  turnSpots: [],               // his turn spots for this water and landing (turn-spots.js): [{id, at}]
  linesIn: null,               // where his lines go in from this landing (turn-spots.js): {id, at} or null
  pendingSpot: null,           // a click on the water waiting for "Turn here going this way"
  spotMarks: null,
};

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mi = (m) => `${((Number(m) || 0) / 1609.34).toFixed(1)} mi`;
const hours = (min) => {
  const m = Math.round(Number(min) || 0);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The one button. */
export async function planAsOneTroll() {
  if (riverHere()) {
    if (S.on || S.lines || S.hidOld || S.bar) endPreview();     // a lake's loop is not this river's day
    const st = $('smartPlanStatus');
    if (st) st.textContent = 'A river: the day is up one bank and back down the other, so the river plan lays it.';
    $('runSmartPlanBtn')?.click();
    return;
  }
  if (!state.MAP_OK || typeof L === 'undefined') {
    // No map to draw on: the three steps in a row, as before.
    return (await import('./plan-water-ui.js')).trollPlan();
  }
  wire();
  S.building = false;
  showBar();
  hideOldPlan();
  goToMap();
  setBar({ busy: 'Reading the water…' });
  watch(true);
  try {
    const before = loopForMap().pieces;
    await findWater();
    const now = loopForMap();
    // FIND WATER STOPPED (no lake, no pack, a closed season...) and said why on its own status line,
    // the way trollPlan() always told: the water it read is not new. The bar says it, and the old plan
    // goes back on the map.
    if (now.pieces === before || !now.pieces || !now.pieces.length) {
      endPreview({ keepBar: true });
      setBar({ error: now.status || 'Find water stopped without saying why.' });
      return;
    }
    const key = `${now.slug}|${now.rampName}`;
    if (key !== S.key) { S.turns = []; S.key = key; S.reportsCleared = false; }
    // THE LAKE'S OWN CHART UNDER ITS LOOP, the way picking it on the map draws it: the depth bands the
    // lines ride, and his catch markers judged against this water, so a pin off it is not drawn
    // (catch-plot.js; Ryan, 10/4: "i am seeing fish on land in this area still"). Not awaited.
    if (now.lake) window.loadSupplementalForLake?.(now.lake);
    S.on = true;                // only now is a click on the water a turn
    const laid = await relay({ fit: true });
    // ONE PRESS DOES THE WHOLE DAY (1/2/27). Ryan, 12/30: "i don't need to see the loops before anymore with this new
    // change... since i am not choosing spots on the map right now... the one button should do it all in whatever order
    // makes the most sense". So the day laid goes straight on to the build; the card on the map has no button.
    if (laid) { watch(false); await build(); }
  } finally {
    watch(false);
  }
}

/** Lay the loop through the turns, as often as clicks came in while it was being laid. */
async function relay({ fit = false } = {}) {
  if (S.busy) { S.again = true; return null; }
  S.busy = true;
  watch(true);
  let laid = null;
  try {
    do {
      S.again = false;
      setBar({ busy: S.turns.length ? 'Laying the loop through your turns…' : 'Laying the loop…' });
      drawTurns();
      await loadSpots();
      const loop = await trollForMe({ via: S.turns.map((t) => t.at), noReportTurns: S.reportsCleared });
      const snap = loopForMap();
      // THE REPORTS' TURNS ARE HIS TURNS ON THE MAP (11/6): numbered, each saying which reports put it there, to take
      // off or add to like any turn he clicks.
      if (loop && !S.turns.length && !S.reportsCleared && (snap.reportTurns || []).length && (snap.via || []).length) {
        S.turns = snap.reportTurns.slice(0, MAX_TURNS).map((t) => ({ at: t.at, why: t.why, name: t.name }));
      }
      if (!loop) {
        clearLines();
        S.turns.forEach((t) => { t.reached = null; });
        drawTurns();
        // NO LOOP, AND THE BAR SAYS WHY -- not another planner's day in its place. This pressed the lane
        // plan where no click could make a loop, and Ryan, 10/4, testing more lakes, got a Smart Plan
        // NO-GO for two lanes 13 miles from his Marion ramp ("this warning below doesn't make sense????"):
        // the lane plan had matched the only lanes it could, far away, and the model rightly called the
        // commute a no-go. He chose one way to plan (`03a6380`); where it cannot lay a loop it says so.
        setBar({ error: snap.noWater && !S.turns.length
          ? `${snap.why || 'No loop came back from this ramp.'} A turn clicked on the map will not change that.`
          : snap.why || 'No loop came back.' });
        continue;
      }
      S.lineFt = loop.lineFt;
      S.options = loop.mode === 'options' || loop.mode === 'areas';
      S.areas = loop.mode === 'areas';
      if (S.options) S.turns = [];   // the options are laid from his fish, or in the reports' areas; no turn goes into them
      const r = turnsReached(S.turns.map((t) => t.at), loop);
      S.turns.forEach((t, i) => { t.reached = r[i].reached; t.offM = r[i].offM; t.passedBy = r[i].passedBy; });
      drawLoop(loop, fit);
      fit = false;
      drawTurns();
      drawSpots();
      setBar({ loop, snap });
      laid = loop;
    } while (S.again);
  } finally {
    S.busy = false;
    watch(false);
  }
  return laid;
}

async function build() {
  if (S.busy || S.building) return;
  S.building = true;
  S.on = false;                 // a click during the build is not a turn
  setBar({ busy: 'Building: baits, stops and times. This is the wait on Claude, about two minutes…' });
  watch(true);
  const before = window._planV2;
  try {
    await buildFromPicked();
  } finally {
    watch(false);
    S.building = false;
  }
  if (window._planV2 && window._planV2 !== before) { setBar({ built: true }); return; }
  // IT DID NOT BUILD: the loop is still his, on the map, with its turns and the button to try again.
  const why = $('wgStatus')?.textContent || 'no reason given';
  const snap = loopForMap();
  if (snap.loop && S.lines) {
    S.on = true;
    setBar({ loop: snap.loop, snap });
    setBar({ note: `The plan did not build: ${why}. Press Plan it as one troll to try again.` });
  } else {
    setBar({ error: `The plan did not build: ${why}` });
  }
}

// ── the map ─────────────────────────────────────────────────────────────────────────────────────

function wire() {
  if (S.wired) return;
  S.wired = true;
  // ANYTHING ELSE THAT DRAWS THE MAP ENDS THE LOOP PREVIEW -- a plan built, a saved plan opened --
  // so a loop being laid can never sit on top of a different day. renderMap() calls this first.
  window.endLoopPreview = () => { if (S.on || S.lines || S.hidOld) endPreview({ keepBar: S.building }); };
  // A DOUBLE CLICK ZOOMS; IT IS NOT TWO TURNS. The click waits a moment to see if a second follows.
  state.MAP.on('click', (e) => {
    if (!S.on || S.building) return;
    if ($('editMode')?.value === 'add') return;     // adding a waypoint
    if (window.autopilotTapping) return;            // a point for the steering box's route (autopilot-panel.js)
    clearTimeout(S.clickTimer);
    S.clickTimer = setTimeout(() => addTurn([e.latlng.lng, e.latlng.lat]), 260);
  });
  state.MAP.on('dblclick', () => clearTimeout(S.clickTimer));
}

function addTurn(at) {
  if (!S.on || S.building) return;
  if (S.areas) {
    // A DAY OF SWEEPS: a click on the water is where he turns them going that way (turn-spots.js).
    const snap = loopForMap();
    const sw = ((snap.areaDay && snap.areaDay.areas) || []).find((a) => a.sweeps);
    if (sw && snap.slug && snap.rampName) {
      S.pendingSpot = { at, water: snap.slug, landing: snap.rampName, from: sw.entry || snap.ramp };
      askSpot();
      return;
    }
    setBar({ note: 'The day is laid in the areas the fishing reports name, so a click on the water is not a turn. '
      + 'Pick a way to spend the day in the box.' });
    return;
  }
  if (S.options) {
    setBar({ note: 'These options are laid from your fish, so a click is not a turn. Every option is numbered on the '
      + 'map and goes in the GPX; the plan is built from Option 1.' });
    return;
  }
  if (S.turns.length >= MAX_TURNS) {
    setBar({ note: `A day is at most ${MAX_TURNS} loops, so at most ${MAX_TURNS} turns. Click a number to take one off first.` });
    return;
  }
  S.turns.push({ at, reached: null, offM: null });
  drawTurns();
  relay();
}

function removeTurn(i) {
  if (S.building) return;
  S.turns.splice(i, 1);
  if (!S.turns.length) S.reportsCleared = true;
  drawTurns();
  relay();
}

// ── HIS TURN SPOTS (turn-spots.js, 12/1) ─────────────────────────────────────────────────────────────────────────────
/** This water's and landing's spots, from his data. */
async function loadSpots() {
  const snap = loopForMap();
  const recs = snap.slug && snap.rampName ? await loadTurnSpots() : [];
  S.turnSpots = snap.slug && snap.rampName ? turnSpotsFor(recs, snap.slug, snap.rampName) : [];
  S.linesIn = snap.slug && snap.rampName ? linesInRecordFor(recs, snap.slug, snap.rampName) : null;
  S.launch = snap.slug && snap.rampName ? launchRecordFor(recs, snap.slug, snap.rampName) : null;
}

/** Each spot a small flag on the water, and where his lines go in another; a click on one asks to take it off. */
function drawSpots() {
  if (S.spotMarks) { S.spotMarks.remove(); S.spotMarks = null; }
  if (!S.areas || (!S.turnSpots.length && !S.linesIn && !S.launch)) return;
  const g = L.layerGroup();
  const flag = (sp, text, tip) => {
    const html = '<div style="transform:translate(-50%,-100%);white-space:nowrap;background:#ffffff;color:#0b1622;'
      + 'border:2px solid #0b1622;border-radius:6px;padding:0 5px;font:700 11px system-ui,sans-serif;cursor:pointer">'
      + `${text}</div>`;
    const m = L.marker([sp.at[1], sp.at[0]], { icon: L.divIcon({ className: '', html, iconSize: [0, 0], iconAnchor: [0, 0] }), keyboard: false });
    m.bindTooltip(tip, { direction: 'top' });
    m.on('click', (e) => { if (e && e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent); clearTimeout(S.clickTimer); askSpotOff(sp.id); });
    m.addTo(g);
  };
  for (const sp of S.turnSpots) flag(sp, '&#x27F2; turn', 'Your turn spot: the sweeps that go this way from here turn at it. Click to take it off.');
  if (S.linesIn) flag(S.linesIn, '&#x2193; lines in', 'Where your lines go in from this landing: the sweeps go out from here and pass by it. Click to take it off.');
  if (S.launch) flag(S.launch, '&#x2693; you launch', 'Where you put in for this landing: the run out starts here and the run home ends here. Click to take it off.');
  g.addTo(state.MAP);
  S.spotMarks = g;
}

/** The question in the bar, on top of what is there (as a note is). */
function askInBar(html) {
  if (!S.barEl) showBar();
  if (!S.barEl) return;
  let n = S.barEl.querySelector('[data-lom-ask]');
  if (!n) {
    n = document.createElement('div');
    n.setAttribute('data-lom-ask', '');
    n.style.cssText = 'margin-top:6px;padding:6px 8px;border:1px solid #ffd54f;border-radius:8px;color:#ffe082';
    S.barEl.insertBefore(n, S.barEl.children[1] || null);
  }
  n.innerHTML = html;
}

function askSpot() {
  const p = S.pendingSpot;
  if (!p) return;
  askInBar(`From ${esc(p.landing)}: turn your sweeps here going this way, put your lines in here, or is this where you launch? `
    + 'Each is kept for this landing, and replaces the one you set before (a turn spot the same way).'
    + '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><button data-lom="spot-yes" class="primary small">Turn here going this way</button>'
    + '<button data-lom="spot-in" class="small">Lines go in here</button>'
    + '<button data-lom="spot-launch" class="small">You launch here</button>'
    + '<button data-lom="spot-no" class="small">Cancel</button></div>');
}

function askSpotOff(id) {
  const lin = S.linesIn && S.linesIn.id === id;
  const lau = S.launch && S.launch.id === id;
  askInBar((lin ? 'Take where your lines go in off? The sweeps go out from the nearest water on the day\'s line again.'
    : lau ? 'Take where you launch off? The run out and the run home use the landing\'s own point again.'
    : 'Take this turn spot off? The sweeps that way turn where the plan lays them again.')
    + `<div style="margin-top:6px;display:flex;gap:6px"><button data-lom="spot-off" data-id="${esc(id)}" class="small">Take it off</button>`
    + '<button data-lom="spot-no" class="small">Keep it</button></div>');
}

async function spotYes(kind = TURN_KIND) {
  const p = S.pendingSpot;
  S.pendingSpot = null;
  if (!p) return;
  const rec = turnSpotRecord({ water: p.water, landing: p.landing, at: p.at, kind });
  if (!(await saveTurnSpot(rec, p.from))) {
    setBar({ note: kind === LINES_IN_KIND ? 'Where your lines go in did not save on this device.'
      : kind === LAUNCH_KIND ? 'Where you launch did not save on this device.' : 'The turn spot did not save on this device.' });
    return;
  }
  await relay();
}

async function spotOff(id) {
  await deleteTurnSpot(id);
  await relay();
}

function hideOldPlan() {
  S.on = false;
  if (state.LAYER && state.MAP.hasLayer(state.LAYER)) { state.MAP.removeLayer(state.LAYER); S.hidOld = true; }
}

function clearLines() {
  if (S.lines) { S.lines.remove(); S.lines = null; }
}

function endPreview({ keepBar = false } = {}) {
  clearLines();
  if (S.marks) { S.marks.remove(); S.marks = null; }
  if (S.spotMarks) { S.spotMarks.remove(); S.spotMarks = null; }
  S.pendingSpot = null;
  if (S.hidOld && state.LAYER) { state.LAYER.addTo(state.MAP); S.hidOld = false; }
  S.on = false;
  if (!keepBar) removeBar();
}

function goToMap() {
  const b = document.querySelector('#bottomNav button[data-tab="map"]');
  if (b && !b.classList.contains('active')) b.click();
}

/** The loop in the colours the built plan will use: out bright, home dashed in the dark twin. */
function drawLoop(loop, fit) {
  clearLines();
  const g = L.layerGroup();
  const ll = (c) => [c[1], c[0]];
  const pts = [];
  if (loop.mode === 'areas') drawAreas(loop, g, pts);
  if (Array.isArray(loop.cove) && loop.cove.length > 1) {
    L.polyline(loop.cove.map(ll), { color: '#000', weight: 5, opacity: 0.4, interactive: false }).addTo(g);
    L.polyline(loop.cove.map(ll), { color: TRANSIT_COLOR, weight: 2.5, opacity: 0.95, dashArray: '10,7', interactive: false }).addTo(g);
  }
  for (const leg of loop.mode === 'areas' ? [] : loop.legs || []) {
    const pair = LOOP_COLORS[leg.petal % LOOP_COLORS.length];
    const home = leg.half === 'back';
    const c = (leg.coords || []).map(ll);
    if (c.length < 2) continue;
    L.polyline(c, { color: '#000', weight: 6, opacity: 0.55, interactive: false }).addTo(g);
    L.polyline(c, { color: home ? pair[1] : pair[0], weight: 3, opacity: 1, interactive: false,
                    ...(home ? { dashArray: '12,6' } : {}) }).addTo(g);
    pts.push(...c);
  }
  // THE OTHER OPTIONS, each in its kind's colour, dotted where it is water like his fish's, and every
  // option's number on its own water -- the lap, or the head of the depth it turns at. Each is laid from
  // the ramp, so its line starts where Option 1's lines go in.
  for (const op of loop.options || []) {
    const color = optionColor(op);
    if (op.n > 1 && (op.coords || []).length > 1) {
      const c = op.coords.map(ll);
      L.polyline(c, { color: '#000', weight: 5, opacity: 0.45, interactive: false }).addTo(g);
      L.polyline(c, { color, weight: 2.5, opacity: 0.95, interactive: false, ...(op.own ? {} : { dashArray: '3,6' }) }).addTo(g);
      pts.push(...c);
    }
    if (Array.isArray(op.at)) {
      L.marker(ll(op.at), { interactive: false, keyboard: false,
        icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: optionBadge(op.n, color) }) }).addTo(g);
    }
  }
  if (Array.isArray(loop.ramp)) {
    L.circleMarker(ll(loop.ramp), { radius: 7, color: '#000', weight: 2.5, fillColor: '#ff1744', fillOpacity: 1, interactive: false }).addTo(g);
    pts.push(ll(loop.ramp));
  }
  g.addTo(state.MAP);
  S.lines = g;
  if (fit && pts.length) {
    for (const t of S.turns) pts.push(ll(t.at));
    // Clear of the bar in the top right corner, so the loop is not drawn under it.
    const barW = (S.barEl && S.barEl.offsetWidth) || 0;
    setTimeout(() => {
      state.MAP.invalidateSize();
      state.MAP.fitBounds(pts, { paddingTopLeft: [40, 40], paddingBottomRight: [barW + 50, 40], animate: false });
    }, 120);
  }
}

/**
 * THE AREAS ON THE MAP: every area the reports name as a dashed ring with its name, and the day chosen in them -- the
 * run trolled with the deep divers in white dashes, each lap line once in its own colour (the way home dashed), so a
 * lap gone round six times is one drawing.
 */
const AREA_RING = '#ffb300';
function drawAreas(loop, g, pts) {
  const ll = (c) => [c[1], c[0]];
  const day = loop.day || {};
  for (const a of day.areas || []) {
    const inDay = (day.options[loop.option] || {}).areas || [];
    L.circle(ll(a.at), { radius: day.radiusM, color: AREA_RING, weight: inDay.includes(a.key) ? 2.5 : 1.5,
                         opacity: inDay.includes(a.key) ? 0.95 : 0.6, fill: false, dashArray: '6,6', interactive: false }).addTo(g);
    L.marker(ll(a.at), { interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0], iconAnchor: [0, 0],
      html: `<div style="transform:translate(-50%,-50%);white-space:nowrap;background:rgba(11,22,35,.85);color:#ffe082;`
        + `border:1px solid ${AREA_RING};border-radius:6px;padding:1px 6px;font:700 11px system-ui,sans-serif">${esc(a.name)}`
        + `${a.near ? '' : ` · ${mi(a.run.lengthM)}`}</div>` }) }).addTo(g);
    pts.push(ll(a.at));
  }
  const drawn = new Set();
  const lapLines = [...new Set((loop.legs || []).filter((l) => l.half !== 'run').map((l) => l.lineFt))];
  for (const leg of loop.legs || []) {
    const c = (leg.coords || []).map(ll);
    if (c.length < 2) continue;
    if (leg.half === 'run') {
      L.polyline(c, { color: '#000', weight: 6, opacity: 0.5, interactive: false }).addTo(g);
      L.polyline(c, { color: '#ffffff', weight: 3, opacity: 0.95, dashArray: '10,6', interactive: false }).addTo(g);
      pts.push(...c);
      continue;
    }
    const k = `${c[0]}|${c[c.length - 1]}|${c.length}`;
    if (drawn.has(k)) continue;
    drawn.add(k);
    const pair = LOOP_COLORS[Math.max(0, lapLines.indexOf(leg.lineFt)) % LOOP_COLORS.length];
    const home = leg.half === 'back';
    L.polyline(c, { color: '#000', weight: 6, opacity: 0.55, interactive: false }).addTo(g);
    L.polyline(c, { color: home ? pair[1] : pair[0], weight: 3, opacity: 1, interactive: false, ...(home ? { dashArray: '12,6' } : {}) }).addTo(g);
    pts.push(...c);
  }
  // WHAT EACH SWEEP'S FAR END OFFERS (plan-areas.js, 2026-11-30): across and back down the other bank in magenta dots,
  // farther along the same line in cyan dots, the far end itself a ring. His to pick on the water; drawn so he sees them.
  const offered = new Set();
  for (const leg of loop.legs || []) {
    const sw = leg.sweep;
    if (!sw || !Array.isArray(sw.farEnd)) continue;
    // each sweep to new water has its own far end (12/27, plan-areas.js sweepsFrom(): `fresh`)
    const k = `${sw.arm}|${sw.lineFt}|${sw.fresh || 0}`;
    if (offered.has(k)) continue;
    offered.add(k);
    L.circleMarker(ll(sw.farEnd), { radius: 6, color: '#000', weight: 2, fillColor: '#ffffff', fillOpacity: 1, interactive: false }).addTo(g);
    for (const [o, color] of [[sw.cross, '#ff4081'], [sw.farther, '#18ffff']]) {
      const c = o && Array.isArray(o.coords) ? o.coords.map(ll) : [];
      if (c.length < 2) continue;
      L.polyline(c, { color: '#000', weight: 4, opacity: 0.35, interactive: false }).addTo(g);
      L.polyline(c, { color, weight: 2.5, opacity: 0.95, dashArray: '2,7', interactive: false }).addTo(g);
    }
  }
}

/** Another way to spend the day in the areas: laid at once, nothing measured again. */
function pickArea(i) {
  if (S.busy || S.building || !Number.isInteger(i)) return;
  const loop = layAreaOption(i);
  if (!loop) return;
  drawLoop(loop, false);
  setBar({ loop, snap: loopForMap() });
}

/** Numbered turns: white where a loop turns, red where none can, outlined while one is being laid. */
function drawTurns() {
  if (S.marks) { S.marks.remove(); S.marks = null; }
  if (!S.turns.length) return;
  const g = L.layerGroup();
  S.turns.forEach((t, i) => {
    const bad = t.reached === false && t.passedBy == null, pending = t.reached == null;
    const bg = bad ? '#ff1744' : '#ffffff', fg = bad ? '#ffffff' : '#0b1622';
    const html = `<div style="width:22px;height:22px;border-radius:50%;background:${bg};color:${fg};`
      + `border:2px ${pending ? 'dashed' : 'solid'} #0b1622;box-shadow:0 0 0 2px rgba(255,255,255,.7);`
      + `font:700 12px/18px system-ui,sans-serif;text-align:center;cursor:pointer">${i + 1}</div>`;
    const m = L.marker([t.at[1], t.at[0]], {
      icon: L.divIcon({ className: '', html, iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: false,
    });
    const line = S.lineFt != null ? `the ${Math.round(S.lineFt)} ft line` : 'the line';
    const before = S.turns.slice(0, i).some((u) => u.reached);
    const tip = pending ? `Turn ${i + 1}: laying the loop through it…`
      : t.reached === false && t.passedBy != null ? `Turn ${i + 1}: loop ${t.passedBy + 1} already goes past here (${t.offM} m off), so no loop of its own turns here: it would come back over that one.`
      : bad ? (before
        ? `Turn ${i + 1}: no loop gets here without going back over the loop before it, so the day is laid without it.`
        : `Turn ${i + 1}: no loop can get here from the ramp, so the day is laid without it.`)
      : t.offM > 60 ? (S.lineFt == null ? `Turn ${i + 1}: the loop goes to the nearest water it may use, ${t.offM} m from here.`
        : `Turn ${i + 1}: the loop turns ${t.offM} m from here, at the nearest water on its line (near ${line}).`)
      : `Turn ${i + 1}: the loop turns here.`;
    m.bindTooltip(`${t.why ? `<b>${esc(t.why)}</b><br>` : ''}${esc(tip)}<br><i>Click to take this turn off.</i>`,
      { direction: 'top', offset: [0, -12] });
    m.on('click', () => removeTurn(i));
    m.addTo(g);
  });
  g.addTo(state.MAP);
  S.marks = g;
}

// ── the bar on the map ──────────────────────────────────────────────────────────────────────────

function showBar() {
  if (S.bar) return;
  const Bar = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const d = L.DomUtil.create('div');
      d.style.cssText = 'background:rgba(11,22,35,.95);color:#e8eff4;border:1px solid rgba(232,239,244,.25);'
        + 'border-radius:10px;padding:10px 12px;max-width:340px;font:12px/1.45 system-ui,sans-serif;'
        + 'box-shadow:0 4px 18px rgba(0,0,0,.45);max-height:calc(100vh - 160px);overflow:auto';
      L.DomEvent.disableClickPropagation(d);
      L.DomEvent.disableScrollPropagation(d);
      d.addEventListener('click', (e) => {
        const a = e.target.closest('[data-lom]');
        if (!a) return;
        const what = a.dataset.lom;
        if (what === 'build') build();
        else if (what === 'area-opt') {
          // NOT A TURN ON THE MAP: the bar is redrawn by the pick, and Leaflet, finding the clicked row gone from the
          // bar, took the click for one on the water. Stopped here, and the pick laid after the click is done.
          e.stopPropagation();
          const i = Number(a.dataset.i);
          setTimeout(() => pickArea(i), 0);
        }
        else if (what === 'plan') document.querySelector('#bottomNav button[data-tab="plan"]')?.click();
        else if (what === 'spot-yes' || what === 'spot-in' || what === 'spot-launch' || what === 'spot-off' || what === 'spot-no') {
          // not a click on the water: the bar is redrawn by what follows (see area-opt)
          e.stopPropagation();
          const id = a.dataset.id;
          if (what === 'spot-no') { S.pendingSpot = null; a.closest('[data-lom-ask]')?.remove(); return; }
          setTimeout(() => (what === 'spot-yes' ? spotYes(TURN_KIND) : what === 'spot-in' ? spotYes(LINES_IN_KIND)
            : what === 'spot-launch' ? spotYes(LAUNCH_KIND) : spotOff(id)), 0);
        }
        else if (what === 'close') { removeBar(); if (!S.building && !S.busy) endPreview(); }
      });
      return d;
    },
  });
  S.bar = new Bar();
  S.bar.addTo(state.MAP);
  S.barEl = S.bar.getContainer();
}

function removeBar() {
  if (S.bar) { S.bar.remove(); S.bar = null; S.barEl = null; }
}

/** Copy the status line the work writes to into the bar while it runs. */
function watch(on) {
  clearInterval(S.watch);
  S.watch = 0;
  if (!on) return;
  S.watch = setInterval(() => {
    const live = S.barEl && S.barEl.querySelector('[data-lom-live]');
    const src = $('wgStatus');
    if (live && src) live.textContent = src.textContent;
  }, 300);
}

function setBar(o) {
  if (!S.barEl) showBar();
  if (!S.barEl) return;
  const snap = o.snap || loopForMap();
  const head = `<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">`
    + `<b style="font-size:13px">🎣 ${esc(snap.lake || 'Plan it as one troll')}${snap.rampName ? ` from ${esc(snap.rampName)}` : ''}</b>`
    + `<button data-lom="close" title="Close" style="background:none;border:none;color:#9fb3c3;font-size:14px;cursor:pointer;padding:0 2px">✕</button></div>`;
  const hint = '<div style="margin-top:6px;color:#9fb3c3">Not where you want it? <b style="color:#e8eff4">Click the water where a loop '
    + 'should turn</b> and it is laid again through that spot. Click a number to take that turn off.</div>';
  let body = '';
  if (o.busy) {
    body = `<div style="margin-top:6px;color:#ffd54f">${esc(o.busy)}</div>`
      + `<div data-lom-live style="margin-top:4px;color:#9fb3c3;max-height:3.2em;overflow:hidden">${esc($('wgStatus')?.textContent || '')}</div>`;
  } else if (o.error) {
    body = `<div style="margin-top:6px;color:#ff8a80">${esc(o.error)}</div>`
      + (S.on ? (S.turns.length ? '<div style="margin-top:4px;color:#9fb3c3">Take a turn off (click its number) or click somewhere else.</div>' : '') : '');
    if (S.on) body += hint;
  } else if (o.built) {
    body = '<div style="margin-top:6px;color:#69f0ae">Built. Baits, stops and times are on the Plan tab, and the plan is on the map.</div>'
      + '<div style="margin-top:8px;display:flex;gap:6px"><button data-lom="plan" class="primary small">Open the plan</button></div>'
      + '<div style="margin-top:6px;color:#9fb3c3">To change the loop, press Plan it as one troll again: your turns are kept.</div>';
  } else if (o.note) {
    // A NOTE GOES ON TOP OF WHAT IS THERE, so the Build button is not wiped to say it.
    let n = S.barEl.querySelector('[data-lom-note]');
    if (!n) {
      n = document.createElement('div');
      n.setAttribute('data-lom-note', '');
      n.style.cssText = 'margin-top:6px;color:#ffd54f';
      S.barEl.insertBefore(n, S.barEl.children[1] || null);
    }
    n.textContent = o.note;
    return;
  } else if (o.loop && o.loop.mode === 'areas') {
    body = areasBar(o.loop, snap);
  } else if (o.loop && o.loop.mode === 'options') {
    // Options from his fish only where the reports could not lay the day; it says why, and which ramp they would have.
    body = (snap.reportSaid ? `<div style="margin-top:6px;color:#9fb3c3">Not laid by the fishing reports: ${esc(snap.reportSaid)}.</div>` : '')
      + (snap.rampAdvice ? `<div style="margin-top:6px;color:#ffd54f">${esc(snap.rampAdvice)}</div>` : '')
      + optionsBar(o.loop, snap);
  } else if (o.loop) {
    const loop = o.loop;
    const byPetal = (loop.petals || []).map((p, i) => {
      const legs = (loop.legs || []).filter((l) => l.petal === i);
      const out = legs.filter((l) => l.half === 'out').reduce((a, l) => a + l.lengthM, 0);
      const back = legs.filter((l) => l.half === 'back').reduce((a, l) => a + l.lengthM, 0);
      const col = LOOP_COLORS[i % LOOP_COLORS.length][0];
      const s = p.score || {};
      return `<div style="margin-top:3px"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;`
        + `background:${col};margin-right:6px;vertical-align:-1px"></span><b>Loop ${i + 1}</b>`
        // and the shallow edge of its own Contour alarm, which it never goes under
        + `${p.lineFt != null ? ` on ${Math.round(p.lineFt)} ft` : ''}`
        + `${p.edgeFt != null ? `, never under ${Math.round(p.edgeFt)} ft` : ''}: ${mi(out)} out, ${mi(back)} home`
        // Every catch it goes past, the ones an earlier loop passed too -- going round again is the point. A loop the
        // reports laid says the place it turns at instead: his catches chose none of it.
        + (loop.byReports
          ? (p.via != null ? ` · turns at ${esc((S.turns[p.via] && S.turns[p.via].name) || `turn ${p.via + 1}`)}`
            : ' · no report place: the same depth, where the day had time left')
            + ` · ${plural(s.structure || 0, 'charted mark')}`
          : ` · past ${s.passes != null ? s.passes : (s.fish || 0)} of your ${esc(snap.species || '')} catches and ${plural(s.structure || 0, 'charted mark')}`)
        + '</div>';
    }).join('');
    const missed = S.turns.filter((t) => t.reached === false && t.passedBy == null).length;
    // WHICH LINE EACH LOOP RIDES -- his fish's line first, then round the same water a band over.
    const lines = [...new Set((loop.petals || []).map((p) => Math.round(p.lineFt != null ? p.lineFt : loop.lineFt)))];
    const byReports = loop.byReports && loop.byReports.depthOnly
      ? `<div style="margin-top:6px;color:#ffb300"><b>Laid on the fishing reports' depth</b>: ${esc(snap.reportSaid || 'they name no place for it')}, `
        + `so the loops ride the water they put your ${esc(snap.species || 'fish')} over within 3 weeks of this date, where the day has time. `
        + `Click the water where a loop should turn to choose a place.`
        + `${loop.byReports.yourFish ? ` It passes ${plural(loop.byReports.yourFish, 'of your catches', 'of your catches')}; they did not choose it.` : ''}</div>`
      : loop.byReports
      ? `<div style="margin-top:6px;color:#ffb300"><b>Laid by the fishing reports</b>: the numbered turns are the places they name most `
        + `for your ${esc(snap.species || 'fish')}${loop.byReports.anyFish ? ' (none names one for it, so any fish)' : ''} within 3 weeks of this date, `
        + `in any year from 2008. Hover a number for what they say there.`
        + `${loop.byReports.yourFish ? ` It passes ${plural(loop.byReports.yourFish, 'of your catches', 'of your catches')}; they did not choose it.` : ''}</div>`
      : snap.reportSaid ? `<div style="margin-top:6px;color:#9fb3c3">Not laid by the fishing reports: ${esc(snap.reportSaid)}.</div>` : '';
    const ramp = snap.rampAdvice ? `<div style="margin-top:6px;color:#ffd54f">${esc(snap.rampAdvice)}</div>` : '';
    body = byReports + ramp + `<div style="margin-top:6px">${mi(loop.trolledM)} trolled `
      + `on ${lines.length === 1 ? `the ${lines[0]} ft line` : `the ${lines.slice(0, -1).join(', ')} and ${lines[lines.length - 1]} ft lines`}: `
      + `about ${hours(loop.minutes)} of the ${hours(loop.budgetMin)} before your last hour.</div>`
      + byPetal
      + (missed ? `<div style="margin-top:6px;color:#ff8a80">${missed === 1 ? 'The turn' : `${missed} turns`} in red can't be reached, `
        + `so the day is laid without ${missed === 1 ? 'it' : 'them'} (hover over a number for why).</div>` : '')
      + `<details style="margin-top:6px"><summary style="cursor:pointer;color:#9fb3c3">Why this loop</summary>`
      + `<div style="margin-top:4px;color:#c9d6df;max-height:9em;overflow:auto">${esc(snap.status)}</div></details>`
      + hint
      // NO BUILD BUTTON (1/2/27): Plan it as one troll builds the day it lays
      + '<div style="margin-top:6px;color:#9fb3c3;font-size:11px">Plan it as one troll builds this: baits, line out and speed, about two minutes on Claude.</div>';
  }
  S.barEl.innerHTML = head + body;
}

/** "45-70 min" over an area's loops. */
function loopRange(loops) {
  const m = (loops || []).map((l) => l.minutes);
  if (!m.length) return '';
  const lo = Math.min(...m), hi = Math.max(...m);
  return lo === hi ? hm(lo) : `${lo}–${hi} min`;
}

/** The bar for a day in the reports' areas: the areas, the ways to spend the day (one is chosen), and its clock. */
function areasBar(loop, snap) {
  const day = loop.day;
  const sp = esc(snap.species || 'fish');
  const areas = day.areas.map((a) => `<div style="margin-top:3px"><b style="color:${a.mine ? '#80d8ff' : '#ffe082'}">${esc(a.name)}</b>: `
    + `${esc(areaCountSaid(a, { anyFish: !!(day.reports && day.reports.anyFish) }))} · `
    + `${a.near ? 'by the ramp' : `${mi(a.run.lengthM)} by water, ${hm(a.runMin)} at ${RUN_MPH} mph`}`
    + ` · ${a.acres} acres of ${day.waterFt[0]}–${day.waterFt[1]} ft`
    + ` · ${plural(a.laps.length, 'different loop')}, ${loopRange(a.laps)} each`
    + `${a.tooFar ? ' · <span style="color:#ff8a80">too far for this window</span>' : ''}`
    // the landing nearest it when that is not his, and a closure known for it, in red (plan-areas.js landingFor())
    + `${a.landing ? `<div style="margin-left:10px;color:${a.landing.closed ? '#ff8a80' : '#9fb3c3'}">${esc(landingSaid(a.landing))}</div>` : ''}</div>`).join('');
  const opts = day.options.map((op, i) => {
    const on = i === loop.option;
    return `<div data-lom="area-opt" data-i="${i}" style="margin-top:4px;padding:5px 7px;border-radius:7px;cursor:pointer;`
      + `border:1px solid ${on ? '#69f0ae' : 'rgba(232,239,244,.25)'};background:${on ? 'rgba(105,240,174,.12)' : 'transparent'}">`
      + `<b>${on ? '● ' : '○ '}${esc(op.label)}</b> · ${hm(op.fishingMin)} in the area${op.areas.length > 1 ? 's' : ''}`
      + `${op.runningMin ? `, ${hm(op.runningMin)} running with the divers out` : ''}</div>`;
  }).join('');
  const op = day.options[loop.option];
  const clock = optionLines(day, op).map((l) => `<div style="margin-top:2px">${esc(l)}</div>`).join('');
  const run = (op.steps.find((s) => s.kind === 'run') || {});
  const yours = day.areas.some((a) => a.mine);
  // A DAY OF SWEEPS (plan-areas.js, plan-held.js): held over the range, turned where he turns (turn-spots.js).
  const sw = day.areas.find((a) => a.sweeps);
  const held = sw && (sw.laps || []).map((l) => l.sweep).find((x) => x && x.held);
  const spots = S.turnSpots.length;
  const both = sw && new Set((sw.laps || []).map((l) => l.sweep && l.sweep.arm).filter(Boolean)).size > 1;
  // sweeps to water the day had not trolled yet, before any is gone round again (plan-areas.js sweepsFrom(), 12/27)
  const fresh = sw && (sw.laps || []).some((l) => l.sweep && l.sweep.fresh);
  // No invitation to set a turn or where the lines go in (12/27, his: "I don't want to set turn spots or lines in or anything
  // else... i want the app to do all of this"); ones already set are said, with how to take them off.
  const how = sw
    ? `The day is sweeps from where ${S.linesIn ? 'you put the lines in' : 'the lines go in'}, ${both ? 'one way then the other' : 'the same way each time (none could be laid the other way from there)'}`
      + `${fresh ? ', to new water before any is gone round again' : ''}`
      + `${held ? `, in straight legs, out over ${held.outRangeFt[0]}–${held.outRangeFt[1]} ft and back beside it over `
      + `${held.backRangeFt[0]}–${held.backRangeFt[1]} ft, never over water under ${held.floorFt} ft${overSpotSaid(sw.laps)}` : ''}.`
      + `${spots || S.linesIn ? ` ${[spots ? plural(spots, 'turn spot') : '', S.linesIn ? 'where your lines go in' : ''].filter(Boolean).join(' and ')} set: click a flag to take it off.` : ''}`
    : `The day is spent in an area, in different loops on the `
      + `${day.lines.map((l) => `${l} ft`).join(', ')} line${day.lines.length > 1 ? 's' : ''} before any is gone round again, `
      + 'not turned at it.';
  const lead = day.reports && day.reports.fromRamp
    ? `<div style="margin-top:6px;color:#ffb300"><b>Laid on the fishing reports' depth</b>: they give the water your ${sp} is over `
      + 'within 3 weeks of this date but name no place for it, so the day is from the ramp. '
    : `<div style="margin-top:6px;color:#ffb300"><b>Laid by the fishing reports</b>: the areas they name for your ${sp} `
      + `within 3 weeks of this date, in any year from 2008${yours ? `, and in blue, where your own ${sp} came from in the same weeks` : ''}. `;
  // his turn spot no sweep turns at, said where he set it (12/24: it was let go in silence)
  const off = spotsOffSaid(day);
  // THE WATER FROM HIS OWN FISH (12/27, plan-water-ui.js trollForMe()): said in its own colour, the reports' beside it.
  const hisW = day.hisWater
    ? `<div style="margin-top:6px;color:#69f0ae">${esc(hisFishWaterSaid(day.hisWater, snap.species || 'fish'))}`
      + (day.hisWater.reportsWaterFt ? ` The reports put your ${sp} over ${day.hisWater.reportsWaterFt[0]}-${day.hisWater.reportsWaterFt[1]} ft.` : '')
      + '</div>'
    : '';
  return lead + how + '</div>' + hisW
    + (off ? `<div style="margin-top:6px;color:#ff8a80">${esc(off)}</div>` : '')
    + areas
    + `<div style="margin-top:8px;color:#9fb3c3">Pick a way to spend the day:</div>${opts}`
    + `<div style="margin-top:6px;color:#c9d6df">${clock}</div>`
    + (run.rods ? `<div style="margin-top:4px;color:#9fb3c3">Runs at ${RUN_MPH} mph with ${esc(run.rods.map((r) => r.name).join(' and '))}: `
      + `they clear the ${Math.round(run.floorFt)} ft the run holds once out of the cove.</div>` : '')
    + (snap.areaSaid ? `<div style="margin-top:4px;color:#9fb3c3">${esc(snap.areaSaid)}</div>` : '')
    + `<details style="margin-top:6px"><summary style="cursor:pointer;color:#9fb3c3">Why this day</summary>`
    + `<div style="margin-top:4px;color:#c9d6df;max-height:9em;overflow:auto">${esc(snap.status)}</div></details>`
    // NO BUILD BUTTON (1/2/27): Plan it as one troll builds the day it lays
    + '<div style="margin-top:6px;color:#9fb3c3;font-size:11px">Plan it as one troll builds this: baits, line out and speed, about two minutes on Claude.</div>';
}

/** The bar for a day laid as options: what each one is, in number order, and Build for Option 1. */
function optionsBar(loop, snap) {
  const k0 = (loop.kinds || [])[0] || {};
  const ft = (b) => `${Math.round(b[0])}–${Math.round(b[1])} ft`;
  const rows = (loop.options || []).map((op) => {
    const dot = `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${optionColor(op)};`
      + 'margin-right:6px;vertical-align:-1px"></span>';
    const what = op.n === 1
      ? `${esc(optionShapeSaid(op))}${op.bandFrom === 'deepest' ? '' : `, ${ft(op.band)}`} (${esc(bandFromSaid(op, k0.readings || 0))})`
        + ` · ${mi(loop.trolledM)}, about ${hours(loop.minutes)} of the ${hours(loop.budgetMin)} before your last hour`
        + ` · past ${plural(loop.score.fish || 0, 'catch', 'catches')} of your ${esc(snap.species || '')}`
        + (op.runs ? `, ${plural(op.runs, 'run')} off it` : '') + (op.pins ? `, ${op.pins} too far (pins)` : '')
      : `${op.own ? `the other water your fish came from, ${ft(op.band)} · ${plural(op.fish || 0, 'fish', 'fish')}`
        : `water like your fish's (closest ${op.top}% of this lake), ${ft(op.band)}`}`
        + ` · ${op.shape === 'turn' ? 'out one side, turned at the end of your depth, back the other' : 'out one side, a lap, back the other'}`
        + ` · ${mi(op.lengthM)}, about ${hours(op.minutes)} from the ramp and back`;
    return `<div style="margin-top:4px">${dot}<b>Option ${op.n}</b>${op.n === 1 ? ' <i>(the day)</i>' : ''}: ${what}</div>`;
  }).join('');
  const dropped = (loop.dropped || []).length, longer = (loop.longer || []).length;
  return `<div style="margin-top:6px">${plural((loop.options || []).length, 'option')} from your fish, numbered on the map. `
      + 'Every one goes in the GPX; the plan is built from Option 1.</div>'
    + rows
    + (dropped ? `<div style="margin-top:4px;color:#9fb3c3">${plural(dropped, 'more place')} like it left out: more open than any `
      + 'water you have fished here.</div>' : '')
    + (longer ? `<div style="margin-top:4px;color:#9fb3c3">${plural(longer, 'other place')} your fish came from left out: a longer `
      + 'troll from this ramp than Option 1.</div>' : '')
    + `<details style="margin-top:6px"><summary style="cursor:pointer;color:#9fb3c3">Why these options</summary>`
    + `<div style="margin-top:4px;color:#c9d6df;max-height:9em;overflow:auto">${esc(snap.status)}</div></details>`
    // NO BUILD BUTTON (1/2/27): Plan it as one troll builds the day it lays
    + '<div style="margin-top:6px;color:#9fb3c3;font-size:11px">Plan it as one troll builds this: baits, line out and speed, about two minutes on Claude.</div>';
}
