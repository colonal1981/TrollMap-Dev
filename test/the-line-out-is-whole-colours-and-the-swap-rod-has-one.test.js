// Personal use only, not for distribution or resale; not for navigation.
//
// THE LINE OUT IS WHOLE COLOURS, AND THE ROD HE SWAPS IN HAS ONE.
//
// Ryan, 12/31, of the timeline card: "this needs to now show the colors since we have something to actually put for the
// lead", then "no half of a color is difficult to judge... can we just use full colors to get close?". 1/2/27, his Lake
// Marion plan: "If they are not producing: put R3 (PROBEROS Scale Spoon...) on in place of R1" with no line out, where the
// plan's own 80 ft runs that spoon on its 2 oz weight 25-29 ft at 2 mph, under the 19.7 ft the troll came up to. And the
// same plan swapped R5's middle swimbait for another with no reason given. His yes to all of it: "lets do that build and
// the other fixes mentioned above".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assemblePlan, wholeColourLead } from '../js/modules/plan-assemble.js';
import { planToTimeline } from '../js/modules/plan-to-timeline.js';
import { lureNamed } from '../js/data/tackle-inventory.js';
import { depthWindow } from '../js/data/lure-knowledge.js';
import { COLOUR_FT, colourSay } from '../js/utils/in-the-water.js';
import { rodDepthCell } from '../js/modules/smart-plan-ui.js';

const BUILT = 'A-Rig – four 1/2oz heads, 3/4oz underspin middle (~4.35oz)';
const HIT = 'Berkley Deep Hit Stick 12';
const SPOON = 'PROBEROS Scale Spoon 4.7" 1.9oz (tinsel treble)';
const whole = (ft) => Math.abs(ft / COLOUR_FT - Math.round(ft / COLOUR_FT)) < 0.02;

test('a lead goes to the nearest whole colour that keeps the bait a foot off the floor, else the colour under it', () => {
  const rod = { id: 'R5', lure: BUILT, leadFt: 80 };
  // over the 19.7 ft the Marion troll came up to: 46 ft fitted, 2 colours runs 20-24, so 1 colour
  const lo = wholeColourLead(rod, { leadFt: 46 }, 2, lureNamed, 19.7);
  assert.deepEqual([lo.colours, lo.leadFt], [1, 33]);
  assert.ok(lo.runsDepthFt[1] <= 18.7, `runs ${lo.runsDepthFt.join('-')}`);
  // in deep water: 110 ft is nearest 3 colours (98 ft), his 120 ft most keeps it there
  const deep = wholeColourLead({ ...rod, leadFt: 110 }, null, 2, lureNamed, 45);
  assert.deepEqual([deep.colours, deep.leadFt], [3, 98]);
  const w = depthWindow(lureNamed(BUILT), { speedMph: 2, leadFt: 3 * COLOUR_FT });
  assert.deepEqual(deep.runsDepthFt, [w.min, w.max]);
  // no lead, nothing to round
  assert.equal(wholeColourLead({ id: 'R1', lure: HIT }, null, 2, lureNamed, 20), null);
  assert.equal(colourSay(33), '1 colour (33 ft)');
  assert.equal(colourSay(98), '3 colours (98 ft)');
});

const leg = (runId, min, median) => ({
  runId, lengthM: 1800, depthFt: median, depthMinFt: min, depthMaxFt: median + 8, maxRunDepthFt: min,
  start: [-80.0, 33.24], end: [-79.99, 33.25], coordinates: [[-80.0, 33.24], [-79.995, 33.245], [-79.99, 33.25]],
  passes: [], speedMph: 2.0,
  ifNotProducing: { rodId: 'R3', insteadOf: 'R1', why: 'a quiet flash for fish that follow' },
});
const rods = [
  { id: 'R1', lure: HIT, color: 'Black Gold', rig: 'fluoro', role: 'troll', leadFt: 55, runsDepthFt: [15, 19] },
  { id: 'R3', lure: SPOON, color: 'gold', rig: 'snap', role: 'troll', leadFt: 80, runsDepthFt: [16, 19], inlineWeightOz: 2 },
  { id: 'R5', lure: BUILT, rig: 'snap', role: 'troll', leadFt: 80, runsDepthFt: [15, 19] },
];
const build = (wholeColours) => assemblePlan({
  candidates: [leg('lake_marion#area1-lap1-out', 21, 26)], launch: [-80.01, 33.235], loadout: { rods },
  deploy: { 'lake_marion#area1-lap1-out': { port: 'R5', starboard: 'R1' } },
  stops: [], changes: [], launchTime: '10:00', returnTime: '17:00', usableAh: 80, lureByName: lureNamed, wholeColours,
});

test('on the live planners every line out is whole colours, held off the floor, and the swap rod gets its own', () => {
  const plan = build(true);
  const l = plan.legs.find((x) => x.type === 'troll');
  for (const id of ['R1', 'R5']) {
    const p = l.rodPlan && l.rodPlan[id];
    assert.ok(p && whole(p.leadFt), `${id} ${p && p.leadFt}`);
    assert.ok(p.runsDepthFt[1] <= 20, `${id} runs ${p.runsDepthFt.join('-')} over 21 ft`);
  }
  // the fallback stays as the model gave it; its line out sits beside it
  assert.deepEqual(l.ifNotProducing, { rodId: 'R3', insteadOf: 'R1', why: 'a quiet flash for fish that follow' });
  const s = l.ifNotProducingLine;
  assert.ok(s && whole(s.leadFt) && s.leadFt < 80, JSON.stringify(s));
  assert.ok(s.runsFt[1] <= 20, `the spoon runs ${s.runsFt.join('-')}`);
  const card = planToTimeline(plan).timeline.find((c) => c.legType === 'troll');
  const said = `on in place of R1, on ${colourSay(s.leadFt)} to run about ${s.runsFt[0]}\u2013${s.runsFt[1]} ft`;
  assert.ok(JSON.stringify(card).includes(said), said);
});

test('without the live planners\' word the leads stay in feet, as fitted', () => {
  const l = build(false).legs.find((x) => x.type === 'troll');
  // the Hit Stick's 55 ft clears 21 ft (16-20), so it is left at 55, not rounded to a colour
  assert.equal(l.rodPlan.R1.leadFt ?? 55, 55, JSON.stringify(l.rodPlan.R1));
  assert.equal(l.rodPlan.R1.colours, undefined);
  assert.ok(l.ifNotProducingLine && l.ifNotProducingLine.leadFt > 0);
});

test('the card prints each rod\'s line out in colours, and both planners ask for whole colours', () => {
  assert.match(rodDepthCell('Port', { lead: 33, depth: '11–15' }), /^Port 1 colour \(33 ft\) · 11–15 ft/);
  assert.match(rodDepthCell('Stbd', { lead: 46, depth: '14–18' }), /^Stbd 46 ft · 14–18 ft/);
  for (const f of ['../js/modules/plan-water-ui.js', '../js/modules/smart-plan-v2-wiring.js']) {
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /wholeColours: true,/, f);
  }
  assert.match(readFileSync(new URL('../js/modules/plan-from-water.js', import.meta.url), 'utf8'), /wholeColours: !!o\.wholeColours,/);
  assert.match(readFileSync(new URL('../js/modules/smart-plan-v2.js', import.meta.url), 'utf8'), /wholeColours: !!o\.wholeColours,/);
});
