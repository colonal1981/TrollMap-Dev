// Personal use only, not for distribution or resale; not for navigation.
//
// THE FISH BUTTON (12/19). Ryan: "a button on the phone that cuts the throttle to 1mph and keeps me heading straight...
// I think keeping the pause button as just the stop everything makes the most sense". Everything it sends is a command
// the box already takes, so the box needs nothing new.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';
import { FISH_MPH, fishOn, fishBack, fishLogLine, fishText } from '../js/utils/fish-mode.js';
import { biteLine } from '../js/utils/trip-summary.js';

function following(setMph) {
  const s = newStatus();
  applyLine(s, 'FOLLOW on: 5 points, loop, toward point 3', 0);
  applyLine(s, 'FOLLOW wp 3/5 d140 x-4 aim 128', 100);
  applyLine(s, 'HOLD 220 h219 e+1 r+0 m-3 g1.0', 200);
  if (setMph != null) applyLine(s, `CRUISE ${setMph.toFixed(1)} gps 2.1 thr 31% go running`, 300);
  return s;
}

test('on a bite while following at 2.2 mph: off the route onto the heading it is on, and 1.0 mph', () => {
  const s = following(2.2);
  assert.equal(s.mode, 'following');
  const f = fishOn(s);
  assert.equal(FISH_MPH, 1.0);
  assert.deepEqual(f.cmds, ['H', 'H', 'Us1.0;'], 'H ends the hold and the route, H holds the heading the bow is on');
  assert.deepEqual(f.was, { mode: 'following', cruise: true, setMph: 2.2 });
  assert.deepEqual(fishBack(f), ['G', 'Us2.2;'], 'back on the route at the speed it held');
  assert.deepEqual(fishBack(f, { planSpeed: true }), ['G'], "a plan's day: Follow brings the leg's speed");
});

test('holding a heading on his lever: the hold goes on and his lever drives again after', () => {
  const s = newStatus();
  applyLine(s, 'HOLD 214 h213 e+1 r+0 m+2 g1.0', 0);
  applyLine(s, 'THR lever +42% motor running', 50);
  const f = fishOn(s);
  assert.deepEqual(f.cmds, ['H', 'H', 'Us1.0;']);
  assert.deepEqual(f.was, { mode: 'holding', cruise: false, setMph: null });
  assert.deepEqual(fishBack(f), ['Uo;']);
});

test('not steering: one H to go straight, and S after', () => {
  const f = fishOn(newStatus());
  assert.deepEqual(f.cmds, ['H', 'Us1.0;']);
  assert.deepEqual(fishBack(f), ['S', 'Uo;']);
  assert.deepEqual(fishBack(null), ['S', 'Uo;']);
});

test("the press's line in the day log, which the PC's trip reader reads as the bite", () => {
  const ec = { lat: 34.375441, lon: -80.730539, depthM: 31.5 / 3.28084, tempC: (56.7 - 32) * 5 / 9 };
  assert.equal(fishLogLine(ec), 'FISH on 34.37544,-80.73054 31.5ft 56.7F');
  assert.equal(fishLogLine({ lat: NaN, lon: NaN, depthM: NaN, tempC: NaN }, { lat: 34.3, lon: -80.7 }), 'FISH on 34.30000,-80.70000');
  assert.equal(fishLogLine(null), 'FISH on');
  const py = readFileSync(new URL('../Scripts/trip_reader.py', import.meta.url), 'utf8');
  assert.match(py, /FISH on\\b\(\?: \(-\?\[\\d\.\]\+\),\(-\?\[\\d\.\]\+\)\)\?\(\?: \(\[\\d\.\]\+\)ft\)\?\(\?: \(\[\\d\.\]\+\)F\)\?/);
  assert.match(biteLine({ kind: 'fish press', time: '09:40:02', sonar: false }), /^09:40 Fish pressed, nothing logged: no sonar/);
});

test('what the panel says in fish mode', () => {
  const s = following(1.0);
  assert.equal(fishText({ t: 0 }, s, 30e3), 'Fish on just now · 1.0 mph · going straight. Your lever to off stops the motor to land it.');
  assert.match(fishText({ t: 0 }, s, 150e3), /^Fish on 2 min/);
});

test('the panel: a big Fish on button near the top, Back to trolling, the press kept in the log, no voice', () => {
  const src = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
  assert.match(src, /const PARTS = \['ask', 'conn', 'check', 'fish', 'nums'/);
  assert.match(src, /data-ap="fish" \$\{bigBtn\}>Fish on</);
  assert.match(src, /data-ap="fish-back" \$\{bigBtn\}>Back to trolling</);
  assert.match(src, /keepLine\(fishLogLine\(echomapState\(\), S\.status\), 'app'\)/);
  assert.match(src, /keepLine\('FISH off', 'app'\)/);
  assert.match(src, /else if \(what === 'fish'\) fishPress\(\);/);
  const fm = readFileSync(new URL('../js/utils/fish-mode.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fm + src, /speechSynthesis/, '"Don\'t want the phone talking to me"');
});
