// Head in goes in at the pass, and the way home is trolled while a rod is in the water.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 1/1/27 on Wateree, after Head in at the end of sweep 3: "End of sweep 3 into head in is dumb also ... I am
// turned away from the ramp and it had to turn all the way around. Plus I plan on trolling back so I had to decrease
// the speed back down". The log: the sweep's last piece carried the joint's turn toward sweep 4, the way home went in at
// its END with Us3.5;, and his 17 taps took it to 1.8. The rules live in autopilot-panel.js (DOM), so these read its
// source, as the speed tests before them do.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
const fnBody = (name) => {
  const at = panel.search(new RegExp(`(async )?function ${name}\\(`));
  assert.ok(at >= 0, name);
  return panel.slice(at, panel.indexOf('\n}\n', at));
};

describe('Head in goes in at the pass', () => {
  it('Head in on the pass card puts the way home in then, not at the sweep\'s end past the joint\'s turn', () => {
    const f = fnBody('answerCard');
    const pass = f.slice(f.indexOf("card.what === 'pass'"));
    assert.ok(pass.indexOf("if (choice === 'home') { await headIn(); return; }") >= 0, 'home goes in at once');
    assert.ok(pass.indexOf("choice === 'home'") < pass.indexOf('st.choice = choice;'), 'before the wait for the end');
    assert.doesNotMatch(pass, /Heading in when it gets back/);
  });

  it('the end of a sweep no longer waits to head in', () => {
    assert.doesNotMatch(panel, /picked === 'home'/);
  });
});

describe('the way home is trolled while a rod is in the water', () => {
  it('the way home with a rod ticked takes the troll\'s speed; none ticked, the run\'s', () => {
    const f = fnBody('homeTrollMph');
    assert.match(f, /cur\.name !== 'The way home'/);
    assert.match(f, /S\.trollSent == null \|\| !rodsInWaterNow\(\)\.length\) return null;/);
    // the box's own speed as he left the sweep (his taps on it counted), else the last one sent on a sweep or lap
    assert.match(f, /last\.kind === 'loop'\s*\? sp\.setMph : S\.trollSent/);
  });

  it('the plan\'s speed sends it in place of the run\'s, and a sweep or lap keeps what it sent', () => {
    const f = fnBody('planSpeedNow');
    assert.match(f, /const home = homeTrollMph\(cur\);\s+if \(home != null\) \{ out = home; S\.trollSent = home; S\.homeFrom = S\.day\.i; \}/);
    assert.match(f, /else if \(cur && cur\.kind === 'loop'\) S\.trollSent = out;/);
    assert.ok(f.indexOf('homeTrollMph(cur)') < f.indexOf('send(`Us'), 'before it is sent');
  });

  it('his taps on the way home are not his speed for the plan\'s 3.5 legs, and a new day starts clean', () => {
    assert.match(fnBody('noteHisSpeed'), /if \(S\.day && homeTrollMph\(S\.day\.pieces\[S\.day\.i\]\) != null\) return;/);
    const d = fnBody('startDay');
    assert.match(d, /S\.trollSent = null;/);
    assert.match(d, /S\.homeFrom = null;/);
  });
});
