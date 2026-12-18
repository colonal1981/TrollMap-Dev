// Personal use only, not for distribution or resale; not for navigation.
//
// SAVE THE TAPPED ROUTE AS A GPX.
//
// Ryan, 2026-12-18: "is there a way to export a route that i make using the tap a route?", then "sure" to a Save the
// route button beside Send: the taps saved as a GPX in the phone's Downloads, to send for a check or to load on the
// ECHOMAP through ActiveCaptain. It needs no box.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tappedRouteGpx, downloadGpx } from '../js/utils/gpx-download.js';
import { buildGPX } from '../js/utils/parsers.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const when = new Date(2026, 11, 18, 14, 32);
// taps as the panel keeps them: [lon, lat]
const taps = [[-80.4610, 33.4580], [-80.4550, 33.4610], [-80.4500, 33.4570]];

test('the taps become one track in lat, lon order, closed when it is a loop', () => {
  const loop = tappedRouteGpx(taps, { loop: true, when });
  assert.equal(loop.name, 'tapped_route_2026-12-18_1432_3pts.gpx');
  assert.deepEqual(loop.data.waypoints, [], 'no marks land on his unit');
  assert.equal(loop.data.tracks.length, 1);
  assert.equal(loop.data.tracks[0].name, 'Tapped route, 3 points, loop');
  assert.deepEqual(loop.data.tracks[0].pts, [[33.4580, -80.4610], [33.4610, -80.4550], [33.4570, -80.4500], [33.4580, -80.4610]]);

  const oneWay = tappedRouteGpx(taps, { loop: false, when });
  assert.equal(oneWay.data.tracks[0].name, 'Tapped route, 3 points');
  assert.equal(oneWay.data.tracks[0].pts.length, 3, 'one way is not closed');

  // two points cannot make a loop; one point is not a route
  assert.equal(tappedRouteGpx(taps.slice(0, 2), { loop: true, when }).data.tracks[0].pts.length, 2);
  assert.deepEqual(tappedRouteGpx(taps.slice(0, 1), { when }).data.tracks, []);
  assert.deepEqual(tappedRouteGpx([[NaN, 1], null, [2, 3]], { when }).data.tracks, []);
});

test('the GPX holds the route where he tapped it', () => {
  const { data } = tappedRouteGpx(taps, { loop: true, when });
  const gpx = buildGPX(data);
  assert.match(gpx, /<trk>/);
  assert.match(gpx, /lat="33\.458\d*" lon="-80\.461\d*"/);
  assert.doesNotMatch(gpx, /<wpt /);
  const pts = gpx.match(/<trkpt /g) || [];
  assert.equal(pts.length, 4);
});

test('it is saved through the same writer as the plan', () => {
  const clicks = [];
  const env = {
    document: { createElement: () => { const a = { click() { clicks.push(a.download); } }; return a; } },
    URL: { createObjectURL: () => 'blob:route-1', revokeObjectURL: () => {} },
    setTimeout: () => {},
  };
  const { data, name } = tappedRouteGpx(taps, { loop: true, when });
  assert.equal(downloadGpx(data, name, env), name);
  assert.deepEqual(clicks, ['tapped_route_2026-12-18_1432_3pts.gpx']);
});

test('the panel has Save the route beside Send, and it needs no box', () => {
  const panel = read('../js/modules/autopilot-panel.js');
  assert.match(panel, /<button data-ap="save-tap" \$\{S\.tapPts\.length > 1 \? '' : 'disabled'\}>Save the route<\/button>/);
  assert.match(panel, /else if \(what === 'save-tap'\) saveTapped\(\);/);
  // 12/18: he tapped 11 points, pressed Done tapping, and the button went with the tapping rows. It stays.
  assert.match(panel, /: \(S\.tapPts\.length > 1 \? `<div class="ap-row"><button data-ap="save-tap">Save the route \(\$\{S\.tapPts\.length\} points\)<\/button><\/div>` : ''\);/);
  assert.match(panel, /const \{ data, name \} = tappedRouteGpx\(S\.tapPts, \{ loop: S\.tapLoop \}\);/);
  const fn = panel.slice(panel.indexOf('function saveTapped()'), panel.indexOf('function optionTracks()'));
  assert.doesNotMatch(fn, /linkState|S\.link\b|sendRoute/, 'saving does not touch the box');
});
