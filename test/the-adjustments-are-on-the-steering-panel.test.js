// The adjustments are on the steering panel.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-11-30, on the water at Wateree: "if we want to have adjustment controls that we will need to build those
// into the steering panel of trollmap so I don't have to switch apps out on the water", then "Ok we will might an
// adjustments sub panel for the app after today's trip. That way we can make minor adjustments". Picked that evening
// with the box upload. The box steps its settings round with one key each (garage_test.ino); since the 11/30 upload it
// keeps them through a power-off, moves the saved center half a degree with [ and ], and says them all in a SET line.
//
// What these hold:
//   1. a choice on the panel is the presses of the box's key that step it there, the firmware's own steps;
//   2. the SET line, the one-at-a-time answers and the HOLD on line all fill in what the panel shows;
//   3. the panel has the fold-out, and Save center and Clear the route ask first.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextP, nextD, nextCap, pressesTo, nudgeText } from '../js/utils/box-settings.js';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';

describe('the adjustments are on the steering panel', () => {
  it('sends the presses that step the box to the setting picked', () => {
    assert.equal(pressesTo('P', nextP, 1, 1.5), 'P');
    assert.equal(pressesTo('P', nextP, 1.5, 1), 'PPP');           // 1.5 -> 2 -> 0.5 -> 1
    assert.equal(pressesTo('P', nextP, 1, 1), '');
    assert.equal(pressesTo('D', nextD, 0.8, 1), 'D');             // the power-up 0.8 steps to 1
    assert.equal(pressesTo('D', nextD, 0.8, 0.5), 'DDDD');        // 0.8 -> 1 -> 1.5 -> 0 -> 0.5
    assert.equal(pressesTo('T', nextCap, 15, 10), 'TTT');         // 15 -> 20 -> 30 -> 10
    assert.equal(pressesTo('P', nextP, undefined, 1), null);      // not known yet: nothing is sent
    assert.equal(pressesTo('P', nextP, 1, 3), null);              // not a step the box has
  });

  it("reads the box's settings off its lines", () => {
    const s = newStatus();
    applyLine(s, 'HOLD on 308 (P1.0 D0.8 cap 15)');
    assert.deepEqual(s.set, { p: 1, d: 0.8, cap: 15 });
    applyLine(s, 'SET P1.5 D0.8 cap 20 center 1996 z2003 nudge +0.5');
    assert.deepEqual(s.set, { p: 1.5, d: 0.8, cap: 20, centerMv: 1996, zMv: 2003, nudge: 0.5 });
    applyLine(s, 'D 1.0');
    applyLine(s, 'CAP 30 deg');
    applyLine(s, 'P 2.0');
    assert.equal(s.set.d, 1); assert.equal(s.set.cap, 30); assert.equal(s.set.p, 2);
    assert.equal(nudgeText(0.5), '0.5° right of the center you saved');
    assert.equal(nudgeText(-0.9), '0.9° left of the center you saved');
    assert.equal(nudgeText(0), 'the center you saved');
  });

  it('has the fold-out, and asks before saving a center or clearing the route', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /'btns', 'adjust', 'route'/);
    assert.match(panel, /data-ap-set="\["/);
    assert.match(panel, /data-ap-set="\]"/);
    assert.match(panel, /what === 'save-center'\) \{\s*ask\(/);
    assert.match(panel, /what === 'clear-route'\) \{\s*ask\(/);
  });
});
