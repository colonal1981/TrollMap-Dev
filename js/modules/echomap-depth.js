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
 */
import { keepLine } from '../utils/autopilot-log.js';

export const ECHO_STALE_MS = 10000;
const E = { here: false, enabled: false, state: 'off', why: '', depthM: NaN, tempC: NaN, lat: NaN, lon: NaN, t: 0, depthT: 0 };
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

/** One event from the app ({type: 'echomap', kind: 'state' | 'reading', ...}, native-shim.js). */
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
    if (Number.isFinite(ev.lat) && Number.isFinite(ev.lon)) { E.lat = ev.lat; E.lon = ev.lon; }
    if (E.state !== 'on') E.state = 'on';
    const line = echoLogLine(ev);
    if (line) keep(line, 'in', t);
  }
  try { document.dispatchEvent(new CustomEvent('trollmap-echomap-state')); } catch (e) { /* no DOM */ }
}

export function echomapState() { return { ...E }; }

/** The panel's words after "ECHOMAP": "depth 12.4 ft · water 64.5°F", or what it is doing. */
export function echomapLine(s = echomapState(), now = Date.now()) {
  if (!s.here) return '';
  if (!s.enabled) return 'depth off';
  const age = now - s.t;
  if (s.t && age < ECHO_STALE_MS) {
    const d = Number.isFinite(s.depthM) && now - s.depthT < ECHO_STALE_MS ? `depth ${feet(s.depthM).toFixed(1)} ft` : 'no depth (lost the bottom, or out of the water)';
    const t = Number.isFinite(s.tempC) ? ` · water ${fahrenheit(s.tempC).toFixed(1)}°F` : '';
    return d + t;
  }
  if (s.state === 'looking' || s.state === 'off') return 'waiting: the phone on its Wi-Fi (Garmin-…)';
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
  } catch { E.enabled = true; }
  if (doc) doc.addEventListener('trollmap-echomap', (e) => onEchomapEvent(e.detail));
  return true;
}

/** For tests: back to the start. */
export function _resetEchomapForTest() {
  Object.assign(E, { here: false, enabled: false, state: 'off', why: '', depthM: NaN, tempC: NaN, lat: NaN, lon: NaN, t: 0, depthT: 0 });
  started = false;
}
