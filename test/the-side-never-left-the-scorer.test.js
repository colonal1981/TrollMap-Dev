// A river bend reached the Garmin still called a cove, and every function in the chain was right.
//
// 2026-09-18, benched against the live app on the real congaree_river pack: 123 waypoints in the
// exported GPX, 34 of them named "cove", 25 named "point", and not one "outside bend" or "inside
// bend" anywhere in the file. The rename had shipped that morning.
//
// Every end of the chain was correct. kindHits() put the feature's own `bend_side` on each `near`
// record. plan-assemble.js read `side: h.side` off each pass. markLabel() turned cove+outside into
// "outside bend" and had a passing unit test proving it. scoreWindow() -- the one step between the
// two ends -- built its hit record field by field and did not copy `side`, so `markLabel` was
// called with undefined on every mark in every plan.
//
// THE UNIT TEST WAS THE PROBLEM. It called markLabel() directly, so it could only ever prove that
// markLabel works. A function that is right and is never reached is indistinguishable from one that
// is wrong, and the only way to tell them apart is to run the chain.
//
// So this test starts where the pack starts -- a water_features.geojson feature with bend_side on
// it -- and finished where the Garmin starts, at the waypoint's name and symbol. Since 12/30 no charted mark goes to
// the unit (his "Clutter"), so it finishes at the pass.
//
// Personal use only, not for distribution or resale; not for navigation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { structureIndex, kindHits, selectCandidates, cumulative } from '../js/modules/plan-candidates.js';

// A straight 2 km line at 50 m spacing, due east, in water the app would plan on.
const N = 41;
const LINE = Array.from({ length: N }, (_, i) => [-81.0 + i * 0.00054, 33.9]);
const CUM = cumulative(LINE);

/** A river feature as build_river_centrelines.py stamps it: kind, depth, and which side of the bend. */
function feature(kind, i, side, depthFt) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [LINE[i][0], LINE[i][1] + 0.0002] },
    properties: { kind, id: `${kind}-${i}`, depth_ft: depthFt, bend_side: side, score: 1 },
  };
}

const FEATURES = {
  type: 'FeatureCollection',
  // A SCOUR AND A DROP BESIDE THE BANK FEATURES, because since 2026-09-19 those are the two the
  // plotter gets. The bank bulges stay in the fixture on purpose: the chain that carries their side
  // to the scorer is what this file is about, and they must still travel it while being kept off the
  // GPX.
  features: [feature('cove', 10, 'outside', 14), feature('point', 20, 'inside', 8),
             feature('cove', 30, 'outside', 4),
             feature('hole', 15, 'outside', 16), feature('ledge', 25, 'inside', 9)],
};

/** One run in the shape riverDriftRuns writes, with `near` built the way the pipeline builds it. */
function run() {
  const index = structureIndex(FEATURES.features);
  const near = [
    ...kindHits(LINE, CUM, index, 150, 'cove'),
    ...kindHits(LINE, CUM, index, 150, 'point'),
    ...kindHits(LINE, CUM, index, 150, 'hole'),
    ...kindHits(LINE, CUM, index, 150, 'ledge'),
  ];
  assert.ok(near.length >= 3, 'the fixture has to reach kindHits at all');
  assert.ok(near.every((n) => n.side === 'outside' || n.side === 'inside'),
            'kindHits puts the feature own bend side on every near record -- the START of the chain');
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: LINE },
    properties: {
      id: 'congaree_river:drift:channel@0', slug: 'congaree_river',
      length_m: CUM[CUM.length - 1], mean_depth_ft: 12, charted_frac: 1,
      envelope_step_m: 50, stations: N,
      envelope_line_ft: new Array(N).fill(12), envelope_ft: new Array(N).fill(10),
      near,
    },
  };
}

test('the side survives the scorer and reaches the pass', () => {
  const [c] = selectCandidates([run()], { ramp: LINE[0], maxOffM: 150, minM: 400, maxM: 2000, stepM: 100,
                                          slug: 'congaree_river', structures: structureIndex(FEATURES.features) });
  assert.ok(c, 'the fixture run has to produce a candidate');
  const bends = (c.passes || []).filter((h) => h.type === 'cove' || h.type === 'point');
  assert.ok(bends.length, 'the passes have to carry the bend features at all');
  for (const h of bends) {
    assert.ok(h.side === 'outside' || h.side === 'inside',
              `pass ${h.id} lost its side in scoreWindow -- this is the 2026-09-18 defect`);
  }
});
