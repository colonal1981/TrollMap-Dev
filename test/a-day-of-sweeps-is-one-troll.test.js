// A day in the areas is one troll: rigged once, shown as one, one track.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-01. Ryan, the first time he opened the Plan tab on a day of sweeps: "i do not like it broke into legs... they
// aren't legs none of this is legs... if i am not changing baits or doing something different then it is just 1 long
// troll". Asked whether the nine bait changes on his Dec 5 plan were fishing or the model filling boxes, and told they
// were the boxes: "hell i hardly ever fish first light... other than no real change... i might change from the hit
// sticks to a-rigs if the hit sticks aren't producing... so having other things available is good". Then: "go ahead
// and build it this way".
//
// What these hold:
//   1. which legs are one troll: consecutive lap legs of one area; a run, a move or another area ends it;
//   2. the model is told to rig a troll once, with the troll's shallowest water as every lap's ceiling;
//   3. whatever it sends back, every lap leg carries the first lap's rods, speed, reason and fallback, no lure change
//      inside the troll survives, and the leads are the same all the way along;
//   4. the Plan tab shows one troll card with its sweeps, the rest of its legs carried but not drawn;
//   5. the map and the unit get one track for it; the phone speaks at its start and nothing more along it;
//   6. the box still gets one route a lap (the far-end and pass questions are its).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layAreas, optionLoop, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { trollGroups, lapOfRun, sweepsOf, sweepsSaid, compassWord } from '../js/utils/one-troll.js';
import { areaDayBlock, lightPromptBlock } from '../js/modules/plan-prompt.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
const B35 = [-79.996, 33.203, -79.984, 33.257], B45 = [-79.993, 33.206, -79.987, 33.254];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.99, 33.2004];
const DAY = layAreas({ ramp: RAMP, daFeatures: LAKE, places: [{ at: [-79.99, 33.25], name: 'Far Flats', n: 5, why: 'x' }],
                       waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY),
                       launchTime: '06:00' });

test('consecutive lap legs of one area are one troll; a run, a move or another area ends it', () => {
  const L = (runId, type = 'troll') => ({ runId, type });
  const legs = [L(null, 'transit'), L('w#run-out'), L('w#area1-lap1-out'), L('w#area1-lap1-back'), L('w#area1-lap2-out'),
                L('w#area1-lap2-back'), L('w#area1-move1'), L('w#area1-lap3-out'), L('w#area1-lap3-back'),
                L('w#area2-lap1-out'), L('w#area2-lap1-back'), L(null, 'transit')];
  assert.deepEqual(trollGroups(legs), [[2, 3, 4, 5], [7, 8], [9, 10]]);
  assert.deepEqual(lapOfRun('w#area2-lap13-back'), { area: 2, lap: 13, half: 'back' });
  assert.equal(lapOfRun('w#area1-move2'), null);
  assert.equal(compassWord([-80, 33], [-79.99, 32.99]), 'southeast');
  const sw = sweepsOf([{ runId: 'w#area1-lap1-out', lengthM: 3000, sweep: { start: [-80, 33], farEnd: [-80.03, 33], turnSpot: { id: 't' } } },
                       { runId: 'w#area1-lap1-back', lengthM: 3200 },
                       { runId: 'w#area1-lap2-out', lengthM: 800, sweep: { start: [-80, 33], farEnd: [-79.99, 32.995], short: true } },
                       { runId: 'w#area1-lap2-back', lengthM: 900 }]);
  assert.deepEqual(sw.map((s) => [s.n, s.way, s.toSpot, s.short, s.lengthM]), [[1, 'west', true, false, 6200], [2, 'southeast', false, true, 1700]]);
  assert.equal(sweepsSaid(sw), '1 west to your turn spot and back, 3.9 mi · 2 southeast turned sooner and back, 1.1 mi');
});

test('the model is told to rig the troll once, and the light is no reason to change on it', () => {
  const b = areaDayBlock([{ runId: 'w#area1-lap1-out', oneTroll: { troll: 1, legs: 4, first: true, firstRunId: 'w#area1-lap1-out' } },
                          { runId: 'w#area1-lap1-back', oneTroll: { troll: 1, legs: 4, first: false, firstRunId: 'w#area1-lap1-out' } }]);
  assert.match(b, /THE LAP LEGS ARE ONE TROLL/);
  assert.match(b, /RIG EACH TROLL ONCE, on its first leg \(w#area1-lap1-out\)/);
  assert.match(b, /i might change from the hit sticks to a-rigs/);
  assert.match(b, /Put no lure change \(`changes`\) on a lap leg/);
  assert.match(b, /`maxRunDepthFt` on every lap leg is already\s+the shallowest water of the whole troll/);
  const pp = read('../js/modules/plan-prompt.js');
  assert.match(pp, /o\.isRiver, \(candidates \|\| \[\]\)\.some\(\(c\) => c && c\.oneTroll\)\)/);
  assert.match(pp, /AND THE DAY IS ONE TROLL RIGGED ONCE \(the AREA DAY block\)/);
  assert.equal(typeof lightPromptBlock, 'function');
});

test('built end to end, the troll carries one rig, one lead, no change inside it, one card, one track', async () => {
  if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;
  const { planFromWater } = await import('../js/modules/plan-from-water.js');
  const { loopPieces, loopSteps } = await import('../js/modules/plan-troll-loop.js');
  const { connectionFor } = await import('../js/data/lure-knowledge.js');
  const { planToTimeline } = await import('../js/modules/plan-to-timeline.js');
  const { planTracks } = await import('../js/modules/plan-tracks.js');
  const { planPopups } = await import('../js/modules/plan-popups.js');
  const { dayPieces } = await import('../js/utils/autopilot-route.js');
  const i = DAY.options.findIndex((o) => o.label === 'Far Flats all day');
  const loop = optionLoop(DAY, i);
  const depthAt = (pt) => {
    const [x, y] = pt;
    const inn = (b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
    return inn(B45) ? 45 : inn(B35) ? 35 : inn(B20) ? 20 : inn(B10) ? 10 : null;
  };
  const pieces = loopPieces(loop, { depthAt, spots: [], slug: 'test_lake', rampName: 'Ramp' });
  pieces.forEach((p, k) => { const leg = loop.legs[k]; p.runId = `test_lake#${leg.name}`; if (leg.run) p.run = leg.run; if (leg.sweep) p.sweep = leg.sweep; });
  const steps = loopSteps(loop, pieces);
  const RUN_BAITS = ['Berkley Deep Hit Stick 9', 'Berkley Flicker Minnow 11D'];
  const ARIG = 'A-Rig – five 1/2oz heads (~4.1oz)', BUCK = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)';
  const laps = pieces.filter((p) => lapOfRun(p.runId));
  assert.ok(laps.length >= 4, `${laps.length} lap legs`);
  let prompt = '';
  // a model that does what the old prompt asked: a different pair, speed and reason on every lap, and a change mid-troll
  const askModel = async ({ user }) => {
    prompt = user;
    return JSON.stringify({
      loadout: { rods: [{ id: 'R1', lure: RUN_BAITS[0], leadFt: 60 }, { id: 'R2', lure: RUN_BAITS[1], leadFt: 60 },
                        { id: 'R5', lure: ARIG, leadFt: 105 }, { id: 'R6', lure: BUCK, leadFt: 80 }] },
      legs: pieces.map((p, k) => ({ runId: p.runId, speedMph: lapOfRun(p.runId) ? 2.0 + (k % 2) * 0.2 : 2.0,
                                    deploy: k % 2 ? { port: 'R6', starboard: 'R5' } : { port: 'R5', starboard: 'R6' },
                                    why: `leg ${k}`,
                                    ifNotProducing: { rodId: 'R1', insteadOf: k % 2 ? 'R6' : 'R5', why: 'slow' } })),
      stops: [], changes: [{ beforeRunId: laps[2].runId, rodId: 'R6', to: ARIG, why: 'afternoon' }],
    });
  };
  const r = await planFromWater({
    picked: pieces, order: pieces.map((_, k) => k), troll: steps, spots: [], ramp: RAMP, slug: 'test_lake', usableAh: 80,
    windowMin: 540, launchTime: '06:00', returnTime: '15:00', askModel,
    tackle: TACKLE_INVENTORY.filter((l) => l.trollable).map((l) => l.name),
    connectionOf: (n) => { const hit = TACKLE_INVENTORY.find((l) => l.name === n); return hit ? connectionFor(hit.type) : null; },
    planArgs: { water: 'Test Lake', ramp: 'Ramp', date: '2026-11-08', species: ['Striped Bass'], usableAh: 80,
                tackle: TACKLE_INVENTORY.map((l) => l.name), conditions: {} },
  });
  assert.ok(r.plan, (r.problems || []).join('; '));
  // 2. the prompt
  assert.match(prompt, /THE LAP LEGS ARE ONE TROLL/);
  assert.match(prompt, /"oneTroll":\{"troll":1,/);
  const ceilings = [...prompt.matchAll(/"runId":"test_lake#area1-lap\d+-(?:out|back)"[^{}]*?"maxRunDepthFt":([\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(ceilings.length >= 2 && new Set(ceilings).size === 1, `ceilings ${ceilings.join(', ')}`);
  // 3. one rig
  const plan = r.plan;
  const lapLegs = plan.legs.filter((l) => lapOfRun(l.runId));
  assert.equal(lapLegs.length, laps.length);
  const d0 = lapLegs[0].deploy;
  assert.ok(d0 && d0.port && d0.starboard && d0.port !== d0.starboard, JSON.stringify(d0));
  for (const l of lapLegs) {
    assert.deepEqual(l.deploy, d0, `${l.id} rods`);
    assert.equal(l.speedMph, lapLegs[0].speedMph, `${l.id} speed`);
    assert.deepEqual(l.ifNotProducing, lapLegs[0].ifNotProducing, `${l.id} fallback`);
    for (const id of ['R5', 'R6']) {
      const lead = (x) => (x.rodPlan && x.rodPlan[id] ? x.rodPlan[id].leadFt : null);
      assert.equal(lead(l), lead(lapLegs[0]), `${l.id} ${id} lead`);
    }
  }
  assert.ok(!(plan.changes || []).some((c) => lapLegs.slice(1).some((l) => Math.abs(c.atM - l.startM) < 1)), 'a change inside the troll');
  assert.ok((plan.decisions || []).some((d) => /One troll, rigged once/.test(d)), (plan.decisions || []).join(' | '));
  // 4. one card
  const t = planToTimeline(plan);
  const trolls = t.timeline.filter((e) => e.type === 'troll' && e.legType === 'troll');
  const shown = trolls.filter((e) => !e.trollCont);
  const troll = shown.find((e) => Array.isArray(e.trollLegIds));
  assert.ok(troll, shown.map((e) => e.label).join(' | '));
  assert.deepEqual(troll.trollLegIds, lapLegs.map((l) => l.id));
  assert.match(troll.label, /^\d+\.\d mi · \d+ sweeps?$/);
  assert.match(troll.sweepsSaid, /^1 \w+ (out|to your turn spot|turned sooner) and back, \d+\.\d mi/);
  assert.equal(troll.lengthM, lapLegs.reduce((a, l) => a + l.lengthM, 0));
  assert.ok(trolls.filter((e) => e.trollCont).every((e) => e.trollCont === troll.legId && e.port === troll.port && e.starboard === troll.starboard));
  // and the document's speed line is the troll's, not one a lap (12/4: "where are these legs? i thought we went to 1 leg")
  const speeds = t.phaseRoutes.filter((x) => lapLegs.some((l) => l.id === x.legId));
  assert.equal(speeds.length, 1, t.phaseRoutes.map((x) => x.phaseName).join(' | '));
  assert.equal(speeds[0].phaseName, `Troll · ${troll.label}`);
  // 5. one track, and the phone says "Lines in" once along it
  const tracks = planTracks(plan).filter((x) => /^Troll/.test(x.name));
  assert.equal(tracks.length, 1);
  assert.match(tracks[0].name, /^Troll · \d+(-\d+)? ft$/);
  assert.ok(tracks[0].name.length <= 20);
  const pops = planPopups(plan).filter((p) => lapLegs.some((l) => l.id === p.legId) && ['in', 'rods', 'speed', 'lead'].includes(p.kind));
  // after the run out with the divers it is the rods coming in; nothing after that until the troll ends
  assert.deepEqual(pops.map((p) => p.legId), [lapLegs[0].id], pops.map((p) => `${p.kind} ${p.legId}`).join(', '));
  // 6. the box: one route a lap, as before
  const pc = dayPieces(plan).filter((p) => p.kind === 'loop');
  assert.equal(pc.length, new Set(lapLegs.map((l) => lapOfRun(l.runId).lap)).size);
});

test('the Plan tab, the print, the saved copy, the rigging list and the map read the troll as one', () => {
  const ui = read('../js/modules/smart-plan-ui.js');
  assert.match(ui, /if \(entry\.type === 'troll' && entry\.trollCont\) return;/);
  assert.match(ui, /\$\{entry\.trollLegIds \? '<div [^']*>Water on this troll<\/div>'/);
  const pb = read('../js/modules/plan-builder.js');
  // the one-page report (1/2/27)
  assert.match(read('../js/modules/plan-one-page.js'), /if \(!e \|\| \(e\.type === 'troll' && e\.trollCont\)\) continue;/);
  assert.match(pb, /\.\.\.\(e\.trollCont \? \{ trollCont: e\.trollCont \} : \{\}\),/);
  assert.match(pb, /const tm = \/\^Troll\(\?: \(\\d\+\)\)\?\$\/\.exec\(legId\);/);
  const ral = read('../js/modules/rods-at-launch.js');
  assert.match(ral, /if \(e\.trollCont\) continue;/);
});
