// Personal use only, not for distribution or resale; not for navigation.
//
// THE THREE HE BOUGHT ON 12/10: A BANDIT IN PURPLE SHAD, CULLSHADS IN SIGHT FLASH, AND A JET DIVER 20.
//
// Ryan, still in Utah: "Can you add the 3 to my tackle box and push when done". The Bandit stands in for the Pink Lemonade
// Hit Stick 12 he lost 12/5 ("Not a hit stick but color is close"); the Sight Flash is his first white/pearl 5" paddle tail.
// The Jet Diver is HARDWARE, like the weights and the spreader: in the box so the app knows he has it, never offered as a
// bait, and on a snap rod "just like I do the trolling weights". No plan reads it yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, colorInBox, lureByName } from '../js/data/tackle-inventory.js';
import { TERMINAL_CONNECTION, trollsBehindTheBoat, unruledActionTypes } from '../js/data/lure-knowledge.js';
import { newBoat, reconcileBoat } from '../js/utils/on-the-boat.js';

const byId = (id) => TACKLE_INVENTORY.find((l) => l.id === id);

test('the Bandit Walleye Deep has a tenth colour, Purple Shad, by Bandit\'s name off the card', () => {
  const bandit = byId('cb_bandit_wd');
  assert.equal(bandit.colors.length, 10);
  assert.deepEqual(bandit.colors.at(-1), { name: 'Purple Shad', n: 1 });
  assert.equal(colorInBox('Bandit Walleye Deep', 'purple shad').name, 'Purple Shad');
  assert.equal(lureByName('Bandit Walleye Deep').id, 'cb_bandit_wd');
});

test('the CullShad 5" in Sight Flash goes in the same bag as the Hitch and the Gizzard Shad', () => {
  const five = byId('swimbait_5in').colors;
  assert.deepEqual(five.find((c) => c.name === 'Sight Flash'),
    { name: 'Sight Flash', n: 3, bag: 'Berkley PowerBait Unrigged CullShad 5"' });
  assert.equal(five.filter((c) => c.bag === 'Berkley PowerBait Unrigged CullShad 5"').length, 3);
  assert.equal(colorInBox('Swimbait 5" – Jighead', 'sight flash').name, 'Sight Flash');
});

test('the Jet Diver 20 is in the box as hardware: one, Pink Crystal, on a snap, never a bait', () => {
  const jet = byId('diver_jet_20');
  assert.equal(jet.name, 'Luhr-Jensen Jet Diver 20');
  assert.equal(jet.type, 'diver');
  assert.deepEqual(jet.colors, [{ name: 'Pink Crystal', n: 1 }]);
  assert.equal(jet.trollable, false);
  assert.equal(jet.castable, false);
  assert.equal(trollsBehindTheBoat(jet), false, 'hardware keeps its own flag, the bait rule does not reach it');
  assert.equal(TERMINAL_CONNECTION.diver, 'snap');
  assert.ok(!unruledActionTypes(TACKLE_INVENTORY).includes('diver_jet_20'));
});

test('with the trays set up, the diver goes in the soft plastics bag; the weights and spreaders stay in the striper box', () => {
  // It went in the striper box with the weights and spreaders (mine, 12/10) until his 12/19: "The jet diver is going
  // into the bag it doesn't fit in the box".
  const before = TACKLE_INVENTORY.filter((l) => l.id !== 'diver_jet_20');
  const { boat, added } = reconcileBoat(newBoat(before), TACKLE_INVENTORY);
  assert.equal(added, 1);
  assert.ok(boat.trays.find((t) => t.id === 'plastics').items.includes('diver_jet_20'));
  const striper = boat.trays.find((t) => t.id === 'striper').items;
  assert.ok(!striper.includes('diver_jet_20'));
  assert.ok(striper.includes('troll_weight_2oz') && striper.includes('spreader_tbead'));
});
