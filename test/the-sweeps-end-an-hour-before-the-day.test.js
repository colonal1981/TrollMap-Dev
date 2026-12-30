/**
 * test/the-sweeps-end-an-hour-before-the-day.test.js
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Moultrie, 12/30. 35 minutes behind the plan by noon (a 15-minute late start, about 21 minutes on a blue cat), then a
 * go-to to a school he had marked. Ryan: "I think for future planning we should have the sweeps end about an hour less
 * than the day planned. This gives time for things like this or for the 20 minutes I played with that catfish". That
 * day's plan left 27 minutes (420 against 393).
 *
 * What these hold:
 *   1. the hour is his number, said where it is kept;
 *   2. the Water tab lays the day into his window less his stops and that hour, for the reports' areas and the loop alike;
 *   3. a plan that ends an hour early is full, not short: no "unspent" warning until it leaves a leg more than the hour.
 *
 *   node --test test/the-sweeps-end-an-hour-before-the-day.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemblePlan, DAY_SPARE_MIN } from '../js/modules/plan-assemble.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the hour is his, and kept where it is said', () => {
  assert.equal(DAY_SPARE_MIN, 60);
  const s = src('js/modules/plan-assemble.js');
  assert.match(s, /have the sweeps end about an hour less\s*\n?\s*\*?\s*than the day planned/);
});

test('the Water tab lays the day short of his last hour, both ways it lays one', () => {
  const s = src('js/modules/plan-water-ui.js');
  assert.match(s, /function heldBackMin\(\) \{ return stopsWanted\(\) \* DEFAULT_STOP_MIN \+ DAY_SPARE_MIN; \}/);
  const lays = s.match(/windowMin: T\.windowMin, stopMin: [^,]+,/g) || [];
  assert.equal(lays.length, 2, 'the reports\' areas and the loop');
  for (const l of lays) assert.match(l, /stopMin: heldBackMin\(\),/);
  assert.match(s, /const budgetMin = Math\.max\(0, \(Number\(T\.windowMin\) \|\| 0\) - heldBackMin\(\)\);/,
    'the reach the areas are found in is the same budget');
  assert.doesNotMatch(s, /\} you have[:$]/, 'the card does not call the laid time all he has');
});

const lureByName = (n) => TACKLE_INVENTORY.find((l) => l.name === n) || null;
const LEG = { runId: 'wateree_lake#81', lengthM: 1800, depthFt: 28, maxRunDepthFt: 28,
              start: [-80.70, 34.35], end: [-80.68, 34.36],
              coordinates: [[-80.70, 34.35], [-80.69, 34.355], [-80.68, 34.36]],
              passes: [], speedMph: 2.0 };
const ROD = { id: 'R1', lure: 'MR Crankbait (6-12ft)', rig: 'fluoro', role: 'troll', leadFt: 80, runsDepthFt: [6, 12] };
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const day = (returnMin) => assemblePlan({
  candidates: [LEG], launch: [-80.71, 34.348], loadout: { rods: [ROD] }, deploy: { [LEG.runId]: { port: 'R1' } },
  stops: [], changes: [], launchTime: '06:00', returnTime: hm(360 + returnMin), usableAh: 80, lureByName,
});
const shortSaid = (plan) => (plan.warnings || []).filter((w) => /unspent/.test(w));

test('ending an hour early is a full day; only a leg more than that is short', () => {
  const ref = day(600);
  const est = ref.budget.estPlannedMin;
  const leg = Math.min(...ref.legs.filter((l) => l.type !== 'transit').map((l) => Number(l.estDurationMin)).filter((n) => n > 0));
  assert.ok(est > 0 && leg > 0);
  assert.equal(shortSaid(day(est + DAY_SPARE_MIN)).length, 0, 'back an hour early: what he asked for');
  assert.equal(shortSaid(day(est + DAY_SPARE_MIN + Math.floor(leg / 2))).length, 0, 'less than a leg past the hour');
  const short = shortSaid(day(est + DAY_SPARE_MIN + leg + 5));
  assert.equal(short.length, 1, 'a whole leg past the hour is still said');
  assert.match(short[0], /its last hour kept back/);
});
