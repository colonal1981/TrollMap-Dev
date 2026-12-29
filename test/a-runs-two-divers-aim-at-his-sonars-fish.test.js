// A run's two deep divers aim at the same fish as the day's baits (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan: "for lakes where my sonar has been are the reports even used at this point?" Where his trips here this time of
// year count enough fish, his sonar lays the water and aims the day's baits (his-sonar-picks-the-water,
// the-baits-go-where-the-fish-are-over-the-water). The two divers on a run to an area were still picked for the
// reports' fish depth: on Wateree for Dec 30 the reports' 13-17 ft put 14-19 ft baits on a run, where his sonar's fish
// 10 ft or more off the bottom over that water are 22-29 ft. Now his sonar's depth picks them too; the reports' only
// where his sonar does not aim the baits.
//
// What these hold:
//   1. the pair follows the fish depth it is given (his bag, a run over 45 ft of water);
//   2. the Water tab hands the run his sonar's aim where it has one, else the reports', as before;
//   3. the status line and the prompt say whose depth it is, with the reports' beside it.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runDivers, runCrankbaits } from '../js/modules/plan-areas.js';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';

const overlaps = (r, f) => Math.min(r.max, f[1]) > Math.max(r.min, f[0]);

describe("a run's two divers", () => {
  it('1. go where the fish depth they are given is', () => {
    const cranks = runCrankbaits(TACKLE_INVENTORY);
    const depths = Array(120).fill(45), cum = depths.map((_, i) => i * 40);
    const reports = runDivers(depths, cum, cranks, { fishFt: [13, 17] });
    const his = runDivers(depths, cum, cranks, { fishFt: [22, 29] });
    assert.equal(his.inFish, 'both');
    assert.ok(his.rods.every((r) => overlaps(r, [22, 29])), his.rods.map((r) => `${r.name} ${r.min}-${r.max}`).join(', '));
    assert.ok(reports.rods.every((r) => overlaps(r, [13, 17])));
    assert.notDeepEqual(his.rods.map((r) => r.name), reports.rods.map((r) => r.name),
      "the reports' 13-17 ft and his sonar's 22-29 ft take different baits");
  });
});

describe('the Water tab', () => {
  const ui = readFileSync(new URL('../js/modules/plan-water-ui.js', import.meta.url), 'utf8');
  const prompt = readFileSync(new URL('../js/modules/plan-prompt.js', import.meta.url), 'utf8');
  it("2. hands the run his sonar's aim where it has one, else the reports'", () => {
    assert.match(ui, /const reportsFish = RA \? RA\.fishFt : \(rep && rep\.fishFt\) \|\| null;/);
    assert.match(ui, /const hisAim = aimDepth && aimDepth\.overHisWater \? aimBand : null;/);
    assert.match(ui, /offsetFt: T\.offsetFt \|\| 0, places, waterFt, fishFt: hisAim \|\| reportsFish,/);
    assert.doesNotMatch(ui, /fishFt: RA \? RA\.fishFt/);
  });
  it('3. says whose depth it is, with the reports\' beside it', () => {
    assert.match(ui, /T\.areaDay\.fishFrom = hisAim \? 'his-sonar' : 'reports';/);
    assert.match(ui, /day\.fishFrom === 'his-sonar'\s*\n\s*\? `Your sonar's fish over it, the ones the baits are aimed at, were \$\{downSaid\(day\.fishFt\)\} ft down, and a run's two divers are picked for that`/);
    assert.match(ui, /\(the reports put the fish \$\{downSaid\(day\.hisWater\.reportsFishFt\)\} ft down\)/);
    assert.match(ui, /: `The reports put the fish \$\{downSaid\(day\.fishFt\)\} ft down\. `\)/);
    assert.match(prompt, /to sit near the fish's depth \(his own sonar's where his trips here this time of year cover\s*\n\s*the water, else the reports'\)/);
    assert.doesNotMatch(prompt, /the depth the reports put the fish/);
  });
});
