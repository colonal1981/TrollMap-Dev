// The slow throttle test (12/28, firmware 12/28c).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/28: "could we send a percentage lower than 1 to see if the motor will go any slower? Is there any risk?", then
// "Sure and we can try it after its loaded... At least the garage portion". The box steps the motor from 0.25% to 4% and
// back, 10 s a step, and says the motor's word and its speed number for each. The phone starts it and says its lines.
//
// What these hold:
//   1. the box's lines: on and off set the panel's state, every SLOW line is said, and nothing else is taken for one;
//   2. the panel: a button in More behind a card that sends Ut;, not over a speed or a hover, and its lines said, an end
//      other than "done" in red.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';

const PANEL = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');

describe('the slow throttle test', () => {
  it("takes the box's lines for it", () => {
    const s = newStatus();
    const on = applyLine(s, 'SLOW on: 0.25% up to 4% and back down, 10 s each (2.5 min); your lever a little forward starts it, to off stops it');
    assert.equal(on.type, 'slow');
    assert.equal(s.slow, true);
    const step = applyLine(s, 'SLOW 0.25% (1 of 15): motor ready, speed number 0 to 0');
    assert.equal(step.type, 'slow');
    assert.equal(s.slow, true);
    const off = applyLine(s, 'SLOW off: your lever to off (the motor stays stopped until your lever goes to off)');
    assert.equal(off.type, 'slow');
    assert.equal(s.slow, false);
    assert.equal(applyLine(s, 'SLOW is already on').type, 'slow');
    // a line that only starts like it is not one
    assert.equal(applyLine(s, 'SLOWER'), null);
    assert.equal(applyLine(s, 'NO: the speed or hover has the throttle (Speed off first)').type, 'no');
  });

  it('has a button in More, behind a card, that sends Ut;', () => {
    assert.match(PANEL, /data-ap="slow-test" \$\{on && !cruise && !hovering && !s\.slow \? '' : 'disabled'\}/);
    assert.match(PANEL, /what === 'slow-test'\) \{\s*ask\(\{ text: 'Run the slow throttle test\?'/);
    assert.match(PANEL, /yesLabel: 'Start', yes: \(\) => send\('Ut;'\)/);
  });

  it('says each of its lines, an end other than done in red', () => {
    assert.match(PANEL, /ev\.type === 'slow'\) say\(ev\.text\.replace\(\/\^SLOW \/, 'Slow throttle test '\), \/\^SLOW off: \(\?!done\)\/\.test\(ev\.text\)\)/);
    const bad = /^SLOW off: (?!done)/;
    assert.equal(bad.test('SLOW off: done (the motor stays stopped until your lever goes to off)'), false);
    assert.equal(bad.test('SLOW off: your lever to off'), true);
    assert.equal(bad.test('SLOW 0.25% (1 of 15): motor ready, speed number 0 to 0'), false);
  });
});
