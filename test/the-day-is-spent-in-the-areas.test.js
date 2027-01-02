// Personal use only, not for distribution or resale; not for navigation.
//
// THE DAY IS SPENT IN THE AREAS THE REPORTS NAME, NOT TURNED AT THEM; A RUN IS TROLLED AT 3 MPH WITH TWO DEEP DIVERS;
// AND SPEED SETS HOW DEEP A SINKING BAIT RUNS.
//
// Ryan, 2026-11-06, on the loops laid through the report places from Short Stay on Moultrie: "we shouldn't let the
// route length dictate trolling speed... faster you go the shallower the sinking lures run... why is that loop is so
// long does it need to be that long... do all 3 loops need to be ran"; "just because a place is mentioned in a report
// why would there be a turn there?"; of the dam and the Bonneau flats, "those are 2 different areas to concentrate
// in"; of the run, "lets do it at about 3 mph and during that time put 2 deep diving crankbaits that match the fishing
// depth and allowable depth for that run"; and of the crankbaits, "anything 3.5 and higher is where i have seen the
// most issues". Shown a sample of the day laid that way: "yeah that works... i think...".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layAreas, optionLoop, optionLines, runDivers, runCrankbaits, diversStretch, RUN_MPH, AREA_R_M, MIN_MOVE_M } from '../js/modules/plan-areas.js';
import { loopSteps } from '../js/modules/plan-troll-loop.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { LURE_KNOWLEDGE, CRANK_MAX_MPH, depthWindow, leadForDepth } from '../js/data/lure-knowledge.js';
import { planArgsFrom, areaDayBlock } from '../js/modules/plan-prompt.js';
import { dayCost } from '../js/modules/plan-water.js';
import { metresBetween as metres } from '../js/modules/plan-candidates.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const CRANKS = runCrankbaits(TACKLE_INVENTORY);

test('his deep divers top out under 3.5 mph, and a run picks two of them', () => {
  for (const [t, k] of Object.entries(LURE_KNOWLEDGE)) if (/^crankbait_/.test(t)) assert.equal(k.speed.max, CRANK_MAX_MPH, t);
  assert.ok(CRANK_MAX_MPH < 3.5 && CRANK_MAX_MPH >= RUN_MPH);
  assert.equal(RUN_MPH, 3);
  // his box by name (11/22): more than two divers rated to 18 ft or deeper, so a run has a pair to choose from
  assert.ok(CRANKS.filter((c) => c.min >= 18).length > 2, CRANKS.map((c) => `${c.name} ${c.min}-${c.max}`).join('; '));
});

// A run out of a cove: 600 m under 20 ft, then 34 ft or more the rest of the way, as from Short Stay to Bonneau.
const station = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const RUN = station(150, (i) => (i < 15 ? 8 + i : 34 + (i % 7)));
const CUM = station(150, (i) => i * 40);

test('the two divers clear the run and sit near the fish; the lines go in where the water holds for them', () => {
  const r = runDivers(RUN, CUM, CRANKS, { fishFt: [20, 23] });
  // the two of his that cover 20-23 ft whole: the Deep Hit Stick 9 (18-24) and the Flicker Minnow 11D (18-23)
  assert.deepEqual(r.rods.map((x) => x.name).sort(), ['Berkley Deep Hit Stick 9', 'Berkley Flicker Minnow 11D']);
  assert.ok(r.floorFt >= 34 && r.needFt === 29, `floor ${r.floorFt}, need ${r.needFt}`);
  assert.ok(r.linesInM >= 560 && r.linesInM <= 640, `lines in at ${r.linesInM} m`);
  // fish shallower: the pair that covers them
  const s = runDivers(RUN, CUM, CRANKS, { fishFt: [14, 17] });
  assert.ok(s.rods.some((x) => x.type === 'crankbait_dd1'), s.rods.map((x) => x.type).join());
  // a run over 22 ft water: nothing rated past 17 ft goes out
  const low = runDivers(station(150, (i) => (i < 5 ? 6 : 22)), CUM, CRANKS, { fishFt: [20, 23] });
  assert.ok(low.rods.length && low.rods.every((x) => x.max <= 17), low.rods.map((x) => x.name).join());
  // never water for a deep diver past the cove: lines up, and why
  const none = runDivers(station(150, () => 7), CUM, CRANKS, {});
  assert.equal(none.rods.length, 0);
  assert.match(none.why, /never holds water deep enough|under/);
});

// A lake on a grid: a rectangle 1.9 km by 6.7 km, deepening to a 45 ft core, the ramp on the south shore.
// Each band a ring round the next deeper one, the way a pack's depth areas are cut.
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
const B35 = [-79.996, 33.203, -79.984, 33.257], B45 = [-79.993, 33.206, -79.987, 33.254];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.99, 33.2004];
const PLACES = [{ at: [-79.99, 33.25], name: 'Far Flats', n: 5, why: 'x' }, { at: [-79.99, 33.208], name: 'Near Point', n: 3, why: 'y' }];
const DAY = layAreas({ ramp: RAMP, daFeatures: LAKE, places: PLACES, waterFt: [30, 43], fishFt: [20, 23], windowMin: 540,
                       stopMin: 0, cranks: CRANKS, launchTime: '06:00' });

test('each place is an area, measured by water from the ramp; the near one has no run', () => {
  assert.ok(!DAY.error, DAY.error);
  assert.equal(DAY.radiusM, AREA_R_M);
  // the sweeps are laid along the middle of the reports' water and HELD over all of it (12/1, plan-held.js): "it wanted to
  // hug too closely to one depth... a depth range is more realistic"
  assert.deepEqual(DAY.lines, [37]);
  for (const a of DAY.areas) for (const l of a.laps) {
    assert.ok(l.sweep && l.sweep.held, `${a.name}: held`);
    assert.deepEqual(l.sweep.rangeFt, [30, 43]);
    // never over water shallower than the reports' own shallowest (his call, 12/1, after 15 ft under 12-20 ft lures)
    assert.equal(l.sweep.floorFt, 30);
    assert.deepEqual([l.sweep.outRangeFt, l.sweep.backRangeFt], [[30, 37], [37, 43]]);
  }
  const far = DAY.areas.find((a) => a.name === 'Far Flats'), near = DAY.areas.find((a) => a.name === 'Near Point');
  assert.ok(far && near);
  assert.ok(near.near, 'the near point is lines in by the ramp');
  assert.ok(!far.near && far.run.trolledM > 2000, `far run ${far.run.trolledM} m`);
  assert.deepEqual(far.run.rods.map((r) => r.name).sort(), ['Berkley Deep Hit Stick 9', 'Berkley Flicker Minnow 11D']);
  assert.ok(far.acres > 0 && near.acres > 0);
  for (const a of DAY.areas) {
    assert.ok(a.laps.length >= 1);
    // a sweep to new water may reach half a sweep farther (12/27, NEW_SWEEPS_EACH_WAY): its bound is half again
    for (const l of a.laps) assert.ok(l.minutes > 10 && l.minutes <= (l.sweep && l.sweep.fresh ? 195 : 130), `${a.name} loop ${l.lineFt}: ${l.minutes} min`);
  }
});

// "i think for trolling by the dam we could find some more loops instead of just repeating the same exact ones" (11/6),
// and since 2026-11-30 the laps are sweeps from where the lines go in: "this allows me to come back by the ramp for a
// decision", and "make sure this replaces what is currently used for routes in the app".
test('an area is 1.5 miles round the place, and its day is sweeps from where the lines go in, one way then the other', () => {
  assert.equal(AREA_R_M, 2414);
  const far = DAY.areas.find((a) => a.name === 'Far Flats');
  assert.ok(far.sweeps, 'the laps are sweeps');
  assert.ok(far.laps.length >= 2, `${far.laps.length} sweeps`);
  // every sweep starts and ends by where the lines go in
  for (const l of far.laps) {
    assert.ok(metres(l.start, far.entry) < 900 && metres(l.end, far.entry) < 900, `${l.sweep.arm} ${l.lineFt}`);
    assert.ok(Array.isArray(l.sweep.farEnd) && l.sweep.outM > 600);
  }
  // no two sweeps the same water (since 12/27 an arm may have more than one, each to new water: `fresh`), one way then the
  // other to start, and no sweep gone round again while one to new water is left unfished (his 12/27: "it makes 0 sense to
  // repeat water")
  const keyOf = (l) => `${l.sweep.arm}${l.sweep.fresh || 0}`;
  assert.equal(new Set(far.laps.map(keyOf)).size, far.laps.length);
  const op = DAY.options.find((o) => o.label === 'Far Flats all day');
  const step = op.steps.find((x) => x.kind === 'area');
  const arms = step.lapList.map((l) => l.sweep.arm);
  if (new Set(far.laps.map((l) => l.sweep.arm)).size === 2 && arms.length > 1) assert.notEqual(arms[1], arms[0], arms.join());
  const seen = new Set();
  for (const l of step.lapList) {
    const k = keyOf(l);
    if (seen.has(k) && !l.sweep.short) assert.ok(far.laps.every((x) => seen.has(keyOf(x))), `${k} gone round again before new water: ${step.lapList.map(keyOf).join()}`);
    seen.add(k);
  }
  // the laps are the sweeps one way and the other, the last turned sooner where the day had time left (shortSweep())
  assert.ok(step.lapList.every((l) => far.laps.includes(l) || (l.sweep && l.sweep.short)), 'sweeps, or the last turned sooner');
  assert.match(optionLines(DAY, op).join('\n'), /Far Flats: \d+ sweeps from where the lines go in, one way then the other, .* on them; at each far end: same side, across, or farther/);
  // the sweeps to new water are said, as many as the day fishes
  const freshN = new Set(step.lapList.filter((l) => l.sweep.fresh).map(keyOf)).size;
  if (freshN) assert.match(optionLines(DAY, op).join('\n'), new RegExp(`one way then the other, ${freshN} of them to new water`));
  else assert.doesNotMatch(optionLines(DAY, op).join('\n'), /to new water/);
});

test('the options: each area all day and both, every minute of the window accounted for, no filler loop', () => {
  const labels = DAY.options.map((o) => o.label);
  assert.ok(labels.includes('Far Flats all day') && labels.includes('Near Point all day'));
  assert.ok(labels.some((l) => /, then /.test(l)), labels.join(' | '));
  for (const op of DAY.options) {
    const up = op.steps.filter((s) => s.kind === 'up').reduce((a, s) => a + s.min, 0);
    const total = op.fishingMin + op.runningMin + op.leftMin + up;
    assert.ok(Math.abs(total - 540) <= 4, `${op.label}: ${total} of 540`);
    for (const s of op.steps.filter((x) => x.kind === 'area')) {
      const area = DAY.areas.find((a) => a.key === s.area);
      assert.ok(s.leftMin < Math.max(...area.laps.map((l) => l.minutes)), 'less than a lap is left over');
    }
  }
  const both = DAY.options.find((o) => /, then /.test(o.label));
  assert.match(both.label, /^Near Point, then Far Flats$/, 'the nearer first');
  const lines = optionLines(DAY, both);
  assert.match(lines[0], /^06:00 lines up out of the cove/);
  assert.ok(lines.some((l) => / run to Far Flats at 3 mph, .* trolling Berkley Deep Hit Stick 9/.test(l)), lines.join('\n'));
  assert.match(lines[lines.length - 1], /at the ramp$/);
});

test('an option is laid as the loop the app builds from: run out, laps, run home; a run carries its speed and baits', () => {
  const i = DAY.options.findIndex((o) => o.label === 'Far Flats all day');
  const loop = optionLoop(DAY, i);
  assert.equal(loop.mode, 'areas');
  assert.equal(loop.legs[0].name, 'run-out');
  assert.equal(loop.legs[loop.legs.length - 1].name, 'run-home');
  assert.ok(loop.legs.slice(1, -1).every((l) => /^area1-(lap\d+-(out|back)|move\d+)$/.test(l.name)), loop.legs.map((l) => l.name).join());
  // sweeps all start where the lines go in, so there is no move between them; any there is is a leg of its own
  const moves = loop.legs.filter((l) => /-move\d+$/.test(l.name));
  for (const l of [loop.legs[0], loop.legs[loop.legs.length - 1], ...moves]) {
    assert.equal(l.run.mph, 3);
    assert.equal(l.run.rods.length, 2);
  }
  for (const l of moves) {
    assert.ok(l.lengthM >= MIN_MOVE_M && l.run.floorFt >= l.run.needFt, `${l.name}: ${l.lengthM} m over ${l.run.floorFt} ft`);
    assert.equal(l.half, 'run');
  }
  // every sweep held over the range, and each carries what its far end offers
  assert.ok(loop.legs.filter((l) => l.half === 'out' && l.area).every((l) => l.sweep && l.sweep.held), 'held');
  assert.ok(loop.legs.filter((l) => /-lap\d+-out$/.test(l.name)).every((l) => l.sweep && Array.isArray(l.sweep.farEnd)));
});

// "as long as the app has me travelling at 3mph with double crankbaits in the water then the transit time is still
// fishing time"; and of a cue on the water to pull them: "adding more things to the fish finder map is not going to help
// me" (11/6). Two deep pockets with a 10 ft bar across the whole lake between them.
const poly = (outer, holes, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: [ring(outer), ...holes.map((h) => ring(h).reverse())] } });
const BAR = (() => {
  const OUT = [-80.0, 33.2, -79.98, 33.242];
  const S20 = [-79.998, 33.2015, -79.982, 33.2185], N20 = [-79.998, 33.2215, -79.982, 33.2405];
  const S35 = [-79.996, 33.203, -79.984, 33.217], N35 = [-79.996, 33.223, -79.984, 33.239];
  const S45 = [-79.993, 33.206, -79.987, 33.214], N45 = [-79.993, 33.226, -79.987, 33.236];
  return [poly(OUT, [S20, N20], 10), poly(S20, [S35], 20), poly(N20, [N35], 20), poly(S35, [S45], 35), poly(N35, [N45], 35),
          poly(S45, [], 45), poly(N45, [], 45)];
})();
const BAR_DAY = layAreas({ ramp: RAMP, daFeatures: BAR, places: [{ at: [-79.99, 33.22], name: 'The Bar', n: 5, why: 'x' }],
                           waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0, cranks: CRANKS, launchTime: '06:00' });

test('sweeps keep to their own pocket: no lap crosses the bar, and every minute is accounted for', () => {
  assert.ok(!BAR_DAY.error, BAR_DAY.error);
  const op = BAR_DAY.options[0];
  const step = op.steps.find((x) => x.kind === 'area');
  for (const m of step.moveList) if (m.kind === 'join') assert.ok(m.m < MIN_MOVE_M);
  // every minute: the sweeps, the moves, what the wide turns between them give back (plan-turns.js), what is his
  const onLoops = step.lapList.reduce((a, l) => a + l.minutes, 0);
  const moving = step.moveList.reduce((a, m) => a + m.minutes, 0);
  assert.ok(Math.abs(onLoops + moving - step.givenBackMin - step.min) <= 2, `${onLoops} + ${moving} - ${step.givenBackMin} vs ${step.min}`);
  // a sweep follows its line, so none goes over the 10 ft bar
  const loop = optionLoop(BAR_DAY, 0);
  for (const l of loop.legs.filter((x) => /-lap\d+-/.test(x.name))) {
    const south = l.coords.filter((c) => c[1] < 33.22).length, north = l.coords.length - south;
    assert.ok(!south || !north || l.coords.every((c) => c[1] < 33.2185 || c[1] > 33.2215), `${l.name} stays off the bar`);
  }
});

test('a move puts the divers in where its water first holds them and takes them up where it stops; shallower between is lines up', () => {
  const cum = Array.from({ length: 60 }, (_, i) => i * 40);
  const deep = (i) => 45;
  // shallow at both ends: in at the first station that holds, up at the last
  const ends = diversStretch(cum.map((_, i) => (i < 3 ? 22 : i > 55 ? 27 : deep(i))), cum, 30);
  // (a station counts as the deeper of it and the one before, so the first shallow one after deep water still holds)
  assert.deepEqual([ends.inM, ends.outM], [120, 2240]);
  assert.equal(ends.trolledM, 2120);
  assert.equal(ends.floorFt, 45);
  // a 40 m blip is not counted, two stations are
  assert.ok(diversStretch(cum.map((_, i) => (i === 30 ? 25 : 45)), cum, 30).trolledM);
  const mid = diversStretch(cum.map((_, i) => (i === 30 || i === 31 ? 25 : 45)), cum, 30);
  assert.equal(mid.why, 'shallower water between');
  // what holds is too little of it to change baits for
  assert.match(diversStretch(cum.map((_, i) => (i > 10 && i < 20 ? 45 : 20)), cum, 30).why, /too little/);
  assert.match(diversStretch(cum.map(() => 20), cum, 30).why, /never/);
  // on the lake: a move with the divers is that stretch, and where it stops short of the next loop, the loop says lines up
  for (const day of [DAY, BAR_DAY]) {
    day.options.forEach((op, i) => {
      const loop = optionLoop(day, i);
      const steps = op.steps.filter((x) => x.kind === 'area');
      for (const st of steps) for (const m of st.moveList.filter((x) => x.kind === 'divers')) {
        assert.ok(m.inM >= 0 && m.outM <= m.m && m.trolledM === m.outM - m.inM, `${m.inM}-${m.outM} of ${m.m}`);
      }
      for (const [k, l] of loop.legs.entries()) {
        if (!/-move\d+$/.test(l.name)) continue;
        const mv = steps.flatMap((x) => x.moveList).find((x) => x.coords === l.coords);
        if (mv && mv.m - mv.outM > 20 && loop.legs[k + 1]) assert.ok(loop.legs[k + 1].upBefore, `${l.name}: lines up after it`);
      }
    });
  }
});

test('the price of a day counts a run at its own 3 mph', () => {
  const c = [[-79.99, 33.21], [-79.99, 33.24]];
  const lengthM = 3336;
  const at2 = dayCost([{ coords: c, lengthM }], { ramp: RAMP, usableAh: 80, windowMin: 540 });
  const at3 = dayCost([{ coords: c, lengthM, run: { mph: 3 } }], { ramp: RAMP, usableAh: 80, windowMin: 540 });
  assert.ok(at3.min < at2.min - 15, `${at3.min} vs ${at2.min}`);
});

test('the plan holds a run at its speed and puts its two divers out, whatever the model sent', () => {
  const run = { mph: 3, rods: ['Berkley Flicker Minnow 11D', 'Berkley Deep Hit Stick 9'], floorFt: 34 };
  const cands = [{ runId: 'w#run-out', run }, { runId: 'w#area1-lap1-out' }];
  const res = {
    loadout: { rods: [{ id: 'R1', lure: 'Berkley Flicker Minnow 11D' }, { id: 'R2', lure: 'Berkley Deep Hit Stick 9' },
                      { id: 'R5', lure: 'A-Rig – five 1/2oz heads (~4.1oz)' }, { id: 'R3', lure: 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)' }] },
    legs: [{ runId: 'w#run-out', speedMph: 2.2, deploy: { port: 'R5', starboard: 'R3' } },
           { runId: 'w#area1-lap1-out', speedMph: 2.0, deploy: { port: 'R5', starboard: 'R3' } }],
  };
  const a = planArgsFrom(res, cands, { tackle: TACKLE_INVENTORY.map((l) => l.name) });
  const runLeg = a.candidates.find((c) => c.runId === 'w#run-out');
  assert.equal(runLeg.speedMph, 3);
  const dep = a.deploy['w#run-out'];
  const lures = [dep.port, dep.starboard].map((id) => a.loadout.rods.find((r) => r.id === id).lure).sort();
  assert.deepEqual(lures, ['Berkley Deep Hit Stick 9', 'Berkley Flicker Minnow 11D']);
  assert.equal(a.candidates.find((c) => c.runId === 'w#area1-lap1-out').speedMph, 2.0);
});

test('the model is told what a run and a lap are, and never to change the speed to fit the day', () => {
  assert.equal(areaDayBlock([{ runId: 'x' }]), '');
  const b = areaDayBlock([{ runId: 'w#run-out', theRun: { mph: 3, baits: ['Berkley Flicker Minnow 11D', 'Berkley Deep Hit Stick 9'] } }]);
  assert.match(b, /A LEG CARRYING `theRun` IS A RUN: the run out, across or home, or a move from one loop to the next/);
  assert.match(b, /`areaN-moveK`/);
  assert.match(b, /has no leg: it is run with the lines up from its start, and the plan says so/);
  assert.match(b, /NEVER RAISE IT TO FIT THE DISTANCE INTO THE TIME/);
  const pp = read('../js/modules/plan-prompt.js');
  assert.match(pp, /\$\{areaDayBlock\(candidates\)\}/);
  assert.match(pp, /AND NEVER BY TROLLING FASTER OR SLOWER THAN THE BAITS WANT/);
  const pf = read('../js/modules/plan-from-water.js');
  assert.match(pf, /run: piece\.run \|\| undefined,/);
  assert.match(pf, /theRun: l\.run \? \{ mph: l\.run\.mph, baits: l\.run\.rods/);
});

test('the one troll is laid in the areas where the reports name them, and the map lets him pick the day', () => {
  const ui = read('../js/modules/plan-water-ui.js');
  assert.match(ui, /T\.reportAreas = areasFromReports\(tw, T\.species, \{ ramp: T\.ramp, reachM: runReachM \}\);/);
  // 12/21: laid with his crankbaits' floor first, and without it where no day fits (bait-floor.js)
  assert.match(ui, /const lay = \(withBait, mph = T\.layMph\) => layAreas\(\{/);
  assert.match(ui, /day = lay\(true\);/);
  assert.match(ui, /export function layAreaOption\(i\)/);
  const lom = read('../js/modules/loop-on-map.js');
  // a pick is not a click on the water: stopped at the bar, and laid once the click is done (live check, 11/6)
  assert.match(lom, /else if \(what === 'area-opt'\) \{\s+[\s\S]{0,400}e\.stopPropagation\(\);\s+const i = Number\(a\.dataset\.i\);\s+setTimeout\(\(\) => pickArea\(i\), 0\);/);
  assert.match(lom, /if \(loop\.mode === 'areas'\) drawAreas\(loop, g, pts\);/);
  // no Build button since 1/2/27: Plan it as one troll builds the day it lays
  assert.doesNotMatch(lom, /'Build this day<\/button><\/div>'/);
});

// "faster you go the shallower the sinking lures run": between 1.6 and 2.2 mph the old steps said speed changed nothing.
test('speed sets a sinking bait\'s depth at every speed, and his measured A-rig point still holds', () => {
  const arig = { type: 'umbrella_rig', weightOz: 1.6 + 5 * 0.375 };
  const at = (s) => depthWindow(arig, { speedMph: s, leadFt: 100 }).max - 2;
  const tap = depthWindow({ type: 'umbrella_rig', weightOz: 1.6 + 4 * 0.5 + 0.75 }, { speedMph: 1.87, leadFt: 131 });
  assert.ok(Math.abs((tap.min + tap.max) / 2 - 29.5) <= 1, 'the 12/30 tap: 29.5 ft on 4 colours at 1.87 mph');
  const d = [1.6, 1.8, 2.0, 2.2, 2.5].map(at);
  for (let k = 1; k < d.length; k++) assert.ok(d[k] < d[k - 1], `faster is shallower: ${d.join(', ')}`);
  const buck = { type: 'bucktail', weightOz: 1 };
  assert.ok(leadForDepth(buck, 20, 2.2) > leadForDepth(buck, 20, 2.0) && leadForDepth(buck, 20, 2.0) > leadForDepth(buck, 20, 1.8));
  // a crankbait's bill sets its depth: speed changes nothing under its ceiling
  assert.deepEqual(depthWindow({ type: 'crankbait_dd3' }, { speedMph: 3 }).max, 25);
});

// THE SEAM: an area day built end to end through planFromWater() with the model stubbed, so a run leg reaches the plan
// at 3 mph with its two divers out, and the laps after it at the speed the model set.
test('an area day builds: the run at 3 mph with its divers, the laps at the model\'s speed', async () => {
  const { planFromWater } = await import('../js/modules/plan-from-water.js');
  const { loopPieces, loopSteps } = await import('../js/modules/plan-troll-loop.js');
  const { connectionFor } = await import('../js/data/lure-knowledge.js');
  const i = DAY.options.findIndex((o) => o.label === 'Far Flats all day');
  const loop = optionLoop(DAY, i);
  const depthAt = (pt) => {
    const [x, y] = pt;
    const inn = (b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
    return inn(B45) ? 45 : inn(B35) ? 35 : inn(B20) ? 20 : inn(B10) ? 10 : null;
  };
  const pieces = loopPieces(loop, { depthAt, spots: [], slug: 'test_lake', rampName: 'Ramp' });
  pieces.forEach((p, k) => { const leg = loop.legs[k]; p.runId = `test_lake#${leg.name}`; if (leg.run) p.run = leg.run; });
  const steps = loopSteps(loop, pieces);
  // His Deep Hit Stick 9 (18-24 ft on its box) and Flicker Minnow 11D (18-23) since the DD placeholders went, 2026-11-22.
  const RUN_BAITS = ['Berkley Deep Hit Stick 9', 'Berkley Flicker Minnow 11D'];
  const ARIG = 'A-Rig – five 1/2oz heads (~4.1oz)', BUCK = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)';
  let prompt = '';
  const askModel = async ({ user }) => {
    prompt = user;
    return JSON.stringify({
      loadout: { rods: [{ id: 'R1', lure: RUN_BAITS[0], leadFt: 60 }, { id: 'R2', lure: RUN_BAITS[1], leadFt: 60 },
                        { id: 'R5', lure: ARIG, leadFt: 105 }, { id: 'R6', lure: BUCK, leadFt: 80 }] },
      legs: pieces.map((p) => ({ runId: p.runId, speedMph: 2.0, deploy: { port: 'R5', starboard: 'R6' }, why: 'w' })),
      stops: [], changes: [],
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
  assert.match(prompt, /THE DAY IS SPENT IN AN AREA THE FISHING REPORTS NAME/);
  assert.match(prompt, /"theRun":\{"mph":3,"baits":\["Berkley Deep Hit Stick 9","Berkley Flicker Minnow 11D"\]/);
  const legs = (r.plan.route || r.plan.legs || []).filter((l) => l && l.runId);
  const runOut = legs.find((l) => /#run-out$/.test(l.runId));
  const lap = legs.find((l) => /lap1-out$/.test(l.runId));
  assert.ok(runOut && lap, legs.map((l) => l.runId).join(', '));
  assert.equal(runOut.speedMph, 3);
  assert.equal(lap.speedMph, 2);
  // the two divers are the pair on the run, the model's pair on the lap
  assert.deepEqual(runOut.deploy, { port: 'R1', starboard: 'R2' });
  assert.deepEqual(lap.deploy, { port: 'R5', starboard: 'R6' });
});

// THE WATER UNDER A JOIN IS THE JOIN'S. His 11/8 dam day (rerun, 11/6): every back leg was given the next piece's
// shallowest wander water, 20-24 ft, as its floor through a 122 m join, over 50+ ft of water; the A-rig was lifted to
// 15-19 ft and the DD3 taken off for 1.5 km.
test('a join between pieces is measured on its own water, and one over shallow water is run with the lines up', async () => {
  const { loopSteps } = await import('../js/modules/plan-troll-loop.js');
  const piece = (key, coords, holdsFt, sustainedMinFt) => ({ key, runId: key, coords, lengthM: 1500, holdsFt,
    water: { line: { sustainedMinFt } } });
  const a = piece('L1', [[-80, 33.2], [-80, 33.21]], 22, 45);
  const b = piece('L2', [[-80.002, 33.21], [-80.002, 33.2]], 20, 50);
  const loop = { ramp: [-80, 33.199] };
  const deep = loopSteps(loop, [a, b], { depthAt: () => 48 });
  const join = deep.find((st, i) => i > 0 && st.kind !== 'piece');
  assert.equal(join.kind, 'troll');
  assert.equal(join.shallowestFt, 48, 'its own water, not the next piece\'s 20');
  const shoal = loopSteps(loop, [a, b], { depthAt: (p) => (p[0] < -80.001 && p[0] > -80.0015 ? 18 : 48) });
  assert.equal(shoal.find((st, i) => i > 0 && st.kind !== 'piece').kind, 'run', 'lines up over the shoal');
  // without the chart, as before
  assert.equal(loopSteps(loop, [a, b]).find((st, i) => i > 0 && st.kind !== 'piece').shallowestFt, 20);
});
