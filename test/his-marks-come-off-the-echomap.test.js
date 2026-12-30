// His marks come off the ECHOMAP by themselves, and the box goes to one by its number.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-26: "why can't i press mark and it get sent to the box... then i can say goto this waypoint... so i dont have
// to press mark on the echomap to see it there and also press mark on the app". The app (1.11, EchomapCore.java) hears the
// ECHOMAP say it made a waypoint and sends {kind: 'mark', t, uuid, no, lat, lon, depthM, tempC}.
//
// What these hold:
//   1. a mark is kept once, newest first, counted on from the last number ("yes 0076 was the next one"); a number the ECHOMAP
//      says wins; he can put the last one right and the counted ones before it that day follow;
//   2. the page keeps it, writes one MARK line into the day's log at the press's own time, and tells the panel once;
//   3. a typed number finds the newest mark with it, else the waypoint by that name in the GPX on the map;
//   4. the line to it: straight when it is ahead, else round his 61 m turn, straight in for 40 m, over it and on until his
//      lures have been over it ("however much line i have out minus about 5 feet");
//   5. the card says how far, which way, how deep, and what the chart says of the way there;
//   6. the panel: nothing steers before Follow on the card; the end of the line is not taken for the end of the day's piece,
//      also after a reload; what the box was on before is offered; a row is not redrawn by the numbers.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addMark, numberLast, marksOn, markName, markRest, markLogLine, findMark, loadMarks, saveMarks, goToRoute, goText, wayTo,
  waterAlong, compassWord, MARKS_KEY, START_NO, GO_RADIUS_M, GO_RUN_IN_M, GO_PAST_M, BOX_ARRIVE_M, pastForLures,
} from '../js/utils/echomap-marks.js';
import { FISHING_STYLE } from '../js/data/fishing-style-profile.js';
import { longestLeadFt } from '../js/modules/plan-popups.js';
import { onEchomapEvent, _resetEchomapForTest, markPlaceFrom, BOX_PLACE_MS } from '../js/modules/echomap-depth.js';
import { keepDay, keptDay } from '../js/utils/kept-day.js';

const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
const body = (name) => {
  const m = panel.match(new RegExp(`(?:async )?function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`));
  assert.ok(m, `function ${name}`);
  return m[0];
};
const T = new Date(2026, 11, 31, 9, 15, 0).getTime();
const ev = (id, dt, o = {}) => ({ type: 'echomap', kind: 'mark', t: T + dt * 1000, uuid: id, lat: 33.25, lon: -80, depthM: 6.83, tempC: 11.7, ...o });

describe('the list of his marks', () => {
  it('1. counts on from 0076, once each, newest first; a number the ECHOMAP says wins', () => {
    assert.equal(START_NO, 76);
    let r = addMark([], ev('a', 0));
    assert.equal(markName(r.mark), '0077');
    r = addMark(r.list, ev('b', 60));
    assert.deepEqual(r.list.map(markName), ['0078', '0077']);
    const again = addMark(r.list, ev('b', 61));
    assert.equal(again.added, false);
    assert.equal(again.list, r.list, 'the same press said twice changes nothing');
    const said = addMark(r.list, ev('c', 120, { no: 81 }));
    assert.deepEqual(said.list.map(markName), ['0081', '0078', '0077']);
    assert.equal(markName(addMark(said.list, ev('d', 180)).mark), '0082', 'and the count goes on from it');
    assert.equal(addMark([], { kind: 'mark', t: T }).mark, null, 'no id: not a mark');
  });

  it('1b. he puts the last one right; the counted ones before it that day follow, one that was said stays', () => {
    let list = [];
    for (const [id, dt, o] of [['z', -90000, {}], ['a', 0, { no: 90 }], ['b', 60, {}], ['c', 120, {}]]) list = addMark(list, ev(id, dt, o)).list;
    assert.deepEqual(list.map(markName), ['0092', '0091', '0090', '0077']);
    assert.deepEqual(numberLast(list, '95').map(markName), ['0095', '0094', '0090', '0077']);
    assert.equal(markName(addMark(numberLast(list, 95), ev('d', 180)).mark), '0096');
    assert.equal(numberLast(list, 'x'), list);
    assert.deepEqual(numberLast([], 5), []);
    assert.equal(marksOn(list, T).length, 3, "today's");
  });

  it('1c. a mark with no GPS that second is kept, and says so', () => {
    const { mark } = addMark([], ev('a', 0, { lat: undefined, lon: undefined }));
    assert.equal(markRest(mark), '22.4 ft · 9:15 AM · no GPS when it was marked');
    assert.equal(findMark([mark], '77'), null, 'nowhere to go');
  });

  it('2. the page keeps it and writes one line in the log, at the press', () => {
    const was = globalThis.localStorage, wasDoc = globalThis.document, store = new Map(), told = [], kept = [];
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
    globalThis.document = { dispatchEvent: (e) => told.push(e.type) };
    try {
      _resetEchomapForTest();
      onEchomapEvent(ev('e983c2d7-4f3e-47a4-abbc-752159835877', 0), (line, dir, t) => kept.push({ line, dir, t }));
      onEchomapEvent(ev('e983c2d7-4f3e-47a4-abbc-752159835877', 2), (line, dir, t) => kept.push({ line, dir, t }));
      assert.deepEqual(kept, [{ line: 'MARK 0077 33.25000,-80.00000 22.4ft 53.1F e983c2d7-4f3e-47a4-abbc-752159835877', dir: 'in', t: T }]);
      assert.equal(told.filter((x) => x === 'trollmap-echomap-mark').length, 1);
      assert.equal(loadMarks().length, 1);
      assert.ok(store.has(MARKS_KEY));
    } finally { globalThis.localStorage = was; globalThis.document = wasDoc; }
    assert.deepEqual(loadMarks({ getItem: () => '{broken' }), [], 'a broken store is an empty list');
    assert.equal(saveMarks([], { setItem() { throw new Error('full'); } }), false);
    assert.match(markLogLine({ uuid: 'u', no: 5, t: T }), /^MARK 0005 u$/);
  });

  it("2b. a mark the ECHOMAP has no place for takes the box's, when it is heard at the press", () => {
    const was = globalThis.localStorage, wasDoc = globalThis.document, store = new Map(), kept = [];
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
    globalThis.document = { dispatchEvent() {} };
    const keep = (line) => kept.push(line), none = { lat: undefined, lon: undefined, depthM: undefined, tempC: undefined };
    try {
      markPlaceFrom(() => ({ lat: 33.3, lon: -80.1 }));
      onEchomapEvent({ ...ev('a', 0, none), t: Date.now() - BOX_PLACE_MS - 1 }, keep);
      assert.equal(kept[0], 'MARK 0077 a', 'heard late: the boat has moved on');
      onEchomapEvent({ ...ev('b', 0, none), t: Date.now() - 2000 }, keep);
      assert.equal(kept[1], 'MARK 0078 33.30000,-80.10000 by-box b');
      assert.match(markRest(loadMarks()[0]), /the box's GPS$/);
      onEchomapEvent({ ...ev('c', 0), t: Date.now() - 1000 }, keep);
      assert.match(kept[2], /^MARK 0079 33\.25000,-80\.00000 22\.4ft/, "the ECHOMAP's own place first");
      markPlaceFrom(null);
      onEchomapEvent({ ...ev('d', 0, none), t: Date.now() }, keep);
      assert.equal(kept[3], 'MARK 0080 d');
    } finally { markPlaceFrom(null); globalThis.localStorage = was; globalThis.document = wasDoc; }
    assert.match(panel, /markPlaceFrom\(\(\) => \(S\.linkState === 'on' && S\.status\.fix \? \{ lat: S\.status\.lat, lon: S\.status\.lon \} : null\)\);/);
  });

  it('3. finds a number among the marks, the newest first, then in the GPX on the map', () => {
    let list = addMark([], ev('old', -900000, { no: 77, lat: 33.1 })).list;
    list = addMark(list, ev('new', 0, { no: 77 })).list;
    assert.equal(findMark(list, '77').uuid, 'new');
    const gpx = [{ name: '0072', lat: 33.2, lon: -80.1, time: '2025-06-01T12:00:00Z' }, { name: '0072', lat: 33.24, lon: -80.01, time: '2026-12-26T16:00:00Z', depthM: 8.2 }, { name: 'Ramp', lat: 1, lon: 1 }];
    assert.deepEqual(findMark(list, ' 72 ', gpx), { name: '0072', lat: 33.24, lon: -80.01, depthM: 8.2 });
    assert.equal(markName(findMark(list, '0072', gpx)), '0072');
    for (const t of ['', '71', 'Ramp', '7.2', '-72']) assert.equal(findMark(list, t, gpx), null, t);
  });
});

describe('the line to a mark', () => {
  const boat = { lat: 33.25, lon: -80 };
  const at = (m, deg) => ({ lat: 33.25 + (m * Math.cos((deg * Math.PI) / 180)) / 110540,
    lon: -80 + (m * Math.sin((deg * Math.PI) / 180)) / (111320 * Math.cos((33.25 * Math.PI) / 180)) });
  const P = (c) => ({ lat: c[1], lon: c[0] });
  const legs = (r) => r.slice(1).map((c, i) => wayTo(P(r[i]), P(c)));
  const off = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

  it('4. goes straight at one ahead, and over it', () => {
    const r = goToRoute(boat, 10, at(300, 20));
    assert.equal(r.length, 3);
    const [a, b] = legs(r);
    assert.ok(Math.abs(a.m - 300) < 1 && Math.abs(b.m - GO_PAST_M) < 0.5 && off(a.deg, b.deg) < 0.5);
    assert.equal(goToRoute(boat, null, at(300, 200)).length, 3, 'the way it is going not known: straight there');
    assert.equal(goToRoute(boat, 0, at(5, 0)), null, 'on it already');
  });

  it('4b. comes round his wide turn to one that is not ahead, wherever it is, and straight in over it', () => {
    for (const [m, d] of [[300, 90], [300, 180], [300, -100], [60, 120], [40, 90], [40, 180], [20, 170], [1500, 135]]) {
      const mark = at(m, d), r = goToRoute(boat, 0, mark), L = legs(r), what = `${m} m at ${d}`;
      assert.ok(wayTo(P(r[r.length - 2]), mark).m < 0.5, `${what}: over the mark`);
      assert.ok(L[L.length - 2].m >= GO_RUN_IN_M - 0.5, `${what}: straight in, ${L[L.length - 2].m}`);
      assert.ok(off(L[L.length - 1].deg, L[L.length - 2].deg) < 0.5, `${what}: on past it the same way`);
      assert.ok(off(L[0].deg, 0) < 9, `${what}: starts the way the boat is going`);
      for (let i = 1; i < L.length; i++) assert.ok(off(L[i].deg, L[i - 1].deg) < 16, `${what}: no sharp bend, ${off(L[i].deg, L[i - 1].deg)}`);
    }
    assert.equal(GO_RADIUS_M * 2, 61, 'his turn');
  });

  it("4c. goes on past it until his lures have been over it: his line out less the rods' 5 ft, the box done 8 m short", () => {
    assert.equal(FISHING_STYLE.rigging.rodsForwardFt, 5, 'his, 12/26');
    assert.equal(BOX_ARRIVE_M, 8, 'firmware route.h ARRIVE_M');
    assert.ok(Math.abs(pastForLures(120, 5) - (115 * 0.3048 + 8)) < 1e-9, '120 ft out: 115 ft back');
    assert.ok(Math.abs(pastForLures(100, 5) - (95 * 0.3048 + 8)) < 1e-9, '100 ft out: 95 ft back');
    assert.equal(pastForLures(40, 5), GO_PAST_M, 'never under GO_PAST_M');
    assert.equal(pastForLures(null, 5), GO_PAST_M);
    const on = pastForLures(120, 5);
    for (const [m, d] of [[300, 20], [300, 180], [40, 90]]) {
      const L = legs(goToRoute(boat, 10, at(m, d), { pastM: on }));
      assert.ok(Math.abs(L[L.length - 1].m - on) < 0.5, `${m} m at ${d}: on past it ${L[L.length - 1].m}`);
    }
  });

  it('5. the card says how far, which way, how deep and what the chart says', () => {
    const mark = { ...at(311, 47), depthM: 6.83 };
    const w = wayTo(boat, mark);
    assert.equal(goText(w, mark, { minFt: 14.2, closed: false }), "340 yd northeast, 22 ft of water when you marked it. The chart's shallowest on the way is 14 ft.");
    assert.match(goText(w, mark, { minFt: 3, closed: true }), /THE CHART SHOWS LAND OR NO WATER ON THE WAY\.$/);
    assert.match(goText({ m: 1609.34, deg: 350 }, {}, null), /^1\.00 mi north\. No chart on the map here, so the water on the way is not checked\.$/);
    assert.equal(compassWord(-91), 'west');
    const line = [[-80, 33.25], [-80, 33.252]];
    assert.deepEqual(waterAlong(line, ([, la]) => (la > 33.251 ? 12 : 30)), { minFt: 12, closed: false });
    assert.deepEqual(waterAlong(line, ([, la]) => (la > 33.251 ? NaN : 30)), { minFt: 30, closed: true });
    assert.deepEqual(waterAlong(line, () => NaN), { minFt: null, closed: true });
  });
});

describe('the panel takes him to it', () => {
  it('6. steers only from Follow on the card, laid again from where the boat is by then', () => {
    const askGo = body('askGoTo'), go = body('goToMark');
    assert.match(askGo, /yesLabel: 'Follow', yes: \(\) => goToMark\(m\)/);
    assert.doesNotMatch(askGo, /sendRoute|send\(/);
    assert.match(go, /r = wayToMark\(m\)/);
    assert.match(go, /await sendRoute\(r, \{ loop: false, label: `the line to \$\{name\}` \}\);/);
  });

  it('6b. its end is not the end of the piece, and what it was on is offered', () => {
    const on = body('onEvent');
    assert.ok(on.indexOf("ev.type === 'end' && S.goTo") > 0 && on.indexOf("ev.type === 'end' && S.goTo") < on.indexOf("ev.type === 'end')"));
    assert.match(body('pastMark'), /yesLabel: `Back on \$\{b\.name\}`, yes: \(\) => backToRoute\(\)/);
    assert.match(body('sendRoute'), /S\.goTo = S\.goToNext;[^\n]*\n  S\.goToNext = null;\n  if \(!S\.goTo\) S\.before = null;/, 'any other route ends it');
    assert.match(body('planSpeedNow'), /!S\.day \|\| S\.goTo \|\|/, 'the plan does not change the speed on the way');
    assert.match(body('checkSweep'), /if \(S\.goTo\) return;/);
    assert.match(body('turnHere'), /if \(S\.goTo\) \{ say\(/);
  });

  it('6c. after a reload on the way there, the day knows it is away', async () => {
    const store = new Map();
    const db = { ready: () => true, get: async (s, k) => store.get(k), put: async (s, r) => { store.set(r.key, r); } };
    const plan = { legs: [{ id: 'L1', runId: 'x', lengthM: 100, coordinates: [[-80, 33], [-80, 33.1]] }] };
    await keepDay(plan, { i: 0, stay: null, away: '0077' }, db);
    assert.deepEqual(await keptDay(plan, db), { i: 0, stay: null, away: '0077' });
    await keepDay(plan, { i: 0, stay: null }, db);
    assert.deepEqual(await keptDay(plan, db), { i: 0, stay: null });
    assert.match(body('resumeDay'), /if \(k\.away\) \{[\s\S]*S\.goTo = \{ name: k\.away \};[\s\S]*return;/);
  });

  it('6e. the line goes on until his lures have been over the mark, on the plan\'s longest line and never under 5 colours', () => {
    assert.match(body('leadForMark'), /Math\.max\(longestLeadFt\(plan\) \|\| FISHING_STYLE\.rigging\.maxLeadFt, FIVE_COLOURS_FT\)/);
    assert.match(panel, /const FIVE_COLOURS_FT = Math\.round\(5 \* 10 \* 3\.28084\);/);
    assert.match(body('wayToMark'), /pastM: pastForLures\(leadForMark\(\), FISHING_STYLE\.rigging\.rodsForwardFt\)/);
    assert.match(body('goToMark'), /leadFt: leadForMark\(\)/);
    assert.match(body('pastMark'), /Your lures should be over it now\. /);
    assert.doesNotMatch(body('pastMark'), /ft of line/, 'his line out is his guess: the card names no length');
    const plan = { legs: [{ id: 'L1', coordinates: [[-80, 33], [-80, 33.1]] }], savedTimeline: [
      { type: 'troll', legId: 'L1', rods: [{ rod: 'R1', lure: 'A', lead: 96 }, { rod: 'R5', lure: 'B', lead: 100 }] },
      { type: 'troll', legId: 'L2', rods: [{ rod: 'R1', lure: 'A', lead: 88 }] }, { type: 'transit', legId: 'L3' }] };
    assert.equal(longestLeadFt(plan), 100);
    assert.equal(longestLeadFt({ legs: [], savedTimeline: [{ type: 'troll', rods: [{ rod: 'R1', lure: 'A' }] }] }), null);
    assert.equal(longestLeadFt(null), null);
  });

  it('6d. the marks are first in More, and a row holds nothing that changes by itself', () => {
    assert.match(panel, /const MORE_FIRST = \['marks', 'markno'\];/);
    assert.match(panel, /\[\.\.\.MORE_FIRST, \.\.\.PARTS\.filter\(/);
    assert.doesNotMatch(panel.match(/const DOCK_PARTS = \[([^\]]*)\]/)[1], /mark/);
    const at0 = panel.indexOf("put('marks', "), row = panel.slice(at0, panel.indexOf("put('markno', ", at0));
    assert.doesNotMatch(row, /wayTo|distText/);
  });
});
