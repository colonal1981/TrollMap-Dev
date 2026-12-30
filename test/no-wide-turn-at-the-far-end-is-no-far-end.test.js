// Personal use only, not for distribution or resale; not for navigation.
//
// NO WIDE TURN AT A SWEEP'S FAR END IS NO FAR END (12/30). Moultrie, lap 2: the way back was laid from the far end
// itself with no half circle, no wide turn fitted there either, and the box turned about 193 degrees with the lines out
// (13:09:58-13:11:07). His: "It was not a gentle curve and I am pretty sure it messed up lines", "It even shows it on my
// echomap that there was no planned turn there", "Ok just don't do that again lol".
//
// Not reproduced on the PC: his day was laid from that day's reports, and a replay from Short Stay lays a different day
// (every far end turned). This holds the rule where the far end is laid (plan-areas.js), in his words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/modules/plan-areas.js', import.meta.url), 'utf8');

test('a far end with no half circle and no wide turn that fits is not laid', () => {
  assert.match(src, /if \(!ft && \(wide\.linesIn \|\| \[\]\)\.some\(\(t\) => Math\.abs\(Number\(t\.atM\) - out\.lengthM\) <= 100\)\) return null;/);
  assert.match(src, /180 degree turns are a lost or tangled bait/);
  assert.match(src, /i would rather drop that second sweep then\s*\n\s*\/\/ turn where it tried to turn me/);
  assert.match(src, /const wideM = Math\.round\(wide\.legs\.reduce/, 'the sweep is still timed as fished, turns and all');
});