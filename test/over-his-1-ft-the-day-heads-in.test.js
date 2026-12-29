// Over his 1 ft he has already quit: no sweep is laid into it, and the day heads in (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/29, asked whether a sweep over his 1 ft should be turned sooner or only said: "If the waves are over 1 ft I have
// already called it quits and started back to the ramp", and "If I see steady white caps I have already quit and am trying
// to get off the water. I'm not fishing anymore lol".
//
// What these hold:
//   1. his quit is the waves at his 1 ft (not a wind speed: inside Clearwater on a windy day he keeps fishing), with the
//      first hour it comes, said in his words;
//   2. no sweep is laid into the hour the waves on it reach his 1 ft, and the day ends there; the day says when and why,
//      and the time it leaves is not spent out there;
//   3. water already over his 1 ft when the first sweep would start lays no day, and says why and when the forecast has it
//      under 1 ft on that water.
// (Split from the-far-sweeps-wait-for-the-calm-hours.test.js: together the days they lay ran past the suite's 45 s a file
// on GitHub's machine.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sweepWaves, minuteOfDay, quitFor, quitSaid, windEndSaid } from '../js/utils/sweep-wind.js';
import { shoreRays, TOO_ROUGH_FT } from '../js/utils/wind-waves.js';
import { layAreas, runCrankbaits, optionLines } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const fcOf = (bbox) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(bbox)] } }] });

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
const day = (extra) => layAreas({ ...BASE, ...extra });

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
  const d = day({ windByHour: W, rays: RAYS });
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
  const all = day({ windByHour: hours(22, 0), rays: RAYS });
  assert.equal(all.options.length, 0);
  assert.match(all.error, /^at 06:38 the water within reach would already have waves to 1\.\d ft, over your 1 ft \(22 mph from the N\), and by your word you would not be fishing \("If the waves are over 1 ft I have already called it quits and started back to the ramp"\); the forecast has them no lower in your hours$/);
  const W = Array.from({ length: 24 }, (_, h) => ({ hour: h, mph: h < 9 ? 22 : 4, deg: 0 }));
  const later = day({ windByHour: W, rays: RAYS });
  assert.equal(later.options.length, 0);
  assert.match(later.error, /the forecast has the waves there under 1 ft from 09:00$/);
  // the Water tab says it as it says any day it cannot lay (12/28: no day rather than another planner's)
  const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /T\.areaSaid = day && day\.error \? day\.error/);
});
