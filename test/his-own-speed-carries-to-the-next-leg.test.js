// His own speed carries to the next leg the plan gives the same speed.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22 at Wateree: he had the box at 2.0 from 11:26; at 12:14 the way back of lap 1 went in with the
// plan's 1.8 and he pressed + twice again. Asked whether a speed he sets should carry to the next leg: "Probably".
// The rule lives in autopilot-panel.js (DOM), so these read its source, as the speed tests before it do.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
const fnBody = (name) => {
  const at = panel.indexOf(`function ${name}(`);
  assert.ok(at >= 0, name);
  return panel.slice(at, panel.indexOf('\n}\n', at));
};

describe('his own speed carries to the next leg', () => {
  it('a speed other than the plan\'s last is his, kept with the plan speed it replaced; not Fish on\'s', () => {
    const f = fnBody('noteHisSpeed');
    assert.match(f, /if \(S\.fish \|\| !sp\.cruise/);
    assert.match(f, /S\.hisSpeed = \{ base: S\.planSpeedSent, mph: sp\.setMph \}/);
    assert.match(f, /S\.hisSpeed = null;\s+\/\/ he put it back to the plan's/);
  });

  it('the next leg the plan calls the same speed gets his; another speed gets the plan\'s', () => {
    const f = fnBody('planSpeedNow');
    assert.ok(f.indexOf('noteHisSpeed();') < f.indexOf('S.planSpeedSent = mph;'), 'his is read before the plan\'s is taken');
    assert.match(f, /const his = S\.hisSpeed && near\(S\.hisSpeed\.base, mph\) \? S\.hisSpeed\.mph : null;/);
    assert.match(f, /send\(`Us\$\{out\.toFixed\(1\)\};`\)/);
  });

  it('Fish on notes his before its own slow speed goes in, and a new day starts on the plan\'s', () => {
    const fish = fnBody('fishPress');
    assert.ok(fish.indexOf('noteHisSpeed();') < fish.indexOf('const f = fishOn('));
    assert.match(fnBody('startDay'), /S\.hisSpeed = null;/);
  });
});
