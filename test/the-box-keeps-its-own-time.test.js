// The box keeps its own time.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-11-30, Wateree: 27% of the steering box's lines reached the phone minutes late (40 spells, the longest 17
// minutes), because Android pauses TrollMap's page while it is off the screen and the lines wait in the Bluetooth
// queue. The day log stamped them on arrival. Ryan: "i can't leave the phone on that screen only all day... i use my
// phone a bit and obviously i use it for pictures". The box (garage_test.ino, 11/30) now puts its own clock on every
// line, "@<tenths since power-up> ", and the phone keeps each line at that time.
//
// What these hold:
//   1. the clock comes off the front of a line, and a line without one is left as it was;
//   2. lines that came straight through keep their time; lines that waited get the time they happened, and say how late;
//   3. a box that restarted starts its clock over, and so does the phone's reading of it;
//   4. the panel logs the box's time and does not fire the plan's popups off a line that waited.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitBoxClock, createBoxClock, LATE_MS } from '../js/utils/box-clock.js';

describe('the box keeps its own time', () => {
  it('takes the clock off the front of a line, and leaves a line without one alone', () => {
    assert.deepEqual(splitBoxClock('@12345 HOLD 214 h213 e+1 r+0 m+2 g1.0'), { line: 'HOLD 214 h213 e+1 r+0 m+2 g1.0', tenths: 12345 });
    assert.deepEqual(splitBoxClock('HOLD 214 h213 e+1 r+0 m+2 g1.0'), { line: 'HOLD 214 h213 e+1 r+0 m+2 g1.0', tenths: null });
    assert.deepEqual(splitBoxClock('@7 LAP'), { line: 'LAP', tenths: 7 });
    // An "@" that is not the box's clock stays part of the line.
    assert.equal(splitBoxClock('@x HOLD').tenths, null);
  });

  it('puts a spell of queued lines back at the times they happened, the way 11/30 went', () => {
    const clock = createBoxClock();
    const start = Date.UTC(2026, 10, 30, 13, 55, 0);   // 8:55 AM at Wateree, EST
    const boxAt = (s) => 30000 + s * 10;                 // the box had been on 50 minutes; one line a second
    const got = [];
    // A minute live (each line 80 ms in the air), then 268 s off the screen, then all of those at once, then live.
    for (let s = 0; s < 60; s++) got.push({ s, ...clock.at(boxAt(s), start + s * 1000 + 80) });
    const back = start + 328 * 1000 + 500;
    for (let s = 60; s < 328; s++) got.push({ s, ...clock.at(boxAt(s), back + (s - 60)) });
    for (let s = 328; s < 360; s++) got.push({ s, ...clock.at(boxAt(s), start + s * 1000 + 80) });
    for (const g of got) {
      assert.ok(Math.abs(g.t - (start + g.s * 1000)) <= 100, `line ${g.s} kept within a tenth of when it happened`);
    }
    const queued = got.filter((g) => g.s >= 60 && g.s < 328);
    assert.ok(queued.slice(0, -20).every((g) => g.lateMs > LATE_MS), 'the lines that waited say so');
    assert.ok(got.filter((g) => g.s < 60 || g.s >= 328).every((g) => g.lateMs < 1000), 'live lines are not late');
  });

  it('starts over when the box restarts, and keeps the arrival time for a box without the clock', () => {
    const clock = createBoxClock();
    const t0 = Date.UTC(2026, 10, 30, 21, 21, 0);
    clock.at(90000, t0);                                  // 2.5 hours on
    const after = clock.at(15, t0 + 60000);               // restarted: 1.5 s on
    assert.equal(after.t, t0 + 60000);
    assert.equal(after.lateMs, 0);
    assert.deepEqual(createBoxClock().at(null, t0), { t: t0, lateMs: 0 });
  });

  it('the panel logs the box time and keeps the popups off lines that waited', () => {
    const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
    assert.match(panel, /splitBoxClock\(raw\)/);
    assert.match(panel, /keepLine\(line, 'in', t,/);
    assert.match(panel, /applyLine\(S\.status, line, t\)/);
    assert.match(panel, /S\.status\.fix && !late\) \{ checkPops\(\);/);
  });
});
