// The Android app has what a web view lacks.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-11-30: "is there anyway either by changing how the app on the phone is designed or some other craziness
// to get it to be able to do notifications if the app is not open", then "the android app makes the most sense", and
// "i would prefer to just have 1 thing that needs to be on my phone for this... weather is the biggest... lake wind
// advisories, strong storms, wind advisory, things like that". The app (F:\TrollMapPipeline\TrollMapAndroid) is the
// same site in a web view with the Bluetooth links in a foreground service; js/native-shim.js gives the page Web
// Bluetooth, saving and the wake lock over the app's `TrollMapNative` object.
//
// What these hold:
//   1. in Chrome (no TrollMapNative) the shim does nothing at all;
//   2. inside the app, the steering box's calls go through the app in order -- pick, connect, service, characteristic,
//      notifications, a line coming back, a write -- and a 16-bit UUID is spelled out the way Android names it;
//   3. a dropped link and the app going off the screen reach the page;
//   4. the panel sends its cards to the phone only while off the screen, and the boat's place to the weather watch;
//   5. the Worker lists the trip watches to the app, behind the token, and only those not yet over.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { handleAlerts } from '../Worker/alerts.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SHIM = read('js/native-shim.js');

function page(native) {
  const calls = [];
  class A { click() { calls.push(['anchor-click']); } hasAttribute() { return false; } getAttribute() { return null; } }
  const window = { TrollMapNative: native };
  const ctx = { window, navigator: {}, HTMLAnchorElement: A, document: { dispatchEvent() {} }, Event: class { constructor(t) { this.type = t; } },
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (b) => Buffer.from(b, 'base64').toString('binary'),
    setTimeout, console, Promise, JSON, Object, Array, Uint8Array, DataView, ArrayBuffer, Error, String, fetch: async () => ({}) };
  ctx.window.navigator = ctx.navigator;
  vm.createContext(ctx);
  vm.runInContext(SHIM, ctx);
  return { ctx, window, calls };
}

describe('the Android app has what a web view lacks', () => {
  it('does nothing in Chrome', () => {
    const { ctx, window } = page(undefined);
    assert.equal(ctx.navigator.bluetooth, undefined);
    assert.equal(window.__tmNative, undefined);
  });

  it("carries the steering box's calls through the app, in order", async () => {
    const log = [];
    let hub;
    const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e', RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
    const native = {
      pageReady() { log.push('pageReady'); },
      bleRequestDevice(id, opts) { log.push(['pick', JSON.parse(opts)]); setTimeout(() => hub.resolve(id, JSON.stringify({ id: 'AA:BB', name: 'TrollMap Autopilot' }))); },
      bleConnect(id, dev) { log.push(['connect', dev]); setTimeout(() => hub.resolve(id, JSON.stringify({ services: [{ uuid: NUS, characteristics: [
        { uuid: TX, notify: true }, { uuid: RX, write: true, writeNoResponse: true }] }] }))); },
      bleStartNotifications(id, dev, s, c) { log.push(['notify', s, c]); setTimeout(() => hub.resolve(id, '')); },
      bleWrite(id, dev, s, c, b64, withResp) { log.push(['write', c, Buffer.from(b64, 'base64').toString(), withResp]); setTimeout(() => hub.resolve(id, '')); },
      bleDisconnect(dev) { log.push(['disconnect', dev]); },
    };
    const { ctx, window } = page(native);
    hub = window.__tmNative;
    assert.deepEqual(log, ['pageReady']);
    const dev = await ctx.navigator.bluetooth.requestDevice({ filters: [{ services: [NUS] }, { name: 'TrollMap Autopilot' }], optionalServices: [NUS] });
    assert.equal(dev.name, 'TrollMap Autopilot');
    const server = await dev.gatt.connect();
    assert.equal(server.connected, true);
    const svc = await server.getPrimaryService(NUS);
    const tx = await svc.getCharacteristic(TX);
    const rx = await svc.getCharacteristic(RX);
    const got = [];
    tx.addEventListener('characteristicvaluechanged', (ev) => got.push(Buffer.from(ev.target.value.buffer).toString()));
    await tx.startNotifications();
    hub.event(JSON.stringify({ type: 'notify', device: 'AA:BB', service: NUS, characteristic: TX, value: Buffer.from('@123 HOLD 214\n').toString('base64') }));
    assert.deepEqual(got, ['@123 HOLD 214\n']);
    await rx.writeValueWithResponse(new TextEncoder().encode('H'));
    assert.deepEqual(log.at(-1), ['write', RX, 'H', true]);
    let dropped = 0;
    dev.addEventListener('gattserverdisconnected', () => { dropped += 1; });
    hub.event({ type: 'disconnected', device: 'AA:BB' });
    assert.equal(dropped, 1);
    assert.equal(dev.gatt.connected, false);
    hub.event({ type: 'foreground', on: false });
    assert.equal(hub.foreground, false);
  });

  it("spells a 16-bit UUID out the way Android names it, for the battery's FF00 service", async () => {
    let asked;
    const native = { pageReady() {}, bleRequestDevice(id, opts) { asked = JSON.parse(opts); } };
    const { ctx } = page(native);
    ctx.navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [0xff00, 'FF01'] });
    assert.deepEqual(asked.optionalServices, ['0000ff00-0000-1000-8000-00805f9b34fb', '0000ff01-0000-1000-8000-00805f9b34fb']);
    assert.equal(asked.acceptAllDevices, true);
  });

  it('the panel tells the app only while off the screen, and the page gives it the Worker for the weather', () => {
    const panel = read('js/modules/autopilot-panel.js');
    assert.match(panel, /if \(!n \|\| n\.foreground \|\| !card\) return;/);
    assert.match(panel, /function popNow\(card, \{ first = false \} = \{\}\) \{\n  notifyOffScreen\(card\);/);
    assert.match(panel, /N\.setBoatPosition\(S\.status\.lat, S\.status\.lon\)/);
    assert.match(read('js/utils/native-app.js'), /setWatchConfig\(JSON\.stringify\(\{ worker: CF_WORKER_URL, token: SYNC_TOKEN \}\)\)/);
    assert.match(read('js/main.js'), /tellNativeApp\(\);/);
    const html = read('index.html');
    assert.ok(html.indexOf('js/native-shim.js') < html.indexOf('js/main.js'), 'the shim loads before the modules');
  });

  it('lists the trip watches to the app behind the token, only those not yet over', async () => {
    const now = Date.now();
    const store = new Map([
      ['watch:a', JSON.stringify({ lat: 34.38, lon: -80.73, until: new Date(now + 3600e3).toISOString(), from: null, water: 'Lake Wateree' })],
      ['watch:b', JSON.stringify({ lat: 33.5, lon: -80.4, until: new Date(now - 60e3).toISOString(), water: 'Lake Marion' })],
    ]);
    const env = { SYNC_TOKEN: 'trollmap2026', KV: { async get(k) { return store.get(k) ?? null; },
      async list({ prefix }) { return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; } } };
    const u = new URL('https://w/alerts/watches');
    const no = await handleAlerts(new Request(u, { method: 'GET' }), env, u);
    assert.equal(no.status, 401);
    const yes = await handleAlerts(new Request(u, { method: 'GET', headers: { 'X-Sync-Token': 'trollmap2026' } }), env, u);
    const j = await yes.json();
    assert.deepEqual(j.watches.map((w) => w.water), ['Lake Wateree']);
  });
});
