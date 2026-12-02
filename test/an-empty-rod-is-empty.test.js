// An empty rod is empty: free to rig, or left empty by his word.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-02. He set R1-R4 on the boat card and left R5 and R6 as they are stored: "5 and 6 just have the snaps on them
// because that is how i store them on the boat. i take the a-rigs or whatever else was on them off so they don't get
// tangled". The plan was told those two were unsaid and read R6 as carrying an old plan's flutter spoon. Ryan: "empty
// needs to mean empty and available for rig... or empty and stay that way".
//
// What these hold:
//   1. once he has said anything about the rods, a rod with nothing on it is empty, free to rig; one he marked is empty
//      and stays that way; never said anything, the last saved plan's, as before;
//   2. the prompt says which rods are empty and which he is leaving empty, and no longer calls them unsaid;
//   3. no bait is seated on a rod he is leaving empty, and the list at the ramp says it is left empty;
//   4. a bait put on an empty rod reads "Tie on: it is empty now", not "nothing on it in your last plan";
//   5. the boat card offers both (source).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rodsEmpty, tiedOnFromBoat, boatSummary, boatSaid, ROD_KEEP_EMPTY } from '../js/utils/on-the-boat.js';
import { tiedOnBlock, seatRods, ROD_RIG } from '../js/modules/plan-prompt.js';
import { retieSaid } from '../js/modules/rods-at-launch.js';

const boatWith = (rods) => ({ key: 'on_the_boat', trays: [{ id: 'deep', name: 'Deep', items: [] }], aboard: ['deep'], home: [],
                              colours: {}, rods, savedAt: '2026-12-02T00:00:00Z' });
const HIS = boatWith({
  R1: { lure: 'Berkley Deep Hit Stick 12', color: 'Black Gold' },
  R2: { lure: 'Berkley Deep Hit Stick 12', color: 'Black Gold' },
  R3: { lure: 'SPRO Prime Bucktail Jig 1oz', color: '' },
  R4: { lure: 'Bomber Super Pogy 1-1/4oz', color: '' },
  R6: { lure: '', color: '', empty: ROD_KEEP_EMPTY },
});

test('once he has said anything about the rods, a bare rod is empty: free to rig, or left empty', () => {
  assert.deepEqual(rodsEmpty(HIS), { free: ['R5'], keep: ['R6'] });
  assert.deepEqual(rodsEmpty(boatWith({ R1: { lure: 'Berkley Deep Hit Stick 12' } })), { free: ['R2', 'R3', 'R4', 'R5', 'R6'], keep: [] });
  // never said anything about the rods: nothing is called empty, and the last saved plan's rods stand (tiedOn null)
  assert.deepEqual(rodsEmpty(boatWith({})), { free: [], keep: [] });
  assert.equal(tiedOnFromBoat(boatWith({})), null);
  const t = tiedOnFromBoat(HIS, ROD_RIG);
  assert.equal(t.from, 'boat');
  assert.deepEqual(t.rods.map((r) => r.id), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(t.empty, { free: ['R5'], keep: ['R6'] });
  // a rod left empty alone is something said
  const onlyKept = boatWith({ R6: { lure: '', empty: ROD_KEEP_EMPTY } });
  assert.ok(tiedOnFromBoat(onlyKept));
  assert.ok(boatSaid(onlyKept));
  assert.match(boatSummary(HIS), /R1, R2, R3, R4 tied on · R6 left empty$/);
});

test('the prompt says which rods are empty and which he is leaving empty', () => {
  const block = tiedOnBlock(tiedOnFromBoat(HIS, ROD_RIG));
  assert.match(block, /R5 \(snap\): empty, only its snap on it\. Free to rig if a bait earns a place\./);
  assert.match(block, /R6 \(snap\): empty, and he is leaving it empty today\. Do not put anything on it\./);
  assert.doesNotMatch(block, /has not said/);
  // in rod order
  const ids = block.split('\n').map((l) => (/^(R\d) \(/.exec(l) || [])[1]).filter(Boolean);
  assert.deepEqual(ids, ['R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  // with nothing on any rod but one left empty, the block is still written
  assert.match(tiedOnBlock(tiedOnFromBoat(boatWith({ R6: { lure: '', empty: ROD_KEEP_EMPTY } }), ROD_RIG)), /R6 \(snap\): empty, and he is leaving it empty/);
});

test('no bait is seated on a rod he is leaving empty', () => {
  const snap = () => 'snap';
  // two snap baits; R6 closed: one goes on R5, the other on a leader rod, never R6
  const seat = seatRods([{ id: 'R5', lure: 'A' }, { id: 'R6', lure: 'B' }], snap, null, null, null, ['R6']);
  const r6 = seat.rods.find((r) => r.id === 'R6');
  assert.equal(r6.lure, null);
  assert.equal(r6.staged, true);
  assert.equal(r6.keptEmpty, true);
  assert.deepEqual(seat.rods.filter((r) => r.lure).map((r) => r.lure).sort(), ['A', 'B']);
  // even a bait the last plan had on that rod does not stay there
  const stay = seatRods([{ id: 'R1', lure: 'A' }], snap, null, null, () => 'R6', ['R6']);
  assert.notEqual(stay.rods.find((r) => r.lure === 'A').id, 'R6');
  // with no rod closed, the seating is as it was
  assert.equal(seatRods([{ id: 'R5', lure: 'A' }, { id: 'R6', lure: 'B' }], snap).rods.find((r) => r.id === 'R6').lure, 'B');
});

test('a bait put on an empty rod says the rod is empty now', () => {
  assert.equal(retieSaid({ fromLast: { kept: false, was: null, why: 'x', from: 'boat' } }), 'Tie on: it is empty now — x');
  assert.equal(retieSaid({ fromLast: { kept: false, was: null, why: '' } }), 'Tie on: nothing on it in your last plan');
});

test('the boat card offers both, and the list at the ramp says a rod is left empty (source)', () => {
  const ui = readFileSync(new URL('../js/modules/on-the-boat-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /'Empty: free to rig'/);
  assert.match(ui, /'Empty: leave it empty'/);
  assert.doesNotMatch(ui, /nothing said/);
  const ral = readFileSync(new URL('../js/modules/rods-at-launch.js', import.meta.url), 'utf8');
  assert.match(ral, /r\.keptEmpty \? '<i>Left empty, as you said<\/i>'/);
  const pp = readFileSync(new URL('../js/modules/plan-prompt.js', import.meta.url), 'utf8');
  assert.match(pp, /const closed = \(ctx\.tiedOn && ctx\.tiedOn\.empty/);
});
