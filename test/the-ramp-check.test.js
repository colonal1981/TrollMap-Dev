// Personal use only, not for distribution or resale; not for navigation.
//
// THE RAMP CHECK (12/19). Ryan, 12/18 at Second Mill: "both of these problems with the gps and compass and even the
// steering pin could have been caught at the ramp with a popup or something that says no gps do not launch or something
// same with the pin when the boat didn't turn according to the position it should have thrown an error." His word 12/19:
// "The launch check can be done". The check reads the lines the box already sends; each problem is a card once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newStatus, applyLine, bowTrue } from '../js/utils/autopilot-status.js';
import {
  newLaunchCheck, feedEcho, feedBox, echoMph, launchItems, newProblems, launchLine, turnedDeg,
  COMPASS_GONE_MS, GPS_FIX_WAIT_MS, FREEZE_MS, STEER_STUCK_MS,
} from '../js/utils/launch-check.js';

const item = (items, id) => items.find((i) => i.id === id);
// The box's lines as the panel feeds them: each line, then the check.
function line(lc, s, text, t) {
  applyLine(s, text, t);
  feedBox(lc, s, bowTrue(s.headingBox), t);
}
// The ECHOMAP moving north at `mph` from t0 to t1, one position a second.
function echoNorth(lc, t0, t1, mph, lat0 = 34.3) {
  const mps = mph / 2.23694;
  for (let t = t0; t <= t1; t += 1000) feedEcho(lc, t, lat0 + ((t - t0) / 1000) * mps / 111320, -80.7);
}

test('the box reads what the check needs: HDG time, the hold error, the pot, SENSORS, POT FAULT', () => {
  const s = newStatus();
  applyLine(s, 'HDG 213 47uT r0 q0 GPS s9 2.1mph c128 h0.9 33.91829,-80.38016', 1000);
  assert.equal(s.hdgAt, 1000);
  applyLine(s, 'HDG --- 0uT r1 q0 GPS nofix s3', 2000);
  assert.equal(s.hdgAt, 2000);
  assert.equal(s.headingBox, null);
  applyLine(s, 'HOLD 214 h190 e-24 r+0 m+15 g1.0', 3000);
  assert.equal(s.errDeg, -24);
  applyLine(s, '1650mV IS12 S50', 4000);
  assert.equal(s.potAt, 4000);
  assert.equal(applyLine(s, 'SENSORS compass not found, GPS found', 5000), null, 'read, not said');
  assert.deepEqual(s.sensors, { compass: false, gps: 'found', at: 5000 });
  applyLine(s, 'SENSORS compass found at 0x4B, GPS found', 5100);
  assert.equal(s.sensors.compass, true);
  assert.equal(applyLine(s, 'POT FAULT 0mV', 6000).type, 'fault');
  assert.equal(s.potFault, 6000);
});

test('at the ramp on a good day: compass, GPS and sensor ok; the rest waits for the water', () => {
  const lc = newLaunchCheck(0), s = newStatus();
  let l = launchLine(launchItems(lc, s, 0));
  assert.equal(l.cls, 'warn');
  assert.match(l.text, /starting; waiting on compass, gps, steering sensor/);
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', 1000);
  line(lc, s, '1650mV IS12 S50', 1200);
  const items = launchItems(lc, s, 1500);
  assert.equal(item(items, 'compass').state, 'ok');
  assert.equal(item(items, 'gps').state, 'ok');
  assert.equal(item(items, 'sensor').state, 'ok');
  assert.equal(item(items, 'freeze').state, 'wait', 'not moving yet');
  assert.equal(item(items, 'turning').state, 'wait');
  assert.deepEqual(newProblems(lc, items), []);
  l = launchLine(items);
  assert.equal(l.cls, '');
  assert.equal(l.text, "Ramp check: compass, gps, steering sensor ok; gps speed and steering turns the boat checked once you're moving");
});

test('12/18: the compass gone is a card once, with the long unplug as the fix, and again only after it came back', () => {
  const lc = newLaunchCheck(0), s = newStatus();
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', 1000);
  for (let t = 2000; t <= 2000 + COMPASS_GONE_MS - 1000; t += 1000) line(lc, s, 'HDG --- 0uT r1 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', t);
  assert.equal(item(launchItems(lc, s, 2000 + COMPASS_GONE_MS - 1000), 'compass').state, 'wait', 'a blink is not a problem');
  line(lc, s, 'HDG --- 0uT r1 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', 2000 + COMPASS_GONE_MS);
  const items = launchItems(lc, s, 2000 + COMPASS_GONE_MS);
  const c = item(items, 'compass');
  assert.equal(c.state, 'bad');
  assert.match(c.text, /SAE plug for 15 seconds/);
  assert.deepEqual(newProblems(lc, items).map((p) => p.id), ['compass']);
  assert.deepEqual(newProblems(lc, launchItems(lc, s, 2000 + COMPASS_GONE_MS + 2000)), [], 'one card, not one every 2 s');
  assert.equal(launchLine(items).cls, 'bad');
  assert.match(launchLine(items).text, /compass -- see the card/);
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', 20000);
  assert.deepEqual(newProblems(lc, launchItems(lc, s, 20000)), []);
  for (let t = 21000; t <= 21000 + COMPASS_GONE_MS; t += 1000) line(lc, s, 'HDG --- 0uT r1 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', t);
  assert.deepEqual(newProblems(lc, launchItems(lc, s, 21000 + COMPASS_GONE_MS)).map((p) => p.id), ['compass'], 'gone again: a new card');
});

test('the box saying at power-up that it found no compass is a problem straight away', () => {
  const lc = newLaunchCheck(0), s = newStatus();
  line(lc, s, 'SENSORS compass not found, GPS found', 500);
  assert.equal(item(launchItems(lc, s, 600), 'compass').state, 'bad');
});

test('no GPS fix is a wait for a cold start and a problem after it', () => {
  const lc = newLaunchCheck(0), s = newStatus();
  line(lc, s, 'HDG 213 47uT r0 q0 GPS nofix s3', 1000);
  assert.equal(item(launchItems(lc, s, GPS_FIX_WAIT_MS - 1), 'gps').state, 'wait');
  const g = item(launchItems(lc, s, GPS_FIX_WAIT_MS), 'gps');
  assert.equal(g.state, 'bad');
  assert.match(g.text, /no fix/);
});

test('a POT FAULT is the steering sensor card, naming the yellow wire', () => {
  const lc = newLaunchCheck(0), s = newStatus();
  line(lc, s, '1650mV IS12 S50', 1000);
  line(lc, s, 'POT FAULT 0mV', 2000);
  const p = item(launchItems(lc, s, 2500), 'sensor');
  assert.equal(p.state, 'bad');
  assert.match(p.text, /yellow wire/);
});

test("12/18: the box's GPS at 0.0 while the ECHOMAP has the boat moving is a card after 15 s", () => {
  const lc = newLaunchCheck(0), s = newStatus();
  echoNorth(lc, 0, 40000, 2.0);
  assert.ok(Math.abs(echoMph(lc, 40000) - 2.0) < 0.05, 'the ECHOMAP speed from its positions');
  for (let t = 10000; t <= 10000 + FREEZE_MS - 1000; t += 1000) line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', t);
  assert.equal(item(launchItems(lc, s, 10000 + FREEZE_MS - 1000), 'freeze').state, 'wait');
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 0.0mph c128 h0.9 34.30000,-80.70000', 10000 + FREEZE_MS);
  const f = item(launchItems(lc, s, 10000 + FREEZE_MS), 'freeze');
  assert.equal(f.state, 'bad');
  assert.match(f.text, /stuck at 0 mph while the ECHOMAP has you at 2\.0 mph/);
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30100,-80.70000', 30000);
  assert.equal(item(launchItems(lc, s, 30000), 'freeze').state, 'ok', 'the two agree: ok');
});

test('12/18 with the pin out: the box steering hard and the bow not coming round is a card, and so is circling', () => {
  // Stuck: holding at 2 mph, 40 degrees off for 30 s, no closer.
  let lc = newLaunchCheck(0), s = newStatus();
  echoNorth(lc, 0, 60000, 2.0);
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30000,-80.70000', 1000);
  for (let t = 2000; t <= 2000 + STEER_STUCK_MS; t += 1000) line(lc, s, 'HOLD 253 h213 e+40 r+0 m+15 g1.0', t);
  const st = item(launchItems(lc, s, 2000 + STEER_STUCK_MS), 'turning');
  assert.equal(st.state, 'bad');
  assert.match(st.text, /release pin/);
  // A real turn coming round is not stuck.
  lc = newLaunchCheck(0); s = newStatus();
  echoNorth(lc, 0, 60000, 2.0);
  line(lc, s, 'HDG 213 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30000,-80.70000', 1000);
  for (let t = 2000, e = 60; t <= 2000 + STEER_STUCK_MS; t += 1000, e -= 2) line(lc, s, `HOLD 253 h${253 - e} e+${e} r+0 m+15 g1.0`, t);
  assert.notEqual(item(launchItems(lc, s, 2000 + STEER_STUCK_MS), 'turning').state, 'bad');
  // Circling: holding one heading while the bow goes all the way round in a minute.
  lc = newLaunchCheck(0); s = newStatus();
  echoNorth(lc, 0, 80000, 2.0);
  for (let i = 0; i <= 72; i++) {
    const h = (98 + i * 5) % 360;   // the bow round 360 degrees, 5 a second
    // the hold's error is the held heading less the bow, as the box writes it (this fixture had e+5 throughout, which
    // a boat going round never shows; since 1/1/27 a bow near its heading for 10 s is the first good turn)
    const e = ((((98 - h) + 180) % 360) + 360) % 360 - 180;
    line(lc, s, `HOLD 98 h${h} e${e >= 0 ? '+' : ''}${e} r+5 m+15 g1.0`, 1000 + i * 1000);
  }
  assert.ok(Math.abs(turnedDeg(lc)) >= 360);
  const ci = item(launchItems(lc, s, 73000), 'turning');
  assert.equal(ci.state, 'bad');
  assert.match(ci.text, /circles/);
});

test('a good hold at speed: steering ok, and the line says all good', () => {
  const lc = newLaunchCheck(0), s = newStatus();
  echoNorth(lc, 0, 30000, 2.0);
  line(lc, s, 'HDG 98 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30000,-80.70000', 15000);
  line(lc, s, '1650mV IS12 S50', 15100);
  // settled on its heading for the 10 s the first good turn takes (STEER_SETTLED_MS, 1/1/27)
  for (let t = 16000; t <= 26000; t += 1000) line(lc, s, 'HOLD 98 h97 e+1 r+0 m+2 g1.0', t);
  line(lc, s, '1650mV IS12 S50', 26100);
  const items = launchItems(lc, s, 26500);
  assert.equal(item(items, 'turning').state, 'ok');
  assert.equal(item(items, 'freeze').state, 'ok');
  assert.deepEqual(launchLine(items), { cls: 'ok', text: 'Ramp check: all good' });
});

test('1/1/27 on Wateree: once the bow has come round once, a far-end turn that lags is not a card', () => {
  // Ryan: "This popped up but it was turning fine", then "It's almost impossible for a pulled pin now... the pin has an R
  // clip in it now", and to watching only until the first good turn, "That sounds good". The turn at 15:31:45-15:32:18:
  // the held heading swung 3 degrees a second, the bow 2-2.5 with the motor at its cap, the gap 22 to 36 and back.
  const lc = newLaunchCheck(0), s = newStatus();
  echoNorth(lc, 0, 90000, 2.0);
  line(lc, s, 'HDG 98 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30000,-80.70000', 1000);
  for (let t = 2000; t <= 12000; t += 1000) line(lc, s, 'HOLD 98 h97 e+1 r+0 m+2 g1.0', t);   // the first good hold
  assert.equal(item(launchItems(lc, s, 12500), 'turning').state, 'ok');
  const gaps = [22, 25, 28, 31, 32, 35, 36, 34, 33, 31, 31, 30, 29, 28, 27, 26, 25, 24, 23, 23, 22, 22, 21, 21, 21, 21,
    21, 21, 21, 21, 21, 21, 21, 20, 20];
  gaps.forEach((e, i) => line(lc, s, `HOLD 107 h${107 + e} e-${e} r-3 m-15 g1.0`, 13000 + i * 1000));
  const it = item(launchItems(lc, s, 13000 + gaps.length * 1000), 'turning');
  assert.notEqual(it.state, 'bad');
  assert.deepEqual(newProblems(lc, launchItems(lc, s, 13000 + gaps.length * 1000)).filter((p) => p.id === 'turning'), []);
  // A bow near its heading for a moment is not yet the first good turn.
  const lc3 = newLaunchCheck(0), s3 = newStatus();
  echoNorth(lc3, 0, 30000, 2.0);
  line(lc3, s3, 'HDG 98 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30000,-80.70000', 1000);
  for (let t = 2000; t <= 6000; t += 1000) line(lc3, s3, 'HOLD 98 h97 e+1 r+0 m+2 g1.0', t);
  assert.equal(item(launchItems(lc3, s3, 6500), 'turning').state, 'wait');
  // The same lag with no good hold first is still the pin left out.
  const lc2 = newLaunchCheck(0), s2 = newStatus();
  echoNorth(lc2, 0, 90000, 2.0);
  line(lc2, s2, 'HDG 98 47uT r0 q0 GPS s9 2.0mph c0 h0.9 34.30000,-80.70000', 1000);
  gaps.forEach((e, i) => line(lc2, s2, `HOLD 107 h${107 + e} e-${e} r-3 m-15 g1.0`, 3000 + i * 1000));
  assert.equal(item(launchItems(lc2, s2, 3000 + gaps.length * 1000), 'turning').state, 'bad');
});

test('the panel: a card per problem (no sound), the line under Connect, fed by the box and the ECHOMAP', () => {
  const src = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
  assert.match(src, /from '\.\.\/utils\/launch-check\.js'/);
  assert.match(src, /popNow\(\{ kind: 'bad', id: `ramp-\$\{p\.id\}`/);
  assert.match(src, /put\('check', /);
  assert.match(src, /const PARTS = \['ask', 'conn', 'check'/);
  assert.match(src, /feedEcho\(S\.lc, ec\.t, ec\.lat, ec\.lon\)/);
  assert.match(src, /feedBox\(S\.lc, S\.status, bowTrue\(S\.status\.headingBox\), t\)/);
  assert.match(src, /setInterval\(\(\) => checkLaunch\(\), 2000\)/);
  const lc = readFileSync(new URL('../js/utils/launch-check.js', import.meta.url), 'utf8');
  assert.doesNotMatch(lc, /speechSynthesis|speak\(/, 'no voice: "Don\'t want the phone talking to me"');
});
