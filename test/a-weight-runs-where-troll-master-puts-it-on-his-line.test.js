// Personal use only, not for distribution or resale; not for navigation.
//
// A WEIGHT RUNS WHERE TROLL MASTER PUTS IT ON HIS LINE.
//
// Ryan, 2026-12-27, of his Dec 30 plan's 1 oz bucktail at "28-32 ft" on 120 ft at 2 mph: "how sure are we that a 1 oz
// bucktail at 2mph actually gets that deep?", then "is there better data we should be basing this stuff on?". The depth
// came from a ratio nobody had measured. He ran the Troll Master Depth Calculator's bucktail on his own line (PowerPro
// 30 lb, 5 ft leader) twelve times; its first run, 1 oz at 2 mph to 15 ft, wanted 178 ft of line, and his word was
// "This tells me we are wayyyyy off". These are his runs, held to the curve the app now works every sinking bait from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sinkerDepthFt, sinkerLineFt, leadForDepth, depthWindow, diverDepthFt, LURE_KNOWLEDGE }
  from '../js/data/lure-knowledge.js';
import { DIVER, withDiver, TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { diverBlock } from '../js/modules/plan-prompt.js';

// [bucktail oz, weight ahead oz, mph, depth ft, line ft] -- his runs, as Troll Master gave them
const HIS_RUNS = [
  [1, 0, 2.0, 15, 178.0], [1, 0, 2.0, 10, 59.9], [1, 0, 2.0, 12, 93.3], [1, 0, 1.5, 15, 69.5],
  [1, 0, 1.5, 20, 158], [1, 0, 2.5, 10, 104.3], [0.5, 0, 2.0, 10, 213.2], [2, 0, 2.0, 15, 58.6],
  [2, 0, 2.0, 20, 114.2], [1, 2, 2.0, 20, 61.9], [1, 2, 2.0, 25, 100.7], [1, 2, 1.5, 25, 48.4],
];

// and on PowerPro 20 lb (0.23 mm), the same bucktail, for a thinner braid
const ON_20LB = [
  [1, 0, 2.0, 10, 45.3], [1, 0, 2.0, 12, 67.3], [1, 0, 2.0, 15, 118.2], [1, 0, 1.5, 15, 51.0],
  [2, 0, 2.0, 20, 85.8], [1, 2, 2.0, 25, 79.1],
];

test('his runs on the thinner line come back within half a foot too, and thinner line runs deeper', () => {
  for (const [oz, ahead, mph, depth, line] of ON_20LB) {
    const d = sinkerDepthFt(oz + ahead, mph, line, 0.23);
    assert.ok(Math.abs(d - depth) < 0.5, `0.23 mm, ${oz} oz + ${ahead} at ${mph} mph on ${line} ft: ${d.toFixed(2)} vs ${depth}`);
  }
  const on = (mm) => sinkerDepthFt(1, 2.0, 120, mm);
  assert.ok(on(0.23) > on(0.26) && on(0.26) > on(0.28), [on(0.23), on(0.26), on(0.28)].join(' '));
  assert.ok(on(0.23) - on(0.28) < 2.5, 'a few hundredths of a millimetre is a foot or two, not a different bait');
});

test('every one of his twelve runs comes back within half a foot', () => {
  for (const [oz, ahead, mph, depth, line] of HIS_RUNS) {
    const d = sinkerDepthFt(oz + ahead, mph, line, 0.28);
    assert.ok(Math.abs(d - depth) < 0.5, `${oz} oz + ${ahead} at ${mph} mph on ${line} ft: ${d.toFixed(2)} vs ${depth}`);
    const L = sinkerLineFt(oz + ahead, mph, depth, 0.28);
    // the line within a tenth: where the curve is flat (2.5 mph, 10 ft) a quarter foot is 8 ft of line
    assert.ok(Math.abs(L - line) / line < 0.1, `line for ${depth} ft: ${L.toFixed(1)} vs ${line}`);
  }
});

test('the bucktail in his plan: 1 oz on 120 ft at 2 mph runs about 14 ft, not 28-32', () => {
  const buck = { type: 'bucktail', weightOz: 1 };
  const w = depthWindow(buck, { speedMph: 2.0, leadFt: 120 });
  // 13.9 ft on his DASEE (0.26 mm, an estimate); 13.2 on PowerPro 30
  assert.ok(w.max >= 14 && w.max <= 16 && w.min >= 12, JSON.stringify(w));
  assert.ok(leadForDepth(buck, 28, 2.0) > 1000, 'no line he runs puts it at 28 ft');
  // behind his 2 oz weight it gets there, a little slower
  const weighted = { type: 'bucktail', weightOz: 1, inlineWeightOz: 2 };
  assert.ok(leadForDepth(weighted, 28, 1.7) <= 120, String(leadForDepth(weighted, 28, 1.7)));
  assert.match(w.depthFrom, /Troll Master/);
});

test('the plan is told how deep his line takes the bucktail, not that it goes as deep as it is fed', async () => {
  const { buildPlanRequest } = await import('../js/modules/plan-prompt.js');
  const names = ['SPRO Prime Bucktail Jig 1oz (SBTJ-1)', 'A-Rig – five 1/2oz heads (~4.1oz)'];
  const byName = (n) => TACKLE_INVENTORY.find((l) => l.name === n) || null;
  const p = buildPlanRequest({ water: 'Lake Moultrie, SC', ramp: 'Short Stay', date: '2026-12-30', launchTime: '07:00',
    returnTime: '15:00', species: ['Striped Bass'], conditions: {}, tackle: names, trollable: names, lureByName: byName,
    candidates: [] }).user;
  assert.match(p, /SPRO Prime Bucktail Jig 1oz \(SBTJ-1\) — [^\n]*on his 120 ft it runs about 19 ft at 1\.5 mph, 14 at 2 and 11 at 2\.5 \(Troll Master's numbers for his line; an estimate\)/);
  assert.match(p, /A-Rig – five 1\/2oz heads[^\n]*set to his own reading of it: his A-rig tapped a 29\.5 ft hump/);
  assert.doesNotMatch(p, /it will go as deep as you feed it/);
});

test('slower is deeper and more line buys less and less', () => {
  const buck = { type: 'bucktail', weightOz: 1 };
  const at = (mph, lead) => sinkerDepthFt(1, mph, lead);
  assert.ok(at(1.5, 120) > at(2.0, 120) + 4 && at(2.0, 120) > at(2.5, 120) + 2);
  assert.ok(at(2.0, 140) - at(2.0, 120) < at(2.0, 80) - at(2.0, 60));
  assert.ok(leadForDepth(buck, 12, 1.5) < leadForDepth(buck, 12, 2.0));
});

test('his spoon on the 2 oz weight still runs about 20 ft on 70 ft at 2 mph ("About 20 ft sounds right")', () => {
  const spoon = TACKLE_INVENTORY.find((l) => l.type === 'flutter_spoon' && Number(l.weightOz) === 0.75);
  assert.ok(spoon, 'a 3/4 oz spoon in the box');
  const w = depthWindow({ ...spoon, inlineWeightOz: 2 }, { speedMph: 2.0, leadFt: 70 });
  assert.ok(Math.abs((w.min + w.max) / 2 - 20) <= 1, JSON.stringify(w));
});

// 12/30 on Moultrie, on the colour line (a line out he knew): the tap the A-rig is set to, and the day's two other touches.
test('his A-rig taps 29.5 ft on 4 colours at 1.87 mph (12/30), and the 12:30 wood fits it', () => {
  const rig = TACKLE_INVENTORY.find((l) => l.type === 'umbrella_rig' && Math.abs(l.weightOz - 4.1) < 1e-9);
  assert.ok(rig);
  const his = { ...rig, weightOz: 1.6 + 4 * 0.5 + 0.75 };   // his 3/4 oz underspin in the centre
  const mid = (w) => (w.min + w.max) / 2;
  const tap = depthWindow(his, { speedMph: 1.87, leadFt: 131 });
  assert.ok(Math.abs(mid(tap) - 29.5) <= 1, JSON.stringify(tap));
  const wood = depthWindow(his, { speedMph: 1.7, leadFt: 164 });   // 5 colours, wood topping out at 33.4 over 35.8 ft
  assert.ok(Math.abs(mid(wood) - 34.6) <= 2, JSON.stringify(wood));
  assert.match(LURE_KNOWLEDGE.umbrella_rig.sinksAs.said, /12\/30/, 'its own reading is kept with it');
});

test('the Jet Diver on his braid: 20 ft on 88 ft, 25 on 173, the same at every speed he ran', () => {
  assert.ok(DIVER && DIVER.curve);
  assert.ok(Math.abs(diverDepthFt(DIVER, 87.9, 0.28) - 20) < 0.05);
  assert.ok(Math.abs(diverDepthFt(DIVER, 173.3, 0.28) - 25) < 0.05);
  // and on PowerPro 20 lb: 20 ft on 67.4, 25 on 121.4; a line between the two runs between them
  assert.ok(Math.abs(diverDepthFt(DIVER, 67.4, 0.23) - 20) < 0.05);
  assert.ok(Math.abs(diverDepthFt(DIVER, 121.4, 0.23) - 25) < 0.05);
  const mid = diverDepthFt(DIVER, 100, 0.26);
  assert.ok(mid > diverDepthFt(DIVER, 100, 0.28) && mid < diverDepthFt(DIVER, 100, 0.23), String(mid));
  const frit = TACKLE_INVENTORY.find((l) => /Frittside 5/.test(l.name));
  for (const mph of [1.5, 2.0, 2.5]) {
    const w = depthWindow(withDiver(frit), { speedMph: mph, leadFt: 100 });
    assert.equal(w.min, 22, `${mph} mph`);   // 21.8 on his DASEE (0.26, an estimate); 21.0 on PowerPro 30
    assert.equal(w.atCeiling, false, 'more line is a little deeper, not a ceiling');
  }
  assert.match(diverBlock(), /Troll Master/);
  assert.match(diverBlock(), /about 22 ft on 100 ft of line and 23 on 120/);
});

// 12/29, his "after making the line change": the RUNCL Seaniffer X8 30 lb on his reels, "Dia.010"/.26mm" on its own label.
test('the braid on his reels is the RUNCL, at the same 0.26 mm, so the depths do not move', async () => {
  const { FISHING_STYLE, RUNCL_X8_30, DASEE_X8_30 } = await import('../js/data/fishing-style-profile.js');
  const { hisLine } = await import('../js/data/lure-knowledge.js');
  assert.equal(FISHING_STYLE.rigging.mainLine, RUNCL_X8_30);
  assert.equal(hisLine().name, '30 lb RUNCL Seaniffer X8 braid');
  assert.equal(hisLine().mm, DASEE_X8_30.mm, 'the same thickness as the DASEE estimate');
  assert.equal(LURE_KNOWLEDGE.umbrella_rig.sinksAs.onMm, RUNCL_X8_30.mm, 'his 12/30 A-rig reading stays on the line it was made on');
  assert.match(diverBlock(), /On his 30 lb RUNCL Seaniffer X8 braid/);
});
