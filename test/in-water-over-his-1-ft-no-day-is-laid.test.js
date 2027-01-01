// Water already over his 1 ft when the first sweep would start lays no day, and says why and when it comes down (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/29: "If the waves are over 1 ft I have already called it quits and started back to the ramp".
// (Split from over-his-1-ft-the-day-heads-in.test.js, 12/31: that file reached 30 s on this machine.)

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
