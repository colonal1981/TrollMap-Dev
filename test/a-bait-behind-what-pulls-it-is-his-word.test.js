// A BAIT BEHIND WHAT PULLS IT IS HIS WORD (2026-12-27).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan: "for the jet diver that we talked about adding to get a little more depth and pairing it with the frittside 5 that
// i have... how do i rig that in the app to show it on a rod... all i can do now is choose the jet diver but i can't add a
// crankbait to it... same with the t-spreader or the inline weights... maybe when a lure that needs other lures added to
// it an additional selector appears? idk i don't want to make it more complicated", and to the line put to him, "i want to
// go ahead and rig that so that hopefully it will be kept by claude". So on the On the boat card a rod with his diver,
// spreader or an inline weight carries the bait behind it, an A-rig its trailers, and the planner reads the rod as that
// bait on that rig (on-the-boat.js rodForPlan(), plan-prompt.js tiedOnBlock()).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TACKLE_INVENTORY, lureByName, colorsOf, trailersFor } from '../js/data/tackle-inventory.js';
import { newBoat, rigKind, rigCarries, rodsSaid, rodForPlan, tiedOnFromBoat, aboardInventory } from '../js/utils/on-the-boat.js';
import { tiedOnBlock, ROD_RIG } from '../js/modules/plan-prompt.js';
import { sameBait, baitSaid, tiedOnFrom } from '../js/utils/tied-on.js';

const DIVER = 'Luhr-Jensen Jet Diver 20';
const SPREADER = 'G. Pucci T-Bead Spreader 3"x5"';
const WEIGHT = '2oz Inline Trolling Weight';
const SQ = 'Squarebill Crankbait';
const SPOON = 'Nichols Lake Fork Flutter Spoon 3/4oz';
const ARIG = 'A-Rig – five 1/2oz heads (~4.1oz)';
const first = (name) => (colorsOf(name)[0] || {}).name || '';

test('what pulls a bait is known by its kind, and carries only what the planner would put behind it', () => {
  assert.equal(rigKind(lureByName(DIVER)), 'diver');
  assert.equal(rigKind(lureByName(SPREADER)), 'spreader');
  assert.equal(rigKind(lureByName(WEIGHT)), 'weight');
  assert.equal(rigKind(lureByName(ARIG)), 'arig');
  assert.equal(rigKind(lureByName(SQ)), null);
  assert.ok(rigCarries('diver', lureByName(SQ)) && rigCarries('diver', lureByName(SPOON)));
  assert.ok(!rigCarries('diver', lureByName(ARIG)) && !rigCarries('diver', lureByName(WEIGHT)));
  assert.ok(rigCarries('spreader', lureByName(SPOON)) && !rigCarries('spreader', lureByName(SQ)));
  assert.ok(rigCarries('weight', lureByName(SPOON)) && !rigCarries('weight', lureByName(SQ)));
  // a crank rated 10 ft or shallower goes behind the diver, his Frittsides with it; a heavier-pulling deeper one does not
  // (the answer he sent: "stick to shallow-diving or light-pulling models and avoid deep divers")
  for (const n of ['Berkley Frittside 5', 'Berkley Frittside 9']) assert.ok(rigCarries('diver', lureByName(n)), n);
  for (const n of ['Berkley Flicker Shad 7', 'Berkley Deep Hit Stick 12']) assert.ok(!rigCarries('diver', lureByName(n)), n);
  // a lipless up to 1 oz (his "yeah lets do that"), not the 1-1/4 oz Super Pogy; blade baits not yet
  for (const n of ['2" Lipless Crankbait', '3" Lipless Crankbait', '4" Lipless Crankbait']) assert.ok(rigCarries('diver', lureByName(n)), n);
  for (const n of ['Bomber Super Pogy 1-1/4oz (hi p mullet)', '3" Blade Vibe Bait']) assert.ok(!rigCarries('diver', lureByName(n)), n);
});

test('the card\'s rods go to the planner as the bait on its rig; one with nothing behind it yet says so', () => {
  const b = { ...newBoat(TACKLE_INVENTORY), rods: {
    R2: { lure: WEIGHT, color: '', behind: { lure: SPOON, color: first(SPOON) } },
    R3: { lure: SPREADER, color: '', behind: { lure: SPOON, color: first(SPOON) } },
    R4: { lure: ARIG, color: '', trailers: { outside: { lure: trailersFor(0.5)[0].name, color: '' }, middle: null } },
    R5: { lure: DIVER, color: '', behind: { lure: SQ, color: first(SQ) } },
  } };
  const said = rodsSaid(b);
  assert.deepEqual(said.find((r) => r.id === 'R5').behind, { lure: SQ, color: first(SQ) });
  const t = tiedOnFromBoat(b, ROD_RIG);
  const rod = (id) => t.rods.find((r) => r.id === id);
  assert.deepEqual(rod('R5'), { id: 'R5', rig: ROD_RIG.R5, role: 'troll', lure: SQ, color: first(SQ), carrier: DIVER, diver: true });
  assert.equal(rod('R3').spreader, true);
  assert.equal(rod('R3').lure, SPOON);
  assert.equal(rod('R2').inlineWeightOz, 2);
  assert.equal(rod('R2').lure, SPOON);
  assert.ok(rod('R4').trailers && rod('R4').trailers.outside.lure);
  // what the planner is told
  const block = tiedOnBlock(t);
  assert.match(block, /R5 \(snap\): Squarebill Crankbait[^\n]*behind the Luhr-Jensen Jet Diver 20 \("diver": true\)/);
  assert.match(block, /R3 \([a-z]+\): Nichols Lake Fork Flutter Spoon 3\/4oz[^\n]*on the G\. Pucci T-Bead Spreader[^\n]*\("spreader": true\)/);
  assert.match(block, /R2 \([a-z]+\): Nichols Lake Fork Flutter Spoon 3\/4oz[^\n]*behind 2 ?oz inline weight/);
  assert.match(block, /R4 \([a-z]+\): A-Rig[^\n]*trailers outside Swimbait/);
  // the diver on, nothing behind it yet
  const bare = tiedOnFromBoat({ ...b, rods: { R6: { lure: DIVER, color: '' } } }, ROD_RIG);
  assert.deepEqual([bare.rods[0].lure, bare.rods[0].carrier], ['', DIVER]);
  assert.match(tiedOnBlock(bare), /R6 \(snap\): Luhr-Jensen Jet Diver 20 on it, with nothing behind it yet/);
  assert.match(block, /a bait behind his diver or on his spreader keeps its/);
});

test('a bait behind a rig is on the boat with the rod, and the same bait off the diver is not the same rod', () => {
  const b = newBoat(TACKLE_INVENTORY);
  const spoonTray = b.trays.find((x) => (x.items || []).includes(lureByName(SPOON).id));
  const home = { ...b, aboard: b.aboard.filter((id) => id !== spoonTray.id),
                 rods: { R3: { lure: SPREADER, color: '', behind: { lure: SPOON, color: first(SPOON) } } } };
  assert.ok(aboardInventory(TACKLE_INVENTORY, home).some((l) => l.name === SPOON), 'the spoon on the spreader is aboard');
  const onDiver = rodForPlan({ id: 'R4', lure: DIVER, color: '', behind: { lure: SQ, color: first(SQ) } }, 'snap');
  assert.ok(!sameBait(onDiver, { lure: SQ, color: first(SQ) }));
  assert.ok(sameBait(onDiver, { lure: SQ, color: first(SQ), diver: true }));
  assert.match(baitSaid(onDiver), /Squarebill Crankbait[^\n]* · behind the Jet Diver 20$/);
  // a saved plan's diver rod is read back the same way
  const saved = [{ savedAt: '2026-12-29T01:00:00Z', meta: { lake: 'Lake Moultrie, SC' },
                   plan: { meta: { slug: 'lake_moultrie', date: '2026-12-30' },
                           loadout: { rods: [{ id: 'R4', rig: 'snap', role: 'troll', lure: SQ, color: first(SQ), diver: true }] } } }];
  const was = tiedOnFrom(saved, { slug: 'lake_moultrie', date: '2026-12-30' });
  assert.equal(was.rods[0].diver, true);
});
