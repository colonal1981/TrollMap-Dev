/**
 * smart-plan-ui.js — Unified Trip Timeline (Trolling + Stop-and-Cast interleaved)
 *
 * One timeline, top to bottom chronological. No separate phase cards block,
 * no separate casting stops block. All entries rendered as cards in one component.
 *
 * Updated 2026-07-25: Unified refactor — single chronological timeline per brief:
 *  🌅 TROLL — Phase 1 Outbound (Dawn Shallow)
 *  🎯 STOP & CAST — Main Lake Point Ledge
 *  ↩️ TROLL — Phase 1 Inbound
 *  🎯 STOP & CAST — Channel Swing
 *  ☀️ TROLL — Phase 2 Outbound
 *  🏠 TROLL — Phase 2 Inbound (Heading Home)
 */

import { colourSay } from '../utils/in-the-water.js';
import { state } from '../core/state.js';
import { esc } from '../utils/escape.js';
import { LURE_PRESETS, autoCalculateLead } from './spread-builder.js';
import { getLureColor } from '../data/lure-knowledge.js';
import { ROD_RIG, SNAP_ON_LEADER } from './plan-prompt.js';
import { rodsAtLaunchPanelHtml } from './rods-at-launch.js';

// ── Reel assignment rule ──────────────────────────────────────────────────────
const REEL_LEADER = 'Spinning / 30lb 8-strand braid + 20lb fluoro leader';
const REEL_SNAP = 'Spinning / 30lb 8-strand braid directly tied to swivel snap';
// R3 since 12/27: "a leader then a snap then the bucktail"
const REEL_LEADER_SNAP = 'Spinning / 30lb 8-strand braid + 20lb fluoro leader + swivel snap';

/**
 * WHAT IS ON THE END OF THIS ROD, WHICH IS A FACT ABOUT THE ROD AND NOT ABOUT THE BAIT.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan's 2026-10-02 Moultrie plan from Short Stay: four of six rod cards contradicted the rod.
 * R3 and R4 carry a 20 lb fluoro leader and their cards said "directly tied to swivel snap"; R5
 * and R6 carry swivel snaps and their cards said "fluoro leader". The seating was right by his
 * own snap list (seatRods() in plan-prompt.js puts the bucktail and the jighead swimbait on the
 * snaps). The line on the card came from reelForLure() below, a keyword guess from 2026-07-25
 * that never asked which rod the bait was on and predates that snap list.
 *
 * So a row that names its rod prints what that rod carries (ROD_RIG). A row with no rod id --
 * the hand-built spread table -- still gets the old guess, because there is no rod to ask.
 */
export function reelForRod(rodId, lureName) {
  const rig = rodId ? ROD_RIG[rodId] : undefined;
  if (rig === 'snap') return SNAP_ON_LEADER.includes(rodId) ? REEL_LEADER_SNAP : REEL_SNAP;
  if (rig === 'fluoro') return REEL_LEADER;
  return reelForLure(lureName);
}

export function reelForLure(lureName) {
  if (!lureName) return 'Spinning / 30lb 8-strand braid + 20lb fluoro leader';
  const l = lureName.toLowerCase();
  if (l.includes('a-rig') || l.includes('umbrella') ||
      l.includes('flutter spoon') || l.includes('kastmaster') ||
      l.includes('torpedo') || l.includes('diamond')) {
    return 'Spinning / 30lb 8-strand braid directly tied to swivel snap';
  }
  return 'Spinning / 30lb 8-strand braid + 20lb fluoro leader';
}

// ── Track stats from committed tracks ────────────────────────────────────────
function getTrackStats(trackName, speedMph) {
  const track = (state.DATA?.tracks || []).find(t => t.name === trackName);
  if (!track?.pts?.length) return { distMi: null, timeMin: null };
  let totalFt = 0;
  for (let i = 1; i < track.pts.length; i++) {
    const a = track.pts[i-1], b = track.pts[i];
    const aLat = Array.isArray(a) ? a[0] : a.lat;
    const aLon = Array.isArray(a) ? a[1] : a.lon;
    const bLat = Array.isArray(b) ? b[0] : b.lat;
    const bLon = Array.isArray(b) ? b[1] : b.lon;
    const dLat = (bLat - aLat) * 364000;
    const dLon = (bLon - aLon) * 364000 * Math.cos(aLat * Math.PI / 180);
    totalFt += Math.sqrt(dLat*dLat + dLon*dLon);
  }
  const distMi = totalFt / 5280;
  const timeMin = Math.round(distMi / Math.max(0.5, speedMph || 1.8) * 60);
  return { distMi: distMi.toFixed(1), timeMin };
}

// ── Route card definitions (still used for building troll entries) ────────────
/**
 * The cards a plan is made of.
 *
 * The four below are v1's shape and v1's story — dawn shallow, out, back, deeper, home. That was
 * never a fact about fishing, it was the only route the old generator could build. A v2 plan is N
 * legs in whatever order the day is best fished, so it passes its own `cardDefs` and none of this
 * applies to it.
 *
 * Ryan, 2026-08-08, when I treated this list as a contract to satisfy rather than a layout to
 * borrow: "use the original as a guide not a rule... just the general layout idea stays not the
 * out and back or that the morning needs to be more shallow all of that can go."
 *
 * What genuinely stays is everything below the header — the card, the depth and spread tiles, the
 * two rod slots, the italic why. That is entry-driven already and does not care how many there
 * are or what they are called.
 */
function buildCards(fallbackSpeedMph, routeSpeeds = {}, cardDefs = null) {
  const fallbackSpeed = Number(fallbackSpeedMph) || 1.8;
  return (cardDefs || [
    { key: 'Ph1 Outbound', label: 'Phase 1 Outbound', shortLabel: 'Ph1 Out', icon: '🌅', color: '#00e5ff', desc: 'Dawn Shallow — heading out', longDesc: 'Dawn Shallow' },
    { key: 'Ph1 Inbound',  label: 'Phase 1 Inbound',  shortLabel: 'Ph1 In',  icon: '↩️',  color: '#00bcd4', desc: 'Return pass on same depth', longDesc: 'Return' },
    { key: 'Ph2 Outbound', label: 'Phase 2 Outbound', shortLabel: 'Ph2 Out', icon: '☀️',  color: '#ffb300', desc: 'Mid-depth ledge run — heading out', longDesc: 'Mid-Depth Ledge' },
    { key: 'Ph2 Inbound',  label: 'Phase 2 Inbound',  shortLabel: 'Ph2 In',  icon: '🏠',  color: '#ff9800', desc: 'Heading Home — deeper channel', longDesc: 'Heading Home' },
  ]).map((card) => {
    const routeSpeed = Number(routeSpeeds?.[card.key]);
    const speedMph = Number.isFinite(routeSpeed) && routeSpeed > 0 ? routeSpeed : fallbackSpeed;
    // A caller that already knows its distance and time says so. getTrackStats() reads
    // state.DATA.tracks by name, which only ever holds v1's four phase tracks.
    return { ...card, speedMph, stats: card.stats || getTrackStats(card.key, speedMph) };
  });
}

// ── Rod slot HTML (used inside trolling timeline cards) ──────────────────────
/**
 * `7 ft up` / `taps` / `` — how this bait sits against the bottom he is going to feel.
 *
 * See bottomClearance() in plan-to-timeline.js for why this replaced the lead. Empty when the leg
 * has no depth profile, because an absent number is the honest answer and a dash is not one.
 */
export function clearanceLabel(rod) {
  const c = rod && rod.clearance;
  if (!c) return '';
  return c.taps ? 'taps bottom' : `${c.gap} ft up`;
}

/**
 * `Stbd 15–19 ft · taps` — where the bait runs and how that sits against the bottom.
 *
 * THE LEAD WAS NEVER THE INSTRUCTION. Ryan, 2026-08-31: "i don't have a ruler... there is
 * literally no way for me to answer these questions", and then how he actually does it: "let out
 * a bunch of line if the rod tips starts bouncing it is tapping bottom... reel up". His own plan
 * that morning quoted one swimbait at 85, 76, 74, 67, 63 and 99 ft in a single day — six settings
 * for one bait, four feet apart in places, none of them settable.
 *
 * So this box stopped printing feet of line at him. The feet still exist inside the app, where
 * capBaitDepth() uses them to know a DD3 will drag a 19 ft leg; they are just no longer presented
 * as a dial. The head stays, because the head IS what he ties on.
 */
export function rodDepthCell(side, rod) {
  if (!rod) return `${side} —`;
  const runs = rod.depth ? `${esc(String(rod.depth))} ft` : '—';
  const gap = clearanceLabel(rod);
  const head = rod.jigWeight ? ` · ${esc(rod.jigWeight)} head` : '';
  // THE LINE OUT AGAIN, IN HIS COLOURS (1/2/27). It came off the card when it was a guess (his 8/31: "i don't have a
  // ruler"); his 12/31, now the depth for a line out comes from his baits' charts and his own A-rig tap: "this needs to
  // now show the colors since we have something to actually put for the lead". The plan's line outs are whole colours.
  const line = Number(rod.lead) > 0 ? `${esc(colourSay(rod.lead))} · ` : '';
  return `${side} ${line}${runs}${gap ? ` · ${esc(gap)}` : ''}${head}`;
}

function rodSlotHtml(rod, cardIdx, slotIdx) {
  const label = slotIdx === 0 ? '🔵 Port' : '🔴 Stbd';
  if (!rod) {
    return `<div style="border:1px dashed var(--line);border-radius:7px;padding:8px 10px;opacity:0.4;font-size:11px;color:var(--muted)">${label} — no lure assigned</div>`;
  }
  const reel = reelForRod(rod.rod, rod.lure);
  const isSwivel = reel.includes('swivel snap');
  const reelBadge = isSwivel
    ? `<span style="color:#ffb300;font-size:10px">⚡ Direct braid → swivel snap</span>`
    : `<span style="color:#76ff03;font-size:10px">🔗 Braid + fluoro leader</span>`;

  // WHAT IS ON THE END OF IT, WHATEVER IT IS.
  //
  // Ryan, 2026-08-31: "if it is going to assign a swimbait... i need to know what size jighead the
  // app is using for the lead and depth calculations... it says to use 63ft of lead... but with
  // what weight... weight is going to change the depth that 63ft of lead gives me."
  //
  // He was right and the number was already there. capBaitDepth() fits the head, plan-to-timeline
  // puts it on the rod as `jigWeight`, and the saved plan carried "3/4oz" on every swimbait row --
  // and this block rendered it ONLY when the lure name contained "a-rig" or "umbrella". A plain
  // jighead swimbait fell through the test, so the one rig whose depth is SET by the head weight
  // was the one rig that never showed it. The gate is gone: if a rod has a frame, a head or a
  // trailer, it says so. An A-rig with all three reads exactly as it always did.
  //
  // `Weight:` is the same fix one rig further out. A flutter spoon's depth is set by the inline
  // trolling weight ahead of it, and until 2026-09-14 no card anywhere said there was one --
  // which is how a plan came to print "70 ft of lead puts it at 22 ft" beside a bait labelled
  // 3/4oz, with the 2oz that makes that true nowhere on the page.
  const rigParts = [
    rod.arigWeight   ? `Frame: ${rod.arigWeight}`    : '',
    rod.inlineWeight ? (rod.spreader ? `Spreader: ${rod.inlineWeight} weight` : `Weight: ${rod.inlineWeight} inline`) : '',
    rod.snapWeight   ? `Snap weight: ${rod.snapWeight}` : '',
    rod.diver        ? `Diver: ${rod.diver}`       : '',
    rod.jigWeight    ? `Head: ${rod.jigWeight}`      : '',
    rod.trailerSize  ? `Trailer: ${rod.trailerSize}` : '',
  ].filter(Boolean).join(' · ');
  const arigLine = rigParts
    ? `<div style="font-size:10px;color:var(--muted);margin-top:2px">${esc(rigParts)}</div>`
    : '';

  return `
  <div style="border:1px solid var(--line);border-radius:7px;padding:8px 10px;display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:start">
    <div style="font-size:11px;font-weight:700;color:var(--muted);white-space:nowrap;padding-top:2px">${label}</div>
    <div>
      <div style="font-size:12px;font-weight:600;color:var(--text)">${esc(rod.lure || '—')}</div>
      <div style="font-size:11px;color:var(--muted)">${esc(rod.color || '—')}</div>
      ${arigLine}
      <div style="margin-top:3px">${reelBadge}</div>
    </div>
    <div style="text-align:right;font-size:11px;white-space:nowrap">
      <div style="color:var(--accent);font-weight:700">${esc(String(rod.depth || '—'))}<span style="color:var(--muted);font-weight:400">ft</span></div>
      <div style="color:${rod.clearance && rod.clearance.taps ? 'var(--warn)' : 'var(--muted)'}">${esc(clearanceLabel(rod))}</div>
      <button onclick="window._spEditRod(${cardIdx},${slotIdx})"
        style="margin-top:4px;font-size:10px;padding:2px 7px;border:1px solid var(--line);background:var(--panel);color:var(--muted);border-radius:4px;cursor:pointer">
        ✏️
      </button>
    </div>
  </div>`;
}

// ── Build canonical unified timeline (chronological, single source of truth) ──
export function buildUnifiedTimeline({ routeRods, timeline, stopCandidates, routeSpeeds = {}, speedMph = 1.8 }) {
  const phaseOrder = ['Ph1 Outbound', 'Ph1 Inbound', 'Ph2 Outbound', 'Ph2 Inbound'];
  const cards = buildCards(speedMph, routeSpeeds);
  const cardMap = Object.fromEntries(cards.map(c => [c.key, c]));

  function stripAnnotation(raw) {
    if (!raw) return raw;
    return String(raw).replace(/\s*\[.*$/, '').trim();
  }

  // Extract coordinates embedded in a name string like "Hazard at [34.3758, -80.7366]"
  function extractCoordsFromName(name) {
    if (!name) return null;
    const m = String(name).match(/\[\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*\]/);
    if (!m) return null;
    const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  }

  // Match a stop name against candidates to get coordinates
  function resolveStopCoords(step) {
    if (step.lat && step.lon) return { lat: step.lat, lon: step.lon };
    // Try extracting from name string
    const fromName = extractCoordsFromName(step.name);
    if (fromName) return fromName;
    // Try fuzzy name match against candidates
    if (!Array.isArray(stopCandidates)) return { lat: null, lon: null };
    const stepName = (step.name || '').toLowerCase().trim();
    const match = stopCandidates.find(c => {
      if (!c.lat || !c.lon) return false;
      const candName = (c.name || '').toLowerCase().trim();
      return candName === stepName || stepName.includes(candName) || candName.includes(stepName);
    });
    if (match) return { lat: match.lat, lon: match.lon };
    return { lat: null, lon: null };
  }

  function makeTrollEntry(key, overrides = {}) {
    const card = cardMap[key];
    const rods = routeRods?.[key] || [];
    return {
      type: 'troll',
      key,
      label: overrides.label || card?.label || key,
      shortLabel: card?.shortLabel || key,
      icon: overrides.icon || card?.icon || '🎣',
      color: overrides.color || card?.color || '#00e5ff',
      desc: overrides.desc || card?.desc || '',
      longDesc: card?.longDesc || '',
      speedMph: Number(overrides.speedMph ?? overrides.speed ?? card?.speedMph ?? speedMph) || 1.8,
      stats: card?.stats || { distMi: null, timeMin: null },
      depthMin: overrides.depthMin ?? null,
      depthMax: overrides.depthMax ?? null,
      port: stripAnnotation(overrides.port || rods[0]?.lure || ''),
      starboard: stripAnnotation(overrides.starboard || rods[1]?.lure || ''),
      portColor: overrides.portColor || rods[0]?.color || '',
      starboardColor: overrides.starboardColor || rods[1]?.color || '',
      portLeadFt: overrides.portLeadFt ?? rods[0]?.lead ?? '',
      starboardLeadFt: overrides.starboardLeadFt ?? rods[1]?.lead ?? '',
      why: overrides.why || '',
      rods,
      phaseName: overrides.phaseName || card?.label || key,
      original: overrides.original || null,
    };
  }

  function makeStopFromGroq(step, idx) {
    const coords = resolveStopCoords(step);
    // Clean name — strip embedded coordinates from name string
    const cleanName = (step.name || `Structure Stop ${idx+1}`).replace(/\s*at\s*\[.*?\]\s*/i, '').trim();
    return {
      type: 'stop_and_cast',
      subType: 'groq',
      id: `groq-${idx}-${cleanName.replace(/\W+/g,'_')}`,
      name: cleanName,
      targetStructure: step.targetStructure || step.structureType || '',
      targetDepth: step.targetDepth ?? step.depth ?? 6,
      presentation: step.presentation || '',
      recommendedLures: Array.isArray(step.recommendedLures) ? step.recommendedLures : [],
      tacticalNote: step.tacticalNote || step.tactical || '',
      positioning: step.tacticalNote || '',
      lat: coords.lat,
      lon: coords.lon,
      routeContext: step.routeContext || null,
      original: step,
    };
  }

  function makeStopFromCandidate(cand, idx) {
    return {
      type: 'stop_and_cast',
      subType: 'candidate',
      id: `cand-${idx}-${(cand.name||cand.type||'stop').replace(/\W+/g,'_')}`,
      name: cand.name || cand.structureType || cand.type || `Structure ${idx+1}`,
      targetStructure: cand.structureType || cand.type || cand.targetStructure || '',
      targetDepth: cand.targetDepth ?? cand.depth ?? 6,
      presentation: cand.presentation || cand.reason || cand.description || '',
      recommendedLures: Array.isArray(cand.recommendedLures) ? cand.recommendedLures : [],
      tacticalNote: cand.tacticalNote || cand.reason || cand.tactical || '',
      positioning: cand.tacticalNote || cand.reason || '',
      lat: cand.lat ?? null,
      lon: cand.lon ?? null,
      routeContext: cand.routeContext || null,
      score: cand.score,
      reason: cand.reason,
      typeDetail: cand.type,
      original: cand,
    };
  }

  let unified = [];

  if (timeline && Array.isArray(timeline) && timeline.length > 0) {
    // Use Groq timeline order as authoritative for interleaving
    let trollCursor = 0;
    for (let i = 0; i < timeline.length; i++) {
      const step = timeline[i];
      if (!step) continue;
      if (step.type === 'troll') {
        const assignedKey = phaseOrder[trollCursor] || phaseOrder[phaseOrder.length-1];
        unified.push(makeTrollEntry(assignedKey, {
          depthMin: step.depthMin,
          depthMax: step.depthMax,
          speedMph: step.speed,
          port: step.port,
          starboard: step.starboard,
          portColor: step.portColor,
          starboardColor: step.starboardColor,
          portLeadFt: step.portLeadFt,
          starboardLeadFt: step.starboardLeadFt,
          why: step.why,
          label: step.phaseName ? `${assignedKey}${step.phaseName ? ` (${step.phaseName})` : ''}` : assignedKey,
          phaseName: step.phaseName || assignedKey,
          icon: cardMap[assignedKey]?.icon,
          color: cardMap[assignedKey]?.color,
          desc: cardMap[assignedKey]?.desc,
          original: step,
        }));
        trollCursor++;
      } else if (step.type === 'stop_and_cast') {
        unified.push(makeStopFromGroq(step, i));
      } else if (step.type === 'cast' || step.type === 'stop') {
        // tolerate alternate naming
        unified.push(makeStopFromGroq({ ...step, type: 'stop_and_cast' }, i));
      }
    }
    // Fill any missing troll phases that weren't in Groq timeline (e.g., fallback had only 2)
    while (trollCursor < phaseOrder.length) {
      const key = phaseOrder[trollCursor];
      if (!unified.some(e => e.type === 'troll' && e.key === key)) {
        unified.push(makeTrollEntry(key));
      }
      trollCursor++;
    }

    // Merge extra geographic stopCandidates not already represented
    if (Array.isArray(stopCandidates) && stopCandidates.length) {
      const existingNames = new Set(unified.filter(e => e.type === 'stop_and_cast').map(e => (e.name||'').toLowerCase().trim()));
      const extra = [];
      for (let i = 0; i < stopCandidates.length; i++) {
        const cand = stopCandidates[i];
        if (!cand) continue;
        // Only bring in grounded stops (need lat/lon) to avoid duplicating lake-wide ungrounded context that Groq already summarized
        if (!cand.lat || !cand.lon) continue;
        const n = (cand.name||'').toLowerCase().trim();
        if (n && existingNames.has(n)) continue;
        // dedup by proximity 250ft
        const isDup = unified.some(e => e.type === 'stop_and_cast' && e.lat && e.lon &&
          Math.abs(e.lat - cand.lat) < 0.0007 && Math.abs(e.lon - cand.lon) < 0.0007);
        if (isDup) continue;
        extra.push(makeStopFromCandidate(cand, i));
      }

      const orderMap = { 'Ph1 Outbound':0, 'Ph1 Inbound':1, 'Ph2 Outbound':2, 'Ph2 Inbound':3 };
      extra.sort((a,b)=>{
        const ao = a.routeContext ? (orderMap[a.routeContext.trackName] ?? 99) : 99;
        const bo = b.routeContext ? (orderMap[b.routeContext.trackName] ?? 99) : 99;
        if (ao !== bo) return ao - bo;
        // SORTED ON DISTANCE. PLAN_SCHEMA_V2: "THE PLAN IS INDEXED BY DISTANCE, NOT TIME...
        // The clock starts drifting the moment he hooks a fish, and it never catches up."
        // This read `progressPct || etaMin`, and plan-to-timeline stopped emitting both when the
        // spine was fixed -- so every entry scored 0, the comparator was a no-op, and the order
        // happened to be right only because planCues() had already sorted it. Dead keys that
        // silently work are worse than dead keys that break.
        return (a.atM ?? a.routeContext?.atM ?? 0) - (b.atM ?? b.routeContext?.atM ?? 0);
      });

      for (const stop of extra) {
        const tn = stop.routeContext?.trackName;
        if (tn && orderMap[tn] !== undefined) {
          // Insert after corresponding troll, before next troll
          const tIdx = unified.findIndex(e => e.type === 'troll' && e.key === tn);
          if (tIdx >= 0) {
            let insertAt = tIdx + 1;
            // Skip over existing stops that belong to same track and have earlier progress
            while (insertAt < unified.length && unified[insertAt].type === 'stop_and_cast') {
              const cur = unified[insertAt];
              if (cur.routeContext && stop.routeContext && cur.routeContext.trackName === tn) {
                if ((cur.atM ?? 0) <= (stop.atM ?? 0)) {
                  insertAt++;
                  continue;
                }
              }
              break;
            }
            unified.splice(insertAt, 0, stop);
            continue;
          }
        }
        // Generic between-phase logic: place between Ph1 In and Ph2 Out if we have it
        const ph1InIdx = unified.findIndex(e => e.type === 'troll' && e.key === 'Ph1 Inbound');
        if (ph1InIdx >= 0) {
          unified.splice(ph1InIdx + 1, 0, stop);
        } else {
          unified.push(stop);
        }
      }
    }

  } else {
    // No Groq timeline — build from routeRods + stopCandidates chronologically
    const grouped = { 'Ph1 Outbound':[], 'Ph1 Inbound':[], 'Ph2 Outbound':[], 'Ph2 Inbound':[], '_between':[] };
    (stopCandidates||[]).forEach((c,i)=>{
      const e = makeStopFromCandidate(c,i);
      const tn = c.routeContext?.trackName;
      if (tn && grouped[tn]) grouped[tn].push(e);
      else grouped._between.push(e);
    });
    // Sort each by progress
    Object.values(grouped).forEach(arr=> arr.sort((a,b)=>(a.atM ?? 0)-(b.atM ?? 0)));

    // Desired order per brief: Ph1 Out, stops, Ph1 In, stops (Channel Swing between phases), Ph2 Out, Ph2 In
    unified.push(makeTrollEntry('Ph1 Outbound'));
    unified.push(...grouped['Ph1 Outbound']);
    // Per rule: stops between outbound and inbound of phase they belong to
    unified.push(...grouped['Ph1 Inbound']);
    // Distribute _between stops: split between Ph1 and Ph2
    const half = Math.ceil(grouped._between.length/2);
    unified.push(...grouped._between.slice(0, half));

    unified.push(makeTrollEntry('Ph1 Inbound'));

    unified.push(...grouped._between.slice(half));

    unified.push(makeTrollEntry('Ph2 Outbound'));
    unified.push(...grouped['Ph2 Outbound']);

    unified.push(makeTrollEntry('Ph2 Inbound'));
    unified.push(...grouped['Ph2 Inbound']);
    // If any leftover unassigned, already distributed
  }

  // Final sanitization: assign step numbers, ensure trolling entries have rods
  unified.forEach((e, idx) => {
    e.step = idx + 1;
    if (e.type === 'troll') {
      const key = e.key;
      if ((!e.rods || !e.rods.length) && routeRods?.[key]) e.rods = routeRods[key];
    }
  });

  // Deduplicate consecutive duplicate troll keys (defensive)
  const deduped = [];
  for (let i=0;i<unified.length;i++) {
    const cur = unified[i];
    const prev = deduped[deduped.length-1];
    if (cur.type==='troll' && prev && prev.type==='troll' && prev.key===cur.key) continue;
    deduped.push(cur);
  }

  return deduped;
}

// ── Unified Timeline Renderer (single component, no separate blocks) ─────────
/**
 * @param {object[]} [o.cardDefs] one card per leg, in order. v2 supplies these; v1 omits them and
 *                               gets its four phases.
 * @param {object[]} [o.unified]  an already-ordered timeline. Supplied, it is used AS IS —
 *                               `buildUnifiedTimeline()` weaves stops into phases by guessing
 *                               from `progressPct`, and v2's assembler already placed every stop
 *                               at its own `atM` along its own leg. Weaving it twice would move
 *                               stops the plan had put in the right place.
 */
/**
 * `preview` DRAWS THE PLAN SOMEWHERE ELSE AND DOES NOT MAKE IT THE APP'S PLAN.
 *
 * Ryan, 2026-09-14, on the bench: "could we use the html ouput and a json output here? that way i
 * can show you what it says but i can see the plan the way it would have been drawn". The way it
 * would have been drawn is THIS function -- a second renderer for the bench would drift from the
 * real one within a week, and a bench that shows something the plan tab would not is worse than no
 * bench.
 *
 * But this function also PUBLISHES. The four `window._smartPlan*` globals below are what
 * collectPlan(), Preview, Print, the JSON and HTML downloads and the GPX interleave all read, so
 * calling it for a bench render would hand the whole app a plan Ryan has not decided to fish --
 * which is the one thing the bench exists to prevent: "this way i am not firing alerts off on my
 * phone for a plan that i will never fish".
 *
 * So `preview` is one option, not two: it names the container to draw into AND suppresses every
 * global write and the waypoint injection. Absent, behaviour is exactly what it has always been.
 */
export function renderSmartPlanUI({ routeRods, scoutReport, speedMph, routeSpeeds = {}, phases, solunar, stopCandidates, timeline, cardDefs = null, unified = null, preview = null, rodsSource = null }) {
  const previewEl = typeof preview === 'string' ? document.getElementById(preview) : preview;
  let container = previewEl || document.getElementById('smartPlanUIContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'smartPlanUIContainer';
    container.style.marginBottom = '14px';
    const anchor = document.getElementById('spreadTable')?.closest('.card')
      || document.getElementById('spreadBody')?.closest('.card');
    if (anchor) anchor.parentNode.insertBefore(container, anchor);
    else document.getElementById('plan-builder')?.appendChild(container);
  }
  if (!container) return;

  const cards = buildCards(speedMph || 1.8, routeSpeeds, cardDefs);
  // A TROLL IS COUNTED ONCE: its first card carries the whole of it, the rest are its turns (one-troll.js).
  const shownCards = cards.filter((c) => !c.trollCont);
  // `estTimeMin` is v2's; `timeMin` is what v1's getTrackStats() still returns. The `est`
  // prefix travels with the value -- an estimate that loses its name downstream is an
  // estimate nothing can argue with.
  const totalTime = shownCards.reduce((s, c) => s + (c.stats.estTimeMin ?? c.stats.timeMin ?? 0), 0);
  const totalDist = shownCards.reduce((s, c) => s + parseFloat(c.stats.distMi || 0), 0);
  const passSpeeds = [...new Set(cards.map((card) => card.speedMph))];
  const speedSummary = passSpeeds.join(' / ');

  // Build canonical unified timeline once — unless the caller already has one in order.
  const unifiedTimeline = unified
    || buildUnifiedTimeline({ routeRods, timeline, stopCandidates, routeSpeeds, speedMph });
  // Persist for collectPlan and GPX interleaving -- NOT on a preview render, see the note above.
  if (!previewEl) {
    window._smartPlanTimeline = unifiedTimeline;
    window._smartPlanRouteRods = routeRods;
    window._smartPlanStopCandidates = stopCandidates;
    window._smartPlanRouteSpeeds = routeSpeeds;
  }

  // For GPX interleaving: also ensure casting waypoints exist and are sorted into state.DATA
  try {
    if (!previewEl && typeof window !== 'undefined' && window._smartPlanTimeline && state?.DATA?.waypoints) {
      // Remove previous auto-generated casting waypoints to avoid duplication
      state.DATA.waypoints = state.DATA.waypoints.filter(w => !w.castingStop);
      // Create Casting waypoints from unified stop entries that have lat/lon
      const castWpts = unifiedTimeline
        .filter(e => e.type === 'stop_and_cast' && e.lat && e.lon)
        .map(e => ({
          name: `CAST: ${e.name}`.slice(0, 32),
          lat: e.lat,
          lon: e.lon,
          sym: 'Fishing Area',
          castingStop: true,
          routeContext: e.routeContext || null,
          depth: e.targetDepth,
          structureType: e.targetStructure,
          tacticalNote: e.tacticalNote,
        }));
      if (castWpts.length) {
        // Build route-ordered waypoint list: mirror unified timeline order
        const ordered = [];
        const baseWpts = state.DATA.waypoints.slice();
        const baseByPhase = {
          1: baseWpts.filter(w => w.phase === 1 || String(w.name||'').startsWith('Ph1-')),
          2: baseWpts.filter(w => w.phase === 2 || String(w.name||'').startsWith('Ph2-')),
          other: baseWpts.filter(w => !(w.phase === 1 || w.phase === 2 || String(w.name||'').startsWith('Ph1-') || String(w.name||'').startsWith('Ph2-'))),
        };
        let ph1Added = false, ph2Added = false;
        // Ensure Launch stays first
        const launch = baseWpts.find(w => (w.role === 'launch_ramp') || String(w.name||'').toLowerCase().includes('launch'));
        const otherNonPhase = baseByPhase.other.filter(w => !launch || w !== launch);
        if (launch) ordered.push(launch);
        // Walk unified timeline
        for (const entry of unifiedTimeline) {
          if (entry.type === 'troll') {
            const phaseNum = entry.key?.includes('Ph1') ? 1 : entry.key?.includes('Ph2') ? 2 : null;
            if (phaseNum === 1 && !ph1Added) {
              ordered.push(...baseByPhase[1]);
              ph1Added = true;
            } else if (phaseNum === 2 && !ph2Added) {
              ordered.push(...baseByPhase[2]);
              ph2Added = true;
            }
            // inbound phases don't add duplicate contour waypoints
          } else if (entry.type === 'stop_and_cast') {
            const match = castWpts.find(cw => cw.name === `CAST: ${entry.name}`.slice(0,32) || (cw.lat===entry.lat && cw.lon===entry.lon));
            if (match && !ordered.includes(match)) ordered.push(match);
          }
        }
        // Append any remaining base waypoints not yet added (fallback)
        for (const w of baseWpts) {
          if (!ordered.includes(w) && !w.castingStop) ordered.push(w);
        }
        // Append any cast waypoints missed
        for (const cw of castWpts) {
          if (!ordered.includes(cw)) ordered.push(cw);
        }
        // Place other non-phase after launch before phases if not yet
        // Already handled, but ensure ordering makes sense: launch, ph1, casts between, ph2, casts etc is already done via walk
        // Replace
        state.DATA.waypoints = ordered;
        if (typeof window.renderAll === 'function') {
          // Don't trigger full render here to avoid flicker; but update stats if visible
        }
      }
    }
  } catch (e) {
    console.warn('[smart-plan-ui] GPX interleave waypoint sort failed', e.message);
  }

  let html = `
  <!-- Trip summary -->
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px">
    ${[
      ['Routes', shownCards.length, ''],
      ['Distance', totalDist.toFixed(1), 'mi'],
      ['Trolling', `${Math.floor(totalTime/60)}h ${totalTime%60}m`, ''],
      ['Pass speeds', speedSummary, 'mph'],
    ].map(([label, val, unit]) => `
    <div style="background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:10px;text-align:center">
      <div style="font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em">${label}</div>
      <div style="font-size:20px;font-weight:700;color:var(--accent)">${val}<span style="font-size:12px;color:var(--muted)">${unit}</span></div>
    </div>`).join('')}
  </div>`;

  if (solunar) {
    html += `<div style="background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:8px 12px;margin-bottom:14px;font-size:11px;color:var(--muted)">🌙 ${esc(solunar)}</div>`;
  }

  // ── Rods At Launch, above Leg 1 (item 81, his pick 11/9) ──────────────────
  // `rodsSource` is collectPlan()-shaped ({ plan, timeline, castRods }); a caller with no plan block passes nothing and
  // the tab draws as it did. A failure here must not take the plan off the screen.
  if (rodsSource) {
    try { html += rodsAtLaunchPanelHtml(rodsSource, esc); } catch (e) { console.warn('[smart-plan-ui] rods at launch failed', e && e.message); }
  }

  // ── Single Unified Chronological Timeline ──────────────────────────────────
  html += `
    <div style="background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:14px">
      <div style="font-size:11px;font-weight:700;color:var(--accent2);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px;display:flex;align-items:center;gap:6px">
        🧭 Unified Trip Timeline — Troll & Cast Interleaved (Chronological)
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;position:relative;padding-left:10px;border-left:2px solid var(--line)">`;

  unifiedTimeline.forEach((entry) => {
    // ONE TROLL IS ONE CARD (12/1, one-troll.js): the troll's first entry carries the whole of it, the rest are the
    // places it turns and are not drawn again.
    if (entry.type === 'troll' && entry.trollCont) return;
    if (entry.type === 'troll') {
      const cardDef = cards.find(c => c.key === entry.key) || {};
      const rods = entry.rods || routeRods?.[entry.key] || [];
      // THE RANGE, AND THE MIDDLE OF IT. `depthMin`/`depthMax` are the shallowest and deepest
      // water the leg crosses and `depthFt` is the median — see plan-to-timeline.js for why the
      // leg stopped being described by one contour. Flat water still reads as one number.
      const depthLabel = entry.depthMin != null && entry.depthMax != null
        ? (entry.depthMin === entry.depthMax ? `${entry.depthMin}ft` : `${entry.depthMin}–${entry.depthMax}ft`)
        : (entry.depthMin ? `${entry.depthMin}ft` : '—');
      const medianLabel = entry.depthFt != null && entry.depthMin != null
        && entry.depthMax != null && entry.depthMin !== entry.depthMax
        ? `median ${entry.depthFt}ft` : '';
      // THE CARD CALLED THE WATER "TARGET DEPTH" AND NEVER SHOWED THE FISH.
      //
      // `depthMin/depthMax` are the charted line the leg follows -- plan-to-timeline.js:282 sets
      // them from `leg.depthFt` on purpose, and says why. The label over them said "Target
      // Depth", so the card announced "Target Depth 6ft" and then listed a bait running 20-25 ft
      // underneath it, with the 15-27 ft the fish are actually holding at appearing nowhere.
      // Ryan, 2026-08-30: "if the water is only 20 feet how is the target 20-25ft... this thing
      // still has no understanding of suspended fish."
      //
      // Both numbers, each under its own name. `speciesBandFt` was already on the entry.
      //
      // ── AND THE RANGE IS ONLY PRINTED WHEN SOMEBODY ACTUALLY STATED IT ─────────────────────
      //
      // Ryan, 2026-09-19: *"so i still see a thing about 0-5ft suspended on troll legs"*. This
      // label is where. The prompt's own note had already been fixed to stop handing an inferred
      // range back as a fish depth, and the Congaree band is 0-5 ft off a sentence with no depth
      // in it -- yet this card read "fish 0-5 ft · suspended" in the same words it uses for a
      // range a source gave out loud. Over a leg whose water runs 13-21 ft.
      //
      // The POSITION survives, because a quote can evidence "suspended" without giving a number,
      // and it is the thing that tells him whether to fish the column or the floor. The RANGE
      // does not. Printing it with a parenthetical would still put 0-5 ft in his eye on the
      // water, which is the whole failure, so it is not printed at all -- the sounder over the
      // first hole is the measurement and the label says so.
      const bandFt = Array.isArray(entry.speciesBandFt) && entry.speciesBandFt.length === 2
        ? entry.speciesBandFt : null;
      const holdWord = entry.holding && entry.holding !== 'unknown' ? entry.holding : '';
      const bandLabel = !bandFt ? ''
        : entry.bandStated === false
          ? (holdWord ? `fish ${holdWord} — depth not stated, read the sounder`
                      : 'fish depth not stated — read the sounder')
          : `fish ${bandFt[0]}–${bandFt[1]} ft` + (holdWord ? ` · ${holdWord}` : '');
      const speedLabel = entry.speedMph ? `${entry.speedMph} mph` : `${speedMph} mph`;
      const estMin = entry.stats?.estTimeMin ?? entry.stats?.timeMin;
      // A LEG'S TIME INCLUDES ITS STOPS, AND THE CARD SAYS SO. Ryan, 10/4, on a 2.9 mi leg reading
      // "est 202 min": "i have ran this loop for real and i feel like it only takes about half this
      // amount of time". It was 87 min trolling and 115 at three stops; the card showed one number.
      const legStops = unifiedTimeline.filter((e) => e.type === 'stop_and_cast' && e.parentLegId === entry.key);
      const stopMin = legStops.reduce((a, e) => a + (Number(e.estDurationMin) || 0), 0);
      const trollMin = estMin != null && stopMin > 0 ? Math.max(0, Math.round(estMin - stopMin)) : estMin;
      const statsBadge = entry.stats?.distMi == null ? ''
        : stopMin > 0
          ? `${entry.stats.distMi}mi · ${trollMin} min trolling + ${stopMin} min at ${legStops.length} stop${legStops.length === 1 ? '' : 's'}`
          : `${entry.stats.distMi}mi · est ${estMin}min`;
      // Where this leg starts on the day's spine. Distance is the spine; the clock starts
      // drifting the moment he hooks a fish and never catches up.
      const markBadge = entry.atM != null ? `${(entry.atM / 1609.34).toFixed(2)} mi in` : '';

      // A TRANSIT IS NOT A TROLL AND HAS NO SPREAD.
      //
      // Ryan, off the water 2026-08-09: "if this is the leg to get to the start of the first
      // troll run it doesn't need this information." The deadhead card was rendering the full
      // trolling body — Target Depth, Spread / Leads, and two "no lure assigned" rod rows — all
      // four of them dashes, because there is nothing in the water. Under a heading that read
      // "TROLL — Run", which is a contradiction on its face.
      //
      // A transit card is distance, speed, battery and time. That is the whole of it.
      if (entry.legType === 'transit') {
        const note = entry.unrouted
          ? `<div style="font-size:11px;color:var(--bad,#ef5350);font-weight:600;border-top:1px dashed var(--line);padding-top:6px;margin-top:6px">⚠ ${esc(entry.longDesc || entry.why || '')}</div>`
          : (entry.why ? `<div style="font-size:11px;color:var(--muted);font-style:italic;border-top:1px dashed var(--line);padding-top:6px;margin-top:6px">💡 ${esc(entry.why)}</div>` : '');
        html += `
        <div style="position:relative;background:var(--panel);border:1px dashed ${entry.color}66;border-radius:10px;padding:10px 14px;overflow:hidden">
          <div style="position:absolute;left:-16px;top:16px;width:12px;height:12px;border-radius:50%;background:${entry.color};box-shadow:0 0 0 3px var(--panel2)"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:18px">${entry.icon}</span>
              <div>
                <div style="font-size:12px;font-weight:800;color:${entry.color};letter-spacing:.02em">${entry.role === 'return' ? 'RETURN' : 'TRANSIT'} — ${esc(entry.label)}</div>
                <div style="font-size:11px;color:var(--muted)">${esc(entry.desc || '')}</div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:3px">
              <span style="font-size:11px;font-weight:700;color:${entry.color};background:${entry.color}18;border:1px solid ${entry.color}44;padding:2px 7px;border-radius:999px">${esc(speedLabel)}</span>
              ${statsBadge ? `<span style="font-size:10px;color:var(--muted)">${esc(statsBadge)}</span>` : ''}
              ${markBadge ? `<span style="font-size:10px;color:var(--muted)">📏 ${esc(markBadge)}</span>` : ''}
            </div>
          </div>
          ${note}
        </div>`;
        return;
      }

      html += `
        <div style="position:relative;background:var(--panel);border:1px solid ${entry.color}44;border-radius:10px;padding:12px 14px;overflow:hidden">
          <div style="position:absolute;left:-16px;top:18px;width:12px;height:12px;border-radius:50%;background:${entry.color};box-shadow:0 0 0 3px var(--panel2),0 0 8px ${entry.color}66"></div>
          <!-- Header -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:18px">${entry.icon}</span>
              <div>
                <div style="font-size:12px;font-weight:800;color:${entry.color};letter-spacing:.02em">TROLL — ${esc(entry.label)}</div>
                <div style="font-size:11px;color:var(--muted)">${esc(entry.desc || entry.longDesc || entry.phaseName || '')}</div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:3px">
              <span style="font-size:11px;font-weight:700;color:${entry.color};background:${entry.color}18;border:1px solid ${entry.color}44;padding:2px 7px;border-radius:999px">${esc(speedLabel)}</span>
              ${statsBadge ? `<span style="font-size:10px;color:var(--muted)">${esc(statsBadge)}</span>` : ''}
              ${markBadge ? `<span style="font-size:10px;color:var(--muted)">📏 ${esc(markBadge)}</span>` : ''}
            </div>
          </div>
          ${entry.sweepsSaid ? `<div style="font-size:11px;color:var(--text);margin-bottom:8px"><span style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em">${esc(entry.sweepsWord || 'Sweeps')}</span> ${esc(entry.sweepsSaid)}</div>` : ''}
          <!-- Body meta -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <div style="font-size:11px;background:rgba(255,255,255,0.03);border:1px solid var(--line);border-radius:6px;padding:6px 8px">
              ${entry.trollLegIds ? '<div style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em">Water on this troll</div>'
                : '<div style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em">Water on this leg</div>'}
              <div style="font-weight:700;color:var(--text);font-size:12px">${esc(depthLabel)}${medianLabel ? `<span style="font-weight:500;color:var(--muted);font-size:10px"> · ${esc(medianLabel)}</span>` : ''}</div>
              ${bandLabel ? `<div style="color:var(--accent);font-size:10px;margin-top:2px">${esc(bandLabel)}</div>` : ''}
            </div>
            <div style="font-size:11px;background:rgba(255,255,255,0.03);border:1px solid var(--line);border-radius:6px;padding:6px 8px">
              <div style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em">Where the baits run</div>
              <div style="font-weight:600;color:var(--muted);font-size:11px">
                ${rodDepthCell('Port', rods[0])}<br>${rodDepthCell('Stbd', rods[1])}
              </div>
              ${entry.bottomNote ? `<div style="color:var(--accent);font-size:10px;margin-top:3px">${esc(entry.bottomNote)}</div>` : ''}
            </div>
          </div>
          <!-- Rods -->
          <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:8px">
            ${rodSlotHtml(rods[0] || null, phaseOrderIndex(entry.key, cards), 0)}
            ${rodSlotHtml(rods[1] || null, phaseOrderIndex(entry.key, cards), 1)}
          </div>
          ${entry.ladder && entry.ladder.rows && entry.ladder.rows.length ? `<div style="font-size:11px;border-top:1px dashed var(--line);padding-top:6px;margin-bottom:6px">
            <div style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:3px">If the sounder shows fish at</div>
            ${entry.ladder.rows.map((r) => `<div style="margin:2px 0;color:var(--text)${r.asRigged ? ';font-weight:600' : ''}"><span style="color:var(--accent)">${esc(`${r.fromFt}\u2013${r.toFt} ft`)}</span> · ${esc(r.rods.map((x) => `${x.id} ${x.lure}${x.rated ? '' : ` ~${x.runsFt[0]}\u2013${x.runsFt[1]}`}`).join(' + '))} · <b>${esc(Math.abs(r.mph - 0.75) < 1e-9 ? '0.75' : Number(r.mph).toFixed(1))} mph</b>${r.asRigged ? ' (as rigged)' : ''}</div>`).join('')}
            ${entry.ladder.note ? `<div style="color:var(--muted);font-style:italic;margin-top:2px">${esc(entry.ladder.note)}</div>` : ''}
          </div>` : ''}
          ${(entry.warnings || []).length ? `<div style="font-size:11px;color:var(--warn);border-top:1px dashed var(--line);padding-top:6px">
            ${entry.warnings.map((w) => `<div style="margin:2px 0">⚠ ${esc(w)}</div>`).join('')}
          </div>` : ''}
          ${entry.why ? `<div style="font-size:11px;color:var(--muted);font-style:italic;border-top:1px dashed var(--line);padding-top:6px">💡 ${esc(entry.why)}</div>` : ''}
        </div>`;
    } else if (entry.type === 'stop_and_cast') {
      const lureChips = (entry.recommendedLures || []).map(lure => {
        const n = lure.name || lure.lure || lure;
        const conf = lure.confidence || '';
        return `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;background:rgba(255,179,0,0.06);border:1px solid rgba(255,179,0,0.18);border-radius:6px;padding:5px 8px">
          <span style="color:var(--text)">🎣 ${esc(String(n))}</span>
          ${conf ? `<span style="color:#76ff03;font-weight:700;font-size:11px">${esc(String(conf))} Match</span>` : ''}
        </div>`;
      }).join('');
      const hasCoords = entry.lat != null && entry.lon != null;
      const ctx = entry.routeContext;
      // A STOP IS A PAUSE INSIDE A LEG, NOT A STEP BESIDE ONE. It is indented under the leg it
      // sits on and keeps the assembler's own S<leg>.<n> name -- renumbering stops into the leg
      // sequence is what made "Step 3" a cast stop and "Step 4" the rest of the leg it is on.
      const nest = entry.parentLegId ? 'margin-left:22px;' : '';
      const parentCard = entry.parentLegId ? cards.find(c => c.key === entry.parentLegId) : null;
      const stopId = entry.id ? String(entry.id) : '';
      const mark = ctx && ctx.mark ? ctx.mark : (entry.atM != null ? `${(entry.atM / 1609.34).toFixed(2)} mi` : '');
      const stopLine = [stopId ? `${stopId}${parentCard ? ` on ${parentCard.shortLabel}` : ''}` : '',
                        mark ? `${mark} in` : '',
                        entry.targetStructure || entry.typeDetail || 'Structure'].filter(Boolean).join(' · ');
      // HOW LONG, AND ABOUT WHEN. The minutes were in the plan and on no card. Ryan, 10/4: "where on
      // the plan tab does it say that the length of time for each of these stops?" The time is the
      // leg's start, the trolling to this stop at the leg's speed, and the stops before it on the leg.
      const stopMinutes = Number(entry.estDurationMin) || null;
      const legEntry = entry.parentLegId ? unifiedTimeline.find((e) => e.type === 'troll' && e.key === entry.parentLegId) : null;
      const reachAt = (() => {
        const t0 = /^(\d{1,2}):(\d{2})$/.exec(String((legEntry && legEntry.estStartTime) || ''));
        const mph = Number(legEntry && legEntry.speedMph) || Number(speedMph) || 0;
        if (!t0 || !(mph > 0) || entry.atLegM == null) return '';
        const before = unifiedTimeline.filter((e) => e.type === 'stop_and_cast' && e.parentLegId === entry.parentLegId
          && e.atLegM != null && (e.atLegM < entry.atLegM || (e.atLegM === entry.atLegM && unifiedTimeline.indexOf(e) < unifiedTimeline.indexOf(entry))));
        const min = Number(t0[1]) * 60 + Number(t0[2]) + Number(entry.atLegM) / (mph * 1609.34 / 60)
          + before.reduce((a, e) => a + (Number(e.estDurationMin) || 0), 0);
        const m = Math.round(min) % (24 * 60);
        return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      })();
      const timeBadge = stopMinutes
        ? `<span style="font-size:10px;font-weight:700;color:#ffb300;background:rgba(255,179,0,0.14);padding:3px 7px;border-radius:999px;border:1px solid rgba(255,179,0,0.25)">⏱ ${stopMinutes} min${reachAt ? ` · about ${reachAt}` : ''}</span>`
        : '';
      const geoBadge = hasCoords
        ? `<span style="font-size:10px;color:#ffb300;background:rgba(255,179,0,0.12);border:1px solid rgba(255,179,0,0.25);padding:2px 6px;border-radius:999px">📍 ${Number(entry.lat).toFixed(4)}, ${Number(entry.lon).toFixed(4)}</span>`
        : `<span style="font-size:10px;color:var(--muted);background:rgba(255,255,255,0.04);border:1px solid var(--line);padding:2px 6px;border-radius:999px">No GPS — visual target</span>`;
      const ctxLine = ctx ? `<span style="font-size:10px;color:#00e5ff;background:rgba(0,229,255,0.12);padding:2px 6px;border-radius:999px;border:1px solid rgba(0,229,255,0.2)">${esc(ctx.trackName)}${ctx.mark ? ` · ${esc(ctx.mark)} in` : ''} · ${ctx.distFromRouteFt}ft off</span>` : '';
      html += `
        <div style="position:relative;${nest}background:linear-gradient(135deg,rgba(255,179,0,0.06),rgba(255,179,0,0.01));border:1px solid rgba(255,179,0,0.28);border-radius:10px;padding:12px 14px;overflow:hidden">
          <div style="position:absolute;left:-16px;top:18px;width:12px;height:12px;border-radius:50%;background:#ffb300;box-shadow:0 0 0 3px var(--panel2),0 0 8px rgba(255,179,0,0.5)"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:18px">🎯</span>
              <div>
                <div style="font-size:12px;font-weight:800;color:#ffb300;letter-spacing:.02em">STOP & CAST — ${esc(entry.name)}</div>
                <div style="font-size:11px;color:var(--muted)">${esc(stopLine)}</div>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              ${timeBadge}
              <span style="font-size:10px;font-weight:700;color:#ffb300;background:rgba(255,179,0,0.14);padding:3px 7px;border-radius:999px;border:1px solid rgba(255,179,0,0.25);text-transform:uppercase">No Spot-Lock</span>
              ${hasCoords ? `<span style="font-size:10px;color:#00e5ff;background:rgba(0,229,255,0.12);padding:3px 7px;border-radius:999px;border:1px solid rgba(0,229,255,0.2)">📏 ${esc(mark ? `${mark} in` : 'On route')}</span>` : ''}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <div style="font-size:11px;background:rgba(0,0,0,0.16);border:1px solid var(--line);border-radius:6px;padding:6px 8px">
              <div style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em">Target / Depth</div>
              <div style="font-weight:600;color:var(--text);font-size:12px">${esc(entry.targetStructure || 'Structure')} · <b>${esc(String(entry.targetDepth||'—'))}ft</b></div>
            </div>
            <div style="font-size:11px;background:rgba(0,0,0,0.16);border:1px solid var(--line);border-radius:6px;padding:6px 8px">
              <div style="color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.05em">Presentation</div>
              <div style="font-weight:400;color:var(--text);font-size:11px;line-height:1.35"><i>${esc(entry.presentation || '—')}</i></div>
            </div>
          </div>

          ${lureChips ? `
          <div style="margin-bottom:8px">
            <div style="font-size:11px;font-weight:700;color:var(--accent);margin-bottom:4px">✨ Casting Bait Recommendations</div>
            <div style="display:flex;flex-direction:column;gap:4px">${lureChips}</div>
          </div>` : ''}

          <div style="font-size:11px;background:rgba(0,0,0,0.22);border:1px solid var(--line);border-radius:7px;padding:8px 10px;color:var(--text);line-height:1.45;margin-bottom:8px">
            <b style="color:#ffb300">🛶 Positioning Note:</b> ${esc(entry.positioning || entry.tacticalNote || 'Pedal-hover or tie-off to hold position.')}
          </div>
          ${(entry.reason || entry.tacticalNote) ? `<div style="font-size:11px;color:var(--muted);font-style:italic;line-height:1.45;margin-bottom:8px">💡 ${esc(entry.reason || entry.tacticalNote)}</div>` : ''}

          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${geoBadge}
            ${ctxLine}
          </div>
        </div>`;
    } else if (entry.type === 'change') {
      // A LURE CHANGE IS AN EVENT WITH A COST. These were built correctly by the assembler and
      // then dropped at the timeline boundary, so a day with three swaps shipped as a day with
      // none. A snap is seconds; a fluoro retie is a knot with cold wet hands in a moving kayak,
      // which is why the cost is on the card and not just in the object.
      const mark = entry.mark || (entry.atM != null ? `${(entry.atM / 1609.34).toFixed(2)} mi` : '');
      html += `
        <div style="position:relative;background:rgba(255,213,79,0.05);border:1px dashed rgba(255,213,79,0.4);border-radius:10px;padding:9px 12px">
          <div style="position:absolute;left:-15px;top:14px;width:10px;height:10px;border-radius:50%;background:${entry.color || '#ffd54f'};box-shadow:0 0 0 3px var(--panel2)"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div style="font-size:12px;font-weight:700;color:#ffd54f">🔁 SWAP — ${esc(entry.rodId || '')}: ${esc(entry.from || '—')} → ${esc(entry.to || '')}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${mark ? `<span style="font-size:10px;color:var(--muted)">📏 ${esc(mark)} in</span>` : ''}
              <span style="font-size:10px;color:#ffd54f;background:rgba(255,213,79,0.12);border:1px solid rgba(255,213,79,0.25);padding:2px 6px;border-radius:999px">${esc(entry.costLabel || entry.cost || '')}</span>
            </div>
          </div>
          ${entry.why ? `<div style="font-size:11px;color:var(--muted);font-style:italic;margin-top:4px">💡 ${esc(entry.why)}</div>` : ''}
        </div>`;
    }
  });

  html += `
      </div>
    </div>`;

  if (scoutReport) {
    html += `
    <div style="margin-top:14px;background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:14px">
      <div style="font-size:11px;font-weight:700;color:var(--accent2);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">🧠 Scout Report</div>
      <pre style="white-space:pre-wrap;font-family:inherit;font-size:12px;color:var(--text);margin:0;line-height:1.6">${esc(scoutReport)}</pre>
    </div>`;
  }

  container.innerHTML = html;

  // Wire edit buttons for unified timeline troll cards
  window._spEditRod = (cardIdx, slotIdx) => {
    const key = ['Ph1 Outbound','Ph1 Inbound','Ph2 Outbound','Ph2 Inbound'][cardIdx];
    const rod = (routeRods?.[key] || [])[slotIdx];
    if (!rod) return;
    const card = cards[cardIdx];
    const lureList = LURE_PRESETS.filter(l => !l.startsWith('—')).slice(0, 20).join('\n');
    const picked = prompt(`Edit ${card.label} ${slotIdx === 0 ? 'Port' : 'Stbd'}\nCurrent: ${rod.lure}\n\n${lureList}`, rod.lure);
    if (!picked || picked === rod.lure) return;
    rod.lure  = picked;
    rod.reel  = reelForRod(rod.rod, picked);
    rod.color = getLureColor(picked, 'clear');
    rod.lead  = String(autoCalculateLead({ ...rod, lure: picked }, card.speedMph));
    renderSmartPlanUI({ routeRods, scoutReport, speedMph, routeSpeeds, phases, solunar, stopCandidates, timeline, rodsSource });
    syncSpread(cards, routeRods, routeSpeeds);
  };
}

// Which card a rod-edit click belongs to. Was a lookup in the hardcoded four, which meant any key
// outside them silently returned 0 and the pencil edited the FIRST leg's rod instead of the one
// under your finger. Indexes the cards actually on screen now, so it holds for a plan of any
// length; -1 rather than 0 when there is no match, and the caller disables the control.
function phaseOrderIndex(key, cards) {
  const idx = (cards || []).findIndex((c) => c.key === key);
  if (idx >= 0) return idx;
  return ['Ph1 Outbound', 'Ph1 Inbound', 'Ph2 Outbound', 'Ph2 Inbound'].indexOf(key);
}

// ── Sync to state.SPREAD ──────────────────────────────────────────────────────
/**
 * THE SPREAD ROWS, BUILT AND NOT STORED.
 *
 * Split out of `syncSpread` so a second reader can have the rows without the write. The bench
 * needs exactly these rows for its report and must NOT touch `state.SPREAD` -- the spread table
 * belongs to a plan Ryan decided to fish, and a bench run is not one. A second copy of this loop
 * living in the bench is how the two would come to disagree about the same day.
 */
export function spreadRowsFrom(cards, routeRods, routeSpeeds = {}) {
  const allCards = cards || buildCards(1.8, routeSpeeds);
  const rows = [];
  for (const card of allCards) {
    // one troll is one pair on the spread, not the same pair once a leg (12/1, one-troll.js)
    if (card && card.trollCont) continue;
    for (const rod of (routeRods?.[card.key] || [])) {
      if (!rod) continue;
      rows.push({
        ...rod,
        reel: reelForRod(rod.rod, rod.lure),
        speedMph: card.speedMph,
        notes: `[${card.label} @ ${card.speedMph} mph] ${rod.notes || ''}`.trim(),
      });
    }
  }
  return rows;
}

export function syncSpread(cards, routeRods, routeSpeeds = {}) {
  state.SPREAD = spreadRowsFrom(cards, routeRods, routeSpeeds);
}

// THE ROD BUILDER STOOD HERE: assignRouteRods() picked two rods per route from a phase's
// recommended lures (buildOneRod, a lure-name map and a depth-banded fallback). Nothing called
// it. Deleted 2026-09-25.

console.log('[smart-plan-ui] module ready — unified timeline');
