// A sweep's depth stations are where they say they are along it.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22 on Wateree, on Sweep 2: "I cut in a bit early to avoid a boat in my way but how come your estimate was
// so far off?" The estimate read the leg's length off its depth stations, one every 40 m: 119 stations, 4.76 km. The leg
// is 3.29 km (the plan's own lengthM, and the box's route, 3277 m). The stations had been taken with every vertex of the
// line kept, so they sat closer than 40 m, and the shallow cards, placed at station x 40 m, came up as much as half as
// far again along the sweep as the water they were about.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { everyM, densify } from '../js/modules/plan-troll-loop.js';
import { metresBetween } from '../js/modules/plan-candidates.js';
import { depthCues } from '../js/modules/plan-assemble.js';

// A line with a vertex every ~11 m, as a sweep drawn along a contour has (a made-up stretch of open water).
const LINE = Array.from({ length: 300 }, (_, i) => [-80.70 + i * 0.00012, 34.40 + 0.0004 * Math.sin(i / 9)]);
const lengthOf = (c) => c.slice(1).reduce((s, p, i) => s + metresBetween(c[i], p), 0);

describe('a station is where its water is', () => {
  it('everyM puts a station every 40 m along the line, and the end', () => {
    const L = lengthOf(LINE);
    const st = everyM(LINE, 40);
    assert.deepEqual(st[0], LINE[0]);
    assert.deepEqual(st[st.length - 1], LINE[LINE.length - 1]);
    assert.equal(st.length, Math.floor(L / 40) + 2, `${L.toFixed(0)} m`);
    // each station is 40 m along from the one before, measured along the line (a straight hop can be a touch less)
    for (let i = 1; i < st.length - 1; i++) {
      const d = metresBetween(st[i - 1], st[i]);
      assert.ok(d > 38 && d <= 40.01, `station ${i}: ${d.toFixed(2)} m`);
    }
    // index x step never runs more than one step past the leg's end
    assert.ok((st.length - 1) * 40 <= L + 40);
  });

  it('densify keeps every vertex, which is what put the stations closer than 40 m', () => {
    const L = lengthOf(LINE);
    const st = densify(LINE, 40);
    assert.ok((st.length - 1) * 40 > 2 * L, `${st.length} stations over ${L.toFixed(0)} m`);
  });

  it('the loop and sweep pieces take their stations with everyM', () => {
    const src = readFileSync(new URL('../js/modules/plan-troll-loop.js', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('export function loopPieces('));
    assert.match(body.slice(0, 4000), /const st = everyM\(leg\.coords, stepM\)/);
  });

  // Sweep 2's way out on 12/22, in shape: 3290 m long, 119 stations at a step of 40, one 20 ft spot at station 30.
  const ENV = Array.from({ length: 119 }, (_, i) => (i === 30 ? 20 : 26));
  const LOADOUT = { rods: [{ id: 'R1', role: 'troll', lure: 'A-Rig', runsDepthFt: [15, 20] }] };
  const sweep = (over = {}) => ({ id: 'L3', type: 'troll', startM: 7399, lengthM: 3290, envelopeLine: ENV,
                                  envelopeStepM: 40, ...over });

  it('a plan saved before has its stations spread over the leg\'s own length', () => {
    const [c] = depthCues({ legs: [sweep()], loadout: LOADOUT });
    const at = 30 * (3290 / 118);   // 836 m along, not 1200
    assert.equal(Math.round(c.atM), Math.round(7399 + at - 27));
  });

  it('a leg whose stations already fit its length is read as before', () => {
    const even = Array.from({ length: 84 }, (_, i) => (i === 30 ? 20 : 26));   // 3290 m at 40 m: 83 steps and the end
    const [c] = depthCues({ legs: [sweep({ envelopeLine: even })], loadout: LOADOUT });
    assert.equal(c.atM, 7399 + 30 * 40 - 27);
    // and a leg with no length on it, as the older tests' legs, is read by the step
    const [d] = depthCues({ legs: [sweep({ lengthM: undefined })], loadout: LOADOUT });
    assert.equal(d.atM, 7399 + 30 * 40 - 27);
  });
});
