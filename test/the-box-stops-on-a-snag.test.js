// The box stops the motor on a snag, and hover stops the boat before it keeps a spot (firmware 12/23a): what the app reads.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 12/21 on Moultrie a lure hung up: the bow was pulled round against full steering, the boat slowed from 1.9 to 1.2, and the
// speed hold took the throttle from 52% up to 62%. Ryan: "It was indeed a snag"; "I cut the throttle to 0". Of hover: "take
// the speed to 0 and then hold me at about the same depth and position once it got stopped. So that way it doesn't back me
// down on my own line". The box's half is snag.h and hoverTick(), run over his day logs before it is loaded.
//
// What these hold:
//   1. the snag's line is news of its own: a card ahead of anything showing, saying the motor is already stopped;
//   2. hover's new lines read as hover's, and none of them says the box will push stern first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';
import { fishText } from '../js/utils/fish-mode.js';

const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');

test("a snag: the box's lines in the order it sends them, and the card", () => {
  const s = newStatus();
  applyLine(s, 'HOLD 50 h68 e-16 r+5 m-15 g1.4', 0);
  applyLine(s, 'CRUISE 1.9 gps 1.3 thr 54% go running moved 1.70', 5);
  assert.equal(applyLine(s, 'CRUISE off: snag? (your lever drives)', 10).type, 'cruise-off');
  assert.equal(applyLine(s, 'HOLD off: snag? something pulled the bow', 11).type, 'hold-off');
  assert.equal(s.mode === 'holding' || s.mode === 'following', false);
  const ev = applyLine(s, 'SNAG? the bow pulled 16 degrees round and 0.5 mph slower: motor stopped until your lever goes to off', 12);
  assert.equal(ev.type, 'snag');
  const f = panel.slice(panel.indexOf("ev.type === 'snag'"), panel.indexOf("ev.type === 'snag'") + 420);
  assert.match(f, /title: 'Snag\? Motor stopped'/);
  assert.match(f, /Your lever to off, then it drives/);
  assert.match(f, /\{ first: true \}\)/);
  assert.match(f, /buzz\(\)/);
});

test('hover: stopping, the spot where it stopped, and one behind him that it leaves', () => {
  const s = newStatus();
  assert.equal(applyLine(s, 'HOVER on: motor off; it keeps the spot where you stop, bow first only. Lever to off stops it', 0).type, 'hover-on');
  assert.equal(s.hover.on, true);
  assert.equal(applyLine(s, 'HOVER d0 to 0 stopped thr 0% go', 1), null);            // still going: no spot yet
  assert.match(fishText({ t: 0 }, s), /motor stopped/);
  assert.equal(applyLine(s, 'HOVER stopped: keeping this spot', 12).type, 'hover');
  assert.equal(applyLine(s, 'HOVER the spot is behind you: no push, the motor stays stopped', 90).type, 'hover');
  assert.equal(s.hover.on, true);
  assert.equal(applyLine(s, 'HOVER push ahead: 11 m from the spot, throttle from 19%', 120).type, 'hover');
});
