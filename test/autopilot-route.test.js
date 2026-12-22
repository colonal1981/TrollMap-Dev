// Personal use only, not for distribution or resale; not for navigation.
//
// THE DAY GOES TO THE STEERING BOX ONE PIECE AT A TIME.
//
// Ryan, 2026-11-26: "route typically has been one lazy loop then there should be a way to choose to head to
// the next one". autopilot-route.js cuts the plan into its loops and the runs between them, by the runId
// the plan already puts on each loop's legs, and thins each piece to the box's 300 points.
import test from 'node:test';
import assert from 'node:assert/strict';

if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;
const { thin, dayPieces, routeCommands, metres, MAX_POINTS, lapOf } = await import('../js/utils/autopilot-route.js');

const at = (eastM, northM) => [-80.38 + eastM / (111320 * Math.cos(33.9 * Math.PI / 180)), 33.9 + northM / 111320];
const line = (from, to, n) => Array.from({ length: n }, (_, i) => at(from[0] + ((to[0] - from[0]) * i) / (n - 1), from[1] + ((to[1] - from[1]) * i) / (n - 1)));

test('a straight stretch is two points, a bend is kept, a repeat is dropped', () => {
  const pts = [...line([0, 0], [500, 0], 100), ...line([500, 0], [500, 400], 80).slice(1)];
  pts.splice(10, 0, pts[10]);
  const out = thin(pts);
  assert.equal(out.length, 3);
  assert.ok(metres(out[1], at(500, 0)) < 1);
});

test("a loop's closing point is not sent (the box closes it) and a wiggly day fits in 300", () => {
  const ring = Array.from({ length: 2001 }, (_, i) => {
    const a = (i / 2000) * 2 * Math.PI;
    const r = 800 + 30 * Math.sin(a * 40);
    return at(r * Math.cos(a), r * Math.sin(a));
  });
  const out = thin(ring, { loop: true });
  assert.ok(out.length <= MAX_POINTS, `${out.length} points`);
  assert.ok(out.length > 100, 'the wiggles are kept, not cut to a circle');
  assert.ok(metres(out[0], out[out.length - 1]) > 5);
});

test('the day is its loops and the runs between them, in order', () => {
  const ramp = [0, 0];
  const legs = [
    { id: 'a', type: 'transit', coordinates: line(ramp, [0, 300], 5) },
    { id: 'b', type: 'troll', runId: 'x#loop1-out', coordinates: line([0, 300], [400, 600], 5) },
    { id: 'c', type: 'transit', coordinates: line([400, 600], [420, 620], 2) },
    { id: 'd', type: 'troll', runId: 'x#loop1-back', coordinates: line([420, 620], [0, 300], 5) },
    { id: 'e', type: 'transit', coordinates: line([0, 300], [-500, 900], 5) },
    { id: 'f', type: 'troll', runId: 'x#loop2-out', coordinates: line([-500, 900], [-900, 1200], 5) },
    { id: 'g', type: 'troll', runId: 'x#loop2-back', coordinates: line([-900, 1200], [-500, 900], 5) },
    { id: 'h', type: 'transit', role: 'return', coordinates: line([-500, 900], ramp, 5) },
  ];
  const p = dayPieces({ legs });
  assert.deepEqual(p.map((q) => q.name), ['Run to loop 1', 'Loop 1', 'Run to loop 2', 'Loop 2', 'The way home']);
  assert.deepEqual(p[1].legIds, ['b', 'c', 'd']);
  assert.deepEqual(p.map((q) => q.kind), ['run', 'loop', 'run', 'loop', 'run']);
  // a loop from the loop planner closes on its start: the box goes round it again until he says
  assert.ok(p.filter((q) => q.kind === 'loop').every((q) => q.closed === true));
  assert.ok(Math.abs(p[0].lengthM - 300) < 2);
});

test('on a day of sweeps the run to one says "Run to sweep" (item 96)', () => {
  const sw = { far: 'round' };
  const legs = [
    { id: 'a', type: 'transit', coordinates: line([0, 0], [0, 300], 5) },
    { id: 'b', type: 'troll', runId: 'x#loop1-out', sweep: sw, coordinates: line([0, 300], [400, 600], 5) },
    { id: 'd', type: 'troll', runId: 'x#loop1-back', coordinates: line([400, 600], [0, 300], 5) },
    { id: 'e', type: 'transit', coordinates: line([0, 300], [-500, 900], 5) },
    { id: 'f', type: 'troll', runId: 'x#loop2-out', sweep: sw, coordinates: line([-500, 900], [-900, 1200], 5) },
    { id: 'g', type: 'troll', runId: 'x#loop2-back', coordinates: line([-900, 1200], [-500, 900], 5) },
    { id: 'h', type: 'transit', role: 'return', coordinates: line([-500, 900], [0, 0], 5) },
  ];
  assert.deepEqual(dayPieces({ legs }).map((q) => q.name), ['Run to sweep 1', 'Sweep 1', 'Run to sweep 2', 'Sweep 2', 'The way home']);
});

test('a day in two areas: each area numbers its laps from 1, and the run across stays a run', () => {
  const legs = [
    { id: 'a1o', runId: 'x#loop1-out', coordinates: line([0, 0], [300, 300], 5) },
    { id: 'a1b', runId: 'x#loop1-back', coordinates: line([300, 300], [0, 0], 5) },
    { id: 'run', runId: 'x#loop0-run', coordinates: line([0, 0], [3000, 0], 5) },
    { id: 'a2o', runId: 'x#loop1-out', coordinates: line([3000, 0], [3300, 300], 5) },
    { id: 'a2b', runId: 'x#loop1-back', coordinates: line([3300, 300], [3000, 0], 5) },
  ];
  assert.deepEqual(dayPieces({ legs }).map((q) => q.name), ['Loop 1', 'Run to loop 2', 'Loop 2']);
});

test('an areas day goes in lap by lap, as plan-areas.js names its laps', () => {
  // Wateree from Clearwater, the 11/30 plan, in the order of its legs and with its own runIds. Before 2026-11-28 this
  // whole day went to the box as one run called "The way home".
  const hub = [0, 0];
  const lap = (id, n, far) => [
    { id: `${id}o`, type: 'troll', runId: `wateree_lake#area1-lap${n}-out`, coordinates: line(hub, far, 5) },
    { id: `${id}b`, type: 'troll', runId: `wateree_lake#area1-lap${n}-back`, coordinates: line(far, hub, 5) },
  ];
  const move = (id, n, to) => ({ id, type: 'troll', runId: `wateree_lake#area1-move${n}`, coordinates: line(hub, to, 5) });
  const back = (id, from) => ({ id, type: 'transit', coordinates: line(from, hub, 3) });
  const legs = [
    { id: 'T1', type: 'transit', coordinates: line([300, 300], hub, 4) },
    ...lap('L1', 1, [-1400, 100]), ...lap('L3', 2, [900, -1200]),
    move('L5', 1, [-1300, -650]), back('T5', [-1300, -650]),
    ...lap('L6', 3, [-1200, -500]), { id: 'T2', type: 'transit', coordinates: line(hub, [5, 5], 2) },
    ...lap('L8', 4, [-2000, -200]), move('L10', 2, [-2100, 300]), back('T10', [-2100, 300]),
    ...lap('L11', 5, [-1400, 100]), move('L13', 3, [-200, -1300]), back('T13', [-200, -1300]),
    ...lap('L14', 6, [200, -1500]), move('L16', 4, [100, 50]),
    { id: 'T3', type: 'transit', role: 'return', coordinates: line([100, 50], [300, 300], 4) },
  ];
  const p = dayPieces({ legs });
  assert.deepEqual(p.map((q) => q.kind), ['run', 'loop', 'loop', 'run', 'loop', 'run', 'loop', 'run', 'loop', 'run',
                                          'loop', 'run']);
  assert.deepEqual(p.map((q) => q.name), ['Run to loop 1', 'Loop 1', 'Loop 2', 'Run to loop 3', 'Loop 3',
    'Run to loop 4', 'Loop 4', 'Run to loop 5', 'Loop 5', 'Run to loop 6', 'Loop 6', 'The way home']);
  assert.deepEqual(p[1].legIds, ['L1o', 'L1b']);
  assert.deepEqual(p[3].legIds, ['L5', 'T5']);
  assert.deepEqual(p[11].legIds, ['L16', 'T3']);
});

test("an areas day's lap 1 in one area is not the same loop as lap 1 in the next", () => {
  const legs = [
    { id: 'a', runId: 'x#area1-lap1-out', coordinates: line([0, 0], [300, 300], 5) },
    { id: 'b', runId: 'x#area1-lap1-back', coordinates: line([300, 300], [0, 0], 5) },
    { id: 'c', runId: 'x#area2-lap1-out', coordinates: line([0, 0], [-300, 300], 5) },
    { id: 'd', runId: 'x#area2-lap1-back', coordinates: line([-300, 300], [0, 0], 5) },
  ];
  assert.deepEqual(dayPieces({ legs }).map((q) => [q.name, q.legIds.join(' ')]), [['Loop 1', 'a b'], ['Loop 2', 'c d']]);
  assert.equal(lapOf({ runId: 'x#area1-move2' }), null);
  assert.deepEqual(lapOf({ runId: 'x#loop3-back' }), { key: 'loop3', n: 3 });
});

test('a route goes in as clear, points, loop, and a question', () => {
  const c = routeCommands([[-80.38016, 33.91829], [-80.381, 33.919]], { loop: true });
  assert.deepEqual(c, ['Q', 'W33.918290,-80.380160;', 'W33.919000,-80.381000;', 'J', 'V']);
  assert.ok(c[1].length - 2 <= 31, 'the box reads 31 characters between W and ;');
  assert.deepEqual(routeCommands([[-80.38, 33.9], [-80.39, 33.91]]).slice(-1), ['V']);
});
