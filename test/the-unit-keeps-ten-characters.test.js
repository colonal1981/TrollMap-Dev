// His unit keeps ten characters of a waypoint's name, and the part he acts on goes first.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Read off his ECHOMAP's own export, 2026-09-28 (28Sep26_Trip\ADMEXPORT.ADM and 28SEP26EXPORT.GPX):
// a waypoint's name is kept in 10 bytes and its comment in 20, a route's name in 15, a track's in
// 20, and a waypoint's note (<desc>) is not kept at all. 34 of the 61 waypoint names came back
// exactly 10 long -- `S1.1 · doc`, `dock clust`, `obstructio` -- and the new leg starts would have
// read `L3 start 2`. Offered the part he acts on first in the ten and the comment as a second
// line, a boundary in its leg's colour, and two files to test re-import by ID, Ryan: "sure".
//
// What these hold:
//   1. fitUnit() takes the first candidate that fits;
//   2. every waypoint a plan writes fits 10, every comment 20, every track 20;
//   3. the GPX carries the comment.
// The cue lines (15 characters, a route each) and the ADM boundaries in their legs' colours went on 2026-11-28: Ryan,
// popups "instead of boundaries" (plan-popups.js).

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { fitUnit, UNIT_CHARS, planWaypoints, planTracks }
  from '../js/modules/plan-tracks.js';
import { buildGPX } from '../js/utils/parsers.js';

describe('a name is fitted, not cut', () => {
  it('takes the first candidate that fits, and cuts the last only when none does', () => {
    assert.equal(fitUnit(['point dry-33ft', 'pt dry-33ft', 'pt dry-33'], 10), 'pt dry-33');
    assert.equal(fitUnit(['abcdefghijkl'], 10), 'abcdefghij');
    assert.equal(fitUnit([null, '', 'L1 end'], 10), 'L1 end');
  });

});

// Wateree, 3.5 ft down on 9/28, with a leg at every length of id the plans use.
const LAT = 34.38;
const line = (a, b, lat = LAT) => Array.from({ length: 11 }, (_, i) => [a + (b - a) * i / 10, lat]);
const KINDS = ['point', 'cove', 'hump', 'hole', 'dock_cluster', 'dock_line', 'obstruction',
  'attractor', 'timber', 'hazard', 'shallow', 'creek_mouth', 'ledge', 'pile'];
const legs = [];
for (let i = 0; i < 12; i++) {
  const id = `L${i + 1}`;
  const lon = -80.72 + i * 0.01;
  legs.push({
    id, type: i % 4 === 3 ? 'transit' : 'troll', runId: `wateree_lake#${i}`, depthFt: 8 + i * 9,
    drawdownFt: 1.15, startM: i * 1000, lengthM: 1000, coordinates: line(lon, lon + 0.009),
    stops: [{ id: `S${i + 1}.1`, at: [lon + 0.004, LAT], atM: 400, depthFt: i === 5 ? 0.5 : 20 + i,
              structureType: KINDS[i % KINDS.length] }],
    marks: KINDS.map((k, j) => ({ id: `m${i}.${j}`, type: k, at: [lon + 0.0005 * j, LAT + 0.001],
      atM: 50 * j, charted: true, depthFt: j % 3 ? 10 + j * 7 : null,
      shallowFt: k === 'point' || k === 'cove' ? 0.4 + j : null, deepWithinM: 30 })),
  });
}
const plan = { legs, changes: [
  { id: 'C1', atM: 2500, rodId: 'R3', to: 'DD2 Crankbait' },
  { id: 'C2', atM: 10500, rodId: 'R12', to: 'Carolina rig, 3/4 oz' },
] };
const wps = planWaypoints(plan, [-80.7288, 34.3793], 'run');

describe('everything a plan writes fits what his unit keeps', () => {
  it('every waypoint name fits ten and every comment twenty', () => {
    assert.equal(wps.length, 13, 'the launch and the twelve stops: no charted structure, no lure-change pins (12/30)');
    const long = wps.filter((w) => w.name.length > UNIT_CHARS.name);
    assert.deepEqual(long.map((w) => w.name), []);
    const longCmt = wps.filter((w) => w.cmt && w.cmt.length > UNIT_CHARS.comment);
    assert.deepEqual(longCmt.map((w) => w.cmt), []);
  });

  it('every track fits twenty', () => {
    assert.deepEqual(planTracks(plan).filter((t) => t.name.length > UNIT_CHARS.track).map((t) => t.name), []);
  });

  // 12/30, his: "Casting stops could be a waypoint but it just needs to say casting stop lol the phone can tell me
  // what is and how to fish it".
  it('a stop says casting stop, numbered in the order the boat meets them, and nothing else', () => {
    assert.equal(wps.find((w) => w.stopId === 'S1.1').name, 'Cast stop1');
    assert.equal(wps.find((w) => w.stopId === 'S1.1').cmt, 'Casting stop 1');
    assert.equal(wps.find((w) => w.stopId === 'S10.1').name, 'Cast 10', 'ten characters: the number stays whole');
    assert.equal(wps.find((w) => w.stopId === 'S10.1').cmt, 'Casting stop 10');
    assert.equal(wps.some((w) => w.changeId || w.chartMark), false);
  });

  it('writes the comment into the GPX, where the unit shows it as the second line', () => {
    const gpx = buildGPX({ waypoints: wps, tracks: [], routes: [] });
    assert.match(gpx, /<name>Cast stop1<\/name>[\s\S]*?<cmt>Casting stop 1<\/cmt>/);
  });
});
