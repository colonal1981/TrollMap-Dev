/**
 * WHAT THE PLAN ASKS OF HIM, ON THE PHONE, A MINUTE BEFORE THE PLACE IT HAPPENS.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-28, once the phone was going to ride where he can see it all day: "now that my phone will be open to
 * the app and displayed somewhere where i can see it all day long, we can actually use popups instead of boundaries to
 * tell me where the casting stops are or speed changes or pretty much any change in the app... lure changes, rod
 * changes all of that can be actual popups in the app". Put to him as cards that come up about a minute ahead with a
 * buzz and stay until Done, and the boundaries off the ECHOMAP: "lets build that... make sure the boundary files and
 * routes that could build them go away as well".
 *
 * So the ECHOMAP gets the route and the marks, and nothing that alarms (plan-tracks.js; the ADM writer is gone). What
 * the day asks of him comes from here, shown by the steering panel (autopilot-panel.js) off the box's own GPS:
 *
 *   - a trolling leg's start, where something changes: the lines go in (the first leg, and after a run with them
 *     up), the rods change, or the speed does. Each rod out, its lead, the speed, the water;
 *   - a run with the lines up, after a leg with them out;
 *   - a casting stop: what it is, how deep, how long, what to throw, how to sit on it;
 *   - a lure change: which rod, what goes on, what comes off, snap or retie;
 *   - the shallowest water on a leg, and wood the baits will meet (planCues(), as the timeline reads them).
 *
 * Mine, not his: the minute (`LEAD_S`), the 40-150 m it comes to, and a stop or a shoal coming up again after 300 m
 * away (a lap gone round again meets it again). A leg's start and a lure change come up once.
 *
 * Pure: no window, no DOM. planPopups() reads a plan; popupsDue() says which are due where the boat is.
 */

import { planToTimeline } from './plan-to-timeline.js';
import { planCues } from './plan-assemble.js';
import { SAME_WAY_DEG } from './turn-spots.js';

/** About a minute ahead, at the boat's own speed. */
export const LEAD_S = 60;
const LEAD_MIN_M = 40, LEAD_MAX_M = 150;
/** A stop, a shoal or wood comes up again once the boat has been this far from it. */
export const REARM_M = 300;
/** Close enough that ahead or behind no longer matters. */
const ON_IT_M = 20;
const MPS_PER_MPH = 0.44704;

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
/** Metres between two [lon, lat]. */
export function metres(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Degrees true from a to b, both [lon, lat]. */
function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const mi = (m) => `${((Number(m) || 0) / 1609.344).toFixed(1)} mi`;
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

/** The point `alongM` metres along a line of [lon, lat], by its own lengths. */
function along(co, alongM) {
  if (!Array.isArray(co) || !co.length) return null;
  let left = Math.max(0, alongM);
  for (let i = 1; i < co.length; i++) {
    const d = metres(co[i - 1], co[i]);
    if (left <= d) {
      const t = d ? left / d : 0;
      return [co[i - 1][0] + t * (co[i][0] - co[i - 1][0]), co[i - 1][1] + t * (co[i][1] - co[i - 1][1])];
    }
    left -= d;
  }
  return co[co.length - 1];
}

/** Where on the water `atM` metres along the day is: on the leg it falls in, scaled to that leg's own line. */
function pointAtM(plan, atM) {
  for (const leg of ((plan && plan.legs) || [])) {
    const co = leg.coordinates || [];
    if (co.length < 2 || !(leg.lengthM > 0)) continue;
    const s0 = leg.startM || 0;
    if (atM < s0 - 1e-6 || atM > s0 + leg.lengthM + 1e-6) continue;
    let total = 0;
    for (let i = 1; i < co.length; i++) total += metres(co[i - 1], co[i]);
    return { at: along(co, ((atM - s0) / leg.lengthM) * total), legId: leg.id };
  }
  return null;
}

/** "Lap 3, on the way out" -- off the runId the day was laid with; the card's own label otherwise. */
export function legName(leg, card) {
  const id = String((leg && leg.runId) || '');
  let m;
  if ((m = /lap(\d+)-(out|back)$/.exec(id))) return `Lap ${m[1]}, on the way ${m[2]}`;
  if ((m = /#loop(\d+)-(out|back)$/.exec(id))) return `Loop ${m[1]}, on the way ${m[2]}`;
  if (/-move\d+$/.exec(id)) return 'The move to the next lap';
  return clean(card && card.label) || (leg && leg.id) || '';
}

/**
 * WHAT PULLS THE BAIT, beside its line out (12/30). Ryan on Moultrie, of his bucktail's weight on the spreader: "Omg the
 * plan has changed from 3 then 2 then 1 how am I supposed to know that it doesn't say it on the screen or the popup unless
 * I am missing it". The words are stopRodLine()'s (plan-to-timeline.js): behind the diver, on a head, on the spreader with
 * a weight, behind an inline weight. A row has its weights as the card prints them.
 */
export function rigSaid(r) {
  const head = clean(r && r.jigWeight) ? `on the ${clean(r.jigWeight)} head` : '';
  if (r && r.diver) return [head, `behind the ${r.diver === true ? 'diver' : clean(r.diver)}`].filter(Boolean).join(' ');
  const w = clean(r && r.inlineWeight);
  const snap = clean(r && r.snapWeight);   // "2oz at 2 colours" (1/1/27)
  if (snap) return `on the ${snap.replace(/ at /, ' snap weight at ')}`;
  return head || (w ? (r.spreader ? `on the spreader with the ${w} weight` : `behind the ${w} inline weight`) : '');
}
const rodLine = (r) => `${r.rod} ${clean(r.lure)}${clean(r.color) ? ` (${clean(r.color)})` : ''}`
  + (rigSaid(r) ? `, ${rigSaid(r)}` : '')
  + (Number(r.lead) > 0 ? `, ${Math.round(Number(r.lead))} ft back` : '');

/**
 * THE SHALLOWEST WATER ON THE LINE A LEG RUNS (12/29), ft, or null. Ryan, 12/22 at Wateree: "if i switch lures i just
 * need to know what the shallowest point on the path is and then i can adjust as needed". The card's "Water 24-32 ft" is
 * not that number (Dec 22's Sweep 1 read 24-32 and its line's shallowest was 21.3). Read off the water on the line itself
 * (`envelopeLine`, 12/21, the shallow cards' own reading), else the wander's. Put to him 12/29, his: "1 and 2 I am good
 * with you doing".
 */
export function lineShallowestFt(leg) {
  const env = leg && Array.isArray(leg.envelopeLine) && leg.envelopeLine.length >= 3 ? leg.envelopeLine : leg && leg.envelope;
  if (!Array.isArray(env)) return null;
  const real = env.map(Number).filter((d) => Number.isFinite(d) && d >= 0);
  return real.length ? Math.min(...real) : null;
}
const ftSaid = (v) => `${Number.isInteger(v) ? v : v.toFixed(1)} ft`;

/** The day's timeline as the day's cards show it: the one read back from a saved file, else worked out from the plan. */
const timelines = new WeakMap();
export function timelineOf(plan) {
  if (!plan || !Array.isArray(plan.legs)) return [];
  if (Array.isArray(plan.savedTimeline) && plan.savedTimeline.length) return plan.savedTimeline;
  if (timelines.has(plan)) return timelines.get(plan);
  let tl = [];
  try { tl = planToTimeline(plan).timeline || []; } catch { tl = []; }
  timelines.set(plan, tl);
  return tl;
}

const leadsKept = new WeakMap();
/**
 * The longest line out anywhere in the day's plan, ft, as the day's cards show the rods; null when it gives none. The line
 * to a mark goes on past it until lures this far back have been over it (autopilot-panel.js wayToMark()). The longest,
 * so the box never says it is past before the lures are.
 */
export function longestLeadFt(plan) {
  if (!plan || !Array.isArray(plan.legs)) return null;
  if (leadsKept.has(plan)) return leadsKept.get(plan);
  let timeline = [];
  if (Array.isArray(plan.savedTimeline) && plan.savedTimeline.length) timeline = plan.savedTimeline;
  else { try { timeline = planToTimeline(plan).timeline || []; } catch { timeline = []; } }
  let most = null;
  for (const e of timeline) {
    if (!e || e.type !== 'troll') continue;
    for (const r of e.rods || []) { const v = Number(r && r.lead); if (v > 0 && (most == null || v > most)) most = v; }
  }
  leadsKept.set(plan, most);
  return most;
}

/**
 * Every popup the day has, in the order the boat meets them.
 *
 * @param {object} plan  the assembled plan (window._planV2): legs with coordinates, stops, changes
 * @returns {{id:string, kind:'in'|'rods'|'speed'|'lead'|'up'|'stop'|'change'|'depth'|'wood', at:number[], legId:string|null,
 *            atM:number, title:string, sub:string, lines:string[], note:string, once:boolean}[]}
 */
export function planPopups(plan) {
  if (!plan || !Array.isArray(plan.legs) || !plan.legs.length) return [];
  // A plan read back from a saved file carries the day's timeline as the app showed it (boxPlanFromSaved()): its legs
  // have their lines and stops but not the rods' working, so the rods and speeds are read from what was shown.
  let timeline = [];
  if (Array.isArray(plan.savedTimeline) && plan.savedTimeline.length) timeline = plan.savedTimeline;
  else { try { timeline = planToTimeline(plan).timeline || []; } catch { timeline = []; } }
  const card = new Map(timeline.filter((e) => e.type === 'troll' && e.legId).map((e) => [e.legId, e]));
  const out = [];

  // ── THE LEGS: lines in, rods, speed; and lines up for a run ──
  let prev = null, prevTroll = null;
  const legs = plan.legs.filter((l) => Array.isArray(l.coordinates) && l.coordinates.length >= 2);
  legs.forEach((leg, k) => {
    const c = card.get(leg.id) || {};
    const at = leg.coordinates[0];
    const atM = leg.startM || 0;
    if (leg.type === 'transit') {
      if (prev && prev.type !== 'transit') {
        const next = legs.slice(k + 1).find((l) => l.type !== 'transit');
        out.push({ id: `up:${leg.id}`, kind: 'up', at, legId: leg.id, atM, once: true,
                   title: 'Lines up',
                   sub: next ? `Run to ${legName(next, card.get(next.id)).toLowerCase()}` : 'The way home',
                   lines: [`${mi(leg.lengthM)} at ${leg.speedMph} mph`], note: '' });
      }
      prev = leg;
      return;
    }
    const rods = (c.rods || []).filter((r) => r && r.rod && clean(r.lure));
    // WHAT IS TIED ON, AND HOW FAR BACK, ARE TWO CHANGES. A rod with a new lure is a change of rods; the same lure let
    // out or wound in is a lead, and says so: on 11/30's day an A-rig went 96 ft back on a lap's way out and 100 ft on
    // its way home, which is not a new rod. The same lure on another weight is a change of rods (12/30): it comes in to
    // be changed, and the popup says the new weight.
    const tied = (r) => `${r.rod}|${clean(r.lure)}|${rigSaid(r)}`;
    const key = rods.map(tied).join(';');
    const leads = new Map(rods.map((r) => [tied(r), Number(r.lead) > 0 ? Math.round(Number(r.lead)) : null]));
    const linesIn = !prev || prev.type === 'transit';
    const rodsChanged = !linesIn && prevTroll && key !== prevTroll.key;
    const speedChanged = !linesIn && prevTroll && Number(leg.speedMph) !== Number(prevTroll.mph);
    const leadMoves = !linesIn && !rodsChanged && prevTroll
      ? rods.filter((r) => leads.get(tied(r)) != null && prevTroll.leads.get(tied(r)) != null
                          && leads.get(tied(r)) !== prevTroll.leads.get(tied(r)))
      : [];
    const leadText = (r) => `${r.rod} ${leads.get(tied(r)) > prevTroll.leads.get(tied(r)) ? 'out' : 'in'} to `
      + `${leads.get(tied(r))} ft back (was ${prevTroll.leads.get(tied(r))})`;
    if (linesIn || rodsChanged || speedChanged || leadMoves.length) {
      const was = new Set(prevTroll && !linesIn ? prevTroll.key.split(';') : []);
      const water = Number.isFinite(c.depthMin) && Number.isFinite(c.depthMax)
        ? (c.depthMin === c.depthMax ? `Water ${c.depthMin} ft` : `Water ${c.depthMin}-${c.depthMax} ft`) : null;
      // The shallowest on this leg's line, and, where the same baits stay in past it, the shallowest before they come up
      // or are changed (what a bait tied on now will go over).
      const here = lineShallowestFt(leg);
      const keyOf = (l) => ((card.get(l.id) || {}).rods || []).filter((r) => r && r.rod && clean(r.lure)).map(tied).join(';');
      let toUp = here;
      for (let j = k + 1; j < legs.length && legs[j].type !== 'transit' && keyOf(legs[j]) === key; j++) {
        const v = lineShallowestFt(legs[j]);
        if (v != null && (toUp == null || v < toUp)) toUp = v;
      }
      const shallowest = here != null
        ? `Shallowest on the line: ${ftSaid(here)}${toUp != null && toUp < here ? `; ${ftSaid(toUp)} further on with these baits` : ''}`
        : null;
      const kind = linesIn ? 'in' : rodsChanged ? 'rods' : speedChanged ? 'speed' : 'lead';
      // The way the leg goes from its start, for the lines going in (popupsDue()).
      const ahead = along(leg.coordinates, LEAD_MIN_M);
      const headingDeg = ahead && metres(at, ahead) > 1 ? Math.round(bearing(at, ahead)) : null;
      out.push({
        id: `leg:${leg.id}`, kind, at, legId: leg.id, atM, once: true, ...(kind === 'in' ? { headingDeg } : {}),
        title: kind === 'in' ? 'Lines in' : kind === 'rods' ? 'Change rods' : kind === 'speed' ? `Speed to ${leg.speedMph} mph`
          : (leadMoves.length === 1 ? leadText(leadMoves[0]).replace(/ \(was \d+\)$/, '') : 'Leads change'),
        sub: legName(leg, c),
        lines: [
          ...(linesIn || rodsChanged
            ? rods.map((r) => `${rodLine(r)}${rodsChanged && !was.has(tied(r)) ? ' (new)' : ''}`)
            : leadMoves.map(leadText)),
          `Troll at ${leg.speedMph} mph`,
          ...(water ? [water] : []),
          ...(shallowest ? [shallowest] : []),
        ],
        note: '',
      });
    }
    prevTroll = { key, leads, mph: leg.speedMph };
    prev = leg;
  });

  // ── THE STOPS AND THE CHANGES, as the timeline already resolved them ──
  for (const e of timeline) {
    if (e.type === 'stop_and_cast' && e.lat != null && e.lon != null) {
      const depth = Number.isFinite(Number(e.targetDepth)) && e.targetDepth != null ? `${Math.round(Number(e.targetDepth))} ft` : null;
      const mins = Number(e.estDurationMin) > 0 ? `about ${Math.round(Number(e.estDurationMin))} min` : null;
      out.push({
        id: `stop:${e.id}`, kind: 'stop', at: [Number(e.lon), Number(e.lat)], legId: e.legId || null, atM: e.atM || 0,
        once: false,
        title: `Casting stop: ${clean(e.name) || 'structure'}`,
        sub: [depth, mins].filter(Boolean).join(', '),
        lines: (e.recommendedLures || []).map(clean).filter(Boolean),
        note: clean(e.positioning) || clean(e.presentation),
      });
    } else if (e.type === 'change') {
      const p = pointAtM(plan, e.atM);
      if (!p) continue;
      out.push({
        id: `change:${e.id}`, kind: 'change', at: p.at, legId: e.legId || p.legId, atM: e.atM || 0, once: true,
        title: `${e.rodId}: tie on ${clean(e.to)}`,
        sub: e.from ? `Off comes ${clean(e.from)}` : '',
        lines: [clean(e.costLabel)].filter(Boolean),
        note: clean(e.why),
      });
    }
  }

  // ── THE SHALLOWEST WATER ON A LEG, AND WOOD: at the place itself, a minute ahead like the rest ──
  let cues = [];
  try { cues = planCues(plan); } catch { cues = []; }
  for (const q of cues) {
    if (q.kind !== 'depth' && q.kind !== 'wood') continue;
    const spotM = (q.atM || 0) + (Number(q.aheadM) || 0);
    const p = pointAtM(plan, spotM) || pointAtM(plan, q.atM || 0);
    if (!p) continue;
    if (q.kind === 'depth') {
      // 12/22: with the day's baits known, only where one can touch (depthCues()), and the card says which.
      out.push({ id: `depth:${q.ref}`, kind: 'depth', at: p.at, legId: q.legId || p.legId, atM: spotM, once: false,
                 title: 'Shallow ahead', sub: q.baitFt ? `${q.depthFt} ft: your ${q.bait} runs to ${q.baitFt} ft`
                   : `${q.depthFt} ft, the shallowest water on this leg`,
                 lines: ['Your baits are behind you: they get there after the boat'], note: '' });
    } else {
      out.push({ id: `wood:${q.ref}`, kind: 'wood', at: p.at, legId: q.legId || p.legId, atM: spotM, once: false,
                 title: q.verdict === 'snag' ? 'Wood ahead' : 'Wood under you',
                 sub: clean(q.what).replace(/ in \d+ m\b/, ' ahead'), lines: [], note: '' });
    }
  }
  return out.sort((a, b) => a.atM - b.atM);
}

/** How far ahead a popup comes up at this speed: about a minute, never under 40 m or over 150 m. */
export function leadM(mph) {
  const v = Number(mph) > 0.3 ? Number(mph) : 2;
  return Math.max(LEAD_MIN_M, Math.min(LEAD_MAX_M, v * MPS_PER_MPH * LEAD_S));
}

/**
 * Which popups are due with the boat where it is. Changes `st.fired` (a Set of ids) as they come up and as the stops,
 * shoals and wood come round again.
 *
 * @param {object[]} pops         planPopups()
 * @param {{lat:number, lon:number, mph?:number, courseDeg?:number}} boat
 * @param {{fired:Set<string>}} st
 * @param {object} [o]
 * @param {Set<string>|null} [o.legIds]  only these legs' popups (the lap the box is on and the next); null for all
 * @param {Set<string>|null} [o.nowLegIds]  the legs of the piece the box is on now; with it, the lines go in only there
 * @returns {object[]}  the ones to show, in the order the boat meets them
 */
export function popupsDue(pops, boat, st, { legIds = null, nowLegIds = null } = {}) {
  if (!boat || !Number.isFinite(boat.lat) || !Number.isFinite(boat.lon)) return [];
  const here = [boat.lon, boat.lat];
  const lead = leadM(boat.mph);
  const due = [];
  for (const p of pops || []) {
    const d = metres(here, p.at);
    if (st.fired.has(p.id)) {
      if (!p.once && d > REARM_M) st.fired.delete(p.id);
      continue;
    }
    if (legIds && p.legId && !legIds.has(p.legId)) continue;
    // THE LINES GO IN WHEN THE SWEEP HAS STARTED, NOT A MINUTE BEFORE (2026-12-21). Ryan, on Moultrie: "Entry into
    // sweep 1 was horrible turned me almost all the way around in a circle with lines out because the app tells me to
    // put lines out before we actually start sweep 1". A minute ahead at the run's 3.5 mph was 94 m before its start,
    // before the turn onto it and with the box still at the run's speed. So on a day the box follows piece by piece,
    // "Lines in" waits until the box is on the piece that leg is in (the run is done and the sweep is in, at its own
    // speed), the boat is near the leg's start (LEAD_MAX_M) and going the way the leg goes (within SAME_WAY_DEG, mine).
    // Past its start is no matter: the boat may have come round onto the line beyond it.
    if (p.kind === 'in' && nowLegIds) {
      if (!nowLegIds.has(p.legId) || d > LEAD_MAX_M) continue;
      if (Number.isFinite(boat.courseDeg) && Number.isFinite(p.headingDeg)) {
        let off = Math.abs(p.headingDeg - boat.courseDeg) % 360;
        if (off > 180) off = 360 - off;
        if (off > SAME_WAY_DEG) continue;
      }
      st.fired.add(p.id);
      due.push(p);
      continue;
    }
    if (d > lead) continue;
    if (d > ON_IT_M && Number.isFinite(boat.courseDeg)) {
      let off = Math.abs(bearing(here, p.at) - boat.courseDeg) % 360;
      if (off > 180) off = 360 - off;
      if (off > 90) continue;                     // behind the boat: passed, or on the line the other way
    }
    st.fired.add(p.id);
    due.push(p);
  }
  return due;
}

/** "Next: Lines up, 0.4 mi on" -- the next popup after this one along the day, if there is one. */
export function nextAfter(pops, p, { legIds = null } = {}) {
  const n = (pops || []).find((q) => q.atM > p.atM + 1 && (!legIds || !q.legId || legIds.has(q.legId)));
  return n ? `Next: ${n.title}, ${mi(n.atM - p.atM)} on` : '';
}

// ── WHO SAYS IT ──
// While the steering panel shows these, the phone's own position notices for the plan (notifications.js) keep quiet,
// so a stop is not said twice.
let live = false;
export function setPopupsLive(on) { live = !!on; }
export function popupsLive() { return live; }
