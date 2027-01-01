// Personal use only, not for distribution or resale; not for navigation.
//
// SEND THE PLAN ALSO SAVES THE GPX FOR THE ECHOMAP.
//
// Ryan, 2026-11-29: "the button that pushes this to the app originally should also download the gpx that i need to upload
// into the 93sv for me to follow along on the echomap"; which button: "I was thinking the button that sends the plan to
// autopilot..."; and "i use activecaptain to import it from my phone so it just needs to be saved to my device".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { downloadGpx, gpxFileName } from '../js/utils/gpx-download.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

function fakeEnv() {
  const clicks = []; const revoked = []; const timers = [];
  const env = {
    document: { createElement: () => { const a = { click() { clicks.push({ href: a.href, download: a.download }); } }; return a; } },
    URL: { createObjectURL: () => 'blob:gpx-1', revokeObjectURL: (h) => revoked.push(h) },
    setTimeout: (f, ms) => timers.push({ f, ms }),
  };
  return { env, clicks, revoked, timers };
}

test('the file is named for the day, and saved off the map', () => {
  assert.equal(gpxFileName({ meta: { water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', date: '2026-11-30' } }),
    'Lake_Wateree_Clearwater_Cove_2026-11-30.gpx');
  assert.equal(gpxFileName(null), 'trollmap.gpx');
  const { env, clicks, revoked, timers } = fakeEnv();
  const data = { waypoints: [{ name: 'Launch', lat: 34.379, lon: -80.729 }],
                 tracks: [{ name: 'L1 · 27 ft', pts: [[34.378, -80.730], [34.378, -80.734]] }] };
  assert.equal(downloadGpx(data, 'Lake_Wateree_Clearwater_Cove_2026-11-30.gpx', env), 'Lake_Wateree_Clearwater_Cove_2026-11-30.gpx');
  assert.deepEqual(clicks, [{ href: 'blob:gpx-1', download: 'Lake_Wateree_Clearwater_Cove_2026-11-30.gpx' }]);
  assert.deepEqual(revoked, [], 'the link is not let go while the phone may still be reading it');
  assert.equal(timers[0].ms, 60e3);
  timers[0].f();
  assert.deepEqual(revoked, ['blob:gpx-1']);
  // nothing on the map, nothing saved
  assert.equal(downloadGpx({ waypoints: [], tracks: [] }, 'x.gpx', fakeEnv().env), null);
});

test('Send the plan saves it in the tap, before the day is sent; Save GPX uses the same writer', () => {
  const panel = read('../js/modules/autopilot-panel.js');
  // 12/18: one Send for the plan and a tapped route; with no tapped points it is the plan's, saved before it is sent.
  assert.match(panel, /else if \(what === 'send'\) sendWhatIsOnTheMap\(\);/);
  assert.match(panel, /const saved = tapped \? saveTapped\(\) : saveGpxForUnit\(\);\n  if \(S\.linkState === 'on'\) \{ if \(tapped\) sendTapped\(\); else startDay\(\); return; \}/);
  // 1/1/27: with his own marks on the day's water added to the file (marks-for-the-unit.js), still in the tap, nothing awaited
  assert.match(panel, /function saveGpxForUnit\(\) \{\n  if \(!dayPieces\(window\._planV2\)\.length\) return null;\n[\s\S]*?  const data = withHisMarks\(state\.DATA, window\._planV2\);\n[\s\S]*?  const name = downloadGpx\(data, gpxFileName\(window\._planV2\)\);/);
  const body = panel.slice(panel.indexOf('function saveGpxForUnit() {'));
  assert.doesNotMatch(body.slice(0, body.indexOf('\n}\n')), /await/);
  const io = read('../js/modules/file-io.js');
  assert.match(io, /downloadGpx\(state\.DATA, fname\);/);
  assert.doesNotMatch(io, /URL\.revokeObjectURL\(a\.href\);/, 'no second copy of the writer');
});
