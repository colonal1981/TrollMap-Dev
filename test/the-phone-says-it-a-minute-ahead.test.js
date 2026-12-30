// Personal use only, not for distribution or resale; not for navigation.
//
// THE PHONE SAYS IT A MINUTE AHEAD, AND THE ECHOMAP GETS NOTHING THAT ALARMS.
//
// Ryan, 2026-11-28: "now that my phone will be open to the app and displayed somewhere where i can see it all day long,
// we can actually use popups instead of boundaries to tell me where the casting stops are or speed changes or pretty
// much any change in the app... lure changes, rod changes all of that can be actual popups in the app". Put to him as
// cards about a minute ahead off the box's GPS, with a buzz, each until Done, and the ECHOMAP's stop alarms, contour
// cues and leg flags gone: "lets build that... make sure the boundary files and routes that could build them go away
// as well".
//
// What these hold:
//   1. a leg's start comes up where something changes -- the lines go in, the rods change, the speed does -- and not
//      where nothing does; a run with the lines up comes up after a leg with them out;
//   2. a casting stop, a lure change and the shallowest water on a leg come up at their own places;
//   3. a popup comes up a minute ahead at the boat's speed, ahead of the boat and not behind it, a leg's start once and
//      a stop again after the boat has been away from it;
//   4. the steering panel shows them off the box's GPS over the whole app, and the phone's own plan notices keep quiet
//      while it does;
//   5. no ADM, no Save ADM, no cue route and no leg flag is written for the unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assemblePlan } from '../js/modules/plan-assemble.js';
import { planPopups, popupsDue, nextAfter, leadM, metres, REARM_M, rigSaid } from '../js/modules/plan-popups.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const exists = (p) => fs.existsSync(new URL(p, import.meta.url));

function cand(id, fromLon, toLon, lat, passes = []) {
  const coordinates = [];
  for (let i = 0; i <= 10; i++) coordinates.push([fromLon + ((toLon - fromLon) * i) / 10, lat]);
  const lengthM = Math.abs(toLon - fromLon) * 111320 * Math.cos((lat * Math.PI) / 180);
  return {
    runId: id, runIndex: Number(id.split('#')[1]), startM: 0, lengthM, depthFt: 22.4,
    start: coordinates[0], end: coordinates[coordinates.length - 1], coordinates,
    passes: passes.map((p, k) => ({ id: `${id}:p${k}`, atM: p.atM, type: p.type, offM: 30, weight: 3,
      at: [fromLon + (toLon - fromLon) * (p.atM / lengthM), lat], structureId: p.structureId ?? null,
      what: p.what ?? p.type, depthFt: p.depthFt ?? null, matchM: 12 })),
    support: null,
  };
}
const LOADOUT = { rods: [
  { id: 'R1', rig: 'fluoro', role: 'troll', lure: 'A-Rig Medium', color: 'Blueback Herring' },
  { id: 'R5', rig: 'snap', role: 'troll', lure: 'Flutter Spoon 3/4oz', color: 'Chrome' },
  { id: 'R7', rig: 'snap', role: 'troll', lure: 'Deep Crank', color: 'Chartreuse' },
  { id: 'R6', rig: 'snap', role: 'cast', lure: 'Walking Bait', color: 'Bone' },
] };
const A = cand('w#1', -80.7200, -80.6800, 34.3800, [{ atM: 1200, type: 'hump', structureId: 'hump_7', what: 'offshore hump', depthFt: 41 }]);
const B = cand('w#2', -80.6700, -80.6400, 34.3850);
const day = (deployB) => assemblePlan({
  candidates: [A, B], launch: [-80.73, 34.38], loadout: LOADOUT, slug: 'wateree_lake', water: 'Lake Wateree, SC',
  ramp: 'Clearwater Cove', launchTime: '06:00', returnTime: '15:00', usableAh: 80,
  deploy: { 'w#1': { port: 'R1', starboard: 'R5' }, 'w#2': deployB },
  stops: [{ runId: 'w#1', structureId: 'w#1:p0', rods: ['R6'], durationMin: 15, why: 'crown' }],
});

test('1. the lines go in at the first leg and after a run; a run with them up says so', () => {
  const plan = day({ port: 'R1', starboard: 'R5' });
  const pops = planPopups(plan);
  const legs = plan.legs.filter((l) => l.type === 'troll');
  const ins = pops.filter((p) => p.kind === 'in');
  assert.deepEqual(ins.map((p) => p.legId), legs.map((l) => l.id), 'each troll leg here follows a run');
  const first = ins[0];
  assert.equal(first.title, 'Lines in');
  assert.deepEqual(first.at, legs[0].coordinates[0]);
  assert.ok(first.lines.some((l) => /^R1 A-Rig Medium/.test(l)) && first.lines.some((l) => /^R5 Flutter Spoon/.test(l)));
  assert.ok(first.lines.includes(`Troll at ${legs[0].speedMph} mph`));
  const ups = pops.filter((p) => p.kind === 'up');
  // the run out of the cove comes before any line is in: nothing to bring up there
  assert.ok(!ups.some((p) => p.legId === plan.legs[0].id));
  assert.ok(ups.length >= 1 && ups.every((p) => p.title === 'Lines up'));
  assert.ok(ups.some((p) => p.sub === 'The way home'));
});

test('1. a change of rods or of speed comes up; the same rods at the same speed do not', () => {
  const pops = planPopups(day({ port: 'R1', starboard: 'R7' }));
  // the two legs are apart, so the second still starts with the lines going in, and says which rod is new
  const second = pops.filter((p) => p.kind === 'in')[1];
  assert.ok(second.lines.some((l) => /^R7 Deep Crank/.test(l)));

  // legs joined one onto the next (a lap's way out and home): only what changes is said
  const line = (a, b) => [[a, 34.38], [(a + b) / 2, 34.38], [b, 34.38]];
  const plan = { legs: [
    { id: 'L1', type: 'troll', startM: 0, lengthM: 1800, speedMph: 2, depthFt: 25, coordinates: line(-80.72, -80.70), stops: [] },
    { id: 'L2', type: 'troll', startM: 1800, lengthM: 1800, speedMph: 2, depthFt: 30, coordinates: line(-80.70, -80.68), stops: [] },
    { id: 'L3', type: 'troll', startM: 3600, lengthM: 1800, speedMph: 3, depthFt: 30, coordinates: line(-80.68, -80.66), stops: [] },
  ], changes: [] };
  const p2 = planPopups(plan).filter((p) => p.id.startsWith('leg:'));
  assert.deepEqual(p2.map((p) => [p.legId, p.kind, p.title]), [['L1', 'in', 'Lines in'], ['L3', 'speed', 'Speed to 3 mph']]);
});

test('1. the same lure let out or wound in is a lead, not a change of rods', () => {
  // as a day read back from a saved file gives them: the timeline the app showed, rods and leads per leg
  const line = (a, b) => [[a, 34.38], [(a + b) / 2, 34.38], [b, 34.38]];
  const rods = (leadR5) => [{ rod: 'R5', lure: 'A-Rig', lead: leadR5 }, { rod: 'R2', lure: 'Deep Crank', lead: 68 }];
  const plan = { legs: [
    { id: 'L1', type: 'troll', startM: 0, lengthM: 1800, speedMph: 2, coordinates: line(-80.72, -80.70) },
    { id: 'L2', type: 'troll', startM: 1800, lengthM: 1800, speedMph: 2, coordinates: line(-80.70, -80.68) },
    { id: 'L3', type: 'troll', startM: 3600, lengthM: 1800, speedMph: 2, coordinates: line(-80.68, -80.66) },
  ], savedTimeline: [
    { type: 'troll', legId: 'L1', rods: rods(96) }, { type: 'troll', legId: 'L2', rods: rods(100) },
    { type: 'troll', legId: 'L3', rods: [{ rod: 'R5', lure: 'A-Rig', lead: 100 }, { rod: 'R3', lure: 'Bucktail', lead: 90 }] },
  ] };
  const legs = planPopups(plan).filter((p) => p.id.startsWith('leg:'));
  assert.deepEqual(legs.map((p) => [p.legId, p.kind, p.title]),
    [['L1', 'in', 'Lines in'], ['L2', 'lead', 'R5 out to 100 ft back'], ['L3', 'rods', 'Change rods']]);
  assert.ok(legs[1].lines.includes('R5 out to 100 ft back (was 96)'));
  assert.ok(legs[2].lines.some((l) => /^R3 Bucktail, 90 ft back \(new\)$/.test(l)));
  assert.ok(legs[2].lines.some((l) => /^R5 A-Rig, 100 ft back$/.test(l)), 'the A-rig stays on: not new');
});

// Ryan, 12/30 on Moultrie: "Omg the plan has changed from 3 then 2 then 1 how am I supposed to know that it doesn't say it
// on the screen or the popup unless I am missing it". The weight goes beside the line out, and a new weight is a change.
test('1. a rod says what pulls its bait beside its line out, and a new weight is a change of rods', () => {
  const line = (a, b) => [[a, 34.38], [(a + b) / 2, 34.38], [b, 34.38]];
  const bucktail = (oz) => ({ rod: 'R3', lure: 'Bucktail', lead: 117, inlineWeight: oz, jigWeight: '', spreader: true });
  const plan = { legs: [
    { id: 'L1', type: 'troll', startM: 0, lengthM: 1800, speedMph: 1.6, coordinates: line(-80.72, -80.70) },
    { id: 'L2', type: 'troll', startM: 1800, lengthM: 1800, speedMph: 1.6, coordinates: line(-80.70, -80.68) },
  ], savedTimeline: [
    { type: 'troll', legId: 'L1', rods: [bucktail('1oz'), { rod: 'R5', lure: 'Frittside', lead: 110, diver: 'Jet Diver 20' }] },
    { type: 'troll', legId: 'L2', rods: [bucktail('2oz'), { rod: 'R5', lure: 'Frittside', lead: 110, diver: 'Jet Diver 20' }] },
  ] };
  const legs = planPopups(plan).filter((p) => p.id.startsWith('leg:'));
  assert.deepEqual(legs.map((p) => [p.legId, p.kind]), [['L1', 'in'], ['L2', 'rods']]);
  assert.ok(legs[0].lines.includes('R3 Bucktail, on the spreader with the 1oz weight, 117 ft back'), legs[0].lines.join(' | '));
  assert.ok(legs[0].lines.includes('R5 Frittside, behind the Jet Diver 20, 110 ft back'));
  assert.ok(legs[1].lines.includes('R3 Bucktail, on the spreader with the 2oz weight, 117 ft back (new)'));
  assert.equal(rigSaid({ inlineWeight: '2oz' }), 'behind the 2oz inline weight');
  assert.equal(rigSaid({ jigWeight: '1/2oz', diver: 'Jet Diver 20' }), 'on the 1/2oz head behind the Jet Diver 20');
  assert.equal(rigSaid({ lure: 'A-Rig' }), '');
});

test('2. a casting stop, a lure change and the shallowest water come up at their own places', () => {
  const plan = day({ port: 'R1', starboard: 'R5' });
  const stop = planPopups(plan).find((p) => p.kind === 'stop');
  const s = plan.legs.flatMap((l) => l.stops || [])[0];
  assert.deepEqual(stop.at, s.at);
  assert.match(stop.title, /^Casting stop: /);
  assert.match(stop.sub, /about 15 min/);
  assert.ok(stop.lines.some((l) => /^R6/.test(l)));

  const line = (a, b) => [[a, 34.38], [(a + b) / 2, 34.38], [b, 34.38]];
  const legs = [
    { id: 'L1', type: 'troll', startM: 0, lengthM: 1835, speedMph: 2, depthFt: 25, coordinates: line(-80.72, -80.70), stops: [],
      envelope: [30, 30, 30, 30, 18, 30, 30, 30, 30, 30], envelopeStepM: 180 },
    { id: 'L2', type: 'troll', startM: 1835, lengthM: 1835, speedMph: 2, depthFt: 30, coordinates: line(-80.70, -80.68), stops: [] },
  ];
  const pops = planPopups({ legs, changes: [{ id: 'C1', atM: 1835, rodId: 'R2', cost: 'fluoro', from: 'spoon', to: 'DD2 Crankbait' }] });
  const ch = pops.find((p) => p.kind === 'change');
  assert.equal(ch.title, 'R2: tie on DD2 Crankbait');
  assert.ok(metres(ch.at, legs[1].coordinates[0]) < 5, 'where L2 starts');
  const sh = pops.find((p) => p.kind === 'depth');
  assert.equal(sh.title, 'Shallow ahead');
  assert.match(sh.sub, /^18 ft/);
  assert.ok(Math.abs(metres(sh.at, legs[0].coordinates[0]) - 4 * 180) < 15, 'at the shallow spot itself, not a spread before it');
  // in the order the boat meets them, and each says what is next
  assert.deepEqual(pops.map((p) => p.atM), pops.map((p) => p.atM).slice().sort((x, y) => x - y));
  assert.match(nextAfter(pops, pops[0]), /^Next: /);
});

test('3. a minute ahead, ahead of the boat; a leg once, a stop again after the boat has been away', () => {
  assert.ok(Math.abs(leadM(2) - 53.6) < 0.5 && Math.abs(leadM(3.5) - 93.9) < 0.5);
  assert.equal(leadM(0), leadM(2), 'no speed: his trolling speed');
  assert.equal(leadM(20), 150);
  const at = [-80.70, 34.38];
  const east = (m) => [at[0] + m / (111320 * Math.cos((34.38 * Math.PI) / 180)), at[1]];
  const pops = [{ id: 'stop:S1', kind: 'stop', at, legId: 'L1', atM: 100, once: false, title: 'Casting stop: hump' },
                { id: 'leg:L2', kind: 'in', at: east(600), legId: 'L2', atM: 700, once: true, title: 'Lines in' }];
  const st = { fired: new Set() };
  const boatAt = (m, course) => { const p = east(m); return { lon: p[0], lat: p[1], mph: 2, courseDeg: course }; };
  assert.deepEqual(popupsDue(pops, boatAt(-80, 90), st), [], 'still 80 m off at 2 mph');
  assert.deepEqual(popupsDue(pops, boatAt(-50, 270), st), [], 'heading away from it');
  assert.deepEqual(popupsDue(pops, boatAt(-50, 90), st).map((p) => p.id), ['stop:S1']);
  assert.deepEqual(popupsDue(pops, boatAt(-10, 90), st), [], 'once on the way in');
  assert.deepEqual(popupsDue(pops, boatAt(560, 90), st).map((p) => p.id), ['leg:L2']);
  // round again: far enough away, the stop comes up once more; the leg's start does not
  popupsDue(pops, boatAt(REARM_M + 50, 90), st);
  assert.deepEqual(popupsDue(pops, boatAt(-50, 90), st).map((p) => p.id), ['stop:S1']);
  assert.deepEqual(popupsDue(pops, boatAt(560, 90), st), []);
  // only the lap the box is on and the next
  const st2 = { fired: new Set() };
  assert.deepEqual(popupsDue(pops, boatAt(-50, 90), st2, { legIds: new Set(['L7']) }), []);
});

test('4. the steering panel shows them off the box\'s GPS, over the whole app, and the phone\'s plan notices keep quiet', () => {
  const panel = read('../js/modules/autopilot-panel.js');
  assert.match(panel, /import \{ planPopups, popupsDue, nextAfter, setPopupsLive \} from '\.\/plan-popups\.js';/);
  // Not off a line that waited in the Bluetooth queue while the page was off the screen (11/30, box-clock.js).
  assert.match(panel, /if \(\/\^HDG \/\.test\(String\(line \|\| ''\)\) && S\.status\.fix && !late\) \{ checkPops\(\);/);
  assert.match(panel, /document\.body\.appendChild\(el\);/);
  assert.match(panel, /if \(P\.showing\) buzz\(\);/);
  assert.match(panel, /data-pop="done">Done<\/button>/);
  assert.match(panel, /setPopupsLive\(st === 'on'\);/);
  // the box's own news comes up too
  assert.match(panel, /title: `\$\{cur\.name\} done`, sub: `On into \$\{next\.name\}`/);
  assert.match(panel, /title: 'Steering fault'/);
  const notes = read('../js/modules/notifications.js');
  assert.match(notes, /for \(const pin of \(popupsLive\(\) \? \[\] : _planPins\)\)/);
});

test('5. no boundary file, no route that could make one, and no leg flag goes to the unit', () => {
  assert.equal(exists('../js/utils/adm.js'), false);
  assert.equal(exists('../js/utils/wood-rings.js'), false);
  const html = read('../index.html');
  assert.equal(/saveAdmBtn|admWoodChk|Save ADM/.test(html), false);
  const io = read('../js/modules/file-io.js');
  assert.equal(/adm\.js|wood-rings|admFile|cueBoundaries/.test(io), false);
  const tracks = read('../js/modules/plan-tracks.js');
  assert.equal(/export function planCueLines|cueTriangle|sym: 'Flag, Green'|sym: 'Flag, Red'/.test(tracks), false);
  const builder = read('../js/modules/plan-builder.js');
  assert.equal(/routeList: \(state\.DATA\.routes/.test(builder), false, 'a saved plan keeps no cue lines');
  const parsers = read('../js/utils/parsers.js');
  assert.match(parsers, /if \(!r \|\| r\.smartPlan \|\| r\.cueKind\) continue;/);
});
