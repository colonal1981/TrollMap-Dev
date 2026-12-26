// Personal use only, not for distribution or resale; not for navigation.
//
// THE BOX HOLDS THE SPEED IT WENT, AND THE PANEL SHOWS THE ECHOMAP'S BESIDE IT.
//
// Ryan, 2026-12-21 on Moultrie: "Speed hold is gentler but it still struggles at staying at the set speed". His log
// (09:33-09:48, held at 1.8): by the GPS's speed it averaged 1.80; by the distance covered every 30 s, 1.70 (1.71 off the
// box's own fixes, 1.70 off the ECHOMAP's). Asked "would it be better to use the echomap speed?", the box's own distance
// covered with the ECHOMAP's shown beside it was put to him: "Sure".
//
// What these hold:
//   1. the box's line carries the speed it holds (" moved 1.71", box 12/21w), and a box before it still reads;
//   2. the panel's speed line shows it and the ECHOMAP's, and the GPS's speed only from a box before 12/21w;
//   3. the ECHOMAP's speed is its distance covered over 8 s, off his own readings of 12/21, and nothing with a gap;
//   4. the firmware holds the ECHOMAP's speed or its own (when it is on this computer);
//   5. (12/26) by the fixes' own times the ECHOMAP's speed has no jump in it, and only a box that says it takes it is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { newStatus, applyLine, holdingText } from '../js/utils/autopilot-status.js';
import { onEchomapEvent, echomapMph, echomapMphForBox, echomapState, _resetEchomapForTest } from '../js/modules/echomap-depth.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('1. the box\'s line carries the speed it holds, and a box before 12/21w still reads', () => {
  const s = newStatus();
  applyLine(s, 'CRUISE 1.8 gps 1.9 thr 40% go running moved 1.71');
  assert.equal(s.speed.movedMph, 1.71);
  assert.equal(s.speed.gpsMph, 1.9);
  assert.equal(s.speed.thrPct, 40);
  applyLine(s, 'CRUISE 1.8 gps 1.6 thr 36% go running');
  assert.equal(s.speed.movedMph, null, 'a box before it, or too few fixes');
  assert.equal(s.speed.motor, 'running');
});

test('2. the speed line: what it holds and the ECHOMAP beside it; the GPS only from an older box', () => {
  assert.equal(holdingText({ setMph: 1.8, movedMph: 1.71, gpsMph: 1.9, thrPct: 40 }, 1.7),
    'holding 1.8 mph · going 1.71 · ECHOMAP 1.70 · throttle 40%');
  assert.equal(holdingText({ setMph: 1.8, movedMph: 1.71, gpsMph: 1.9, thrPct: 40 }, null),
    'holding 1.8 mph · going 1.71 · throttle 40%');
  assert.equal(holdingText({ setMph: 1.8, movedMph: null, gpsMph: 1.6, thrPct: 36 }, null),
    'holding 1.8 mph · GPS 1.6 · throttle 36%', 'as before 12/21');
  const panel = read('../js/modules/autopilot-panel.js');
  assert.match(panel, /holdingText\(sp, echomapMph\(8\)\)/);
});

// His ECHOMAP, 12/21 09:40:00-09:40:29, one reading a second (the day's log), [lat, lon]; two repeat (09:40:22, :27).
const LOG = [
  [33.249131, -79.989097], [33.249124, -79.989098], [33.249118, -79.989100], [33.249112, -79.989102],
  [33.249106, -79.989103], [33.249099, -79.989104], [33.249094, -79.989104], [33.249087, -79.989106],
  [33.249082, -79.989107], [33.249075, -79.989108], [33.249069, -79.989109], [33.249063, -79.989111],
  [33.249057, -79.989112], [33.249050, -79.989113], [33.249045, -79.989114], [33.249038, -79.989115],
  [33.249025, -79.989116], [33.249019, -79.989117], [33.249013, -79.989117], [33.249006, -79.989116],
  [33.249000, -79.989117], [33.248993, -79.989116], [33.248993, -79.989116], [33.248980, -79.989117],
  [33.248973, -79.989117], [33.248967, -79.989117], [33.248960, -79.989118], [33.248960, -79.989118],
  [33.248948, -79.989118], [33.248942, -79.989119]];
const T0 = Date.UTC(2026, 11, 21, 14, 40, 0);

test('3. the ECHOMAP\'s speed is its distance covered over 8 s', () => {
  _resetEchomapForTest();
  const keep = () => {};
  LOG.forEach(([lat, lon], i) => onEchomapEvent({ type: 'echomap', kind: 'reading', t: T0 + i * 1000, depthM: 9.8, tempC: 11.5, lat, lon }, keep));
  const now = T0 + (LOG.length - 1) * 1000;
  const v = echomapMph(8, echomapState(), now);
  // the 29 s from end to end: 1.63 mph; the last 8 s of it about the same
  assert.ok(v > 1.45 && v < 1.8, `${v}`);
  assert.equal(echomapState().track.length, 20, 'only the last 20 kept');
  // stale: nothing for more than 10 s
  assert.equal(echomapMph(8, echomapState(), now + 11000), null);
  // a gap of more than 3 s inside the window: not a speed
  _resetEchomapForTest();
  LOG.forEach(([lat, lon], i) => { if (i < 24 || i > 26) onEchomapEvent({ type: 'echomap', kind: 'reading', t: T0 + i * 1000, lat, lon, depthM: 9.8 }, keep); });
  assert.equal(echomapMph(8, echomapState(), now), null);
  _resetEchomapForTest();
});

test('4. the box holds the speed it is told or works out, when the firmware is on this computer', () => {
  const fwUrl = new URL('../../Autopilot/firmware/trollmap_box/trollmap_box.ino', import.meta.url);
  if (!existsSync(fwUrl)) return;
  const fw = readFileSync(fwUrl, 'utf8');
  assert.match(fw, /const float CRUISE_TRACK_S = 8\.0f;/);
  // 12/26: it holds the ECHOMAP's speed, or its own put right by that distance (speedread.h)
  assert.match(fw, /float going = goingMph\(\);\n    if \(going >= 0\) cruiseMph = going;/);
  assert.match(fw, /speedRead\.add\(gps\.speed \* 1\.15078f, trackMph\(CRUISE_TRACK_S\)/);
  assert.match(fw, /case 'e': speedRead\.outside\(v, millis\(\)\); return;/);
  assert.match(fw, /ramp %s echo"/, 'how the panel knows it takes it');
  assert.match(fw, /" moved %\.2f"/, 'the line the panel reads');
  assert.match(fw, /trackTick\(\);  \/\/ 12\/21w/);
});

// 12/26, Moultrie: "Speed hold still seems to be off. If my car did this on cruise control I would sell it". The ECHOMAP's
// fixes come 0.95 s apart and the app hands the latest on every 1.00 s, so about every 19 s one is skipped. A boat at a
// steady 2.00 mph, as the app hands it on:
const steady = (withG, secs = 60) => {
  _resetEchomapForTest();
  const mps = 2.0 / 2.23694, seen = [];
  for (let i = 0; i < secs; i++) {
    const fix = Math.floor(i / 0.95), g = 518400 + fix * 0.95, lat = 33.24 + (fix * 0.95 * mps) / 111320;
    const t = T0 + i * 1000;
    onEchomapEvent({ type: 'echomap', kind: 'reading', t, depthM: 10, lat, lon: -79.99, ...(withG ? { gpsS: g } : {}) }, () => {});
    if (i > 12) seen.push([echomapMph(8, echomapState(), t), echomapMphForBox(echomapState(), t)]);
  }
  _resetEchomapForTest();
  return seen;
};

test('5. by the fixes\' own times it reads steady; without them it jumps, and is not sent to the box', () => {
  const by = steady(true), without = steady(false);
  for (const [shown, box] of by) {
    assert.ok(Math.abs(shown - 2) < 0.01, `${shown}`);
    assert.ok(Math.abs(box - 2) < 0.01, `${box}`);
  }
  const seen = without.map(([v]) => v);
  assert.ok(Math.max(...seen) - Math.min(...seen) > 0.2, 'an app before 1.10: the skipped fix reads as speed');
  assert.ok(without.every(([, box]) => box === null), 'so the box keeps its own');
});

test('5. a stale reading, a gap and the GPS week turning over are not a speed for the box', () => {
  _resetEchomapForTest();
  const mps = 2.0 / 2.23694;
  const at = (i, g, m) => onEchomapEvent({ type: 'echomap', kind: 'reading', t: T0 + i * 1000, depthM: 10, lat: 33.24 + m / 111320, lon: -79.99, gpsS: g }, () => {});
  for (let i = 0; i < 12; i++) at(i, 604790 + i, i * mps);              // to 604801: past the end of the week the unit starts at 0 again
  assert.ok(Math.abs(echomapMphForBox(echomapState(), T0 + 11000) - 2) < 0.01);
  assert.equal(echomapMphForBox(echomapState(), T0 + 14000), null, 'nothing new for 2.5 s');
  at(12, 2, 12 * mps);
  assert.equal(echomapMphForBox(echomapState(), T0 + 12000), null, 'the week turned over');
  for (let i = 13; i < 20; i++) at(i, i - 10, i * mps);
  assert.ok(Math.abs(echomapMphForBox(echomapState(), T0 + 19000) - 2) < 0.01, 'and carries on');
  // the same fix handed on twice is kept once
  const n = echomapState().track.length;
  at(20, 9, 19 * mps);
  assert.equal(echomapState().track.length, n);
  _resetEchomapForTest();
});

test('5. only a box that says "echo" is told, each fix once, while it holds a speed and no route is going in', () => {
  const s = newStatus();
  applyLine(s, 'TSET max 100 limit 50 half 50 k 23.0 rev 1.0 ramp --');
  assert.equal(s.takesEcho, false);
  applyLine(s, 'TSET max 100 limit 50 half 50 k 23.0 rev 1.0 ramp 204 echo');
  assert.equal(s.takesEcho, true);
  assert.equal(s.ramp.outDeg, 204, 'and the ramp still reads');
  applyLine(s, 'TSET max 100 limit 50 half 50 k 23.0 rev 1.0 ramp -- echo');
  assert.equal(s.ramp.outDeg, null);
  applyLine(s, 'CRUISE 2.0 gps 2.1 thr 47% go running moved 1.98 dist 2.40 own 2.11');
  assert.equal(s.speed.movedMph, 1.98);
  const panel = read('../js/modules/autopilot-panel.js');
  assert.match(panel, /if \(!S\.status\.takesEcho \|\| S\.linkState !== 'on' \|\| S\.sending \|\| !\(S\.status\.speed && S\.status\.speed\.cruise\)\) return;/);
  assert.match(panel, /if \(!nw \|\| nw\.t === S\.echoTold\) return;/);
  assert.match(panel, /link\(\)\.send\(`Ue\$\{mph\.toFixed\(2\)\};`\)/);
  assert.match(panel, /addEventListener\('trollmap-echomap-state', tellSpeed\)/);
});
