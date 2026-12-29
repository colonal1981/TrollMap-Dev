/**
 * echomap-depth.js -- the ECHOMAP's depth and water temperature, live, in the Android app (2026-12-18).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/14: "Sonar data analyzed by you or the app helps figure out the actual depths the fish are concentrating
 * at... depth along with accurate location data also helps lockdown where I caught the fish", and "the goal should be
 * that I wouldn't need to upload a gpx anymore". On 12/17 the laptop took his ECHOMAP's depth over its own Wi-Fi in the
 * garage (claude/ECHOMAP_DEPTH_OVER_WIFI_HOW_IT_WORKS_2026-12-17.md); then "ok press on with the app while i am away".
 *
 * The app (1.4, EchomapLink.java) does the talking with the ECHOMAP whenever the phone is on its Wi-Fi, which it
 * already is for ActiveCaptain. Once a second it sends the page the median depth of that second, the water temperature
 * and the ECHOMAP's own GPS position. This file keeps the latest for the steering panel's line and writes each one into
 * the day's log (autopilot-log.js) beside the box's lines, as
 *     ECHO depth 12.4 ft temp 64.5 F at 33.919495,-80.423531
 * so a saved log carries depth and position together. In Chrome there is no app and this does nothing.
 *
 * THE PICTURE (app 1.5, 12/18). Ryan: "lets test as much as we can of the sonar data along side the throttle and
 * steering tests". The app also records the sonar picture of the channels the ECHOMAP's screen shows, to
 * Downloads/TrollMap on the phone, and once a minute sends what came in. That goes into the day's log as
 *     ECHO picture 4 channels 8.4/s each, 0 missed, 12.3 MB in echomap_cols_20261219_160512.bin
 * and onto the panel's line as " · picture 8.4/s", so the water test shows whether the phone keeps up.
 *
 * THE APP JOINS THE ECHOMAP'S WI-FI ITSELF (app 1.6, 12/18). ActiveCaptain never put the phone on Garmin-2375: it makes
 * a private link of its own, and says "Connection Issue" if he joins it in the phone's Wi-Fi settings, which is what the
 * app up to 1.5 needed. Ryan: "I'm bringing a problem that I want fixed". From 1.6 the app asks Android for the network
 * the same way, with the name and password typed once in a dialog of the app's own (the password never reaches this
 * page). Its state comes as {type: 'echomap', kind: 'wifi', ssid, wifiSet, joined, wifiBad, wifiNote}, and the panel's
 * line shows a Wi-Fi button only while it is needed: nothing typed yet, never joined, or the password refused.
 *
 * HIS MARKS (app 1.11, 12/26). He presses Mark on the ECHOMAP and the app hears it: {kind: 'mark', t, uuid, no, lat, lon,
 * depthM, tempC}. It is kept and numbered (echomap-marks.js), written into the day's log as a MARK line, and handed to the
 * steering panel ('trollmap-echomap-mark'), which lists it and takes the boat to it. His first one, 0077 in the garage at
 * 8:43 PM, came with no place: the ECHOMAP had stopped giving its own at 8:37 while the box had GPS. So a mark the ECHOMAP
 * has no place for takes the box's (markPlaceFrom()), if it is heard within BOX_PLACE_MS of the press.
 *
 * THE FISH BY THE ARCH (app 1.12, 12/28). The app counts them on the down beam as the PC does and hands each on about a
 * minute after the boat went over it: {kind: 'fish', t, z, bottom}. Handed to the steering panel ('trollmap-echomap-arch'),
 * which sets it beside his baits and writes it in the day's log (live-fish.js). The picture's minute summary says the app
 * reads them ({arches: true}).
 */
import { keepLine } from '../utils/autopilot-log.js';
import { addMark, loadMarks, saveMarks, markLogLine } from '../utils/echomap-marks.js';

export const ECHO_STALE_MS = 10000;
const E = { here: false, enabled: false, state: 'off', why: '', depthM: NaN, tempC: NaN, lat: NaN, lon: NaN, t: 0, depthT: 0, pic: null, wifi: null,
            track: [] };
/** Readings kept for the ECHOMAP's speed: more than the window at one a second. */
const TRACK_KEEP = 20;

/**
 * THE ECHOMAP'S OWN SPEED, beside the box's (2026-12-21). Asked whether the box should hold the ECHOMAP's speed, Ryan's
 * "Sure" to the box holding its own distance covered and the panel showing the ECHOMAP's beside it, so he can see they
 * agree. Worked the box's way (CRUISE_TRACK_S in the firmware): the distance between the ECHOMAP's positions over the
 * last `windowS` seconds, in pieces of at least 2 s, over their time. On 12/21 (09:33-09:48) it read 1.70 where the
 * box's fixes read 1.71 and the GPS's speed 1.80. Null with too few readings, a gap of more than 3 s, or nothing fresh.
 *
 * BY THE FIXES' OWN TIMES (12/26, app 1.10). The ECHOMAP's fixes come 0.95 s apart and the app hands one on every 1.00 s,
 * so every 19 s a reading skipped one and this jumped about a quarter of a mile an hour for 8 s. With `g`, the fix's
 * own time (seconds into the GPS week), it does not; an app before 1.10 sends none and it is as it was.
 */
export function echomapMph(windowS = 8, s = E, now = Date.now()) {
  const tr = (s && s.track) || [];
  if (tr.length < 3) return null;
  const nw = tr[tr.length - 1];
  if (now - nw.t > ECHO_STALE_MS) return null;
  const k = Math.cos((nw.lat * Math.PI) / 180);
  const m = (a, b) => Math.hypot((b.lat - a.lat) * 111320, (b.lon - a.lon) * 111320 * k);
  const dt = (a, b) => (Number.isFinite(a.g) && Number.isFinite(b.g) ? b.g - a.g : (b.t - a.t) / 1000);
  let metres = 0, secs = 0, prev = tr.length - 1, last = prev;
  for (let i = tr.length - 2; i >= 0; i--) {
    const step = dt(tr[i], tr[i + 1]);
    if (!(step >= 0 && step <= 3)) break;                   // a gap (or the GPS week turning over): nothing older counts
    if (dt(tr[i], nw) > windowS + 0.5) break;
    last = i;
    const piece = dt(tr[i], tr[prev]);
    if (piece >= 1.85) { metres += m(tr[i], tr[prev]); secs += piece; prev = i; }
  }
  // what is left over at the far end, under 2 s of it (a fix skipped leaves one there)
  if (last !== prev && dt(tr[last], tr[prev]) >= 0.9) { metres += m(tr[last], tr[prev]); secs += dt(tr[last], tr[prev]); }
  if (secs < windowS - 1.5) return null;
  return (metres / secs) * 2.23694;
}

/**
 * ITS SPEED FOR THE BOX TO HOLD (12/26, firmware 12/26c). Ryan, 12/21: "Also would it be better to use the echomap
 * speed?", and on 12/26 the box's own reading was off by up to 0.7 mph at Moultrie. Over the last 6 s (mine; the box holds
 * it as it comes), and only by the fixes' own times: null from an app before 1.10, so the box keeps its own.
 */
export const BOX_SPEED_S = 6;
export function echomapMphForBox(s = E, now = Date.now()) {
  const tr = (s && s.track) || [], nw = tr[tr.length - 1];
  if (!nw || !Number.isFinite(nw.g) || now - nw.t > 2500) return null;
  return echomapMph(BOX_SPEED_S, s, now);
}

/** The app's Wi-Fi state (1.6), or null from an app before it. */
function wifiFrom(o) {
  if (!o || !('wifiSet' in o)) return null;
  return { ssid: String(o.ssid || ''), set: !!o.wifiSet, joined: !!o.joined, bad: !!o.wifiBad, note: String(o.wifiNote || ''),
    canAsk: o.canAsk !== false };
}
export const PICTURE_STALE_MS = 150000;
/** A mark heard later than this after the press (the page was away) is not where the box is now. Mine: 9 m at 2 mph. */
export const BOX_PLACE_MS = 10000;
let boxPlace = () => null;
/** The steering panel's {lat, lon} of the box now, or null: for a mark the ECHOMAP has no place for. */
export function markPlaceFrom(fn) { boxPlace = typeof fn === 'function' ? fn : () => null; }
let started = false;

const native = (w) => (w && w.TrollMapNative && typeof w.TrollMapNative.echomapStatus === 'function' ? w.TrollMapNative : null);

export const feet = (m) => m * 3.28084;
export const fahrenheit = (c) => c * 9 / 5 + 32;

/** The line written into the day's log for one reading, or null when it carries nothing. */
export function echoLogLine(r) {
  const parts = [];
  if (Number.isFinite(r.depthM)) parts.push(`depth ${feet(r.depthM).toFixed(1)} ft`);
  if (Number.isFinite(r.tempC)) parts.push(`temp ${fahrenheit(r.tempC).toFixed(1)} F`);
  if (!parts.length) return null;
  if (Number.isFinite(r.lat) && Number.isFinite(r.lon)) parts.push(`at ${r.lat.toFixed(6)},${r.lon.toFixed(6)}`);
  return `ECHO ${parts.join(' ')}`;
}

/** The day's log line for the picture's minute summary. */
export function echoPictureLine(p) {
  if (!p) return null;
  const n = Number(p.channels) || 0;
  if (!n) return `ECHO picture: ${p.note || 'nothing yet'}`;
  const mb = Number.isFinite(p.mb) ? `, ${p.mb} MB` : '';
  const file = p.file ? ` in ${p.file}` : '';
  const note = p.note ? `; ${p.note}` : '';
  return `ECHO picture ${n} channel${n === 1 ? '' : 's'} ${Number(p.perSecond || 0).toFixed(1)}/s each, ${Number(p.missed) || 0} missed${mb}${file}${note}`;
}

/** One event from the app ({type: 'echomap', kind: 'state' | 'reading' | 'picture' | 'mark', ...}, native-shim.js). */
export function onEchomapEvent(ev, keep = keepLine) {
  if (!ev || ev.type !== 'echomap') return;
  if (ev.kind === 'state') {
    E.state = String(ev.state || 'off');
    E.why = String(ev.why || '');
  } else if (ev.kind === 'reading') {
    const t = Number.isFinite(ev.t) ? ev.t : Date.now();
    E.t = t;
    if (Number.isFinite(ev.depthM)) { E.depthM = ev.depthM; E.depthT = t; }
    if (Number.isFinite(ev.tempC)) E.tempC = ev.tempC;
    if (Number.isFinite(ev.lat) && Number.isFinite(ev.lon)) {
      E.lat = ev.lat; E.lon = ev.lon;
      // kept for its speed (echomapMph()): one place a reading, the last TRACK_KEEP
      // (1.10: with the fix's own time, and the same fix handed on twice kept once)
      const g = Number.isFinite(ev.gpsS) ? ev.gpsS : undefined, was = E.track[E.track.length - 1];
      if (g === undefined || !was || was.g !== g) E.track.push(g === undefined ? { t, lat: ev.lat, lon: ev.lon } : { t, lat: ev.lat, lon: ev.lon, g });
      if (E.track.length > TRACK_KEEP) E.track.splice(0, E.track.length - TRACK_KEEP);
    }
    if (E.state !== 'on') E.state = 'on';
    const line = echoLogLine(ev);
    if (line) keep(line, 'in', t);
  } else if (ev.kind === 'wifi') {
    E.wifi = wifiFrom(ev);
  } else if (ev.kind === 'mark') {
    let e = ev;
    if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lon)) {
      const b = Math.abs(Date.now() - (Number.isFinite(ev.t) ? ev.t : Date.now())) < BOX_PLACE_MS ? boxPlace() : null;
      if (b && Number.isFinite(b.lat) && Number.isFinite(b.lon)) e = { ...ev, lat: b.lat, lon: b.lon, by: 'box' };
    }
    const r = addMark(loadMarks(), e);
    if (r.mark) saveMarks(r.list);
    if (r.added) keep(markLogLine(r.mark), 'in', r.mark.t);
    if (r.added) try { document.dispatchEvent(new CustomEvent('trollmap-echomap-mark', { detail: r.mark })); } catch (e) { /* no DOM */ }
  } else if (ev.kind === 'fish') {
    try { document.dispatchEvent(new CustomEvent('trollmap-echomap-arch', { detail: ev })); } catch (e) { /* no DOM */ }
    return;
  } else if (ev.kind === 'picture') {
    const t = Number.isFinite(ev.t) ? ev.t : Date.now();
    E.pic = { channels: Number(ev.channels) || 0, perSecond: Number(ev.perSecond) || 0, missed: Number(ev.missed) || 0,
      mb: Number(ev.mb), file: String(ev.file || ''), note: String(ev.note || ''), t, arches: !!ev.arches };
    const line = echoPictureLine(E.pic);
    if (line) keep(line, 'in', t);
  }
  try { document.dispatchEvent(new CustomEvent('trollmap-echomap-state')); } catch (e) { /* no DOM */ }
}

export function echomapState() {
  return { ...E, pic: E.pic ? { ...E.pic } : null, wifi: E.wifi ? { ...E.wifi } : null, track: E.track.slice() };
}

/** What the line says while nothing is coming in and the app is not on the ECHOMAP's Wi-Fi. */
function waitingText(w) {
  if (!w) return 'waiting: the phone on its Wi-Fi (Garmin-…)';   // an app before 1.6: the phone's settings join
  if (!w.canAsk) return 'waiting: the phone on its Wi-Fi (Garmin-…)';
  if (!w.set) return 'tap Wi-Fi to give the app its Wi-Fi password';
  if (w.bad) return `${w.note || `${w.ssid} refused the password`}: tap Wi-Fi`;
  if (!w.joined) return w.note && /^asking/.test(w.note) ? `${w.note}…` : `${w.note || `${w.ssid} not joined yet`}: tap Wi-Fi to try again`;
  return `waiting for ${w.ssid}`;
}

/** Whether the line wants its Wi-Fi button: an app that can join by itself, and nothing typed, never joined, or refused. */
export function echomapWantsWifi(s = echomapState(), now = Date.now()) {
  if (!s.here || !s.enabled || !s.wifi || !s.wifi.canAsk) return false;
  if (s.t && now - s.t < ECHO_STALE_MS) return false;
  return !s.wifi.set || s.wifi.bad || !s.wifi.joined;
}

/** The Wi-Fi button: the app's own dialog for the name and password (the password never comes through the page). */
export function askEchomapWifi(w = typeof window !== 'undefined' ? window : null) {
  const N = native(w);
  if (!N || typeof N.echomapWifi !== 'function') return false;
  try { N.echomapWifi(); return true; } catch { return false; }
}

/** The panel's words after "ECHOMAP": "depth 12.4 ft · water 64.5°F", or what it is doing. */
export function echomapLine(s = echomapState(), now = Date.now()) {
  if (!s.here) return '';
  if (!s.enabled) return 'depth off';
  const age = now - s.t;
  if (s.t && age < ECHO_STALE_MS) {
    const d = Number.isFinite(s.depthM) && now - s.depthT < ECHO_STALE_MS ? `depth ${feet(s.depthM).toFixed(1)} ft` : 'no depth (lost the bottom, or out of the water)';
    const t = Number.isFinite(s.tempC) ? ` · water ${fahrenheit(s.tempC).toFixed(1)}°F` : '';
    const p = s.pic && s.pic.channels > 0 && now - s.pic.t < PICTURE_STALE_MS ? ` · picture ${s.pic.perSecond.toFixed(1)}/s` : '';
    return d + t + p;
  }
  if (s.state === 'looking' || s.state === 'off') return waitingText(s.wifi);
  if (s.state === 'connecting') return s.t ? 'reconnecting…' : 'connecting…';
  if (s.state === 'lost') return s.why || 'lost it';
  if (s.t) {
    const mins = Math.round(age / 60000);
    return `no reading for ${mins < 1 ? 'under a minute' : `${mins} min`}`;
  }
  return s.why || '';
}

/** Whether the line should be drawn as a warning: on, but nothing coming in. */
export function echomapWarn(s = echomapState(), now = Date.now()) {
  if (!s.here || !s.enabled) return false;
  if (s.t && now - s.t < ECHO_STALE_MS) return false;
  return s.state === 'lost' || (s.state !== 'looking' && s.state !== 'off' && !!s.t);
}

/** The page's switch, kept in the app: on by default. */
export function setEchomapEnabled(on, w = typeof window !== 'undefined' ? window : null) {
  const N = native(w);
  if (!N || typeof N.echomapEnable !== 'function') return false;
  try { N.echomapEnable(!!on); } catch { return false; }
  E.enabled = !!on;
  if (!on) { E.state = 'off'; E.t = 0; }
  try { document.dispatchEvent(new CustomEvent('trollmap-echomap-state')); } catch (e) { /* no DOM */ }
  return true;
}

/** Called once as the page loads: in the app, read where the link is and listen for what comes. */
export function startEchomapDepth(w = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : null) {
  const N = native(w);
  if (!N || started) return false;
  started = true;
  E.here = true;
  try {
    const s = JSON.parse(N.echomapStatus() || '{}');
    E.enabled = s.enabled !== false;
    E.state = String(s.state || 'off');
    E.why = String(s.why || '');
    E.wifi = wifiFrom(s);
  } catch { E.enabled = true; }
  if (doc) doc.addEventListener('trollmap-echomap', (e) => onEchomapEvent(e.detail));
  return true;
}

/** For tests: back to the start. */
export function _resetEchomapForTest() {
  Object.assign(E, { here: false, enabled: false, state: 'off', why: '', depthM: NaN, tempC: NaN, lat: NaN, lon: NaN, t: 0, depthT: 0, pic: null, wifi: null,
                     track: [] });
  started = false;
}
