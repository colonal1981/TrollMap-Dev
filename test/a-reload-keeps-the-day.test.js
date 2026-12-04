// Personal use only, not for distribution or resale; not for navigation.
//
// A RELOAD DOES NOT LOSE THE DAY.
//
// Ryan, 2026-11-28, told that a reload on the water left the steering panel with no plan to send: "you are just now
// telling me that if my phone reloads i have to hope to have signal to get it to steer?", and to keeping it on the
// phone: "lets do that...".
//
// What these hold:
//   1. the plan the box follows is kept on the phone when it is built or loaded, once, and comes back only when the
//      map shows its legs (a map cleared with New, or another plan's, leaves it put away);
//   2. the piece the box is on is kept, and comes back for the same plan within the day, and not once it is off the
//      plan (a tapped route, an option);
//   3. the saved plan file carries each lap's ring, the water and the wood, and reads back into a plan the box can be
//      sent: every leg's line, the laps one way with their rings, the stops, and the popups with their rods;
//   4. the app does each of those where it should: kept where a plan is built or loaded, put back on load, the piece
//      kept and taken up again by the steering panel;
//   5. a day that is one troll (12/1: its laps drawn as one track, "Troll · 21-43 ft") is no different: found 12/3 in
//      his Dec 5 plan, saved with no plan block, because the troll's track was read by its name as a leg the plan did
//      not have, and a reload would not have put the plan back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { keepPlan, keptPlan, keepDay, keptDay, canSteer, onTheMap, planSig, DAY_KEEP_MS, PLAN_KEY, DAY_KEY }
  from '../js/utils/kept-day.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

/** The phone's database, as kept-day.js uses it, in memory. */
function fakeDb() {
  const rows = new Map();
  let puts = 0;
  return {
    rows, get puts() { return puts; },
    ready: () => true,
    put: async (store, obj) => { puts += 1; rows.set(`${store}/${obj.key}`, JSON.parse(JSON.stringify(obj))); },
    get: async (store, key) => rows.get(`${store}/${key}`) || null,
  };
}

const line = (a, b) => [[a, 34.38], [(a + b) / 2, 34.38], [b, 34.38]];
const PLAN = { legs: [
  { id: 'T1', type: 'transit', runId: null, startM: 0, lengthM: 200, coordinates: line(-80.73, -80.728) },
  { id: 'L1', type: 'troll', runId: 'w#area1-lap1-out', startM: 200, lengthM: 1800, coordinates: line(-80.728, -80.71),
    again: [[-80.72, 34.38], [-80.71, 34.381], [-80.72, 34.382], [-80.72, 34.38]] },
  { id: 'L2', type: 'troll', runId: 'w#area1-lap1-back', startM: 2000, lengthM: 1800, coordinates: line(-80.71, -80.728) },
] };
const TRACKS = [{ name: 'T1 · transit', smartPlan: true }, { name: 'L1 · 27 ft', smartPlan: true },
                { name: 'L2 · 33 ft', smartPlan: true }];

test('1. the plan is kept once, and comes back only to a map that shows it', async () => {
  const db = fakeDb();
  assert.equal(canSteer(PLAN), true);
  assert.equal(await keepPlan(PLAN, db), true);
  assert.equal(await keepPlan(PLAN, db), false, 'the same plan is not written twice');
  assert.ok(db.rows.has(`settings/${PLAN_KEY}`));
  const back = await keptPlan(TRACKS, db);
  assert.deepEqual(back, JSON.parse(JSON.stringify(PLAN)));
  // a map he cleared, a map with another plan, a track he loaded himself beside this one
  assert.equal(await keptPlan([], db), null);
  assert.equal(await keptPlan([{ name: 'L7 · 30 ft', smartPlan: true }], db), null);
  assert.equal(onTheMap(PLAN, [...TRACKS, { name: 'my old trip' }]), true, 'his own track is not the plan\'s and does not count');
  // a plan with no line the box could follow is not kept at all
  assert.equal(await keepPlan({ legs: [{ id: 'L1', type: 'troll' }] }, fakeDb()), false);
});

test('2. the piece the box is on comes back for the same plan, the same day, and not once it is off the plan', async () => {
  const db = fakeDb();
  const now = Date.parse('2026-11-30T15:00:00Z');
  await keepDay(PLAN, { i: 2, stay: 2 }, db, now);
  assert.deepEqual(await keptDay(PLAN, db, now + 3600e3), { i: 2, stay: 2 });
  assert.equal(await keptDay(PLAN, db, now + DAY_KEEP_MS + 1), null, 'not the next day');
  const other = { legs: PLAN.legs.map((l) => ({ ...l, lengthM: l.lengthM + 50 })) };
  assert.notEqual(planSig(other), planSig(PLAN));
  assert.equal(await keptDay(other, db, now + 60e3), null, 'not another plan');
  await keepDay(PLAN, null, db, now + 120e3);
  assert.equal(await keptDay(PLAN, db, now + 180e3), null, 'a tapped route or an option took the box off the plan');
  assert.ok(db.rows.has(`settings/${DAY_KEY}`));
});

test('3. the saved file carries what the box needs, and reads back into a plan it can be sent, popups and all', async () => {
  // collectPlan() lives in plan-builder.js, which wires the DOM at load: the stub plan-tracks.test.js uses
  const noop = () => {};
  const stubEl = { value: '', dataset: {}, style: {}, textContent: '', innerHTML: '', appendChild: noop,
                   addEventListener: noop, querySelectorAll: () => [],
                   classList: { add: noop, remove: noop, toggle: noop, contains: () => false } };
  globalThis.window = globalThis.window || globalThis;
  globalThis.document = globalThis.document || {
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: () => ({ ...stubEl }), addEventListener: noop, readyState: 'complete',
  };
  const { assemblePlan } = await import('../js/modules/plan-assemble.js');
  const { materialisePlan } = await import('../js/modules/plan-tracks.js');
  const { planToTimeline, installTimeline } = await import('../js/modules/plan-to-timeline.js');
  const { collectPlan } = await import('../js/modules/plan-builder.js');
  const { boxPlanFromSaved } = await import('../js/modules/saved-plan-alerts.js');
  const { dayPieces } = await import('../js/utils/autopilot-route.js');
  const { planPopups } = await import('../js/modules/plan-popups.js');
  const { state } = await import('../js/core/state.js');

  const cand = (id, a, b, lat) => {
    const coordinates = [];
    for (let i = 0; i <= 10; i++) coordinates.push([a + ((b - a) * i) / 10, lat]);
    const lengthM = Math.abs(b - a) * 111320 * Math.cos((lat * Math.PI) / 180);
    return { runId: id, runIndex: 1, startM: 0, lengthM, depthFt: 22.4, start: coordinates[0],
             end: coordinates[coordinates.length - 1], coordinates, passes: [], support: null };
  };
  const plan = assemblePlan({
    candidates: [cand('w#area1-lap1-out', -80.7200, -80.6800, 34.3800), cand('w#area1-lap1-back', -80.6800, -80.7200, 34.3830)],
    launch: [-80.73, 34.38], loadout: { rods: [
      { id: 'R1', rig: 'fluoro', role: 'troll', lure: 'A-Rig Medium', color: 'Blueback Herring' },
      { id: 'R5', rig: 'snap', role: 'troll', lure: 'Flutter Spoon 3/4oz', color: 'Chrome' }] },
    slug: 'wateree_lake', water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', launchTime: '09:00', returnTime: '17:00',
    usableAh: 80, deploy: { 'w#area1-lap1-out': { port: 'R1', starboard: 'R5' }, 'w#area1-lap1-back': { port: 'R1', starboard: 'R5' } },
  });
  // the lap's ring, and the water under its way out, as an area day lays them
  const troll = plan.legs.filter((l) => l.type === 'troll');
  const lapEnd = troll[troll.length - 1];
  lapEnd.again = [...lapEnd.coordinates.map((q) => [q[0] + 1e-9, q[1]]), ...troll[0].coordinates.slice(1, 4), lapEnd.coordinates[0]];
  troll[0].envelope = [30, 30, 30, 18, 30, 30, 30, 30];
  troll[0].envelopeStepM = 400;

  state.DATA = { waypoints: [], tracks: [] };
  materialisePlan(plan, { launch: [-80.73, 34.38], win: {} });
  installTimeline(window, planToTimeline(plan));
  window._planV2 = plan;
  window._planV2Result = null;
  const file = JSON.parse(JSON.stringify(collectPlan()));
  assert.ok(file.plan, 'the file carries its plan block');
  const saved = file.plan.legs.find((l) => l.id === lapEnd.id);
  assert.ok(Array.isArray(saved.again) && saved.again.length === lapEnd.again.length, 'the lap\'s ring');
  assert.equal(saved.coordinates, undefined, 'the line is the track, not written twice');
  assert.deepEqual(file.plan.legs.find((l) => l.id === troll[0].id).envelope, troll[0].envelope);

  const box = boxPlanFromSaved(file);
  assert.ok(canSteer(box));
  for (const l of plan.legs) {
    const b = box.legs.find((x) => x.id === l.id);
    assert.equal(b.coordinates.length, l.coordinates.length, `${l.id} has its line back`);
    assert.ok(Math.abs(b.coordinates[0][0] - l.coordinates[0][0]) < 1e-9 && Math.abs(b.coordinates[0][1] - l.coordinates[0][1]) < 1e-9);
  }
  // to the box: the lap one way with its ring, as on the day it was built
  const pieces = dayPieces(box);
  const lap = pieces.find((q) => q.kind === 'loop' && q.legIds.includes(lapEnd.id));
  assert.ok(lap && lap.again && lap.closed === false, pieces.map((q) => `${q.name} ${q.closed}`).join(', '));
  // the popups: the lines going in with their rods, read from the day the app showed, and the shallow spot
  const pops = planPopups(box);
  const lin = pops.find((q) => q.kind === 'in');
  assert.ok(lin && lin.lines.some((t) => /^R1 A-Rig Medium/.test(t)), JSON.stringify(lin));
  assert.ok(pops.some((q) => q.kind === 'depth'), 'the shallowest water on the leg');
  // and a plan read back like this is the plan the map shows, so a reload brings it back too
  assert.ok(onTheMap(box, state.DATA.tracks));
});

test('4. kept where a plan is built or loaded, put back on load, the piece kept and taken up by the steering panel', () => {
  assert.match(read('../js/modules/plan-water-ui.js'), /window\._planV2 = r\.plan;\n  window\._planV2Result = r;\n[^\n]*\n  keepPlan\(r\.plan\);/);
  assert.match(read('../js/modules/smart-plan-v2-wiring.js'), /function finish\(r, gpx\) \{[\s\S]{0,300}keepPlan\(r\.plan\);/);
  const builder = read('../js/modules/plan-builder.js');
  assert.match(builder, /const box = boxPlanFromSaved\(p\);\n  const planBack = box \|\| p\.plan;\n  window\._planV2 = planBack;\n  keepPlan\(planBack\);/);
  assert.match(builder, /again: Array\.isArray\(l\.again\) && l\.again\.length > 2/);
  const main = read('../js/main.js');
  assert.match(main, /await restoreWorkingData\(\);[\s\S]{0,700}const plan = await keptPlan\(state\.DATA && state\.DATA\.tracks\);[\s\S]{0,120}window\._planV2 = plan;/);
  assert.match(main, /new CustomEvent\('trollmap:plan-back'\)/);
  const panel = read('../js/modules/autopilot-panel.js');
  assert.match(panel, /window\.addEventListener\('trollmap:plan-back', \(\) => resumeDay\(\)\)/);
  assert.match(panel, /setPopupsLive\(st === 'on'\);\n        if \(st === 'on'\) resumeDay\(\);/);
  assert.match(panel, /dropPopAsks\(\);\n  keepDay\(window\._planV2, S\.day\);/, 'each piece sent is kept');
  assert.match(panel, /day\.stay = day\.i;\n    keepDay\(window\._planV2, day\);/, 'going round a lap is kept');
  assert.equal((panel.match(/S\.day = null;\n  keepDay\(window\._planV2, null\);/g) || []).length, 2, 'a tapped route and an option take the box off the plan');
});

test('5. one troll: the file carries its plan and each lap\'s line, and a reload or a load puts it back for the box', async () => {
  const { assemblePlan } = await import('../js/modules/plan-assemble.js');
  const { materialisePlan } = await import('../js/modules/plan-tracks.js');
  const { planToTimeline, installTimeline } = await import('../js/modules/plan-to-timeline.js');
  const { collectPlan } = await import('../js/modules/plan-builder.js');
  const { boxPlanFromSaved } = await import('../js/modules/saved-plan-alerts.js');
  const { dayPieces } = await import('../js/utils/autopilot-route.js');
  const { state } = await import('../js/core/state.js');
  // a sweep out and back from where the lines go in, the back starting where the out ends: one troll
  const leg = (id, pts) => {
    let lengthM = 0;
    for (let k = 1; k < pts.length; k++) lengthM += Math.hypot((pts[k][0] - pts[k - 1][0]) * 111320 * Math.cos(34.38 * Math.PI / 180), (pts[k][1] - pts[k - 1][1]) * 110540);
    return { runId: id, runIndex: 1, startM: 0, lengthM, depthFt: 22.4, start: pts[0], end: pts[pts.length - 1], coordinates: pts,
             passes: [], support: null };
  };
  const out = Array.from({ length: 11 }, (_, i) => [-80.72 + 0.004 * i, 34.38]);
  const back = Array.from({ length: 11 }, (_, i) => [-80.68 - 0.004 * i, 34.38 + (i ? 0.0004 : 0)]);
  const plan = assemblePlan({
    candidates: [leg('w#area1-lap1-out', out), leg('w#area1-lap1-back', back)],
    launch: [-80.73, 34.38], loadout: { rods: [
      { id: 'R1', rig: 'fluoro', role: 'troll', lure: 'A-Rig Medium', color: 'Blueback Herring' },
      { id: 'R5', rig: 'snap', role: 'troll', lure: 'Flutter Spoon 3/4oz', color: 'Chrome' }] },
    slug: 'wateree_lake', water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', launchTime: '09:00', returnTime: '17:00',
    usableAh: 80, deploy: { 'w#area1-lap1-out': { port: 'R1', starboard: 'R5' }, 'w#area1-lap1-back': { port: 'R1', starboard: 'R5' } },
  });
  const laps = plan.legs.filter((l) => l.type === 'troll');
  assert.equal(laps.length, 2);
  state.DATA = { waypoints: [], tracks: [] };
  materialisePlan(plan, { launch: [-80.73, 34.38], win: {} });
  const troll = state.DATA.tracks.find((t) => /^Troll/.test(t.name));
  assert.ok(troll, `one track for the troll: ${state.DATA.tracks.map((t) => t.name).join(', ')}`);
  assert.deepEqual(troll.trollLegIds, laps.map((l) => l.id));
  // the plan on the map, as a reload reads it
  assert.ok(onTheMap(plan, state.DATA.tracks), 'a reload puts it back');
  installTimeline(window, planToTimeline(plan));
  window._planV2 = plan;
  window._planV2Result = null;
  const file = JSON.parse(JSON.stringify(collectPlan()));
  assert.ok(file.plan, 'the file carries its plan block');
  assert.deepEqual(file.gpx.trackList.find((t) => /^Troll/.test(t.name)).trollLegIds, laps.map((l) => l.id));
  for (const l of laps) {
    const saved = file.plan.legs.find((x) => x.id === l.id);
    assert.equal(saved.coordinates.length, l.coordinates.length, `${l.id}: its line on the leg, the troll's track draws them all`);
  }
  assert.equal(file.plan.legs.find((x) => x.type === 'transit').coordinates, undefined, 'a leg with its own track: the line is the track');
  const box = boxPlanFromSaved(file);
  assert.ok(canSteer(box));
  for (const l of laps) {
    const b = box.legs.find((x) => x.id === l.id);
    assert.ok(b.coordinates.every((q, k) => Math.abs(q[0] - l.coordinates[k][0]) < 1e-6 && Math.abs(q[1] - l.coordinates[k][1]) < 1e-6), `${l.id} has its line back`);
  }
  assert.ok(dayPieces(box).length >= 1, 'the box can be sent it');
  assert.ok(onTheMap(box, state.DATA.tracks), 'and a reload after a load puts it back too');
  // the track drawn back from the file says which laps it draws (plan-builder.js restorePlanView())
  assert.match(read('../js/modules/plan-builder.js'), /trollLegIds: trollLegIds\.slice\(\)/);
});
