// With one turn spot set, the other way is not the spot's own way out turned sooner.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-05, setting his west spot from Short Stay on Moultrie first: "as soon as i set the west it starts going crazy
// and just does a bunch of west ones at different turns i think". Built that night as 7212afd8, which put this case in
// two-turn-spots-eighty-degrees-apart-are-two-ways.test.js; it is a file of its own because each made-up day takes about
// 20 s to lay and node's 45 s budget covers a whole file, so the third day timed that file out on the GitHub runner.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layAreas, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const band = (ft, outer, inner) => ({ type: 'Feature', properties: { depth_max_ft: ft },
  geometry: { type: 'Polygon', coordinates: inner ? [outer, [...inner].reverse()] : [outer] } });

// A strip running north and south past the ramp, with an arm going west off its south end: his one spot is at the end of
// the west arm, so the way to it runs south along the strip (the "dam") first. Seen from the ramp, the strip's water to the
// south is more than 45 degrees off the spot, but it is the spot's own way out: the other way is north.
const SW = -80.03, SE = -79.992, SS = 33.22, SN = 33.28, AX = -80.0, AN = 33.235;
const J = (d) => [[SW + d, SS + d], [SE - d, SS + d], [SE - d, SN - d], [AX + d, SN - d], [AX + d, AN - d], [SW + d, AN - d], [SW + d, SS + d]];
// A narrow strip (about 750 m across), so its water down to the west arm is one stretch, as the dam is from Short Stay.
const DAM_LAKE = [band(10, J(0), J(0.001)), band(20, J(0.001), J(0.002)), band(35, J(0.002), J(0.003)), band(45, J(0.003))];
const DAM_RAMP = [-79.9925, 33.25];

test('with one spot set, the other way is not the spot\'s own way out turned sooner', () => {
  const day = layAreas({ ramp: DAM_RAMP, daFeatures: DAM_LAKE, places: [{ at: DAM_RAMP, name: 'From the ramp', n: 0, why: 'x' }],
                         waterFt: [30, 43], fishFt: [20, 23], windowMin: 540, stopMin: 0,
                         cranks: runCrankbaits(TACKLE_INVENTORY), launchTime: '06:00',
                         turnSpots: [{ id: 'west', at: [-80.025, 33.2275] }] });
  assert.ok(!day.error, day.error);
  const area = day.areas[0];
  assert.ok(area.sweeps, 'sweeps');
  assert.ok(area.laps.some((l) => l.sweep.turnSpot && l.sweep.turnSpot.id === 'west'), 'a sweep to his spot');
  for (const l of area.laps.filter((x) => !x.sweep.turnSpot)) {
    assert.ok(l.sweep.farEnd[1] > DAM_RAMP[1], `the other way turns at ${l.sweep.farEnd.map((v) => v.toFixed(4))}, north of the ramp, not down the way to his spot`);
  }
});
