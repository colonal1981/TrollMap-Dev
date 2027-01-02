/**
 * lure-knowledge.js — Lure behavior profiles and scoring engine.
 *
 * Strict boundaries:
 *   ✅ Physical depth limits (hard filter — what the lure can actually reach)
 *   ✅ Tactical depth suitability (scored — what depth is ideal for this lure)
 *   ✅ Species effectiveness scores
 *   ✅ Seasonal effectiveness scores
 *   ✅ Clarity effectiveness scores
 *   ✅ Speed range and ideal
 *   ✅ Preferred structure types
 *   ✅ Color recommendations
 *   ✅ Jighead selection logic
 *   ❌ No species behavioral strategy
 *   ❌ No route logic
 *   ❌ No planner orchestration
 *   ❌ No inventory management
 */

// ONE COPY OF HOW A WEIGHT IS WRITTEN. oz.js is a pure leaf with no imports of its own, so this
// adds no cycle, and its own header already says it exists for "jigheads, sinkers and rig
// weights" — the inline trolling weight is the third of those three finally having a reader.
import { ozLabel } from '../utils/oz.js';
import { FISHING_STYLE, DASEE_X8_30, RUNCL_X8_30 } from './fishing-style-profile.js';
import { lightKindsIn } from '../utils/light-state.js';
import { diveChartOf, chartDepths, chartDeepest, chartLeadFt, hasSnapChart, snapDepths, snapLeadFt, snapAfterColours,
  snapMostColours, SNAP_AT_COLOURS } from './dive-charts.js';

// HOW FAST A CRANKBAIT MAY GO BEFORE IT BLOWS OUT, IN HIS WORDS, NOT THE BOX'S. Ryan, 2026-11-06: "anything 3.5
// and higher is where i have seen the most issues with the crankbaits... i routinely troll above 2.5 and have never had
// an issue", and of a run at about 3 mph with two deep divers out: "3mph is slow enough that the crankbaits won't blow
// out". The ceilings these carried (DD1 2.8, DD2 2.6, DD3 2.4, DD4 2.0, the shallow ones 3.0) came with the first
// upload, unsourced. Every crankbait now tops out under his 3.5. The floors and the ideal speeds are unchanged.
export const CRANK_MAX_MPH = 3.4;

export const LURE_KNOWLEDGE = {

  // ── Crankbaits — PHYSICAL depth limits apply ──────────────────────────────

  crankbait_squarebill: {
    label: 'Squarebill Crankbait',
    depthMode: 'rated',
    ratedDepth: { min: 2, max: 5 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:1.8, ideal:2.4, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Deflects off wood and rock — slow roll over shallow cover',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'upper' }
  },

  crankbait_sr: {
    label: 'SR Crankbait (Shallow Runner)',
    depthMode: 'rated',
    ratedDepth: { min:3, max:5 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:2.0, ideal:2.5, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Shallow flat runner — points and creek mouths at dawn',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'upper' }
  },

  crankbait_mr: {
    label: 'MR Crankbait (Medium Runner)',
    depthMode: 'rated',
    ratedDepth: { min:6, max:12 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:1.8, ideal:2.4, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Mid-range ledge runner — secondary points and hump tops',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'middle' }
  },

  crankbait_dd1: {
    label: 'Deep Diver (14-18ft)',
    depthMode: 'rated',
    ratedDepth: { min:14, max:18 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:1.6, ideal:2.2, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Primary ledge crankbait — run on channel swing drop-offs',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'lower' }
  },

  crankbait_dd2: {
    label: 'Deep Diver (16-20ft)',
    depthMode: 'rated',
    ratedDepth: { min:16, max:20 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:1.5, ideal:2.0, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Deep ledge and thermocline zone — summer striper primary',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'lower' }
  },

  crankbait_dd3: {
    label: 'Deep Diver (20-25ft)',
    depthMode: 'rated',
    ratedDepth: { min:20, max:25 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:1.4, ideal:1.8, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Deep channel and hump edges — thermocline bottom in peak summer',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'lower' }
  },

  crankbait_dd4: {
    label: 'Deep Diver (25ft+)',
    depthMode: 'rated',
    ratedDepth: { min:25, max:35 },
    leadRatio: { byDepthFt: [[12, 3.0], [20, 3.8], [null, 5.2]] },
    speedAffectsLead: false,
    speed:     { min:1.3, ideal:1.6, max:CRANK_MAX_MPH },
    speedIsHardLimit: true,
    technique: 'Deepest available — dam face and thermocline bottom in peak summer',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'lower' }
  },

  // ── Variable-depth lures — NO physical depth limit, tactical scoring only ─

  lipless: {
    label: 'Lipless Crankbait',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    // IT LEVELS OFF. Line out takes a light lipless down only so far, then it rides there: more line buys nothing.
    // Ryan, 11/8, of the plan's 3" at 10-15 ft on 60 ft at 2 mph: "I could let all of my line out on my real and that
    // lipless is never going to hit bottom at 2mph lol unless i run pretty dang shallow", and "i will treat the
    // lipless as a shallow bait". The one figure found: "Trolling charts show that a 1/2 oz Trap runs about 6 ft on the
    // cast, and between 7' to 11' on the troll depending on line diameter (deeper with lighter line)" (BassResource
    // forum, "Rattle Trap questions", read 2026-11-09), in line with walleyecentral's 6-8 ft for a 1/2 oz, a guess
    // there. So 11 ft for 1/2 oz, the deep end. Other weights by this file's own WEIGHT_EXPONENT,
    // which is MINE and unmeasured for a lipless (levelsOffFt(), which also moves it with the speed): about 8 ft for 1/4 oz, 13 for 3/4, 16 for his 1 1/4 oz Super Pogy.
    levelsOff: { ft: 11, refOz: 0.5 },
    speed:     { min:1.6, ideal:2.2, max:3.0 },
    speedIsHardLimit: false,
    technique: 'Vibration/rattle — depth by lead and speed up to where it levels off — excellent cold/stained water',
    presentationSignature: { noise:'high_vibe', flash:'medium', profile:'baitfish', water_column:'middle' }
  },

  blade_vibe: {
    label: 'Blade Vibe Bait',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.4, ideal:1.8, max:2.4 },
    speedIsHardLimit: false,
    technique: 'Maximum vibration — stained/cold water — variable depth by lead',
    presentationSignature: { noise:'high_vibe', flash:'medium', profile:'baitfish', water_column:'middle' }
  },

  umbrella_rig: {
    label: 'A-Rig / Umbrella Rig',
    depthMode: 'lead',
    ratedDepth: null,
    // HIS RIG, MEASURED ONCE. 2026-11-02, lower Marion: the A-rig with five 3/8 oz heads (the
    // 1.6 oz frame + 1.875 oz = 3.475 oz) on about 100 ft of line hit bottom in about 28 ft once
    // he slowed to about 1.4 mph, and stayed off the same 28 ft bottom at about 2.0 mph. Ryan:
    // "so i snagged in 30 feet of water monday with an a-rig with about 100 ft of line out going
    // 1.5 mph... and i only snagged once i got that slow". His sonar has the stop at 3:35:20 PM
    // over 27.6 ft, after six minutes at 1.3-1.6 mph over 27.6-28.3 ft.
    // SINCE 2026-12-27 IT RUNS ON THE SINKER CURVE (Troll Master's bucktail on his line, below
    // the table), as the bucktail of whatever weight puts that rig at 28 ft on 100 ft at 1.4 mph:
    // about 0.55 of its own weight, five baits of drag against a bucktail's one. Every other rig
    // and speed follows from that. 11/2 agrees at 2.0 mph (about 18.6 ft on 100 ft, above the
    // bottom he did not snag), and so does 12/26: the 1/2 oz-head rig at 2.0 mph runs about 22 ft
    // on 120 ft, and it touched a 21.5 ft hump (his "A rig just tapped bottom in 21 ft water";
    // not taken as a reading, the line out being "A cast behind me and 15 2 ft pulls").
    // Troll Master's free version has no umbrella rig to check it against.
    // RESET 2026-12-30 ON A LINE OUT HE KNEW. Moultrie, the colour line (RUNCL, about 10 m a colour): his 1/2 oz-head rig
    // with a 3/4 oz underspin in the centre (1.6 + 4 x 0.5 + 0.75 oz; his "The only thing different on the rig than what
    // the app has is that I have a 3/4 oz underspin jig head on center") on 4 colours (131 ft) at 1.87 mph "tapping
    // bottom" on a hump topping out at about 29.5 ft (14:33, his photo). The 11/2 reading gave 4.5-6 ft too shallow all
    // that day; his: "now that we actually know how much line is out... seems like about 10 more pulls than what i was
    // doing before to call it 100-110 ft... so that might be part of why it is running deeper than we thought". On this
    // reading 11/2's 28 ft comes back at about 70 ft of line, not 100. The day's other two touches fit it within 2 ft:
    // 12:30, 5 colours at 1.6-1.8, wood under the track topping out at 33.4 over 35.8 ft (the curve: 33.3-35.5); 14:24,
    // 5 colours at 1.2-1.3 in a left turn, grass on a 47-50 ft bottom (the curve: 50.1, the bottom stopping it).
    sinksAs: { rigOz: 1.6 + 4 * 0.5 + 0.75, leadFt: 131, mph: 1.87, depthFt: 29.5, onMm: RUNCL_X8_30.mm,   // the RUNCL on his reels since 12/29
               said: 'his A-rig tapped a 29.5 ft hump on 4 colours (131 ft) at 1.87 mph, 12/30' },
    defaultOz: 1.6 + 5 * 0.375,
    speedAffectsLead: true,
    speed:     { min:1.4, ideal:1.8, max:2.4 },
    speedIsHardLimit: false,
    technique: 'Schooling bait mimic — most effective open-water striper presentation',
    presentationSignature: { noise:'high_vibe', flash:'high', profile:'baitfish', water_column:'middle' }
  },

  swimbait_paddle: {
    label: 'Paddle Tail Swimbait',
    depthMode: 'lead',
    ratedDepth: null,
    // WHAT HEAD GOES ON WHAT BAIT, AND WHICH END OF THAT IS A RULE.
    //
    // Ryan, 2026-08-30, after asking what weight the plan was using: "3.8 in can go with
    // 1/4-1/2, 4.6 should go with 1/2-1, 5 inch can 3/4 - 1oz and the 6 inch that is not in
    // the inventory that i do have can go 1-1.5oz".
    //
    // This replaced a max-only table seeded from his 2026-08-03 hook-size answer ("larger
    // weights have larger hooks that would rip apart a smaller swimbait... for 2-3 inch
    // nothing more than 1/2 oz, for 3-4 inch nothing more than 1oz... for the 1.25 or 1.5
    // those would go with 5+"). Two of those ceilings were wrong against the sentence above --
    // it let a 3.8" carry 1oz and a 5" carry 1-1/2oz -- and having no low end at all was the
    // worse half: `jigheadForSwimbait` takes the lightest head that reaches, so with nothing
    // holding it up it clipped a 1/4oz head on a 4.6" bait and asked for 104 ft of lead.
    //
    // The two ends are not the same kind of thing:
    //   TOO HEAVY is a HARD LIMIT, and it is hook size. The hook tears the plastic apart. The
    //            fix is a LONGER bait, never more weight -- reporting it as "cannot reach
    //            depth" sends you looking for exactly the thing that destroys the bait.
    //   TOO LIGHT is NOT a limit. Ryan, an hour later: "i mean the 1/4 can go with a 4.6 i was
    //            just trying to make it a little easier on the app". What a lighter head costs
    //            is line, and that is a trade rather than a failure: at 2 mph a 4.6" bait holds
    //            15 ft on 104 ft of lead with a 1/4oz head, 79 ft with a 1/2oz, 60 ft with a
    //            1oz. Real money behind a kayak with a spread out; still legal.
    //
    // Hence `[startOz, maxOz]` and NOT `[minOz, maxOz]`. The picker starts at `startOz`, steps
    // up through the box only to reach a depth inside the lead budget, and stops at `maxOz`. It
    // never steps DOWN on its own, because going lighter buys action rather than depth and that
    // is his call -- any head in the box can still be set by hand in the Spread tab.
    //
    // `lengthIn <= bound`, ascending.
    jigheadOzByLengthIn: [[3.9, [0.25, 0.5]], [4.9, [0.5, 1.0]],
                          [5.5, [0.75, 1.0]], [null, [1.0, 1.5]]],
    speedAffectsLead: true,
    speed:     { min:1.4, ideal:1.8, max:2.4 },
    speedIsHardLimit: false,
    technique: 'Natural baitfish profile — depth via jighead weight and lead',
    presentationSignature: { noise:'silent', flash:'low', profile:'baitfish', water_column:'middle' }
  },

  flutter_spoon: {
    label: 'Flutter Spoon',
    depthMode: 'lead',
    ratedDepth: null,

    // THE 3.5 WAS ALWAYS A NUMBER ABOUT THE WEIGHTED RIG; ONLY THE LABEL WAS WRONG.
    //
    // It read `refOz: 0.75` -- "quoted for the 3/4oz Nichols" -- which says the reference mass
    // is the SPOON. It is not. Ryan, 2026-09-14: "the 3/4 spoon is currently rigged with a 2 oz
    // trolling weight inline... the weight attaches to one of the swivel snap rods then has a
    // 5ft fluro leader with the spoon tied on with a no slip loop knot." Asked what that rig
    // actually runs at 70 ft and 2 mph, he said: "About 20 ft sounds right" -- which is what
    // 3.5 produces. So the constant survives untouched and its reference mass becomes the
    // SYSTEM, 0.75 + 2.0 = 2.75oz. Nothing here is a new number.
    //
    // WHY THE LABEL MATTERED. `applyWeight` scales the ratio by (mass / refOz)^-0.4, so with
    // refOz on the spoon alone the OTHER Nichols in the box -- the 5" 1-1/8oz, same type, same
    // 2oz weight -- was scaled as if it were 50% heavier when the two rigs differ by 14% of
    // system mass. Right constant, wrong axis.
    //
    // SINCE 2026-12-27 the depth is the sinker curve's for the whole rig (Troll Master's bucktail on
    // his line), and that agrees with him: 2.75 oz on 70 ft at 2 mph runs 20.1 ft. The 2.75 stays as
    // the rig to price when no weight is named.
    defaultOz: 2.75,

    // A FLUTTER SPOON IS A PLANING SURFACE. That is what makes it flutter, and it is why no
    // amount of line sinks a bare one. Ryan, 2026-09-14: "a 3/4oz spoon unweighted at 2mph is
    // a surface lure not these depths??? unless i am thinking wrong?" He is not thinking wrong.
    //
    // Mass-scaling cannot express this -- feed `applyWeight` a bare 0.75oz and it returns a
    // depth, because the law knows about weight and nothing about lift. So the type declares
    // the requirement instead, and `depthWindow()` answers 'needs_weight' rather than a number.
    // Only THIS type declares it: Ryan has ruled on the flutter spoon and on nothing else, and
    // a dense diamond jig or a bucktail sinks perfectly well on its own.
    requiresInlineWeight: true,

    speedAffectsLead: true,
    speed:     { min:1.3, ideal:1.7, max:2.2 },
    speedIsHardLimit: false,
    technique: 'Flash + flutter at slow troll — primary deep striper presentation in clear water',
    presentationSignature: { noise:'silent', flash:'high', profile:'baitfish', water_column:'lower' }
  },

  spinnerbait: {
    label: 'Spinnerbait',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.4, ideal:2.0, max:2.8 },
    speedIsHardLimit: false,
    technique: 'Vibration and flash — stained water specialist — slow-roll near cover',
    presentationSignature: { noise:'high_vibe', flash:'high', profile:'baitfish', water_column:'middle' }
  },

  chatterbait: {
    label: 'Chatterbait',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.4, ideal:2.0, max:2.8 },
    speedIsHardLimit: false,
    technique: 'Maximum vibration/flash — stained water bass — vegetation edges',
    presentationSignature: { noise:'high_vibe', flash:'medium', profile:'baitfish', water_column:'middle' }
  },

  vertical_jig: {
    label: 'Vertical / Knife Jig',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.5, ideal:2.2, max:3.0 },
    speedIsHardLimit: false,
    // RYAN HAS TROLLED THESE AND THAT IS THE SOURCE. 2026-09-14, on an AI-written chart claiming a
    // centre-weighted vertical jig spins out and twists line above 1 mph: "I have trolled them...
    // but i can't tell if they are spinning in the water or not... didn't see much line twist i
    // would leave them as trollable." Two AI sentences disagreed about this bait -- the chart's and
    // the one below -- and neither had a source. His account does, so it stands. It is also worth
    // noting he applied the same test to the chart's other claims: "google ai tried to tell me that
    // you can't troll buzzbaits either and i didn't agree with that one."
    technique: 'Dense wire-through chrome body. Drops fast and HOLDS depth at speed instead of planing up, so it trolls deep on a long lead as well as it jigs vertically. Depth is lead and speed, not a dive lip. Trolled by Ryan without noticeable line twist, 2026-09-14.',
    presentationSignature: { noise:'silent', flash:'high', profile:'baitfish', water_column:'bottom' }
  },

  inline_spinner: {
    label: 'Inline Spinner',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.0, ideal:1.5, max:2.0 },
    speedIsHardLimit: false,
    technique: 'Blade turns around a straight shaft, so it generates constant LIFT — it rides high and the blade stalls and fouls above about 2mph. Long lead or an inline keel weight to get it down; never the fast rod in a spread.',
    presentationSignature: { noise:'high_vibe', flash:'high', profile:'baitfish', water_column:'upper' }
  },

  bucktail: {
    label: 'Bucktail Jig',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.3, ideal:1.7, max:2.2 },
    speedIsHardLimit: false,
    technique: 'Pulsing hair action — classic striper slow-troll — depth by lead',
    presentationSignature: { noise:'silent', flash:'low', profile:'baitfish', water_column:'lower' }
  },

  marabou_jig: {
    label: 'Marabou Jig',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.2, ideal:1.6, max:2.0 },
    speedIsHardLimit: false,
    technique: 'Pulsing soft action — crappie and bass — slow troll near structure',
    presentationSignature: { noise:'silent', flash:'none', profile:'baitfish', water_column:'middle' }
  },

  road_runner: {
    label: 'Road Runner / Beetle Spin',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.2, ideal:1.6, max:2.2 },
    speedIsHardLimit: false,
    technique: 'Spinner + soft plastic trailer — bowfin and bass in shallow cover',
    presentationSignature: { noise:'silent', flash:'medium', profile:'baitfish', water_column:'upper' }
  },

  jighead: {
    label: 'Jighead (bare or with swimbait)',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.2, ideal:1.7, max:2.2 },
    speedIsHardLimit: false,
    technique: 'Depth controlled by head weight and lead — versatile year-round',
    presentationSignature: { noise:'silent', flash:'none', profile:'baitfish', water_column:'middle' }
  },

  // ── Topwater — PHYSICAL depth limit (surface only) ────────────────────────

  topwater_troll: {
    label: 'Topwater (Trollable)',
    depthMode: 'surface',
    ratedDepth: { min:0, max:1 },
    speed:     { min:1.2, ideal:1.6, max:2.0 },
    speedIsHardLimit: true,
    technique: 'Surface troll at dawn — schooling striper and largemouth — slow retrieve',
    presentationSignature: { noise:'rattle', flash:'medium', profile:'baitfish', water_column:'surface' }
  },

  topwater_cast: {
    label: 'Topwater (Cast Only)',
    depthMode: 'surface',
    ratedDepth: { min:0, max:0 },
    speed:     null,
    speedIsHardLimit: false,   // never trolled — no trolling speed to cap
    technique: 'Cast only — suggest as casting stop near shallow cover',
    presentationSignature: { noise:'rattle', flash:'low', profile:'baitfish', water_column:'surface' }
  },

  cast_only: {
    label: 'Cast Only (Soft Plastics)',
    // NOT 'lead'. Ryan, 2026-08-30, on finding a Fluke rigged on a troll rod in his own plan:
    // "and if it is weightless you think a fluke at 2mph is even going to sink?"
    //
    // It will not. A 3/8 oz soft jerkbait with no ballast planes at trolling speed -- drag beats
    // gravity and it skis. Lead length only sets a depth for something that sinks or dives, and
    // `depthMode: 'lead'` said this one sinks. depthWindow() then inverted leadForDepth() and
    // answered with a straight face: 80 ft of lead "runs to 15 ft", 24 ft of lead "runs 2-6 ft".
    // Both numbers are fiction, and `leadRatio` was using the weight of the PLASTIC as if it were
    // a sinker. That fiction is what made a cast-only bait on a troll rod look like a plan.
    //
    // A cast-only bait has no trolling depth. The honest value is none, and `depthMode: 'none'`
    // makes depthWindow() and canReachDepth() say so instead of inventing one.
    depthMode: 'none',
    ratedDepth: null,
    leadRatio: null,
    speedAffectsLead: false,
    speed:     null,
    speedIsHardLimit: false,   // never trolled — no trolling speed to cap
    technique: 'Cast only — suggest as casting stop at structure',
    presentationSignature: { noise:'silent', flash:'none', profile:'worm', water_column:'bottom' }
  },

  // ── New Rig / Method Categories (Merged from New List) ────────────────────

  underspin: {
    label: 'Underspin Jig',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     { min:1.4, ideal:1.8, max:2.2 },
    speedIsHardLimit: false,
    technique: 'Rotating belly blade provides flash on steady retrieve or slow troll',
    presentationSignature: { noise:'silent', flash:'medium', profile:'baitfish', water_column:'middle' }
  },

  spoon_casting: {
    label: 'Casting Spoon / Diamond Jig',
    depthMode: 'lead',
    ratedDepth: null,
    // its depth is the sinker curve's for its weight (2026-12-27); the old 3.5 at 1 oz, quoted for the 1oz Dr.Fish
    // diamond jig (lost 2026-11-22), no longer sets one
    speedAffectsLead: true,
    speed:     { min:1.6, ideal:2.2, max:2.8 },
    speedIsHardLimit: false,
    technique: 'Heavy casting or vertical jigging - high speed or deep flutter',
    presentationSignature: { noise:'silent', flash:'high', profile:'baitfish', water_column:'bottom' }
  },

  jig_football: {
    label: 'Football Jig',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     null,
    speedIsHardLimit: false,   // never trolled — no trolling speed to cap
    technique: 'Cast and drag slowly over deep rock or gravel points, deflecting off structure',
    presentationSignature: { noise:'silent', flash:'none', profile:'crawfish', water_column:'bottom' }
  },

  jig_finesse_ned: {
    label: 'Ned Rig / Finesse Jig',
    depthMode: 'lead',
    ratedDepth: null,
    speedAffectsLead: true,
    speed:     null,
    speedIsHardLimit: false,   // never trolled — no trolling speed to cap
    technique: 'Dead-stick or hop slowly on bottom - highly effective under tough/cold conditions',
    presentationSignature: { noise:'silent', flash:'none', profile:'worm', water_column:'bottom' }
  },

  popping_cork: {
    label: 'Popping Cork Rig',
    depthMode: 'rated',
    ratedDepth: { min:2, max:6 },
    leadRatio: 4.0,
    speedAffectsLead: false,
    speed:     { min:1.0, ideal:1.3, max:1.6 },
    speedIsHardLimit: true,
    technique: 'Troll or cast near grass/oysters. Heavy pop sound triggers fish, keeping lure suspended',
    presentationSignature: { noise:'high_vibe', flash:'low', profile:'shrimp', water_column:'upper' }
  },
};

// TYPES KEPT WITH NO BAIT IN THE BOX, ON PURPOSE (2026-11-22). Every other LURE_KNOWLEDGE type has at least one lure in
// TACKLE_INVENTORY, and both parity checks hold it to that; these two are the exceptions, read from here by both so
// the list cannot drift between them (it did: check-tackle-parity.mjs went red when only the test learned it).
//   vertical_jig    its only lures were the two P-Line Haruki jigs, and Ryan: "i dont think i ever had the haruki
//                   jigs". It stays for the day one is bought, and species-intel names it as a fallback presentation.
//   crankbait_dd3   its only lure was the 'DD3 Crankbait (20-25ft)' placeholder, retired 11/22 ("Those were created
//                   because I don't know the brand of every crankbait"). The band stays: the box's add row offers it
//                   for an unlabelled crank he puts in at that depth.
export const TYPES_KEPT_WITHOUT_A_LURE = Object.freeze(['vertical_jig', 'crankbait_dd3']);

// ── Scoring engine ────────────────────────────────────────────────────────────
// scoreLureForContext() stood here: a score from species, season, clarity, tactical depth,
// structure and cover fit. Its only caller, selectBestLure() in tackle-inventory.js, was called by
// nothing, and both went on 2026-09-25 -- with getIdealSpeed(), which only its sibling read, and
// the LURE_KNOWLEDGE fields only it read (`species`, `season`, `clarity`, `tacticalDepth`,
// `structure`, and `cover_friendly` in the presentation signature).

// ── Color recommendations ─────────────────────────────────────────────────────

/**
 * Colour recommendation per type per clarity.
 * EXPORTED so test/tackle-parity.test.js can assert every inventory type has an
 * entry. Reached only through getLureColor() the fallback is invisible: a missing
 * type silently returns 'Natural Pearl / Smoke', which is a legal answer for some
 * types, so the gap cannot be detected from the outside.
 */
export const LURE_COLORS = {
    umbrella_rig:         { clear:'Blueback Herring',      stained:'Chartreuse / White',  muddy:'Dark Shad' },
    crankbait_squarebill: { clear:'Natural Pearl / Smoke', stained:'Chartreuse / Shad',   muddy:'Black / Blue' },
    crankbait_sr:         { clear:'Blue / Silver Herring', stained:'Chartreuse / Shad',   muddy:'Black / Blue' },
    crankbait_mr:         { clear:'Blue / Silver Herring', stained:'Chartreuse / Shad',   muddy:'Black / Blue' },
    crankbait_dd1:        { clear:'Sexy Shad',             stained:'Firetiger',           muddy:'Black / Blue' },
    crankbait_dd2:        { clear:'Sexy Shad',             stained:'Firetiger',           muddy:'Black / Blue' },
    crankbait_dd3:        { clear:'Tennessee Shad',        stained:'Firetiger',           muddy:'Dark Shad' },
    crankbait_dd4:        { clear:'Tennessee Shad',        stained:'Chartreuse / Shad',   muddy:'Dark Shad' },
    lipless:              { clear:'Chrome / Silver',       stained:'Gold / Copper',       muddy:'Black / Blue' },
    blade_vibe:           { clear:'Chrome / Silver',       stained:'Gold / Copper',       muddy:'Black / Blue' },
    flutter_spoon:        { clear:'Shattered Glass Silver',stained:'Shattered Glass Silver',muddy:'Shattered Glass Silver' },
    swimbait_paddle:      { clear:'Blueback Herring',      stained:'Chartreuse / White',  muddy:'Dark Shad' },
    spinnerbait:          { clear:'White / UV',            stained:'Chartreuse / White',  muddy:'Black / Blue' },
    chatterbait:          { clear:'Natural Pearl / Smoke', stained:'Chartreuse / White',  muddy:'Black / Blue' },
    vertical_jig:         { clear:'Chrome / Blue',          stained:'Chartreuse / Chrome', muddy:'Gold / Chartreuse' },
    inline_spinner:       { clear:'White / Silver Blade',   stained:'Chartreuse / Gold',   muddy:'Black / Copper' },
    bucktail:             { clear:'Natural Pearl / Smoke', stained:'Chartreuse / White',  muddy:'Black / Blue' },
    marabou_jig:          { clear:'Natural Pearl / Smoke', stained:'Chartreuse / White',  muddy:'Black / Blue' },
    road_runner:          { clear:'White / UV',            stained:'Chartreuse / White',  muddy:'Black / Blue' },
    topwater_troll:       { clear:'Bone / Natural',        stained:'White / UV',          muddy:'Black / Blue' },
    topwater_cast:        { clear:'Bone / Natural',        stained:'White / UV',          muddy:'Black / Blue' },
    jighead:              { clear:'Natural Pearl / Smoke', stained:'Chartreuse / White',  muddy:'Black / Blue' },
    cast_only:            { clear:'Natural Pearl / Smoke', stained:'Chartreuse / White',  muddy:'Black / Blue' },
    underspin:            { clear:'Blueback Herring',      stained:'Chartreuse / White',  muddy:'Dark Shad' },
    spoon_casting:        { clear:'Silver / Chrome',       stained:'Gold / Brass',        muddy:'Shattered Glass' },
    jig_football:         { clear:'Green Pumpkin',         stained:'Green Pumpkin Candy', muddy:'Black / Blue' },
    jig_finesse_ned:      { clear:'Green Pumpkin',         stained:'Coppertreuse',        muddy:'Black / Blue' },
    popping_cork:         { clear:'Natural Shrimp',        stained:'Vudu Orange',         muddy:'Gulp Chartreuse' },
};

/**
 * THE LIGHT A BAIT'S OWN RECORD NAMES, if it names one.
 *
 * Two of the twenty-nine entries in this table say it out loud -- 'Shallow flat runner — points and
 * creek mouths at dawn' and 'Surface troll at dawn — schooling striper and largemouth' -- and until
 * 2026-09-15 nothing in the app read the `technique` string at all. It was written, shown to nobody,
 * and never compared against the hour the bait was actually being fished in.
 *
 * SO WHAT THIS RETURNS IS A QUOTE, NOT A RULE. These technique lines are free text with no source
 * behind them, which is this file's standing problem -- 386 numbers in here have no citation and 34
 * do, in the same font. A caller may therefore say "the app's own record for this bait says dawn,
 * and this leg is measured to be in full daylight" and let Ryan decide. It may not say "topwater is
 * a low-light bait", because nothing here establishes that.
 *
 * Expandable by writing it down: any bait whose technique names a light is covered, and the words
 * that count are the one lexicon in light-state.js, the same one the research facts are read with.
 *
 * @returns {{kinds: string[], says: string}|null}
 */
export function lightWindowFor(lure) {
  const k = LURE_KNOWLEDGE[lure && lure.type];
  const says = k && typeof k.technique === 'string' ? k.technique : '';
  if (!says) return null;
  const kinds = lightKindsIn(says);
  return kinds.length ? { kinds, says } : null;
}

export function getLureColor(lureType, clarityKey) {
  const c = clarityKey || 'clear';
  return LURE_COLORS[lureType]?.[c] || 'Natural Pearl / Smoke';
}

// ── Speed helper ──────────────────────────────────────────────────────────────

export function getSpeedRange(lureType) {
  return LURE_KNOWLEDGE[lureType]?.speed ?? null;
}

// ── Season helper ─────────────────────────────────────────────────────────────
//
// DELETED 2026-08-31. A second getSeason() lived here, on month boundaries, and nothing imported
// it -- every caller in the app reads species-intel.js's. Two implementations of one rule is two
// answers waiting to differ, and this one would not have been fixed when the other was. The live
// one is `getSeason(date, waterTempF)` in js/data/species-intel.js.


// ── Depth: one source, three modes ────────────────────────────────────────────
//
// Ryan's rule, 2026-08-02: "for things that have fixed depths by category —
// crankbaits — saying that a SR runs 3-5ft makes sense, it is printed right on
// the bill. Almost everything else directly depends on speed and lineout.
// Sinking lures you slow down and they are going to go to the bottom."
//
// So depth is a STORED number only when someone printed it on the lure. Everything
// else is a function of weight, speed and lead. Storing the result of that function
// is what put dive depths in three files (tackle-inventory.js, lure-knowledge.js and
// spread-builder.js's name-keyed LURE_DIVE_DEPTHS) and let them drift apart.
//
//   'rated'   the lip/leader fixes it. Band comes from ratedDepth. Casting and
//             trolling agree, because the lip does not care how it got there.
//   'lead'    sinking bait. depth = f(lead, speed, weight): the sinker curve (Troll Master's bucktail on his
//             line, 2026-12-27, below), not a leadRatio.
//   'surface' on top. ratedDepth is 0-1ft and lead is a flat setback.
//
// leadRatio is feet of lead per foot of depth, seeded from the numbers
// autoCalculateLead() already used so this refactor changes NO behaviour. The
// ratios are working values, not measurements — calibrate against sonar before
// treating any of them as fact. Since 2026-12-27 only the rated crankbaits (and the
// popping cork) read one; a sinking bait goes by the sinker curve.

// speedAffectsLead was, until 2026-08-03, a faithful reproduction of a quirk in the
// old autoCalculateLead(): it multiplied by a speed factor for the three A-rig
// branches ONLY, and ignored speed for spoons, crankbaits and the default branch.
// The refactor that lifted these numbers deliberately preserved it, on the grounds
// that moving the numbers and changing them in the same pass makes both unreviewable.
//
// Ryan settled it: "the faster you go the more line you have to out." So every
// depthMode:'lead' type now has it true, and the A-rigs are the rule rather than the
// exception. Rated baits stay false on purpose — a crankbait's depth is its bill, and
// its speed is a hard cap (nothing over 3 mph) rather than a lead input.
//
// A CURVE, NOT THREE STEPS. It was a three-step function inherited from autoCalculateLead: 15% more line above
// 2.2 mph, 12% less below 1.6, and the same depth for every speed between. Ryan, 2026-11-06: "we shouldn't let
// the route length dictate trolling speed... faster you go the shallower the sinking lures run", and asked what
// sets the speed, "speed should fit the running depth of the lures to match where the fish are". Between 1.6 and
// 2.2 mph -- the whole of his trolling range -- the steps said speed changed nothing, so a plan could raise the
// speed to fit a route at no cost the app could see.
//
// The line a bait needs for a depth now rises in step with the speed: twice the speed, twice the line; or at one
// lead, a bait runs as much shallower as the boat goes faster (depth ~ 1/speed through the water). That shape is
// MINE, not measured: weight trolling guides call speed a large effect and give no single curve, and drag on the
// line and the bait grows faster than the speed does. It is pinned at 2.0 mph, where the ratios above were set
// (the spoon's 3.5 is his "About 20 ft sounds right" at 70 ft and 2 mph), and the A-rig's one measured point
// (28 ft on 100 ft at 1.4 mph, 11/2) is taken back through it, so that point still holds exactly.
// A crankbait is not on it: its bill sets its depth, and its speed is a ceiling (CRANK_MAX_MPH).
// SINCE 2026-12-27 a sinking bait's depth goes with speed by Troll Master's numbers (the sinker curve, below), and this
// curve moves only the lipless's ceiling (levelsOffFt()) and the rated baits' leads that read it.
// A function, not a const, for the reference: LURE_KNOWLEDGE above calls speedFactor() while this file is loading.
function speedFactor(speedMph) {
  const ref = 2.0;
  const s = Number(speedMph) > 0 ? Number(speedMph) : 2.4;   // autoCalculateLead's default
  return Math.min(4, Math.max(0.6, s)) / ref;
}

// ── Weight ────────────────────────────────────────────────────────────────────
// Depth for a sinking bait scales with weight, and leadRatio alone could not say
// so: a 1/8oz Road Runner and a 1oz jighead both claimed 30ft, which is nonsense.
//
// The exponent is not invented. Two independent derivations agree:
//   * fitting ratio = C * w^-a across all 21 entries of the old name-keyed
//     LURE_DIVE_DEPTHS table                      -> a = 0.391  (R2 0.745)
//   * the A-rig series alone, which came from autoCalculateLead and reflects
//     Ryan's actual working leads rather than that table
//                                                 -> a = 0.412
// Different sources, written at different times by different means, landing 5%
// apart. Call it 0.4.
//
// The residuals are structured rather than random, and that structure is the
// argument for keeping a per-type ratio as well: the model runs 5-10ft DEEP on
// A-rigs (five baits of drag) and 10-13ft SHALLOW on spoons and diamond jigs
// (dense, low drag). Weight is universal physics; drag belongs to the shape. So
// weight gets one exponent and each shape keeps its own constant.
//
// STILL UNCALIBRATED against sonar. A defensible shape with a working constant,
// not a measurement.
//
// SINCE 2026-12-27 IT SETS ONE THING: how the lipless's ceiling moves with weight (levelsOffFt()). Every bait whose
// depth is its weight now goes by the sinker curve below, and the ratios above no longer set any depth.
const WEIGHT_EXPONENT = 0.4;

// ── HOW DEEP A WEIGHT RUNS ON HIS LINE: TROLL MASTER'S BUCKTAIL, HIS TWELVE RUNS (2026-12-27) ────────────────────────
//
// WHY. His Dec 30 plan ran a 1 oz bucktail on 120 ft at 2 mph at "28-32 ft". Ryan: "how sure are we that a 1 oz bucktail
// at 2mph actually gets that deep?", then "is there better data we should be basing this stuff on? seems like we have a
// bunch of guesses that combine to make it almost impossible to trust... speed is certain... weight is known because it
// is stamped on the lure or package... what we don't know is the sink rate and what the bait actually does under water".
// The ratio it came from (4 ft of line per foot of depth at 1 oz and 2 mph, scaled by weight^-0.4 and by 1/speed) was
// never measured: it came with the first upload of the app.
//
// THE SOURCE. The Troll Master Depth Calculator (Android, free version, on his phone): physics for the whole line, with
// each lure's drag tested on the water against a depth probe, by its maker's account. Checked first against a number
// measured by someone else: Luhr-Jensen rates the Jet Diver 20 at 20 ft on 100 ft of 17 lb mono, and Troll Master puts
// 20 ft at 79.5 ft of 15 lb mono and 126.7 ft of 20 lb, about 98 ft at 17 lb. Its free version has one sinking bait,
// "Saltwater > Bucktail", with any lure weight and any trolling weight. His runs, on HIS line (PowerPro 30 lb, a 5 ft
// leader, rod tip 1 ft), the line out it gives for each depth:
//
//   bucktail  weight ahead  mph   depth  line         bucktail  weight ahead  mph   depth  line
//   1 oz      -             2.0   10     59.9         1/2 oz    -             2.0   10     213.2
//   1 oz      -             2.0   12     93.3         2 oz      -             2.0   15     58.6
//   1 oz      -             2.0   15     178.0        2 oz      -             2.0   20     114.2
//   1 oz      -             1.5   15     69.5         1 oz      2 oz          2.0   20     61.9
//   1 oz      -             1.5   20     158          1 oz      2 oz          2.0   25     100.7
//   1 oz      -             2.5   10     104.3        1 oz      2 oz          1.5   25     48.4
//
// AND ON A THINNER LINE (12/27, later): he is looking at a 0.26 mm braid, so the same bucktail on PowerPro 20 lb (0.23 mm,
// its leader the same): 1 oz at 2.0 mph 10 ft 45.3, 12 ft 67.3, 15 ft 118.2; 1 oz at 1.5 mph 15 ft 51.0; 2 oz at 2.0 mph
// 20 ft 85.8; 1 oz behind 2 oz at 2.0 mph 25 ft 79.1.
//
// THE CURVE (mine, least squares over all eighteen; every one within 0.3 ft):
//   depth = s * ln(line / L0),  s = 4.50 w^0.731 (2/mph)^0.926 (mm/0.28)^-0.72,
//                               L0 = 6.34 w^0.273 (mph/2)^0.604 (mm/0.28)^-0.317
// w the ounces of lead on the line, the bait and any weight ahead of it together (systemWeightOz()); mm the braid's
// thickness (FISHING_STYLE.rigging.mainLine: his PowerPro 30 lb, 0.28). Thinner line runs deeper: on 120 ft at 2 mph a
// 1 oz bucktail runs about 13.2 ft on 0.28 mm, 13.9 on 0.26, 14.9 on 0.23. So line out buys
// less and less (1 oz at 2 mph: 10 ft on 60, 12 on 93, 15 on 178), weight a little less than in proportion, and speed
// about in step with itself. Outside what he ran (lighter than 1/2 oz or heavier than 3, slower than 1.5 or faster than
// 2.5 mph, less than 50 or more than 215 ft of line) it is the same curve carried on, and nobody has checked it there.
//
// EVERY BAIT THAT SINKS BY ITS WEIGHT GOES ON IT AS THE BUCKTAIL DOES, unless its type says otherwise (`sinksAs`). That
// is what the old model said too (one 4.0 ratio for nearly all of them); only the A-rig has a reading of its own. A
// paddle tail kicks and a spinnerbait's blade lifts, so both likely run somewhat shallower than a bucktail of their
// weight; by how much nobody has measured. Checked against his word: the 3/4 oz spoon behind his 2 oz weight on 70 ft at
// 2 mph comes out at 20.1 ft, and he said "About 20 ft sounds right" (2026-09-14).
//
// The line is his ("line out is a complete guess", 11/8). Past about 100 ft, 20 ft more or less of it moves a 1 oz
// bucktail at 2 mph about a foot; half a mile an hour moves it about 5.
export const SINKER_CURVE = Object.freeze({ a: 4.5047, p: 0.7305, q: 0.9259, b: 6.3437, r: 0.273, t: 0.6044,
  refMm: 0.28, m: 0.72, n: -0.3165,
  source: "Troll Master's bucktail on PowerPro 30 lb and 20 lb, his eighteen runs (2026-12-27)" });

/** The braid the depths are worked for: FISHING_STYLE.rigging.mainLine, the RUNCL Seaniffer X8 30 lb on his reels since 12/29. */
export function hisLine() {
  const l = FISHING_STYLE.rigging && FISHING_STYLE.rigging.mainLine;
  return l && Number(l.mm) > 0 ? l : DASEE_X8_30;
}
function sinkerMph(speedMph) {
  const s = Number(speedMph) > 0 ? Number(speedMph) : 2.4;   // autoCalculateLead's default, as speedFactor()
  return Math.min(4, Math.max(0.6, s));
}
function sinkerShape(oz, speedMph, mm) {
  const C = SINKER_CURVE, v = sinkerMph(speedMph), w = Math.max(0.05, Number(oz) || 1);
  const d = (Number(mm) > 0 ? Number(mm) : hisLine().mm) / C.refMm;
  return { s: C.a * Math.pow(w, C.p) * Math.pow(2 / v, C.q) * Math.pow(d, -C.m),
           L0: C.b * Math.pow(w, C.r) * Math.pow(v / 2, C.t) * Math.pow(d, C.n) };
}
/** How deep `oz` of lead runs on this much line at this speed (feet; 0 on a line too short to sink it). `mm` is the
 *  braid's thickness, his line's when not given. */
export function sinkerDepthFt(oz, speedMph, lineFt, mm) {
  const { s, L0 } = sinkerShape(oz, speedMph, mm);
  const L = Number(lineFt);
  return Number.isFinite(L) && L > L0 ? s * Math.log(L / L0) : 0;
}
/** The line `oz` of lead needs to run at this depth at this speed (feet). */
export function sinkerLineFt(oz, speedMph, depthFt, mm) {
  const { s, L0 } = sinkerShape(oz, speedMph, mm);
  return L0 * Math.exp(Math.max(0, Number(depthFt) || 0) / s);
}

// A BAIT THAT DOES NOT SINK LIKE A BUCKTAIL says so with `sinksAs: { rigOz, leadFt, mph, depthFt, said }`: one reading of
// its own, and it runs as a bucktail of whatever weight puts it there. Solved once, the first time it is asked for.
const sinksAsFactor = new Map();
function sinkerFactor(type) {
  const sa = LURE_KNOWLEDGE[type]?.sinksAs;
  if (!sa) return 1;
  if (sinksAsFactor.has(type)) return sinksAsFactor.get(type);
  let lo = 0.02, hi = 5;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    // on the line the reading was made on, so a new line on his reels moves the rig with the curve, not the reading
    if (sinkerDepthFt(sa.rigOz * mid, sa.mph, sa.leadFt, sa.onMm) < sa.depthFt) lo = mid; else hi = mid;
  }
  const f = (lo + hi) / 2;
  sinksAsFactor.set(type, f);
  return f;
}
/** The ounces of bucktail this bait sinks like: what is on the line (or its type's usual rig), times its own reading. */
function sinkerOzOf(lure) {
  const k = LURE_KNOWLEDGE[lure?.type];
  const w = systemWeightOz(lure) || (k && k.defaultOz) || 1.0;
  return w * sinkerFactor(lure?.type);
}

/**
 * A BAIT BEHIND HIS DIVER. Ryan bought a Luhr-Jensen Jet Diver 20 on 2026-12-10 ("I bought it since I haven't seen anything
 * like it in SC") and asked the same night for the plan to be able to rig it: "it will be interesting to see if Claude
 * will rig it on a plan and what he pairs it with".
 *
 * The diver rides on the lure object as `diver` ({ name, divesToFt, atLeadFt, mph: [lo, hi] }), the way an inline weight
 * rides as `inlineWeightOz`, so every caller of leadForDepth()/depthWindow() gets it the moment the rig is attached.
 * When it is there IT sets the depth, ahead of anything the bait's own type says: a squarebill rated 2-5 ft runs where
 * the diver takes it.
 *
 * THE MAKER'S ONE POINT, AND MINE AROUND IT. Luhr-Jensen's tech sheet: the Jet 20 reaches 20 ft on 100 ft of 17 lb line
 * at 1.5-2.5 mph, the bait 4-5 ft back; deeper on thinner line, more line or 2.5-3 mph, by how much it does not say.
 * Everything else here is mine, not measured:
 *   - on less line it dives in proportion (50 ft, 10 ft), so a lead can be shortened to keep it off the bottom;
 *   - on more line it is held at the maker's depth, because nothing says how much deeper it goes;
 *   - the bait runs from the diver's depth to BAIT_BELOW_DIVER_FT under it, the most a 4-5 ft leader lets it hang.
 *
 * ON HIS LINE, SINCE 2026-12-27: Troll Master's numbers, when the diver carries them (`curve`, tackle-inventory.js). His
 * runs of the #20 Jet Diver with a Flicker Minnow 5 behind it on PowerPro 30 lb and a 5 ft 20 lb fluorocarbon leader: 20 ft
 * on 87.9 ft of line at 1.5, 2.0 and 2.5 mph alike, 25 ft on 173.3 ft. The same law as a weight's, depth = s ln(line / L0),
 * through those two points (s 7.37, L0 5.82): about 21 ft on 100 ft and 22 on 120, with no change for speed inside the
 * maker's 1.5-2.5 mph. The line-out it would take for under 20 ft is the same curve carried on, not run.
 */
export const BAIT_BELOW_DIVER_FT = 4;
function diverOf(lure) {
  const d = lure && lure.diver;
  return d && Number(d.divesToFt) > 0 && Number(d.atLeadFt) > 0 ? d : null;
}
// THE DIVER'S CURVE FOR THE BRAID ON HIS REELS. Each line's two runs give depth = s ln(line / L0) through them; between
// two lines, s and L0 each go as a power of the thickness (mine): on PowerPro 30 lb (0.28 mm) s 7.37, L0 5.82; on 20 lb
// (0.23) s 8.50, L0 6.40; so on 0.26 mm about 21.8 ft on 100 ft of line where 0.28 runs 21.0.
function twoRunCurve(lines, depths) {
  const s = (depths[1] - depths[0]) / Math.log(lines[1] / lines[0]);
  return { s, L0: lines[0] / Math.exp(depths[0] / s) };
}
function diverCurve(diver, mmIn) {
  const c = diver && diver.curve;
  if (!c) return null;
  if (Number(c.s) > 0 && Number(c.L0) > 0) return c;
  if (!c.runs || !Array.isArray(c.depthsFt)) return null;
  const pts = Object.keys(c.runs).map(Number).filter((m) => m > 0).sort((a, b) => b - a)
    .map((m) => ({ m, ...twoRunCurve(c.runs[m], c.depthsFt) }));
  if (!pts.length) return null;
  if (pts.length === 1) return pts[0];
  const [A, B] = pts, mm = Number(mmIn) > 0 ? Number(mmIn) : hisLine().mm;
  const k = (x) => Math.log(B[x] / A[x]) / Math.log(B.m / A.m);
  return { s: A.s * Math.pow(mm / A.m, k('s')), L0: A.L0 * Math.pow(mm / A.m, k('L0')), m: mm };
}
/** How the diver's numbers read for his line: "20 ft on 88 ft of line, 25 ft on 173, the same at 1.5-2.5 mph". */
export function diverSaid(diver, { withMph = true } = {}) {
  const c = diverCurve(diver);
  if (!c) return null;
  const at = (d) => Math.round(Number(c.L0) * Math.exp(d / Number(c.s)));
  const mph = withMph && Array.isArray(diver.mph) ? `, the same at ${diver.mph[0]}-${diver.mph[1]} mph` : '';
  return `20 ft on ${at(20)} ft of line, 25 ft on ${at(25)}${mph}`;
}
/** How deep the diver itself is on this much line: Troll Master's curve for his line when it has one, else the maker's
 *  point (mine below the maker's lead, the maker's at and past it). */
export function diverDepthFt(diver, leadFt, mm) {
  const c = diverCurve(diver, mm);
  if (c) {
    const L = Number(leadFt) || 0;
    return L > Number(c.L0) ? Number(c.s) * Math.log(L / Number(c.L0)) : 0;
  }
  const lead = Math.max(0, Math.min(Number(leadFt) || 0, Number(diver.atLeadFt)));
  return (Number(diver.divesToFt) * lead) / Number(diver.atLeadFt);
}
/** True when the speed is outside the range the maker rates the diver's depth at. */
export function diverSpeedOutside(diver, speedMph) {
  const v = Number(speedMph), mph = Array.isArray(diver && diver.mph) ? diver.mph : null;
  return !!(mph && Number.isFinite(v) && v > 0 && (v < mph[0] - 1e-9 || v > mph[1] + 1e-9));
}

/**
 * THE DEEPEST A BAIT THAT LEVELS OFF GOES, at any lead: `levelsOff.ft` at `levelsOff.refOz` and 2.0 mph, other weights
 * (the bait and any weight ahead of it, systemWeightOz()) by WEIGHT_EXPONENT. Null for a bait with no such limit.
 *
 * AND SLOWER IS DEEPER, here as for every weighted bait. Ryan, 11/9: "does the app know that i can slow down to drop
 * the sinking baits lower to actually reach the fish?" Where it levels off is where the pull of the water on line and
 * bait balances its weight, and that pull falls as the boat slows, so the ceiling drops with the speed. The forum figure
 * gives no speed; it is taken at the 2.0 mph every ratio in this file is pinned at, and moved by speedFactor(), the same
 * curve (mine) as the rest: 11 ft at 2.0 mph is about 13.8 at 1.6 (the slowest the lipless is rated to keep its
 * rattle) and 9.2 at 2.4. With no speed given, the 2.0 mph figure.
 */
export function levelsOffFt(lure, speedMph) {
  const k = LURE_KNOWLEDGE[lure?.type];
  const lv = k && k.levelsOff;
  if (!lv || !(lv.ft > 0)) return null;
  const w = systemWeightOz(lure);
  const ft = w && w > 0 ? lv.ft * Math.pow(w / (lv.refOz || 1), WEIGHT_EXPONENT) : lv.ft;
  const sf = Number(speedMph) > 0 ? speedFactor(speedMph) : 1;
  return Math.round((ft / sf) * 10) / 10;
}

/**
 * THE MASS THAT SINKS A BAIT IS EVERYTHING ON THE LINE, NOT JUST THE BAIT.
 *
 * `weightOz` is what the lure weighs. `inlineWeightOz` is a trolling weight ahead of it on the
 * same line, and to the water the pair is one sinking object. Ryan runs a 2oz inline weight on
 * the spoon, the 3/4oz bucktail and the 1/2oz jighead-and-swimbait, and has 1oz and 3oz in the
 * bag; until 2026-09-14 the app added none of it to anything, so two of those three rigs were
 * priced as bare baits and read five to ten feet shallow.
 *
 * It is READ OFF THE LURE OBJECT, not passed as an argument, so every existing caller of
 * `leadForDepth`/`depthWindow` gets it for free the moment the rig is attached -- the same way
 * `capBaitDepth` already hands the maths `{...lure, weightOz: fittedHead}`.
 */
export function systemWeightOz(lure) {
  const bait = Number(lure?.weightOz);
  const inline = Number(lure?.inlineWeightOz);
  const a = Number.isFinite(bait) && bait > 0 ? bait : 0;
  const b = Number.isFinite(inline) && inline > 0 ? inline : 0;
  return (a + b) || null;
}

/** Scale a ratio quoted at refOz to the actual weight. Heavier needs less lead. */
function applyWeight(ratio, weightOz, refOz) {
  if (!weightOz || weightOz <= 0) return ratio;
  return ratio * Math.pow(weightOz / refOz, -WEIGHT_EXPONENT);
}

function resolveLeadRatio(lr, { weightOz, targetDepthFt }) {
  if (lr == null) return 4.0;
  // A plain number is a ratio quoted at refOz (default 1oz); scale by weight.
  if (typeof lr === 'number') return applyWeight(lr, weightOz, 1.0);
  if (lr.base != null) return applyWeight(lr.base, weightOz, lr.refOz ?? 1.0);
  if (lr.byWeightOz) {
    const pts = lr.byWeightOz;
    if (weightOz == null) return pts[Math.floor(pts.length / 2)][1];
    let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - weightOz) < Math.abs(best[0] - weightOz)) best = p;
    return best[1];
  }
  if (lr.byDepthFt) {
    for (const [cap, v] of lr.byDepthFt) if (cap == null || targetDepthFt <= cap) return v;
  }
  return 4.0;
}

/**
 * Feet of lead to put the lure at targetDepthFt. Replaces autoCalculateLead()'s
 * substring matching on the display name with a type lookup plus weight.
 */
/**
 * WHAT A BAIT RUNS ON HIS RODS, where he has said and it is not what the box says: his word over the maker's, by the
 * bait's id. Ryan, 2026-12-02, of his Black Gold Deep Hit Stick 12s (the box: 26-33 ft), after the plan took them off
 * every leg over a 20 ft floor: "we need to fix that the app sees the hit sticks at 26-33ft... i know thats what the box
 * says but my experience is that they run somewhere 17-20ish or so... which is perfect for the water". (On 8/30, of the
 * crankbaits: "my experience is that most of them run more shallow than they say they do".)
 */
export const HIS_RUNNING_DEPTH_FT = Object.freeze({
  cb_hitstick_12: Object.freeze({ min: 17, max: 20 }),
});

/** {min, max} he has said this bait runs on his rods, or null. */
export function hisRunningDepthFt(lure) {
  const d = lure && lure.id ? HIS_RUNNING_DEPTH_FT[lure.id] : null;
  return d ? { min: d.min, max: d.max } : null;
}

/**
 * THE DEPTH ON THIS BAIT'S BOX, or its type's band when it has none of its own (his own word first: hisRunningDepthFt()).
 *
 * A type's `ratedDepth` is a band for every bait of that kind. Since 2026-11-22 a bait he has BY NAME can carry the
 * maker's own number as `ratedDepthFt` (tackle-inventory.js, looked up for each one), and that number is the one that
 * describes the bait on his rod: a Deep Hit Stick 12 is rated 26-33 ft and a Bandit Walleye Deep 23-27, and both are
 * `crankbait_dd4`. Every place that reads a rated depth asks here, so the two can never disagree.
 */
export function ratedDepthOf(lure) {
  const his = hisRunningDepthFt(lure);
  if (his) return his;
  const own = lure && lure.ratedDepthFt;
  if (own && Number.isFinite(Number(own.min)) && Number.isFinite(Number(own.max))) {
    return { min: Number(own.min), max: Number(own.max) };
  }
  const k = LURE_KNOWLEDGE[lure?.type];
  return (k && k.ratedDepth) || null;
}

/**
 * THE SPEED A BAIT NEEDS TO REACH A DEPTH ON HIS LINE (12/27): the fastest, in tenths of a mph from `fastestMph` down to
 * the bait's own slowest (its `speed.min`, else 1.0), at which it reaches `depthFt` on no more than `maxLeadFt` of line.
 * {mph, leadFt}, or null when it does not get there even at its slowest. Used to lay a day before its sweeps: Ryan, of a
 * day timed at 2 mph and fished at 1.6, "sounds like we need to lay the baits and speeds before we lay the sweeps".
 */
export function speedForDepth(lure, depthFt, { maxLeadFt = 120, fastestMph = 2.0 } = {}) {
  if (!lure || !(Number(depthFt) > 0)) return null;
  const k = LURE_KNOWLEDGE[lure.type] || {};
  const slowest = Number(k.speed && k.speed.min) > 0 ? Number(k.speed.min) : 1.0;
  for (let t = Math.round(fastestMph * 10); t >= Math.round(slowest * 10); t -= 1) {
    const mph = t / 10;
    const lead = leadForDepth(lure, depthFt, mph);
    if (Number.isFinite(lead) && lead > 0 && lead <= maxLeadFt) return { mph, leadFt: lead };
  }
  return null;
}

export function leadForDepth(lure, targetDepthFt, speedMph) {
  // Behind the diver the window is centred on the target like every lead bait's: the diver half a leader above it.
  const diver = diverOf(lure);
  if (diver) {
    const c = diverCurve(diver);
    if (c) {
      const want = Math.max(0, Number(targetDepthFt) - BAIT_BELOW_DIVER_FT / 2);
      return Math.round(Number(c.L0) * Math.exp(want / Number(c.s)));
    }
    const want = Math.max(0, Math.min(Number(targetDepthFt) - BAIT_BELOW_DIVER_FT / 2, Number(diver.divesToFt)));
    return Math.round((Number(diver.atLeadFt) * want) / Number(diver.divesToFt));
  }
  // A charted crank: the line that puts it at this depth on his braid (dive-charts.js), its chart's end at the most.
  const chart = diveChartOf(lure);
  // ON HIS 2 OZ SNAP WEIGHT (1/1/27, dive-charts.js): whole colours from the lure, the weight at 2, inside his 120 ft.
  if (chart && Number(lure.snapWeightOz) > 0 && hasSnapChart(chart)) {
    return snapLeadFt(chart, targetDepthFt, speedMph, hisLine().mm, FISHING_STYLE.rigging?.maxLeadFt ?? 120);
  }
  if (chart) return chartLeadFt(chart, targetDepthFt, hisLine().mm);
  const k = LURE_KNOWLEDGE[lure?.type];
  if (!k) return Math.round(targetDepthFt * 4.0);
  // No amount of line puts a planing bait at a depth. null, so a caller cannot round it into a
  // number -- `resolveLeadRatio` on a null ratio would have produced one.
  if (k.depthMode === 'none') return null;
  if (k.depthMode === 'surface') return 80;                 // flat-line topwater setback
  // A rated bait CANNOT be leaded past its bill. The old autoCalculateLead would
  // happily hand an SR crankbait 76ft of lead for a 20ft target, which buys you
  // nothing but a longer tangle -- it still runs 3-5ft.
  if (k.depthMode === 'rated' && ratedDepthOf(lure)) {
    targetDepthFt = Math.min(targetDepthFt, ratedDepthOf(lure).max);
  }
  // Nor can one that levels off be leaded past where it does: the lead for its ceiling is the most it takes.
  const ceil = levelsOffFt(lure, speedMph);
  if (ceil != null) targetDepthFt = Math.min(targetDepthFt, ceil);
  // A BAIT THAT SINKS BY ITS WEIGHT: the sinker curve (Troll Master's bucktail on his line, 2026-12-27).
  if (k.depthMode === 'lead') return Math.round(sinkerLineFt(sinkerOzOf(lure), speedMph, targetDepthFt));
  const ratio = resolveLeadRatio(k.leadRatio, { weightOz: systemWeightOz(lure), targetDepthFt });
  const sf = k.speedAffectsLead ? speedFactor(speedMph) : 1;
  return Math.round(targetDepthFt * ratio * sf);
}

/**
 * Where this lure actually runs. `rated` returns the printed band regardless of
 * lead. `lead` inverts leadForDepth. `surface` is the top.
 * Returns { min, max, mode, controlledBy }.
 */
export function depthWindow(lure, { speedMph, leadFt } = {}) {
  // BEHIND THE DIVER, the diver sets the depth whatever the bait is (see BAIT_BELOW_DIVER_FT). Read first, so a rated bait's
  // box and a flutter spoon's missing weight never answer for a bait the diver is carrying.
  const diver = diverOf(lure);
  if (diver) {
    const c = diverCurve(diver);
    const by = c
      ? `the ${diver.name || 'diver'} on the line out (Troll Master's numbers for it on his ${hisLine().name}: `
        + `${diverSaid(diver)})`
      : `the ${diver.name || 'diver'} on the line out (the maker's ${diver.divesToFt} ft on ${diver.atLeadFt} ft`
        + `${Array.isArray(diver.mph) ? ` at ${diver.mph[0]}-${diver.mph[1]} mph` : ''})`;
    if (leadFt == null) return { min: null, max: null, mode: 'lead', claimed: false, controlledBy: by };
    const d = diverDepthFt(diver, leadFt);
    return { min: Math.round(d), max: Math.round(d + BAIT_BELOW_DIVER_FT), mode: 'lead', claimed: false,
             // on Troll Master's curve more line is a little deeper: there is no line past which it stops
             diver: diver.name || 'diver', atCeiling: c ? false : Number(leadFt) >= Number(diver.atLeadFt),
             ...(diverSpeedOutside(diver, speedMph) ? { outsideMakerSpeed: true } : {}),
             inlineWeightOz: null, controlledBy: by };
  }
  // A CRANK WITH A MEASURED DIVE CHART (dive-charts.js, 12/31): the line out sets its depth, not its box. The band is
  // the two charted lines' own depths at this line out (his braid between them, the thicker line the shallow end),
  // whole feet outward; past the chart's end, the chart's end. The chart gives no speed, so none is read.
  const chart = diveChartOf(lure);
  // ON HIS 2 OZ SNAP WEIGHT (1/1/27, dive-charts.js snapDepths()): the line out from the lure, the weight clipped at 2
  // colours; the band the chart's 10# XT to his braid; speed read between the chart's. Under 1 colour after the weight
  // it is the crank alone, below.
  if (chart && Number(lure.snapWeightOz) > 0 && hasSnapChart(chart)) {
    const by = `the line out, with the ${ozLabel(lure.snapWeightOz)} snap weight at ${SNAP_AT_COLOURS} colours (Precision Trolling's 50 Plus 2, worked for his ${hisLine().name})`;
    if (leadFt == null) return { min: null, max: null, mode: 'lead', claimed: false, chart: true, snap: true, controlledBy: by };
    const n = snapAfterColours(leadFt);
    if (n >= 1) {
      const s = snapDepths(chart, Math.min(n, 3), speedMph, hisLine().mm);
      return { min: s.min, max: s.max, mode: 'lead', claimed: false, chart: true, snap: true, atCeiling: s.atEnd || n >= 3,
               runsFt: Math.round(s.ft * 10) / 10, inlineWeightOz: null, snapWeightOz: Number(lure.snapWeightOz),
               controlledBy: by, depthFrom: by };
    }
  }
  if (chart) {
    const by = `the line out (${chart.said}, worked for his ${hisLine().name})`;
    if (leadFt == null) return { min: null, max: null, mode: 'lead', claimed: false, chart: true, controlledBy: by };
    const c = chartDepths(chart, leadFt, hisLine().mm);
    return { min: Math.floor(Math.min(c.xt, c.fireline)), max: Math.ceil(Math.max(c.xt, c.fireline)), mode: 'lead',
             claimed: false, chart: true, atCeiling: c.atEnd, runsFt: Math.round(c.ft * 10) / 10,
             inlineWeightOz: null, controlledBy: by,
             depthFrom: `${chart.said}, worked for his ${hisLine().name}` };
  }
  const k = LURE_KNOWLEDGE[lure?.type];
  if (!k) return { min: null, max: null, mode: 'unknown', claimed: false, controlledBy: 'unknown' };
  // A bait that planes has no running depth to report, at any lead. Saying null is the answer;
  // the callers already treat a non-finite max as "cannot place this" -- see capBaitDepth().
  if (k.depthMode === 'none') {
    return { min: null, max: null, mode: 'none', claimed: false,
             controlledBy: 'nothing — this bait is not trolled and planes at trolling speed',
             reason: 'it is a cast-only bait: at trolling speed it planes instead of sinking, '
                   + 'so it has no running depth and no lead puts it at one' };
  }

  // A BAIT THAT NEEDS A WEIGHT AND HAS NONE IS NOT A BAIT AT A DEPTH.
  //
  // This is a separate answer from 'none' on purpose, because the two need opposite responses. A
  // Fluke planes and there is nothing to be done about it — the honest reply is "wrong bait". A
  // flutter spoon planes only because the weight is missing, and the reply is a thing Ryan can
  // do on the water: clip the weight on. Collapsing them would have turned a fixable rig into a
  // refusal, which is the failure this file already names elsewhere as correcting a bait into
  // something it is not.
  if (k.requiresInlineWeight && !(Number(lure?.inlineWeightOz) > 0)) {
    return { min: null, max: null, mode: 'needs_weight', claimed: false,
             controlledBy: 'an inline trolling weight it has not been given',
             reason: `a ${k.label.toLowerCase()} is a planing surface — that is what makes it `
                   + 'flutter — so with nothing ahead of it on the line it rides just under the '
                   + 'top whatever the lead. It fishes behind an inline trolling weight or it '
                   + 'does not fish' };
  }
  if (k.depthMode !== 'lead') {
    const d = ratedDepthOf(lure) || { min: 0, max: 1 };
    // A RATED DEPTH CAME OFF A BOX. NOTHING HERE MEASURED IT.
    //
    // Ryan, 2026-08-30: "the only lure i have that has an actual max depth is the crankbaits...
    // it doesn't matter how much line you let out or how fast you go they aren't going to go
    // much deeper than their spec... and my experience is that most of them run more shallow
    // than they say they do."
    //
    // The max is respected already -- leadForDepth() clamps to it and capBaitDepth() refuses to
    // lift a rated bait by shortening the lead. What was missing is that the pair is an
    // UNCERTAINTY, and which end of it to read depends on the question:
    //
    //   will it drag the bottom?      assume it makes `max`. Pessimistic, and it saves the lure.
    //   is it down with the fish?     count on `min`. A DD3 gets credit for 20 ft, not 25.
    //
    // No shrink factor is invented for "runs shallower than they say", and none can be: he has
    // no way to measure it either -- "my sonar isn't going to show where my bait is... i do not
    // have live sonar". The rated pair already spans it, so reading the shallow end when placing
    // a bait among fish uses his own numbers rather than one of mine.
    //
    // `claimed` is how a reader tells the two apart. A lead-controlled bait's window is computed
    // from lead, speed and weight and is marked false; this one is a manufacturer's word.
    return { ...d, mode: k.depthMode, claimed: true,
             controlledBy: k.depthMode === 'surface' ? 'surface' : 'the lure itself' };
  }
  if (leadFt == null) {
    return { min: null, max: null, mode: 'lead', controlledBy: 'lead length + speed + weight' };
  }
  const sf = speedFactor(speedMph);
  // The sinker curve read straight: how deep this much lead runs on this much line at this speed.
  const lo = sinkerDepthFt(sinkerOzOf(lure), speedMph, leadFt);
  const ceil = levelsOffFt(lure, speedMph);
  const d = Math.round(ceil != null ? Math.min(lo, ceil) : lo);
  // NAME THE RIG IN THE ANSWER. "lead length + speed + weight" was true and unreadable: it is
  // the sentence that let a depth computed for a weighted spoon be printed beside the spoon's
  // own 3/4oz and leave Ryan to ask which one it meant. When there is a weight on the line, the
  // string says so, and every warning built on `controlledBy` says so with it.
  const inline = Number(lure?.inlineWeightOz);
  const rigged = Number.isFinite(inline) && inline > 0;
  // A bait at its ceiling is there however much more line goes out: its deep end is the ceiling, not two past it.
  // (within half a foot: the search stops a hair under a ceiling the lead was worked out for)
  const atCeil = ceil != null && lo >= ceil - 0.5;
  return { min: Math.max(0, d - (atCeil ? 4 : 2)), max: atCeil ? d : (ceil != null ? Math.min(d + 2, Math.round(ceil)) : d + 2), mode: 'lead', claimed: false,
           ...(ceil != null ? { levelsOffFt: ceil, atCeiling: atCeil } : {}),
           inlineWeightOz: rigged ? inline : null,
           controlledBy: rigged
             ? `lead length + speed + the ${ozLabel(inline)} inline weight ahead of it`
             : 'lead length + speed + weight',
           // where the number comes from, for anything that says it: an estimate, not a measurement on his boat
           depthFrom: LURE_KNOWLEDGE[lure?.type]?.sinksAs
             ? `Troll Master's bucktail on his ${hisLine().name}, set to his own reading of this bait (${LURE_KNOWLEDGE[lure.type].sinksAs.said})`
             : `Troll Master's bucktail on his ${hisLine().name}, for this much weight`,
           speedFactor: sf };
}

/**
 * The head range for a bait of this length: where the picker starts and where it must stop.
 * Returns null for a type that has no such rule, so a caller cannot mistake "no rule" for a
 * range it can filter against.
 */
export function jigheadRangeOz(lengthIn, type = 'swimbait_paddle') {
  const table = LURE_KNOWLEDGE[type]?.jigheadOzByLengthIn;
  if (!table) return null;
  // An unknown length gets the LAST band, which is the most permissive. That is deliberate: the
  // cap exists to stop the app tearing a bait apart, and it cannot judge a bait it cannot
  // measure. Every paddle tail in the inventory declares `lengthIn`; the parity check enforces it.
  const band = lengthIn == null
    ? table[table.length - 1][1]
    : (table.find(([bound]) => bound == null || lengthIn <= bound) || table[table.length - 1])[1];
  return { startOz: band[0], maxOz: band[1] };
}

/**
 * Which jighead to clip on a paddle tail, and how much lead it then needs.
 *
 * ONE RULE: start at the head Ryan would reach for on a bait that length, go heavier only to
 * reach the depth inside the lead budget, stop at the hook-size cap.
 *
 * It never goes lighter than `startOz` on its own. A lighter head is legal -- he said so -- but
 * the only thing it buys is action, and action is his judgement, not the app's arithmetic. What
 * it costs IS arithmetic, the sinker curve's (2026-12-27): at 2 mph a 1oz head reaches 10 ft on
 * about 60 ft of line, a 1/2oz on about 210, a 1/4oz on no line he runs.
 *
 * When the cap is what stops you, `cappedBy` is 'length' and the fix is a LONGER bait. Reporting
 * that as "cannot reach depth" would send you looking for more weight, which is the exact thing
 * that destroys the bait.
 *
 * @param {object} swimbait          inventory entry; needs `type` and `lengthIn`
 * @param {number} targetDepthFt     where the bait has to run
 * @param {number} speedMph
 * @param {object} opts
 * @param {number[]} opts.jigheads   THE BOX. Required -- `JIGHEADS_OWNED_OZ` from
 *                                   tackle-inventory.js. This file holds no copy of it on
 *                                   purpose: a copy is what the six deleted per-lure
 *                                   `jigWeights` arrays were, and all six had drifted.
 * @param {number} [opts.maxLeadFt=120]
 */
export function jigheadForSwimbait(swimbait, targetDepthFt, speedMph, opts = {}) {
  // Returns null for anything that is not a paddle tail. Without this the function defaults the
  // type and happily prices a jighead for a crankbait -- and the caller in spread-builder, which
  // uses a truthy result to override the lead, would then hand every lure in the box a
  // swimbait's lead.
  const range = jigheadRangeOz(swimbait?.lengthIn, swimbait?.type || 'swimbait_paddle');
  if (!LURE_KNOWLEDGE[swimbait?.type]?.jigheadOzByLengthIn || !range) return null;

  // NO BOX IS NOT AN EMPTY BOX. Defaulting here is how the owned list came to exist in two
  // places; saying so out loud is how a caller that forgot finds out.
  const heads = [...(opts.jigheads || [])].sort((a, b) => a - b);
  if (!heads.length) {
    return { weightOz: null, leadFt: null, range, cappedBy: 'no jigheads',
             note: 'jigheadForSwimbait was not given the box — pass JIGHEADS_OWNED_OZ' };
  }

  const maxLeadFt = opts.maxLeadFt ?? 120;
  // CARRY THE INLINE WEIGHT THROUGH. Ryan runs "a 1/2 oz jighead with a 4inch swimbait" behind a
  // 2oz weight; pricing the head against a bare bait picks a heavier head than the rig needs and
  // asks for a longer lead than the rig needs to reach the same depth.
  const lead = (w) => leadForDepth({ type: swimbait.type, weightOz: w,
                                     inlineWeightOz: swimbait.inlineWeightOz,
                                     // and the diver: behind it the head is for the bait's action, not its depth
                                     ...(swimbait.diver ? { diver: swimbait.diver } : {}) },
                                   targetDepthFt, speedMph);

  const usable = heads.filter((w) => w >= range.startOz && w <= range.maxOz);
  if (!usable.length) {
    // The box has nothing in the band at all. Say which end, because they mean opposite things.
    const tooLight = heads.every((w) => w < range.startOz);
    return { weightOz: null, leadFt: null, range,
             cappedBy: tooLight ? 'box' : 'length',
             note: tooLight
               ? `nothing in the box reaches ${range.startOz}oz for a ${swimbait.lengthIn}" bait`
               : `${range.maxOz}oz is the most a ${swimbait.lengthIn}" bait will carry and the box starts above it` };
  }

  for (const w of usable) {
    const l = lead(w);
    if (Number.isFinite(l) && l <= maxLeadFt) {
      return { weightOz: w, leadFt: l, range, cappedBy: null, note: null };
    }
  }

  // Nothing inside the band gets there on the lead available. The heaviest legal head is the
  // best the bait can do, and what stopped it is the cap when a heavier head exists in the box.
  const w = usable[usable.length - 1];
  const cappedByLength = heads.some((h) => h > range.maxOz);
  return {
    weightOz: w, leadFt: lead(w), range,
    cappedBy: cappedByLength ? 'length' : 'lead',
    note: cappedByLength
      ? `${range.maxOz}oz is the most a ${swimbait.lengthIn}" bait will carry — go to a longer swimbait for ${targetDepthFt}ft`
      : `even ${w}oz needs more than ${maxLeadFt}ft of lead at ${targetDepthFt}ft`
  };
}

/** True when depth comes from lead rather than from the lure. */
export function isLeadControlled(lure) {
  return LURE_KNOWLEDGE[lure?.type]?.depthMode === 'lead' || !!diveChartOf(lure);
}

/**
 * Can this lure be put at this depth, at this speed, within the lead you are
 * willing to run? Returns what stops you, if anything.
 *
 * This replaces "is the boat speed inside the lure's window?" as the feasibility
 * question, because for everything except a lipped bait the speed window was never
 * the real constraint.
 */
export function canReachDepth(lure, depthFt, speedMph, { maxLeadFt, jigheads } = {}) {
  const k = LURE_KNOWLEDGE[lure?.type];
  if (!k) return { ok: false, limitedBy: 'unknown lure type' };

  if (k.speedIsHardLimit && speedMph > k.speed.max) {
    return { ok: false, limitedBy: 'speed',
             detail: `${k.label} runs outside its rated depth above ${k.speed.max}mph` };
  }
  if (k.depthMode === 'none') {
    return { ok: false, leadFt: null, limitedBy: 'not a trolling bait',
             detail: `${k.label} planes at trolling speed — it has no running depth to reach` };
  }
  if (k.depthMode === 'surface') return { ok: depthFt <= 2, leadFt: 80, limitedBy: null };
  // A charted crank reaches anything down to its chart's end on his braid, on the line the chart gives for it.
  const chart = diveChartOf(lure);
  // On his 2 oz snap weight: as deep as 3 colours after it, or what his line out allows (dive-charts.js).
  if (chart && Number(lure.snapWeightOz) > 0 && hasSnapChart(chart)) {
    const most = maxLeadFt != null ? maxLeadFt : Infinity;
    const n = snapMostColours(most);
    if (n < 1) return { ok: false, leadFt: null, limitedBy: 'lead', detail: `needs more than ${most}ft of line for the snap weight` };
    const deepest = snapDepths(chart, n, speedMph, hisLine().mm);
    if (depthFt > deepest.ft + 0.5) {
      return { ok: false, leadFt: deepest.totalFt, limitedBy: n < 3 ? 'lead' : 'chart',
               detail: `${lure.name || chart.name} on the snap weight gets about ${Math.round(deepest.ft)} ft on ${deepest.totalFt}ft `
                 + `of line${n < 3 ? `, the most inside ${most}ft` : ', the end of its chart'}` };
    }
    return { ok: true, leadFt: snapLeadFt(chart, depthFt, speedMph, hisLine().mm, most), limitedBy: null };
  }
  if (chart) {
    const top = chartDeepest(chart, hisLine().mm);
    if (depthFt > top.ft) {
      return { ok: false, leadFt: Math.round(top.leadFt), limitedBy: 'chart',
               detail: `${lure.name || chart.name} gets no deeper than about ${Math.round(top.ft)} ft on his line however `
                 + `much is out (the end of its chart: ${chart.said})` };
    }
    const lead = chartLeadFt(chart, depthFt, hisLine().mm);
    if (maxLeadFt != null && lead > maxLeadFt) {
      return { ok: false, leadFt: lead, limitedBy: 'lead',
               detail: `needs ${lead}ft of line, limit is ${maxLeadFt}ft` };
    }
    return { ok: true, leadFt: lead, limitedBy: null };
  }
  if (k.depthMode === 'rated') {
    const rd = ratedDepthOf(lure);
    const within = depthFt >= rd.min && depthFt <= rd.max;
    return { ok: within, leadFt: leadForDepth(lure, depthFt, speedMph),
             limitedBy: within ? null : 'rating',
             detail: within ? null : hisRunningDepthFt(lure) ? `${lure.name} runs ${rd.min}-${rd.max}ft on your rods`
               : `${lure.ratedDepthFt ? lure.name : k.label} is rated ${rd.min}-${rd.max}ft` };
  }
  // A PADDLE TAIL HAS NO WEIGHT UNTIL A HEAD IS ON IT, and this is the filter that decides
  // whether the bait is OFFERED at all. Ryan, 2026-08-30, on a plan full of baits that could not
  // work: "so they shouldn't be offered in the first place... that means that the model is not
  // being told the right things." Priced as a bare inventory entry, `weightOz` is null,
  // `applyWeight` short-circuits, and a 3.8" swimbait claims the reach of a 1oz head -- 30 ft
  // inside a 120 ft lead, when the heaviest head it can carry is 1/2oz and needs 148 ft to get
  // there. Ask the picker, the same one the plan and the Spread tab use.
  const fit = jigheads && jigheadForSwimbait(lure, depthFt, speedMph, { jigheads, maxLeadFt });
  if (fit && fit.weightOz != null) {
    if (fit.cappedBy) {
      return { ok: false, leadFt: fit.leadFt, jigheadOz: fit.weightOz,
               limitedBy: fit.cappedBy === 'length' ? 'hook size' : 'lead', detail: fit.note };
    }
    return { ok: true, leadFt: fit.leadFt, jigheadOz: fit.weightOz, limitedBy: null };
  }

  const ceil = levelsOffFt(lure, speedMph);
  if (ceil != null && depthFt > ceil) {
    return { ok: false, leadFt: leadForDepth(lure, ceil, speedMph), limitedBy: 'levels off',
             detail: `${k.label} levels off at about ${ceil} ft at ${speedMph} mph however much line is out — slower goes deeper` };
  }
  const leadFt = leadForDepth(lure, depthFt, speedMph);
  if (maxLeadFt != null && leadFt > maxLeadFt) {
    return { ok: false, leadFt, limitedBy: 'lead',
             detail: `needs ${leadFt}ft of lead, limit is ${maxLeadFt}ft — slow down or go heavier` };
  }
  return { ok: true, leadFt, limitedBy: null };
}

/* ==============================================================================================
 * THE LURE ONLY KNOWS THE WATER IT IS MOVING THROUGH.
 *
 * Every `speed` window above is a speed THROUGH THE WATER, because that is the only speed a bait
 * responds to -- the lip bites on water, the tail kicks against water, the blade spins in water.
 * On still water that is also the number on the GPS, and the distinction never had to be made.
 *
 * On a river it is the whole problem. Going UPSTREAM the water runs past the bait at the boat's
 * ground speed PLUS the current; coming back down, MINUS it. So one number on the screen is two
 * different presentations on the two halves of the day, and the app held 2.0 mph for both.
 *
 * MEASURED ON HIS OWN BOX, at the Congaree's median 0.84 mph, holding 2.0 on the GPS: the bait sees
 * 2.84 going up and 1.16 coming back. 49 of his 57 rated baits are OVER-DRIVEN upstream and 55 are
 * UNDER-SPEED downstream. At the 2.5 he prefers, NOTHING in the box is inside its window going up.
 *
 * Ryan, 2026-09-17, on how he does this now: "gps and watching if the lures are blowing out or
 * not... i have to really watch it going up river... i like to troll at 2-2.5mph but at current
 * that may be way too fast for some baits." He is doing the correction by eye, on the water, one
 * glance at a time. The two functions below are the app doing it for him.
 * ============================================================================================== */

/**
 * THE GROUND SPEEDS THAT HOLD A BAIT IN ITS OWN WINDOW, each way along a current.
 *
 * @param {object} speed       {min, ideal, max} through the water -- LURE_KNOWLEDGE[type].speed,
 *                             or a shared window from sharedSpeedWindow() below
 * @param {number} currentMph  the current along the line, unsigned
 * @returns {?{up: ?object, down: ?object}} {min, ideal, max} over the GROUND for each direction, or
 *          null for a direction that cannot be held at all -- when the current alone is faster than
 *          the bait's top speed, the boat would have to travel backwards over the ground to slow it
 *          down. Null overall when there is no window to convert.
 */
export function gpsWindowFor(speed, currentMph) {
  if (!speed || !Number.isFinite(Number(speed.min)) || !Number.isFinite(Number(speed.max))) return null;
  // NULL IS NOT ZERO. `currentMph` is null when the pack could not measure one -- tidal, no gauge,
  // no charted cross-section -- and `Number(null)` is a finite 0, which would quietly turn "we do
  // not know" into "there is no current" and print a GPS band as if it were the bait's own.
  if (currentMph == null || currentMph === '') return null;
  const c = Number(currentMph);
  if (!Number.isFinite(c)) return null;
  const r = (x) => Number(x.toFixed(1));
  const ideal = Number.isFinite(Number(speed.ideal)) ? Number(speed.ideal) : Number(speed.min);
  // Upstream the water runs at ground + current, so the ground speed is the water speed LESS the
  // current. The floor is clamped at zero because a negative ground speed is not a speed; the
  // CEILING is not, because a ceiling at or below zero is the refusal this returns null for.
  const band = (sign) => {
    const lo = Number(speed.min) - sign * c, hi = Number(speed.max) - sign * c;
    if (hi <= 0) return null;
    return { min: r(Math.max(0, lo)), ideal: r(Math.max(0, ideal - sign * c)), max: r(hi) };
  };
  return { up: band(+1), down: band(-1) };
}

/**
 * TWO RODS SHARE ONE BOAT, AND THEREFORE ONE SPEED.
 *
 * The pair in the water has to be trolled at the same ground speed, so the speed the app holds is
 * the OVERLAP of what the two baits want, not either one's own best. This is the reason bait choice
 * stays a real judgement after the app took the speed over: picking a pair whose windows do not
 * meet is a decision that costs one of them.
 *
 * WHERE THEY DO NOT MEET, THE SLOWER BAIT'S CEILING GOVERNS, and the reason is his: a bait driven
 * past its top speed BLOWS OUT and fishes nothing, while a bait under its window still swims -- the
 * presentation is dull, not absent. So the app holds the lower of the two ceilings, reports the
 * conflict, and the faster bait is the one running below its best.
 *
 * @param {object[]} speeds  {min, ideal, max} windows, one per bait in the water; nulls are skipped
 * @returns {?{min, ideal, max, overlap, needsAtLeast, n}} the shared window through the water.
 *          `overlap: false` collapses min/ideal/max onto the governing ceiling so every caller's
 *          arithmetic stays valid, and `needsAtLeast` is the floor that could not be met.
 */
export function sharedSpeedWindow(speeds) {
  const ws = (Array.isArray(speeds) ? speeds : [speeds])
    .filter((s) => s && Number.isFinite(Number(s.min)) && Number.isFinite(Number(s.max)));
  if (!ws.length) return null;
  const r = (x) => Number(x.toFixed(2));
  const min = Math.max(...ws.map((s) => Number(s.min)));
  const max = Math.min(...ws.map((s) => Number(s.max)));
  const idealOf = (s) => (Number.isFinite(Number(s.ideal)) ? Number(s.ideal) : Number(s.min));
  if (min > max) {
    return { min: r(max), ideal: r(max), max: r(max), overlap: false,
             needsAtLeast: r(min), n: ws.length };
  }
  // EACH BAIT AS NEAR ITS OWN BEST AS ONE SPEED ALLOWS: the mean of the ideals, clamped into the
  // shared band. Every ideal lies inside the band when the windows overlap, so the mean does too
  // and the clamp only fires on a window whose own ideal sits outside its own min/max.
  const mean = ws.reduce((t, s) => t + idealOf(s), 0) / ws.length;
  return { min: r(min), ideal: r(Math.min(max, Math.max(min, mean))), max: r(max),
           overlap: true, needsAtLeast: null, n: ws.length };
}


/* ==============================================================================================
 * TERMINAL CONNECTION — whether a lure may hang off a swivel snap.
 *
 * This is not a preference and it is not about convenience. Ryan, 2026-08-07:
 *
 *   "certain lures should not have a swivel snap added to them because the weight and the extra
 *    metal messes with it... crankbaits, topwater, spinnerbaits, buzz baits... lipless crankbaits
 *    it effect less... for the swivel snap i use those with A-rig, spoons, the spoon trolling rig
 *    that has a trolling weight tied on, blade baits, bladed jigs (chatterbait), bucktails"
 *
 * The snap adds mass and hardware right at the nose, which kills the action of anything that
 * swims on its own lip or blade. So it is a property of the LURE, and the app can enforce it
 * rather than hoping the model remembers.
 *
 * WHY IT MATTERS TO A PLAN: four of the six rods carry a 20 lb fluoro leader and two carry swivel
 * snaps, permanently. A lure that cannot take a snap must therefore be TIED to one of the four,
 * and changing it later costs a knot. Which two rods end up in the water is a consequence of this
 * — pick two deep divers and the snap rods sit behind the seat all day; pick a spoon and an A-rig
 * and the leader rods do.
 *
 *   'snap'  — fine on a swivel snap. May go on either kind of rod.
 *   'tie'   — must be tied direct. Leader rods only.
 *   'either'— the snap measurably affects it less. Ryan said this of lipless crankbaits only.
 *
 * Every type in the inventory as of 2026-08-07 has been ruled on by Ryan directly. Anything ADDED
 * later and not listed defaults to 'tie', which is the safe direction: tying a lure on never
 * hurts how it swims, and clipping the wrong one does. `unratedTypes()` names any such gaps so
 * they get answered rather than quietly assumed.
 * ============================================================================================ */

export const TERMINAL_CONNECTION = {
  // Ryan's snap list, verbatim: A-rig, spoons, the spoon trolling rig with a trolling weight tied
  // on, blade baits, bladed jigs (chatterbait), bucktails.
  umbrella_rig: 'snap',

  // THE SNAP HOLDS THE WEIGHT, NOT THE SPOON — which is why Ryan's list above says "the spoon
  // trolling rig that has a trolling weight tied on" rather than "the spoon". A trolling weight
  // is therefore snap-legal in its own right, and so is anything tied to the leader behind one:
  // Ryan, 2026-09-14, on the spare, "the last 2 oz weight i have tied to a swivel snap that
  // could be used with whatever other lure like a lipless or even a standard crankbait."
  //
  // That is NOT wired into `seatRods()` yet and MAX_TIE_ONLY is untouched. It would loosen a
  // constraint Ryan set himself, and loosening it quietly is how you end up on the water with
  // five baits that all need a knot. It is written down here, where the rule lives, so it gets
  // decided rather than assumed.
  trolling_weight: 'snap',
  spreader: 'snap',            // his main line goes to its top swivel; hardware, like the weight
  diver: 'snap',               // his, 12/10: on a snap rod "just like I do the trolling weights"
  flutter_spoon: 'snap',
  spoon_casting: 'snap',
  blade_vibe: 'snap',
  chatterbait: 'snap',
  bucktail: 'snap',

  // "crankbaits, topwater, spinnerbaits, buzz baits" — buzzbaits live under topwater_cast here.
  crankbait_sr: 'tie', crankbait_mr: 'tie', crankbait_squarebill: 'tie',
  crankbait_dd1: 'tie', crankbait_dd2: 'tie', crankbait_dd3: 'tie', crankbait_dd4: 'tie',
  topwater_troll: 'tie', topwater_cast: 'tie',
  spinnerbait: 'tie',

  // "lipless crankbaits it effect less"
  lipless: 'either',

  // Ruled on individually, 2026-08-07, going down the inventory.
  cast_only: 'tie',            // Senko, plastic worm, creature bait, fluke
  jig_finesse_ned: 'tie',
  jig_football: 'tie',
  inline_spinner: 'snap',      // Rooster Tail
  jighead: 'snap',             // "those go with swimbaits so swivel snap"
  swimbait_paddle: 'snap',     // same answer as the jigheads they ride on
  marabou_jig: 'snap',         // "just a weird spoon to me lol"
  popping_cork: 'snap',
  road_runner: 'snap',
  underspin: 'snap',
  vertical_jig: 'snap',
};

/**
 * The hardware in his box: what carries a bait or takes it down, never a bait itself. One list, read by the three places that
 * keep hardware out of the bait rules, so the diver he bought 12/10 could not be added to two of them and missed in the third.
 */
const HARDWARE_TYPES = new Set(['jighead', 'trolling_weight', 'snap_weight', 'spreader', 'diver']);
function isHardwareType(type) { return HARDWARE_TYPES.has(type); }

/**
 * THE CONSTRAINT THAT ACTUALLY BITES. Ryan, 2026-08-07:
 *
 *   "honestly i am going to choose the rod and put the right bait on it... the only way this can
 *    get screwed up is if you try to do 6 things that all should be direct tie... that would
 *    require me to cut off the swivel snap, tie on a leader, and then tie the leader to the lure
 *    — prefer not to do that on the water... night before different story."
 *
 * Four leader rods and two snap rods. So a loadout is legal as long as no more than FOUR of the
 * six lures must be tied direct; the other two can be anything, because a snap rod will take a
 * snap-friendly lure and a leader rod will take anything at all. Five ties means cutting a snap
 * off in a moving kayak.
 *
 * SINCE 2026-12-27 THREE: R3 carries a snap at the end of its leader ("to make changing the bucktail or other lures like
 * easier", "but i wouldn't want to put a crankbait there"), so three leader rods and three snap rods (ROD_RIG in
 * plan-prompt.js).
 */
export const MAX_TIE_ONLY = 3;

/* ==================================================================================================
 * THE OXYGEN FLOOR IS A FLOOR. IT IS NOT A TARGET.
 *
 * THE FIRST VERSION OF THIS FUNCTION, WRITTEN AND SHIPPED 2026-09-14, WAS WRONG IN THE WORST WAY
 * AVAILABLE: it asked "can this bait REACH 16.4 ft" and threw out everything that could not.
 *
 * Ryan, within the hour: "are you saying that topwater for striper is not a viable method... you
 * have now made it impossible for the app to suggest topwater first thing in the morning when that
 * is the best time for striper to be caught on topwater or a squarebill or even on the MR
 * crankbait".
 *
 * He is right and the error is exactly the one the sentence before it made. "Nothing lives below
 * 16.4 ft" had been read as "fish shallow of 16.4 ft", i.e. anywhere at all above it, and the day
 * came back at 2-12 ft over forty feet of water. I corrected that by requiring every bait to
 * reach 16.4 ft -- which is the same misreading flipped over, and it deleted the entire top of a
 * column that is fully oxygenated and full of fish at first light.
 *
 * A MEASURED OXYGEN FLOOR CONSTRAINS ONE DIRECTION ONLY. It says nothing holds BELOW it. It says
 * nothing whatever about where in the water above it the fish are, and that is a question of hour,
 * light, bait and season that no cast can answer.
 *
 * So this eliminates two things and no others, and both are unconditional:
 *
 *   A BAIT THAT CANNOT BE TROLLED. Ryan's own inventory, and his own words on the fluke: "if it
 *   is weightless you think a fluke at 2mph is even going to sink?" It does not. It planes, and a
 *   troll rod carrying one is a rod fishing nothing.
 *
 *   A BAIT THAT ONLY FISHES BELOW THE FLOOR. A DD4 rated 25 ft and down, on a lake with no oxygen
 *   under 19.7 ft, is working dead water on every pass no matter what else is true. That is what
 *   a measured floor rules out, and it is the only thing it rules out.
 *
 * A topwater is IN the oxygenated column -- at the very top of it. So is a squarebill. So is an
 * MR crankbait. Whether they are the right call at nine in the morning is a fishing judgement
 * about light and bait, and the app does not own it and must not pre-empt it by deletion.
 *
 * IT STILL RANKS NOTHING. It reports what band each bait covers and what the lead costs, so the
 * reader can put a bait where the fish are. Which bait, and when, is the fisherman's call.
 * ================================================================================================ */

/**
 * @param {object[]} inventory   TACKLE_INVENTORY (or any subset)
 * @param {object} o
 * @param {number} [o.oxygenFloorFt]  measured deepest oxygenated water; only rules out baits that
 *                                    cannot fish ABOVE it. Omit and nothing is ruled out by depth.
 * @param {number} [o.speedMph=2.0]
 * @param {number} [o.maxLeadFt=120]
 * @param {number} [o.inlineWeightOz]
 * @returns {{legal: object[], refused: {name, why}[]}}
 */
export function trollableBaits(inventory, o = {}) {
  const floor = Number(o.oxygenFloorFt);
  const hasFloor = Number.isFinite(floor) && floor > 0;
  // ── A SPEED PER BAIT, WHERE THE CALLER HAS ONE ────────────────────────────────────────────────
  //
  // On still water the boat holds ONE speed and every bait in the box is priced at it, which is what
  // `speedMph` has always been. On a river it cannot be: the app sets the ground speed FROM the bait
  // so the bait sees its own best THROUGH THE WATER -- see gpsWindowFor() above -- so the lead and
  // the depth reported here have to be computed at that speed. Priced at a day-wide 2.0 the box
  // quotes a lead nobody will be running, on the one water where the number differs most.
  //
  // `speedMphFor(type)` is how a caller says "ask me, per bait". Absent is the old behaviour exactly.
  const oneSpeed = Number(o.speedMph) || 2.0;
  const speedFor = typeof o.speedMphFor === 'function'
    ? (type) => (Number(o.speedMphFor(type)) || oneSpeed)
    : () => oneSpeed;
  const maxLeadFt = Number(o.maxLeadFt) || 120;
  const legal = [], refused = [];

  for (const bought of (inventory || [])) {
    if (!bought || !bought.type) continue;
    // Hardware that carries a bait is not a bait. Ryan on why jigheads take a snap: "those go with
    // swimbaits so swivel snap". Skipped, not refused -- a refusal is for a bait that could have
    // been considered.
    if (isHardwareType(bought.type)) continue;
    const say = (why) => refused.push({ name: bought.name, type: bought.type, why });

    // THE REASON IS THE RULE, NOT A GUESS ABOUT BUOYANCY. This said "it planes at trolling speed
    // instead of sinking" about everything cast-only, which is true of a weightless fluke and
    // false of a popper -- a popper floats on purpose and is cast-only because the POP is the rod.
    // Ryan's rule says which it is, so the refusal quotes the rule.
    if (!bought.trollable) {
      if (!bought.castable) continue;
      const src = actionSourceFor(bought.id);
      say(src === 'the rod'
        ? 'cast only — its action comes from the rod, not from being towed: a varied retrieve or a '
          + 'rod motion is what makes it work, and no rigging replaces that'
        : 'cast only — nobody has ruled on whether this one works off the pull, so it stays off '
          + 'the troll rods until somebody does');
      continue;
    }
    const k = LURE_KNOWLEDGE[bought.type];
    if (!k) { say('no behaviour is recorded for this type'); continue; }

    let lure = requiresInlineWeight(bought.type) && !(Number(bought.inlineWeightOz) > 0)
      ? { ...bought, inlineWeightOz: Number(o.inlineWeightOz) || null } : bought;

    // A SOFT PLASTIC ON A HEAD HAS NO MASS UNTIL THE HEAD IS ON IT, and once flukes and speedworms
    // joined the paddle tails under this type there were seven entries here with `weightOz: null`
    // and three different length caps. Unfitted they all quoted the SAME lead -- a 3.5" fluke and a
    // 7" speedworm cannot carry the same head, so one number for both is wrong in the direction
    // Ryan reads. `jigheadForSwimbait` is the picker that has priced every paddle tail since
    // 2026-08-30; the box comes in as an argument, because this file keeps no copy of it.
    if (Array.isArray(o.jigheads) && o.jigheads.length
        && k.jigheadOzByLengthIn && !(Number(lure.weightOz) > 0)) {
      const fit = jigheadForSwimbait(lure, hasFloor ? floor : 20, speedFor(bought.type),
                                     { jigheads: o.jigheads, maxLeadFt });
      if (fit && Number(fit.weightOz) > 0) lure = { ...lure, weightOz: fit.weightOz };
    }

    // ── A RATED BAIT COVERS THE BAND ON ITS BOX AND NOTHING MOVES IT ──────────────────────────
    if ((k.depthMode === 'rated' && !diveChartOf(lure)) || k.depthMode === 'surface') {
      const d = ratedDepthOf(lure) || { min: 0, max: 1 };
      if (hasFloor && d.min > floor) {
        say(`the bill runs it ${d.min}-${d.max} ft and there is no oxygen below ${floor} ft — `
          + 'every pass would be in dead water');
        continue;
      }
      // A SURFACE BAIT HAS A SETBACK, NOT A LEAD-FOR-DEPTH. leadForDepth() returns the flat 80 ft
      // setback for one, and printing that as "80 ft of lead at its deepest" reads like a bait
      // being sunk. It is how far behind the boat it rides, and it is said that way.
      const surface = k.depthMode === 'surface';
      // NO FURTHER BACK THAN HE RUNS. The DD4 went into the prompt as "182 ft of lead at its
      // deepest" -- 35 ft times the working ratio -- and a plan took it at its word: 180 ft on
      // every leg, past the 120 ft he runs. Ryan, 2026-10-02: "Hold them to 120 ft". Where the
      // line is what stops it, the table says so, rather than claiming the box depth is reached.
      const full = leadForDepth(lure, d.max, speedFor(bought.type));
      const held = Number.isFinite(full) && full > maxLeadFt;
      legal.push({ ...bought, covers: [d.min, Math.min(d.max, hasFloor ? floor : d.max)],
                   leadFt: held ? maxLeadFt : full,
                   leadIsLimit: held || undefined,
                   leadIsSetback: surface || undefined,
                   controlledBy: surface ? 'it stays on top' : 'the bill' });
      continue;
    }
    // A BAIT THE RULE SAYS TROLLS, THAT THE APP STILL CANNOT PLACE, IS A KNOWN GAP AND SAYS SO.
    //
    // The fluke is exactly this. Ryan ruled it 'the pull' -- "rig it up with either a belly weight
    // or a jighead and now it does troll" -- but its type is `cast_only`, which it SHARES with the
    // Senko, the worm and the creature bait, and that type is `depthMode: 'none'`. A type named
    // after the conclusion cannot hold two answers. Until it is split, the honest report is that
    // the rule allows it and the depth model cannot yet say where it runs -- not a claim that it
    // does not troll.
    if (k.depthMode === 'none') {
      say(actionSourceFor(bought.id) === 'the pull'
        ? `it trolls when it is ballasted, but its depth is filed under the shared '${bought.type}' `
          + 'type which carries no running depth — the app cannot say where it runs until that '
          + 'type is split per bait'
        : 'it has no running depth at trolling speed');
      continue;
    }

    // ── A LEAD-CONTROLLED BAIT COVERS FROM SHALLOW DOWN TO WHATEVER THE LINE BUDGET REACHES ───
    //
    // It can always be fished shallower by letting out less, so the top of its range is never the
    // binding end and this never refuses one for being too deep-running. What it reports is the
    // DEEPEST it can be put, capped at the floor, because past the floor is dead water.
    const at120 = depthWindow(lure, { speedMph: speedFor(bought.type), leadFt: maxLeadFt });
    if (at120.mode === 'needs_weight') {
      say(`it only fishes behind an inline trolling weight and none was given — ${at120.reason}`);
      continue;
    }
    if (!Number.isFinite(at120.max)) { say('no lead puts this bait at a depth'); continue; }
    // THE LEAD FOR THE DEEPEST IS NOT leadForDepth(deepest). The window is a band either side, so
    // asking for its top edge back returns MORE line than the budget that produced it -- the
    // 1/8oz Road Runner quoted "138 ft of lead" against the 120 ft it was measured at. When the
    // budget is what binds, the lead IS the budget, exactly; only a floor that cuts in shallower
    // needs the maths run again.
    // AND THE FLOOR ONLY CUTS IF THE LINE CAN GET THERE. A bait that needs more line than the
    // 120 he runs to make the floor (the old A-Rig Medium needed 128 ft to make 19.7) has the
    // BUDGET binding, not the floor, and quoting the floor's lead would print a number he cannot
    // let out.
    const toFloor = hasFloor && floor < at120.max
      ? leadForDepth(lure, floor, speedFor(bought.type)) : null;
    const cut = Number.isFinite(toFloor) && toFloor > 0 && toFloor <= maxLeadFt;
    const deepest = cut ? floor : at120.max;
    legal.push({ ...bought, covers: [0, Math.round(deepest * 10) / 10],
                 leadFt: cut ? toFloor : maxLeadFt,
                 inlineWeightOz: lure.inlineWeightOz || null,
                 // THE HEAD THIS BAND ASSUMES, said rather than left implicit. Without it two
                 // entries differing only in length print two different leads for no visible
                 // reason.
                 jigheadOz: (!(Number(bought.weightOz) > 0) && Number(lure.weightOz) > 0)
                   ? lure.weightOz : null,
                 controlledBy: diveChartOf(lure) ? 'the line out (its dive chart)' : 'lead length + speed + weight' });
  }
  return { legal, refused };
}

/**
 * WHAT A BAIT IS, said instead of scored.
 *
 * `presentationSignature` describes a lure physically -- noise, flash, profile, where in the column
 * it swims, what cover it can be worked in. Those are observations about an object. The species,
 * season and clarity tables next to them are 386 numbers nobody measured, and this function does
 * not touch them.
 *
 * It exists so the survivors of `baitsThatReach()` can be handed over as descriptions and the
 * choice can stay with the person holding the rod.
 */
export function describeBait(lureType) {
  const k = LURE_KNOWLEDGE[lureType];
  if (!k) return null;
  const s = k.presentationSignature || {};
  const bits = [];
  if (s.noise) bits.push(s.noise === 'silent' ? 'silent' : s.noise.replace(/_/g, ' '));
  if (s.flash) bits.push(s.flash === 'none' ? 'no flash' : `${s.flash} flash`);
  if (s.profile) bits.push(`${String(s.profile).replace(/_/g, ' ')} profile`);
  if (s.water_column) bits.push(`swims ${String(s.water_column).replace(/_/g, ' ')}`);
  if (k.speed && k.speed.min != null) bits.push(`${k.speed.min}-${k.speed.max} mph`);
  return bits.join(', ') || null;
}

/**
 * WHAT A LURE CHANGE ACTUALLY BUYS — and `presentationSignature` finally having a reader.
 *
 * Ryan, 2026-09-14, on a plan that swapped a 4.6" swimbait for a 3" blade vibe mid-day: "The
 * lure changes make no sense."
 *
 * He was right, and the app already held every fact needed to know it. On 70 ft at 2 mph both
 * baits run 11-15 ft. Both sit in the `middle` of the water column. Both read `baitfish`. Both
 * want 1.4-2.4 mph and ideal 1.8. The swap moved nothing about where the bait is or what it
 * looks like; it changed `noise` from silent to high_vibe and `flash` from low to medium, and it
 * cost a change on the water to do it.
 *
 * `plan-assemble` could not see any of that. Its only test was whether the rod gets used again
 * after the change — a test for a change that is WASTED, not for one that is EMPTY — and there
 * was nothing for a fuller test to read, because `presentationSignature` is declared on thirty
 * types in this file and had zero readers anywhere in the app. Written and addressed to nobody.
 *
 * IT REPORTS, IT DOES NOT JUDGE. The caller warns; it never drops. plan-assemble.js says why, in
 * its own words, about the other validator: "dropping a legitimate change is a worse failure
 * than keeping a marginal one." A swap that only changes noise is a real tactic on a slow day —
 * the point is that the plan has to say that is what it is doing, instead of writing prose about
 * suspended fish and leaving Ryan to work out that nothing moved.
 *
 * @returns {null|{same: string[], differs: string[], depth: {from, to, overlapFt}}}
 */
export function presentationDelta(fromLure, toLure, { speedMph, leadFt } = {}) {
  const a = LURE_KNOWLEDGE[fromLure?.type], b = LURE_KNOWLEDGE[toLure?.type];
  if (!a || !b) return null;
  const sa = a.presentationSignature || {}, sb = b.presentationSignature || {};

  const same = [], differs = [];
  for (const f of ['water_column', 'profile', 'noise', 'flash']) {
    if (sa[f] == null || sb[f] == null) continue;
    (sa[f] === sb[f] ? same : differs).push(f);
  }

  // Speed is a band, not a value: two baits are the same speed answer when you can troll both at
  // one number, which is the only question a two-rod spread can ask.
  const lo = Math.max(a.speed?.min ?? 0, b.speed?.min ?? 0);
  const hi = Math.min(a.speed?.max ?? 99, b.speed?.max ?? 99);
  (hi >= lo ? same : differs).push('speed');

  // A PADDLE TAIL WITH NO HEAD ON IT IS NOT A BAIT AT A DEPTH — the same trap `fitJighead` was
  // written for, sprung again one caller further out. The change validator runs BEFORE
  // capBaitDepth fits anything, so both sides of a swap arrive as bought: `Swimbait 4.6" –
  // Jighead` carries `weightOz: null`, `applyWeight` short-circuits, and the bait gets priced as
  // a 1oz. On the swap that prompted all this that put the swimbait at 16-19 ft against the
  // blade vibe's 11-15, the comparison called the depth CHANGED, and the empty swap sailed
  // through the very test written to catch it.
  //
  // `startOz` is the head the picker starts at, so this is the same head capBaitDepth will fit
  // unless depth forces it heavier — not a number invented here.
  const seat = (l) => {
    if (!l || Number(l.weightOz) > 0) return l;
    const r = jigheadRangeOz(l.lengthIn, l.type);
    return r ? { ...l, weightOz: r.startOz } : l;
  };
  const wa = depthWindow(seat(fromLure), { speedMph, leadFt });
  const wb = depthWindow(seat(toLure), { speedMph, leadFt });
  let overlapFt = null;
  if ([wa.min, wa.max, wb.min, wb.max].every(Number.isFinite)) {
    overlapFt = Math.max(0, Math.min(wa.max, wb.max) - Math.max(wa.min, wb.min));
    const spanA = wa.max - wa.min, spanB = wb.max - wb.min;
    const smaller = Math.min(spanA, spanB) || 1;
    (overlapFt / smaller >= 0.5 ? same : differs).push('depth');
  }
  return { same, differs, depth: { from: [wa.min, wa.max], to: [wb.min, wb.max], overlapFt } };
}

/* ==================================================================================================
 * WHERE A BAIT'S ACTION COMES FROM — the rule that decides what may go behind the boat.
 *
 * RYAN'S RULE, 2026-09-14, verbatim:
 *
 *   "the rule should be if it needs a varied or specific type of retrieve or rod motion then it
 *    probably needs to be cast only"
 *
 * and what it replaced: "here is the thing about the fluke... rig it up with either a belly weight
 * or a jighead and now it does troll... hell you can troll a senko if you put weight with it... the
 * only things that really do not troll well are things that have to have a varied retrieve or ones
 * you have to use twitches or pulls to make move correctly."
 *
 * WHY THAT IS BETTER THAN WHAT WAS THERE. `trollable` was a hand-set boolean on nine entries and
 * SIX of them carried this as their recorded technique: "Cast only — suggest as casting stop at
 * structure". That is the flag restated, not a reason. Nothing in the file said why.
 *
 * And the app was already contradicting itself: every paddle-tail swimbait is `trollable: true`
 * with `weightOz: null`, because the jighead is the weight. A fluke is the same object with a
 * different tail and was marked cast-only. No principle separated them.
 *
 * WORSE, THE ONE QUOTE BEHIND IT HAD A QUALIFIER THE CODE DROPPED. The `cast_only` block cites
 * Ryan, 2026-08-30: "and if it is weightless you think a fluke at 2mph is even going to sink?"
 * WEIGHTLESS. He was answering about an unballasted fluke, and the app generalised it to cast-only
 * however rigged.
 *
 *   'the pull'  the bait works because it is being towed. Trolls, given enough weight.
 *   'the rod'   the action IS the retrieve -- a pop, a walk, a twitch, a hop, claws flaring when
 *               the tip moves. No rigging fixes that, so it is cast only.
 *   (absent)    NOBODY HAS RULED ON IT. Treated as cast only, which is the safe direction -- a
 *               bait trolled that should not be is a rod fishing nothing all day -- and named by
 *               `unruledActionTypes()` so the gap gets answered instead of quietly assumed. Same
 *               construction as TERMINAL_CONNECTION above, for the same reason.
 *
 * KEYED BY INVENTORY ID, NOT BY TYPE, AND THAT IS NOT A STYLE CHOICE. Senko, plastic worm,
 * creature bait and fluke all share ONE type, `cast_only` -- a category named after the conclusion
 * rather than after what the baits are. Ryan ruled them differently (the fluke trolls on a head,
 * the Senko and the creature do not, the worm "depends... they actually make paddletail style
 * worms"), and a type-keyed table physically cannot express that. Splitting the type would mean
 * four new knowledge blocks, each needing species/season/clarity scores nobody has measured, which
 * is the thing this repo agreed on 2026-09-14 to stop doing. So the RULE goes where the difference
 * lives -- on the bait -- and the type keeps the scoring it already had.
 * ================================================================================================ */

export const ACTION_SOURCE = Object.freeze({
  // ── 'the pull': towed and it works ──────────────────────────────────────────────────────────
  // "The buzzbait definitely trollable" — a steady retrieve is how one is fished; the blade turns
  // off the pull and nothing about that needs a rod tip.
  tw_buzzbait: 'the pull',
  // "rig it up with either a belly weight or a jighead and now it does troll". Ballasted, a fluke
  // rolls and glides off the tow; unweighted it barrel-rolls and twists the leader, which is the
  // 2026-08-30 quote and a fact about the RIG, not the bait. Since 2026-09-14 the ballast is in
  // the inventory instead of in a comment: these are `swimbait_paddle` entries with
  // `weightOz: null`, so the head IS the weight and the existing fitter prices it.
  cast_fluke_3in: 'the pull',
  cast_fluke_4in: 'the pull',
  cast_fluke_5in: 'the pull',
  // "they actually make paddletail style worms so i argue those could be trollable" — a swimming
  // tail works off the tow, which is the whole test.
  cast_worm_speed_6in: 'the pull',
  cast_worm_speed_7in: 'the pull',

  // ── 'the rod': the retrieve IS the action ───────────────────────────────────────────────────
  // "the action of the claws or tails when the rod tip moves is what really makes them work same
  // as the stick bait". The Senko and the straight-tail worm fail for a softer reason than the
  // creature bait does: ballasted they track straight and simply do nothing, so they are cast-only
  // because they are BORING rather than because they foul. That distinction is worth keeping --
  // boring is a call Ryan can overrule on a slow day, and a barrel-rolling leader is not.
  cast_creature: 'the rod',
  cast_stickbait: 'the rod',
  cast_worm_straight: 'the rod',
  // "ned rig and football jigs are for casting primarily i agree there"
  jig_finesse_ned: 'the rod',
  jig_football: 'the rod',
  // A pop is a rod stroke and a walk is a rhythm; neither survives a constant pull.
  tw_popper: 'the rod',
  tw_frog: 'the rod',

  // ── HIS BAITS BY NAME, 2026-11-22 ───────────────────────────────────────────────────────────
  // Entered from his photos (tackle-inventory.js). Every one below is MY call by the rule above, and he left the
  // troll-or-cast list at those calls on 11/21; he can overrule any of them in a line.
  //
  // A swim jig is a skirted jig swum with the rod tip, and a mini A-rig is a casting rig of small heads that the
  // retrieve works; neither has the mass or the shape to hold a depth on a tow. A small casting spoon (Kastmaster
  // type) is cast and fluttered: on a troll rod the plan would treat it like a flutter spoon, which it is not.
  jig_swim: 'the rod',
  arig_mini: 'the rod',
  spoon_small_cast: 'the rod',
  // A Jitterbug gurgles at a crawl, well under the slowest the motor trolls; at 2 mph it skips.
  tw_jitterbug: 'the rod',
  // A pencil popper is worked by whipping the rod tip (12/25), and the calendar's little rigged paddle tails are cast (12/24).
  tw_yozuri_pencil_135: 'the rod',
  tw_cordell_pencil_c66: 'the rod',
  paddle_mudskipper: 'the rod',
  // The soft plastics he fishes on a cast: a worm, a leech and a rigged shrimp are worked with the rod, and the flap
  // tail and ribbon tail he rigs weedless. The crappie box has no head to tow them on that the planner prices.
  cast_flap_swimbait: 'the rod',
  cast_ribbon_8in: 'the rod',
  cast_feather_worm: 'the rod',
  cast_leech: 'the rod',
  cast_shrimp: 'the rod',
  crappie_minnow: 'the rod',
  crappie_tube: 'the rod',
  crappie_grub: 'the rod',
  crappie_paddle: 'the rod',
  crappie_marabou: 'the rod',

  // ── AND THE ONE THAT WAS UNRULED IS NOW TWO BAITS ───────────────────────────────────────────
  // `cast_worm` used to be absent from this table because Ryan could not rule on it: "the worm it
  // depends... they actually make paddletail style worms", then "but honestly i am not sure lol".
  // He was not undecided -- the ENTRY was covering two different objects. Splitting it into
  // `cast_worm_straight` and the two speedworms answered it without anybody guessing.
  //
  // WHAT IS NOT IN HERE AND WHY. A T-rigged worm or creature. Ryan owns the gear -- "i do have the
  // stuff to texas rig creatures and worms and have both" -- and has deliberately never entered
  // them: "it is not something that is really used for striper or for trolling obviously". A
  // sliding bullet weight pins the nose down and turns a drag into a snag hunt, so if one is ever
  // added it is 'the rod'. Written here rather than added as an entry nothing uses.
});

/** 'the pull' | 'the rod' | null when nobody has ruled. */
export function actionSourceFor(lureId) {
  return ACTION_SOURCE[lureId] || null;
}

/**
 * May this bait go behind the boat at all? Ryan's rule, asked of one bait.
 *
 * Hardware is not a bait and is not governed by it: a jighead is what a paddle tail rides on and a
 * trolling weight is what a spoon swims behind, so both keep the flag the inventory gives them.
 */
export function trollsBehindTheBoat(lure) {
  if (!lure) return false;
  if (isHardwareType(lure.type)) return !!lure.trollable;
  const ruled = actionSourceFor(lure.id);
  if (ruled) return ruled === 'the pull';
  // No ruling for this id: fall back to what the type says about itself. A type whose depth mode is
  // 'none' has no trolling depth by its own knowledge block, which is an answer; anything else was
  // already trolled before this rule existed and is not quietly taken away by it.
  return LURE_KNOWLEDGE[lure.type]?.depthMode !== 'none';
}

/**
 * The baits nobody has ruled on, so the gap is visible instead of hiding inside the default.
 * Pass the inventory; get back the ids that are cast-only because nothing said otherwise.
 */
export function unruledActionTypes(inventory) {
  const out = [];
  for (const l of (inventory || [])) {
    if (!l || !l.id || isHardwareType(l.type)) continue;
    if (actionSourceFor(l.id)) continue;
    if (LURE_KNOWLEDGE[l.type]?.depthMode === 'none') out.push(l.id);
  }
  return out.sort();
}

/**
 * Does this lure type only fish behind an inline trolling weight? See `flutter_spoon`.
 *
 * A predicate rather than an exported table, for the same reason `canTakeSnap` is one: the
 * planner asking "does this need a weight" should not have to know that the answer is a field
 * on a knowledge entry, and there must be no second copy of the list to drift.
 */
export function requiresInlineWeight(lureType) {
  return LURE_KNOWLEDGE[lureType]?.requiresInlineWeight === true;
}

/**
 * WHAT CHANGING THIS BAIT ACTUALLY COSTS, which is not always what the rod says.
 *
 * `plan-assemble` priced every change off `rod.rig` alone -- a snap rod is seconds, a leader rod
 * is a knot. That is right until a trolling weight is in the middle of it. Ryan, 2026-09-14:
 * "the weight attaches to one of the swivel snap rods then has a 5ft fluro leader with the spoon
 * tied on with a no slip loop knot." The snap is occupied by the WEIGHT; the bait is on the far
 * end of five feet of fluorocarbon. Swapping it is a no-slip loop with wet hands in a kayak, and
 * the plan was calling it a snap.
 *
 * @param {string} lureType
 * @param {'snap'|'fluoro'} rodRig
 * @returns {'snap'|'fluoro'}
 */
export function changeCostFor(lureType, rodRig) {
  if (requiresInlineWeight(lureType)) return 'fluoro';
  return rodRig === 'fluoro' ? 'fluoro' : 'snap';
}

/** 'snap' | 'tie' | 'either' — unlisted types are 'tie'. See the note above. */
export function connectionFor(lureType) {
  return TERMINAL_CONNECTION[lureType] || 'tie';
}

/**
 * THE SNAP RODS GO TO THESE FIRST. 'snap' says a lure MAY hang off a swivel snap; this says it goes on one when there is
 * a choice. Ryan, 2026-11-06, of his Moultrie card putting the A-rig on a leader rod: "i also do not tie an a-rig to a
 * leader... i use the swivel snap for the a-rig for ease of tieing knots". seatRods() in plan-prompt.js reads it.
 */
export const SNAP_FIRST = Object.freeze(['umbrella_rig']);
export function snapFirst(lureType) {
  return SNAP_FIRST.includes(lureType);
}

/** Can this lure hang off one of the snap rods? */
export function canTakeSnap(lureType) {
  return connectionFor(lureType) !== 'tie';
}

/**
 * THE NAMES the prompt may put on a snap rod, out of a bag.
 *
 * `canTakeSnap` was written, tested and never called: smart-plan-v2.js hand-rolled
 * `connectionFor(l.type) !== 'tie'` in its own file, and plan-water-ui.js -- the other planner,
 * reading the same inventory -- did not roll it at all. So Pick Water sent buildPlanRequest no
 * `snapEligible`, the prompt's snap list printed "(unknown -- treat everything as tie-only)",
 * and a bag of eleven snap-friendly lures arrived at the model as eleven tie-only ones.
 *
 * One expression, in the module that owns the terminal-connection table, called by both.
 */
export function snapEligibleFrom(inventory) {
  return (inventory || []).filter((l) => l && canTakeSnap(l.type)).map((l) => l.name);
}

/**
 * The lure types nobody has ruled on yet, so the gap is visible instead of hiding inside the
 * 'tie' default. Pass the inventory; get back the types it holds that are not in the table.
 */
export function unratedTypes(inventory) {
  const out = new Set();
  for (const l of (inventory || [])) {
    if (l && l.type && !(l.type in TERMINAL_CONNECTION)) out.add(l.type);
  }
  return [...out].sort();
}
