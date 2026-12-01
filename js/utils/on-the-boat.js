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
 *     suggested. A rod left empty says nothing.
 *
 * Nothing set up (never opened) is the whole box and the saved plan's rods, as before. Pure: no DOM, no database.
 */

export const BOAT_KEY = 'on_the_boat';
export const BOAT_SYNC_TYPE = 'boat';

/** How the starter trays are filled, by the box's own lure types. Mine, from his description; he moves what is wrong. */
export const STARTER_TRAYS = Object.freeze([
  { id: 'deep', name: 'Deep diver trays (both)', types: [/^crankbait_dd/] },
  { id: 'striper', name: 'Striper box',   // his: "the spoons, jigs, bucktails, jig heads weights and spreader rigs"
    types: [/^flutter_spoon$/, /^spoon_casting$/, /^bucktail$/, /^jighead$/, /^trolling_weight$/, /^spreader$/] },
  { id: 'arig', name: 'A-rig boxes', types: [/^umbrella_rig$/] },
  { id: 'plastics', name: 'Soft plastics bag', types: [/^swimbait_paddle$/, /^cast_only$/] },
  { id: 'other', name: 'Other boxes', types: [/./] },
]);

const str = (v) => (v == null ? '' : String(v).trim());

/** The trays the first time, every bait in his box in one of them (the first whose types it matches). */
export function starterTrays(inventory) {
  const trays = STARTER_TRAYS.map((t) => ({ id: t.id, name: t.name, items: [] }));
  for (const l of inventory || []) {
    if (!l || !l.id) continue;
    const i = STARTER_TRAYS.findIndex((t) => t.types.some((re) => re.test(String(l.type || ''))));
    trays[i < 0 ? trays.length - 1 : i].items.push(l.id);
  }
  return trays;
}

/** A new record: the starter trays, all of them aboard, nothing said about the rods, nothing left at home. */
export function newBoat(inventory) {
  const trays = starterTrays(inventory);
  return { key: BOAT_KEY, id: BOAT_KEY, trays, aboard: trays.map((t) => t.id), home: [], rods: {}, savedAt: '' };
}

/**
 * A bait added to his box after the trays were set up goes into the starter tray for its kind (or the last tray), so it
 * is not quietly left at home; one he moved home stays there. Returns {boat, added}: a new record when any was placed.
 */
export function reconcileBoat(boat, inventory) {
  if (!boat || !Array.isArray(boat.trays) || !boat.trays.length) return { boat, added: 0 };
  const placed = new Set([...(boat.home || []), ...boat.trays.flatMap((t) => t.items || [])]);
  const missing = (inventory || []).filter((l) => l && l.id && !placed.has(l.id));
  if (!missing.length) return { boat, added: 0 };
  const trays = boat.trays.map((t) => ({ ...t, items: [...(t.items || [])] }));
  for (const l of missing) {
    const kind = STARTER_TRAYS.find((t) => t.types.some((re) => re.test(String(l.type || ''))));
    const tray = (kind && trays.find((t) => t.id === kind.id)) || trays[trays.length - 1];
    tray.items.push(l.id);
  }
  return { boat: { ...boat, trays }, added: missing.length };
}

/** Move one bait to a tray, or home ('home'). A new record. */
export function moveBait(boat, lureId, to) {
  const trays = boat.trays.map((t) => ({ ...t, items: (t.items || []).filter((x) => x !== lureId) }));
  const home = (boat.home || []).filter((x) => x !== lureId);
  if (to === 'home') home.push(lureId);
  else { const t = trays.find((x) => x.id === to); if (t) t.items.push(lureId); else home.push(lureId); }
  return { ...boat, trays, home };
}

/** Whether he has said anything the plan should go by: a tray left at home, or a rod. */
export function boatSaid(boat) {
  if (!boat || !Array.isArray(boat.trays)) return false;
  const aboard = new Set(boat.aboard || []);
  const leftHome = boat.trays.some((t) => !aboard.has(t.id));
  return leftHome || rodsSaid(boat).length > 0;
}

/** The rods he set, in R1..R6 order: [{id, lure, color}]. */
export function rodsSaid(boat, rodIds = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']) {
  const rods = (boat && boat.rods) || {};
  return rodIds.filter((id) => rods[id] && str(rods[id].lure))
    .map((id) => ({ id, lure: str(rods[id].lure), color: str(rods[id].color) }));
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
  const ids = aboardIds(boat);
  const tied = new Set(rodsSaid(boat).map((r) => r.lure.toLowerCase()));
  return list.filter((l) => l && (ids.has(l.id) || tied.has(String(l.name || '').toLowerCase())));
}

/**
 * What is tied on, in tiedOnFrom()'s shape (tied-on.js), from what he said: {name, savedAt, from: 'boat', rods}, or
 * null when he set no rod. `rig` is the rod's terminal (ROD_RIG in plan-prompt.js).
 */
export function tiedOnFromBoat(boat, rig = {}) {
  const rods = rodsSaid(boat);
  if (!rods.length) return null;
  return {
    name: 'On the boat', savedAt: str(boat && boat.savedAt), from: 'boat',
    rods: rods.map((r) => ({ id: r.id, rig: str(rig[r.id]), role: 'troll', lure: r.lure, color: r.color })),
  };
}

/** "3 of 5 trays aboard · R1, R2 tied on" for the card's heading. */
export function boatSummary(boat) {
  if (!boat || !Array.isArray(boat.trays)) return 'not set up';
  const aboard = new Set(boat.aboard || []);
  const n = boat.trays.filter((t) => aboard.has(t.id)).length;
  const rods = rodsSaid(boat).map((r) => r.id);
  return `${n} of ${boat.trays.length} trays aboard${rods.length ? ` · ${rods.join(', ')} tied on` : ''}`;
}
