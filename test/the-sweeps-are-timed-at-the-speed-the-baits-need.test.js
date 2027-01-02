// The sweeps are timed at the speed the baits need (12/27).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan's Wednesday plan was laid at the app's 2 mph and fished at 1.6 to get the A-rig down to the fish: 502 minutes in a
// 420 minute day. His: "why wouldn't it either cut the sweep short or remove it? why 2mph?", "i would never run an a-rig
// at 2mph before i made this app... i was always told to troll them close to 1.5mph", and "sounds like we need to lay the
// baits and speeds before we lay the sweeps... that way they actually fit the day?"

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { speedForDepth } from '../js/data/lure-knowledge.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { areaDayBlock } from '../js/modules/plan-prompt.js';
import { TROLL_MPH } from '../js/modules/plan-water.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const ARIG = TACKLE_INVENTORY.find((l) => l.type === 'umbrella_rig' && /five 1\/2oz heads/.test(l.name));

describe('the speed comes before the sweeps', () => {
  // Since 12/30 the A-rig is set to his tap on the colour line, so it gets to 28-29 ft faster than it did (1.6 then).
  it('the A-rig\'s speed for the fish: 1.8 mph for 28-29 ft on his 120 ft, 2 mph where it gets there anyway, none past it', () => {
    assert.ok(ARIG);
    const deep = speedForDepth(ARIG, 28.5);
    assert.equal(deep.mph, 1.8);
    assert.equal(speedForDepth(ARIG, 32).mph, 1.6);
    assert.ok(deep.leadFt <= 120);
    assert.equal(speedForDepth(ARIG, 20).mph, 2.0);
    assert.equal(speedForDepth(ARIG, 40), null, 'deeper than it runs even at its slowest');
    assert.equal(speedForDepth(ARIG, 28.5, { fastestMph: 1.5 }).mph, 1.5, 'never faster than asked');
  });

  it('the sweeps are laid and timed at that speed, and the plan\'s legs with them', () => {
    const areas = read('../js/modules/plan-areas.js');
    const body = areas.slice(areas.indexOf('export function layAreas('), areas.indexOf('export function optionLoop('));
    assert.match(body, /const trollMph = fin\(o\.trollMph\) && o\.trollMph > 0 \? Number\(o\.trollMph\) : TROLL_MPH;/);
    const code = body.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    assert.equal((code.match(/TROLL_MPH/g) || []).length, 1, 'TROLL_MPH only as the default');
    const ui = read('../js/modules/plan-water-ui.js');
    assert.match(ui, /T\.layMph = need \? need\.mph :/);
    // laid at T.layMph first, and again at the speed the plan fishes (1/2/27, T.relayAt)
    assert.match(ui, /const lay = \(withBait, mph = T\.layMph\) => layAreas\(\{/);
    assert.match(ui, /cranks: runCrankbaits\(TACKLE_INVENTORY\), trollMph: mph,/);
    assert.match(ui, /trollMph: trollOrderOf\(picked\) && T\.areaDay \? T\.layMph : undefined,/);
    const pfw = read('../js/modules/plan-from-water.js');
    assert.match(pfw, /const trollMph = Number\(mphIn\) > 0 \? Number\(mphIn\) : TROLL_MPH;/);
    assert.match(pfw, /let D = dayFrom\(picked, o\.order, o\.troll, o\.trollMph, o\.trollMphWhy\);/);
    assert.match(pfw, /oneTroll = \{ troll: n \+ 1, legs: g\.length, first: k === 0, firstRunId: legs\[g\[0\]\]\.runId, mph: trollMph,/);
  });

  it('the model is told the speed the laps were laid for, and why', () => {
    const c = (runId, first, mph, why) => ({ runId, oneTroll: { troll: 1, legs: 2, first, firstRunId: 'a#lap1-out', mph, mphWhy: why } });
    const why = 'the speed his A-Rig needs to run 29 ft, the middle of the 25-32 ft the fish are at, on 120 ft of line';
    const b = areaDayBlock([c('a#lap1-out', true, 1.6, why), c('a#lap1-back', false, 1.6, why)]);
    assert.match(b, /whole laps to fit the day at 1\.6 mph -- the speed his A-Rig needs to run 29 ft/);
    assert.match(b, /NEVER RAISE IT TO FIT THE DISTANCE INTO THE TIME/);
    const plain = areaDayBlock([{ runId: 'a#lap1-out', oneTroll: { troll: 1, legs: 1, first: true, firstRunId: 'a#lap1-out' } }]);
    assert.match(plain, new RegExp(`whole laps to fit the day at ${TROLL_MPH} mph, and`));
  });

  it('the spreader and the spoon weight are sized at the speed the rod is fished, not at 2 mph', async () => {
    const { spreaderRig, spoonRig, planArgsFrom } = await import('../js/modules/plan-prompt.js');
    const BUCK = 'SPRO Prime Bucktail Jig 1oz (SBTJ-1)';
    const rod = { lure: BUCK, runsDepthFt: [26, 31], spreader: true };
    assert.equal(spreaderRig(rod).weightOz, 3, 'at 2 mph it takes the 3 oz');
    assert.equal(spreaderRig(rod, 1.6).weightOz, 2, 'at 1.6 the 2 oz gets there');
    assert.equal(typeof spoonRig({ lure: 'Nichols Lake Fork Flutter Spoon 5\" 1-1/8oz (FS14-118)', runsDepthFt: [20, 24] }, 1.6).weightOz, 'number');
    // planArgsFrom sizes it at the speed of the first leg the model puts the rod out on
    const src = read('../js/modules/plan-prompt.js');
    assert.match(src, /if \(r\.spreader\) \{ const rig = spreaderRig\(r, fishedAt\(r\.id\)\);/);
    assert.match(src, /const rig = spoonRig\(r, fishedAt\(r\.id\)\);/);
    assert.equal(typeof planArgsFrom, 'function');
  });
});