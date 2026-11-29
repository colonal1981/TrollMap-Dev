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
//   1. fitUnit() takes the first candidate that fits, and unitLabel() keeps the depth whole;
//   2. every waypoint a plan writes fits 10, every comment 20, every track 20;
//   3. the GPX carries the comment.
// The cue lines (15 characters, a route each) and the ADM boundaries in their legs' colours went on 2026-11-28: Ryan,
// popups "instead of boundaries" (plan-popups.js).

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { fitUnit, unitLabel, UNIT_CHARS, planWaypoints, planTracks }
  from '../js/modules/plan-tracks.js';
import { buildGPX } from '../js/utils/parsers.js';

describe('a name is fitted, not cut', () => {
  it('takes the first candidate that fits, and cuts the last only when none does', () => {
    assert.equal(fitUnit(['point dry-33ft', 'pt dry-33ft', 'pt dry-33'], 10), 'pt dry-33');
    assert.equal(fitUnit(['abcdefghijkl'], 10), 'abcdefghij');
    assert.equal(fitUnit([null, '', 'L1 end'], 10), 'L1 end');
  });

  it('keeps the depth whole and shortens the word', () => {
    assert.deepEqual(unitLabel('point', 'dry-33'), { name: 'pt dry-33', cmt: 'point dry-33ft' });
    assert.deepEqual(unitLabel('hole', '48'), { name: 'hole 48ft', cmt: 'hole 48ft' });
    assert.deepEqual(unitLabel('dock cluster', null), { name: 'docks', cmt: 'dock cluster' });
    assert.deepEqual(unitLabel('obstruction', null), { name: 'obstr', cmt: 'obstruction' });
    assert.deepEqual(unitLabel('outside bend hole', '12'), { name: 'hole 12ft', cmt: 'out bend hole 12ft' });
    assert.equal(unitLabel('cove', 'dry-12').name, 'cov dry-12', 'no shorter word, so the word is cut, not the depth');
    assert.equal(unitLabel('hump', 'dry').name, 'hump dry');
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
const wps = planWaypoints(plan, [-80.7288, 34.3793], 'run', { marks: true });

describe('everything a plan writes fits what his unit keeps', () => {
  it('every waypoint name fits ten and every comment twenty', () => {
    assert.ok(wps.length > 100);
    const long = wps.filter((w) => w.name.length > UNIT_CHARS.name);
    assert.deepEqual(long.map((w) => w.name), []);
    const longCmt = wps.filter((w) => w.cmt && w.cmt.length > UNIT_CHARS.comment);
    assert.deepEqual(longCmt.map((w) => w.cmt), []);
  });

  it('every track fits twenty', () => {
    assert.deepEqual(planTracks(plan).filter((t) => t.name.length > UNIT_CHARS.track).map((t) => t.name), []);
  });

  it('a stop names its id and kind, and each comment carries the rest', () => {
    const stop = wps.find((w) => w.stopId === 'S1.1');
    assert.equal(stop.name, 'S1.1 point');
    assert.equal(stop.cmt, 'point 19ft', '20 charted, 1.15 ft down');
    const change = wps.find((w) => w.changeId === 'C1');
    assert.equal(change.name, 'R3 DD2 Cra');
    assert.equal(change.cmt, 'R3 DD2 Crankbait', 'the whole lure, dropping "tie on" to fit');
  });

  it('writes the comment into the GPX, where the unit shows it as the second line', () => {
    const gpx = buildGPX({ waypoints: wps, tracks: [], routes: [] });
    assert.match(gpx, /<name>S1\.1 point<\/name>[\s\S]*?<cmt>point 19ft<\/cmt>/);
  });
});
