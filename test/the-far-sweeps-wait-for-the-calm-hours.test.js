// The far sweeps wait for the calm hours, and each sweep says how far out, how long back and the waves then (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/27: "the go far, stay close thing is an inner battle i have... i want to go explore... but i also need to be
// careful because the lake can change very quickly... so that is something i need help with". 12/29, put to him: "We can
// try it... It's why i check the wind forecast so much on Moultrie... short stay Moultrie is pretty wide open".
//
// What these hold:
//   1. the waves on a sweep are the roughest over the hours it is fished, at the most open of its start, far end and end;
//      under his 1 ft ranks 0, over it 1 (his other rules decide between two the same); the run back is his 4.7 mph;
//   2. laid with a wind, of a way's sweeps the calmer is fished before the rougher (on the one-troll test's lake, 15 mph from
//      the north, the sweep the plain order fishes at 1 ft is passed for one under it), and each sweep says its hour,
//      how far out, how long back and the waves then;
//   3. with no wind, or a calm one, the day is laid as before;
//   4. the Water tab hands the forecast and the water's outline to the day;
//   5. no sweep is laid into the hour the waves on it reach his 1 ft, and the day ends there (12/29, his "If the waves are
//      over 1 ft I have already called it quits and started back to the ramp", and "If I see steady white caps I have
//      already quit and am trying to get off the water. I'm not fishing anymore lol"); the day says when and why, and the
//      time it leaves is not spent out there;
//   6. water already over his 1 ft when the first sweep would start lays no day, and says why and when the forecast has it
//      under 1 ft on that water.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sweepWaves, windRank, fromRamp, sweepWindSaid, farthestFrom, minuteOfDay, RUN_BACK_MPH, quitFor, quitSaid, windEndSaid } from '../js/utils/sweep-wind.js';
import { shoreRays, TOO_ROUGH_FT } from '../js/utils/wind-waves.js';
import { layAreas, runCrankbaits, optionLines } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const fcOf = (bbox) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(bbox)] } }] });

test('a sweep\'s waves are its roughest hour; under his 1 ft ranks 0; the run back is his 4.7 mph', () => {
  // a lake about 6.4 km east-west and 1.1 km north-south, the sweep along its middle
  const rays = shoreRays(fcOf([-80.04, 33.0, -79.97, 33.01]));
  const line = [[-80.0, 33.005], [-79.99, 33.005], [-80.0, 33.005]];
  const W = [{ hour: 8, mph: 15, deg: 0 }, { hour: 9, mph: 20, deg: 270 }, { hour: 10, mph: 3, deg: 270 }];
  const n = sweepWaves(line, rays, W, 8 * 60 + 10, 30);           // 08:10-08:40, the north wind only
  const w = sweepWaves(line, rays, W, 8 * 60 + 40, 40);           // 08:40-09:20: the west wind's hour is the rougher
  assert.equal(n.hour, 8);
  assert.ok(n.waveFt < TOO_ROUGH_FT, `${n.waveFt}`);
  assert.equal(w.hour, 9);
  assert.equal(w.from, 'W');
  assert.ok(w.waveFt >= TOO_ROUGH_FT, `${w.waveFt}`);
  assert.equal(windRank(n), 0);
  assert.equal(windRank(w), 1);
  assert.equal(windRank(null), 0);
  assert.equal(sweepWaves(line, rays, [], 480, 30), null);
  assert.equal(sweepWaves(line, null, W, 480, 30), null);
  assert.equal(minuteOfDay('06:38'), 398);
  assert.deepEqual(farthestFrom(line, line[0]).at, [-79.99, 33.005]);
  const r = fromRamp([[-80.0, 33.0], [-80.0, 33.029]], [-80.0, 33.0]);   // about 2 mi north
  assert.ok(Math.abs(r.m - 3224) < 10, `${r.m}`);
  assert.equal(r.backMin, Math.round(r.m / 1609.344 / RUN_BACK_MPH * 60));
  assert.equal(RUN_BACK_MPH, 4.7);
  assert.equal(sweepWindSaid(2, '10:40', { waveFt: 1.2, mph: 15, from: 'W', hour: 11 }, { m: 3219, backMin: 26 }),
    'sweep 2 at 10:40, out to 2.0 mi from the ramp (about 26 min back at 4.7 mph), waves to 1.2 ft (15 mph from the W at 11:00): over your 1 ft');
});

// The one-troll test's lake (a-day-of-sweeps-is-one-troll.test.js): a day of five sweeps from where the lines go in.
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
const B35 = [-79.996, 33.203, -79.984, 33.257], B45 = [-79.993, 33.206, -79.987, 33.254];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const BASE = { ramp: [-79.99, 33.2004], daFeatures: LAKE, places: [{ at: [-79.99, 33.25], name: 'Far Flats', n: 5, why: 'x' }],
  waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0, cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '06:00' };
const RAYS = shoreRays(fcOf(B10));
const hours = (mph, deg) => Array.from({ length: 24 }, (_, h) => ({ hour: h, mph, deg }));
const sweepsOf = (day) => day.options[0].steps.find((s) => s.kind === 'area');
const names = (s) => s.lapList.map((l) => `${l.sweep.arm}${l.sweep.fresh || ''}`).join(' ');
const lapLine = (lap) => lap.legs.flatMap((l, k) => (k ? l.coords.slice(1) : l.coords));
const memo = new Map();
const day = (key, extra) => { if (!memo.has(key)) memo.set(key, layAreas({ ...BASE, ...extra })); return memo.get(key); };

test('laid with a 15 mph north wind, the calmer of a way\'s sweeps goes first, and each sweep says its hour', () => {
  const W = hours(15, 0);
  const plain = sweepsOf(day('plain', {})), windy = sweepsOf(day('n15', { windByHour: W, rays: RAYS }));
  assert.equal(names(plain), 'B A B1 A1 B2');
  assert.equal(names(windy), 'B A1 B1 A2 B2');
  // the plain order, measured under the same wind, fishes a sweep at his 1 ft; laid with it, none
  const under = (s) => s.lapList.map((l, k) => sweepWaves(lapLine(l), RAYS, W, minuteOfDay(s.lapWind[k].at), l.minutes).waveFt);
  assert.ok(under(plain).some((ft) => ft >= TOO_ROUGH_FT), JSON.stringify(under(plain)));
  assert.ok(under(windy).every((ft) => ft < TOO_ROUGH_FT), JSON.stringify(under(windy)));
  // each sweep: its hour, the waves then, how far out and how long back
  assert.equal(windy.lapWind.length, 5);
  for (const w of windy.lapWind) {
    assert.match(w.at, /^\d\d:\d\d$/);
    assert.ok(w.waves && w.waves.mph === 15 && w.waves.from === 'N');
    assert.ok(w.ramp.m > 0 && w.ramp.backMin > 0);
  }
  const said = optionLines(day('n15'), day('n15').options[0]).join(' ');
  assert.match(said, /By the hour: sweep 1 at 06:38, out to \d\.\d mi from the ramp \(about \d+ min back at 4\.7 mph\), waves to 0\.7 ft \(15 mph from the N at 06:00\); sweep 2 at /);
});

test('with no wind, or a calm one, the day is laid as before and says nothing of the hour', () => {
  const plain = day('plain', {});
  const calm = day('calm', { windByHour: hours(3, 0), rays: RAYS });
  assert.equal(names(sweepsOf(calm)), names(sweepsOf(plain)));
  assert.ok(sweepsOf(plain).lapWind.every((w) => w.waves === null));
  assert.doesNotMatch(optionLines(plain, plain.options[0]).join(' '), /By the hour/);
});

test('the Water tab hands the day the forecast and the water\'s outline', () => {
  const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /const lay = \(withBait\) => layAreas\(\{\s*windByHour: T\.windByHour, rays: T\.rays,/);
  assert.match(ui, /T\.rays = bd \? shoreRays\(bd\) : null;/);
  const pa = readFileSync(new URL('../js/modules/plan-areas.js', import.meta.url), 'utf8');
  assert.match(pa, /j = ways\.slice\(\)\.sort\(\(x, y\) => rank\(x\) - rank\(y\) \|\| fishedN\(x\) - fishedN\(y\) \|\| x - y\)\[0\];/);
});

test('his quit: waves at his 1 ft; the hour it comes; said in his words', () => {
  assert.equal(quitFor({ waveFt: 1, mph: 18 }), 'waves');
  assert.equal(quitFor({ waveFt: 0.9, mph: 25 }), null);          // the wind alone does not end a day (Clearwater on a windy day)
  assert.equal(quitFor(null), null);
  const rays = shoreRays(fcOf([-80.04, 33.0, -79.97, 33.01]));
  const line = [[-80.0, 33.005], [-79.99, 33.005], [-80.0, 33.005]];
  const W = [{ hour: 8, mph: 15, deg: 0 }, { hour: 9, mph: 20, deg: 270 }, { hour: 10, mph: 20, deg: 270 }];
  const w = sweepWaves(line, rays, W, 8 * 60 + 40, 60);
  assert.equal(w.quit, 'waves');
  assert.equal(w.quitHour, 9);
  assert.equal(sweepWaves(line, rays, W, 8 * 60 + 10, 30).quit, null);
  assert.equal(quitSaid({ quit: 'waves', waveFt: 1.4, mph: 20, from: 'N' }), 'waves to 1.4 ft, over your 1 ft (20 mph from the N)');
  assert.equal(windEndSaid({ at: '08:15', waves: { quit: 'waves', quitHour: 9, waveFt: 1.4, mph: 20, from: 'N' } }),
    'The day ends at 08:15: from 09:00 the next sweep would have waves to 1.4 ft, over your 1 ft (20 mph from the N), and by '
    + 'your word you\'d be heading in ("If the waves are over 1 ft I have already called it quits and started back to the ramp")');
  assert.equal(windEndSaid(null), '');
});

test('with 20 mph from the north from 09:00, no sweep is laid into it and the day heads in before it', () => {
  const W = Array.from({ length: 24 }, (_, h) => ({ hour: h, mph: h >= 9 ? 20 : 4, deg: 0 }));
  const d = day('n20at9', { windByHour: W, rays: RAYS });
  const op = d.options[0];
  const s = sweepsOf(d);
  assert.ok(s.windEnd, 'the day ends for the wind');
  assert.equal(s.windEnd.waves.quitHour, 9);
  // every sweep laid is in before 09:00, none of them at his 1 ft
  s.lapList.forEach((l, k) => {
    const start = minuteOfDay(s.lapWind[k].at);
    assert.ok(start + l.minutes <= 9 * 60, `sweep ${k + 1} ${s.lapWind[k].at} + ${l.minutes} min`);
    assert.ok(!s.lapWind[k].waves.quit && s.lapWind[k].waves.waveFt < TOO_ROUGH_FT);
  });
  // he heads in then: at the ramp before the wind, not at the day's end
  assert.ok(minuteOfDay(op.steps[op.steps.length - 1].at) <= 9 * 60, op.steps[op.steps.length - 1].at);
  const said = optionLines(d, op).join(' ');
  assert.match(said, /The day ends at \d\d:\d\d: from 09:00 the next sweep would have waves to 1\.\d ft, over your 1 ft \(20 mph from the N\), and by your word you'd be heading in \("If the waves are over 1 ft I have already called it quits and started back to the ramp"\)/);
  assert.doesNotMatch(said, /more is yours/);
});

test('water over his 1 ft when the first sweep would start lays no day, and says why and when it comes down', () => {
  const all = day('n22', { windByHour: hours(22, 0), rays: RAYS });
  assert.equal(all.options.length, 0);
  assert.match(all.error, /^at 06:38 the water within reach would already have waves to 1\.\d ft, over your 1 ft \(22 mph from the N\), and by your word you would not be fishing \("If the waves are over 1 ft I have already called it quits and started back to the ramp"\); the forecast has them no lower in your hours$/);
  const W = Array.from({ length: 24 }, (_, h) => ({ hour: h, mph: h < 9 ? 22 : 4, deg: 0 }));
  const later = day('n22till9', { windByHour: W, rays: RAYS });
  assert.equal(later.options.length, 0);
  assert.match(later.error, /the forecast has the waves there under 1 ft from 09:00$/);
  // the Water tab says it as it says any day it cannot lay (12/28: no day rather than another planner's)
  const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /T\.areaSaid = day && day\.error \? day\.error/);
});