// The app joins the ECHOMAP's Wi-Fi itself (app 1.6).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 12/18: ActiveCaptain never put the phone on Garmin-2375. It makes a private link of its own (his Wi-Fi settings still
// showed Ryans_House connected), and when he joined Garmin-2375 in the settings, as the app up to 1.5 needed, it said
// "Connection Issue". Ryan: "Active captain doesn't actually have you connect it using the settings you have to connecti
// it in the ac app", then "I'm bringing a problem that I want fixed". From 1.6 the app asks Android for the network the
// same way, with the name and password typed once in a dialog of its own.
//
// What these hold:
//   1. an app before 1.6 reads as before: the old waiting words, no Wi-Fi button;
//   2. 1.6: the line says what it needs, and the Wi-Fi button shows only while it is needed (nothing typed, never
//      joined, refused), never while depth is coming in;
//   3. the 'wifi' events update it; the button opens the app's own dialog (the password never comes through the page);
//   4. the panel has the button and its handler.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  onEchomapEvent, echomapState, echomapLine, echomapWantsWifi, askEchomapWifi, startEchomapDepth,
  _resetEchomapForTest, ECHO_STALE_MS,
} from '../js/modules/echomap-depth.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function app(status, withWifi = true) {
  const calls = [];
  const N = { echomapStatus: () => JSON.stringify(status), echomapEnable: () => {} };
  if (withWifi) N.echomapWifi = () => calls.push('wifi');
  return { w: { TrollMapNative: N }, calls };
}
const wifi = (o) => ({ type: 'echomap', kind: 'wifi', canAsk: true, ...o });

describe('the app joins the ECHOMAP Wi-Fi itself (1.6)', () => {
  it('1. an app before 1.6 reads as before', () => {
    _resetEchomapForTest();
    const { w } = app({ enabled: true, state: 'looking', why: '' }, false);
    startEchomapDepth(w, null);
    const s = echomapState();
    assert.equal(s.wifi, null);
    assert.equal(echomapLine(s), 'waiting: the phone on its Wi-Fi (Garmin-…)');
    assert.equal(echomapWantsWifi(s), false);
    assert.equal(askEchomapWifi(w), false, 'no dialog in an app that has none');
  });

  it('2. what the line says, and when the Wi-Fi button shows', () => {
    _resetEchomapForTest();
    const { w } = app({ enabled: true, state: 'looking', why: '', ssid: '', wifiSet: false, joined: false, wifiBad: false, wifiNote: '', canAsk: true });
    startEchomapDepth(w, null);
    let s = echomapState();
    assert.equal(echomapLine(s), 'tap Wi-Fi to give the app its Wi-Fi password');
    assert.equal(echomapWantsWifi(s), true);

    onEchomapEvent(wifi({ ssid: 'Garmin-2375', wifiSet: true, joined: false, wifiNote: 'asking Android for Garmin-2375' }), () => {});
    s = echomapState();
    assert.equal(echomapLine(s), 'asking Android for Garmin-2375…');
    assert.equal(echomapWantsWifi(s), true, 'until it has joined once, he can try again');

    onEchomapEvent(wifi({ ssid: 'Garmin-2375', wifiSet: true, joined: false, wifiNote: 'Garmin-2375 not found: is the ECHOMAP on?' }), () => {});
    assert.equal(echomapLine(echomapState()), 'Garmin-2375 not found: is the ECHOMAP on?: tap Wi-Fi to try again');

    onEchomapEvent(wifi({ ssid: 'Garmin-2375', wifiSet: true, joined: false, wifiBad: true, wifiNote: 'Garmin-2375 refused the password' }), () => {});
    s = echomapState();
    assert.equal(echomapLine(s), 'Garmin-2375 refused the password: tap Wi-Fi');
    assert.equal(echomapWantsWifi(s), true);

    // joined once: from then on it joins by itself, and the button goes away
    onEchomapEvent(wifi({ ssid: 'Garmin-2375', wifiSet: true, joined: true, wifiBad: false, wifiNote: '' }), () => {});
    s = echomapState();
    assert.equal(echomapLine(s), 'waiting for Garmin-2375');
    assert.equal(echomapWantsWifi(s), false);

    // depth coming in: the depth, never the button, even if the password were later refused
    const now = 1797000000000;
    onEchomapEvent({ type: 'echomap', kind: 'reading', t: now, depthM: 3.78, tempC: 15.5 }, () => {});
    onEchomapEvent(wifi({ ssid: 'Garmin-2375', wifiSet: true, joined: true, wifiBad: true }), () => {});
    s = echomapState();
    assert.equal(echomapLine(s, now + 500), 'depth 12.4 ft · water 59.9°F');
    assert.equal(echomapWantsWifi(s, now + 500), false);
    assert.equal(echomapWantsWifi(s, now + ECHO_STALE_MS + 1), true, 'stale, and refused: the button again');

    // Off: no button
    assert.equal(echomapWantsWifi({ ...s, enabled: false }, now + ECHO_STALE_MS + 1), false);
  });

  it('3. the button opens the app\'s own dialog', () => {
    _resetEchomapForTest();
    const { w, calls } = app({ enabled: true, state: 'looking', wifiSet: false, canAsk: true });
    startEchomapDepth(w, null);
    assert.equal(askEchomapWifi(w), true);
    assert.deepEqual(calls, ['wifi']);
    assert.equal(askEchomapWifi({}), false, 'in Chrome there is no app');
  });

  it('4. the panel has the button and its handler; the page never sees the password', () => {
    const panel = read('js/modules/autopilot-panel.js');
    assert.match(panel, /\(echomapWantsWifi\(ec\) \? '<button class="ap-small" data-ap="echo-wifi">Wi-Fi<\/button>' : ''\)/);
    assert.match(panel, /else if \(what === 'echo-wifi'\) askEchomapWifi\(\);/);
    const mod = read('js/modules/echomap-depth.js');
    assert.doesNotMatch(mod, /pass(word|phrase)?\s*[:=]/i, 'no password field anywhere in the page');
    assert.match(mod, /N\.echomapWifi\(\);/);
  });
});
