/**
 * on-the-boat.js -- WHAT IS ON THE BOAT: the trays he loaded and what is tied on each rod, said by him on the planner tab.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-30, after a day on the Black Gold Deep Hit Sticks that his saved plan did not know were on the rods (it
 * read the Fat Free Shad and a chartreuse crank off Saturday night's save), asked how TrollMap could know what is
 * actually rigged. Offered Claude reading the lure off his lure photo, he said: "i am worried about the lure from pic...
 * you had to just kind of guess at it a couple of times today because of the angle of the lure... maybe a spot on the
 * planner tab for me to say what is on the boat... i could see this allowing me to choose which tackles trays are
 * loaded and which soft plastics... be a pain the first time to set it up but it might be easier after that... this
 * would also allow me to say what is rigged on the rods... so i usually bring a tackle bag with soft plastics... if i
 * am going for striper i have 2 tackle trays that have all of the deep divers in it. then a third tray that has the
 * spoons, jigs, bucktails, jig heads weights and spreader rigs in it... pretty much the striper box... it just doesn't
 * have what the other boxes have... then there are a couple of smaller boxes that have the a-rigs in them". Asked
 * whether the plan should also ask about the troll rods when it runs: "i think if we build it the way i suggested in the
 * previous question this wont be needed?". So:
 *
 *   - THE TRAYS ARE SET UP ONCE: each a name and the baits in it. The first time, they are filled the way he described
 *     them (starterTrays()), so the setting up is moving what is in the wrong place, not starting from nothing.
 *     A bait in no tray stays at home.
 *   - EACH TRIP HE TICKS THE TRAYS ON THE BOAT. The plan picks only from those, and from what is tied on.
 *   - WHAT IS TIED ON EACH ROD is his word, and it is kept until he changes it. It is what the plan judges against
 *     (tiedOnBlock() in plan-prompt.js: a toss-up keeps it), ahead of the last saved plan, which is only what the app
 *     suggested.
 *   - AN EMPTY ROD IS EMPTY (2026-12-02). His R5 and R6 carry only their snaps between trips ("i take the a-rigs or
 *     whatever else was on them off so they don't get tangled"), and the plan, told they were unsaid, read R6 as
 *     carrying an old plan's flutter spoon. Ryan: "empty needs to mean empty and available for rig... or empty and stay
 *     that way". So once he has said anything about the rods, a rod with nothing on it is empty, free to rig; or, his
 *     word, empty and left that way (`empty: ROD_KEEP_EMPTY`), and no plan puts anything on it. Never said anything
 *     about the rods: the last saved plan's, as before.
 *
 *   - A SINGLE COLOUR CAN LIVE APART FROM ITS BAIT (2026-11-30, the same evening). A tray holds box entries, and one entry
 *     ("Swimbait 4\"") is many packs: his carry bag has the BioBaits, Sea Shads and Ripple Shads, while the Keitechs,
 *     DieZels and the Mayor under the same entry stay home. Sent his bag's photo and asked whether trays should take
 *     single colours, he said "sure". So `colours` holds the exceptions only: {lureId: {colourName: trayId or 'home'}}.
 *     A colour with no exception goes where its bait goes. The plan's list carries only the colours aboard.
 *
 *   - THE NIGHT BEFORE, EVERY TRAY (2026-11-30, the same evening). He asked "do we want the plan to limit to only whats
 *     on the boat... if i plan the night before things not on the boat could be put onto the boat?". Given three ways,
 *     he picked going by the trip's date: "#1... i always plan the night before... very rarely same day and very rarely
 *     from my phone... usually from the computer". So a plan for a later day picks from every tray and says which boxes
 *     to load (traysToLoad() in rods-at-launch.js, off the snapshot the plan keeps); a plan for today picks from the
 *     trays ticked. "At home" is never brought, so it stays off either way. `planFrom` on the card can fix it to one.
 *
 *   - A BAIT BEHIND WHAT PULLS IT (2026-12-27). Ryan: "for the jet diver that we talked about adding to get a little more
 *     depth and pairing it with the frittside 5 that i have... how do i rig that in the app to show it on a rod... all i
 *     can do now is choose the jet diver but i can't add a crankbait to it... same with the t-spreader or the inline
 *     weights... maybe when a lure that needs other lures added to it an additional selector appears? idk i don't want to
 *     make it more complicated", and to the line put to him, "i want to go ahead and rig that so that hopefully it will be
 *     kept by claude". So a rod with his diver, his spreader or an inline weight on it carries the bait behind it
 *     (`behind`: {lure, color}), only one that rig pulls (rigCarries()); an A-rig its two trailers (`trailers`:
 *     {outside, middle}). The plan reads the rod as the bait on that rig (rodForPlan()). Nothing else changes.
 *
 * Nothing set up (never opened) is the whole box and the saved plan's rods, as before. Pure: no DOM, no database.
 */
import { lureByName, diverCarries, spreaderCarries } from '../data/tackle-inventory.js';
import { requiresInlineWeight } from '../data/lure-knowledge.js';
import { diveChartOf, hasSnapChart } from '../data/dive-charts.js';

/**
 * What a rod's lure is when it pulls a bait: 'diver', 'spreader', 'weight', 'snap' (his 2 oz snap weight, 1/1/27) or 'arig'
 * (its trailers); null for a bait.
 */
export function rigKind(lure) {
  const t = lure && lure.type;
  if (t === 'diver') return 'diver';
  if (t === 'spreader') return 'spreader';
  if (t === 'trolling_weight') return 'weight';
  if (t === 'snap_weight') return 'snap';
  if (t === 'umbrella_rig' && lure.headsOz) return 'arig';
  return null;
}

/**
 * Whether `bait` goes behind a rig of this kind, as the planner rigs one: behind his diver what diverCarries() says, on
 * his spreader what spreaderCarries() says, behind an inline weight a bait that fishes behind one (requiresInlineWeight(),
 * his flutter spoons) or one a spreader carries (spoons, bucktails, paddle tails; mine, as his spreader rides his weight).
 */
export function rigCarries(kind, bait) {
  if (!bait || !bait.trollable || rigKind(bait)) return false;
  if (kind === 'diver') return diverCarries(bait);
  if (kind === 'spreader') return spreaderCarries(bait);
  if (kind === 'weight') return requiresInlineWeight(bait.type) || spreaderCarries(bait);
  // HIS SNAP WEIGHT (1/1/27): only a crank with its 50 Plus 2 chart, the Bandit, the Hit Stick 12 and the Reef Runner 800.
  if (kind === 'snap') return hasSnapChart(diveChartOf(bait));
  return false;
}

export const BOAT_KEY = 'on_the_boat';
export const BOAT_SYNC_TYPE = 'boat';

/** How the starter trays are filled, by the box's own lure types. Mine, from his description; he moves what is wrong. */
export const STARTER_TRAYS = Object.freeze([
  // His crankbait box. It was two trays; on 12/19, with his mid-range cranks in it: "Also the crank boxes are now 3 3700
  // trays I ran out of room lol". A saved record still under the old name takes this one (OLD_TRAY_NAMES).
  { id: 'deep', name: 'Crankbait trays (3 3700s)', types: [/^crankbait_dd/] },
  { id: 'striper', name: 'Striper box',   // his: "the spoons, jigs, bucktails, jig heads weights and spreader rigs"
    // The diver (12/10) was put with the weights and spreaders, mine: it rigs the same way, on a snap rod. It rides in
    // the bag, his 12/19: "The jet diver is going into the bag it doesn't fit in the box" (its `boatTray`, HIS_MOVES).
    types: [/^flutter_spoon$/, /^spoon_casting$/, /^bucktail$/, /^jighead$/, /^trolling_weight$/, /^snap_weight$/, /^spreader$/,
      /^diver$/] },
  // HIS SECOND STRIPER TRAY, 12/25: "I may have to make a second tray for them", then his picture of it. Nothing goes in it by
  // kind (`types` is empty); what he has in it says so (`boatTray`). A box already set up gets it once (HIS_TRAYS).
  { id: 'striper2', name: 'Striper box 2', types: [] },
  { id: 'arig', name: 'A-rig boxes', types: [/^umbrella_rig$/] },
  { id: 'plastics', name: 'Soft plastics bag', types: [/^swimbait_paddle$/, /^cast_only$/] },
  { id: 'other', name: 'Other boxes', types: [/./] },
]);

const str = (v) => (v == null ? '' : String(v).trim());

/** Names a starter tray shipped with before. A saved tray still under one takes the current name; one he typed is his. */
const OLD_TRAY_NAMES = Object.freeze({ deep: ['Deep diver trays (both)'] });

function renameShippedTrays(boat) {
  let changed = false;
  const trays = boat.trays.map((t) => {
    const now = STARTER_TRAYS.find((s) => s.id === t.id);
    if (!now || !(OLD_TRAY_NAMES[t.id] || []).includes(t.name)) return t;
    changed = true;
    return { ...t, name: now.name };
  });
  return changed ? { ...boat, trays } : boat;
}

/**
 * BAITS HE SAID WHERE THEY RIDE AFTER HIS TRAYS WERE SET UP. A box already set up keeps every bait where it is, so a
 * change to a bait's `boatTray` would reach only a new box. Each move here is made once in a saved box (its key goes in
 * `movesApplied`), from wherever the bait is, so a move of his own afterwards stands.
 */
const HIS_MOVES = Object.freeze([
  // 12/19: "The jet diver is going into the bag it doesn't fit in the box".
  { key: 'diver_jet_20>plastics 2026-12-19', id: 'diver_jet_20', to: 'plastics' },
  // 12/20: the Truscend card is 4" (his photo of its back: "TRB10X, 4in (10cm)"), so its colours moved from the 4.6"
  // swimbait to the 4" in tackle-colors.js. They stay where the card is: each colour goes where it lived under the 4.6"
  // (on his box, the Garage plastics bag), not where the 4" rides. Old name first: "olive/gold" and "green back" were
  // my two reads of the one olive bait ("I only count 8 baits").
  { key: 'truscend 4.6>4 2026-12-20', colourFrom: 'swimbait_4in', colourTo: 'swimbait_4_0in', names: [
    ['pearl', 'pearl (Truscend)'], ['gold', 'gold'], ['olive/gold', 'olive, pepper flake'],
    ['green back', 'olive, pepper flake'], ['silver shad', 'silver shad'],
    ['pearl, orange tail', 'chartreuse/pearl, orange tail'], ['silver, orange belly', 'dark back, orange belly']] },
  // 12/24, of the nine he kept from the advent calendar: "i will add all of these ... to the striper box on the boat". Three
  // are single colours of baits that live elsewhere, so the colours go and his other lipless and spinners stay put. (The two
  // mudskippers are a bait of their own, with a `boatTray`; the four spoons go with his other small ones, next.)
  { key: 'calendar lipless>striper 2026-12-24', coloursOf: 'lipless_3in', to: 'striper', names: ['blue back/silver w/ black spots'] },
  { key: 'calendar spinners>striper 2026-12-24', coloursOf: 'inline_small', to: 'striper',
    names: ['green/yellow dotted, green tail, gold blade', 'chartreuse/orange beads, firetiger blade'] },
  // 12/25, of his five older small casting spoons: "they are in there along with the other small spoons from the advent
  // calendar I just put all of them in there"; and "The bone colored spook is in there too".
  { key: 'spoon_small_cast>striper 2026-12-25', id: 'spoon_small_cast', to: 'striper' },
  { key: 'tw_walker>striper2 2026-12-25', id: 'tw_walker', to: 'striper2' },
]);

/**
 * TRAYS HE ADDED AFTER HIS BOX WAS SET UP, that he had set up here instead of on the card (12/25: "take a pic and see if you
 * can do it for me"). Each is put in a saved box once, beside the tray it goes with and on the boat; one he then removes
 * stays gone (its key is in `movesApplied` with the moves').
 */
const HIS_TRAYS = Object.freeze([{ key: 'tray striper2 2026-12-25', id: 'striper2', after: 'striper' }]);

function addHisTrays(boat) {
  const done = new Set(boat.movesApplied || []);
  const todo = HIS_TRAYS.filter((h) => !done.has(h.key));
  if (!todo.length) return boat;
  let trays = boat.trays;
  let aboard = boat.aboard || [];
  for (const h of todo) {
    if (trays.some((t) => t.id === h.id)) continue;
    const at = trays.findIndex((t) => t.id === h.after) + 1 || trays.length;
    trays = [...trays.slice(0, at), { id: h.id, name: STARTER_TRAYS.find((s) => s.id === h.id).name, items: [] }, ...trays.slice(at)];
    aboard = [...aboard, h.id];
  }
  return { ...boat, trays, aboard, movesApplied: [...done, ...todo.map((h) => h.key)] };
}

function applyHisMoves(boat, inventory) {
  const done = new Set(boat.movesApplied || []);
  const have = new Set((inventory || []).filter((l) => l && l.id).map((l) => l.id));
  const placedAt = (id) => (boat.home || []).includes(id) || boat.trays.some((t) => (t.items || []).includes(id));
  const todo = HIS_MOVES.filter((m) => !done.has(m.key) && (m.colourFrom
    ? have.has(m.colourTo) : have.has(m.coloursOf || m.id) && boat.trays.some((t) => t.id === m.to)));
  if (!todo.length) return boat;
  for (const m of todo) {
    if (m.colourFrom) {
      // Only in a box that had the old bait placed; a new box files them by the 4"'s own place.
      if (!placedAt(m.colourFrom) || !placedAt(m.colourTo)) continue;
      const before = boat;
      for (const [was, now] of m.names) boat = moveColour(boat, m.colourTo, now, colourPlace(before, m.colourFrom, was));
      continue;
    }
    if (m.coloursOf) {
      if (placedAt(m.coloursOf)) for (const name of m.names) boat = moveColour(boat, m.coloursOf, name, m.to);
      continue;
    }
    if (placedAt(m.id)) boat = moveBait(boat, m.id, m.to);   // one not placed yet goes in by its `boatTray` (reconcileBoat)
  }
  return { ...boat, movesApplied: [...done, ...todo.map((m) => m.key)] };
}

/**
 * The starter tray a bait goes in: the one its entry names in `boatTray`, else the first whose types it matches, else
 * the last. `boatTray` is for a bait he said where it rides: of his mid-range crankbaits (12/19), "All of them will go
 * into the crank bait box that is loaded to the boat now", which is the deep tray, then "Deep diver trays (both)" ("Yes
 * that is the right one"). By type the medium runners among them would have gone to "Other boxes".
 */
function starterTrayIdOf(l) {
  const named = STARTER_TRAYS.find((t) => t.id === str(l && l.boatTray));
  if (named) return named.id;
  const kind = STARTER_TRAYS.find((t) => t.types.some((re) => re.test(String((l && l.type) || ''))));
  return kind ? kind.id : STARTER_TRAYS[STARTER_TRAYS.length - 1].id;
}

/** The trays the first time, every bait in his box in one of them (starterTrayIdOf()). */
export function starterTrays(inventory) {
  const trays = STARTER_TRAYS.map((t) => ({ id: t.id, name: t.name, items: [] }));
  for (const l of inventory || []) {
    if (!l || !l.id) continue;
    trays.find((t) => t.id === starterTrayIdOf(l)).items.push(l.id);
  }
  return trays;
}

/** A new record: the starter trays, all of them aboard, nothing said about the rods, nothing left at home. */
export function newBoat(inventory) {
  const trays = starterTrays(inventory);
  return { key: BOAT_KEY, id: BOAT_KEY, trays, aboard: trays.map((t) => t.id), home: [], rods: {}, colours: {}, savedAt: '' };
}

/**
 * A bait added to his box after the trays were set up goes into the starter tray for its kind (or the last tray), so it
 * is not quietly left at home; one he moved home stays there. Returns {boat, added}: a new record when any was placed.
 * A starter tray still under a name it shipped with takes its current name (renameShippedTrays()), and a bait he said
 * rides somewhere else goes there once (applyHisMoves()).
 */
export function reconcileBoat(boat, inventory) {
  if (!boat || !Array.isArray(boat.trays) || !boat.trays.length) return { boat, added: 0 };
  // His moves first: a colour that moved between baits is placed off its old bait's place, before pruneColours() drops
  // what the old bait no longer has.
  boat = pruneColours(applyHisMoves(addHisTrays(renameShippedTrays(boat)), inventory), inventory);
  const placed = new Set([...(boat.home || []), ...boat.trays.flatMap((t) => t.items || [])]);
  const missing = (inventory || []).filter((l) => l && l.id && !placed.has(l.id));
  if (!missing.length) return { boat, added: 0 };
  const trays = boat.trays.map((t) => ({ ...t, items: [...(t.items || [])] }));
  for (const l of missing) {
    const want = starterTrayIdOf(l);
    const tray = trays.find((t) => t.id === want) || trays[trays.length - 1];
    tray.items.push(l.id);
  }
  return { boat: { ...boat, trays }, added: missing.length };
}

/** A colour exception for a bait or a colour no longer in the box, or for a tray he removed, is dropped. */
function pruneColours(boat, inventory) {
  const ex = boat.colours || {};
  if (!Object.keys(ex).length) return boat;
  const byId = new Map((inventory || []).filter((l) => l && l.id).map((l) => [l.id, l]));
  const places = new Set(['home', ...boat.trays.map((t) => t.id)]);
  const out = {};
  let dropped = false;
  for (const [id, m] of Object.entries(ex)) {
    const l = byId.get(id);
    const names = new Set(((l && l.colors) || []).map((c) => c.name));
    for (const [name, to] of Object.entries(m || {})) {
      if (l && names.has(name) && places.has(to)) (out[id] = out[id] || {})[name] = to;
      else dropped = true;
    }
  }
  return dropped ? { ...boat, colours: out } : boat;
}

/**
 * Move one bait to a tray, or home ('home'). A new record. Its colours go with it, except one he put somewhere else
 * on its own; an exception that now says the same place as the bait is dropped.
 */
export function moveBait(boat, lureId, to) {
  const trays = boat.trays.map((t) => ({ ...t, items: (t.items || []).filter((x) => x !== lureId) }));
  const home = (boat.home || []).filter((x) => x !== lureId);
  if (to === 'home') home.push(lureId);
  else { const t = trays.find((x) => x.id === to); if (t) t.items.push(lureId); else home.push(lureId); }
  const moved = { ...boat, trays, home };
  const ex = { ...((boat.colours || {})[lureId] || {}) };
  if (!Object.keys(ex).length) return moved;
  const at = placeOf(moved, lureId);
  for (const [name, place] of Object.entries(ex)) if (place === at) delete ex[name];
  return withColours(moved, lureId, ex);
}

/** Where a bait lives: its tray's id, or 'home' (moved home, or in no tray). */
export function placeOf(boat, lureId) {
  const t = ((boat && boat.trays) || []).find((x) => (x.items || []).includes(lureId));
  return t ? t.id : 'home';
}

/** Where one colour of a bait lives: its own exception, or with its bait. */
export function colourPlace(boat, lureId, colourName) {
  const ex = ((boat && boat.colours) || {})[lureId] || {};
  return Object.prototype.hasOwnProperty.call(ex, colourName) ? ex[colourName] : placeOf(boat, lureId);
}

/** Move one colour of a bait to a tray, or home. Back to its bait's place clears the exception. A new record. */
export function moveColour(boat, lureId, colourName, to) {
  const ex = { ...((boat.colours || {})[lureId] || {}) };
  const places = new Set(['home', ...(boat.trays || []).map((t) => t.id)]);
  const where = places.has(to) ? to : 'home';
  if (where === placeOf(boat, lureId)) delete ex[colourName]; else ex[colourName] = where;
  return withColours(boat, lureId, ex);
}

function withColours(boat, lureId, ex) {
  const colours = { ...(boat.colours || {}) };
  if (Object.keys(ex).length) colours[lureId] = ex; else delete colours[lureId];
  return { ...boat, colours };
}

/** Whether he has said anything the plan should go by: a tray left at home, or a rod. */
export function boatSaid(boat) {
  if (!boat || !Array.isArray(boat.trays)) return false;
  const aboard = new Set(boat.aboard || []);
  const leftHome = boat.trays.some((t) => !aboard.has(t.id)) || (boat.home || []).length > 0
    || Object.values(boat.colours || {}).some((m) => Object.values(m || {}).some((to) => !aboard.has(to)));
  return leftHome || rodsSaid(boat).length > 0 || rodsEmpty(boat).keep.length > 0;
}

/** A rod he says is empty and stays that way today (12/2): its record is {lure: '', empty: ROD_KEEP_EMPTY}. */
export const ROD_KEEP_EMPTY = 'keep';

/**
 * The rods with nothing on them, once he has said anything about the rods: {free: [ids] (empty, free to rig), keep: [ids]
 * (empty and left that way)}. Both empty when he never has.
 */
export function rodsEmpty(boat, rodIds = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']) {
  const rods = (boat && boat.rods) || {};
  if (!Object.keys(rods).length) return { free: [], keep: [] };
  const bare = rodIds.filter((id) => !(rods[id] && str(rods[id].lure)));
  const kept = (id) => !!(rods[id] && rods[id].empty === ROD_KEEP_EMPTY);
  return { free: bare.filter((id) => !kept(id)), keep: bare.filter(kept) };
}

/** A bait as said on a rod: {lure, color}, or null. */
const baitOf = (b) => (b && str(b.lure) ? { lure: str(b.lure), color: str(b.color) } : null);

/**
 * The rods he set, in R1..R6 order: [{id, lure, color, behind?, trailers?}]. `behind` is the bait behind his diver,
 * spreader or inline weight; `trailers` an A-rig's {outside, middle}.
 */
export function rodsSaid(boat, rodIds = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']) {
  const rods = (boat && boat.rods) || {};
  return rodIds.filter((id) => rods[id] && str(rods[id].lure)).map((id) => {
    const r = rods[id];
    const out = { id, lure: str(r.lure), color: str(r.color) };
    const behind = baitOf(r.behind);
    if (behind) out.behind = behind;
    const t = r.trailers && typeof r.trailers === 'object' ? r.trailers : null;
    if (t && (baitOf(t.outside) || baitOf(t.middle))) out.trailers = { outside: baitOf(t.outside), middle: baitOf(t.middle) };
    return out;
  });
}

/**
 * A rod he set, as the planner reads a rod (tiedOnFrom()'s shape, tied-on.js): the bait is the lure. A bait behind his
 * diver is that bait with `diver: true`, on his spreader `spreader: true`, behind an inline weight `inlineWeightOz`, as a
 * plan rigs them (plan-prompt.js); `carrier` names what pulls it. One of those with nothing behind it yet is `carrier`
 * alone, no bait. An A-rig keeps its trailers.
 */
export function rodForPlan(r, rig = '') {
  const base = { id: r.id, rig: str(rig), role: 'troll' };
  const l = lureByName(r.lure);
  const kind = rigKind(l);
  if (!kind || kind === 'arig') {
    return { ...base, lure: r.lure, color: r.color, ...(kind === 'arig' && r.trailers ? { trailers: r.trailers } : {}) };
  }
  const carrier = l.name;
  if (!r.behind) return { ...base, lure: '', color: '', carrier };
  return { ...base, lure: r.behind.lure, color: r.behind.color, carrier,
           ...(kind === 'diver' ? { diver: true } : kind === 'spreader' ? { spreader: true }
             : kind === 'snap' ? { snapWeightOz: Number(l.weightOz) || 2 }
             : Number(l.weightOz) > 0 ? { inlineWeightOz: Number(l.weightOz) } : {}) };
}

/** The ids of the baits on the boat: in a tray aboard. */
export function aboardIds(boat) {
  const aboard = new Set((boat && boat.aboard) || []);
  const out = new Set();
  for (const t of (boat && boat.trays) || []) if (aboard.has(t.id)) for (const id of t.items || []) out.add(id);
  return out;
}

/**
 * The baits the plan may choose from: those in the trays aboard and those tied on. With nothing said (never set up, or
 * every tray aboard and no rods), the list as it came, so a plan is what it always was.
 */
export function aboardInventory(inventory, boat) {
  const list = inventory || [];
  if (!boat || !Array.isArray(boat.trays) || !boat.trays.length) return list;
  const aboard = new Set(boat.aboard || []);
  const ids = aboardIds(boat);
  const tiedColour = new Map();   // lure name (lower case) -> the colours he said are tied on it
  for (const r of rodsSaid(boat)) {
    // the bait behind a rig and an A-rig's trailers are tied on as much as the rod's own lure (12/27)
    const t = r.trailers || {};
    for (const b of [r, r.behind, t.outside, t.middle].filter((x) => x && x.lure)) {
      const k = b.lure.toLowerCase();
      if (!tiedColour.has(k)) tiedColour.set(k, new Set());
      if (b.color) tiedColour.get(k).add(b.color.toLowerCase());
    }
  }
  const out = [];
  for (const l of list) {
    if (!l) continue;
    const tied = tiedColour.get(String(l.name || '').toLowerCase());
    const colours = Array.isArray(l.colors) ? l.colors : [];
    const ex = (boat.colours || {})[l.id];
    if (!colours.length || !ex || !Object.keys(ex).length) {
      if (ids.has(l.id) || tied) out.push(l);
      continue;
    }
    // A BAIT WITH COLOURS LIVING APART: on the list with the colours aboard (and any tied on), or not at all.
    const keep = colours.filter((c) => aboard.has(colourPlace(boat, l.id, c.name))
      || (tied && tied.has(String(c.name).toLowerCase())));
    if (keep.length === colours.length) out.push(l);
    else if (keep.length || tied) out.push({ ...l, colors: keep });
  }
  // HIS A-RIG BUILT ON THE ROD (12/31): a head pair that is none of the four set rigs is in no tray, and is tied on.
  const listed = new Set(out.map((l) => String(l.name || '').toLowerCase()));
  for (const k of tiedColour.keys()) {
    const b = listed.has(k) ? null : lureByName(k);
    if (b && b.built) { out.push(b); listed.add(k); }
  }
  return out;
}

/**
 * What is tied on, in tiedOnFrom()'s shape (tied-on.js), from what he said: {name, savedAt, from: 'boat', rods, empty
 * ({free, keep}: rodsEmpty())}, or null when he has said nothing about the rods. `rig` is the rod's terminal (ROD_RIG in
 * plan-prompt.js).
 */
export function tiedOnFromBoat(boat, rig = {}) {
  const rods = rodsSaid(boat);
  const empty = rodsEmpty(boat);
  if (!rods.length && !empty.keep.length) return null;
  return {
    name: 'On the boat', savedAt: str(boat && boat.savedAt), from: 'boat',
    rods: rods.map((r) => rodForPlan(r, rig[r.id])),
    empty,
  };
}

/** "3 of 5 trays aboard · R1, R2 tied on" for the card's heading. */
export function boatSummary(boat) {
  if (!boat || !Array.isArray(boat.trays)) return 'not set up';
  const aboard = new Set(boat.aboard || []);
  const n = boat.trays.filter((t) => aboard.has(t.id)).length;
  const rods = rodsSaid(boat).map((r) => r.id);
  const kept = rodsEmpty(boat).keep;
  return `${n} of ${boat.trays.length} trays aboard${rods.length ? ` · ${rods.join(', ')} tied on` : ''}`
    + `${kept.length ? ` · ${kept.join(', ')} left empty` : ''}`;
}

/** How a plan reads the boat: by the trip's date (the default), or always one way. The card's choices. */
export const PLAN_FROM = Object.freeze([
  { id: 'date', label: 'By the date' },
  { id: 'ticked', label: 'Only the trays ticked' },
  { id: 'every', label: 'Every tray' },
]);

/** The device's own day, YYYY-MM-DD (not UTC: at 8 PM in South Carolina UTC is already tomorrow). */
export function localDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 'every' (every tray can go on the boat) or 'ticked' (only the trays ticked) for a plan dated `tripDate`. */
export function planReads(boat, tripDate, today = localDay()) {
  const how = (boat && boat.planFrom) || 'date';
  if (how === 'every' || how === 'ticked') return how;
  return String(tripDate || '') > String(today) ? 'every' : 'ticked';
}

/** The record with every tray aboard: what a night-before plan picks from. "At home" stays home. */
export function everyTrayAboard(boat) {
  if (!boat || !Array.isArray(boat.trays)) return boat;
  return { ...boat, aboard: boat.trays.map((t) => t.id) };
}

/**
 * What a night-before plan keeps, so its rigging list can say which boxes to load: the trays (name and baits), which
 * were ticked when it was made, and the colours living apart. Null when every tray was already ticked.
 */
export function boatSnapshot(boat) {
  if (!boat || !Array.isArray(boat.trays)) return null;
  const aboard = new Set(boat.aboard || []);
  if (boat.trays.every((t) => aboard.has(t.id))) return null;
  return { reads: 'every',
    trays: boat.trays.map((t) => ({ id: t.id, name: t.name, items: [...(t.items || [])] })),
    aboard: boat.trays.map((t) => t.id).filter((id) => aboard.has(id)),
    colours: JSON.parse(JSON.stringify(boat.colours || {})) };
}

/**
 * The tray a bait (and colour) lives in, when that tray was not ticked: {id, name}; null when it is on the boat already,
 * at home, or unknown. `snap` is boatSnapshot()'s.
 */
export function trayToLoad(snap, lureId, colour) {
  if (!snap || !Array.isArray(snap.trays) || !lureId) return null;
  const place = colour ? colourPlace(snap, lureId, colour) : placeOf(snap, lureId);
  if (place === 'home' || (snap.aboard || []).includes(place)) return null;
  const t = snap.trays.find((x) => x.id === place);
  return t ? { id: t.id, name: t.name } : null;
}
