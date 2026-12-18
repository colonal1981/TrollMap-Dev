/*
 * native-shim.js -- TrollMap inside its Android app: the few things a web page does that the app's web view does not.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-30, after a day on the water where a quarter of the box's lines reached the phone late because Android
 * pauses a web page off the screen: "is there anyway either by changing how the app on the phone is designed or some
 * other craziness to get it to be able to do notifications if the app is not open", then, on a native app: "the
 * android app makes the most sense", and "i would prefer to just have 1 thing that needs to be on my phone for this...
 * so building those alerts into the app somehow would be preferable... weather is the biggest".
 *
 * So the app (F:\TrollMapPipeline\TrollMapAndroid) is the same site in a web view, with a native piece that holds the
 * Bluetooth links in the background. A web view has no Web Bluetooth, cannot save a download, and has no screen wake
 * lock; this file gives the page each of them over the app's `TrollMapNative` object, so autopilot-ble.js, ble-motor.js
 * and every "Save" button work unchanged. In Chrome there is no `TrollMapNative` and this file does nothing.
 *
 * A classic script, loaded before the modules, so `navigator.bluetooth` exists before anything asks for it.
 */
(function () {
  'use strict';
  var N = window.TrollMapNative;
  if (!N) return;

  // ── calls into the app, and its answers ────────────────────────────────────────────────────
  var seq = 0;
  var pending = {};
  var listeners = {};      // "<device>|<service>|<characteristic>" -> characteristic object
  var devices = {};        // id -> BluetoothDevice-like object
  var hub = window.__tmNative = {
    foreground: true,
    call: function (fn, args) {
      return new Promise(function (resolve, reject) {
        var id = 'r' + (++seq);
        pending[id] = { resolve: resolve, reject: reject };
        try { N[fn].apply(N, [id].concat(args || [])); } catch (e) { delete pending[id]; reject(e); }
      });
    },
    resolve: function (id, json) {
      var p = pending[id]; if (!p) return; delete pending[id];
      var v = null; try { v = json ? JSON.parse(json) : null; } catch (e) { v = json; }
      p.resolve(v);
    },
    reject: function (id, msg) {
      var p = pending[id]; if (!p) return; delete pending[id];
      var e = new Error(msg || 'failed'); e.name = /cancel/i.test(msg || '') ? 'NotFoundError' : 'NetworkError';
      p.reject(e);
    },
    // Events from the app: a characteristic's new value, a link that dropped, the app going to or from the screen.
    event: function (json) {
      var ev; try { ev = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; }
      if (!ev) return;
      if (ev.type === 'notify') {
        var ch = listeners[ev.device + '|' + ev.service + '|' + ev.characteristic];
        if (ch) ch._value(b64ToView(ev.value));
      } else if (ev.type === 'disconnected') {
        // Once: a page that called disconnect() has already been told (12/5).
        var d = devices[ev.device];
        if (d && d.gatt.connected) { d.gatt.connected = false; d._fire('gattserverdisconnected'); }
      } else if (ev.type === 'note-action') {
        // A button on a boat notification (NoteAction.java): the card it belongs to is answered (autopilot-panel.js).
        try { document.dispatchEvent(new CustomEvent('trollmap-note-action', { detail: { action: String(ev.action || '') } })); } catch (e) { /* none */ }
      } else if (ev.type === 'echomap') {
        // The ECHOMAP's depth and water temperature over its Wi-Fi (app 1.4, EchomapLink.java): echomap-depth.js.
        try { document.dispatchEvent(new CustomEvent('trollmap-echomap', { detail: ev })); } catch (e) { /* none */ }
      } else if (ev.type === 'foreground') {
        hub.foreground = !!ev.on;
        try { document.dispatchEvent(new Event('trollmap-foreground')); } catch (e) { /* none */ }
      }
    },
    // Many events in one call, as the app replays what came in while the page was not there to hear it.
    events: function (json) {
      var list; try { list = JSON.parse(json); } catch (e) { return; }
      for (var i = 0; i < list.length; i++) hub.event(list[i]);
    },
    /** A notification on the phone (and the ECHOMAP, through Garmin's app) while TrollMap is off the screen. */
    notify: function (tag, title, body, urgent, choices) {
      try {
        // With choices, buttons on the notification (an app before 1.2 has no notifyChoices: the plain one, as before).
        if (choices && choices.length && typeof N.notifyChoices === 'function') {
          N.notifyChoices(String(tag || 'trollmap'), String(title || 'TrollMap'), String(body || ''), JSON.stringify(choices));
        } else N.notify(String(tag || 'trollmap'), String(title || 'TrollMap'), String(body || ''), !!urgent);
        return true;
      } catch (e) { return false; }
    },
  };

  // ── bytes ──────────────────────────────────────────────────────────────────────────────────
  function toBytes(v) {
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    return new Uint8Array(0);
  }
  function bytesToB64(u8) {
    var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }
  function b64ToView(b64) {
    var s = atob(b64 || ''); var u8 = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return new DataView(u8.buffer);
  }
  /** Web Bluetooth's names for a UUID: a full string, or a 16-bit number like 0xFF00. */
  function canon(u) {
    if (typeof u === 'number') return '0000' + ('0000' + u.toString(16)).slice(-4) + '-0000-1000-8000-00805f9b34fb';
    var s = String(u || '').toLowerCase();
    if (/^[0-9a-f]{4}$/.test(s)) return '0000' + s + '-0000-1000-8000-00805f9b34fb';
    return s;
  }

  function emitter(o) {
    var map = {};
    o.addEventListener = function (t, f) { (map[t] = map[t] || []).push(f); };
    o.removeEventListener = function (t, f) { map[t] = (map[t] || []).filter(function (x) { return x !== f; }); };
    o._fire = function (t, extra) {
      var ev = { type: t, target: o, currentTarget: o };
      if (extra) for (var k in extra) ev[k] = extra[k];
      (map[t] || []).slice().forEach(function (f) { try { f.call(o, ev); } catch (e) { console.error(e); } });
      var h = o['on' + t]; if (typeof h === 'function') try { h.call(o, ev); } catch (e) { console.error(e); }
    };
    return o;
  }

  // ── Web Bluetooth, over the app ────────────────────────────────────────────────────────────
  function characteristic(dev, svcUuid, c) {
    var key = dev.id + '|' + svcUuid + '|' + c.uuid;
    var ch = emitter({
      uuid: c.uuid,
      properties: {
        read: !!c.read, write: !!c.write, writeWithoutResponse: !!c.writeNoResponse, notify: !!c.notify, indicate: !!c.indicate,
      },
      value: null,
      service: null,
      _value: function (view) { ch.value = view; ch._fire('characteristicvaluechanged'); },
      startNotifications: function () {
        listeners[key] = ch;
        return hub.call('bleStartNotifications', [dev.id, svcUuid, c.uuid]).then(function () { return ch; });
      },
      stopNotifications: function () {
        delete listeners[key];
        return hub.call('bleStopNotifications', [dev.id, svcUuid, c.uuid]).then(function () { return ch; });
      },
      readValue: function () {
        return hub.call('bleRead', [dev.id, svcUuid, c.uuid]).then(function (b64) { ch.value = b64ToView(b64); return ch.value; });
      },
      writeValue: function (v) { return write(v, !(c.writeNoResponse && !c.write)); },
      writeValueWithResponse: function (v) { return write(v, true); },
      writeValueWithoutResponse: function (v) { return write(v, false); },
    });
    function write(v, withResponse) {
      return hub.call('bleWrite', [dev.id, svcUuid, c.uuid, bytesToB64(toBytes(v)), !!withResponse]).then(function () { return undefined; });
    }
    return ch;
  }

  function service(dev, s) {
    var chars = (s.characteristics || []).map(function (c) { return characteristic(dev, s.uuid, c); });
    var svc = {
      uuid: s.uuid, isPrimary: true, device: dev,
      getCharacteristic: function (u) {
        var want = canon(u);
        for (var i = 0; i < chars.length; i++) if (chars[i].uuid === want) { chars[i].service = svc; return Promise.resolve(chars[i]); }
        var e = new Error('No Characteristics matching UUID ' + want + ' found in Service.'); e.name = 'NotFoundError';
        return Promise.reject(e);
      },
      getCharacteristics: function () { chars.forEach(function (c) { c.service = svc; }); return Promise.resolve(chars.slice()); },
    };
    return svc;
  }

  function device(id, name) {
    if (devices[id]) return devices[id];
    var dev = emitter({ id: id, name: name || '' });
    var services = [];
    dev.gatt = {
      device: dev, connected: false,
      connect: function () {
        return hub.call('bleConnect', [id]).then(function (r) {
          services = ((r && r.services) || []).map(function (s) { return service(dev, s); });
          dev.gatt.connected = true;
          return dev.gatt;
        });
      },
      disconnect: function () {
        try { N.bleDisconnect(id); } catch (e) { /* gone already */ }
        if (dev.gatt.connected) { dev.gatt.connected = false; setTimeout(function () { dev._fire('gattserverdisconnected'); }, 0); }
      },
      getPrimaryService: function (u) {
        var want = canon(u);
        for (var i = 0; i < services.length; i++) if (services[i].uuid === want) return Promise.resolve(services[i]);
        var e = new Error('No Services matching UUID ' + want + ' found in Device.'); e.name = 'NotFoundError';
        return Promise.reject(e);
      },
      getPrimaryServices: function () { return Promise.resolve(services.slice()); },
    };
    devices[id] = dev;
    return dev;
  }

  if (!navigator.bluetooth) {
    var bt = {
      getAvailability: function () { return Promise.resolve(true); },
      requestDevice: function (opts) {
        var o = opts || {};
        var filters = (o.filters || []).map(function (f) {
          return { services: (f.services || []).map(canon), name: f.name || null, namePrefix: f.namePrefix || null };
        });
        var req = { acceptAllDevices: !!o.acceptAllDevices, filters: filters, optionalServices: (o.optionalServices || []).map(canon) };
        return hub.call('bleRequestDevice', [JSON.stringify(req)]).then(function (d) { return device(d.id, d.name); });
      },
      // The links the app holds right now (app 1.3, 12/5): a page reloaded while the battery stayed connected finds it
      // here and reads it again without a pair (ble-motor.js). An older app holds the same links but cannot say.
      getDevices: function () {
        var list = [];
        try { list = typeof N.bleLinks === 'function' ? JSON.parse(N.bleLinks() || '[]') : []; } catch (e) { list = []; }
        return Promise.resolve(list.map(function (l) { return device(l.id, l.name); }));
      },
    };
    try { Object.defineProperty(navigator, 'bluetooth', { value: bt, configurable: true }); } catch (e) { navigator.bluetooth = bt; }
  }

  // ── saving a file: every "Save" in the app is an <a download> clicked on a blob or data URL ──
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var a = this;
    var href = a.href || '';
    if (a.hasAttribute('download') && /^(blob:|data:)/.test(href)) {
      var name = a.getAttribute('download') || 'trollmap-file';
      fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
        return new Promise(function (res) {
          var fr = new FileReader();
          fr.onload = function () { res({ type: blob.type, b64: String(fr.result).replace(/^data:[^,]*,/, '') }); };
          fr.readAsDataURL(blob);
        });
      }).then(function (f) {
        N.saveFile(name, f.type || 'application/octet-stream', f.b64);
      }).catch(function (e) { console.error('[native-shim] save failed', e); });
      return;
    }
    return click.apply(a, arguments);
  };

  // ── the screen wake lock the steering panel asks for ───────────────────────────────────────
  if (!('wakeLock' in navigator)) {
    var wl = {
      request: function () {
        try { N.keepScreenOn(true); } catch (e) { /* none */ }
        var s = emitter({ released: false, type: 'screen',
          release: function () { try { N.keepScreenOn(false); } catch (e) { /* none */ } s.released = true; s._fire('release'); return Promise.resolve(); } });
        return Promise.resolve(s);
      },
    };
    try { Object.defineProperty(navigator, 'wakeLock', { value: wl, configurable: true }); } catch (e) { /* read-only here */ }
  }

  try { N.pageReady(); } catch (e) { /* an older app */ }
})();
