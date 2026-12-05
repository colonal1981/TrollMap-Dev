// A send waits for Follow.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-04. Ryan's garage test: "So sending the plan immediately starts it following it. So I sent it in the garage
// with everything connected and it tried to get me to sweep 1 lol". Offered: wait for Follow only when the boat is more
// than 500 m from the route. His answer: "actually i think i want a follow press no matter what after the send... and
// that is because what if it sends the wrong plan or something... then does it try to steer me somewhere else?"
//
// What these hold (autopilot-panel.js sendRoute(), autopilot-route.js loadedText()):
//   1. Send the plan, a piece picked from the list, a tapped route and an Option put the route in the box and stop: no
//      "G" is sent; the panel says what went in, whose plan, and how far its nearest point is from the boat;
//   2. what the day does by itself once he is following (a lap into the next, a run into its loop, going round again)
//      and his answers to its cards (Turn here, Across, Farther, Go, another pass, Head in) still follow at once: on
//      11/28 he chose "Carry on into the next lap", and those come with lines out and the phone maybe in a pocket.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadedText, planName } from '../js/utils/autopilot-route.js';

const panel = fs.readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
const body = (name) => {
  const m = panel.match(new RegExp(`(?:async )?function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`));
  assert.ok(m, `function ${name}`);
  return m[0];
};

test('1. the panel says what is in the box, whose plan it is, and how far it is: a wrong plan reads miles off', () => {
  const plan = { meta: { water: 'Lake Wateree, SC', ramp: 'Clearwater Cove', date: '2026-12-05' } };
  assert.equal(planName(plan), 'Clearwater Cove, 2026-12-05');
  assert.equal(planName({ meta: { water: 'Lake Wateree, SC' } }), 'Lake Wateree, SC');
  assert.equal(planName(null), 'the plan');
  // the run out of Clearwater Cove, the boat at the ramp: 450 m to its nearest point
  const run = [[-80.7288, 34.3833], [-80.7374, 34.3758]];
  assert.equal(loadedText({ lat: 34.3793, lon: -80.7288 }, run, 'Run to loop 1', planName(plan)),
    'Run to loop 1 of Clearwater Cove, 2026-12-05 is in the box, 0.28 mi from the boat. Not steering: press Follow when it is the right one.');
  // his garage, 58 km off
  assert.match(loadedText({ lat: 34.85, lon: -80.95 }, run, 'Sweep 1'), /^Sweep 1 is in the box, 3\d\.\d\d mi from the boat\. Not steering/);
  // no GPS fix: no distance, still not steering
  assert.equal(loadedText({ lat: NaN, lon: NaN }, run, 'Option 2'), 'Option 2 is in the box. Not steering: press Follow when it is the right one.');
});

test('2. a send he starts puts the route in and stops before "G"', () => {
  const send = body('sendRoute');
  assert.match(send, /async function sendRoute\(coords, \{ loop, label, follow = true, of = '' \}\)/, 'following is what a send does unless told');
  const stop = send.indexOf('if (!follow) {'), go = send.indexOf("await send('G')");
  assert.ok(stop > 0 && go > stop, 'the stop comes before G');
  assert.match(send.slice(stop, go), /if \(!follow\) \{\n      say\(loadedText\(S\.status, coords, label, of\)\);\n      return;\n    \}/);
  // the starts: Send the plan, a piece from the list, a tapped route, an Option
  assert.match(body('startDay'), /startPiece\(0, \{ follow: false \}\);/);
  assert.match(panel, /if \(a\.hasAttribute\('data-ap-piece'\)\) \{ startPiece\(Number\(a\.getAttribute\('data-ap-piece'\)\), \{ follow: false \}\); return; \}/);
  assert.match(body('sendTapped'), /sendRoute\(S\.tapPts, \{ loop: S\.tapLoop, label: `The tapped route \(\$\{S\.tapPts\.length\} points\)`, follow: false \}\)/);
  assert.match(body('sendOption'), /sendRoute\(coords, \{ loop: true, label: `Option \$\{n\}`, follow: false \}\)/);
  assert.match(body('startPiece'), /follow: o\.follow !== false, of: o\.follow === false \? planName\(window\._planV2\) : ''/);
  assert.equal((panel.match(/[{,] follow: false \}/g) || []).length, 4, 'those four and no others');
  // the tapped route's button no longer says it follows
  assert.doesNotMatch(panel, /points and follow</);
  assert.match(panel, /disabled'\}>Send \$\{S\.tapPts\.length\} points<\/button>/);
});

test('3. what the day does by itself, and his answers to its cards, still follow at once', () => {
  // a lap into the next, a run into its loop, Go at a run's end, another pass the same way, head in
  const ev = body('onEvent');
  assert.match(ev, /yesLabel: 'Yes, go', yes: \(\) => startPiece\(day\.i \+ 1, staying \? \{ coords: leaveRing\(cur, next\) \} : \{\}\) \}\)/);
  assert.match(ev, /On into \$\{next\.name\}\.`\);\n      startPiece\(day\.i \+ 1\);/);
  assert.match(ev, /Putting \$\{next\.name\} in\.`\); startPiece\(day\.i \+ 1\); \}/);
  assert.match(ev, /yesLabel: 'Go', yes: \(\) => startPiece\(day\.i \+ 1\) \}\)/);
  assert.match(ev, /Another pass the same way, as you said\.`\);\n      startPiece\(day\.i\);/);
  assert.match(body('headIn'), /await startPiece\(k\);/);
  // going round again, Turn here, Across and Farther
  assert.match(body('stayOnPiece'), /sendRoute\(p\.again, \{ loop: true, label: `\$\{p\.name\}, round again` \}\)/);
  assert.match(body('turnHere'), /await sendRoute\(two \? r\.coords\.slice\(0, r\.joinAt \+ 1\) : r\.coords, \{ loop: false, label: `\$\{p\.name\}, turned here` \}\);/);
  assert.match(body('answerCard'), /sendRoute\(coords, \{ loop: false, label: `\$\{p\.name\}, \$\{choice === 'cross' \? 'across and back' : 'farther'\}` \}\)/);
});
