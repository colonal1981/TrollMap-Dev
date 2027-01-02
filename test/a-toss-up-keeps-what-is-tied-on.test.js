// Personal use only, not for distribution or resale; not for navigation.
//
// A TOSS-UP KEEPS WHAT IS TIED ON, AND EVERY ROD SAYS WHAT TO TRY IF IT IS NOT PRODUCING.
//
// Ryan, 2026-11-28, shown that three runs of his Nov 30 Wateree plan kept the A-rig, the Fat Free Shad and the deep
// crank and changed R3, R4 and R6 on the same forecast: "this is a fishing question... so the answer should be the lures
// most likely to catch fish... this should be helping me catch fish not helping me keep the same lures tied on unless
// they were already the right ones", then "but if it is a toss up then what keeping to what is on is the right answer
// but offering possible alternatives if those don't produce wouldn't hurt?", and to the design put to him: "lets build
// it now".
//
// What these hold:
//   1. "what is tied on" is the newest SAVED plan for this water and this day, and nothing else;
//   2. the prompt carries it with his rule, and asks every rod for `tryInstead` whether or not anything is tied on;
//   3. the answer is held to it: a kept rod is marked kept, a changed one says what it was and why (or that it gave no
//      reason), a bait already tied on a rod stays on that rod, and the baits to try are his, in his colours, legal on
//      the rod, not already on the boat, two at most;
//   4. Rods At Launch says which rods to keep and which to re-tie, and what to try, and packs the bags for it;
//   5. both planners read it and hand it on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tiedOnFrom, tiedOnNow, sameBait, baitSaid } from '../js/utils/tied-on.js';
import { buildPlanRequest, planArgsFrom, seatRods, tiedOnBlock, ROD_RIG, TRY_INSTEAD_MAX } from '../js/modules/plan-prompt.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { connectionFor, snapFirst } from '../js/data/lure-knowledge.js';
import { rodsAtLaunch, rodsAtLaunchPanelHtml, rodsAtLaunchHtml, tiedOnLine, tryInsteadSaid, retieSaid }
  from '../js/modules/rods-at-launch.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FFS = 'Bomber Fat Free Shad BD7F';
const DEEP = 'Deep Crankbait ~3", long lip (no label)';
const BUCK = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)';
const LIP = '3" Lipless Crankbait';
const ARIG = 'A-Rig – five 1/2oz heads (~4.1oz)';
const SB5 = 'Swimbait 5" – Jighead';
const SPOON = 'Nichols Lake Fork Flutter Spoon 5" 1-1/8oz (FS14-118)';
const FLICK = 'Berkley Flicker Minnow 11D';
const LASER = 'P-Line Laser Minnow 2oz (PLM2)';
const SB4 = 'Swimbait 4" – Jighead';
const SB46 = 'Swimbait 4.6" – Jighead';

// His 10:00 pm save of the Nov 30 plan, as the plans store holds it (the loadout only).
const TEN_PM = [
  { id: 'R1', role: 'troll', lure: FFS, color: 'ghost/pearl holographic', rig: 'fluoro' },
  { id: 'R2', role: 'troll', lure: DEEP, color: 'chartreuse/blue, orange throat', rig: 'fluoro' },
  { id: 'R3', role: 'troll', lure: BUCK, color: 'white, red throat', rig: 'fluoro' },
  { id: 'R4', role: 'cast', lure: LIP, color: 'sexy shad', rig: 'fluoro' },
  { id: 'R5', role: 'troll', lure: ARIG, color: '', rig: 'snap',
    trailers: { outside: { lure: SB4, color: 'Chartreuse/Pearl', bag: 'BioBait Shadow Swimmer 4"', n: 6, headOz: 0.5 },
                middle: { lure: SB46, color: 'Green Pumpkin D', bag: 'Missile Baits Bomb Shad 4.5"', n: 5, headOz: 0.5 } } },
  { id: 'R6', role: 'troll', lure: SB5, color: 'Plum/Chart Tail', rig: 'snap', bag: 'Saltwater Assassin Sea Shad 5"' },
];
const saved = (savedAt, rods, o = {}) => ({
  id: savedAt, savedAt, meta: { name: o.name || 'Lake Wateree – Clearwater AM Troll Nov 30', date: o.date || '2026-11-30',
                                lake: 'Lake Wateree, SC' },
  plan: { meta: { water: 'Lake Wateree, SC', slug: o.slug || 'wateree_lake', date: o.date || '2026-11-30' },
          loadout: rods ? { rods } : undefined, legs: [] },
});
const WANT = { slug: 'wateree_lake', water: 'Lake Wateree, SC', date: '2026-11-30' };

test('1. what is tied on is the newest saved plan for this water and this day, and nothing else', async () => {
  const older = TEN_PM.map((r) => (r.id === 'R6' ? { ...r, lure: SPOON, color: 'super shad' } : r));
  const plans = [
    saved('2026-11-28T23:46:16.295Z', older),
    saved('2026-11-29T03:00:40.003Z', TEN_PM),
    saved('2026-11-29T04:00:00.000Z', older, { date: '2026-12-07' }),           // another day
    saved('2026-11-29T05:00:00.000Z', older, { slug: 'lake_murray' }),          // another water
    saved('2026-11-29T06:00:00.000Z', null),                                    // saved with no plan block
  ];
  const t = tiedOnFrom(plans, WANT);
  assert.equal(t.savedAt, '2026-11-29T03:00:40.003Z');
  assert.equal(t.rods.length, 6);
  assert.equal(t.rods.find((r) => r.id === 'R6').lure, SB5);
  assert.deepEqual(t.rods.find((r) => r.id === 'R5').trailers,
    { outside: { lure: SB4, color: 'Chartreuse/Pearl' }, middle: { lure: SB46, color: 'Green Pumpkin D' } });
  // a staged rod is not tied on as far as the plan knows
  const staged = tiedOnFrom([saved('2026-11-29T03:00:40Z', [...TEN_PM.slice(0, 5), { id: 'R6', staged: true, lure: null }])], WANT);
  assert.deepEqual(staged.rods.map((r) => r.id), ['R1', 'R2', 'R3', 'R4', 'R5']);
  // no saved plan for the day: the pick is fresh
  assert.equal(tiedOnFrom(plans, { ...WANT, date: '2026-12-14' }), null);
  assert.equal(tiedOnFrom(plans, { date: '2026-11-30' }), null);
  // read off the phone's plans store
  const db = { ready: () => true, getAll: async (store) => (store === 'plans' ? plans : []) };
  assert.equal((await tiedOnNow(WANT, db)).savedAt, '2026-11-29T03:00:40.003Z');
  assert.equal(await tiedOnNow(WANT, { ready: () => false, getAll: async () => plans }), null);
  // the same bait: lure, colour, and an A-rig's trailers
  const r5 = t.rods.find((r) => r.id === 'R5');
  assert.equal(sameBait(r5, { ...r5 }), true);
  assert.equal(sameBait(r5, { ...r5, trailers: { ...r5.trailers, middle: { lure: SB46, color: 'black back, gold sides' } } }), false);
  assert.equal(baitSaid(t.rods.find((r) => r.id === 'R4')), `${LIP} · sexy shad`);
});

const TACKLE = TACKLE_INVENTORY.filter((l) => l.trollable || l.castable).map((l) => l.name);
const ctx = (tiedOn) => ({
  tackle: TACKLE,
  connectionOf: (name) => { const hit = TACKLE_INVENTORY.find((l) => l.name === name); return hit ? connectionFor(hit.type) : null; },
  snapFirstOf: (name) => { const hit = TACKLE_INVENTORY.find((l) => l.name === name); return !!hit && snapFirst(hit.type); },
  tiedOn,
});

test('2. the prompt carries what is tied on and his rule, and always asks what to try', () => {
  const tiedOn = tiedOnFrom([saved('2026-11-29T03:00:40.003Z', TEN_PM)], WANT);
  const block = tiedOnBlock(tiedOn);
  assert.match(block, /WHAT IS TIED ON NOW/);
  // the names in the form the model can echo inside a JSON string (promptSafeTackleName: 4" is 4in)
  assert.match(block, /R5 \(snap\): A-Rig – five 1\/2oz heads \(~4\.1oz\) · trailers outside Swimbait 4in – Jighead Chartreuse\/Pearl/);
  assert.match(block, /R4 \(leader, cast\): 3in Lipless Crankbait · sexy shad/);
  assert.match(block, /unless they were already the right ones/);
  assert.match(block, /Where it is a toss-up, KEEP what is on it/);
  assert.match(block, /Keeping is not a default either/);
  assert.equal(tiedOnBlock(null), '');
  const base = { water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', date: '2026-11-30', species: ['Striped Bass'],
                 tackle: TACKLE, candidates: [] };
  const fresh = buildPlanRequest(base).user;
  assert.doesNotMatch(fresh, /WHAT IS TIED ON NOW/);
  assert.doesNotMatch(fresh, /"changed":/);
  assert.match(fresh, /EVERY ROD ALSO SAYS WHAT TO TRY IF IT IS NOT PRODUCING/);
  assert.match(fresh, /"tryInstead": \[/);
  const again = buildPlanRequest({ ...base, tiedOn }).user;
  assert.match(again, /WHAT IS TIED ON NOW/);
  assert.match(again, /"changed": "ONLY where this is not what is tied on this rod now/);
});

test('3a. a bait already tied on a rod stays on that rod', () => {
  const rods = [{ id: 'R1', lure: ARIG }, { id: 'R2', lure: BUCK }, { id: 'R3', lure: SB5 }];
  const { connectionOf, snapFirstOf } = ctx(null);
  const plain = seatRods(rods, connectionOf, snapFirstOf);
  assert.equal(ROD_RIG[plain.rods.find((r) => r.lure === BUCK).id], 'snap', 'with nothing tied on, the bucktail takes a snap');
  const stay = seatRods(rods, connectionOf, snapFirstOf, null, (r) => (r.lure === BUCK ? 'R3' : r.lure === ARIG ? 'R5' : null));
  assert.equal(stay.rods.find((r) => r.lure === BUCK).id, 'R3', 'tied on R3, it stays on R3');
  assert.equal(stay.rods.find((r) => r.lure === ARIG).id, 'R5');
  assert.equal(ROD_RIG[stay.rods.find((r) => r.lure === SB5).id], 'snap', 'the free snap goes to the next snap bait');
  // a tie-only bait never stays on a snap rod
  const bad = seatRods([{ id: 'R1', lure: FFS }], connectionOf, snapFirstOf, null, () => 'R6');
  assert.equal(ROD_RIG[bad.rods.find((r) => r.lure === FFS).id], 'fluoro');
});

test('3b. the answer is held to it: kept, changed with a reason, and what to try, his and legal', () => {
  const tiedOn = tiedOnFrom([saved('2026-11-29T03:00:40.003Z', TEN_PM)], WANT);
  const res = { loadout: { why: 'x', rods: [
    { id: 'R1', lure: FFS, color: 'ghost/pearl holographic', role: 'troll', why: 'run bait',
      tryInstead: [{ lure: 'Hollow Body Frog', color: '' },                                    // cast-only on a troll rod
                   { lure: DEEP, color: 'chartreuse/blue, orange throat' },                    // already on R2
                   { lure: DEEP, color: 'bone', why: 'paler for the sun' }] },
    { id: 'R2', lure: DEEP, color: 'chartreuse/blue, orange throat', role: 'troll', why: 'run bait' },
    // the model wrote the kept bucktail under R6: it goes back to R3, where it is tied
    { id: 'R6', lure: BUCK, color: 'white, red throat', role: 'troll', why: 'slow-down rod',
      tryInstead: [{ lure: 'Imaginary Lure 9000' }, { lure: LASER, color: 'pink' }] },
    { id: 'R4', lure: LIP, color: 'firetiger', role: 'cast', why: 'birds' },                    // changed, no reason
    { id: 'R5', lure: ARIG, role: 'troll', why: 'his bait',
      trailers: { outside: { lure: SB4, color: 'Chartreuse/Pearl' }, middle: { lure: SB46, color: 'Green Pumpkin D' } },
      tryInstead: [{ lure: ARIG, why: 'more natural in the sun',
                     trailers: { outside: { lure: SB4, color: 'Live Threadfin Shad' }, middle: { lure: SB46, color: 'black back, gold sides' } } }] },
    { id: 'R3', lure: SPOON, color: 'super shad', role: 'troll', why: 'flash',
      changed: 'the pressure has fallen 6 hPa and the water is muddy: flash carries farther than the plum body',
      tryInstead: [{ lure: FLICK, color: 'firetiger' },                                        // tie-only, R6 is a snap rod
                   { lure: SB5, color: 'Plum/Chart Tail', why: 'what was on' },
                   { lure: LIP, color: 'blue back chartreuse scale' },
                   { lure: SB5, color: 'Mulletron' }] },
  ] }, legs: [], stops: [], changes: [] };
  const args = planArgsFrom(res, [], ctx(tiedOn));
  const rod = (id) => args.loadout.rods.find((r) => r.id === id);
  assert.equal(rod('R3').lure, BUCK, 'the bucktail stays on R3');
  assert.equal(rod('R6').lure, SPOON, 'the spoon goes on the free snap');
  for (const id of ['R1', 'R2', 'R3', 'R5']) assert.deepEqual(rod(id).fromLast, { kept: true }, id);
  assert.equal(rod('R6').fromLast.kept, false);
  assert.equal(rod('R6').fromLast.was, `${SB5} · Plum/Chart Tail`);
  assert.match(rod('R6').fromLast.why, /flash carries farther/);
  // the same bait in another colour with no reason given is a toss-up, so what is on stays (1/2/27)
  assert.deepEqual(rod('R4').fromLast, { kept: true });
  assert.equal(rod('R4').color, 'sexy shad');
  assert.ok(args.problems.some((p) => /^R4: kept as tied \(3" Lipless Crankbait · sexy shad\): the plan asked for 3" Lipless Crankbait · firetiger with no reason given/.test(p)),
    args.problems.join('\n'));
  // what to try: his, in his colours, legal on the rod, not already on the boat, two at most
  assert.deepEqual(rod('R1').tryInstead.map((a) => [a.lure, a.color]), [[DEEP, 'bone']]);
  assert.ok(args.problems.some((p) => /R1: try-instead Hollow Body Frog is cast-only/.test(p)));
  assert.deepEqual(rod('R3').tryInstead.map((a) => [a.lure, a.color]), [[LASER, '']]);
  assert.ok(args.problems.some((p) => /try-instead "Imaginary Lure 9000" is not in the tackle inventory/.test(p)));
  assert.ok(args.problems.some((p) => /he has no P-Line Laser Minnow 2oz \(PLM2\) in "pink"; colour left blank/.test(p)));
  assert.equal(rod('R6').tryInstead.length, TRY_INSTEAD_MAX);
  assert.deepEqual(rod('R6').tryInstead.map((a) => a.lure), [SB5, LIP]);
  assert.equal(rod('R6').tryInstead[0].bag, 'Saltwater Assassin Sea Shad 5"');
  assert.ok(args.problems.some((p) => /R6: try-instead Berkley Flicker Minnow 11D has to be tied direct and R6 is a snap rod/.test(p)));
  assert.ok(args.problems.some((p) => /R6: 3 baits to try instead — kept the first 2/.test(p)));
  assert.equal(rod('R5').tryInstead[0].trailers.outside.color, 'Live Threadfin Shad');
  assert.equal(rod('R2').tryInstead, undefined, 'nothing to try is said as nothing');
  assert.deepEqual(args.loadout.tiedOnFrom, { name: 'Lake Wateree – Clearwater AM Troll Nov 30', savedAt: '2026-11-29T03:00:40.003Z' });
  // with nothing tied on, nothing is kept or changed, and the baits to try are still checked
  const fresh = planArgsFrom(res, [], ctx(null));
  assert.equal(fresh.loadout.rods.some((r) => r.fromLast), false);
  assert.equal(fresh.loadout.tiedOnFrom, undefined);
  assert.ok(fresh.loadout.rods.some((r) => r.tryInstead && r.tryInstead.length));

  // 4. Rods At Launch, on the planner tab and in the report
  const timeline = [
    { type: 'troll', key: 'L1', legId: 'L1', estStartTime: '09:02', depth: '18-22',
      rods: [{ rod: 'R5', side: 'Port', lure: ARIG }, { rod: 'R6', side: 'Stbd', lure: SPOON }] },
    { type: 'troll', key: 'L2', legId: 'L2', estStartTime: '09:40',
      rods: [{ rod: 'R1', side: 'Port', lure: FFS }, { rod: 'R2', side: 'Stbd', lure: DEEP }] },
    { type: 'troll', key: 'L3', legId: 'L3', estStartTime: '10:20',
      rods: [{ rod: 'R3', side: 'Port', lure: BUCK }, { rod: 'R4', side: 'Stbd', lure: LIP }] },
  ];
  const p = { plan: { loadout: args.loadout }, timeline };
  const ral = rodsAtLaunch(p);
  assert.deepEqual(ral.tiedOn.keep, ['R1', 'R2', 'R3', 'R4', 'R5']);
  assert.deepEqual(ral.tiedOn.retie, ['R6']);
  assert.match(tiedOnLine(ral.tiedOn), /^From what your plan saved .* tied on: keep R1, R2, R3, R4, R5 as tied · re-tie R6\.$/);
  const r6 = ral.rods.find((r) => r.id === 'R6');
  assert.match(retieSaid(r6), /^Re-tie: was Swimbait 5" – Jighead · Plum\/Chart Tail — the pressure has fallen/);
  assert.equal(tryInsteadSaid(r6), `Not producing? Try ${SB5} · Plum/Chart Tail or ${LIP} · blue back chartreuse scale`);
  assert.match(tryInsteadSaid(r6, true), /Plum\/Chart Tail \(what was on\) or/);
  const panel = rodsAtLaunchPanelHtml(p, esc);
  assert.match(panel, /re-tie R6/);
  assert.match(panel, /Re-tie: was Swimbait 5&quot; – Jighead · Plum\/Chart Tail/);
  assert.match(panel, /Not producing\? Try Swimbait 5&quot; – Jighead · Plum\/Chart Tail or 3&quot; Lipless Crankbait/);
  const report = rodsAtLaunchHtml(p, esc);
  assert.match(report, /<b>From what your plan saved .* re-tie R6\.<\/b>/);
  assert.match(report, /Not producing\? Try .*\(what was on\)/);
  // the bag to re-tie from goes in the boat
  assert.ok(ral.pack.some((x) => x.bag === 'Saltwater Assassin Sea Shad 5"' && x.uses.includes('R6 if not producing')),
    JSON.stringify(ral.pack));
  assert.ok(ral.pack.some((x) => x.color === 'Live Threadfin Shad' && x.uses.some((u) => /R5 if not producing/.test(u))));
});

test('5. both planners read what is tied on and hand it to the prompt and the answer', () => {
  const pw = read('../js/modules/plan-water-ui.js');
  // What he says is On the boat comes first since 11/30 (what-is-on-the-boat-is-his-word.test.js); the saved plan after it.
  assert.match(pw, /tiedOn: onBoat\.tiedOn \|\| await tiedOnNow\(\{ slug: T\.r2Key, water: T\.lake, date: T\.dateStr \}\)/);
  const sw = read('../js/modules/smart-plan-v2-wiring.js');
  assert.match(sw, /tiedOn: onBoat\.tiedOn \|\| await tiedOnNow\(\{ slug: r2Key, water: inp\.lakeName, date: inp\.dateStr \}\)/);
  const sp = read('../js/modules/smart-plan-v2.js');
  assert.match(sp, /tiedOn: o\.tiedOn \|\| null,/);
  assert.match(sp, /planArgsFrom\(res, candidates, \{[^}]*tiedOn: o\.tiedOn \|\| null \}\)/);
  const pf = read('../js/modules/plan-from-water.js');
  assert.match(pf, /tiedOn: o\.tiedOn \|\| pa\.tiedOn \|\| null \}\)/);
  // and the saved file keeps the whole loadout, so the next re-run can read what this one tied on
  assert.match(read('../js/modules/plan-builder.js'), /loadout: v2\.loadout \? \{ \.\.\.v2\.loadout,\n\s+rods: \(v2\.loadout\.rods \|\| \[\]\)\.map\(\(r\) => \(\{ \.\.\.r \}\)\) \}/);
});
