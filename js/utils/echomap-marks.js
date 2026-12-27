/**
 * echomap-marks.js -- the waypoints he makes with Mark on the ECHOMAP, in TrollMap by themselves, and the line to one.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-26: "why can't i press mark and it get sent to the box... then i can say goto this waypoint... so i dont
 * have to press mark on the echomap to see it there and also press mark on the app". That night the laptop heard the
 * ECHOMAP say so over its own Wi-Fi each time he pressed Mark (0074, 0075, and one more after a restart with nothing but
 * TrollMap on it). It says which waypoint, by the id its GPX carries, not where; so the app (1.11, EchomapCore.java) sends
 * it on with the ECHOMAP's own position, depth and water that second:
 *     {type: 'echomap', kind: 'mark', t, uuid, no, lat, lon, depthM, tempC}
 *
 * THE NUMBER. The ECHOMAP said its last waypoint's number only while a second ECHOMAP was on its network, and not with
 * TrollMap alone ("so it only gets the number if it thinks its talking to another echomap"). So a mark is counted on from
 * the last one here, from 0076, the last he made that night (START_NO); and he can put the last one right (a waypoint made
 * with TrollMap off is one it did not count). A number the ECHOMAP does say is taken over the count.
 *
 * GOING TO ONE is a line the box follows, not a heading: he picks it by its number, never by a tap on the map ("do you
 * not understand how small the map is on a phone"). The box goes round his wide turn when the mark is not ahead, runs
 * straight at it, over it and on a little, and then holds that heading ("When you are navigating me to a waypoint where
 * fish were we have to be a lot closer than we are").
 *
 * Kept on this phone (localStorage), the last KEEP of them. Everything but load/save is pure.
 */

export const MARKS_KEY = 'trollmap-echomap-marks';
export const KEEP = 300;
/** The last waypoint on his ECHOMAP when this was built, 12/26 at 8:10 PM: "yes 0076 was the next one". */
export const START_NO = 76;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);

// ── THE LIST ─────────────────────────────────────────────────────────────────────────────────────

const newestNumbered = (list) => (list || []).reduce((a, m) => (fin(m.no) && (!a || m.t > a.t) ? m : a), null);

/**
 * One mark from the app into the list (newest first, a new array). A mark already there (the same id) is not added again,
 * but takes a number the ECHOMAP said. Returns {list, mark, added}.
 */
export function addMark(list, ev) {
  const old = Array.isArray(list) ? list : [];
  const uuid = String((ev && ev.uuid) || '');
  if (!uuid) return { list: old, mark: null, added: false };
  const said = Number(ev.no) > 0 ? Number(ev.no) : null;
  const was = old.find((m) => m.uuid === uuid);
  if (was) {
    if (said == null || was.no === said) return { list: old, mark: was, added: false };
    const mark = { ...was, no: said, how: 'said' };
    return { list: old.map((m) => (m === was ? mark : m)), mark, added: false };
  }
  const last = newestNumbered(old);
  const mark = { uuid, t: fin(ev.t) ? ev.t : Date.now(), no: said != null ? said : (last ? last.no : START_NO) + 1,
                 how: said != null ? 'said' : 'counted' };
  if (fin(ev.lat) && fin(ev.lon)) { mark.lat = ev.lat; mark.lon = ev.lon; if (ev.by) mark.by = String(ev.by); }
  if (fin(ev.depthM)) mark.depthM = ev.depthM;
  if (fin(ev.tempC)) mark.tempC = ev.tempC;
  return { list: [mark, ...old].sort((a, b) => b.t - a.t).slice(0, KEEP), mark, added: true };
}

const sameDay = (a, b) => { const x = new Date(a), y = new Date(b); return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate(); };

/**
 * He says what number the last mark is. The ones before it that day which TrollMap only counted count back from it, down
 * to one whose number was said (by the ECHOMAP or by him).
 */
export function numberLast(list, no) {
  const n = Math.round(Number(no));
  if (!Array.isArray(list) || !list.length || !(n > 0 && n < 10000)) return list;
  const day = list[0].t;
  let k = n, open = true;
  return list.map((m, i) => {
    if (i === 0) return { ...m, no: n, how: 'his' };
    if (open && (!sameDay(m.t, day) || m.how === 'said' || m.how === 'his' || k <= 1)) open = false;
    if (!open) return m;
    k -= 1;
    return { ...m, no: k, how: 'counted' };
  });
}

export const marksOn = (list, now = Date.now()) => (list || []).filter((m) => sameDay(m.t, now));

const pad4 = (n) => String(n).padStart(4, '0');
export function clockText(t) {
  const d = new Date(t), h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "0076" as the ECHOMAP shows it, or a GPX waypoint's own name. */
export const markName = (m) => (m && fin(m.no) ? pad4(m.no) : String((m && m.name) || 'the mark'));

/** The rest of a mark's row: "22.4 ft · 8:10 PM". */
export function markRest(m) {
  const p = [];
  if (fin(m.depthM)) p.push(`${(m.depthM * 3.28084).toFixed(1)} ft`);
  if (fin(m.t)) p.push(clockText(m.t));
  if (!fin(m.lat)) p.push('no GPS when it was marked');
  else if (m.by === 'box') p.push("the box's GPS");
  return p.join(' · ');
}

/** The day log's line: "MARK 0076 33.25010,-80.00120 22.4ft 53.1F e983c2d7-...". */
export function markLogLine(m) {
  const p = ['MARK', markName(m)];
  if (fin(m.lat) && fin(m.lon)) p.push(`${m.lat.toFixed(5)},${m.lon.toFixed(5)}`);
  if (fin(m.depthM)) p.push(`${(m.depthM * 3.28084).toFixed(1)}ft`);
  if (fin(m.tempC)) p.push(`${(m.tempC * 9 / 5 + 32).toFixed(1)}F`);
  if (m.by) p.push(`by-${m.by}`);
  p.push(m.uuid);
  return p.join(' ');
}

/**
 * The waypoint he means by a number: "72" and "0072" are 0072. The newest mark with it, else one by that name in the GPX
 * on the map (`waypoints`: {lat, lon, name, time}; the newest again). Only one with a place. Null for none.
 */
export function findMark(list, text, waypoints = []) {
  const s = String(text == null ? '' : text).trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  const hit = (list || []).filter((m) => m.no === n && fin(m.lat)).sort((a, b) => b.t - a.t)[0];
  if (hit) return hit;
  const w = (waypoints || []).filter((x) => x && /^\d{1,4}$/.test(String(x.name || '').trim()) && Number(x.name) === n
    && fin(Number(x.lat)) && fin(Number(x.lon)));
  if (!w.length) return null;
  const at = (x) => Date.parse(x.time || '') || 0;
  const g = w.reduce((a, b) => (at(b) > at(a) ? b : a));
  return { name: pad4(n), lat: Number(g.lat), lon: Number(g.lon), ...(fin(g.depthM) ? { depthM: g.depthM } : {}) };
}

export function loadMarks(store = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { const v = JSON.parse((store && store.getItem(MARKS_KEY)) || '[]'); return Array.isArray(v) ? v.filter((m) => m && m.uuid && fin(m.t)) : []; }
  catch { return []; }
}
export function saveMarks(list, store = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { store.setItem(MARKS_KEY, JSON.stringify(list)); return true; } catch { return false; }
}

// ── THE LINE TO IT ───────────────────────────────────────────────────────────────────────────────

/** Half his turn, 61 m across, that his lines come round on (plan-turns.js TURNAROUND_M). */
export const GO_RADIUS_M = 30.5;
/** A mark within this of the way the boat is going is ahead: straight at it (plan-turns.js FROM_DEG). */
export const GO_AHEAD_DEG = 30;
/** Straight for this long before the mark, so the boat is on the line when it gets there. Mine. */
export const GO_RUN_IN_M = 40;
/** On past the mark by at least this, so the box is still on the line over it. Mine. */
export const GO_PAST_M = 30;
/** The box is done with a line this far before its end (firmware route.h ARRIVE_M). */
export const BOX_ARRIVE_M = 8;

/**
 * How far past the mark the line to it goes, so the box is done with it (and says "Past") once his lures have been over
 * the mark: they are his line out less the rods' 5 ft behind the boat (his, 12/26), and the box is done 8 m short of the
 * end. Never under GO_PAST_M. `leadFt`: the line out; `rodsForwardFt`: how far forward the rods sit.
 */
export function pastForLures(leadFt, rodsForwardFt = 0) {
  const backM = Math.max(0, (Number(leadFt) || 0) - (Number(rodsForwardFt) || 0)) * 0.3048;
  return Math.max(GO_PAST_M, backM + BOX_ARRIVE_M);
}

const M_LAT = 110540.0;
const mLon = (lat) => 111320.0 * Math.cos((lat * Math.PI) / 180);
const rad = (d) => (d * Math.PI) / 180;
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const wrap360 = (d) => ((d % 360) + 360) % 360;
const u = (deg) => [Math.sin(rad(deg)), Math.cos(rad(deg))];

/** How far and which way from the boat: {m, deg (true)}. */
export function wayTo(boat, mark) {
  const x = (mark.lon - boat.lon) * mLon(boat.lat), y = (mark.lat - boat.lat) * M_LAT;
  return { m: Math.hypot(x, y), deg: wrap360((Math.atan2(x, y) * 180) / Math.PI) };
}
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compassWord = (deg) => COMPASS[Math.round(wrap360(deg) / 45) % 8];

/**
 * The route to a mark from where the boat is and the way it is going (`courseDeg`, true; null: not known, straight there).
 * Ahead: straight. Not ahead: on a little if it must, round a GO_RADIUS_M turn to the shorter side, and straight in for at
 * least GO_RUN_IN_M. Then over it and on past it: `o.pastM` (pastForLures()), GO_PAST_M when not given.
 * [[lon, lat], ...], or null when the boat is on it already.
 */
export function goToRoute(boat, courseDeg, mark, o = {}) {
  const R = o.radiusM || GO_RADIUS_M, k = mLon(boat.lat);
  const w = wayTo(boat, mark);
  if (!(w.m >= 10)) return null;
  const M = [(mark.lon - boat.lon) * k, (mark.lat - boat.lat) * M_LAT];
  const out = (pts) => pts.map(([x, y]) => [boat.lon + x / k, boat.lat + y / M_LAT]);
  const onPast = Number(o.pastM) > 0 ? Number(o.pastM) : GO_PAST_M;
  const past = (h) => [M[0] + u(h)[0] * onPast, M[1] + u(h)[1] * onPast];
  if (!fin(courseDeg) || Math.abs(wrap180(w.deg - courseDeg)) <= GO_AHEAD_DEG) return out([[0, 0], M, past(w.deg)]);
  let best = null;
  for (const side of [1, -1]) {
    for (let lead = 0; lead <= 400; lead += 10) {
      const E = [u(courseDeg)[0] * lead, u(courseDeg)[1] * lead];
      const c = u(courseDeg + side * 90), C = [E[0] + c[0] * R, E[1] + c[1] * R];
      const dx = M[0] - C[0], dy = M[1] - C[1], d = Math.hypot(dx, dy);
      if (d <= R) continue;
      const T = Math.sqrt(d * d - R * R);
      if (T < GO_RUN_IN_M) continue;
      // the heading off the turn that runs straight at the mark, and how far round that is
      const h = (Math.atan2(dx, dy) * 180) / Math.PI + side * ((Math.atan2(R, T) * 180) / Math.PI);
      const round = wrap360(side * (h - courseDeg));
      const total = lead + R * rad(round) + T;
      if (!best || total < best.total) {
        const n = Math.max(2, Math.ceil(round / 15)), pts = [[0, 0]];
        if (lead > 0) pts.push(E);
        for (let i = 1; i <= n; i++) {
          const v = u(courseDeg + (side * round * i) / n - side * 90);
          pts.push([C[0] + v[0] * R, C[1] + v[1] * R]);
        }
        best = { total, pts: [...pts, M, past(h)] };
      }
      break;
    }
  }
  return best ? out(best.pts) : out([[0, 0], M, past(w.deg)]);
}

/** The chart along a route: {minFt, closed}: the shallowest water on it, and whether any of it is land or off the chart. */
export function waterAlong(coords, shallowAt, stepM = 5) {
  let minFt = Infinity, closed = false;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const m = Math.hypot((b[0] - a[0]) * mLon(a[1]), (b[1] - a[1]) * M_LAT), n = Math.max(1, Math.ceil(m / stepM));
    for (let t = 0; t <= n; t++) {
      const v = shallowAt([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]);
      if (!fin(v)) closed = true; else if (v < minFt) minFt = v;
    }
  }
  return { minFt: Number.isFinite(minFt) ? minFt : null, closed };
}

/** The card's second line: how far, which way, how deep it was, and what the chart says of the way there. */
export function goText(way, mark, water) {
  const far = way.m < 402 ? `${Math.round(way.m * 1.09361)} yd` : `${(way.m / 1609.34).toFixed(2)} mi`;
  const deep = fin(mark.depthM) ? `, ${(mark.depthM * 3.28084).toFixed(0)} ft of water when you marked it` : '';
  const chart = !water ? ' No chart on the map here, so the water on the way is not checked.'
    : water.closed ? ' THE CHART SHOWS LAND OR NO WATER ON THE WAY.'
      : ` The chart's shallowest on the way is ${Math.round(water.minFt)} ft.`;
  return `${far} ${compassWord(way.deg)}${deep}.${chart}`;
}
