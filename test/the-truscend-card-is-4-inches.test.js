// Personal use only, not for distribution or resale; not for navigation.
//
// THE TRUSCEND CARD IS 4 INCHES, AND HE HAS EIGHT OF ITS BAITS.
//
// It was filed under the 4.6" swimbait from my read of his tape (4.3-4.5", 11/21). Asked what length the app gives it, he
// sent the back of the card, 12/20: "TRB10X, 4in (10cm), 0.3oz (9g), Sinking, 12". Then of the card itself: "Definitely
// 2 pearly ones in here and I only count 8 baits", and Truscend's page for it shows six colours, two of each. So its
// colours are the 4" swimbait's now, eight baits, and on a box already set up they stay where the card is: the Garage
// plastics bag ("that bag has literally everything that is not in a tray or not already on the boat in some way").
import test from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, colorInBox } from '../js/data/tackle-inventory.js';
import { newBoat, reconcileBoat, moveBait, moveColour, colourPlace } from '../js/utils/on-the-boat.js';

const byId = (id) => TACKLE_INVENTORY.find((l) => l.id === id);
const CARD = 'Truscend TRB10X 4" (10 cm) card';
const NAMES = ['pearl (Truscend)', 'gold', 'olive, pepper flake', 'silver shad', 'chartreuse/pearl, orange tail',
  'dark back, orange belly'];

test('the card is on the 4" swimbait by its own size: his eight, two pearl and two gold, none left on the 4.6"', () => {
  const four = byId('swimbait_4_0in').colors.filter((c) => c.bag === CARD);
  assert.deepEqual(four.map((c) => c.name), NAMES);
  assert.deepEqual(four.map((c) => c.n), [2, 2, 1, 1, 1, 1]);
  assert.equal(four.reduce((s, c) => s + c.n, 0), 8);
  assert.equal(byId('swimbait_4_0in').lengthIn, 4.0);
  assert.ok(!byId('swimbait_4in').colors.some((c) => /Truscend/.test(c.bag || '')));
  assert.deepEqual(byId('swimbait_4in').colors.map((c) => c.name).slice(0, 1), ['Green Pumpkin D'], 'the Bomb Shad stays at 4.6"');
  // The swimbait box's own pearl and the card's are two colours.
  assert.equal(colorInBox('Swimbait 4" – Jighead', 'pearl (Truscend)').bag, CARD);
  assert.equal(byId('swimbait_4_0in').colors.filter((c) => c.name === 'pearl').length, 1);
});

test('in his box the card stays in the garage bag, once, and a move of his afterwards stands', () => {
  // His box as set up 11/30: the 4" in the carry bag, the whole 4.6" in the Garage plastics bag.
  let boat = newBoat(TACKLE_INVENTORY);
  boat = { ...boat, trays: [...boat.trays, { id: 'garage', name: 'Garage plastics bag', items: [] }], movesApplied: [] };
  boat = moveBait(moveBait(boat, 'swimbait_4in', 'garage'), 'thin_tail_4in', 'garage');
  boat = moveColour(boat, 'swimbait_4_0in', 'Pinfish', 'garage');
  const r = reconcileBoat(boat, TACKLE_INVENTORY).boat;
  for (const n of NAMES) assert.equal(colourPlace(r, 'swimbait_4_0in', n), 'garage', n);
  assert.equal(colourPlace(r, 'swimbait_4_0in', 'Live Threadfin Shad'), 'plastics', 'the 4" itself is still in the carry bag');
  assert.equal(colourPlace(r, 'swimbait_4_0in', 'Pinfish'), 'garage', 'his own exception is kept');
  // He puts the gold in the carry bag: it stays there.
  const his = moveColour(r, 'swimbait_4_0in', 'gold', 'plastics');
  assert.equal(colourPlace(reconcileBoat(his, TACKLE_INVENTORY).boat, 'swimbait_4_0in', 'gold'), 'plastics');
});

test('an old colour he had put somewhere of his own goes with its new name', () => {
  // Under the 4.6" the chartreuse one was "pearl, orange tail". Say he had put it in the striper box: it stays there.
  let boat = newBoat(TACKLE_INVENTORY);
  boat = { ...boat, trays: [...boat.trays, { id: 'garage', name: 'Garage plastics bag', items: [] }], movesApplied: [] };
  boat = moveBait(boat, 'swimbait_4in', 'garage');
  boat = moveColour(boat, 'swimbait_4in', 'pearl, orange tail', 'striper');
  const r = reconcileBoat(boat, TACKLE_INVENTORY).boat;
  assert.equal(colourPlace(r, 'swimbait_4_0in', 'chartreuse/pearl, orange tail'), 'striper');
  assert.equal(colourPlace(r, 'swimbait_4_0in', 'dark back, orange belly'), 'garage');
});
