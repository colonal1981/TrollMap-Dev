/**
 * rods-at-launch.js — what every rod on the boat is rigged with before the boat leaves the ramp,
 * and every lure change after that.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-09-25, reading the report for the plan he fished the next morning: "the one thing the
 * plan html is really missing that would make it better is a section that just shows what all 6
 * rods are rigged with to start the day and then any lure changes... i do not see that section on
 * this html".
 *
 * THE REPORT HAD ONE, AND IT ONLY PRINTED ON DAYS WITH A CAST-ONLY ROD. plan-builder.js built its
 * "Pre-Rig Before Launch" table inside `if (castRods.length)`, so the ordinary day -- every rigged
 * rod trolls -- printed no rigging list at all. And on the days it did print, the trolling rows came
 * off the spread, which lists the rods that go in the WATER: a rod the plan rigged and never
 * deployed was not on it, so "every rod on the boat" was four rods.
 *
 * This reads the plan's own loadout for the rods, because that is every rod, and the exported
 * timeline for when each one fishes, because that is the order the day happens in. Nothing here is
 * computed that the plan does not already say; it is the same facts, arranged as a rigging list.
 */
import { ROD_IDS, ROD_RIG } from './plan-prompt.js';
import { baitSaid } from '../utils/tied-on.js';
import { TACKLE_INVENTORY } from '../data/tackle-inventory.js';
import { trayToLoad } from '../utils/on-the-boat.js';

const str = (v) => (v == null ? '' : String(v).trim());

const sideOf = (v) => {
  const t = str(v).toLowerCase();
  if (t.startsWith('p')) return 'port';
  if (t.startsWith('s')) return 'starboard';
  return t;
};

// The cast stops name their baits as "R6: 3\" Lipless Crankbait" -- the rod id is the part that is
// the fact; the lure after it is the stop's own wording. Objects are accepted for older exports.
const rodIdIn = (l) => {
  const t = typeof l === 'string' ? l : (l && (l.rod || l.rodId || l.name || l.lure)) || '';
  const m = /^\s*(R\d+)\b/.exec(String(t));
  return m ? m[1] : null;
};

// The same two sentences plan-to-timeline.js prints for a change's cost, so the rigging list and
// the swap cue can never describe one rod two ways.
const TERMINAL = { fluoro: '20 lb fluoro leader — tie direct', snap: 'swivel snap' };

const idOrder = (a, b) => {
  const ia = ROD_IDS.indexOf(a); const ib = ROD_IDS.indexOf(b);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
  return a.localeCompare(b, undefined, { numeric: true });
};

// In the order they happen. Consecutive legs on the same side read as one stretch -- "L1–L4
// starboard", not four lines -- and a cast stop part-way through a stretch does not split it: the
// rod comes out of the holder for the stop and goes back on the same side.
function whereItFishes(uses) {
  const out = [];
  let lastLeg = null;
  for (const u of uses) {
    if (u.kind === 'stop') { out.push({ text: `cast at ${u.label}` }); continue; }
    if (lastLeg && lastLeg.side === u.side && u.n === lastLeg.lastN + 1) {
      lastLeg.to = u.leg; lastLeg.lastN = u.n;
      continue;
    }
    lastLeg = { from: u.leg, to: u.leg, side: u.side, at: u.at, lastN: u.n };
    out.push(lastLeg);
  }
  return out.map((s) => (s.text != null ? s.text
    : `${s.from === s.to ? s.from : `${s.from}–${s.to}`} ${s.side}${s.at ? ` (${s.at})` : ''}`));
}

// THE ROD TO REACH FOR WHEN THE PAIR IS NOT WORKING, per troll row. The field where the export
// carries it; on a file saved before it did, the one sentence plan-to-timeline.js's fallbackLine()
// writes into the row's `why` -- "If they are not producing: put R4 (...) on in place of R1" --
// which is this app's own wording in a fixed form, not prose being guessed at.
const FALLBACK_SENTENCE = /If they are not producing: put (R\d+)\b[\s\S]*? in place of (R\d+)\b/;
function fallbackOf(e) {
  const f = e && e.ifNotProducing;
  if (f && f.rodId) return { rodId: str(f.rodId), insteadOf: str(f.insteadOf) };
  const m = FALLBACK_SENTENCE.exec(str(e && e.why));
  return m ? { rodId: m[1], insteadOf: m[2] } : null;
}

// "R1, R3 or R2" -- the rods it goes in for, in the order the day reaches them.
const orList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

// "L1–L3, L5–L8", consecutive troll legs read as one stretch, the same way whereItFishes does.
function legRanges(list) {
  const out = [];
  for (const u of list) {
    const last = out[out.length - 1];
    if (last && u.n === last.lastN + 1) { last.to = u.leg; last.lastN = u.n; continue; }
    out.push({ from: u.leg, to: u.leg, lastN: u.n });
  }
  return out.map((r) => (r.from === r.to ? r.from : `${r.from}\u2013${r.to}`)).join(', ');
}

/**
 * Every rod on the boat, the lure it starts the day with, and what happens to it afterwards.
 *
 * @param {object} p  the object collectPlan() exports (and a saved plan file is)
 * @returns {{rods: object[], changes: object[], swaps: object[]}}
 */
export function rodsAtLaunch(p) {
  const plan = (p && p.plan) || {};
  const timeline = (p && (p.timeline || p.unifiedTimeline)) || [];

  // The loadout on the plan block is the seated one -- every id, its rig, and `staged` for a rod
  // the plan left alone. A file saved before collectPlan carried it has only the model's own
  // loadout, which is still the only record of a rod rigged and never deployed; the rods that do
  // deploy are read off the timeline either way, so the fallback only ever names the others.
  const planRods = plan.loadout && Array.isArray(plan.loadout.rods) ? plan.loadout.rods : null;
  const modelRods = !planRods && p && p.model && p.model.response && p.model.response.loadout
    && Array.isArray(p.model.response.loadout.rods) ? p.model.response.loadout.rods : null;
  const loadout = new Map((planRods || modelRods || []).filter((r) => r && r.id).map((r) => [str(r.id), r]));
  const cast = new Map(((p && p.castRods) || []).filter((r) => r && r.rod).map((r) => [str(r.rod), r]));

  const first = new Map();    // rod id -> the first thing that happens to it: a leg row or a change
  const uses = new Map();     // rod id -> legs and stops, in timeline order
  const backups = new Map();  // rod id -> the troll legs it is the fallback on
  const push = (id, v) => { if (!uses.has(id)) uses.set(id, []); uses.get(id).push(v); };
  const changes = [];
  const swaps = [];
  let pending = [];
  let lastPair = null;
  let n = 0;

  for (const e of timeline) {
    if (!e) continue;
    if (e.type === 'change') {
      const c = { id: str(e.id), rodId: str(e.rodId), from: str(e.from), to: str(e.to),
                  why: str(e.why), cost: str(e.costLabel || e.cost), mark: str(e.mark),
                  beforeLeg: null, at: null };
      changes.push(c);
      pending.push(c);
      if (c.rodId && !first.has(c.rodId)) first.set(c.rodId, { change: c });
      continue;
    }
    if (e.type === 'troll') {
      // one troll is one stretch, named as one (12/1, one-troll.js): its other legs carry the same rods
      if (e.trollCont) continue;
      const rods = Array.isArray(e.rods) ? e.rods : [];
      if (!rods.length) continue;               // a transit: nothing in the water
      n += 1;
      const leg = Array.isArray(e.trollLegIds) && e.trollLegIds.length ? 'the troll' : str(e.key || e.legId);
      const at = str(e.estStartTime);
      for (const c of pending) { c.beforeLeg = leg; c.at = at; }
      pending = [];
      const pair = { leg, at, port: null, starboard: null };
      for (const r of rods) {
        const id = str(r && r.rod);
        if (!id) continue;
        if (!first.has(id)) first.set(id, { row: r });
        const side = sideOf(r.side);
        push(id, { kind: 'leg', leg, at, side, n });
        if (side === 'port' || side === 'starboard') pair[side] = { rod: id, lure: str(r.lure) };
      }
      const fb = fallbackOf(e);
      if (fb && fb.rodId) {
        if (!backups.has(fb.rodId)) backups.set(fb.rodId, []);
        backups.get(fb.rodId).push({ leg, n, insteadOf: fb.insteadOf });
      }
      const key = `${pair.port ? pair.port.rod : ''}|${pair.starboard ? pair.starboard.rod : ''}`;
      if (key !== lastPair) { swaps.push(pair); lastPair = key; }
      continue;
    }
    if (e.type === 'stop_and_cast') {
      const what = str(e.typeDetail || e.targetStructure).replace(/_/g, ' ');
      const deep = Number.isFinite(Number(e.targetDepth)) && e.targetDepth != null && e.targetDepth !== ''
        ? ` ${Math.round(Number(e.targetDepth))} ft` : '';
      const label = `${str(e.id)}${what ? ` ${what}` : ''}${deep}`.trim();
      for (const l of (e.recommendedLures || [])) {
        const id = rodIdIn(l);
        if (id) push(id, { kind: 'stop', stop: str(e.id), label });
      }
    }
  }

  // An export from before the timeline carried change events still has them on the plan block.
  if (!changes.length && Array.isArray(plan.changes)) {
    const trollLegs = (plan.legs || []).filter((l) => l && l.type === 'troll');
    for (const ch of plan.changes) {
      if (!ch) continue;
      const next = trollLegs.find((l) => Number(l.startM) >= Number(ch.atM));
      changes.push({ id: str(ch.id), rodId: str(ch.rodId), from: str(ch.from), to: str(ch.to),
                     why: str(ch.why), cost: ch.cost === 'fluoro' ? 'retie — 20 lb fluoro leader'
                       : ch.cost === 'snap' ? 'swivel snap' : str(ch.cost),
                     mark: '', beforeLeg: next ? str(next.id) : null,
                     at: next ? str(next.estStartTime) : null });
    }
  }

  const ids = new Set([...ROD_IDS, ...loadout.keys(), ...first.keys(), ...cast.keys(),
                       ...uses.keys(), ...backups.keys()]);
  const rods = [...ids].sort(idOrder).map((id) => {
    const lo = loadout.get(id) || null;
    const f = first.get(id) || {};
    const row = f.row || null;
    const castRow = cast.get(id) || null;
    // THE LURE IT LEAVES THE RAMP WITH. When the first thing that happens to a rod is a change,
    // what is on it at launch is what that change takes OFF -- not what the leg after it shows.
    const lure = row ? str(row.lure)
      : (f.change && f.change.from) || str(lo && lo.lure) || str(castRow && castRow.lure);
    const color = row ? str(row.color) : str(lo && lo.color);
    let weight = row ? [
      row.arigWeight ? `Frame: ${str(row.arigWeight)}` : '',
      row.inlineWeight ? (row.spreader ? `Spreader: ${str(row.inlineWeight)} weight` : `Weight: ${str(row.inlineWeight)} inline`) : '',
      row.snapWeight ? `Snap weight: ${str(row.snapWeight)}` : '',
      row.diver ? `Diver: ${str(row.diver)}` : '',
      row.jigWeight ? `Head: ${str(row.jigWeight)}` : '',
      row.trailerSize ? `Trailer: ${str(row.trailerSize)}` : '',
    ].filter(Boolean).join(' · ') : (str(castRow && castRow.jigheadWeight) ? `Head: ${str(castRow.jigheadWeight)}` : '');
    // A SPOON SAYS ITS RIG HERE EVEN WHEN IT IS ONLY THE BACKUP (spoonRig() in plan-prompt.js). Ryan, 11/6: "nothing in
    // the html i am looking at says that the spoon is supposed to be tied to a weight and if so what weight".
    if (lo && lo.rigSaid && lure === str(lo.lure)) {
      const said = str(lo.rigSaid);
      const Said = `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
      // A spreader's sentence says its weight already, so it leads, and a paddle tail's head follows it (11/22).
      if (/^on a spreader/.test(said)) weight = [Said, row && row.jigWeight ? `Head: ${str(row.jigWeight)}` : ''].filter(Boolean).join(' · ');
      // So does the diver's (12/10): his snap to its fin and the leader to the bait, then a paddle tail's head.
      else if (/^on the [^:]*Diver/.test(said)) weight = [Said, row && row.jigWeight ? `Head: ${str(row.jigWeight)}` : ''].filter(Boolean).join(' · ');
      else weight = row && row.inlineWeight
        ? `${weight} · ${said.replace(/^behind the [^,]*inline weight on the swivel snap, /, 'on the swivel snap, ')}`
        : Said;
    }
    const rig = str(lo && lo.rig) || ROD_RIG[id] || '';
    const mine = uses.get(id) || [];
    const used = mine.length > 0 || changes.some((c) => c.rodId === id);
    // A ROD THAT IS ONLY EVER THE FALLBACK STILL GETS TIED ON. His Moultrie plan of 2026-10-04 had
    // R4 as the answer to "these two are not working" on seven of eight legs, and this list said
    // "Not used on any leg or stop -- no need to tie it on today" about it.
    const mineBackup = backups.get(id) || [];
    let status;
    if (used) status = 'fishes';
    else if (mineBackup.length && lure && !(lo && lo.staged)) status = 'backup';
    else if (!lure || (lo && lo.staged)) status = 'staged';
    else status = 'idle';
    const insteadOf = [...new Set(mineBackup.map((b) => b.insteadOf).filter(Boolean))];
    const backup = mineBackup.length
      ? `Backup if the pair is not producing: ${legRanges(mineBackup)}`
        + `${insteadOf.length ? ` (in place of ${orList(insteadOf)})` : ''}`
      : '';
    return {
      id, rig, terminal: TERMINAL[rig] || rig, lure, color, weight,
      runs: row ? str(row.depth) : '',
      where: whereItFishes(mine),
      backup,
      presentation: str(castRow && castRow.presentation),
      status,
      // a rod he is leaving empty (12/2, on-the-boat.js)
      ...(lo && lo.keptEmpty ? { keptEmpty: true } : {}),
      // WHAT TO RE-TIE IF IT IS NOT PRODUCING, and whether it is what his last saved plan tied on (2026-11-28).
      tryInstead: lo && Array.isArray(lo.tryInstead) ? lo.tryInstead.filter((a) => a && str(a.lure)) : [],
      fromLast: lo && lo.fromLast && typeof lo.fromLast === 'object' ? lo.fromLast : null,
    };
  });

  const from = plan.loadout && plan.loadout.tiedOnFrom && typeof plan.loadout.tiedOnFrom === 'object'
    ? plan.loadout.tiedOnFrom : null;
  return { rods, changes, swaps, pack: packList(rods, loadout), tiedOn: tiedOnSummary(rods, from),
           load: traysToLoad(rods, loadout, plan.onBoat) };
}

/**
 * THE BOXES TO LOAD (2026-11-30). A plan made for a later day picks from every tray (on-the-boat.js, his "#1... i always
 * plan the night before"), so what it rigs from a tray that was not ticked has to go on the boat. `snap` is the trays as
 * they stood when the plan was made (plan.onBoat); without it, nothing to load. Same reach as packList(): what the rods
 * fish, their backup colours, the A-rig trailers and what to try if a rod is not producing.
 * Returns [{tray, items: [{lure, color, uses}]}], in the card's tray order.
 *
 * A SOFT PLASTIC IS PACKED BY THE BAG, NOT LOADED BY THE BOX (2026-12-20). Ryan, of the "Garage plastics bag" tray (mine,
 * 11/30): "the garage plastics bag doesn't really exist in a way that can be loaded onto the boat. this is the bag that
 * the plastics in my garage are in" -- a KastKing Hawg bag that holds twelve 3700 trays. Every soft-plastic colour names
 * its own bag (item 90), and "Soft plastics to pack" already lists each one the plan rigs, so a colour with a bag is left
 * out here and the garage bag is never a box to load.
 *
 * A BAIT, NOT A BOX (2026-12-28). Ryan, 12/20: "so i would load an entire box for this 1 vibe bait"; 12/28: "The baits it
 * just needs to tell me what lure I need and I will add it to a box on the boat already". So both drawings list it one
 * bait a line, with the tray it is kept in as where to find it (loadLines()).
 */
export function traysToLoad(rods, loadout, snap) {
  if (!snap || !Array.isArray(snap.trays)) return [];
  const idOf = (name) => (TACKLE_INVENTORY.find((l) => l.name === name) || {}).id || null;
  const by = new Map();
  const add = (lure, color, use, bag) => {
    if (str(bag)) return;                                   // on "Soft plastics to pack" (packList())
    const t = trayToLoad(snap, idOf(str(lure)), str(color) || null);
    if (!t) return;
    if (!by.has(t.id)) by.set(t.id, { tray: t.name, items: [] });
    const items = by.get(t.id).items;
    let e = items.find((x) => x.lure === str(lure) && x.color === str(color));
    if (!e) { e = { lure: str(lure), color: str(color), uses: [] }; items.push(e); }
    if (!e.uses.includes(use)) e.uses.push(use);
  };
  for (const r of rods || []) {
    if (r.status !== 'fishes' && r.status !== 'backup') continue;
    const lo = loadout && loadout.get(r.id);
    if (!lo) continue;
    add(lo.lure, lo.color, r.id, lo.bag);
    if (lo.backup) add(lo.lure, lo.backup.color, `${r.id} backup colour`, lo.backup.bag);
    const t = lo.trailers;
    if (t && t.outside) add(t.outside.lure, t.outside.color, `${r.id} A-rig, 4 outside`, t.outside.bag);
    if (t && t.middle) add(t.middle.lure, t.middle.color, `${r.id} A-rig middle`, t.middle.bag);
    for (const a of (Array.isArray(lo.tryInstead) ? lo.tryInstead : [])) {
      if (!a) continue;
      add(a.lure, a.color, `${r.id} if not producing`, a.bag);
      const at = a.trailers;
      if (at && at.outside) add(at.outside.lure, at.outside.color, `${r.id} if not producing, A-rig outside`, at.outside.bag);
      if (at && at.middle) add(at.middle.lure, at.middle.color, `${r.id} if not producing, A-rig middle`, at.middle.bag);
    }
  }
  const order = snap.trays.map((t) => t.id);
  return [...by.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([, v]) => v);
}

/** One bait a line: "3/8oz Chatterbait · white", what it is for ("R4") and the tray it is kept in, for both drawings. */
function loadLines(load) {
  return (load || []).flatMap((g) => g.items.map((x) => ({
    bait: `${x.lure}${x.color ? ` · ${x.color}` : ''}`, uses: x.uses.join(', '), from: g.tray })));
}

/** "Sat 10:00 PM", in the phone's own time, for a saved plan's `savedAt`. Empty when it does not read as a time. */
export function savedWhen(iso) {
  const t = Date.parse(str(iso));
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/**
 * WHICH RODS STAY AS TIED AND WHICH TO RE-TIE, against his last saved plan for this water and day (2026-11-28), for the
 * rods that go out today. Null when the plan was picked fresh.
 */
export function tiedOnSummary(rods, from) {
  if (!from) return null;
  const out = (rods || []).filter((r) => (r.status === 'fishes' || r.status === 'backup') && r.fromLast);
  return {
    name: str(from.name), when: savedWhen(from.savedAt),
    keep: out.filter((r) => r.fromLast.kept).map((r) => r.id),
    retie: out.filter((r) => !r.fromLast.kept).map((r) => r.id),
  };
}

/** One bait to try instead: "3\" Lipless Crankbait · sexy shad", an A-rig with its trailers. */
export function tryLine(a) {
  return baitSaid(a);
}

/** "Not producing? Try X or Y" for a rod, or '' with nothing to try. `withWhy` adds each one's reason in brackets. */
export function tryInsteadSaid(r, withWhy = false) {
  const alts = (r && r.tryInstead) || [];
  if (!alts.length) return '';
  const one = (a) => `${tryLine(a)}${withWhy && str(a.why) ? ` (${str(a.why)})` : ''}`;
  return `Not producing? Try ${alts.map(one).join(' or ')}`;
}

/** "Re-tie: was X — why", or "Tie on: new on this rod — why", for a rod that is not what his last plan tied on. */
export function retieSaid(r) {
  const f = r && r.fromLast;
  if (!f || f.kept) return '';
  const why = str(f.why);
  return f.was ? `Re-tie: was ${f.was}${why ? ` — ${why}` : ''}`
    : `Tie on: ${f.from === 'boat' ? 'it is empty now' : 'nothing on it in your last plan'}${why ? ` — ${why}` : ''}`;
}

/** "From your plan saved Sat 10:00 PM: keep R1, R2 as tied · re-tie R4, R6." */
export function tiedOnLine(t) {
  if (!t) return '';
  const head = `From what your plan saved${t.when ? ` ${t.when}` : ''} tied on`;
  const parts = [];
  if (t.keep.length) parts.push(`keep ${t.keep.join(', ')} as tied`);
  if (t.retie.length) parts.push(`re-tie ${t.retie.join(', ')}`);
  return parts.length ? `${head}: ${parts.join(' · ')}.` : '';
}

/**
 * THE SOFT PLASTICS TO PACK. Ryan, 11/22: "I obviously do not take out every single lure i have with me most stay at
 * home in the garage so i need to know what to grab and throw into my small tackle bag i keep for soft plastics... i do
 * bring a bunch of different ones for whatever fish i am chasing but knowing what to pick would be great". Every bag the
 * plan names on a rod that goes out (or is the backup): the rod's own colour, the backup colour it would switch to, and
 * an A-rig's trailers, outside and middle. One line a bag and colour, with every use of it. [{bag, color, lure, uses}].
 */
export function packList(rods, loadout) {
  const by = new Map();
  const add = (bag, color, lure, use) => {
    if (!bag || !color) return;
    const k = `${bag}|${color}`;
    const e = by.get(k) || { bag: str(bag), color: str(color), lure: str(lure), uses: [] };
    if (!e.uses.includes(use)) e.uses.push(use);
    by.set(k, e);
  };
  for (const r of rods || []) {
    if (r.status !== 'fishes' && r.status !== 'backup') continue;
    const lo = loadout && loadout.get(r.id);
    if (!lo) continue;
    add(lo.bag, lo.color, lo.lure, `${r.id}`);
    if (lo.backup) add(lo.backup.bag, lo.backup.color, lo.lure, `${r.id} backup colour`);
    const t = lo.trailers;
    if (t && t.outside) add(t.outside.bag, t.outside.color, t.outside.lure, `${r.id} A-rig, 4 outside`);
    if (t && t.middle) add(t.middle.bag, t.middle.color, t.middle.lure, `${r.id} A-rig middle`);
    // AND WHAT TO TRY IF IT IS NOT PRODUCING (2026-11-28): a re-tie needs the bag in the boat.
    for (const a of (Array.isArray(lo.tryInstead) ? lo.tryInstead : [])) {
      if (!a) continue;
      add(a.bag, a.color, a.lure, `${r.id} if not producing`);
      const at = a.trailers;
      if (at && at.outside) add(at.outside.bag, at.outside.color, at.outside.lure, `${r.id} if not producing, A-rig outside`);
      if (at && at.middle) add(at.middle.bag, at.middle.color, at.middle.lure, `${r.id} if not producing, A-rig middle`);
    }
  }
  return [...by.values()].sort((a, b) => a.bag.localeCompare(b.bag) || a.color.localeCompare(b.color));
}

/**
 * The report section. `esc` is the report's own escaper, passed in so this module has no DOM.
 */
export function rodsAtLaunchHtml(p, esc) {
  const { rods, changes, swaps, pack, tiedOn, load } = rodsAtLaunch(p);
  if (!rods.length) return '';
  const byRig = (rig) => rods.filter((r) => r.rig === rig).map((r) => r.id);
  const fluoro = byRig('fluoro');
  const snap = byRig('snap');

  const where = (r) => {
    if (r.status === 'fishes') {
      const lines = r.where.map(esc);
      if (r.backup) lines.push(esc(r.backup));
      return lines.length ? lines.join('<br>') : '—';
    }
    if (r.status === 'backup') return `<b>${esc(r.backup)}</b> — tie it on before you leave`;
    if (r.status === 'staged') return r.keptEmpty ? '<i>Left empty, as you said</i>' : '<i>Not in this plan — keeps whatever is already on it</i>';
    return '<i>Not used on any leg or stop — no need to tie it on today</i>';
  };
  const lit = (r) => r.status === 'fishes' || r.status === 'backup';
  const rodRows = rods.map((r) => `<tr${lit(r) ? '' : ' style="color:#6b7785"'}>
      <td><b>${esc(r.id)}</b></td>
      <td>${esc(r.terminal || '—')}</td>
      <td>${r.lure ? `<b>${esc(r.lure)}</b>${r.color ? ` · ${esc(r.color)}` : ''}` : '—'}${lit(r) && retieSaid(r) ? `<br><span class="rp-small"><b>${esc(retieSaid(r))}</b></span>` : ''}</td>
      <td>${esc(r.weight || '—')}</td>
      <td>${r.runs ? `${esc(r.runs)} ft` : '—'}</td>
      <td class="rp-small">${where(r)}${r.presentation ? `<br>${esc(r.presentation)}` : ''}${lit(r) && tryInsteadSaid(r) ? `<br><b>${esc(tryInsteadSaid(r, true))}</b>` : ''}</td>
    </tr>`).join('');

  const changeBlock = changes.length
    ? `<table><thead><tr style="background:#fffde7"><th>Before</th><th>Rod</th><th>Take off → Tie on</th><th>Change</th><th>Why</th></tr></thead><tbody>${
      changes.map((c) => `<tr>
      <td>${c.beforeLeg ? `<b>${esc(c.beforeLeg)}</b>${c.at ? ` · ${esc(c.at)}` : ''}` : '—'}${c.mark ? `<br><span class="rp-small">${esc(c.mark)} in</span>` : ''}</td>
      <td><b>${esc(c.rodId)}</b></td>
      <td>${esc(c.from || '—')} → <b>${esc(c.to || '—')}</b></td>
      <td class="rp-small">${esc(c.cost || '—')}</td>
      <td class="rp-small">${esc(c.why || '')}</td>
    </tr>`).join('')}</tbody></table>`
    : '<p><b>None.</b> Every rod keeps what it was rigged with at launch for the whole day.</p>';

  const pairCell = (x) => (x ? `<b>${esc(x.rod)}</b> ${esc(x.lure)}` : '—');
  const swapBlock = swaps.length
    ? `<h3>Rods In The Holders — Each Time The Pair Changes</h3>
    <p class="rp-small">No retying here — only which two rods are out. The rest wait in the rod holders behind the seat.</p>
    <table><thead><tr style="background:#eef4fa"><th>Leg</th><th>Port</th><th>Starboard</th></tr></thead><tbody>${
      swaps.map((s) => `<tr><td><b>${esc(s.leg)}</b>${s.at ? ` · ${esc(s.at)}` : ''}</td><td>${pairCell(s.port)}</td><td>${pairCell(s.starboard)}</td></tr>`).join('')}</tbody></table>`
    : '';

  const rigLine = fluoro.length || snap.length
    ? `${rods.length} rods: <b>${fluoro.length} on a 20 lb fluoro leader</b>${fluoro.length ? ` (${esc(fluoro.join(', '))})` : ''}, `
      + `<b>${snap.length} on swivel snaps</b>${snap.length ? ` (${esc(snap.join(', '))})` : ''}. `
    : '';

  return `
    <h2>🎣 Rods At Launch — What Every Rod Is Rigged With</h2>
    <p class="rp-small">${rigLine}Two are in the water at a time, one port and one starboard. Tie these on before you leave the ramp.</p>
    ${tiedOnLine(tiedOn) ? `<p><b>${esc(tiedOnLine(tiedOn))}</b></p>` : ''}
    <table><thead><tr style="background:#eef4fa"><th>Rod</th><th>Tied to</th><th>Lure</th><th>Weight</th><th>Runs</th><th>Where it fishes</th></tr></thead><tbody>${rodRows}</tbody></table>
    ${pack.length ? `<h3>Soft Plastics To Pack</h3>
    <p class="rp-small">The bags this plan rigs, the backup colours it would switch to, the A-rig trailers, and what to try if a rod is not producing. Grab these from the garage.</p>
    <table><thead><tr style="background:#eef4fa"><th>Bag</th><th>Colour</th><th>For</th></tr></thead><tbody>${
      pack.map((x) => `<tr><td><b>${esc(x.bag)}</b></td><td>${esc(x.color)}</td><td class="rp-small">${esc(x.uses.join(', '))}</td></tr>`).join('')}</tbody></table>` : ''}
    ${load.length ? `<h3>Baits To Bring</h3>
    <p class="rp-small">Planned the night before, from every tray. These are in trays not ticked as on the boat: put each in a box that is.</p>
    <table><thead><tr style="background:#eef4fa"><th>Bait</th><th>For</th><th>Kept in</th></tr></thead><tbody>${
      loadLines(load).map((x) => `<tr><td><b>${esc(x.bait)}</b></td><td class="rp-small">${esc(x.uses)}</td><td class="rp-small">${esc(x.from)}</td></tr>`).join('')}</tbody></table>` : ''}
    <h3>Lure Changes</h3>
    ${changeBlock}
    ${swapBlock}`;
}

/**
 * THE SAME LIST ON THE PLANNER TAB, above the first leg (item 81). Ryan, 11/7: "the rods at launch tell me everything i
 * need to know... problem is that the rods at launch isn't on the planner tab... maybe that should be on the actual
 * planner screen after the plan runs?"; his "81 can do be done", 11/9, and his pick, "Top, above Leg 1".
 *
 * The facts are rodsAtLaunch()'s, the same ones the report prints; only the drawing is the tab's: its dark panel, one
 * block a rod so it reads on the phone without a table scrolling sideways. `p` is collectPlan()-shaped: `plan`, the
 * exported `timeline`, `castRods`.
 */
export function rodsAtLaunchPanelHtml(p, esc) {
  const { rods, changes, pack, tiedOn, load } = rodsAtLaunch(p);
  const lit = rods.filter((r) => r.status === 'fishes' || r.status === 'backup');
  if (!lit.length) return '';
  const tied = (r) => (r.rig === 'fluoro' ? 'fluoro leader' : r.rig === 'snap' ? 'swivel snap' : (r.terminal || ''));
  const whereLine = (r) => (r.status === 'backup' ? `${r.backup} — tie it on before you leave`
    : [r.where.join(', '), r.backup].filter(Boolean).join(' · '));
  const rodBlock = (r) => `
      <div style="display:flex;gap:10px;align-items:flex-start;padding:6px 0;border-top:1px dashed var(--line)">
        <div style="min-width:28px;font-weight:700;color:var(--accent)">${esc(r.id)}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:12px;color:var(--text)"><b>${esc(r.lure || '—')}</b>${r.color ? ` · ${esc(r.color)}` : ''}${r.weight ? ` · ${esc(r.weight)}` : ''}</div>
          <div style="font-size:11px;color:var(--muted)">${esc(tied(r))}${r.runs ? ` · runs ${esc(r.runs)} ft` : ''}${whereLine(r) ? ` · ${esc(whereLine(r))}` : ''}</div>${retieSaid(r) ? `
          <div style="font-size:11px;color:var(--accent2);font-weight:700">${esc(retieSaid(r))}</div>` : ''}${tryInsteadSaid(r) ? `
          <div style="font-size:11px;color:var(--text)">${esc(tryInsteadSaid(r))}</div>` : ''}
        </div>
      </div>`;
  const rest = rods.filter((r) => !lit.includes(r) && r.lure);
  const changeLines = changes.length
    ? changes.map((c) => `<div style="font-size:11px;color:var(--text);padding:2px 0">${c.beforeLeg ? `<b>Before ${esc(c.beforeLeg)}</b>${c.at ? ` (${esc(c.at)})` : ''}: ` : ''}${esc(c.rodId)} ${esc(c.from || '—')} → <b>${esc(c.to || '—')}</b>${c.cost ? ` · ${esc(c.cost)}` : ''}</div>`).join('')
    : '<div style="font-size:11px;color:var(--muted)">None. Every rod keeps what it was rigged with at launch all day.</div>';
  return `
    <div style="background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:14px">
      <div style="font-size:11px;font-weight:700;color:var(--accent2);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">🎣 Rods At Launch — tie these on before you leave the ramp</div>${tiedOnLine(tiedOn) ? `
      <div style="font-size:12px;color:var(--text);font-weight:700;padding-bottom:4px">${esc(tiedOnLine(tiedOn))}</div>` : ''}
      ${lit.map(rodBlock).join('')}
      ${rest.length ? `<div style="font-size:11px;color:var(--muted);padding-top:6px;border-top:1px dashed var(--line)">Not used today: ${esc(rest.map((r) => r.id).join(', '))}</div>` : ''}
      ${pack.length ? `<div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-top:8px">Soft plastics to pack</div>
      ${pack.map((x) => `<div style="font-size:11px;color:var(--text);padding:2px 0"><b>${esc(x.bag)}</b> · ${esc(x.color)} <span style="color:var(--muted)">— ${esc(x.uses.join(', '))}</span></div>`).join('')}` : ''}
      ${load.length ? `<div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-top:8px">Baits to bring</div>
      ${loadLines(load).map((x) => `<div style="font-size:11px;color:var(--text);padding:2px 0"><b>${esc(x.bait)}</b> <span style="color:var(--muted)">— ${esc(x.uses)} · in ${esc(x.from)}</span></div>`).join('')}` : ''}
      <div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-top:8px">Lure changes</div>
      ${changeLines}
    </div>`;
}
