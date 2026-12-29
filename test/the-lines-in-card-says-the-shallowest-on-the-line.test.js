// The Lines in card says the shallowest water on the line (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 12/22 at Wateree: "if i switch lures i just need to know what the shallowest point on the path is and then i can
// adjust as needed". The card said "Water 24-32 ft", which is not that number: Dec 22's Sweep 1 read 24-32 and the water
// on its line went to 21.3. Put to him 12/29, his: "1 and 2 I am good with you doing".
//
// What these hold:
//   1. the shallowest is read off the water on the line (envelopeLine), else the wander's (envelope), never a negative
//      (no reading) station;
//   2. the Lines in card says it, and where the same baits stay in on the next legs and those go shallower, how shallow;
//   3. a change of rods starts the count again, and a leg with no stations says nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPopups, lineShallowestFt } from '../js/modules/plan-popups.js';

const line = (x0) => [[x0, 34.4], [x0 + 0.01, 34.4]];
const leg = (id, type, x0, extra = {}) => ({ id, type, coordinates: line(x0), speedMph: type === 'transit' ? 3 : 1.6,
                                           startM: 0, lengthM: 900, envelopeStepM: 40, ...extra });
const A_RIG = { rod: 'R5', lure: 'A-rig', lead: 96 };
const HIT = { rod: 'R1', lure: 'Berkley Deep Hit Stick 12', lead: 100 };
const cardFor = (id, rods, lo, hi) => ({ type: 'troll', legId: id, rods, depthMin: lo, depthMax: hi, label: id });

test('the shallowest on the line: the line\'s own stations, else the wander\'s', () => {
  assert.equal(lineShallowestFt({ envelopeLine: [26, 24, 21.3, 25], envelope: [20, 19, 18] }), 21.3);
  assert.equal(lineShallowestFt({ envelope: [22, 19, 23] }), 19);
  assert.equal(lineShallowestFt({ envelopeLine: [-1, 30, 28, -1] }), 28);   // a station with no reading is not 0 ft
  assert.equal(lineShallowestFt({}), null);
  assert.equal(lineShallowestFt(null), null);
});

test('Lines in says the shallowest on its line, and how shallow it goes further on with the same baits', () => {
  const plan = {
    legs: [
      leg('run', 'transit', -80.80),
      leg('s1', 'troll', -80.79, { envelopeLine: [26, 24, 21.3, 25, 27] }),
      leg('s2', 'troll', -80.78, { envelopeLine: [28, 20, 22] }),
      leg('s3', 'troll', -80.77, { envelopeLine: [19, 25, 30] }),   // a change of rods here: its water is not counted
      leg('home', 'transit', -80.76),
    ],
    savedTimeline: [
      cardFor('s1', [A_RIG, HIT], 24, 32), cardFor('s2', [A_RIG, HIT], 22, 30),
      cardFor('s3', [A_RIG, { ...HIT, lure: 'Shad Rap' }], 19, 30),
    ],
  };
  const pops = planPopups(plan);
  const lin = pops.find((p) => p.kind === 'in');
  assert.ok(lin, JSON.stringify(pops.map((p) => p.kind)));
  assert.ok(lin.lines.includes('Water 24-32 ft'));
  assert.ok(lin.lines.includes('Shallowest on the line: 21.3 ft; 20 ft further on with these baits'), JSON.stringify(lin.lines));
  const rods = pops.find((p) => p.kind === 'rods');
  assert.ok(rods.lines.includes('Shallowest on the line: 19 ft'), JSON.stringify(rods.lines));
});

test('a leg with no stations says nothing of it', () => {
  const plan = { legs: [leg('s1', 'troll', -80.79)], savedTimeline: [cardFor('s1', [A_RIG], 24, 32)] };
  const lin = planPopups(plan).find((p) => p.kind === 'in');
  assert.ok(lin && !lin.lines.some((l) => /Shallowest/.test(l)), JSON.stringify(lin && lin.lines));
});
