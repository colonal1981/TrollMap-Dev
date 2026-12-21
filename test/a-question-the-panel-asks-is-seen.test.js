// A question the steering panel asks is seen.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-21 in the garage, after turning the triangle to re-center the rod: "I hit the button to save center
// don't know why it didn't work", then "I pressed it before I told you to load it". Save the rod's spot as center sits
// in Adjust, at the bottom of a panel that scrolls; it asks first, and the card is drawn at the panel's top, off screen,
// so nothing was ever sent (the day's log has no "> Z"). Park and Clear the route ask the same way.
//
// What this holds: asking brings the panel back to its top, and the card is the first thing on it.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');

describe('a question the steering panel asks is seen', () => {
  it('asking scrolls the panel to its top', () => {
    const start = src.indexOf('function ask(');
    const body = src.slice(start, src.indexOf('\n}\n', start));
    assert.ok(start >= 0, 'ask() is in the panel');
    assert.match(body, /S\.el\.scrollTop\s*=\s*0/);
  });

  it('the card is drawn before everything else on the panel', () => {
    const first = src.indexOf("put('ask'");
    assert.ok(first >= 0);
    for (const part of ["put('fish'", "put('speed'", "put('btns'", "put('adjust'", "put('route'"]) {
      assert.ok(first < src.indexOf(part), `${part} comes after the card`);
    }
  });

  it('Save center, Park and Clear the route ask first', () => {
    assert.match(src, /Save where the rod is now as center\?/);
    assert.match(src, /Park: pull the rod all the way in\?/);
    assert.match(src, /Clear the route out of the box\?/);
  });
});
