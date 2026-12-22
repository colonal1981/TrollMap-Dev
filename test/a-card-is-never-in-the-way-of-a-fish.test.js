// A card is never in the way of a fish.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-22 on Wateree, after a striper at 14:03: "I had to dismiss or acknowledge the shallow warning to press
// fish on". The cards sit at the top over the map, capped at 55% of the screen, and on his phone that still reached the
// dock. The panel is DOM, so these read its source, as the panel's other tests do.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const panel = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
const fnBody = (name) => {
  const at = panel.indexOf(`function ${name}(`);
  assert.ok(at >= 0, name);
  return panel.slice(at, panel.indexOf('\n}\n', at));
};

describe('a card is never in the way of a fish', () => {
  it('every card drawn is measured to end above the dock', () => {
    assert.match(fnBody('drawPop'), /el\.style\.display = '';\s+fitAboveDock\(el\);/);
    const f = fnBody('fitAboveDock');
    assert.match(f, /const dock = S\.el;/);
    assert.match(f, /el\.style\.maxHeight = `\$\{Math\.max\(120, Math\.floor\(d\.top - c\.top - 8\)\)\}px`/);
    assert.match(panel, /\.ap-panel\{position:absolute;left:0;right:0;bottom:0;/, 'S.el is the dock along the bottom');
  });

  it('Fish on takes down a card with nothing to answer, and the shoals and wood queued behind it', () => {
    const f = fnBody('fishPress');
    assert.match(f, /P\.queue = P\.queue\.filter\(\(p\) => p\.kind !== 'depth' && p\.kind !== 'wood'\);/);
    assert.match(f, /if \(P\.showing && !P\.showing\.yes && !P\.showing\.choices\) \{ P\.showing = null; drawPop\(\); \}/);
  });

  // Then: "It wasnt in the way. I pressed fish on. Nothing happened. Dismissed the shallow water warning then pressed
  // again and it went into the correct mode." The day log had the second press only.
  it('each touch and each click on Fish on, Back to trolling and Stop goes in the day log', () => {
    assert.match(panel, /box\.addEventListener\('pointerdown', \(e\) => \{/);
    assert.match(panel, /keepLine\(`TOUCH \$\{b\.getAttribute\('data-ap'\) \|\| 'stop'\}\$\{card \? ` \(card up: \$\{card\.title\}\)` : ''\}`, 'app'\);/);
    assert.match(fnBody('onPanelClick'), /keepLine\(`CLICK \$\{tapped\}/);
    // the lines are not read as bites: the trip reader and the catch drop read "FISH on <lat>,<lon>"
    assert.doesNotMatch('14:03:40.000 TOUCH fish', /^\S+ FISH on /);
  });

  it('while the fish is on no card comes up from the plan, and they come back after', () => {
    const c = fnBody('checkPops');
    assert.match(c, /if \(S\.fish && \(p\.kind === 'depth' \|\| p\.kind === 'wood'\)\) continue;/);
    assert.match(c, /if \(!P\.showing && !S\.fish\) showNextPop\(\);/);
    assert.match(fnBody('fishBackPress'), /if \(!S\.pops\.showing\) showNextPop\(\);/);
  });
});
