/**
 * fishing-style-profile.js — Ryan's actual gear, platform, and technique
 * constraints, in one place so recommendation logic (species-intel.js,
 * smart-plan.js) can check against it instead of assuming.
 *
 * Companion to gear-autopilot.js (which stores the live motor/sonar
 * profile in IndexedDB) — this file is the static "how I actually fish"
 * profile: watercraft, rod count, technique preference, and live bait
 * reality, confirmed directly 2026-07-03.
 */

// The braid on his reels since his order of 2/15/2026 (his screenshot 12/27), so the line his own readings on the water
// were made on (the 11/2 A-rig in lure-knowledge.js). Its thickness is an estimate: see rigging.mainLine below.
export const DASEE_X8_30 = Object.freeze({ name: '30 lb DASEE X8 braid', mm: 0.26 });
// The braid on his reels since 12/29 (his: "im running the plan now before i retie lures on after making the line
// change"). His spool's own label (his photo 12/29): RUNCL Seaniffer X8, Multicolor, 30 LB 13.6 KG, 1093 yds / 1000 m,
// "Dia.010"/.26mm". Multicolor, about 10 m a colour; his first colour by hand, about 30 ft. Line out stays his guess.
export const RUNCL_X8_30 = Object.freeze({ name: '30 lb RUNCL Seaniffer X8 braid', mm: 0.26 });

export const FISHING_STYLE = {
  watercraft: {
    make: 'Native Watercraft',
    model: 'Slayer Propel Max 12.5',
    drive: 'Propel Pedal Drive + NK180 trolling motor (bow-mounted)',
    maxRodsInWater: 2,
    hasBuiltInLivewell: false, // bow hatch is a bucket for gear/battery, not a livewell
  },

  // Trolling-first angler. Will fish topwater (cast or trolled with a
  // popping cork) when that's what's working, but the default/preferred
  // mode is trolling. No lead-core/line-counter reels — spinning only.
  // Confirmed by Ryan 2026-08-02. Written down because safety-checklist.js was
  // asserting equipment he does not own -- a checklist that says "verify your drift
  // sock" to someone without one trains you to skim, and the lines you cannot afford
  // to skim are the PFD and the float plan.
  gear: {
    // Holding position
    stakeoutPoleFt: 8,        // realistically holds to ~6ft of water
    anchors: 'fore-and-aft',  // TWO anchors: can hold a HEADING, not just a position
    anchorRopeFt: 15,         // stationary only in single digits
    maxStationaryDepthFt: 10, // deeper than this there is no stopping, only drift or power
    driftSock: false,         // CANNOT slow a drift -- wind alone sets drift speed
    anchorTrolley: false,
    spotLock: false,          // NK180 has no spot lock; pedalling holds poorly

    // Visibility and signalling -- owned
    sternLight360: true,
    headlamp: true,
    whistle: true,
    pfd: true,

    // Cold water and self-rescue -- NOT owned
    drySuit: false,
    wadersWithBelt: false,
    selfRescueLadder: false,
    spareClothes: 'at_vehicle',   // in the truck, not in a stern dry bag
  },

  // Ryan, 2026-08-02: "i would set a hard line out limit before i set a hard
  // speed limit." For everything except a lipped bait, speed is not the
  // constraint -- lead is, and lead belongs to the boat, not to the lure.
  //
  // 120ft CONFIRMED by Ryan, and the reason is the constraint, not the number:
  // "i dont think i would want much more than that dragging behind me with 2
  // lines out." It is a two-rod kayak handling limit -- turning radius, tangles,
  // and what you can physically clear single-handed -- NOT a depth capability.
  // A bigger boat with rod holders and a mate would carry a different number.
  // (maxRodsInWater lives in watercraft above; it is not repeated here.)
  rigging: {
    maxLeadFt: 120,
    line: '30lb 8-strand braid + 20lb fluoro leader',
    // THE BRAID THE DEPTHS ARE WORKED FOR (lure-knowledge.js, the sinker curve): its name and thickness. On his reels:
    // DASEE Jaw-Lock Warrior X8 30 lb, Dark Green (his order of 2/15/2026, his screenshot 12/27: "this is what is on
    // there now"). His Troll Master runs were on PowerPro 30 lb (0.28 mm) and 20 lb (0.23), the braid that app has: "im
    // not actually on powerpro line... it was just what the app had to use for braid". DASEE publishes no diameter (none in
    // the listing's photos, his look 12/27); an answer he looked up (not his words, not a maker's chart) puts generic 30 lb
    // Chinese PE braid at 0.26 mm, and RUNCL's own chart has its 30 lb 8-strand at 0.26 (PE #2). So 0.26, an estimate --
    // the spool's sticker, if it has a PE # or a DIA, beats it. DASEE_X8_30 stays as it is -- his own readings were made
    // on it. Since 12/29 his reels carry the RUNCL Seaniffer X8 30 lb, 0.26 mm on its own label, so the depths are the
    // same as on the DASEE estimate; only the name the plan says changes.
    mainLine: RUNCL_X8_30,
    // Where the lures are: "they are however much line i have out minus about 5 feet... the 5 ft is how far
    // forward on the kayak the rods sit" (12/26). So a lure is (lead - 5) ft behind the boat.
    rodsForwardFt: 5,
  },

  primaryMethod: 'trolling',
  spinningOnly: true, // no lead-core trolling, no conventional/casting reels

  // Live bait reality, confirmed 2026-07-03:
  // - Freshwater (herring, shad, menhaden): NOT assumed available by
  //   default. No livewell on this kayak, herring/shad are fragile even
  //   with a portable aerated tank, and cast-netting for them from the
  //   kayak near where they're needed is not a safe plan. Only treat as
  //   available if explicitly toggled on for a specific trip (e.g. bait
  //   bought same-day from a shop that already has it in a tank).
  // - Saltwater (mullet, shrimp): assumed available by default — hardy
  //   enough for a standard bait bucket, and easily had: bought at most
  //   coastal bait shops, or cast-netted from the beach. Ryan, 2026-09-25:
  //   "saltwater alot of times i will cast a net from the beach and get
  //   finger mullet". The netting is from the beach, not the kayak.
  liveBait: {
    freshwater: false,
    saltwater: true,
  },
};

/**
 * True if a raw lure/technique string represents a live-bait presentation.
 * Mirrors the keyword set already used for static-technique classification
 * in smart-plan.js.
 */
export function isLiveBaitTechnique(rawLureName) {
  if (!rawLureName) return false;
  const s = rawLureName.toLowerCase();
  return s.includes('live') || s.includes('free-line') || s.includes('freeline')
    || s.includes('free line') || s.includes('downline') || s.includes('down-line')
    || s.includes('down line') || s.includes('cut bait');
}

/**
 * Heuristic: is a live-bait raw lure name a saltwater species (mullet,
 * shrimp, menhaden-in-saltwater-context) vs freshwater (herring, shad)?
 * species-intel.js is currently 100% SC freshwater lake content, so this
 * mostly matters once saltwater species/locations get added — kept simple
 * and named-species-based rather than trying to infer from context.
 */
const SALTWATER_BAIT_KEYWORDS = ['mullet', 'shrimp'];
export function isSaltwaterBait(rawLureName) {
  if (!rawLureName) return false;
  const s = rawLureName.toLowerCase();
  return SALTWATER_BAIT_KEYWORDS.some(k => s.includes(k));
}

/**
 * Should this live-bait lure be treated as actually available right now,
 * given the confirmed profile above? Non-live-bait lures always pass
 * through (this function is only meaningful for live-bait entries).
 */
export function isLiveBaitAvailable(rawLureName) {
  if (!isLiveBaitTechnique(rawLureName)) return true; // not live bait, n/a
  return isSaltwaterBait(rawLureName)
    ? FISHING_STYLE.liveBait.saltwater
    : FISHING_STYLE.liveBait.freshwater;
}

/**
 * Can the boat actually hold station at this depth?
 * 8ft pole -> ~6ft of water. 15ft of rope -> single digits, less in wind.
 * Anything deeper is a drift or a trolling pass, never a "stop".
 */
export function canHoldStation(depthFt) {
  const g = FISHING_STYLE.gear;
  if (depthFt <= g.stakeoutPoleFt - 2) return { ok: true, method: 'stakeout pole' };
  if (depthFt <= g.maxStationaryDepthFt) return { ok: true, method: 'fore-and-aft anchors (can set heading)' };
  return { ok: false, method: null, reason: `no way to hold in ${depthFt}ft — drift or troll` };
}
