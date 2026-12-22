// The box backs straight.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-13: "lets build and test the straight in reverse mode... steering only for now with me controlling the
// throttle", then, asked when the box should take over in reverse: "hold and follow is fine... but then i argue we want
// the box to control the speed in reverse and not me... so it can make it the easiest on itself". And on where the
// throttle starts: "im not certain that the motors floor is 15%... now that we are controlling and monitoring speed we
// can actually tell". So (firmware trollmap_box 12/13q): with Hold or Follow on and his lever pulled into reverse, the
// box backs the boat at the speed set under Adjust, the throttle coming up from 2% no faster than 1% a second until the
// GPS shows it, and keeps the bow where it pointed when he pulled back. The hold ending with his lever still in reverse:
// the motor stays stopped until it leaves reverse.
//
// What these hold:
//   1. the box's backing lines fill in what the panel shows, and its news comes back as events;
//   2. the panel shows it backing, says so, and has the backing speed under Adjust, sent as Ur<mph>;.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';

describe('the box backs straight', () => {
  it('reads the speed it backs at from the settings, and an older box without it', () => {
    const s = newStatus();
    assert.equal(s.reverse, null);
    applyLine(s, 'TSET max 50 limit 50 half 50 k 12.0 rev 1.0');
    assert.equal(s.speed.revMph, 1);
    assert.equal(s.speed.k, 12);
    const old = newStatus();
    applyLine(old, 'TSET max 50 limit 50 half 50 k 12.0');
    assert.equal('revMph' in old.speed, false);
  });

  it('reads the backing from the HOLD line, and a plain HOLD line still reads', () => {
    const s = newStatus();
    assert.equal(applyLine(s, 'REV on: backing straight on 214, 1.0 mph, throttle from 2%').type, 'rev-on');
    assert.equal(s.reverse.on, true);
    assert.equal(s.reverse.setMph, 1);
    assert.equal(s.targetBox, 214);
    applyLine(s, 'HOLD 214 h216 e-2 r+1 m-9 g1.5 REV 1.0 gps 0.7 thr 9% i-4 rod 1850');
    assert.equal(s.headingBox, 216);
    assert.equal(s.motorDeg, -9);
    assert.equal(s.mode, 'holding');
    assert.equal(s.reverse.gpsMph, 0.7);
    assert.equal(s.reverse.thrPct, 9);
    assert.equal(s.reverse.slowDeg, -4);
    applyLine(s, 'HOLD 214 h216 e-2 r+1 m-9 g1.0 REV 1.0 gps -- thr 2% i+0 rod 1996');
    assert.equal(s.reverse.gpsMph, null);
    applyLine(s, 'HOLD 214 h216 e-2 r+1 m-9 g1.0 REV 1.0 gps -0.4 thr 3% i+0 rod 1996');
    assert.equal(s.reverse.gpsMph, -0.4);   // still going bow first
    const p = newStatus();
    applyLine(p, 'HOLD 214 h213 e+1 r+0 m+2 g1.0');
    assert.equal(p.motorDeg, 2);
    assert.equal(p.reverse, null);
  });

  it("brings the box's backing news back as events", () => {
    const s = newStatus();
    applyLine(s, 'REV on: backing straight on 214, 1.0 mph, throttle from 2%');
    assert.equal(applyLine(s, 'REV no GPS: throttle held where it is').type, 'rev');
    assert.equal(applyLine(s, 'REV GPS back').type, 'rev');
    assert.equal(applyLine(s, 'REV off: your lever left reverse').type, 'rev-off');
    assert.equal(s.reverse.on, false);
    applyLine(s, 'REV on: backing straight on 220, 0.8 mph, throttle from 2%');
    assert.equal(applyLine(s, 'HOLD off: pause').type, 'hold-off');
    assert.equal(applyLine(s, 'REV off: the hold ended').type, 'rev-off');
    assert.equal(applyLine(s, 'REV stopped: the motor stays stopped until your lever leaves reverse').type, 'rev-stopped');
    assert.equal(s.reverse.zero, true);
    assert.equal(applyLine(s, 'REV your lever drives again').type, 'rev');
    assert.equal(s.reverse.zero, false);
  });

  it('shows it backing, says so, and sets the speed it backs at under Adjust', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /if \(s\.reverse && s\.reverse\.on\) return \['Backing straight', 'on'\]/);
    assert.match(panel, /rev: 'r' \}/);
    assert.match(panel, /const BACKS = \[0\.6, 0\.8, 1\.0, 1\.2, 1\.5\]/);
    assert.match(panel, /seg\('rev', BACKS, sp\.revMph/);
    assert.match(panel, /'backing straight'\} · /);
    assert.match(panel, /'motor stopped until your lever leaves reverse'/);
    assert.match(panel, /ev\.type === 'rev-on'/);
    assert.match(panel, /ev\.type === 'rev-stopped'\) \{ say\([^)]*, true\); buzz\(\); \}/);
  });
});
