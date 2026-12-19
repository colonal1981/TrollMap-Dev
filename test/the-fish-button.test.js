// Personal use only, not for distribution or resale; not for navigation.
//
// THE FISH BUTTON (12/19). Ryan: "a button on the phone that cuts the throttle to 1mph and keeps me heading straight...
// I think keeping the pause button as just the stop everything makes the most sense". Everything it sends is a command
// the box already takes, so the box needs nothing new.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { newStatus, applyLine } from '../js/utils/autopilot-status.js';
import { FISH_MPH, fishOn, fishBack, fishLogLine, fishText, HOVER_CMD } from '../js/utils/fish-mode.js';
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
  assert.equal(fishText({ t: 0 }, s, 30e3), "Fish on just now · 1.0 mph · going straight. Hover when you're ready to bring it in.");
  assert.match(fishText({ t: 0 }, s, 150e3), /^Fish on 2 min/);
});

// HOVER (12/19, firmware 12/19t). Ryan: "I would like the hover mode so I am not fighting the fish and the motor. But
// also to keep me from drifting?" ... "once the fish gets close throttle lever to off is the fix for that".
test("hover: the box's lines read, and what the panel says", () => {
  const s = following(1.0);
  assert.equal(applyLine(s, 'CRUISE off: hover has the throttle', 0).type, 'cruise-off');
  assert.equal(applyLine(s, 'HOVER on: motor stopped within 10 m of this spot, a slow push back past it. Lever to off stops it', 10).type, 'hover-on');
  assert.equal(s.hover.on, true);
  assert.equal(applyLine(s, 'HOVER d3 to 212 stopped thr 0% go', 20), null);
  assert.equal(fishText({ t: 0 }, s), 'Hovering · 3 m from the spot · motor stopped. Your lever to off stops it; a little forward lets it push back.');
  assert.equal(applyLine(s, 'HOVER push back: 11 m from the spot, throttle from 10%', 30).type, 'hover');
  applyLine(s, 'HOVER d11 to 30 back thr 10% go', 40);
  assert.match(fishText({ t: 0 }, s), /11 m from the spot · pushing back, stern first/);
  applyLine(s, 'HOVER d12 to 30 stopped thr 0% wait', 50);
  assert.match(fishText({ t: 0 }, s), /your lever is off, so no pushes/);
  assert.equal(applyLine(s, 'HOVER on the spot: motor stopped', 60).type, 'hover', 'not a new hover');
  assert.equal(applyLine(s, 'HOVER off: pause button (the motor stays stopped until your lever goes to off)', 70).type, 'hover-off');
  assert.equal(s.hover.on, false);
});

test('Back to trolling after hover: the hold again where it held one, the route, the speed', () => {
  const hov = (mode) => { const s = newStatus(); s.mode = mode; s.hover = { on: true }; return s; };
  const holdingFish = { was: { mode: 'holding', cruise: true, setMph: 2.0 } };
  assert.deepEqual(fishBack(holdingFish, { s: hov('off') }), ['H', 'Us2.0;'], 'hover pushes hold only while they push');
  assert.deepEqual(fishBack(holdingFish, { s: hov('holding') }), ['H', 'Us2.0;']);
  const s = newStatus(); s.mode = 'holding';
  assert.deepEqual(fishBack(holdingFish, { s }), ['Us2.0;'], 'no hover: the hold went on');
  assert.deepEqual(fishBack({ was: { mode: 'following', cruise: true, setMph: 2.2 } }, { s: hov('off') }), ['G', 'Us2.2;']);
  assert.deepEqual(fishBack({ was: { mode: 'off', cruise: false, setMph: null } }, { s: hov('off') }), ['S', 'Uo;']);
});

test('hover in the panel: Hover here in fish mode, Y to the box, its holds not said twice; the ramp check leaves it be', () => {
  const src = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
  assert.match(src, /data-ap="hover" \$\{bigBtn\}>Hover here</);
  assert.match(src, /else if \(what === 'hover'\) hoverPress\(\);/);
  assert.match(src, /await send\(HOVER_CMD\)/);
  assert.match(src, /it needs the 12\/19 update/);
  assert.match(src, /if \(!\/\^HOLD off: hover\/\.test\(ev\.text\)\)/);
  assert.equal(HOVER_CMD, 'Y');
  // The box's firmware is beside the repo on his PC, not in it: checked where it is there.
  const fwUrl = new URL('../../Autopilot/firmware/trollmap_box/trollmap_box.ino', import.meta.url);
  if (existsSync(fwUrl)) {
    const fw = readFileSync(fwUrl, 'utf8');
    assert.match(fw, /case 'Y': hoverStart\(\); break;/);
    assert.match(fw, /"HOVER d%d to %d %s thr %d%% %s"/, 'the line the panel reads');
  }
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
