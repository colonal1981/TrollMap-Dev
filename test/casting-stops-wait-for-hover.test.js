// CASTING STOPS WAIT FOR HOVER. Ryan, 2026-12-27: "until we get hover and going straight into casting stops i will
// probably keep skipping them"; 2026-12-28: "We can drop the casting spots for now". His Dec 30 Moultrie plans each
// came back with two stop-and-casts the model chose (a ledge at 42 ft, one at 26 ft), timed into a day he would not
// stop on. So a day has no stop unless he asks: a number in the Stop-and-casts box, or a cast spot he ticked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopsSkipped, buildPlanRequest, planArgsFrom, timeBudgetBlock } from '../js/modules/plan-prompt.js';

const CANDS = [{
  runId: 'w#1', runIndex: 1, lengthM: 2500, depthFt: 24,
  start: [-80.72, 34.38], end: [-80.7, 34.38], coordinates: [[-80.72, 34.38], [-80.7, 34.38]],
  passes: [{ id: 'w#1:p0', atM: 900, type: 'ledge', offM: 7, weight: 3, at: [-80.71, 34.38],
             what: 'ledge, 5.9 ft drop', depthFt: 42, worthFishing: true }],
}];
const COMMON = { water: 'Lake Moultrie, SC', ramp: 'Short Stay', date: '2026-12-30', launchTime: '10:00',
                 returnTime: '17:00', species: ['Striped Bass'], conditions: {}, tackle: ['MR Crankbait (6-12ft)'],
                 usableAh: 80, candidates: CANDS, windowMin: 420, dayMin: 380,
                 waterIsChosen: true };  // the Pick Water day, where the cast spots are offered
const FREE = [{ id: 'w#1:p0', what: 'ledge, 5.9 ft drop', onLeg: 'w#1', offM: 7 }];

test('no stop unless he asks: a blank box or 0 is none, a number or a spot he ticked asks', () => {
  assert.equal(stopsSkipped({}), true);
  assert.equal(stopsSkipped({ castStopsWanted: null }), true);
  assert.equal(stopsSkipped({ castStopsWanted: 0 }), true);
  assert.equal(stopsSkipped({ castStopsWanted: 2 }), false);
  assert.equal(stopsSkipped({ castStopsWanted: null, chosenCastSpots: [{ id: 'w#1:p0' }] }), false);
});

test('the prompt asks for no stops when he asked for none, and quotes him', () => {
  const req = buildPlanRequest({ ...COMMON, freeCastSpots: FREE });
  assert.ok(req.user.includes('NO STOPS TODAY'));
  assert.ok(req.user.includes('We can drop the casting spots for now'));
  assert.ok(req.user.includes('"stops": [],  // EMPTY TODAY'));
  assert.ok(!req.user.includes('A stop is a pause ON a leg'));
  assert.ok(!req.user.includes('CAST SPOTS ALREADY ON HIS ROUTE'), 'the cast spots are not offered as stops');
  assert.ok(!req.user.includes('spend it on stops'), 'the slack is not to be spent on stops');
});

test('asked for stops, the prompt is as it was', () => {
  const req = buildPlanRequest({ ...COMMON, freeCastSpots: FREE, castStopsWanted: 2 });
  assert.ok(req.user.includes('A stop is a pause ON a leg'));
  assert.ok(req.user.includes('CAST SPOTS ALREADY ON HIS ROUTE'));
  assert.ok(req.user.includes('HE ASKED FOR 2 STOP-AND-CASTS TODAY'));
  assert.ok(!req.user.includes('NO STOPS TODAY'));
});

test('a stop the model writes anyway is dropped, and the plan says why', () => {
  const res = { legs: [{ runId: 'w#1' }], stops: [{ runId: 'w#1', id: 'w#1:p0', rods: [], durationMin: 15, why: 'a ledge' }] };
  const skipped = planArgsFrom(res, CANDS, { skipStops: true });
  assert.equal(skipped.stops.length, 0);
  assert.ok(skipped.problems.some((p) => p.includes('he skips casting stops until hover')));
  const asked = planArgsFrom(res, CANDS, { skipStops: false });
  assert.equal(asked.stops.length, 1);
});

test('the time budget does not tell the model to spend slack on stops he skips', () => {
  const off = timeBudgetBlock(420, '10:00', '17:00', 380, 0, null, true);
  const on = timeBudgetBlock(420, '10:00', '17:00', 380, 0, null, false);
  assert.ok(!off.includes('spend it on stops') && !off.includes('more stops'));
  assert.ok(on.includes('spend it on stops'));
});
