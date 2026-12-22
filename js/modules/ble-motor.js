/**
 * BLE Motor — XZNY / JBD / Xiaoxiang-style BMS pairing via Web Bluetooth API.
 * Reads voltage, current, SOC, remaining Ah, cell voltages, and temperature.
 * Falls back to a static simulation when Web Bluetooth is unavailable.
 *
 * Exposes window.ACTIVE_BLE_BMS = { connected, name, voltage, current,
 *   soc, usableAh, ... } so the Plan UI can display the active BMS feed.
 *
 * Every basic-info reading is also kept on the phone (js/utils/bms-log.js), so a trip's draw can
 * be joined to the Garmin track's speed afterwards. Ryan, 2026-09-28: "Does trollmap have a log for
 * the battery meter that it has?" -- it did not; it overwrote one object every 3 s.
 *
 * ONE BATTERY, ONE LINK (2026-12-05, after Wateree). On the water: "Battery log is now not showing me
 * any draw or status... Also I think moving this to the steering page or somewhere closer to the steering
 * page now makes sense since that screen is always going to be open", then "I think the battery needs a
 * disconnect button so that you can reconnect it", and "I can't use the xzny app to check it either
 * because the app doesn't disconnect from it". So:
 *   - the battery is paired, read and let go here, once, and both the Plan card and the steering panel
 *     (autopilot-panel.js) drive it through pairBattery() / disconnectBattery() and draw batteryState();
 *   - a second pair replaces the first (one notification listener, one poll timer, never two);
 *   - Disconnect lets the battery go, so the XZNY app can have it;
 *   - a dropped link says so in the card and the panel, not in an alert() that stops the page;
 *   - readings that stop say "no reading for N min" instead of leaving old numbers up.
 * Why the readings stopped that day was in the Android app, not here (BleHub.java, 12/5).
 */
import { logReading, saveLogFile, countLog } from '../utils/bms-log.js';

const BMS_SERVICE = '0000ff00-0000-1000-8000-00805f9b34fb';
const BMS_NOTIFY = '0000ff01-0000-1000-8000-00805f9b34fb';
const BMS_WRITE = '0000ff02-0000-1000-8000-00805f9b34fb';
const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';   // the steering box's: never let it go from here
const POLL_MS = 3000;
export const BATTERY_STALE_MS = 20000;
const NAME_KEY = 'trollmap-battery-name';
// A DROPPED BATTERY IS TRIED AGAIN, AS THE BOX IS (12/22). Ryan at Wateree, the dock reading "Battery not paired" while
// the box had come back by itself: "Battery needs to reconnect like the box does." The box's wait between tries
// (autopilot-ble.js RECONNECT_MS), so the two come back alike. Until he presses Disconnect.
export const BATTERY_RECONNECT_MS = 4000;

const CMD_BASIC = new Uint8Array([0xDD, 0xA5, 0x03, 0x00, 0xFF, 0xFD, 0x77]);
const CMD_CELLS = new Uint8Array([0xDD, 0xA5, 0x04, 0x00, 0xFF, 0xFC, 0x77]);
const CMD_VER   = new Uint8Array([0xDD, 0xA5, 0x05, 0x00, 0xFF, 0xFB, 0x77]);
const u16 = (a, i) => (a[i] << 8) | a[i + 1];
const i16 = (a, i) => { const v = u16(a, i); return v > 32767 ? v - 65536 : v; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const W = typeof window !== 'undefined' ? window : {};
W.ACTIVE_BLE_BMS = {
  connected: false,
  name: "XZNY 24V Battery Simulation",
  soc: 100,
  voltage: 26.4,
  current: 0.0,
  usableAh: 80.0
};

// state: off | connecting | on | lost (dropped, and being tried again). `why` is the line shown when it is not on.
// `wanted`: a battery was read and he has not pressed Disconnect; `lostDev` is the one being tried again.
const B = { device: null, rx: null, tx: null, timer: 0, busy: false, buf: [], state: 'off', why: '', last: null, lastT: 0, version: '',
            wanted: false, lostDev: null, retry: 0 };

function changed() {
  try { document.dispatchEvent(new CustomEvent('trollmap-battery')); } catch (e) { /* no DOM */ }
}

/** What the card and the panel draw: the link's state and the last reading, with its time. */
export function batteryState() {
  return { state: B.state, why: B.why, name: B.device ? (B.device.name || '') : '', last: B.last, lastT: B.lastT,
           version: B.version, here: typeof navigator !== 'undefined' && !!navigator.bluetooth };
}

/** One line for the steering panel: "87% · 26.4 V · draw 2.1 A (55 W)", or why there is none. */
export function batteryLine(s = batteryState(), now = Date.now()) {
  if (s.state === 'connecting') return 'connecting…';
  if (s.state === 'lost') {
    return 'link dropped, reconnecting by itself' + (s.last ? ` (last: ${s.last.soc}%, ${s.last.volts.toFixed(1)} V)` : '');
  }
  if (s.state !== 'on') return s.why || 'not paired';
  if (!s.last) return 'paired, waiting for the first reading';
  const age = now - s.lastT;
  const r = s.last;
  const flow = r.amps < -0.05 ? `draw ${(-r.amps).toFixed(1)} A (${Math.round(-r.amps * r.volts)} W)`
    : r.amps > 0.05 ? `charging ${r.amps.toFixed(1)} A` : 'no draw';
  const line = `${r.soc}% · ${r.volts.toFixed(1)} V · ${flow}`;
  if (age < BATTERY_STALE_MS) return line;
  const mins = Math.round(age / 60000);
  return `no reading for ${mins < 1 ? 'under a minute' : `${mins} min`} (last: ${r.soc}%, ${r.volts.toFixed(1)} V)`;
}

function onNotify(evt) {
  const v = evt.target.value;
  feed([...new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))]);
}

function onGone() {
  const dev = B.device;
  detach();
  W.ACTIVE_BLE_BMS.connected = false;
  W.ACTIVE_BLE_BMS.name = "Offline Simulation Mode";
  if (B.wanted && dev) {
    B.state = 'lost';
    B.why = 'The battery link dropped. Reconnecting by itself.';
    B.lostDev = dev;
    retryLater();
  } else {
    B.state = 'off';
    B.why = 'The battery link dropped. Pair it again to read it.';
  }
  changed();
}

function stopRetry() {
  clearTimeout(B.retry);
  B.retry = 0;
  B.lostDev = null;
}

function retryLater() {
  clearTimeout(B.retry);
  B.retry = setTimeout(retryLost, BATTERY_RECONNECT_MS);
}

/** One more try at the battery that dropped, with no chooser: the same device, connected again. */
async function retryLost() {
  B.retry = 0;
  const dev = B.lostDev;
  if (!B.wanted || !dev || B.state !== 'lost') return;
  try {
    await attach(dev, { quiet: true });
    B.lostDev = null;
  } catch (e) {
    if (!B.wanted || B.lostDev !== dev) return;   // Disconnect, or a new pair, while this try was out: leave it be
    detach();
    B.state = 'lost';
    changed();
    retryLater();
  }
}

/** Stop the timer and the listeners. The link itself is left as it is. */
function detach() {
  clearInterval(B.timer);
  B.timer = 0;
  B.busy = false;
  B.buf = [];
  if (B.rx) B.rx.removeEventListener('characteristicvaluechanged', onNotify);
  if (B.device) B.device.removeEventListener('gattserverdisconnected', onGone);
  B.rx = null;
  B.tx = null;
  B.device = null;
}

async function writeCmd(cmd) {
  const tx = B.tx;
  if (!tx) return;
  if (tx.writeValueWithoutResponse) await tx.writeValueWithoutResponse(cmd);
  else await tx.writeValue(cmd);
}

/** A poll is two requests; the next waits until both have gone, so a slow link never piles them up. */
async function pollBms() {
  if (B.busy || !B.device || !B.device.gatt.connected) return;
  B.busy = true;
  try {
    await writeCmd(CMD_BASIC);
    await sleep(250);
    await writeCmd(CMD_CELLS);
  } catch (e) { console.warn('BMS poll failed', e); }
  finally { B.busy = false; }
}

function updateDisplayFromBasic(d){
  const voltage = u16(d,0)/100;
  const current = i16(d,2)/100;
  const draw = Math.abs(current);
  const remAh = u16(d,4)/100;
  const capAh = u16(d,6)/100;
  const cycles = u16(d,8);
  const soc = d[19];
  const cells = d[21];
  const ntc = d[22];
  const temps=[];
  for(let k=0;k<ntc && 23+k*2+1<d.length;k++) temps.push((u16(d,23+k*2)/10-273.15));
  const usable = Math.max(0, remAh - capAh*0.20);
  W.ACTIVE_BLE_BMS.voltage  = voltage;
  W.ACTIVE_BLE_BMS.current  = draw;
  W.ACTIVE_BLE_BMS.soc      = soc;
  W.ACTIVE_BLE_BMS.usableAh = usable;
  W.ACTIVE_BLE_BMS.remainingAh = remAh;
  W.ACTIVE_BLE_BMS.capacityAh = capAh;
  W.ACTIVE_BLE_BMS.cycles = cycles;
  W.ACTIVE_BLE_BMS.cells = cells;
  W.ACTIVE_BLE_BMS.tempsC = temps;
  B.last = { volts: voltage, amps: current, soc, remainingAh: remAh, capacityAh: capAh, usableAh: usable, cycles, cells,
             tempC: temps.length ? temps[0] : null };
  B.lastT = Date.now();
  // Kept as the BMS said it: signed amps, before the magnitude above is taken.
  logReading({ volts: voltage, amps: current, soc, remainingAh: remAh, capacityAh: capAh,
               tempC: temps.length ? temps[0] : null, device: W.ACTIVE_BLE_BMS.name })
    .then((ok) => { if (ok) refreshLogCount(); });
  changed();
}

function updateCells(d){
  const cells=[];
  for(let i=0;i+1<d.length;i+=2) cells.push(u16(d,i)/1000);
  W.ACTIVE_BLE_BMS.cellVolts = cells;
}

function parsePacket(pkt){
  const cmd=pkt[1], status=pkt[2], len=pkt[3], d=pkt.slice(4,4+len);
  if(status!==0) return;
  if(cmd===0x03 && len>=23) updateDisplayFromBasic(d);
  else if(cmd===0x04) updateCells(d);
  else if(cmd===0x05){
    B.version = String.fromCharCode(...d.filter(x=>x>=32&&x<=126));
    changed();
  }
}

function feed(bytes){
  B.buf.push(...bytes);
  while(B.buf.length){
    const st=B.buf.indexOf(0xDD);
    if(st<0){ B.buf=[]; return; }
    if(st>0) B.buf.splice(0,st);
    if(B.buf.length<7) return;
    const len=B.buf[3];
    const total=7+len;
    if(B.buf.length<total) return;
    const pkt=B.buf.slice(0,total);
    B.buf.splice(0,total);
    if(pkt[pkt.length-1]===0x77) parsePacket(pkt);
  }
}

/**
 * Read a battery already connected: notifications on FF01, a poll to FF02 every 3 s. `quiet` is a try again after a
 * drop: the line keeps saying "reconnecting" and the last reading until it is back, instead of flicking to "connecting".
 */
async function attach(device, { quiet = false } = {}) {
  detach();
  if (!quiet) {
    B.state = 'connecting';
    B.why = '';
    B.last = null;
    B.lastT = 0;
    B.version = '';
    changed();
  }
  const server = await device.gatt.connect();
  if (quiet && (!B.wanted || B.lostDev !== device)) throw new Error('let go while reconnecting');
  let service;
  try { service = await server.getPrimaryService(BMS_SERVICE); }
  catch (e) {
    // Not a battery. The steering box is never let go from here: the panel holds it.
    let isBox = /trollmap/i.test(device.name || '');
    try { if (!isBox) isBox = !!(await server.getPrimaryService(NUS_SERVICE)); } catch (e2) { /* not the box */ }
    const err = new Error(`${device.name || 'That device'} isn't the battery (no FF00 service). Pick the SP21… one.`);
    err.keepLink = isBox;
    throw err;
  }
  const rx = await service.getCharacteristic(BMS_NOTIFY);
  const tx = await service.getCharacteristic(BMS_WRITE);
  B.device = device;
  B.rx = rx;
  B.tx = tx;
  rx.addEventListener('characteristicvaluechanged', onNotify);
  device.addEventListener('gattserverdisconnected', onGone);
  await rx.startNotifications();
  W.ACTIVE_BLE_BMS.connected = true;
  W.ACTIVE_BLE_BMS.name = device.name;
  try { localStorage.setItem(NAME_KEY, device.name || ''); } catch (e) { /* private mode */ }
  B.state = 'on';
  B.why = '';
  B.wanted = true;          // from here a drop is tried again, until Disconnect
  changed();
  await writeCmd(CMD_VER).catch(() => {});
  pollBms();
  B.timer = setInterval(pollBms, POLL_MS);
}

/** Pick the battery and read it. Must be called from a tap (the chooser needs one). */
export async function pairBattery() {
  if (!navigator.bluetooth) {
    B.state = 'off';
    B.why = 'Bluetooth is not available here (Chrome on the phone over https, or the TrollMap app).';
    changed();
    return;
  }
  let device;
  try {
    // Relaxed discovery - accepts your battery even if name is "P21S001HL21S100A" or similar
    device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [BMS_SERVICE, NUS_SERVICE] });
  } catch (e) {
    // The chooser closed with nothing picked: a battery being tried again goes on being tried.
    if (!/cancel/i.test((e && e.message) || '') && B.state !== 'lost') { B.why = (e && e.message) || String(e); changed(); }
    return;
  }
  // The battery picked takes over from one being tried again.
  stopRetry();
  B.wanted = false;
  try { await attach(device); }
  catch (e) {
    detach();
    // A link that could not be read is let go, so it isn't held with nothing reading it. Not the box's.
    if (!(e && e.keepLink)) try { if (device.gatt.connected) device.gatt.disconnect(); } catch (e2) { /* gone */ }
    B.state = 'off';
    B.why = (e && e.message) || String(e);
    W.ACTIVE_BLE_BMS.connected = false;
    changed();
  }
}

/** Let the battery go: no more polls, and the link closed, so the XZNY app (or a fresh pair) can have it. */
export function disconnectBattery() {
  const d = B.device || B.lostDev;
  B.wanted = false;
  stopRetry();
  detach();
  B.state = 'off';
  B.why = 'Disconnected. The XZNY app can have it now.';
  W.ACTIVE_BLE_BMS.connected = false;
  W.ACTIVE_BLE_BMS.name = "Offline Simulation Mode";
  changed();
  if (d && d.gatt.connected) try { d.gatt.disconnect(); } catch (e) { /* gone already */ }
}

/**
 * In the TrollMap app the link lives in the app, not the page: a page that reloads (or an app Android closed and
 * opened again) finds the battery still connected and reads it again without a pair. Chrome has no such link to find.
 */
async function reattachHeld() {
  if (typeof window === 'undefined' || !window.TrollMapNative || !navigator.bluetooth || !navigator.bluetooth.getDevices) return;
  let name = '';
  try { name = localStorage.getItem(NAME_KEY) || ''; } catch (e) { /* private mode */ }
  if (!name) return;
  try {
    const held = (await navigator.bluetooth.getDevices()).find((d) => d.name === name);
    if (held && B.state === 'off') await attach(held);
  } catch (e) { detach(); B.state = 'off'; B.why = ''; changed(); }
}

// ── the Plan tab's Battery card ───────────────────────────────────────────────────────────────

// The log is read and saved without pairing: the day's readings are still on the phone after
// the battery is switched off.
let logCountEl = null;
function refreshLogCount() {
  return countLog().then((n) => {
    if (logCountEl) logCountEl.textContent = n ? `${n} readings kept on this device` : 'No readings kept yet';
  });
}

(function initEmbeddedWebBluetooth(){
  if (typeof document === 'undefined') return;
  setTimeout(() => {
    const btnPair   = document.getElementById('btnEmbedPairBle');
    const btnOff    = document.getElementById('btnBmsDisconnect');
    const boxEl     = document.getElementById('embedBleAssessmentBox');
    const statusEl  = document.getElementById('ebStatus');
    const ebName    = document.getElementById('ebName');
    const ebSoc     = document.getElementById('ebSoc');
    const ebVolts   = document.getElementById('ebVolts');
    const ebAmps    = document.getElementById('ebAmps');
    const ebRemAh   = document.getElementById('ebRemAh');
    const ebSprint  = document.getElementById('ebSprintTime');

    const btnLog = document.getElementById('btnBmsLogExport');
    logCountEl = document.getElementById('bmsLogCount');
    if (btnLog) btnLog.addEventListener('click', () => saveLogFile().then(refreshLogCount));
    refreshLogCount();

    if(!btnPair) return;

    function draw() {
      const s = batteryState();
      const on = s.state === 'on';
      if (s.state === 'connecting') btnPair.textContent = 'Pairing…';
      else if (on) btnPair.textContent = `Paired: ${(s.name || 'battery').slice(0, 10)} (pair again)`;
      else if (s.state === 'lost') btnPair.textContent = 'Reconnecting… (pair again)';
      else btnPair.textContent = 'Pair the battery';
      if (btnOff) btnOff.style.display = on || s.state === 'connecting' || s.state === 'lost' ? '' : 'none';
      if (statusEl) {
        const age = on && s.last ? Date.now() - s.lastT : 0;
        statusEl.textContent = !on ? (s.why || '') : (!s.last ? 'Paired, waiting for the first reading.'
          : age >= BATTERY_STALE_MS ? batteryLine(s) : '');
      }
      if (boxEl) boxEl.style.display = on && s.last ? 'block' : 'none';
      if (!on || !s.last) return;
      const r = s.last;
      const draw = Math.abs(r.amps);
      if (ebName) ebName.textContent = s.version ? `XZNY BMS: ${s.version}` : `Battery: ${s.name}`;
      if (ebSoc)   ebSoc.textContent   = `${r.soc}% SOC`;
      if (ebVolts) ebVolts.textContent = `${r.volts.toFixed(1)}V`;
      if (ebAmps)  ebAmps.textContent  = r.amps > 0.05 ? `Charging: ${r.amps.toFixed(1)}A` : `Live Draw: ${draw.toFixed(1)}A (${Math.round(r.volts*draw)}W)`;
      if (ebRemAh) ebRemAh.textContent = `Remaining: ${r.remainingAh.toFixed(1)} Ah / ${r.capacityAh.toFixed(0)} Ah · Usable reserve: ${r.usableAh.toFixed(1)} Ah`;
      if (ebSprint){
        const runtime = r.amps < -0.1 ? `${(r.usableAh/draw).toFixed(1)} hrs usable @ current load` : 'Standby / no meaningful draw';
        const tempStr = r.tempC != null ? ` · Temp ${r.tempC.toFixed(1)}°C` : '';
        ebSprint.innerHTML = `🔋 XZNY BMS live: <b>${runtime}</b> · Cycles ${r.cycles} · Cells ${r.cells}${tempStr}`;
      }
    }

    btnPair.addEventListener('click', () => { pairBattery(); });
    if (btnOff) btnOff.addEventListener('click', () => disconnectBattery());
    document.addEventListener('trollmap-battery', draw);
    setInterval(() => { if (B.state === 'on') draw(); }, 5000);   // the stale line, when readings stop
    draw();
    reattachHeld();
  }, 1200);
})();


/* ── Autonomous "Wet Hands" Bluetooth Media Remote & Gamepad Hub (Module J) ── */
