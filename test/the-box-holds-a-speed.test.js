// The box holds a speed.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-13, with the box in his throttle cable passing his lever through: "Let's make app and firmware
// changes to match how this is going to work out on the water." Asked how the box should set his speed: "Hold a GPS
// speed (mph)". Asked about his rule against full steering with full throttle: "50% throttle, half steering", adjustable.
// A lost link: "Keep going, like a route" while the box holds a heading; by hand it stops (11/29). The key: "When the
// key is removed and put back on the throttle has to go back to 0 to reset before it will work again" -- his head does
// that, and the box follows his head (firmware trollmap_box 12/13p, throttle_relay.h).
//
// What these hold:
//   1. the box's speed lines fill in what the panel shows, and its news comes back as events;
//   2. the panel has the speed section, a typed speed, and the speed's settings under Adjust, sent as U commands.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';

describe('the box holds a speed', () => {
  it("reads the box's speed lines", () => {
    const s = newStatus();
    assert.equal(s.speed, null);
    assert.equal(applyLine(s, 'TSET max 50 limit 50 half 50 k 12.0'), null);
    assert.deepEqual(s.speed, { maxPct: 50, limitPct: 50, half: 50, k: 12 });
    applyLine(s, 'THR lever +12% motor ready');
    assert.equal(s.speed.cruise, false);
    assert.equal(s.speed.leverPct, 12);
    assert.equal(s.speed.motor, 'ready');
    assert.equal(applyLine(s, 'CRUISE on 2.3 mph, max 50%').type, 'cruise-on');
    assert.equal(s.speed.cruise, true);
    assert.equal(s.speed.setMph, 2.3);
    applyLine(s, 'CRUISE 2.3 gps 2.2 thr 27% go running');
    assert.equal(s.speed.gpsMph, 2.2);
    assert.equal(s.speed.thrPct, 27);
    assert.equal(s.speed.go, true);
    assert.equal(s.speed.motor, 'running');
    applyLine(s, 'CRUISE 2.3 gps -- thr 27% wait ready');
    assert.equal(s.speed.gpsMph, null);
    assert.equal(s.speed.go, false);
    applyLine(s, 'CRUISE set 2.4 mph');
    assert.equal(s.speed.setMph, 2.4);
  });

  it("brings the box's speed news back as events", () => {
    const s = newStatus();
    assert.equal(applyLine(s, 'CRUISE go: the box has the throttle').type, 'cruise');
    assert.equal(s.speed.go, true);
    assert.equal(applyLine(s, 'CRUISE waiting: your lever a little forward, power on').type, 'cruise');
    assert.equal(s.speed.go, false);
    assert.equal(applyLine(s, 'CRUISE no GPS: throttle held where it is').type, 'cruise');
    assert.equal(applyLine(s, 'LIMIT steering held to 50% of its travel: throttle 62%').type, 'limit');
    assert.equal(s.speed.limitOn, true);
    assert.equal(applyLine(s, 'LIMIT off: throttle 44%').type, 'limit');
    assert.equal(s.speed.limitOn, false);
    applyLine(s, 'CRUISE on 2.3 mph, max 50%');
    assert.equal(applyLine(s, 'CRUISE off: pause button (your lever drives)').type, 'cruise-off');
    assert.equal(s.speed.cruise, false);
  });

  it('has the speed section, a typed speed, and the settings under Adjust', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /'batt', 'speed', 'mph', 'btns', 'adjust', 'route'/);
    assert.match(panel, /data-ap-cmd="Uh;"/);
    assert.match(panel, /data-ap-cmd="U\+;"/);
    assert.match(panel, /data-ap-cmd="U-;"/);
    assert.match(panel, /data-ap-cmd="Uo;"/);
    assert.match(panel, /send\(`Us\$\{v\.toFixed\(1\)\};`\)/);
    assert.match(panel, /\{ tmax: 'm', ilk: 'i', ilkf: 'f' \}/);
    assert.match(panel, /seg\('tmax', MAXES/);
    assert.match(panel, /seg\('ilk', LIMITS/);
    assert.match(panel, /seg\('ilkf', HALVES/);
  });
});
