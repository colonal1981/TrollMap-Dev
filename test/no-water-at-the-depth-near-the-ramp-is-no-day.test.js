// NO WATER AT THE DEPTH NEAR THE RAMP IS NO DAY (12/28). The 12/27 checks laid ramp days on lakes he has not fished, at
// 20-35 ft (my range): at Wylie's Nivens Creek, Falls' Ledge Rock and Jordan's Farrington Point that water near the landing
// was a pocket a cell or two across, no sweep could leave it, and the old loops laid in their place crossed themselves
// thousands of times or ran under the floor. Ryan: "if the lake doesn't have that depth of water near the ramp then the
// planner should just fail... Or we are asking for the wrong depth for that particular lake for that species".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const CRANKS = runCrankbaits(TACKLE_INVENTORY);
const ring = ([w, s, e, n]) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const band = (outer, inner, ft) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [ring(outer), ring(inner).reverse()] : [ring(outer)] } });
const RAMP = [-79.99, 33.2004];
const B10 = [-80.0, 33.2, -79.98, 33.26], B20 = [-79.998, 33.2015, -79.982, 33.2585];
// THE 30-43 FT WATER IS A POCKET ABOUT 60 M ACROSS by the ramp, the rest of the lake 20 ft and shallower.
const POCKET = [-79.9903, 33.2030, -79.9897, 33.2035];
const SHORT_LAKE = [band(B10, B20, 10), band(B20, POCKET, 20), band(POCKET, null, 35)];
const day = layAreas({ ramp: RAMP, daFeatures: SHORT_LAKE, waterFt: [30, 43], fishFt: [20, 23], windowMin: 420, stopMin: 0,
                       cranks: CRANKS, launchTime: '10:00',
                       places: [{ at: RAMP, name: 'From the ramp', n: 0, why: 'where you launch' }] });

test('a pocket of the water by the ramp lays no day, not loops round it', () => {
  assert.equal((day.options || []).length, 0, 'no day is laid');
  const said = (day.left || []).map((a) => a.left).join('; ');
  assert.match(said, /too little 30-43 ft water joined to where the lines go in for a sweep/, 'it says which water it lacked');
  assert.ok(!(day.areas || []).some((a) => (a.laps || []).some((L) => !L.sweep)), 'no old loop is laid in a sweep\'s place');
});

test('the planner says it failed and why, instead of laying the loop through the areas', () => {
  const src = read('../js/modules/plan-water-ui.js');
  const at = src.indexOf("NO DAY RATHER THAN ANOTHER PLANNER'S");
  assert.ok(at > 0);
  const block = src.slice(at, at + 1400);
  assert.match(block, /return fail\(`No day from/);
  assert.match(block, /or that depth \(from \$\{fromWhat\}\) is wrong for/);
  const areas = read('../js/modules/plan-areas.js');
  assert.match(areas, /if \(!area\.sweeps\) \{ left\.push\(\{ \.\.\.area, left: `too little \$\{lo\}-\$\{hi\} ft water joined to where the lines go in for a sweep` \}\); return; \}/);
  assert.doesNotMatch(areas, /area\.laps = area\.sweeps \? sweeps : chooseLoops/);
});
