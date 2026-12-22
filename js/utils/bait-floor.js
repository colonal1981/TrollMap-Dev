/**
 * bait-floor.js -- HOW SHALLOW THE WATER UNDER HIS SWEEPS MAY GO: AS DEEP AS HIS CRANKBAITS RUN.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/21, of his Dec 22 Wateree plan: "this plan follows the exact same water i have trolled before but now is
 * telling me that the crankbaits that i used last time dont work here?". The reports gave 19-31 ft that day, the sweeps
 * were held off water under 19 ft, lap 2 crossed two 19 ft stretches his Dec 5 laps went round, and the one troll's 19 ft
 * ceiling took his Deep Hit Sticks (17-20 ft, his number, lure-knowledge.js) off every lap. Offered: lap 2 laid round
 * them. His answer: "go ahead and make the changes".
 *
 * So the sweeps' floor is also the deepest any crankbait of his last trip on this water runs, where that is deeper than
 * the reports' water starts (layAreas() takes it as `baitFloorFt`). "Used last time" is the plan he saved for his last
 * day here, an earlier date than the one being planned; and the plan he saved for this same day, if any, since he rigs
 * from it the night before (tied-on.js). Only rods in the water (not staged), and only baits whose depth is set by a bill
 * (depthWindow()'s 'rated'): a weighted bait is brought up by a shorter lead and needs no water for it. The depth is the
 * one cannotUse judges a bait by, its deepest (plan-prompt.js), so a lap laid this way never takes the bait off.
 *
 * Pure: the caller hands in the saved plans and how to read a lure.
 */

const str = (v) => (v == null ? '' : String(v).trim());
const norm = (v) => str(v).toLowerCase().replace(/\s+/g, ' ');

function waterOf(p) {
  const pm = (p && p.plan && p.plan.meta) || {};
  const m = (p && p.meta) || {};
  return { slug: str(pm.slug), name: norm(pm.water || m.lake || m.waterbodyLabel), date: str(pm.date || m.date) };
}

/**
 * The plans his rods were rigged from for this water: the newest saved for an earlier day (his last trip here) and the
 * newest saved for this day. [] when there are none.
 */
export function riggedPlansFor(plans, want = {}) {
  const slug = str(want.slug), water = norm(want.water), date = str(want.date);
  if (!date || (!slug && !water)) return [];
  let last = null, same = null;
  for (const p of plans || []) {
    if (!p || !p.plan || !p.plan.loadout || !Array.isArray(p.plan.loadout.rods)) continue;
    const w = waterOf(p);
    const here = slug && w.slug ? w.slug === slug : (water && w.name === water);
    if (!here || !w.date) continue;
    const at = Date.parse(p.savedAt || '') || 0;
    if (w.date === date) { if (!same || at > same.at) same = { at, p }; }
    else if (w.date < date && (!last || w.date > last.date || (w.date === last.date && at > last.at))) last = { at, date: w.date, p };
  }
  return [last, same].filter(Boolean).map((x) => x.p);
}

/**
 * The deepest a bill bait on those plans' trolling rods runs: {ft, bait, date}, or null where none has a depth of its
 * own. lureOf(name) -> the inventory lure; depthOf(lure) -> depthWindow()'s {mode, max}.
 */
export function baitFloorFrom(plans, want, lureOf, depthOf) {
  if (typeof lureOf !== 'function' || typeof depthOf !== 'function') return null;
  let best = null;
  for (const p of riggedPlansFor(plans, want)) {
    for (const r of p.plan.loadout.rods) {
      if (!r || r.staged || r.role === 'cast' || !str(r.lure)) continue;
      const lure = lureOf(str(r.lure));
      if (!lure) continue;
      const w = depthOf(lure);
      if (!w || w.mode !== 'rated' || !Number.isFinite(Number(w.max))) continue;
      const ft = Number(w.max);
      if (!best || ft > best.ft) best = { ft, bait: str(r.lure), date: waterOf(p).date };
    }
  }
  return best;
}
