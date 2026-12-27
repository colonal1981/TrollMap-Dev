/**
 * THE SPREADER RIDES A SNAP ROD (2026-12-27).
 *
 * His plan for Wednesday (Lake_Moultrie___Short_MID_Troll_Dec_30_3.json) put the 1 oz bucktail on a spreader and left it
 * on R3, a leader rod, because the bucktail was already tied on R3. Ryan: "the spreader doesn't go on the rod it picked
 * it goes on a snap rod". His 11/29 words on the snap rods: "r5 and r6 are just snaps so they can be whatever... the
 * a-rig and spreader rig work just fine there". So a bait on a spreader is seated like a bait behind the diver or a
 * weight: on a snap rod, and said when every one is taken. The planner is told the same. (R3 has carried a snap at the
 * end of its leader since 12/27, so it is one: "a leader then a snap then the bucktail".)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatRods, spreaderBlock, ROD_RIG, SNAP_RODS } from '../js/modules/plan-prompt.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { connectionFor, snapFirst } from '../js/data/lure-knowledge.js';

const BUCK = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)';
const ARIG = 'A-Rig – five 1/2oz heads (~4.1oz)';
const HIT = 'Berkley Deep Hit Stick 12';
const hit = (name) => TACKLE_INVENTORY.find((l) => l.name === name);
const connectionOf = (name) => (hit(name) ? connectionFor(hit(name).type) : null);
const snapFirstOf = (name) => !!hit(name) && snapFirst(hit(name).type);

test('a bucktail put on a spreader leaves the leader rod it was tied to for a snap rod', () => {
  const rods = [{ id: 'R3', lure: BUCK, spreader: true }, { id: 'R1', lure: HIT }];
  const seat = seatRods(rods, connectionOf, snapFirstOf, null, (r) => (r.lure === BUCK ? 'R3' : r.lure === HIT ? 'R1' : null));
  const buck = seat.rods.find((r) => r.lure === BUCK);
  assert.equal(ROD_RIG[buck.id], 'snap', JSON.stringify(seat.rods));
  assert.equal(buck.spreader, true);
  assert.equal(seat.rods.find((r) => r.lure === HIT).id, 'R1', 'a bait tied on and fished as it is stays where it is');
  assert.deepEqual(seat.problems, []);
});

test('the same bucktail with no spreader stays on R3', () => {
  const seat = seatRods([{ id: 'R3', lure: BUCK }], connectionOf, snapFirstOf, null, () => 'R3');
  assert.equal(seat.rods.find((r) => r.lure === BUCK).id, 'R3');
});

// His Wednesday plan, with R3's snap at the end of its leader (12/27): the bucktail's spreader stays on R3. A fourth snap
// rig (the spoon's spreader) has no snap left, and the plan says so.
test('the A-rig, the diver and the bucktail\'s spreader take the three snap rods, and a fourth is said to have none', () => {
  const FRIT = TACKLE_INVENTORY.find((l) => /Frittside 5/.test(l.name)).name;
  const SEXY = TACKLE_INVENTORY.find((l) => l.id === 'spoon_sexy_55').name;
  const rods = [{ id: 'R6', lure: ARIG }, { id: 'R5', lure: FRIT, diver: true }, { id: 'R3', lure: BUCK, spreader: true },
                { id: 'R2', lure: SEXY, spreader: true }];
  const seat = seatRods(rods, connectionOf, snapFirstOf, null, (r) => (r.lure === FRIT ? 'R5' : r.lure === BUCK ? 'R3' : null));
  assert.equal(seat.rods.find((r) => r.lure === ARIG).id, 'R6');
  assert.equal(seat.rods.find((r) => r.lure === FRIT).id, 'R5');
  assert.equal(seat.rods.find((r) => r.lure === BUCK).id, 'R3');
  assert.ok(seat.problems.some((p) => p.startsWith(`${SEXY} is on a leader rod (R`) && /the spreader ahead of it clips to a swivel snap, and all 3 snap rods are taken/.test(p)),
    seat.problems.join('\n'));
});

test('the planner is told a spreader takes a snap rod, shared with the A-rig, the diver and a spoon\'s weight', () => {
  const b = spreaderBlock();
  assert.match(b, new RegExp(`A spreader rides a swivel-snap rod \\(${SNAP_RODS.join(' or ')}\\), and so do an A-rig, the diver and a\\s+spoon's trolling weight: he has ${SNAP_RODS.length} snap rods, so at most ${SNAP_RODS.length} of those are rigged at once`));
});
