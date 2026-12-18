// The ECHOMAP's depth reaches the page.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/14: "depth along with accurate location data also helps lockdown where I caught the fish", and "the goal
// should be that I wouldn't need to upload a gpx anymore". On 12/17 the laptop read his ECHOMAP's depth over its own
// Wi-Fi in the garage (760 raw = 2.5 ft on his screen, so millimetres; 18.0 C = 64.4 F on his screen); then "ok press
// on with the app while i am away". The app (1.4, EchomapLink.java) sends the page one reading a second.
//
// What these hold:
//   1. a reading becomes one ECHO line in the day's log, in feet and Fahrenheit, with the ECHOMAP's position, at the
//      reading's own time; a reading with nothing in it writes nothing;
//   2. the panel's words for each state, and for a reading gone stale;
//   3. in Chrome nothing starts; in the app the page reads where the link is, listens, and the switch reaches the app;
//   4. the shim hands the app's 'echomap' events to the page, the panel has its line and buttons, and main.js starts it;
//   5. (app 1.5) the picture's minute summary is one ECHO picture line in the log and " · picture 8.4/s" on the panel.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  echoLogLine, onEchomapEvent, echomapState, echomapLine, echomapWarn, startEchomapDepth, setEchomapEnabled,
  _resetEchomapForTest, ECHO_STALE_MS, echoPictureLine, PICTURE_STALE_MS,
} from '../js/modules/echomap-depth.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function appWindow(status = { enabled: true, state: 'looking', why: 'listening' }) {
  const calls = [];
  const N = {
    echomapStatus: () => JSON.stringify(status),
    echomapEnable: (on) => calls.push(['enable', on]),
  };
  return { w: { TrollMapNative: N }, calls };
}
function fakeDoc() {
  const h = {};
  return { h, addEventListener: (t, f) => { (h[t] = h[t] || []).push(f); } };
}

describe('the ECHOMAP depth in the page (app 1.4)', () => {
  it('the picture (1.5): its minute summary is one log line, and the panel says it is coming in', () => {
    _resetEchomapForTest();
    const { w } = appWindow({ enabled: true, state: 'on', why: '' });
    startEchomapDepth(w, null);
    const kept = [];
    const keep = (line, dir, t) => kept.push({ line, dir, t });
    const now = 1797000000000;
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: now, depthM: 3.78, tempC: 15.5 }, keep);
    assert.equal(echomapLine(echomapState(), now + 500), 'depth 12.4 ft · water 59.9°F', 'no picture yet: as before');
    onEchomapEvent({ type: 'echomap', kind: 'picture', t: now + 600, channels: 4, perSecond: 8.44, missed: 0, mb: 12.3, file: 'echomap_cols_20261219_160512.bin', note: '' }, keep);
    assert.equal(kept[1].line, 'ECHO picture 4 channels 8.4/s each, 0 missed, 12.3 MB in echomap_cols_20261219_160512.bin');
    assert.equal(kept[1].dir, 'in');
    assert.equal(echomapLine(echomapState(), now + 700), 'depth 12.4 ft · water 59.9°F · picture 8.4/s');
    // the summary stops coming: the panel stops claiming it
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: now + PICTURE_STALE_MS + 1000, depthM: 3.78, tempC: 15.5 }, keep);
    assert.equal(echomapLine(echomapState(), now + PICTURE_STALE_MS + 1500), 'depth 12.4 ft · water 59.9°F');
    // nothing on its screen yet, or the phone filling up: said as it is
    assert.equal(echoPictureLine({ channels: 0, note: 'no sonar channel shown on its screen yet' }), 'ECHO picture: no sonar channel shown on its screen yet');
    assert.equal(echoPictureLine({ channels: 4, perSecond: 8, missed: 3, mb: 900.5, file: 'x.bin', note: 'phone storage under 1.5 GB: recording stopped' }),
      'ECHO picture 4 channels 8.0/s each, 3 missed, 900.5 MB in x.bin; phone storage under 1.5 GB: recording stopped');
    assert.equal(echoPictureLine(null), null);
  });


  it('a reading is one ECHO line in the log: feet, Fahrenheit, the ECHOMAP position, at its own time', () => {
    _resetEchomapForTest();
    const kept = [];
    const keep = (line, dir, t) => kept.push({ line, dir, t });
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: 1797000000000, depthM: 0.760, tempC: 18.0, lat: 33.919495, lon: -80.423531 }, keep);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].line, 'ECHO depth 2.5 ft temp 64.4 F at 33.919495,-80.423531');
    assert.equal(kept[0].dir, 'in');
    assert.equal(kept[0].t, 1797000000000);
    // no depth this second (lost the bottom): temperature only; no position: none written
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: 1797000001000, tempC: 18.0 }, keep);
    assert.equal(kept[1].line, 'ECHO temp 64.4 F');
    // nothing at all: nothing written
    assert.equal(echoLogLine({ lat: 1, lon: 2 }), null);
    onEchomapEvent({ type: 'other' }, keep);
    assert.equal(kept.length, 2);
  });

  it('the panel says what it is doing, and when the readings stop', () => {
    _resetEchomapForTest();
    const { w } = appWindow();
    startEchomapDepth(w, null);
    const now = 1797000000000;
    assert.match(echomapLine(echomapState(), now), /waiting: the phone on its Wi-Fi/);
    assert.equal(echomapWarn(echomapState(), now), false, 'waiting for its Wi-Fi is not a warning');
    onEchomapEvent({ type: 'echomap', kind: 'state', state: 'connecting', why: 'connecting to its sonar' }, () => {});
    assert.equal(echomapLine(echomapState(), now), 'connecting…');
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: now, depthM: 3.78, tempC: 15.5 }, () => {});
    assert.equal(echomapLine(echomapState(), now + 500), 'depth 12.4 ft · water 59.9°F');
    assert.equal(echomapWarn(echomapState(), now + 500), false);
    assert.match(echomapLine(echomapState(), now + ECHO_STALE_MS + 1000), /no reading for under a minute/);
    assert.equal(echomapWarn(echomapState(), now + ECHO_STALE_MS + 1000), true, 'on, but nothing coming in: a warning');
    onEchomapEvent({ type: 'echomap', kind: 'state', state: 'lost', why: 'the ECHOMAP has been quiet for 20 s' }, () => {});
    assert.equal(echomapLine(echomapState(), now + 60000), 'the ECHOMAP has been quiet for 20 s');
    // a temperature with no depth for a while: says so, not an old depth
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: now + 30000, tempC: 15.5 }, () => {});
    assert.match(echomapLine(echomapState(), now + 30500), /^no depth/);
  });

  it('in Chrome nothing starts; in the app it reads the link and listens; the switch reaches the app', () => {
    _resetEchomapForTest();
    assert.equal(startEchomapDepth({}, fakeDoc()), false, 'no TrollMapNative: nothing');
    assert.equal(echomapState().here, false);
    assert.equal(echomapLine(), '');
    _resetEchomapForTest();
    const { w, calls } = appWindow({ enabled: true, state: 'on', why: 'depth and water temperature coming in' });
    const doc = fakeDoc();
    assert.equal(startEchomapDepth(w, doc), true);
    assert.equal(startEchomapDepth(w, doc), false, 'once');
    assert.equal(echomapState().here, true);
    assert.equal(echomapState().enabled, true);
    assert.equal(doc.h['trollmap-echomap'].length, 1, 'listens for the shim\'s events');
    doc.h['trollmap-echomap'][0]({ detail: { type: 'echomap', kind: 'state', state: 'lost', why: 'x' } });
    assert.equal(echomapState().state, 'lost');
    assert.equal(setEchomapEnabled(false, w), true);
    assert.deepEqual(calls, [['enable', false]]);
    assert.equal(echomapLine(), 'depth off');
    assert.equal(setEchomapEnabled(true, w), true);
    assert.deepEqual(calls[1], ['enable', true]);
    assert.equal(setEchomapEnabled(true, {}), false, 'no app: no switch');
  });

  it('the shim passes the app\'s echomap events to the page', () => {
    const SHIM = read('js/native-shim.js');
    const seen = [];
    class CE { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }
    const window = { TrollMapNative: { pageReady() {} } };
    const ctx = { window, navigator: {}, document: { dispatchEvent: (e) => seen.push(e) }, CustomEvent: CE,
      Event: class { constructor(t) { this.type = t; } }, HTMLAnchorElement: class {}, setTimeout, console, Promise, JSON,
      Object, Array, Uint8Array, DataView, ArrayBuffer, Error, String, btoa: (s) => s, atob: (s) => s, fetch: async () => ({}) };
    window.navigator = ctx.navigator;
    vm.createContext(ctx);
    vm.runInContext(SHIM, ctx);
    window.__tmNative.event(JSON.stringify({ type: 'echomap', kind: 'reading', depthM: 1.5 }));
    const ev = seen.find((e) => e.type === 'trollmap-echomap');
    assert.ok(ev, 'dispatched');
    assert.equal(ev.detail.depthM, 1.5);
    // replayed many at once after the page was away
    seen.length = 0;
    window.__tmNative.events(JSON.stringify([JSON.stringify({ type: 'echomap', kind: 'reading', depthM: 2 }), JSON.stringify({ type: 'echomap', kind: 'reading', depthM: 3 })]));
    assert.equal(seen.filter((e) => e.type === 'trollmap-echomap').length, 2);
  });

  it('the panel has the line and its buttons, and main.js starts it', () => {
    const P = read('js/modules/autopilot-panel.js');
    assert.match(P, /from '\.\/echomap-depth\.js'/);
    assert.match(P, /const PARTS = \[[^\]]*'batt', 'echo'/);
    assert.match(P, /what === 'echo-on'\) setEchomapEnabled\(true\)/);
    assert.match(P, /what === 'echo-off'\) setEchomapEnabled\(false\)/);
    assert.match(P, /addEventListener\('trollmap-echomap-state', render\)/);
    const M = read('js/main.js');
    assert.match(M, /import \{ startEchomapDepth \} from '\.\/modules\/echomap-depth\.js'/);
    assert.match(M, /\nstartEchomapDepth\(\);/);
  });
});
