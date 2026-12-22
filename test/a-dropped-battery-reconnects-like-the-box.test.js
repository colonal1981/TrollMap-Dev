// A dropped battery reconnects by itself, as the box does.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22 at Wateree, the dock reading "Battery not paired" while the box had come back by itself after the
// drive: "Battery needs to reconnect like the box does." The box tries again every 4 s after a drop
// (autopilot-ble.js); the battery now does the same, with no chooser, until he presses Disconnect.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Timers run by hand: the reconnect waits 4 s, the poll every 3 s, and a test must not wait for either.
const T = { list: [], id: 0 };
const real = { setTimeout, clearTimeout, setInterval, clearInterval };
function fakeTimers() {
  globalThis.setTimeout = (fn, ms) => { const id = ++T.id; T.list.push({ id, fn, ms }); return id; };
  globalThis.clearTimeout = (id) => { T.list = T.list.filter((t) => t.id !== id); };
  globalThis.setInterval = () => ++T.id;
  globalThis.clearInterval = () => {};
}
function realTimers() { Object.assign(globalThis, real); }
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
async function fire(ms) {
  const due = T.list.filter((t) => t.ms === ms);
  T.list = T.list.filter((t) => t.ms !== ms);
  for (const t of due) t.fn();
  await settle();
}
const pending = (ms) => T.list.filter((t) => t.ms === ms).length;

function fakeBattery(name = 'SP21S001') {
  const on = {};
  const ch = (uuid) => ({ uuid, addEventListener() {}, removeEventListener() {}, startNotifications: async () => {},
                          writeValueWithoutResponse: async () => {} });
  const dev = {
    name, connects: 0, fail: 0,
    addEventListener(t, f) { (on[t] = on[t] || []).push(f); },
    removeEventListener(t, f) { on[t] = (on[t] || []).filter((x) => x !== f); },
    drop() { dev.gatt.connected = false; (on.gattserverdisconnected || []).slice().forEach((f) => f()); },
    gatt: {
      connected: false,
      async connect() {
        dev.connects += 1;
        if (dev.fail > 0) { dev.fail -= 1; throw new Error('Connection timed out'); }
        dev.gatt.connected = true;
        return dev.gatt;
      },
      disconnect() { dev.gatt.connected = false; },
      async getPrimaryService(u) {
        if (!/ff00/i.test(String(u))) throw new Error('no such service');
        return { getCharacteristic: async (c) => ch(c) };
      },
    },
  };
  return dev;
}

describe('a dropped battery reconnects like the box', () => {
  it('waits as long between tries as the box does', async () => {
    const { BATTERY_RECONNECT_MS } = await import('../js/modules/ble-motor.js');
    const box = read('js/modules/autopilot-ble.js');
    assert.equal(BATTERY_RECONNECT_MS, Number(/const RECONNECT_MS = (\d+);/.exec(box)[1]));
  });

  it('after a drop it tries the same battery again, with no chooser, until it is back', async () => {
    const dev = fakeBattery();
    let choosers = 0;
    Object.defineProperty(globalThis.navigator, 'bluetooth', {
      configurable: true,
      value: { requestDevice: async () => { choosers += 1; return dev; } },
    });
    const M = await import('../js/modules/ble-motor.js');
    fakeTimers();
    try {
      await M.pairBattery();
      await settle();
      assert.equal(M.batteryState().state, 'on');
      assert.equal(choosers, 1);

      // The drive to the lake: the link drops.
      dev.fail = 2;
      dev.drop();
      assert.equal(M.batteryState().state, 'lost');
      assert.equal(M.batteryLine(), 'link dropped, reconnecting by itself');
      assert.equal(pending(M.BATTERY_RECONNECT_MS), 1);

      // Two tries fail (out of reach), the third finds it.
      await fire(M.BATTERY_RECONNECT_MS);
      assert.equal(M.batteryState().state, 'lost');
      await fire(M.BATTERY_RECONNECT_MS);
      assert.equal(M.batteryState().state, 'lost');
      await fire(M.BATTERY_RECONNECT_MS);
      assert.equal(M.batteryState().state, 'on');
      assert.equal(dev.connects, 4);
      assert.equal(choosers, 1, 'never the chooser again');
      assert.equal(pending(M.BATTERY_RECONNECT_MS), 0);

      // Disconnect stops the tries: a drop after it is not chased.
      dev.drop();
      assert.equal(M.batteryState().state, 'lost');
      M.disconnectBattery();
      assert.equal(M.batteryState().state, 'off');
      assert.equal(pending(M.BATTERY_RECONNECT_MS), 0);
      await fire(M.BATTERY_RECONNECT_MS);
      assert.equal(dev.connects, 4);

      // A battery let go with Disconnect and then dropped says to pair it, as before.
      await M.pairBattery();
      await settle();
      M.disconnectBattery();
      dev.drop();
      assert.equal(M.batteryState().state, 'off');
    } finally {
      realTimers();
    }
  });

  it('the dock and More say it is reconnecting, and Connect does not open the chooser over it', () => {
    const panel = read('js/modules/autopilot-panel.js');
    assert.match(panel, /b\.state === 'lost' \? 'Battery reconnecting'/);
    assert.match(panel, /bOn \|\| b\.state === 'connecting' \|\| b\.state === 'lost'\s*\n\s*\? '<button class="ap-small" data-ap="batt-off">Disconnect<\/button>'/);
    assert.match(panel, /bs\.state !== 'connecting' && bs\.state !== 'lost'\) \{\s*\n\s*try \{ await pairBattery\(\); \}/);
  });
});
