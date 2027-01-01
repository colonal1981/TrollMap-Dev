// Personal use only, not for distribution or resale; not for navigation.
//
// HIS MARKS GO BACK ON THE UNIT WITH SEND THE PLAN (1/1/27). Ryan on Wateree, after his 12/30 Moultrie marks went from
// ActiveCaptain and the ECHOMAP: "This is why I wanted a better way to keep track of this stuff and better integration",
// "when I hit send the plan the gpx I get can have all those previous points and the new from the plan?", "I really only
// mark the things you just said. I don't create other waypoints normally", and "You can build that and how the app will
// handle it". The places here are made up, not his.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hisMarksOnWater, sameSpot, marksToAsk, markRecord, SAME_MARK_S, SAME_MARK_M, unitSnapshot, missingFromTheUnit,
  putBack }
  from '../js/modules/garmin-marks.js';
import { markedWaypoints } from '../js/utils/catch-waypoints.js';
import { markWaypoints } from '../js/modules/plan-tracks.js';
import { buildGPX } from '../js/utils/parsers.js';
import { marksForTheUnit, readyMarksForTheUnit, withHisMarks, slugOf, hisMarksReady } from '../js/modules/marks-for-the-unit.js';
import { state } from '../js/core/state.js';

// A made-up lake: water west of -80.5, land east of it.
const depthAt = ([lon]) => (lon < -80.5 ? 40 : null);
const kept = (name, time, lat, lon, label, depthFt, waterTempF) => ({
  key: `mark-${time}-${name}`, id: `mark-${time}-${name}`, kind: 'garmin_mark', label, name, time,
  lat, lon, depthFt, waterTempF,
});

test('his marks on the water: the kept ones with his answer, the heard ones once, land left out, oldest first', () => {
  const records = [
    kept('0009', '2026-12-30T17:52:00Z', 33.30, -80.60, 'fish_on_sonar', 49.0, 51.2),
    kept('0004', '2026-12-30T16:25:00Z', 33.31, -80.61, 'skip', 45.1, 50.8),
    kept('0001', '2026-12-30T15:00:00Z', 33.31, -80.40, 'missed_bite', 20, 51),   // off the water
    { kind: 'plan', lat: 33.3, lon: -80.6, time: '2026-12-30T15:00:00Z' },          // not a mark
  ];
  const heard = [
    // the phone's reading of 0004: the ECHOMAP's second, the same place
    { uuid: 'a1', t: Date.parse('2026-12-30T16:25:31Z'), lat: 33.31, lon: -80.61, depthM: 13.75, tempC: 10.44 },
    // one never dropped from a GPX (12/30's five are like this)
    { uuid: 'b2', t: Date.parse('2026-12-30T19:08:30Z'), lat: 33.32, lon: -80.62, depthM: 16.31, tempC: 10.78 },
  ];
  const got = hisMarksOnWater(records, heard, (lon, lat) => depthAt([lon, lat]) != null);
  assert.deepEqual(got.map((m) => [m.label, Math.round(m.epochS)]), [
    ['skip', Date.parse('2026-12-30T16:25:00Z') / 1000],
    ['fish_on_sonar', Date.parse('2026-12-30T17:52:00Z') / 1000],
    [null, Date.parse('2026-12-30T19:08:30Z') / 1000],
  ]);
  assert.equal(got[2].depthFt, 53.5);
  assert.equal(got[2].waterTempF, 51.4);
  assert.equal(got[2].uuid, 'b2');
});

test('one mark read twice is under a minute and 15 m apart; two marks a minute apart at 2 mph are not', () => {
  assert.equal(SAME_MARK_S, 60);
  assert.equal(SAME_MARK_M, 15);
  const a = { time: '2026-12-30T16:25:00Z', lat: 33.31, lon: -80.61 };
  assert.ok(sameSpot(a, { epochS: Date.parse('2026-12-30T16:25:31Z') / 1000, lat: 33.31005, lon: -80.61 }));
  // 54 m on, a minute later
  assert.ok(!sameSpot(a, { epochS: Date.parse('2026-12-30T16:26:00Z') / 1000, lat: 33.31049, lon: -80.61 }));
  assert.ok(!sameSpot(a, { time: '2026-12-30T16:25:10Z', lat: 33.3106, lon: -80.61 }));
});

test('on the unit: named for when, the comment says what, the time, depth and water as his ECHOMAP writes them', () => {
  const wps = markWaypoints([
    { lat: 33.31, lon: -80.61, epochS: Date.UTC(2026, 11, 30, 16, 25, 31) / 1000, label: 'fish_on_sonar', depthFt: 45.1, waterTempF: 50.8 },
    { lat: 33.32, lon: -80.62, epochS: Date.UTC(2026, 11, 30, 16, 25, 50) / 1000, label: null, depthFt: 49, waterTempF: 51.2 },
    { lat: 33.33, lon: -80.63, epochS: Date.UTC(2026, 11, 30, 17, 0, 0) / 1000, label: 'missed_bite', depthFt: 102, waterTempF: 51 },
  ]);
  const d = new Date(Date.UTC(2026, 11, 30, 16, 25, 31));
  const p2 = (n) => String(n).padStart(2, '0');
  const first = `${p2(d.getMonth() + 1)}${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())}`;
  assert.equal(wps[0].name, first);
  assert.equal(wps[1].name, `${first}b`, 'two in one minute are two names');
  for (const w of wps) assert.ok(w.name.length <= 10 && w.cmt.length <= 20 && w.hisMark);
  assert.equal(wps[0].cmt, 'Sonar 45ft 51F');
  assert.equal(wps[1].cmt, 'Mark 49ft 51F');
  assert.equal(wps[2].cmt, 'Miss 102ft 51F');
  assert.equal(wps[0].time, '2026-12-30T16:25:31Z');
  assert.equal(wps[0].depthM, 13.75);
  assert.equal(wps[0].tempC, 10.44);
  assert.equal(wps[0].sym, 'Fishing Area');
});

test('the GPX: his marks carry <time> and the gpxx depth and water; the plan\'s own points are written as before', () => {
  const [mark] = markWaypoints([{ lat: 33.31, lon: -80.61, epochS: Date.UTC(2026, 11, 30, 16, 25, 31) / 1000,
    label: 'hazard', depthFt: 20, waterTempF: 50 }]);
  const launch = { name: 'Launch', lat: 33.3, lon: -80.6, sym: 'Boat Ramp', role: 'launch_ramp', scoutWaypoint: true };
  const gpx = buildGPX({ waypoints: [launch, mark], tracks: [] });
  const wpts = gpx.split('<wpt ').slice(1);
  assert.ok(!/<time>|WaypointExtension/.test(wpts[0]), 'the launch as before');
  assert.match(wpts[1], /<time>2026-12-30T16:25:31Z<\/time>/);
  assert.match(wpts[1], /<type>MARK<\/type>/);
  assert.match(wpts[1], /<cmt>Hazard 20ft 50F<\/cmt>/);
  assert.match(wpts[1], /<gpxx:WaypointExtension><gpxx:Temperature>10<\/gpxx:Temperature><gpxx:Depth>6.1<\/gpxx:Depth><\/gpxx:WaypointExtension>/);
});

test('coming home again under the app\'s name and ActiveCaptain\'s minute, a kept mark is not asked about twice', () => {
  const w = { name: '0004', time: '2026-12-30T16:25:31Z', lat: 33.31, lon: -80.61, depthM: 13.75, tempC: 10.44 };
  const rec = markRecord(w, 'fish_on_sonar');
  const back = { name: '1230 1125', time: '2026-12-30T16:25:00Z', lat: 33.31, lon: -80.61, depthM: 13.75, tempC: 10.44 };
  const other = { name: '0005', time: '2026-12-30T18:00:00Z', lat: 33.35, lon: -80.65 };
  const ask = marksToAsk([back, other], { known: [rec] });
  assert.deepEqual(ask.map((x) => x.name), ['0005']);
});

test('what the unit holds: an ActiveCaptain export is all of it; only marks made before it and missing from it go back', () => {
  const wps = [
    { name: '0043', sym: 'Fishing Area', time: '2026-11-15T18:50:36Z', lat: 33.31, lon: -80.61 },
    { name: '0004', sym: 'Fishing Area', time: '2027-01-01T16:13:31Z', lat: 33.32, lon: -80.62 },
    { name: 'Launch', sym: 'Boat Ramp', time: '2027-01-01T14:26:47Z', lat: 33.30, lon: -80.60 },
  ];
  // His 1/1 file: the plan's launch came back with a time of its own, and is the app's, not a mark.
  assert.deepEqual(markedWaypoints(wps).marked.map((w) => w.name), ['0043', '0004']);
  assert.deepEqual(markedWaypoints(wps).loaded.map((w) => w.name), ['Launch']);
  assert.equal(unitSnapshot('<gpx creator="TrollMap GPX Studio">', wps), null, 'only his unit\'s own export');
  const snap = unitSnapshot('<gpx creator="ActiveCaptain" version="1.1">', wps, new Date('2027-01-01T22:30:00Z'));
  assert.equal(snap.marks.length, 2);
  const mine = [
    { epochS: Date.parse('2026-11-15T18:50:36Z') / 1000, lat: 33.31, lon: -80.61 },   // still on the unit
    { epochS: Date.parse('2026-12-30T16:25:31Z') / 1000, lat: 33.33, lon: -80.63 },   // 12/30: gone from it
    { epochS: Date.parse('2027-01-02T15:00:00Z') / 1000, lat: 33.34, lon: -80.64 },   // made since: on it
  ];
  assert.deepEqual(missingFromTheUnit(mine, snap).map((m) => m.lat), [33.33]);
  assert.deepEqual(missingFromTheUnit(mine, null), [], 'no export seen, none');
  // Send the plan carried the lost one: it counts as on the unit again, once, and the export's time is kept
  const file = markWaypoints([{ epochS: mine[1].epochS, lat: 33.33, lon: -80.63, label: 'skip' }]);
  const after = putBack(snap, [{ name: 'Launch', sym: 'Boat Ramp' }, ...file]);
  assert.equal(after.marks.length, 3);
  assert.equal(after.savedAt, snap.savedAt);
  assert.deepEqual(missingFromTheUnit(mine, after), [], 'the next file does not carry it again');
  assert.equal(putBack(after, file), after, 'already there, nothing changes');
});

test('the app: worked out when the day is laid, added to the file Send the plan saves, the map left alone', () => {
  state.GARMIN_MARKS = [kept('0009', '2026-12-30T17:52:00Z', 33.30, -80.60, 'fish_on_sonar', 49.0, 51.2),
                        kept('0001', '2026-12-30T15:00:00Z', 33.31, -80.40, 'missed_bite', 20, 51),
                        kept('0043', '2026-11-15T18:50:36Z', 33.31, -80.61, 'skip', 28.8, 62.7)];
  // his last export: 0043 still on the unit, 0009 not
  state.UNIT_MARKS_SEEN = { kind: 'unit_marks', savedAt: '2027-01-01T22:30:00Z',
    marks: [{ epochS: Date.parse('2026-11-15T18:50:36Z') / 1000, lat: 33.31, lon: -80.61 }] };
  const plan = { meta: { slug: 'made_up_lake', water: 'Made Up Lake' }, legs: [] };
  assert.equal(slugOf(plan), 'made_up_lake');
  assert.equal(marksForTheUnit(state.GARMIN_MARKS, [], null, state.UNIT_MARKS_SEEN).length, 0, 'no chart, no marks');
  assert.equal(marksForTheUnit(state.GARMIN_MARKS, [], depthAt, null).length, 0, 'no export seen, no marks');
  assert.equal(readyMarksForTheUnit(plan, depthAt), 1);
  const panelSrc = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
  assert.match(panelSrc, /state\.UNIT_MARKS_SEEN = putBack\(state\.UNIT_MARKS_SEEN, data\.waypoints\);\s+saveUnitSnapshot/);
  assert.doesNotMatch(panelSrc, /in the Catch tab and the next one/, 'he does not drop GPX files in the Catch tab any more');
  assert.equal(hisMarksReady(plan), 1);
  const data = { waypoints: [{ name: 'Launch', lat: 33.3, lon: -80.6 }], tracks: [] };
  const out = withHisMarks(data, plan);
  assert.equal(out.waypoints.length, 2);
  assert.equal(data.waypoints.length, 1, 'the map keeps its own');
  // another water's plan gets none of them
  assert.equal(withHisMarks(data, { meta: { slug: 'another_lake' } }), data);
  const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
  assert.match(panel, /downloadGpx\(data, gpxFileName\(window\._planV2\)\)/);
  assert.match(panel, /const data = withHisMarks\(state\.DATA, window\._planV2\)/);
  for (const [f, re] of [['../js/modules/plan-water-ui.js', /readyMarksForTheUnit\(r\.plan, T\.depthAt\)/],
                         ['../js/modules/smart-plan-v2-wiring.js', /readyMarksForTheUnitLater\(r\.plan\)/],
                         ['../js/modules/plan-builder.js', /readyMarksForTheUnitLater\(planBack\)/],
                         ['../js/main.js', /readyMarksForTheUnitLater\(plan\)/]]) {
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), re, f);
  }
  const drop = readFileSync(new URL('../js/modules/catch-journal.js', import.meta.url), 'utf8');
  assert.match(drop, /const snap = unitSnapshot\(gpxText, read\);/);
  state.GARMIN_MARKS = [];
  state.UNIT_MARKS_SEEN = undefined;
});
