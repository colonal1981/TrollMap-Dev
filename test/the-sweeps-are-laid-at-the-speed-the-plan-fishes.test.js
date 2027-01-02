// Personal use only, not for distribution or resale; not for navigation.
//
// THE SWEEPS ARE LAID AT THE SPEED THE PLAN FISHES, AND ONE PRESS DOES THE WHOLE DAY.
//
// Ryan, 12/30, of a Wateree day laid at 2.0 mph and then fished at 1.8 for 50°F water and a front (23 minutes longer, 8 of
// them out of his last hour): "which is why you can't choose a speed based on lures or whatever when there is more to it
// than that... i don't need to see the loops before anymore with this new change... since i am not choosing spots on the
// map right now... the one button should do it all in whatever order makes the most sense... probably laying the sweeps
// last so that they are layed at the actual speed". And 1/1, of a last sweep laid 325 m out and 605 m back into the time
// left: "This doesn't look like sweeps? Did I do something wrong?" (his 12/24: "i would rather drop that second sweep then
// turn where it tried to turn me"). 1/2/27: "lets do that build".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layAreas, optionLoop, runCrankbaits, LAP_MIN_OUT_M } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { lapOfRun } from '../js/utils/one-troll.js';
import { nbmWind } from '../js/utils/nws-wind.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
// the one-troll test's lake: 1.9 km by 6.7 km, a 45 ft core, the ramp on the south shore
const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
const B35 = [-79.996, 33.203, -79.984, 33.257], B45 = [-79.993, 33.206, -79.987, 33.254];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.99, 33.2004];
const WINDOW = 420;
const layAt = (mph) => layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.99, 33.25], name: 'Far Flats', n: 5, why: 'x' }],
                                  waterFt: [30, 43], fishFt: [20, 23], windowMin: WINDOW, stopMin: 60,
                                  cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '10:00', trollMph: mph });
const depthAt = ([x, y]) => {
  const inn = (b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  return inn(B45) ? 45 : inn(B35) ? 35 : inn(B20) ? 20 : inn(B10) ? 10 : null;
};

test('laid at 2.0, fished at 1.6: the sweeps are laid again at 1.6, timed at it, and the day fits', async () => {
  if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;
  const { planFromWater } = await import('../js/modules/plan-from-water.js');
  const { loopPieces, loopSteps } = await import('../js/modules/plan-troll-loop.js');
  const { connectionFor } = await import('../js/data/lure-knowledge.js');
  const piecesOf = (day) => {
    const i = day.options.findIndex((o) => o.label === 'Far Flats all day');
    assert.ok(i >= 0, day.options.map((o) => o.label).join(' | '));
    const loop = optionLoop(day, i);
    const pieces = loopPieces(loop, { depthAt, spots: [], slug: 'test_lake', rampName: 'Ramp' });
    pieces.forEach((p, k) => { const leg = loop.legs[k]; p.runId = `test_lake#${leg.name}`; if (leg.run) p.run = leg.run; if (leg.sweep) p.sweep = leg.sweep; });
    return { pieces, steps: loopSteps(loop, pieces) };
  };
  const at2 = layAt(2.0), at16 = layAt(1.6);
  // no sweep turned sooner goes out under the app's shortest sweep, as laid
  for (const d of [at2, at16]) {
    for (const op of d.options) {
      for (const lap of op.laps || []) {
        if (lap.sweep && lap.sweep.short) assert.ok(lap.legs[0].lengthM >= LAP_MIN_OUT_M, `${op.label}: ${lap.legs[0].lengthM} m out`);
      }
    }
  }
  const first = piecesOf(at2);
  const ARIG = 'A-Rig – five 1/2oz heads (~4.1oz)', BUCK = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)';
  let prompt = '';
  const askModel = async ({ user }) => {
    prompt = user;
    return JSON.stringify({
      loadout: { rods: [{ id: 'R5', lure: ARIG, leadFt: 100 }, { id: 'R6', lure: BUCK, leadFt: 80 }] },
      legs: first.pieces.map((p) => ({ runId: p.runId, speedMph: lapOfRun(p.runId) ? 1.6 : 3.0,
                                       deploy: { port: 'R5', starboard: 'R6' }, why: 'cold water, slow' })),
      stops: [], changes: [],
    });
  };
  let commits = 0, askedAt = null;
  const relayAt = (mph) => {
    askedAt = mph;
    const again = piecesOf(at16);
    return { picked: again.pieces, order: again.pieces.map((_, k) => k), troll: again.steps, trollMphWhy: 'the speed the plan fishes',
             commit: () => { commits++; } };
  };
  const base = {
    spots: [], ramp: RAMP, slug: 'test_lake', usableAh: 80, windowMin: WINDOW, launchTime: '10:00', returnTime: '17:00', askModel,
    tackle: TACKLE_INVENTORY.filter((l) => l.trollable).map((l) => l.name),
    connectionOf: (n) => { const hit = TACKLE_INVENTORY.find((l) => l.name === n); return hit ? connectionFor(hit.type) : null; },
    planArgs: { water: 'Test Lake', ramp: 'Ramp', date: '2027-01-02', species: ['Striped Bass'], usableAh: 80,
                tackle: TACKLE_INVENTORY.map((l) => l.name), conditions: {} },
  };
  const r = await planFromWater({ ...base, picked: first.pieces, order: first.pieces.map((_, k) => k), troll: first.steps,
                                  trollMph: 2.0, relayAt });
  assert.ok(r.plan, (r.problems || []).join('; '));
  assert.equal(askedAt, 1.6);
  assert.equal(commits, 1);
  assert.deepEqual([r.relaid.fromMph, r.relaid.mph], [2, 1.6]);
  // the prompt: the laps are laid again, and the clock is the app's
  assert.match(prompt, /it lays them again at the speed you return, so the laps fit the day at that speed/);
  assert.match(prompt, /So the clock is the app's,\s+worked after you answer/);
  assert.doesNotMatch(prompt, /SAY WHERE THE CLOCK RUNS OUT/);
  // every lap at 1.6, timed at it
  const laps = r.plan.legs.filter((l) => lapOfRun(l.runId));
  assert.ok(laps.length >= 2);
  for (const l of laps) {
    assert.equal(l.speedMph, 1.6, l.id);
    const want = l.lengthM / ((1.6 * 1609.344) / 60);
    assert.ok(Math.abs(l.estDurationMin - want) <= 2, `${l.id} ${l.estDurationMin} min for ${l.lengthM} m at 1.6`);
  }
  assert.ok(r.plan.decisions.some((d) => /The sweeps were laid again at the 1\.6 mph the plan fishes/.test(d)), r.plan.decisions.join('\n'));
  assert.ok(!(r.problems || []).some((p) => /never mentioned/.test(p)), (r.problems || []).join('\n'));
  // and the day fits before his last hour, where the day laid at 2.0 and fished at 1.6 ran past it
  const mins = (plan) => (plan.legs || []).reduce((t, l) => t + (Number(l.estDurationMin) || 0), 0);
  const kept = await planFromWater({ ...base, picked: first.pieces, order: first.pieces.map((_, k) => k), troll: first.steps, trollMph: 2.0 });
  assert.equal(kept.relaid, null);
  assert.ok(mins(r.plan) <= WINDOW - 60 + 5, `relaid ${Math.round(mins(r.plan))} min`);
  assert.ok(mins(kept.plan) > mins(r.plan), `kept ${Math.round(mins(kept.plan))} against relaid ${Math.round(mins(r.plan))}`);
});

test('one press lays the day and builds it; the card on the map has no build button', () => {
  const lom = read('../js/modules/loop-on-map.js');
  assert.doesNotMatch(lom, /<button data-lom="build"/);
  assert.match(lom, /const laid = await relay\(\{ fit: true \}\);\n[\s\S]{0,400}if \(laid\) \{ watch\(false\); await build\(\); \}/);
  const ui = read('../js/modules/plan-water-ui.js');
  assert.match(ui, /relayAt: trollOrderOf\(picked\) && T\.areaDay && typeof T\.relayAt === 'function' \? T\.relayAt : undefined,/);
  assert.match(ui, /T\.relayAt = \(mph\) => \{/);
});

test('the blend is asked twice before the default model, and not again when it answered with no wind', async () => {
  const ok = (j) => ({ ok: true, json: async () => j });
  const ANSWER = { hourly: { time: ['2027-01-02T10:00'], windspeed_10m: [5], winddirection_10m: [300], windgusts_10m: [9] }, daily: null };
  let n = 0;
  const flaky = async () => { n++; if (n === 1) throw new Error('timed out'); return ok(ANSWER); };
  const got = await nbmWind(33.5, -80.2, '2027-01-02', { fetchImpl: flaky });
  assert.equal(n, 2);
  assert.deepEqual(got.hourly.windspeed_10m, [5]);
  let m = 0;
  const empty = async () => { m++; return ok({ hourly: { time: ['2027-01-02T10:00'], windspeed_10m: [null] } }); };
  assert.equal(await nbmWind(33.5, -80.2, '2027-01-02', { fetchImpl: empty }), null);
  assert.equal(m, 1);
  let k = 0;
  assert.equal(await nbmWind(33.5, -80.2, '2027-01-02', { fetchImpl: async () => { k++; return { ok: false }; } }), null);
  assert.equal(k, 2);
});
