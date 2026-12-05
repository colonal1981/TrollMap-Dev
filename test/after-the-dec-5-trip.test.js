// Personal use only, not for distribution or resale; not for navigation.
//
// The fixes from the 12/5 Wateree trip (claude/THE_SNAGS_WERE_HUMPS_WITH_BRUSH_ON_THEM_2026-12-05.md):
//   1. where he launches is his own spot for a landing, kept with his turn spots: *"It's not public"*;
//   2. his sounder's bottom goes over the chart as small depth areas at the humps the Deep Hit Sticks found;
//   3. the battery line says when readings have stopped instead of leaving old numbers up;
//   4. the far end tells him it turns back on this side: *"Leave the routes as same side for ease and simplicity"*;
//   5. a waypoint drags only in Move: *"the waypoints are being drug around on the map"*.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { turnSpotRecord, launchFor, launchRecordFor, linesInFor, turnSpotsFor, spotsItReplaces, LAUNCH_KIND } from '../js/modules/turn-spots.js';
import { soundingFeatures, soundingCount } from '../js/data/his-soundings.js';
import { batteryLine, BATTERY_STALE_MS } from '../js/modules/ble-motor.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('where he launches is a spot of his own for that landing, and the newest one counts', () => {
  const a = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.73072, 34.3805], kind: LAUNCH_KIND, now: new Date('2026-12-05T23:00:00Z') });
  const b = turnSpotRecord({ water: 'wateree_lake', landing: 'Clearwater Cove', at: [-80.7307, 34.38051], kind: LAUNCH_KIND, now: new Date('2026-12-06T01:00:00Z') });
  assert.equal(a.kind, 'launch_spot');
  assert.deepEqual(launchFor([a, b], 'wateree_lake', 'Clearwater Cove'), [-80.7307, 34.38051]);
  assert.equal(launchRecordFor([a], 'wateree_lake', 'Clearwater Cove').id, a.id);
  assert.equal(launchFor([a], 'wateree_lake', 'Some Other Ramp'), null);
  // it is neither a turn spot nor where his lines go in, and a new one replaces the old one only
  assert.equal(turnSpotsFor([a], 'wateree_lake', 'Clearwater Cove').length, 0);
  assert.equal(linesInFor([a], 'wateree_lake', 'Clearwater Cove'), null);
  assert.deepEqual(spotsItReplaces([a], b, null).map((r) => r.id), [a.id]);
});

test('the planner starts and ends the day where he launches, and never puts it in a shared list', () => {
  const ui = read('js/modules/plan-water-ui.js');
  assert.match(ui, /const ramp = launchAt \|\| rampCoords\(inp\.lakeName, inp\.rampName\);/);
  assert.match(ui, /if \(launchAt\) T\.ramp = launchAt;/);
  assert.match(read('js/modules/loop-on-map.js'), /data-lom="spot-launch"/);
  assert.ok(!read('js/data/my-lakes.js').includes('Shaw AFB'), 'not a ramp in his lakes list');
});

test('his soundings lie over the chart as small depth areas, shallower than the chart where he found the humps', () => {
  const f = soundingFeatures('wateree_lake');
  assert.equal(f.length, soundingCount('wateree_lake'));
  assert.ok(f.length > 100);
  for (const x of f) {
    assert.equal(x.geometry.type, 'Polygon');
    assert.ok(Number.isFinite(x.properties.depth_max_ft) && x.properties.depth_max_ft > 0 && x.properties.depth_max_ft <= 30);
  }
  // the 17 ft stretch on Sweep 1's way out (34.3722 -80.7267): his sounder read 17.0 ft there, 16.65 at the chart's level
  const near = f.filter((x) => { const [lon, lat] = x.geometry.coordinates[0][0]; return Math.abs(lat - 34.3722) < 0.0005 && Math.abs(lon + 80.7267) < 0.0006; });
  assert.ok(near.some((x) => x.properties.depth_max_ft <= 17), 'the 17 ft hump is there');
  assert.deepEqual(soundingFeatures('lake_marion'), []);
  assert.match(read('js/modules/plan-water-ui.js'), /daFeatures: \[\.\.\.\(\(daFc && daFc\.features\) \|\| \[\]\), \.\.\.soundingFeatures\(r2Key\)\],/);
});

test('the battery line says when the readings stopped', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const on = { state: 'on', last: { volts: 26.43, amps: -2.13, soc: 87 }, lastT: now - 5000 };
  assert.equal(batteryLine(on, now), '87% · 26.4 V · draw 2.1 A (56 W)');
  assert.equal(batteryLine({ ...on, lastT: now - BATTERY_STALE_MS - 3 * 60000 }, now), 'no reading for 3 min (last: 87%, 26.4 V)');
  assert.equal(batteryLine({ ...on, last: { volts: 27.1, amps: 3.2, soc: 90 } }, now), '90% · 27.1 V · charging 3.2 A');
  assert.equal(batteryLine({ state: 'off', why: 'Disconnected. The XZNY app can have it now.' }, now), 'Disconnected. The XZNY app can have it now.');
  assert.ok(!/\balert\(/.test(read('js/modules/ble-motor.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')), 'no alert()');
});

test('the far end tells him it turns back on this side, and a waypoint drags only in Move', () => {
  const panel = read('js/modules/autopilot-panel.js');
  const far = panel.slice(panel.indexOf('function askFarEnd('), panel.indexOf('function askPass('));
  assert.ok(!far.includes("id: 'cross'") && !far.includes("id: 'farther'"));
  assert.match(far, /Turning back on this side/);
  assert.match(read('js/core/map-init.js'), /const draggable = \(editMode\(\) === 'move'\);/);
  assert.match(read('index.html'), /<option value="move">Move<\/option>/);
});
