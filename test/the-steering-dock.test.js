// The steering dock: the panel along the bottom of the map that never scrolls.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-12-21 on Moultrie: "the steering panel covers the entire map", "The steering panel also has wayyyyy too much
// stuff on it I have to scroll to do something then can't see the buttons for turning or stopping or fish mode", "while
// on the water I am not going to remove the only thing that controls my boat from the screen" and "the map needs to auto
// zoom and follow when I am following a route". That night: "Make the stop button handle both steering and throttle.
// And if there are other buttons that are redundant like that combine them too. Then make the changes and push", and
// "Pairing the app to the box and battery should be one button the battery powers the box".
//
// What this holds:
//   1. the dock holds the status, the numbers, the speed, Left / Stop / Right, Fish on and Hold / Follow / More, and
//      nothing that is only set up on land; the rest is in More, which sits above the dock, never over it;
//   2. Stop is in the dock in both modes, between Left and Right, and stops the plan's speed being sent again;
//   3. Speed off is in More, not beside -0.1 (12/21 at 13:06:57 it was hit between -0.1 taps);
//   4. one Hold speed: empty, the speed now; typed, that speed;
//   5. one Connect: the box, then the battery;
//   6. the cards sit at the top of the screen, not over the dock;
//   7. following a route, the map follows the boat and comes in close, and keeps the boat above the dock.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/modules/autopilot-panel.js', import.meta.url), 'utf8');
const listOf = (name) => {
  const m = src.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
  assert.ok(m, `${name} is in the panel`);
  return m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')).filter(Boolean);
};
const part = (name) => {
  const start = src.indexOf(`put('${name}', `);
  assert.ok(start >= 0, `the ${name} part is drawn`);
  return src.slice(start, src.indexOf('\n  put(', start + 5) >= 0 ? src.indexOf('\n  put(', start + 5) : src.length);
};

describe('the steering dock', () => {
  it('holds what is used under way, and More holds the rest', () => {
    const dock = listOf('DOCK_PARTS');
    const all = listOf('PARTS');
    for (const p of ['status', 'nums', 'speed', 'mph', 'steer', 'fish', 'bar', 'ask', 'msg']) assert.ok(dock.includes(p), `${p} in the dock`);
    for (const p of ['conn', 'batt', 'echo', 'btns', 'adjust', 'route', 'compass', 'bow', 'log']) {
      assert.ok(!dock.includes(p), `${p} in More`);
      assert.ok(all.includes(p), `${p} still drawn`);
    }
    for (const p of dock) assert.ok(all.includes(p), `${p} is a part`);
    assert.ok(dock.indexOf('steer') < dock.indexOf('fish') && dock.indexOf('fish') < dock.indexOf('bar'), 'Stop row, Fish on, then the last row');
    assert.match(src, /\.ap-panel\{position:absolute;left:0;right:0;bottom:0;/, 'along the bottom');
    assert.doesNotMatch(src.match(/\.ap-panel\{[^}]*\}/)[0], /overflow:auto/, 'the dock does not scroll');
    assert.match(src, /S\.moreEl\.style\.bottom = `\$\{S\.el\.offsetHeight \|\| 0\}px`/, 'More ends where the dock starts');
  });

  it('has Stop in the middle of Left and Right whatever it is doing', () => {
    const steer = part('steer');
    const stops = steer.match(/data-ap-cmd="S" class="ap-stop"/g) || [];
    assert.equal(stops.length, 2, 'steering, and steering by hand');
    assert.ok(steer.indexOf('data-ap-cmd="<"') < steer.indexOf('data-ap-cmd="S"'));
    assert.ok(steer.indexOf('data-ap-cmd="S"') < steer.indexOf('data-ap-cmd=">"'));
    assert.match(src, /if \(c === 'S'\) S\.planSpeed = false;/, 'the plan speed is not sent again after Stop');
  });

  it('keeps Speed off away from the speed row', () => {
    assert.doesNotMatch(part('speed'), /Uo;/);
    assert.match(part('btns'), /data-ap-cmd="Uo;"/);
  });

  it('holds the speed now, or a typed one, from one button', () => {
    assert.match(part('mph'), /data-ap="speed-set"[^>]*>Hold speed</);
    assert.match(src, /else if \(!typed\) send\('Uh;'\)/);
    assert.match(src, /send\(`Us\$\{v\.toFixed\(1\)\};`\)/);
    assert.doesNotMatch(src, />Hold this mph</);
    assert.doesNotMatch(src, />Hold this speed</);
  });

  it('connects the box and then the battery from one button', () => {
    const at = src.indexOf("what === 'connect'");
    const body = src.slice(at, src.indexOf("what === 'disconnect'", at));
    assert.ok(body.indexOf('link().connect()') >= 0 && body.indexOf('pairBattery()') > body.indexOf('link().connect()'));
    assert.match(part('bar'), /Connect the box and battery/);
  });

  it('puts the cards at the top of the screen', () => {
    const pop = src.match(/\.ap-pop\{[^}]*\}/)[0];
    assert.match(pop, /top:/);
    assert.doesNotMatch(pop, /bottom:/);
  });

  it('follows the boat and comes in close when the box starts following', () => {
    assert.match(src, /const FOLLOW_ZOOM = 16;/);
    assert.match(src, /if \(followingNow && !S\.wasFollowing\) autoFollow\(at\);/);
    assert.match(src, /m\.containerPointToLatLng\(\[p\.x, p\.y \+ dockPx\(\) \/ 2\]\)/, 'the boat in the middle of the map above the dock');
  });
});
