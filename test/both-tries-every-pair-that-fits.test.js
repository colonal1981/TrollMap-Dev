// Personal use only, not for distribution or resale; not for navigation.
//
// "BOTH" TRIES EVERY PAIR THAT FITS, NEAREST TOGETHER FIRST, THE NEARER THE RAMP FIRST.
//
// From the-area-bar-names-its-landing-and-every-pair.test.js (Ryan, 2026-11-08: "clearwater and the dam make sense
// together though"). Its own file since 12/2: with the day laid as sweeps, that file took over 45 s on the GitHub runner,
// the suite's limit for one file, and the Worker deploy waits on the suite. Same lake, same day.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits, MAX_PAIR_OPTIONS } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const CRANKS = runCrankbaits(TACKLE_INVENTORY);
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
// A lake 1.9 km by 6.7 km deepening to a 45 ft core, the ramp on the south shore (the-day-is-spent-in-the-areas).
const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
const B35 = [-79.996, 33.203, -79.984, 33.257], B45 = [-79.993, 33.206, -79.987, 33.254];
const LAKE = [band(B10, B20, 10), band(B20, B35, 20), band(B35, B45, 35), band(B45, null, 45)];
const RAMP = [-79.99, 33.2004];
const day = (places, landings) => layAreas({ ramp: RAMP, daFeatures: LAKE, places, waterFt: [30, 43], fishFt: [20, 23],
  windowMin: 600, stopMin: 0, cranks: CRANKS, launchTime: '06:00', landings });

test('"both" tries every pair that fits, nearest together first, the nearer the ramp first', () => {
  const d = day([{ at: [-79.99, 33.25], name: 'Far Flats', n: 3 }, { at: [-79.99, 33.208], name: 'Near Point', n: 1 },
                 { at: [-79.99, 33.2275], name: 'Mid Hump', n: 1 }], []);   // 2.2 km from Near Point, 2.5 from Far Flats
  assert.ok(!d.error, d.error);
  const twos = d.options.filter((op) => op.areas.length === 2).map((op) => op.label);
  assert.ok(twos.length >= 1 && twos.length <= MAX_PAIR_OPTIONS, twos.join(' | '));
  // the two nearest together lead, though the most named (Far Flats, 3) is in neither
  assert.equal(twos[0], 'Near Point, then Mid Hump');
});
