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
//   4. the firmware holds the distance covered (when it is on this computer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { newStatus, applyLine, holdingText } from '../js/utils/autopilot-status.js';
import { onEchomapEvent, echomapMph, echomapState, _resetEchomapForTest } from '../js/modules/echomap-depth.js';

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

test('4. the box holds the distance covered (12/21w), when the firmware is on this computer', () => {
  const fwUrl = new URL('../../Autopilot/firmware/trollmap_box/trollmap_box.ino', import.meta.url);
  if (!existsSync(fwUrl)) return;
  const fw = readFileSync(fwUrl, 'utf8');
  assert.match(fw, /const float CRUISE_TRACK_S = 8\.0f;/);
  assert.match(fw, /float trk = trackMph\(CRUISE_TRACK_S\);\n    if \(trk >= 0\) cruiseMph = trk;/);
  assert.match(fw, /" moved %\.2f"/, 'the line the panel reads');
  assert.match(fw, /trackTick\(\);  \/\/ 12\/21w/);
});
