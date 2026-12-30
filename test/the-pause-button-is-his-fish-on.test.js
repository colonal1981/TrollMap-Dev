// Personal use only, not for distribution or resale; not for navigation.
//
// THE PAUSE BUTTON IS HIS FISH ON, AND HIS LEVER TO OFF IS A FULL STOP (12/30, firmware 12/30a).
//
// Ryan on Moultrie, told the pause button stops everything and the lever to off only the push: "But I don't use it for
// any of those?", then "Could a second button press go into hover then a third back to follow?", then "Let's make the
// pause button the fish on button and the throttle lever to off a full stop. Full stops should be rare as either snag or
// fish on modes should handle most cases". (THE_PAUSE_BUTTON_BECOMES_FISH_ON_2026-12-30.md)
//
// What these hold:
//   1. the box's "BUTTON pressed" reaches the panel as the button;
//   2. each press does the next of Fish on, Hover, Back to trolling, from what the panel is in, so a press after the
//      phone's own buttons carries on from there;
//   3. the panel does them with the phone's own buttons' code;
//   4. a full stop that kept a route says how to get back on it, whatever stopped it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine, buttonStep } from '../js/utils/autopilot-status.js';

const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');

test('1. the box saying the button was pressed is the button', () => {
  const s = newStatus();
  assert.equal(applyLine(s, 'BUTTON pressed', 1000).type, 'button');
});

test('2. one press each: Fish on, then Hover, then Back to trolling, then Fish on again', () => {
  assert.equal(buttonStep(null, false), 'fish');
  assert.equal(buttonStep({ t: 1 }, false), 'hover');
  assert.equal(buttonStep({ t: 1 }, true), 'back');
  assert.equal(buttonStep(null, true), 'fish', 'a hover with no fish on: the button is Fish on');
});

test('3. the panel does each with the phone\'s own buttons\' code', () => {
  assert.match(panel, /else if \(ev\.type === 'button'\) buttonPress\(\);/);
  const m = panel.match(/function buttonPress\(\) \{[\s\S]*?\n\}\n/);
  assert.ok(m, 'buttonPress');
  assert.match(m[0], /buttonStep\(S\.fish, !!\(S\.status\.hover && S\.status\.hover\.on\)\)/);
  assert.match(m[0], /if \(step === 'fish'\) fishPress\(\); else if \(step === 'hover'\) hoverPress\(\); else fishBackPress\(\);/);
  assert.match(panel, /The button again for Hover, again for Back to trolling\./);
});

test('4. a full stop that kept the route says Follow rejoins it, for the lever and the old words alike', () => {
  for (const line of ['HOLD off: your lever to off (Follow rejoins the route)', 'HOLD off: pause button (Follow rejoins the route)',
                      'HOLD off: pause (press again to rejoin the route)']) {
    const s = newStatus();
    assert.equal(applyLine(s, line, 1000).type, 'paused', line);
  }
  assert.match(panel, /say\(`Stopped: \$\{ev\.text\.replace\(\/\^HOLD off: \/, ''\)\.replace\(\/ \\\(\.\*\\\)\$\/, ''\)\}\. Follow rejoins the route\.`\)/);
  assert.doesNotMatch(panel, /Paused at the mount\. Press it again/);
});