import { diveChartOf } from '../js/data/dive-charts.js';
import { describe, it, expect } from './expect-shim.mjs';
import { TACKLE_INVENTORY, RIGGED_TROLLING_WEIGHT_OZ } from '../js/data/tackle-inventory.js';
import { LURE_KNOWLEDGE, LURE_COLORS, depthWindow, leadForDepth, canReachDepth,
         requiresInlineWeight, levelsOffFt, ratedDepthOf, TYPES_KEPT_WITHOUT_A_LURE } from '../js/data/lure-knowledge.js';
import { TYPE_LABELS } from '../js/modules/tackle-inventory-ui.js';
import { FISHING_STYLE } from '../js/data/fishing-style-profile.js';

/**
 * tackle parity — the tackle system's facts must agree across the files that
 * hold them. Same guard as lake-keys-parity.test.js, for the one data system
 * that never had one.
 *
 * These are NOT behaviour tests. A behaviour test asserts the code matches the
 * data — `getIdealSpeed('crankbait_sr')` returns 2.5 — and would pass happily
 * while 2.5 contradicts the other file that also claims to know. These assert
 * the data matches itself, which is the only way to see a coordination bug from
 * outside the module that has it.
 *
 * Every failure recorded here was found in a real audit on 2026-08-02, not
 * imagined.
 */

// THE INVENTORY HOLDS HARDWARE AS WELL AS BAITS, and only the baits have lure behaviour.
//
// Jigheads are in both lists: a jighead with a plastic on it IS a bait, so it keeps its
// LURE_KNOWLEDGE block, its colour and its label. An inline trolling weight is never fished --
// `trollable:false, castable:false` -- so a colour or a species score for one would be a fact
// about nothing. It is excluded by the SAME test the two bag builders use, not by name, so
// hardware added later is excluded automatically and a bait never can be.
const isBait = (l) => l.trollable || l.castable;
const baits = TACKLE_INVENTORY.filter(isBait);
const types = [...new Set(baits.map(l => l.type))];

describe('hardware is in the box but is not a bait', () => {
  it('every entry is either fishable or hardware, never neither by accident', () => {
    const hardware = TACKLE_INVENTORY.filter(l => !isBait(l));
    // 1/1/27: his 2 oz snap weight (tackle-inventory.js), hardware like the inline weights.
    expect(hardware.map(l => l.type).sort()).toEqual(['diver', 'snap_weight', 'spreader', 'trolling_weight',
                                                      'trolling_weight', 'trolling_weight']);
  });
});
const trollable = TACKLE_INVENTORY.filter(l => l.trollable);

// ── Debt ledgers ────────────────────────────────────────────────────────────
// Known disagreements, listed so they cannot get WORSE and so the list is
// visible rather than the failure being silent. Shrink these; never add.

// EMPTIED 2026-08-02. The inventory speed copy is deleted, so there is nothing
// to disagree with. Ryan's rule replaced it: speed is a hard limit only for lipped
// baits (3mph), and for everything else the binding constraint is lead length.
const KNOWN_SPEED_DRIFT = new Set([]);

// EMPTIED 2026-08-02 by the depth refactor: the inventory copy of
// presentationSignature is gone, so there is nothing left to disagree.
const KNOWN_SIGNATURE_DRIFT = new Set([]);

// EMPTIED 2026-08-02: LURE_DIVE_DEPTHS is deleted. Depth comes from the type.
const KNOWN_NO_DIVE_ENTRY = new Set([]);

describe('tackle inventory — internal integrity', () => {
  it('has no duplicate ids', () => {
    const ids = TACKLE_INVENTORY.map(l => l.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('every entry has an id, a name and a type', () => {
    for (const l of TACKLE_INVENTORY) {
      expect(l.id, JSON.stringify(l)).toBeTruthy();
      expect(l.name, l.id).toBeTruthy();
      expect(l.type, l.id).toBeTruthy();
    }
  });

  it('no two entries share a name (names are used as keys elsewhere)', () => {
    const names = TACKLE_INVENTORY.map(l => l.name);
    const dupes = names.filter((n, i) => names.indexOf(n) !== i);
    expect(dupes).toEqual([]);
  });
});

describe('tackle parity — every type resolves in all three tables', () => {
  // The 2026-08-02 audit found five types missing from TYPE_LABELS alone
  // (underspin, spoon_casting, jig_football, jig_finesse_ned, popping_cork),
  // which rendered a blank Type column in the panel with no error anywhere.

  it('every inventory type has a LURE_KNOWLEDGE block', () => {
    expect(types.filter(t => !LURE_KNOWLEDGE[t])).toEqual([]);
  });

  it('every inventory type has a LURE_COLORS entry', () => {
    expect(types.filter(t => !LURE_COLORS[t])).toEqual([]);
  });

  it('every inventory type has a TYPE_LABELS entry', () => {
    expect(types.filter(t => !TYPE_LABELS[t])).toEqual([]);
  });

  it('every LURE_KNOWLEDGE type is owned by at least one lure', () => {
    // Catches the reverse mistake: a type added to knowledge and then never
    // used, which looks like coverage but is dead weight.
    // EXCEPT TWO ON PURPOSE (11/22): the vertical jig and the 20-25 ft crank band. The list and the reasons live beside
    // LURE_KNOWLEDGE, so this and check-tackle-parity.mjs read one list.
    const orphans = Object.keys(LURE_KNOWLEDGE)
      .filter(t => !types.includes(t) && !TYPES_KEPT_WITHOUT_A_LURE.includes(t));
    expect(orphans).toEqual([]);
  });

  it('every LURE_COLORS clarity map has all three keys', () => {
    for (const [t, m] of Object.entries(LURE_COLORS)) {
      expect(Object.keys(m).sort(), t).toEqual(['clear', 'muddy', 'stained']);
    }
  });
});

describe('speed model — hard limits only where physics breaks', () => {
  it('no inventory entry carries a troll speed any more', () => {
    const stragglers = TACKLE_INVENTORY.filter(l => 'trollSpeedMin' in l || 'trollSpeedMax' in l);
    expect(stragglers.map(l => l.id)).toEqual([]);
  });

  it('every type declares whether its speed limit is hard', () => {
    for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) {
      expect(typeof k.speedIsHardLimit, t).toBe('boolean');
    }
  });

  // Ryan, 2026-11-06: "anything 3.5 and higher is where i have seen the most issues with the crankbaits... i routinely
  // troll above 2.5 and have never had an issue". It was 3.0 here, unsourced.
  it('no lipped bait is allowed at 3.5mph or more — that is where he has seen them blow out', () => {
    for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) {
      if (k.depthMode !== 'rated') continue;
      expect(k.speed.max, t).toBeLessThan(3.5);
      expect(k.speedIsHardLimit, t).toBe(true);
    }
  });

  it('lead-controlled baits do NOT impose a hard speed limit', () => {
    for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) {
      if (k.depthMode !== 'lead' || !k.speed) continue;
      expect(k.speedIsHardLimit, t).toBe(false);
    }
  });

  it('speed windows are internally sane (min <= ideal <= max)', () => {
    for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) {
      if (!k.speed) continue;                 // cast-only types are never trolled
      expect(k.speed.min, t).toBeLessThanOrEqual(k.speed.ideal);
      expect(k.speed.ideal, t).toBeLessThanOrEqual(k.speed.max);
    }
  });

  it('canReachDepth reports lead as the binding constraint, not speed', () => {
    const bucktail = TACKLE_INVENTORY.find(l => l.id === 'bucktail_1oz');
    const fast = canReachDepth(bucktail, 20, 2.8, { maxLeadFt: 120 });
    expect(fast.limitedBy, 'a bucktail is never speed-limited').not.toBe('speed');
    const tooDeep = canReachDepth(bucktail, 40, 1.8, { maxLeadFt: 120 });
    expect(tooDeep.ok).toBe(false);
    expect(tooDeep.limitedBy).toBe('lead');

    const sr = TACKLE_INVENTORY.find(l => l.id === 'cb_sr');
    expect(canReachDepth(sr, 4, 3.5, { maxLeadFt: 120 }).limitedBy).toBe('speed');
    expect(canReachDepth(sr, 4, 3.0, { maxLeadFt: 120 }).ok, 'his 3 mph run').toBe(true);
    expect(canReachDepth(sr, 20, 2.0, { maxLeadFt: 120 }).limitedBy).toBe('rating');
    expect(canReachDepth(sr, 4, 2.5, { maxLeadFt: 120 }).ok).toBe(true);
  });
});

describe('depth model — one source, four modes', () => {
  // Depth used to live in tackle-inventory.js, lure-knowledge.js AND
  // spread-builder.js's LURE_DIVE_DEPTHS (keyed by display name, so a rename
  // silently orphaned it — which happened). Now it lives once, on the type.

  it('no inventory entry carries a dive depth any more', () => {
    const stragglers = TACKLE_INVENTORY.filter(l => 'diveDepthMin' in l || 'diveDepthMax' in l);
    expect(stragglers.map(l => l.id)).toEqual([]);
  });

  it('no inventory entry carries a presentationSignature any more', () => {
    const stragglers = TACKLE_INVENTORY.filter(l => 'presentationSignature' in l);
    expect(stragglers.map(l => l.id)).toEqual([]);
  });

  // 'none' is the fourth, added 2026-08-30. A cast-only soft plastic has no trolling depth at
  // all -- it planes at 2 mph -- and `depthMode: 'lead'` had it answering "80 ft of lead runs to
  // 15 ft" for a Fluke. Ryan: "and if it is weightless you think a fluke at 2mph is even going to
  // sink?" A band and a lead ratio are both meaningless for it, so it carries neither.
  it('every type declares a depthMode, and only rated/surface carry a band', () => {
    for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) {
      expect(['rated', 'lead', 'surface', 'none'], t).toContain(k.depthMode);
      if (k.depthMode === 'lead' || k.depthMode === 'none') expect(k.ratedDepth, t).toBeNull();
      else expect(k.ratedDepth, t).toBeTruthy();
    }
  });

  // A SINKING BAIT GOES BY THE SINKER CURVE (Troll Master's bucktail on his line, 2026-12-27), so it carries no ratio
  // that could be mistaken for its depth; a rated bait keeps the one its lead is read from.
  it('a sinking bait carries no leadRatio (the sinker curve sets it); a rated bait has one', () => {
    for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) {
      if (k.depthMode === 'surface') continue;
      if (k.depthMode === 'none') { expect(k.leadRatio, t).toBeNull(); continue; }
      if (k.depthMode === 'lead') { expect(k.leadRatio, t).toBeUndefined(); continue; }
      expect(k.leadRatio, t).toBeDefined();
    }
  });

  // THE EXCEPTION LIST IS EMPTY, AND IT WAS EMPTIED THE RIGHT WAY.
  //
  // For a few hours on 2026-09-14 this held `cast_fluke`: Ryan had ruled it trollable ("rig it up
  // with either a belly weight or a jighead and now it does troll") while its type was `cast_only`,
  // depthMode 'none', shared with three baits he ruled the other way. The fix was not to widen the
  // invariant -- it was to file the fluke where its behaviour lives, `swimbait_paddle`, whose whole
  // meaning is "soft plastic, the head IS the weight". The list stays here, empty, because an
  // invariant with a documented escape hatch is how the next one gets waved through.
  const TROLLS_BUT_CANNOT_BE_PLACED = new Set([]);

  it('a mode-none type is never trollable in the inventory', () => {
    // The two must agree or one of them is lying about the same bait.
    for (const l of TACKLE_INVENTORY) {
      if (LURE_KNOWLEDGE[l.type]?.depthMode !== 'none') continue;
      expect(l.trollable, l.id).toBe(TROLLS_BUT_CANNOT_BE_PLACED.has(l.id));
    }
  });

  it('and the exception list is EMPTY, so nothing is riding on a waiver', () => {
    expect([...TROLLS_BUT_CANNOT_BE_PLACED]).toEqual([]);
  });

  it('leadForDepth is monotonic in depth and never negative', () => {
    for (const l of trollable) {
      let prev = -1;
      for (const d of [2, 5, 10, 15, 20, 30, 40]) {
        const lead = leadForDepth(l, d, 1.8);
        expect(lead, `${l.id} @${d}ft`).toBeGreaterThanOrEqual(0);
        if (LURE_KNOWLEDGE[l.type].depthMode !== 'surface') {
          expect(lead, `${l.id} @${d}ft`).toBeGreaterThanOrEqual(prev);
        }
        prev = lead;
      }
    }
  });

  it('rated baits report their printed band regardless of lead', () => {
    for (const l of trollable) {
      const k = LURE_KNOWLEDGE[l.type];
      if (k.depthMode !== 'rated' || diveChartOf(l)) continue;   // a crank with a dive chart runs by its line (12/31)
      const a = depthWindow(l, { speedMph: 1.4, leadFt: 20 });
      const b = depthWindow(l, { speedMph: 2.6, leadFt: 200 });
      expect(a, l.id).toEqual(b);
      // the bait's own box when it has one (a named crank, 2026-11-22), its type's band when it does not
      expect(a.min, l.id).toBe(ratedDepthOf(l).min);
    }
  });

  it('a rated bait is never leaded past its bill', () => {
    for (const l of trollable) {
      const k = LURE_KNOWLEDGE[l.type];
      if (k.depthMode !== 'rated' || diveChartOf(l)) continue;   // a charted crank: never past its chart's end (dive-charts)
      const atMax  = leadForDepth(l, ratedDepthOf(l).max, 1.8);
      const absurd = leadForDepth(l, 60, 1.8);
      expect(absurd, `${l.id} asked for 60ft`).toBe(atMax);
    }
  });

  it('lead-controlled baits round-trip depth -> lead -> depth', () => {
    for (const bought of trollable) {
      if (LURE_KNOWLEDGE[bought.type].depthMode !== 'lead') continue;
      // A BAIT THAT ONLY FISHES BEHIND A WEIGHT IS RUN WITH ONE HERE, not skipped. Skipping it
      // would drop the flutter spoon out of the only round-trip check in the suite; running it
      // bare asks a planing bait for a depth, which since 2026-09-14 correctly answers `null`.
      const l = requiresInlineWeight(bought.type)
        ? { ...bought, inlineWeightOz: RIGGED_TROLLING_WEIGHT_OZ } : bought;
      // A BAIT THAT LEVELS OFF (the lipless, 11/9) round-trips up to its ceiling at this speed; asked for more, it is there.
      const ceil = levelsOffFt(l, 1.8);
      for (const d of [8, 15, 25, 35]) {
        const lead = leadForDepth(l, d, 1.8);
        const back = depthWindow(l, { speedMph: 1.8, leadFt: lead });
        const want = ceil != null ? Math.min(d, Math.floor(ceil)) : d;
        expect(back.min, `${l.id} @${d}ft -> ${lead}ft lead`).toBeLessThanOrEqual(want);
        expect(back.max, `${l.id} @${d}ft -> ${lead}ft lead`).toBeGreaterThanOrEqual(want);
        if (ceil != null) expect(back.max, `${l.id} never past ${ceil}`).toBeLessThanOrEqual(Math.round(ceil));
      }
    }
  });
});

describe('gear profile — the checklist must not assert equipment that is not owned', () => {
  // safety-checklist.js used to hardcode a drift sock, an anchor trolley, a 30ft
  // rope, a re-entry ladder and a dry suit. Ryan owns none of those. It now
  // reads FISHING_STYLE.gear; these assert the keys it reads exist.
  const REQUIRED = [
    'stakeoutPoleFt', 'anchorRopeFt', 'maxStationaryDepthFt', 'driftSock',
    'sternLight360', 'headlamp', 'whistle', 'pfd',
    'drySuit', 'wadersWithBelt', 'selfRescueLadder', 'spareClothes',
  ];

  it('FISHING_STYLE.gear exists and has every key the checklist reads', () => {
    expect(FISHING_STYLE.gear).toBeTruthy();
    expect(REQUIRED.filter(k => !(k in FISHING_STYLE.gear))).toEqual([]);
  });

  it('stationary depth is consistent with the rope and pole actually owned', () => {
    const g = FISHING_STYLE.gear;
    expect(g.maxStationaryDepthFt).toBeLessThanOrEqual(g.anchorRopeFt);
    expect(g.stakeoutPoleFt).toBeLessThan(g.maxStationaryDepthFt);
  });
});
