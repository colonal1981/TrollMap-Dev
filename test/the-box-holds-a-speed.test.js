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
//   2. the panel has the speed section, a typed speed, and the speed's settings under Adjust, sent as U commands;
//   3. Follow sets the steering and the speed: "Plan gets loaded checked then follow is pressed and it takes me to the
//      start of leg 1 or sweep 1 whatever you want to call it and the speed for the plan is used" -- the speed of the
//      leg the boat is on, the piece's first leg on the way to it, and a river's way up and way back told apart by
//      the way the boat is going.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';
import { legSpeedNear, ON_LEG_M } from '../js/utils/plan-speed.js';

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

  // 12/18 at Second Mill: "hold this speed" at 2.6 mph on his 68% lever sat at 2.0, the box's top being 40%.
  it("says when the box's top throttle is short of the speed (firmware 12s)", () => {
    const s = newStatus();
    const a = applyLine(s, 'CRUISE top 40%: your lever was at 68%, so 2.6 mph may be more than it reaches');
    assert.equal(a.type, 'cruise');
    assert.equal(applyLine(s, 'CRUISE top 40%: 2.0 mph is as fast as it goes, short of 2.6').type, 'cruise');
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /\^CRUISE \(waiting\|no GPS\|top\|bottom\)/, 'said as a warning');
    assert.equal(applyLine(s, 'GPS restarted itself: its slow-speed freeze switched off again').type, 'compass');
    assert.equal(applyLine(s, 'compass found at 0x4B (its other address)').type, 'compass');
    assert.equal(applyLine(s, 'SENSORS compass found, GPS found, fix s16'), null, 'the connect line is for the log');
  });

  // 12/19 at Second Mill, downwind at 1.5: 0% for 18 s and still 1.4-1.8 mph. Ryan: "That's why I sped up to 1.8".
  it('says when the wind has the boat faster than the speed with no throttle (firmware 12/19u)', () => {
    const s = newStatus();
    const a = applyLine(s, 'CRUISE bottom 0%: no throttle and still 1.7 mph, faster than 1.5');
    assert.equal(a.type, 'cruise');
    assert.equal(a.text.replace(/^CRUISE /, 'Speed: '), 'Speed: bottom 0%: no throttle and still 1.7 mph, faster than 1.5');
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /CRUISE \(waiting\|no GPS\|top\|bottom\)/, 'said as a warning, like the top');
  });

  it('has the speed section, a typed speed, and the settings under Adjust', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    // The ECHOMAP's depth line (12/18) sits between the battery and the speed.
    assert.match(panel, /'batt', (?:'echo', )?'speed', 'mph', 'btns', 'adjust', 'route'/);
    // 12/21: "Hold this speed" and the typed speed are one button (data-ap="speed-set"); left empty it sends Uh;.
    assert.match(panel, /else if \(!typed\) send\('Uh;'\)/);
    assert.match(panel, /data-ap-cmd="U\+;"/);
    assert.match(panel, /data-ap-cmd="U-;"/);
    assert.match(panel, /data-ap-cmd="Uo;"/);
    assert.match(panel, /send\(`Us\$\{v\.toFixed\(1\)\};`\)/);
    assert.match(panel, /\{ ilk: 'i', ilkf: 'f', rev: 'r' \}/);
    // the throttle max is not a setting (12/29, his "#3 remove it")
    assert.doesNotMatch(panel, /seg\('tmax'|MAXES|throttle max/);
    assert.match(panel, /seg\('ilk', LIMITS/);
    assert.match(panel, /seg\('ilkf', HALVES/);
  });
});

// About 111 m a thousandth of a degree north, near Sumter.
const N = (m) => m / 111195;
const at = (dLatM, dLonM = 0) => ({ lat: 33.9 + N(dLatM), lon: -80.4 + N(dLonM) / Math.cos(33.9 * Math.PI / 180) });
const pt = (dLatM, dLonM = 0) => { const p = at(dLatM, dLonM); return [p.lon, p.lat]; };

describe('Follow sets the steering and the speed', () => {
  const plan = { legs: [
    { id: 'a', type: 'troll', speedMph: 2.3, coordinates: [pt(0), pt(500)] },
    { id: 'b', type: 'troll', speedMph: 2.6, coordinates: [pt(500), pt(500, 600)] },
    { id: 'up', type: 'troll', speedMph: 1.6, coordinates: [pt(0, 2000), pt(800, 2000)] },
    { id: 'down', type: 'troll', speedMph: 3.1, coordinates: [pt(800, 2000), pt(0, 2000)] },
    { id: 'x', type: 'troll', speedMph: 2.0, coordinates: [pt(0, 5000), pt(100, 5000)] },
  ] };

  it("is the speed of the leg the boat is on", () => {
    assert.equal(legSpeedNear(plan, ['a', 'b'], at(200, 5)), 2.3);
    assert.equal(legSpeedNear(plan, ['a', 'b'], at(505, 300)), 2.6);
  });

  it("is the piece's first leg's on the way to it", () => {
    assert.equal(legSpeedNear(plan, ['a', 'b'], at(-400)), 2.3);
    assert.equal(legSpeedNear(plan, ['b', 'a'], at(-400)), 2.6);   // the piece's own order, not the plan's
    assert.equal(legSpeedNear(plan, ['a', 'b'], null), 2.3);
    assert.ok(ON_LEG_M < 400);
  });

  it("tells a river's way up from its way back by the way the boat is going", () => {
    assert.equal(legSpeedNear(plan, ['up', 'down'], { ...at(400, 2003), courseDeg: 2 }), 1.6);
    assert.equal(legSpeedNear(plan, ['up', 'down'], { ...at(400, 2003), courseDeg: 181 }), 3.1);
  });

  it('is nothing when none of the legs carries a speed', () => {
    assert.equal(legSpeedNear(plan, ['nope'], at(0)), null);
    assert.equal(legSpeedNear({ legs: [{ id: 'z', coordinates: [pt(0), pt(10)] }] }, ['z'], at(0)), null);
    assert.equal(legSpeedNear(null, ['a'], at(0)), null);
  });

  it('is turned on by Follow with a plan in, and off by Speed off', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /c === 'G' && S\.day\) \{[^}]*S\.planSpeed = true/);
    assert.match(panel, /if \(c === 'Uo;'\) S\.planSpeed = false/);
    assert.match(panel, /ev\.type === 'follow-on'\) planSpeedNow\(true\)/);
    // 12/22: the plan's speed, or his own where he changed that same plan speed (his-own-speed-carries...test.js);
    // 1/2/27: the way home trolled with a rod in the water (head-in-goes-in-at-the-pass-and-trolls-home.test.js)
    assert.match(panel, /let out = his != null \? his : mph;/);
    assert.match(panel, /send\(`Us\$\{out\.toFixed\(1\)\};`\)/);
  });
});
