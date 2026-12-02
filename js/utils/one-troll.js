/**
 * one-troll.js -- WHICH LEGS OF A PLAN ARE ONE TROLL.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-01, the first time he opened the Plan tab on a day of sweeps: "i do not like it broke into legs...
 * they aren't legs none of this is legs... if i am not changing baits or doing something different then it is just
 * 1 long troll". Read off his Dec 5 plan, the legs had also had the model change baits nine times on the clock, each
 * with a reason that read like one; asked when he does change: "hell i hardly ever fish first light... this time of
 * year if i can find birds swarming the water and actually get to them... i would cast at that... other than no real
 * change... i might change from the hit sticks to a-rigs if the hit sticks aren't producing... so having other things
 * available is good". Then: "go ahead and build it this way".
 *
 * A day in the areas (plan-areas.js) is laid as laps, `<slug>#areaN-lapK-out` and `-back`, that follow on from each
 * other with the lines in. The plan keeps them as legs where the boat turns, because the steering box takes one sweep
 * a route (so the phone can ask at the far end and passing where the lines went in, autopilot-route.js) and the clock
 * and the battery are worked a leg at a time. Consecutive lap legs of one area are ONE TROLL:
 *
 *   - rigged once: one pair, one lead each set for the shallowest water of the whole troll, one speed, one reason, one
 *     "if they are not producing" (plan-from-water.js, the prompt's AREA DAY block);
 *   - shown as one on the Plan tab and its print and export (plan-to-timeline.js);
 *   - one track on the map and the unit (plan-tracks.js).
 *
 * A run, a move between loops, or a stretch with the lines up ends a troll; so does another area.
 *
 * Pure: no window, no DOM.
 */

/** `<slug>#areaN-lapK-out` / `-back`: a lap leg of a day in the areas. */
export const LAP_RUN_RE = /#area(\d+)-lap(\d+)-(out|back)$/;

/** {area, lap, half} for a lap leg's runId, or null. */
export function lapOfRun(runId) {
  const m = LAP_RUN_RE.exec(String(runId || ''));
  return m ? { area: Number(m[1]), lap: Number(m[2]), half: m[3] } : null;
}

/**
 * The legs that make one troll each: arrays of indices into `legs`, two legs or more, in order. A leg counts when its
 * runId is a lap's and it is trolled (a transit has `type: 'transit'`); it joins the troll before it when that troll's
 * last leg is the leg just before it and in the same area.
 */
export function trollGroups(legs) {
  const out = [];
  let cur = null;
  (legs || []).forEach((l, i) => {
    const lp = l && (!l.type || l.type === 'troll') ? lapOfRun(l.runId) : null;
    if (lp && cur && cur.area === lp.area) { cur.idx.push(i); return; }
    if (cur && cur.idx.length > 1) out.push(cur.idx);
    cur = lp ? { area: lp.area, idx: [i] } : null;
  });
  if (cur && cur.idx.length > 1) out.push(cur.idx);
  return out;
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** "southeast": which way `b` lies from `a`, both [lon, lat], to the nearest of eight. */
export function compassWord(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return '';
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  const deg = ((Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

/**
 * The sweeps of one troll, in the order fished, for the card: [{n, way, toSpot, short, outM, backM, lengthM}], read off
 * the lap legs' own `sweep` (plan-areas.js puts it on each lap's way out). A lap with no `sweep` (a loop where no sweep
 * could be laid) is a lap.
 */
export function sweepsOf(legs) {
  const laps = [];
  for (const l of legs || []) {
    const lp = lapOfRun(l && l.runId);
    if (!lp) continue;
    let cur = laps[laps.length - 1];
    if (!cur || cur.lap !== lp.lap || lp.half === 'out') {
      cur = { lap: lp.lap, n: laps.length + 1, outM: 0, backM: 0, way: '', toSpot: false, short: false, sweep: false };
      laps.push(cur);
    }
    const m = Number(l.lengthM) || 0;
    if (lp.half === 'out') cur.outM += m; else cur.backM += m;
    const s = l.sweep;
    if (s && typeof s === 'object') {
      cur.sweep = true;
      cur.way = compassWord(s.start, s.farEnd) || cur.way;
      cur.toSpot = !!s.turnSpot;
      cur.short = !!s.short;
    }
  }
  return laps.map((x) => ({ n: x.n, way: x.way, toSpot: x.toSpot, short: x.short, sweep: x.sweep,
                            outM: Math.round(x.outM), backM: Math.round(x.backM), lengthM: Math.round(x.outM + x.backM) }));
}

/** "1 southeast to your turn spot and back, 4.4 mi · 2 west ..." -- the sweeps of a troll in a line. */
export function sweepsSaid(sweeps) {
  const mi = (m) => `${((Number(m) || 0) / 1609.344).toFixed(1)} mi`;
  return (sweeps || []).map((s) => `${s.n} ${s.way ? `${s.way} ` : ''}`
    + `${s.short ? 'turned sooner' : s.toSpot ? 'to your turn spot' : 'out'} and back, ${mi(s.lengthM)}`).join(' · ');
}
