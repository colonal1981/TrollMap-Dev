import { describe, it, expect } from './expect-shim.mjs';
import { buildSmartPlanV2, CANDIDATE_LIMIT, prefetchTransits, waterRouter } from '../js/modules/smart-plan-v2.js';
import { metresBetween, selectCandidates } from '../js/modules/plan-candidates.js';

// ---------------------------------------------------------------------------
// Why this test exists
//
// Six modules with five seams between them. Each is tested on its own; this is
// the one that runs the whole path -- pack, candidates, prompt, model, assemble,
// render -- with no network, so a seam cannot quietly come apart.
//
// The model is a stub that answers correctly, and then variants of it that
// answer badly on purpose: naming a run that does not exist, inventing a
// structure, asking for five tie-only lures. None of those may produce a plan
// that LOOKS fine. Either the thing is dropped and said out loud, or there is
// no plan at all.
// ---------------------------------------------------------------------------

const RAMP = [-80.7300, 34.3800];

// One run with structure the whole way, one with a quiet middle.
function run(i, lon0, lat, lenM, near) {
  const n = 40;
  const coords = Array.from({ length: n + 1 }, (_, k) => [lon0 + (k * lenM) / n / 91000, lat]);
  return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords },
           properties: { depth_ft: 22 + i, length_m: lenM, routable: true, near } };
}
const PACK = {
  '/w/trolling_runs.geojson': { features: [
    run(0, -80.720, 34.380, 4000, Array.from({ length: 16 }, (_, k) => ({ s: 200 + k * 240, t: k % 2 ? 'hump' : 'point', d: 25 + k }))),
    run(1, -80.700, 34.390, 3000, Array.from({ length: 10 }, (_, k) => ({ s: 150 + k * 280, t: 'hump', d: 30 }))),
  ] },
  '/w/structure.geojson': { features: [] },
  '/w/water_features.geojson': { features: [] },
};
const fetchJson = async (p) => PACK[p] ?? null;

const INVENTORY = [
  { name: 'DD2 Crankbait (16-20ft)', type: 'crankbait_dd2' },
  { name: 'Squarebill Crankbait', type: 'crankbait_squarebill' },
  { name: 'MR Crankbait (6-12ft)', type: 'crankbait_mr' },
  { name: 'SR Crankbait (3-5ft)', type: 'crankbait_sr' },
  { name: '3/8oz Spinnerbait', type: 'spinnerbait' },
  { name: 'Nichols Lake Fork Flutter Spoon 3/4oz', type: 'flutter_spoon' },
  { name: 'A-Rig Medium', type: 'umbrella_rig' },
];
const TACKLE = INVENTORY.map((l) => l.name);

const OPTS = {
  r2Key: 'w', chartpackBase: '', ramp: RAMP, rampName: 'Clearwater Cove',
  water: 'Lake Wateree, SC', date: '2026-08-10', launchTime: '06:00', returnTime: '15:00',
  // WHERE THE FISH ARE, AND HOW THEY ARE HOLDING. `depthFt` until 2026-08-10, when it turned out
  // this name already meant a leg's WATER depth downstream and the two were being compared to each
  // other. 15-40 ft suspended is Wateree striped bass in summer, straight off the v140 research
  // profile, quote and all: "the depths fish are marked range from 15-40 feet, but the fish are
  // often suspended when they're active."
  species: 'Striped Bass', fishDepthFt: [15, 40], holding: 'suspended',
  usableAh: 80, windowMin: 540,
  conditions: { waterTempF: 84, clarity: 'Muddy' }, tackle: TACKLE, inventory: INVENTORY,
  fetchJson,
};

// A model that reads the prompt properly: it takes the runIds and structure ids it was handed.
function goodModel(tweak = (x) => x) {
  return async ({ user }) => {
    const runIds = [...user.matchAll(/"runId":\s*"([^"]+)"/g)].map((m) => m[1]);
    const structIds = [...user.matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]);
    const answer = {
      safety: { isGo: true, warning: '', rampEvaluation: 'sheltered from the west' },
      loadout: { why: 'covering 15 to 40 ft', rods: [
        { id: 'R1', lure: 'DD2 Crankbait (16-20ft)', color: 'Citrus Shad', role: 'troll', leadFt: 60, runsDepthFt: [16, 20], why: 'the mid band' },
        { id: 'R2', lure: 'MR Crankbait (6-12ft)', color: 'Chartreuse', role: 'troll', leadFt: 50, runsDepthFt: [6, 12], why: 'if they push up' },
        { id: 'R5', lure: 'Nichols Lake Fork Flutter Spoon 3/4oz', color: 'Chrome', role: 'troll', leadFt: 100, runsDepthFt: [28, 36], why: 'deep and quick to swap' },
        { id: 'R6', lure: 'A-Rig Medium', color: 'Blueback', role: 'cast', why: 'the cast rod' },
      ] },
      legs: runIds.map((id, i) => ({
        runId: id, speedMph: 2.0,
        deploy: { port: 'R1', starboard: 'R5' }, why: `leg ${i + 1}`,
      })),
      stops: structIds.length ? [{ runId: runIds[0], structureId: structIds[0], rods: ['R6'],
        durationMin: 15, why: 'better cast than trolled', presentation: 'count it down',
        positioning: 'pedal-hover off the up-wind side' }] : [],
      changes: runIds.length > 1
        ? [{ beforeRunId: runIds[1], rodId: 'R5', to: 'A-Rig Medium', why: 'bait moved up' }] : [],
      notes: { scoutNotes: 'shad on the break', structureFocus: 'bait balls over the ledge' },
    };
    return JSON.stringify(tweak(answer, { runIds, structIds }));
  };
}

describe('smart-plan-v2 — the whole path with no network', () => {
  it('produces a plan whose spine is sound', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    expect(r.plan.planVersion).toBe(2);
    expect(r.plan.legs.length > 0).toBe(true);
    expect(r.candidates.length <= CANDIDATE_LIMIT).toBe(true);
    let at = 0;
    for (const l of r.plan.legs) { expect(l.startM).toBe(at); at += l.lengthM; }
    expect(r.plan.budget.totalM).toBe(at);
  });

  it('sends the model ids and no coordinates, and gets ids back', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    // The candidate block in the prompt must not contain the lake's geometry.
    const block = r.request.user.slice(r.request.user.indexOf('THE WATER YOU MAY FISH'));
    expect(/-80\.\d{3}/.test(block)).toBe(false);
    expect(r.plan.legs.filter((l) => l.type === 'troll').every((l) => l.runId.startsWith('w#'))).toBe(true);
  });

  it('seats the crankbaits on leader rods and the spoon on a snap rod', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    const byLure = Object.fromEntries(r.plan.loadout.rods.filter((x) => x.lure).map((x) => [x.lure, x]));
    expect(byLure['DD2 Crankbait (16-20ft)'].rig).toBe('fluoro');
    expect(byLure['MR Crankbait (6-12ft)'].rig).toBe('fluoro');
    expect(byLure['Nichols Lake Fork Flutter Spoon 3/4oz'].rig).toBe('snap');
    expect(byLure['A-Rig Medium'].rig).toBe('snap');
    // ...so the mid-day swap is the cheap kind, and the plan says which.
    expect(r.plan.changes[0].cost).toBe('snap');
  });

  it('leaves the rods it never rigged staged, not invented', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    const staged = r.plan.loadout.rods.filter((x) => x.staged);
    expect(staged.length).toBe(2);
    expect(staged.every((x) => x.lure === null)).toBe(true);
  });

  it('refuses a run the app never offered', async () => {
    const model = goodModel((a) => { a.legs.push({ runId: 'Secret Honey Hole',
      deploy: { port: 'R1', starboard: 'R5' } }); return a; });
    const r = await buildSmartPlanV2({ ...OPTS, askModel: model });
    expect(r.problems.some((p) => p.includes('no such run'))).toBe(true);
    expect(JSON.stringify(r.plan).includes('Secret Honey Hole')).toBe(false);
  });

  it('refuses an invented structure rather than placing it somewhere', async () => {
    const model = goodModel((a, { runIds }) => {
      a.stops = [{ runId: runIds[0], structureId: 'Main Lake Point Alpha', rods: ['R6'] }];
      return a;
    });
    // With a stop asked for: since 12/28 a day has none unless he asks (stopsSkipped()).
    const r = await buildSmartPlanV2({ ...OPTS, castStopsWanted: 1, askModel: model });
    expect(r.plan.legs.every((l) => !l.stops || l.stops.length === 0)).toBe(true);
    expect(r.problems.some((p) => p.includes('no structure'))).toBe(true);
  });

  it('says when a loadout cannot physically be rigged', async () => {
    const model = goodModel((a) => {
      a.loadout.rods = [
        { id: 'R1', lure: 'DD2 Crankbait (16-20ft)' }, { id: 'R2', lure: 'Squarebill Crankbait' },
        { id: 'R3', lure: 'MR Crankbait (6-12ft)' }, { id: 'R4', lure: 'SR Crankbait (3-5ft)' },
        { id: 'R5', lure: '3/8oz Spinnerbait' },
      ];
      return a;
    });
    const r = await buildSmartPlanV2({ ...OPTS, askModel: model });
    expect(r.problems.some((p) => p.includes('cutting a snap off'))).toBe(true);
  });

  it('fails visibly when the model returns rubbish, and builds no fallback day', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: async () => 'the fish are biting!' });
    expect(r.plan).toBe(null);
    expect(r.problems[0].includes('could not be read')).toBe(true);
  });

  it('stops early when the pack has no trolling runs', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, fetchJson: async () => null,
                                       askModel: async () => { throw new Error('must not be called'); } });
    expect(r.plan).toBe(null);
    expect(r.problems[0].includes('no trolling runs')).toBe(true);
  });

  it('offers the water when none of it matches the depth band, and marks every leg (2026-09-26)', async () => {
    // 200-300 ft SUSPENDED: no water on this lake is deeper than 200 ft. This used to empty the
    // day. Ryan, on Murray's 50-70 ft band: "unless we can make it more specific then the 50-70ft
    // cannot cut lanes". So the day is built, and every leg says it is outside the band.
    const r = await buildSmartPlanV2({ ...OPTS, fishDepthFt: [200, 300], holding: 'suspended',
                                       askModel: goodModel() });
    expect(r.plan).not.toBe(null);
    expect(r.candidates.length > 0).toBe(true);
    expect(r.candidates.every((c) => c.inFishBand === false)).toBe(true);
    expect(/"inFishBand":\s*false/.test(r.request.user)).toBe(true);
    expect(r.request.user.includes('THE FISH DEPTH ABOVE DID NOT RANK THIS WATER')).toBe(true);
  });

  // ── THE ELIGIBILITY RULE, END TO END — 2026-08-10 ──────────────────────────────────────────
  //
  // The rule these three cover is the one thing SmartPlan got wrong for months: `preferredDepth`
  // is where the FISH are and a contour's depth is the WATER, and which of them constrains the
  // other depends on `holding`. See claude/WHAT_SMARTPLAN_IS_2026-08-09.md.
  //
  // They are written against buildSmartPlanV2 rather than eligibleForHolding directly, because a
  // unit test of the predicate would have passed happily the whole time the value never reached
  // it -- researchedBand() dropped `holding` on the floor for as long as it existed, and the
  // symptom was a correct rule that nothing ever invoked.

  // THE FIXTURE RUNS SIT AT 22 AND 23 FT, which is what makes a 10-20 ft band the discriminator:
  // on the bottom that water is outside the band; suspended, the only requirement is water deeper
  // than 10 ft and both runs qualify. One input, two answers, decided entirely by `holding` --
  // which is the proof that the value survives depthBandFor, the wiring, buildSmartPlanV2 and
  // selectCandidates rather than being dropped somewhere in between. researchedBand() dropped it
  // silently for as long as it existed.
  //
  // SINCE 2026-09-26 HOLDING DECIDES THE MARK, NOT WHETHER THE WATER IS OFFERED. The bottom day
  // used to be empty; it is built now, with every leg marked outside the band.
  it('lets holding decide the outcome through the whole path', async () => {
    const bottom = await buildSmartPlanV2({ ...OPTS, fishDepthFt: [10, 20], holding: 'bottom',
                                            askModel: goodModel() });
    expect(bottom.plan).not.toBe(null);
    expect(bottom.candidates.every((c) => c.inFishBand === false)).toBe(true);
    const susp = await buildSmartPlanV2({ ...OPTS, fishDepthFt: [10, 20], holding: 'suspended',
                                          askModel: goodModel() });
    expect(susp.plan).not.toBe(null);
    expect(susp.candidates.every((c) => c.inFishBand === true)).toBe(true);
  });

  it('says which rule each leg was judged on', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, fishDepthFt: [10, 20], holding: 'bottom',
                                       askModel: goodModel() });
    expect(r.candidates[0].fishBandRule.includes('bottom: water must be inside 10–20 ft')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// THE ELIGIBILITY RULE — 2026-08-10
//
// `preferredDepth` is where the FISH are; a contour's depth is the WATER. Which one constrains
// the other depends on `holding`, and comparing them directly is what SmartPlan did for months.
// See claude/WHAT_SMARTPLAN_IS_2026-08-09.md.
//
// Three runs, deliberately unlike: 12 ft is too shallow to hold a fish at 15 ft at all, 22 ft is
// inside a bottom band, and 55 ft is deep water that a bottom fish is not on and a suspended one
// very much is. Every assertion below is about which of those three survives.
// ---------------------------------------------------------------------------
describe('the eligibility rule — fish depth is not water depth', () => {
  const DEPTHS = [12, 22, 55];
  // SEPARATED IN LATITUDE, NOT LONGITUDE. run() lays 4000 m eastward from lon0, which spans about
  // 0.044 deg -- stepping lon0 by anything less than that makes the runs retrace each other and
  // the spatial dedupe eats the later ones before the depth rule is ever the reason. That is what
  // happened on the first cut of this test: 55 ft vanished and it looked like the suspended rule
  // had rejected it. Parallel lines 0.02 deg of latitude apart are 2.2 km clear of each other,
  // past the 1200 m dedupe, and stay the same short hop from the ramp.
  const runsAt = () => DEPTHS.map((ft, i) => {
    const r = run(i, -80.720, 34.380 + i * 0.02, 4000,
                  Array.from({ length: 16 }, (_, k) => ({ s: 200 + k * 240, t: 'hump', d: ft })));
    r.properties.depth_ft = ft;
    return r;
  });
  const base = { ramp: RAMP, slug: 'w', usableAh: 200, windowMin: 600 };
  const depthsOf = (out) => out.map((c) => c.depthFt).sort((a, b) => a - b);
  // SINCE 2026-09-26 THE RULE MARKS AND DOES NOT CUT. Every run below is offered; these read
  // which ones the rule calls inside the band. Ryan: "unless we can make it more specific then
  // the 50-70ft cannot cut lanes".
  const inBandOf = (out) => depthsOf(out.filter((c) => c.inFishBand));

  it('offers every run whatever the band, and counts the ones outside it', () => {
    const out = selectCandidates(runsAt(), { ...base, fishDepthFt: [18, 25], holding: 'bottom' });
    expect(depthsOf(out)).toEqual([12, 22, 55]);
    expect(out.selection.outsideBand).toBe(2);
    expect(out.selection.rejected.depth).toBe(0);
  });

  it('suspended: marks everything deeper than the fish, with no ceiling', () => {
    const out = selectCandidates(runsAt(), { ...base, fishDepthFt: [15, 40], holding: 'suspended' });
    // 55 ft is the one that matters. It is below the band, the old test deleted it, and it is
    // exactly the water Ryan described: "fish absolutely could be suspended at 25ft in 40ft of
    // water." 12 ft is marked outside because a fish cannot suspend at 15 ft in 12 ft of water.
    expect(inBandOf(out)).toEqual([22, 55]);
  });

  it('suspended: the floor is the top of the band, not the bottom of it', () => {
    // 22 ft water holds a 15-40 ft fish in its shallower half. Requiring water deeper than 40
    // would mark it outside, and that is real fishable water.
    const out = selectCandidates(runsAt(), { ...base, fishDepthFt: [15, 40], holding: 'suspended' });
    expect(out.some((c) => c.depthFt === 22 && c.inFishBand)).toBe(true);
  });

  it('bottom: the water has to match the band to be marked inside it', () => {
    const out = selectCandidates(runsAt(), { ...base, fishDepthFt: [18, 25], holding: 'bottom' });
    // 55 ft is not deep water holding bottom catfish that are in 18-25 ft. Offered, and marked.
    expect(inBandOf(out)).toEqual([22]);
  });

  it('both: exactly what suspended marks, not a compromise between the two', () => {
    // Ryan: "yeah use the suspended number so that you could fish any portion that is deeper than
    // the fish."
    const b = selectCandidates(runsAt(), { ...base, fishDepthFt: [15, 40], holding: 'both' });
    const s = selectCandidates(runsAt(), { ...base, fishDepthFt: [15, 40], holding: 'suspended' });
    expect(inBandOf(b)).toEqual(inBandOf(s));
  });

  it('unknown holding: marks as the old comparison did, and says so', () => {
    // NOT A DEFAULT -- a deferral. Ryan, asked which way null should fail: "for null i dont
    // know... cross that bridge when we get to it." So the old comparison still runs here and
    // nowhere else, and the result is flagged rather than passed off as the researched path.
    const out = selectCandidates(runsAt(), { ...base, fishDepthFt: [18, 25], holding: null });
    expect(inBandOf(out)).toEqual([22]);
    expect(out.selection.holdingUnknown).toBe(true);
    expect(out.selection.depthRule.includes('holding unknown')).toBe(true);
  });

  it('prefers the fitted pass measurement over the contour nominal', () => {
    // fit_trolling_runs.py stamps `mean_depth_ft` off the depth raster every 10 m along the
    // finished pass. Where it exists it is a better answer about the water the boat is over than
    // the value the contour was stitched at, and it is what the rule reads.
    const [shallow] = runsAt();
    shallow.properties.depth_ft = 12;          // nominal: too shallow for a 15 ft fish
    shallow.properties.mean_depth_ft = 34.5;   // measured: comfortably deeper than the band's floor
    const out = selectCandidates([shallow], { ...base, fishDepthFt: [15, 40], holding: 'suspended' });
    expect(out.length).toBe(1);
    expect(out[0].inFishBand).toBe(true);
    expect(out[0].waterDepthFt).toBe(34.5);
    expect(out[0].waterDepthMeasured).toBe(true);
  });

  it('refuses the old option name instead of silently dropping the filter', () => {
    // The rename's own failure mode, pinned. A caller left on `depthFt` got `[0, Infinity]` -- no
    // depth filter at all -- and a plan that looked perfectly normal. The suite caught it; the
    // app would not have.
    let threw = false;
    try {
      selectCandidates([], { ...base, depthFt: [15, 40] });
    } catch (e) { threw = /fishDepthFt/.test(e.message); }
    expect(threw).toBe(true);
  });
});



// ---------------------------------------------------------------------------
// THE TRANSITS — 2026-08-09
//
// "Transit is still straight-line in both selectCandidates and assemblePlan ... Both take the
// router as an injected function; wire waterPath from Worker/water.js into them." Carried as
// advice through three revisions of PLAN_SCHEMA_V2 and built in none: buildSmartPlanV2 was
// called with no transit at all, so `transit: o.transit` forwarded undefined and every transit
// in every plan was a straight line between two leg ends. Worker/water.js has answered
// POST /water/<slug>/route since it was written and nothing in js/ ever called it.
// ---------------------------------------------------------------------------
describe('smart-plan-v2 — transits are routed over water, or they say they are not', () => {
  // Stands in for the Worker: bends every route through one point, so a routed leg is
  // recognisable by its geometry rather than by a flag the test itself set.
  //
  // NOTE THE distanceM IS A LIE, DELIBERATELY. It claims 500 m for a path its own coordinates
  // put at about 5.3 km. This used to be asserted verbatim, which meant the suite was checking
  // that the app repeats whatever number the router hands it. The assembler now measures the
  // geometry instead -- it has to, because it stitches the true endpoints onto the routed path
  // and those metres are real -- so the test asserts the length MATCHES THE LINE.
  const BEND = [-80.7100, 34.4000];
  const routeWater = async (from, to) => ({
    distanceM: 500, coordinates: [from, BEND, to],
  });
  // metresBetween, not a second distance formula written here. A test that measures the line a
  // different way than the code does is testing the two formulas against each other.
  const walk = (c) => {
    let d = 0;
    for (let i = 1; i < c.length; i++) d += metresBetween(c[i - 1], c[i]);
    return d;
  };

  it('routes them when the endpoint answers', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel(), routeWater });
    const transits = r.plan.legs.filter((l) => l.type === 'transit');
    expect(transits.length).toBeGreaterThan(0);
    for (const t of transits) {
      expect(t.unrouted).toBeUndefined();
      expect(t.coordinates.some((c) => c[0] === BEND[0] && c[1] === BEND[1])).toBe(true);
      expect(Math.abs(t.lengthM - walk(t.coordinates)) <= 2).toBe(true);
    }
    expect(r.problems.some((p) => p.includes('not water-routed'))).toBe(false);
  });

  // Monticello's Recreation Lake Boat Ramp, 2026-10-03: its measured way out is two points, and
  // that sent T2-T5 out as straight lines -- rampLegRouter answered the ramp pairs and handed the
  // rest to a null base, so the router was never asked. A pack key of its own, because launchReach
  // caches by key.
  it('routes the hops between legs when the ramp has a measured way out', async () => {
    const KEY = 'w_ramp_route';
    const saved = globalThis.fetch;
    globalThis.fetch = async (url) => (String(url).includes(`/chartpacks/${KEY}/launches.json`)
      ? { ok: true, json: async () => ({ landings: [{ name: 'Ramp', lat: RAMP[1], lon: RAMP[0], water_m: 41,
          on_main_water: true, route: [[RAMP[0] + 0.0004, RAMP[1] + 0.0003], [RAMP[0], RAMP[1]]] }] }) }
      : { ok: false, json: async () => null });
    try {
      const r = await buildSmartPlanV2({ ...OPTS, r2Key: KEY, askModel: goodModel(), routeWater,
                                         fetchJson: (p) => fetchJson(p.replace(`/${KEY}/`, '/w/')) });
      const transits = r.plan.legs.filter((l) => l.type === 'transit');
      const between = transits.slice(1, -1);
      expect(between.length).toBeGreaterThan(0);
      for (const t of between) {
        expect(t.unrouted).toBeUndefined();
        expect(t.coordinates.some((c) => c[0] === BEND[0] && c[1] === BEND[1])).toBe(true);
      }
      expect(r.problems.some((p) => p.includes('not water-routed'))).toBe(false);
    } finally { globalThis.fetch = saved; }
  });

  it('marks them and says so when there is no router', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    const transits = r.plan.legs.filter((l) => l.type === 'transit');
    expect(transits.every((t) => t.unrouted === true)).toBe(true);
    // Both halves: the plan's own warning, and validatePlan's problem. Both reach the screen.
    expect(r.plan.warnings.some((w) => w.includes('straight line'))).toBe(true);
    expect(r.problems.some((p) => p.includes('not water-routed'))).toBe(true);
  });

  it('does not fake a route when the router throws', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel(),
                                       routeWater: async () => { throw new Error('502'); } });
    expect(r.plan.legs.filter((l) => l.type === 'transit').every((t) => t.unrouted === true)).toBe(true);
    expect(r.problems.some((p) => p.includes('not water-routed'))).toBe(true);
  });

  it('asks for exactly the pairs the ordered plan walks, once each', async () => {
    const asked = [];
    const cands = [{ start: [-80.72, 34.38], end: [-80.70, 34.38] },
                   { start: [-80.69, 34.39], end: [-80.66, 34.39] }];
    const lookup = await prefetchTransits(cands, [-80.73, 34.38], async (a, b) => {
      asked.push([a, b]);
      return { distanceM: 42, coordinates: [a, b] };
    });
    // Three pairs, not two: launch -> head, tail -> head, and the LAST leg's tail back to the
    // ramp. That third one is the route home, and it became a real leg on 2026-08-09 -- a pair
    // nobody prefetches comes back null, which would leave the one leg he cannot do without as
    // a straight line on every single plan.
    //
    // AND THE PAIRS ARE THE ORIENTED ONES. The second leg here is drawn west-to-east, which would
    // finish the day at [-80.66] and 6519 m from the ramp. Trolled the other way it finishes at
    // [-80.69] and 3835 m out; the extra 2393 m of getting to its far end first is well under the
    // 2684 m saved on the way home, so orientLegs() flips it and the day is 291 m shorter. What
    // matters more than the 291 m is that this function and assemblePlan() now ask the SAME
    // question of the SAME helper -- when this asked for start → end and the assembler trolled
    // end → start, the prefetched pair never matched the pair looked up and the transit fell back
    // to an unrouted straight line.
    expect(asked.length).toBe(3);
    expect(asked[0][0]).toEqual([-80.73, 34.38]);       // launch -> first leg's head
    expect(asked[1][0]).toEqual([-80.70, 34.38]);       // first leg's tail -> second leg's head
    expect(asked[1][1]).toEqual([-80.66, 34.39]);       // ...which is its EAST end, because it flips
    expect(asked[2]).toEqual([[-80.69, 34.39], [-80.73, 34.38]]);   // last leg's tail -> the ramp
    expect(lookup([-80.73, 34.38], [-80.72, 34.38]).distanceM).toBe(42);
    // A pair nobody routed is null, not a guess -- assemblePlan then draws a marked straight line.
    expect(lookup([0, 0], [1, 1])).toBe(null);
  });

  it('hands back nothing rather than a half-empty lookup when no pair answered', async () => {
    expect(await prefetchTransits([{ start: [0, 0], end: [1, 1] }], [2, 2], async () => null)).toBe(null);
    expect(await prefetchTransits([{ start: [0, 0], end: [1, 1] }], [2, 2], undefined)).toBe(null);
  });

  it('posts [lon, lat] to /water/{slug}/route and reads the Worker\'s own field names', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body), method: init.method });
      return { ok: true, json: async () => ({ distance_m: 812, coordinates: [[-80.7, 34.3], [-80.6, 34.4]] }) };
    };
    try {
      const out = await waterRouter('https://w.example', 'wateree_lake')([-80.7, 34.3], [-80.6, 34.4]);
      expect(calls[0].url).toBe('https://w.example/water/wateree_lake/route');
      expect(calls[0].method).toBe('POST');
      expect(calls[0].body).toEqual({ from: [-80.7, 34.3], to: [-80.6, 34.4] });
      expect(out.distanceM).toBe(812);
      expect(out.coordinates.length).toBe(2);
    } finally { delete globalThis.fetch; }
  });

  it('returns null on a 404 — a pack with no water graph is a real state, not a crash', async () => {
    globalThis.fetch = async () => ({ ok: false, json: async () => ({ error: 'no water graph' }) });
    try {
      expect(await waterRouter('https://w.example', 'nowhere')([0, 0], [1, 1])).toBe(null);
    } finally { delete globalThis.fetch; }
  });
});

// ---------------------------------------------------------------------------
// EVERY RUN ACCOUNTED FOR — 2026-08-26
//
// `selection.rejected` exists for one reason: to say why nothing came back. It counted the depth
// rule, the routing flag and the scoring window, and said nothing at all about the spatial
// dedupe -- which is the largest cut in the function.
//
// Measured on the real Wateree pack the day this was written: 1,750 runs considered, 504 cut on
// depth, 639 unroutable, 301 with no scoring window, 22 offered. The remaining 284 were eaten by
// the dedupe and appeared in no bucket, so a thin day read as a depth problem or a routing
// problem when it was neither.
//
// This was already known and already written down. The eligibility fixture above carries the
// note: "That is what happened on the first cut of this test: 55 ft vanished and it looked like
// the suspended rule had rejected it." Diagnosed by hand, twice, because the number was not there
// to read.
// ---------------------------------------------------------------------------
describe('the selection report accounts for every run it was given', () => {
  const near = Array.from({ length: 16 }, (_, k) => ({ s: 200 + k * 240, t: 'hump', d: 25 }));
  const base = { ramp: RAMP, slug: 'w', usableAh: 200, windowMin: 600,
                 fishDepthFt: [0, 99], holding: 'bottom' };

  it('counts the dedupe, which used to remove candidates into silence', () => {
    // Four runs laid on the SAME line. The first is kept and the other three are the same water.
    const stacked = [0, 1, 2, 3].map((i) => run(i, -80.720, 34.380, 4000, near));
    const out = selectCandidates(stacked, base);
    expect(out.length).toBe(1);
    expect(out.selection.rejected.dedupe).toBe(3);
  });

  it('adds up: kept plus every rejection bucket equals what it was handed', () => {
    const mixed = [
      ...[0, 1, 2].map((i) => run(i, -80.720, 34.380, 4000, near)),        // dedupe
      run(3, -80.720, 34.440, 4000, near),                                  // kept
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-80.72, 34.5], [-80.71, 34.5]] },
        properties: { depth_ft: 22, length_m: 900, routable: false, near } }, // unroutable
    ];
    const out = selectCandidates(mixed, base);
    const r = out.selection.rejected;
    expect(out.selection.considered).toBe(mixed.length);
    expect(out.selection.accountedFor).toBe(mixed.length);
    expect(r.unroutable >= 1).toBe(true);
  });

  it('counts the battery and the day, which were also silent continues', () => {
    // A leg that cannot be reached and fished inside the day is a real answer -- "your battery
    // is the constraint" is a different sentence from "there is no water at that depth".
    const far = [run(0, -80.300, 34.380, 8000, near)];
    const out = selectCandidates(far, { ...base, usableAh: 0.5, windowMin: 600 });
    expect(out.length).toBe(0);
    expect(out.selection.rejected.battery + out.selection.rejected.window >= 1).toBe(true);
    expect(out.selection.accountedFor).toBe(1);
  });
});


describe('the asker may answer with the text, or the text and what the call cost', () => {
  // 2026-09-04, Ryan: "i want to see the full response from the LLM". modelAsker() kept
  // `choices[0].message.content` and dropped finish reason, usage and the body ONE LINE before
  // they are needed -- so an answer cut off mid-JSON was indistinguishable from a bad answer,
  // and those have opposite fixes.

  it('a bare string is still a valid answer and reports no exchange', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    expect(!!r.plan).toBe(true);
    expect(r.exchange).toBe(null);
  });

  it('and the pair carries the metadata onto the result', async () => {
    const inner = goodModel();
    const meta = { finishReason: 'stop', model: 'gemini-2.5-pro', provider: 'gemini',
                   completionTokens: 1840, maxTokens: 8000, temperature: 0.25 };
    const r = await buildSmartPlanV2({
      ...OPTS, askModel: async (req) => ({ content: await inner(req), meta }),
    });
    expect(!!r.plan).toBe(true);
    expect(r.exchange.finishReason).toBe('stop');
    expect(r.exchange.model).toBe('gemini-2.5-pro');
    expect(r.exchange.completionTokens).toBe(1840);
  });

  it('AND A CUT-OFF ANSWER SAYS SO INSTEAD OF READING AS NONSENSE', async () => {
    // The whole point. Truncated JSON fails to parse either way; only the finish reason says
    // whether the model wrote rubbish or we refused it the room to finish.
    const r = await buildSmartPlanV2({
      ...OPTS,
      askModel: async () => ({ content: '{"legs":[{"runId":"R1","spe',
                               meta: { finishReason: 'length', completionTokens: 8000,
                                       maxTokens: 8000 } }),
    });
    expect(r.plan).toBe(null);
    const said = r.problems.join(' ');
    expect(/could not be read/.test(said)).toBe(true);
    expect(/finish_reason=length/.test(said)).toBe(true);
    expect(/8000 tokens out/.test(said)).toBe(true);
    expect(r.exchange.finishReason).toBe('length');
  });

  it('a clean stop adds no noise to a parse failure', async () => {
    const r = await buildSmartPlanV2({
      ...OPTS,
      askModel: async () => ({ content: 'not json at all', meta: { finishReason: 'stop' } }),
    });
    expect(r.plan).toBe(null);
    expect(/finish_reason/.test(r.problems.join(' '))).toBe(false);
  });

  it('and a bare string that will not parse still fails the old way', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, askModel: async () => 'not json at all' });
    expect(r.plan).toBe(null);
    expect(/could not be read/.test(r.problems.join(' '))).toBe(true);
    expect(r.exchange).toBe(null);
  });
});


describe('a dry run hands back the prompt without spending a call', () => {
  // Ryan, 2026-09-04: "i need to see what the agent sees... with the refactor we expect the
  // research profile to be thin... so we need to show all of the other data that used to be in
  // the profile that is now live fetched."
  //
  // The researched profile is ONE of the 21 inputs buildPlanRequest() reads. The other twenty
  // only exist after the pack is fetched and the envelope has answered, so a viewer that listed
  // them from a table would be describing the prompt. This returns the prompt itself.

  it('returns the request and never calls the model', async () => {
    let asked = 0;
    const r = await buildSmartPlanV2({
      ...OPTS, dryRun: true, askModel: async () => { asked++; return '{}'; },
    });
    expect(asked).toBe(0);
    expect(r.dryRun).toBe(true);
    expect(typeof r.request.system).toBe('string');
    expect(typeof r.request.user).toBe('string');
  });

  it('and it is the SAME prompt a real run would send', async () => {
    const dry = await buildSmartPlanV2({ ...OPTS, dryRun: true, askModel: goodModel() });
    const wet = await buildSmartPlanV2({ ...OPTS, askModel: goodModel() });
    expect(dry.request.system).toBe(wet.request.system);
    expect(dry.request.user).toBe(wet.request.user);
  });

  it('hands back the candidates it built, because they are an input too', async () => {
    const r = await buildSmartPlanV2({ ...OPTS, dryRun: true, askModel: goodModel() });
    expect(r.candidates.length > 0).toBe(true);
  });

  it('is a plan-shaped NOTHING, not a stale plan', async () => {
    // A caller that forgets to check `dryRun` must not be handed something it can render.
    const r = await buildSmartPlanV2({ ...OPTS, dryRun: true, askModel: goodModel() });
    expect(r.plan).toBe(null);
    expect(r.response).toBe(null);
    expect(r.exchange).toBe(null);
    expect(r.problems.length).toBe(0);
  });
});

// ── A CAST-ONLY BAIT ON A TROLLING ROD IS SENT BACK, NOT REPORTED ─────────────────────────────
//
// Ryan, 2026-09-21, on a plan carrying eleven warnings: "what is all this noise... if i am going
// to get 11 things that are wrong on every plan we make out of here i will never read any of it".
// Two of the eleven were real and both were this: a Creature Bait / Craw on R4 and a Straight Tail
// Worm on R1, both deployed, so on two of the four fishing legs one of the two rods in the water
// was fishing nothing. The prompt forbids it in capitals off the same `trollable` list this rule
// reads, so the answer broke a rule the app could check and the app wrote him a sentence instead.
describe('a bait that cannot be trolled goes back to the model', () => {
  // The bag has to SAY what may be trolled before there is a rule to break -- see the guard.
  const FLAGGED = INVENTORY.map((l) => ({ ...l, trollable: true }))
    .concat([{ name: 'Creature Bait / Craw', type: 'creature', trollable: false }]);
  const FLAGGED_TACKLE = FLAGGED.map((l) => l.name);
  const OPTS_F = { ...OPTS, inventory: FLAGGED, tackle: FLAGGED_TACKLE };

  // Puts the cast-only bait on R1 for the first `times` answers and a trollable one after that.
  function slipping(times) {
    let n = 0;
    const inner = goodModel((answer) => {
      if (n++ < times) answer.loadout.rods[0].lure = 'Creature Bait / Craw';
      return answer;
    });
    const asker = async (req) => inner(req);
    asker.count = () => n;
    return asker;
  }

  it('asks once more, takes the corrected answer, and says nothing about it', async () => {
    let asked = 0;
    const inner = slipping(1);
    const r = await buildSmartPlanV2({ ...OPTS_F,
      askModel: async (req) => { asked++; return inner(req); } });
    expect(asked).toBe(2);
    // The ANSWER that was kept, not the assembled plan: this rule is about what the model named.
    const lures = ((r.response.loadout || {}).rods || []).map((x) => x.lure);
    expect(lures.includes('Creature Bait / Craw')).toBe(false);
    // NOTHING AT THE TOP. A slip the app fixed is not something he has to read; that is the whole
    // point of re-asking rather than warning.
    expect(r.problems.some((p) => /cannot be trolled/.test(p))).toBe(false);
    // ...but the prompt that is SAVED is the one that was actually sent, so the correction is
    // visible in the plan JSON without inventing a field to hold it.
    expect(/THAT ANSWER BROKE A RULE/.test(r.request.user)).toBe(true);
  });

  it('re-asks with its own answer in hand, at low effort, and not from scratch', async () => {
    // 2026-10-02, his bridge log: 683.8 s for an answer and 588.9 s for its re-ask, because the
    // re-ask asked for the whole plan again. See correctedRequest().
    const asks = [];
    const inner = slipping(1);
    const r = await buildSmartPlanV2({ ...OPTS_F,
      askModel: async (req) => { asks.push(req); return inner(req); } });
    expect(asks.length).toBe(2);
    expect(asks[0].effort).toBe(undefined);          // the first ask goes at the bridge's own
    expect(asks[1].effort).toBe('low');
    expect(asks[1].user.startsWith(asks[0].user)).toBe(true);
    expect(asks[1].user.includes('YOUR ANSWER, AS YOU SENT IT:')).toBe(true);
    expect(asks[1].user.includes('Creature Bait / Craw')).toBe(true);
    expect(/Return the WHOLE plan again/.test(asks[1].user)).toBe(false);
    expect(r.request.user).toBe(asks[1].user);       // the prompt saved is the one that was sent
  });

  it('tells him only when the second answer breaks it too', async () => {
    let asked = 0;
    const inner = slipping(99);
    const r = await buildSmartPlanV2({ ...OPTS_F,
      askModel: async (req) => { asked++; return inner(req); } });
    expect(asked).toBe(2);              // ONE re-ask, never a loop
    const said = r.problems.filter((p) => /cannot be trolled/.test(p));
    expect(said.length).toBe(1);
    expect(/R1/.test(said[0])).toBe(true);
    expect(/Creature Bait \/ Craw/.test(said[0])).toBe(true);
  });

  // ── AND THE NAME THE MODEL ECHOES IS NOT THE NAME THE BAG HOLDS ─────────────────────────────
  //
  // Every case above uses `Creature Bait / Craw`, which has no inch mark -- so the guard passed
  // its own tests while missing a fifth of the bag. The bag holds `Straight Tail Worm 6-7"`; an
  // unescaped inch mark would end the JSON string the model writes, so promptSafeTackleName()
  // sends `Straight Tail Worm 6-7in` and the model echoes THAT. Comparing the echo against the
  // bag's own spelling missed, and on Ryan's 2026-09-21 Pack's Landing plan the worm went in the
  // water on both fished-back legs -- 292 of 840 minutes with a rod fishing nothing.
  describe('when the bag name carries an inch mark', () => {
    const INCHED = INVENTORY.map((l) => ({ ...l, trollable: true }))
      .concat([{ name: 'Straight Tail Worm 6-7"', type: 'worm', trollable: false }]);
    const OPTS_I = { ...OPTS, inventory: INCHED, tackle: INCHED.map((l) => l.name) };
    // THE SPELLING THE PROMPT ASKED FOR, which is the one that comes back.
    const asEchoed = 'Straight Tail Worm 6-7in';

    it('catches it and re-asks', async () => {
      let asked = 0, n = 0;
      const inner = goodModel((answer) => {
        if (n++ < 1) answer.loadout.rods[0].lure = asEchoed;
        return answer;
      });
      const r = await buildSmartPlanV2({ ...OPTS_I,
        askModel: async (req) => { asked++; return inner(req); } });
      expect(asked).toBe(2);
      expect(/THAT ANSWER BROKE A RULE/.test(r.request.user)).toBe(true);
    });

    it('and names it back in the bag\'s spelling, not the prompt\'s', async () => {
      const inner = goodModel((answer) => {
        answer.loadout.rods[0].lure = asEchoed;
        return answer;
      });
      const r = await buildSmartPlanV2({ ...OPTS_I, askModel: async (req) => inner(req) });
      const said = r.problems.filter((p) => /cannot be trolled/.test(p));
      expect(said.length).toBe(1);
      // The canonical name, so this message and capBaitDepth's later one agree about the bait.
      expect(said[0].includes('Straight Tail Worm 6-7"')).toBe(true);
      expect(said[0].includes(asEchoed)).toBe(false);
    });

    it('still says nothing about a trollable bait whose name is inch-marked', async () => {
      let asked = 0;
      const withInch = INVENTORY.map((l) => ({ ...l, trollable: true }))
        .concat([{ name: '3" Lipless Crankbait', type: 'lipless', trollable: true }]);
      const inner = goodModel((answer) => {
        answer.loadout.rods[0].lure = '3in Lipless Crankbait';
        return answer;
      });
      const r = await buildSmartPlanV2({ ...OPTS, inventory: withInch,
        tackle: withInch.map((l) => l.name),
        askModel: async (req) => { asked++; return inner(req); } });
      expect(asked).toBe(1);
      expect(r.problems.some((p) => /cannot be trolled/.test(p))).toBe(false);
    });
  });

  it('does not fire on a bag that never says what may be trolled', async () => {
    let asked = 0;
    const r = await buildSmartPlanV2({ ...OPTS,   // INVENTORY has no `trollable` on anything
      askModel: async (req) => { asked++; return goodModel()(req); } });
    expect(asked).toBe(1);
    expect(r.problems.some((p) => /cannot be trolled/.test(p))).toBe(false);
  });
});
