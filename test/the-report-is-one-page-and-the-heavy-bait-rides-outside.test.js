// Personal use only, not for distribution or resale; not for navigation.
//
// THE REPORT IS ONE PAGE, AND THE HEAVIEST SINKING BAIT RIDES THE OUTSIDE OF THE TURNS.
//
// Ryan, 1/2/27: "actually i am not even certain i am reading the html anymore because it has too much crap on it... is there
// a better way to present it? now that my phone is open and used on the water?"; shown the one page (at the ramp, the day,
// only the warnings that ask him to do something, a short why), "yeah lets do it". And 12/30 on Moultrie, after two snags
// in left turns with the A-rig on the left rod: "Or keep the a rig on the outside of turns", then, put to him, "Works for
// me... And that goes for whatever heavy sinking lure I have on... Heaviest to the outside makes sense if it is achievable".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOnePageHtml, whyThisDay, clockPlus } from '../js/modules/plan-one-page.js';
import { turnsEachWay, sinkingOz, heavyToTheOutside } from '../js/modules/plan-from-water.js';
import { lureNamed } from '../js/data/tackle-inventory.js';
import { esc } from '../js/utils/escape.js';

const BUILT = 'A-Rig – four 1/2oz heads, 3/4oz underspin middle (~4.35oz)';
const HIT = 'Berkley Deep Hit Stick 12';
const SPOON = 'PROBEROS Scale Spoon 4.7" 1.9oz (tinsel treble)';

test('the one page: the rods, the day with each line out in colours, the warnings to act on, and the why', () => {
  const p = {
    meta: { name: 'Lake Marion – Rowland AM Troll Jan 2', date: '2027-01-02', ramp: 'Rowland Subdivision', lake: 'Lake Marion, SC',
            species: ['Striped Bass'], launchTime: '10:00', returnTime: '17:00', waterTemp: '51.1', clarity: 'Stained',
            weather: 'Wind NW 3 mph' },
    plan: { safety: { isGo: true }, warnings: ['R6: rig a second A-rig before you leave'], loadout: { rods: [] }, legs: [] },
    rationale: 'Troll today: the overcast morning is the best light.\n\nWHAT THE SONAR SHOULD SHOW\nbait balls at 12-20 ft',
    timeline: [
      { type: 'troll', legType: 'transit', role: null, estStartTime: '10:00', estDurationMin: 6, speedMph: 3.5, stats: { distMi: 0.3 } },
      { type: 'troll', legType: 'troll', estStartTime: '10:06', estDurationMin: 341, speedMph: 2, label: '11.3 mi · 4 sweeps',
        sweepsWord: 'Sweeps', sweepsSaid: '1 southeast out and back, 3.1 mi',
        rods: [{ side: 'Port', rod: 'R5', lure: BUILT, lead: 33, depth: '11–15', clearance: { gap: 5, taps: false } },
               { side: 'Stbd', rod: 'R1', lure: HIT, color: 'Black Gold', lead: 33, depth: '11–14', clearance: { gap: 6, taps: false } }],
        fallbackSaid: 'If they are not producing: put R3 (PROBEROS) on in place of R1, on 1 colour (33 ft) to run about 14–18 ft.' },
      { type: 'troll', legType: 'troll', trollCont: { of: 'L1' }, estStartTime: '10:51', estDurationMin: 47, rods: [] },
      { type: 'troll', legType: 'transit', role: 'return', estStartTime: '15:47', estDurationMin: 5, speedMph: 3.5, stats: { distMi: 0.3 } },
    ],
  };
  const html = planOnePageHtml(p, esc);
  for (const h of ['🧭 The Day', '⚠ Before You Launch', 'Why This Day']) assert.ok(html.includes(h), h);
  assert.ok(html.includes('<b>1 colour (33 ft)</b> · 11–15 ft · 5 ft up'));
  assert.ok(html.includes('on 1 colour (33 ft) to run about 14–18 ft'));
  assert.ok(html.includes('R6: rig a second A-rig before you leave'));
  assert.ok(html.includes('Troll today: the overcast morning is the best light.'));
  assert.ok(!html.includes('WHAT THE SONAR SHOULD SHOW'), 'the why is its first paragraph only');
  assert.ok(html.includes('<td><b>15:52</b></td><td colspan="3"><b>At the ramp</b></td>'));
  assert.equal((html.match(/11\.3 mi · 4 sweeps/g) || []).length, 1, 'one troll, one row');
  for (const gone of ['Autonomous AI Reasoning', 'Colors Per Lure', 'Fish-Fight Protocol', 'Pre-Launch Checklist',
                      'Battery Scenarios', 'What the model answered', 'Professional Spread', 'TRIP DECISION']) {
    assert.ok(!html.includes(gone), gone);
  }
  assert.equal(whyThisDay(''), '');
  assert.equal(clockPlus('10:06', 341), '15:47');
  // Preview, Print and the saved HTML draw it
  const pb = readFileSync(new URL('../js/modules/plan-builder.js', import.meta.url), 'utf8');
  assert.match(pb, /return planOnePageHtml\(p, esc\);/);
  assert.ok(pb.split('\n').length < 2100, 'the old report is gone from plan-builder.js');
});

// a troll out north 1 km and back round a right-hand half circle, twice
const north = (x0, y0) => Array.from({ length: 11 }, (_, k) => [x0, y0 + k * 0.0009]);
const halfRight = (cx, cy, r) => Array.from({ length: 19 }, (_, k) => {
  const a = Math.PI - (k * Math.PI) / 18;      // from the west side over the top to the east side: clockwise
  return [cx + r * Math.cos(a) / Math.cos(cy * Math.PI / 180), cy + r * Math.sin(a)];
});
const lapRight = () => {
  const out = north(-80, 33.5);
  const top = out[out.length - 1];
  // from its second point: its first is the way out's last, give or take the float
  const turn = halfRight(top[0] + 0.0003 / Math.cos(33.5 * Math.PI / 180), top[1], 0.0003).slice(1);
  const back = north(turn[turn.length - 1][0], 33.5).reverse();
  return [out, [...turn, ...back]];
};

test('the turns are added up each way, and a mostly-right troll puts the heavier sinking bait to port', () => {
  const [a, b] = lapRight();
  const way = turnsEachWay([a, b]);
  assert.equal(way.mostly, 'right', JSON.stringify(way));
  assert.ok(way.right >= 170 && way.left < 20, JSON.stringify(way));
  const mirror = (line) => line.map(([x, y]) => [-160 - x, y]);
  assert.equal(turnsEachWay([mirror(a), mirror(b)]).mostly, 'left');
  // an S: the lap right, then a half circle left at its foot and on north again -- as much left as right
  const foot = b[b.length - 1], cos = Math.cos(33.5 * Math.PI / 180);
  const halfLeft = Array.from({ length: 19 }, (_, k) => {
    const t = Math.PI + (k * Math.PI) / 18;
    return [foot[0] + 0.0003 / cos + (0.0003 * Math.cos(t)) / cos, foot[1] + 0.0003 * Math.sin(t)];
  }).slice(1);
  const upAgain = north(halfLeft[halfLeft.length - 1][0], 33.5);
  const s2 = turnsEachWay([a, b, [...halfLeft, ...upAgain]]);
  assert.equal(s2.mostly, null, `mixed turns say nothing: ${JSON.stringify(s2)}`);

  assert.equal(sinkingOz({ id: 'R5', lure: BUILT }, lureNamed), 4.35);
  assert.equal(sinkingOz({ id: 'R3', lure: SPOON, inlineWeightOz: 2 }, lureNamed), 3.9);
  assert.equal(sinkingOz({ id: 'R1', lure: HIT }, lureNamed), null, 'a crankbait floats up when it slows');

  const legs = [{ runId: 'w#area1-lap1-out', coordinates: a, oneTroll: { firstRunId: 'w#area1-lap1-out', first: true } },
                { runId: 'w#area1-lap1-back', coordinates: b, oneTroll: { firstRunId: 'w#area1-lap1-out', first: false } }];
  const rods = [{ id: 'R1', lure: HIT }, { id: 'R5', lure: BUILT }];
  const deploy = { 'w#area1-lap1-out': { port: 'R1', starboard: 'R5' }, 'w#area1-lap1-back': { port: 'R1', starboard: 'R5' } };
  const said = heavyToTheOutside(legs, deploy, rods, lureNamed);
  assert.deepEqual(deploy['w#area1-lap1-out'], { port: 'R5', starboard: 'R1' });
  assert.deepEqual(deploy['w#area1-lap1-back'], { port: 'R5', starboard: 'R1' });
  assert.match(said[0], /R5 \(A-Rig.*\) goes port, because this troll turns right \d+° and left \d+°\.$/);
  // already outside: nothing moves, nothing said
  assert.deepEqual(heavyToTheOutside(legs, deploy, rods, lureNamed), []);
  // two crankbaits: nothing sinks, nothing moves
  const two = { 'w#area1-lap1-out': { port: 'R1', starboard: 'R2' } };
  assert.deepEqual(heavyToTheOutside(legs.slice(0, 1), two, [{ id: 'R1', lure: HIT }, { id: 'R2', lure: HIT }], lureNamed), []);
  assert.deepEqual(two['w#area1-lap1-out'], { port: 'R1', starboard: 'R2' });
});
