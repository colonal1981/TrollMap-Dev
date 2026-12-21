// The Fish button's presses in the day log are the catch drop's marks (12/21). Ryan, home from Moultrie with no GPX:
// "do i just add the fish pics to the journal since there is no gpx?", then "yeah go ahead and build both of those".
// The lines below are his 12/21 day log's own (trollmap_autopilot_log_2026-12-21 (12).txt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDayLog, logDay, fishPresses, marksFromDayLogs, SAME_BITE_S, SAME_BITE_M } from '../js/utils/fish-press-marks.js';
import { fishLogLine } from '../js/utils/fish-mode.js';
import { groupPhotosByWaypoint, waypointReadings } from '../js/utils/catch-waypoints.js';

const STRIPER = '13:13:21.675 FISH on 33.25929,-79.99845 49.5ft 53.8F';
const BLUE_CAT = '14:29:55.866 FISH on 33.24186,-80.00448 45.8ft 53.9F';
const DAY = { y: 2026, m: 12, d: 21 };
const at = (h, mi, s, ms = 0) => new Date(2026, 11, 21, h, mi, s, ms).getTime();

test('the day logs are known by name, the battery log and other files are not', () => {
  for (const n of ['trollmap_autopilot_log_2026-12-21.txt', 'trollmap_autopilot_log_2026-12-21 (12).txt',
    'trollmap_autopilot_log_2026-12-21_2.txt']) assert.equal(isDayLog(n), true, n);
  for (const n of ['trollmap_battery_log_2026-12-21.csv', 'echomap_cols_20261221_091326.bin', 'PXL_20261221_181530123.jpg',
    'trollmap_autopilot_log_2026-12-210.txt', '21DEC2026_FISH.GPX']) assert.equal(isDayLog(n), false, n);
  assert.deepEqual(logDay('trollmap_autopilot_log_2026-12-21 (12).txt'), DAY);
});

test('a press is a mark: the time on the log day, the ECHOMAP place, depth in metres and water in C', () => {
  const [p] = fishPresses(`13:13:20.100 > H\n${STRIPER}\n13:13:22.000 FISH off`, DAY, 'log (12).txt');
  assert.equal(Date.parse(p.time), at(13, 13, 21, 675));
  assert.equal(p.lat, 33.25929);
  assert.equal(p.lon, -79.99845);
  assert.deepEqual(waypointReadings(p), { depthFt: 49.5, waterTempF: 53.8 });
  assert.equal(p.source, 'fish_press');
  assert.equal(p.name, 'Fish 13:13');
  assert.equal(p.file, 'log (12).txt');
});

test('FISH off is not a press, and a press with no place is still one', () => {
  const ps = fishPresses('08:58:00.000 FISH off\n09:40:02.500 FISH on\n', DAY);
  assert.equal(ps.length, 1);
  assert.equal(ps[0].lat, null);
  assert.equal(ps[0].depthM, null);
  assert.equal(Date.parse(ps[0].time), at(9, 40, 2, 500));
});

test('what the panel writes is what the drop reads (fishLogLine)', () => {
  const line = `10:00:00.000 ${fishLogLine({ lat: 34.37544, lon: -80.73054, depthM: 9.6, tempC: 13.7 })}`;
  const [p] = fishPresses(line, DAY);
  assert.equal(p.lat, 34.37544);
  assert.equal(p.lon, -80.73054);
  assert.ok(Math.abs(p.depthM - 9.6) < 0.02);
  assert.ok(Math.abs(p.tempC - 13.7) < 0.05);
});

test('each press once across the day saves, each save holding the day so far', () => {
  const logs = [
    { name: 'trollmap_autopilot_log_2026-12-21 (10).txt', text: `${STRIPER}\n` },
    { name: 'trollmap_autopilot_log_2026-12-21 (11).txt', text: `${STRIPER}\n${BLUE_CAT}\n` },
    { name: 'trollmap_autopilot_log_2026-12-21 (12).txt', text: `${STRIPER}\n${BLUE_CAT}\n` },
  ];
  const r = marksFromDayLogs(logs);
  assert.equal(r.presses, 2);
  assert.deepEqual(r.marks.map((m) => m.name), ['Fish 13:13', 'Fish 14:29']);
});

test(`a GPX waypoint for the same bite (within ${SAME_BITE_S} s and ${SAME_BITE_M} m) wins; another one does not`, () => {
  const logs = [{ name: 'trollmap_autopilot_log_2026-12-21.txt', text: `${STRIPER}\n${BLUE_CAT}\n` }];
  // 21DEC2026_FISH.GPX, written from these lines with whole seconds.
  const same = [{ time: '2026-12-21T18:13:21Z', lat: 33.25929, lon: -79.99845 }];
  const r = marksFromDayLogs(logs, same.map((w) => ({ ...w, time: new Date(at(13, 13, 21)).toISOString() })));
  assert.equal(r.sameAsGpx, 1);
  assert.deepEqual(r.marks.map((m) => m.name), ['Fish 14:29']);
  const away = [{ time: new Date(at(13, 13, 21)).toISOString(), lat: 33.26929, lon: -79.99845 }];  // about 1.1 km north
  assert.equal(marksFromDayLogs(logs, away).marks.length, 2);
  const later = [{ time: new Date(at(13, 13, 40)).toISOString(), lat: 33.25929, lon: -79.99845 }];
  assert.equal(marksFromDayLogs(logs, later).marks.length, 2);
});

test('the photos after a press are its catch, lure shot first, as after a waypoint', () => {
  const { marks } = marksFromDayLogs([{ name: 'trollmap_autopilot_log_2026-12-21.txt', text: `${STRIPER}\n${BLUE_CAT}\n` }]);
  const photo = (name, ms) => ({ file: { name }, timestamp: ms / 1000 });
  const photos = [photo('lure1.jpg', at(13, 15, 40)), photo('board1.jpg', at(13, 16, 30)),
    photo('lure2.jpg', at(14, 33, 10)), photo('board2.jpg', at(14, 34, 5))];
  const g = groupPhotosByWaypoint(photos, marks);
  assert.equal(g.catches.length, 2);
  assert.equal(g.unanchored.length, 0);
  assert.deepEqual(g.catches.map((c) => [c.waypoint.name, c.lure.file.name, c.board.file.name]),
    [['Fish 13:13', 'lure1.jpg', 'board1.jpg'], ['Fish 14:29', 'lure2.jpg', 'board2.jpg']]);
});

test('the catch drop reads the day logs and the trip folder, and leaves the sonar alone', () => {
  const src = readFileSync(new URL('../js/modules/catch-journal.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ isDayLog, marksFromDayLogs \} from '\.\.\/utils\/fish-press-marks\.js';/);
  assert.match(src, /return isPhotoFile\(f\) \|\| isGpxFile\(f\) \|\| isDayLog\(f\?\.name\);/);
  assert.match(src, /presses = marksFromDayLogs\(logs, waypoints\);/);
  assert.match(src, /const toLabel = haveMarks \? await collectMarks/);
  assert.match(src, /id="nightlyTripInput" type="file" webkitdirectory/);
  assert.match(src, /accept="image\/\*,\.gpx,\.txt"/);
  assert.doesNotMatch(src, /const photoFiles = files\.filter\(f => !isGpxFile\(f\)\);/);
});
