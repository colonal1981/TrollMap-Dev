/**
 * WHAT IS TIED ON THE RODS NOW: THE LAST PLAN HE SAVED FOR THIS WATER AND THIS DAY.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-28, shown that three runs of his Nov 30 Wateree plan kept the A-rig, the Fat Free Shad and the deep
 * crank but changed R3, R4 and R6 between runs on the same forecast: "this is a fishing question... so the answer
 * should be the lures most likely to catch fish... this should be helping me catch fish not helping me keep the same
 * lures tied on unless they were already the right ones", and then "but if it is a toss up then what keeping to what is
 * on is the right answer but offering possible alternatives if those don't produce wouldn't hurt?". Put to him as: a
 * re-run for the same day and lake is told what his last saved plan put on each rod, keeps a toss-up and changes a rod
 * only for a bait clearly more likely to catch fish, saying why, and every rod says what to try if it is not
 * producing. His answer: "lets build it now".
 *
 * He rigs the night before from the plan he saves, so "what is on" is the newest SAVED plan for the same water and the
 * same date (mine: a run he did not save is one he did not rig from). Another day or another water picks fresh.
 */

import { getAll as dbGetAll, isReady as dbIsReady } from './db.js';

const str = (v) => (v == null ? '' : String(v).trim());
const norm = (v) => str(v).toLowerCase().replace(/\s+/g, ' ');

/** The water a saved plan was for: its pack slug where it has one, and its name. */
function waterOf(p) {
  const pm = (p && p.plan && p.plan.meta) || {};
  const m = (p && p.meta) || {};
  return { slug: str(pm.slug), name: norm(pm.water || m.lake || m.waterbodyLabel), date: str(pm.date || m.date) };
}

/** A trailer as a bait: the lure and its colour, nothing about the bag. */
const trailerOf = (t) => (t && str(t.lure) ? { lure: str(t.lure), color: str(t.color) } : null);

/** One rod of a saved loadout as what is physically on it. */
function rodOf(r) {
  const out = { id: str(r.id), rig: str(r.rig), role: r.role === 'cast' ? 'cast' : 'troll', lure: str(r.lure),
                color: str(r.color) };
  // what pulls the bait, as the plan rigged it (12/27): behind his diver, on his spreader, behind an inline weight
  if (r.diver === true) out.diver = true;
  if (r.spreader === true) out.spreader = true;
  if (Number(r.inlineWeightOz) > 0 && !r.spreader) out.inlineWeightOz = Number(r.inlineWeightOz);
  const t = r.trailers && typeof r.trailers === 'object' ? r.trailers : null;
  if (t && (trailerOf(t.outside) || trailerOf(t.middle))) {
    out.trailers = { outside: trailerOf(t.outside), middle: trailerOf(t.middle) };
  }
  return out;
}

/**
 * The newest saved plan for this water and this date, as {name, savedAt, rods}; null when there is none, or it rigged
 * nothing the app can read (a file saved without its plan block).
 *
 * @param {object[]} plans   the saved plans (IndexedDB `plans`), any order
 * @param {object}   want    {slug, water, date}: the pack slug where known, the water's name, 'YYYY-MM-DD'
 */
export function tiedOnFrom(plans, want = {}) {
  const slug = str(want.slug);
  const water = norm(want.water);
  const date = str(want.date);
  if (!date || (!slug && !water)) return null;
  let best = null;
  for (const p of plans || []) {
    if (!p || !p.plan || !p.plan.loadout || !Array.isArray(p.plan.loadout.rods)) continue;
    const w = waterOf(p);
    if (w.date !== date) continue;
    const same = slug && w.slug ? w.slug === slug : (water && w.name === water);
    if (!same) continue;
    const rods = p.plan.loadout.rods.filter((r) => r && str(r.id) && str(r.lure) && !r.staged).map(rodOf);
    if (!rods.length) continue;
    const at = Date.parse(p.savedAt || '') || 0;
    if (!best || at > best.at) best = { at, name: str(p.meta && p.meta.name), savedAt: str(p.savedAt), rods };
  }
  return best ? { name: best.name, savedAt: best.savedAt, rods: best.rods } : null;
}

/** The same, read off the phone's saved plans. Null when the database is not up or holds none for this day. */
export async function tiedOnNow(want, db = { getAll: dbGetAll, ready: dbIsReady }) {
  try {
    if (!db.ready()) return null;
    return tiedOnFrom(await db.getAll('plans'), want);
  } catch {
    return null;
  }
}

const sameTrailer = (a, b) => (!a && !b) || (!!a && !!b && norm(a.lure) === norm(b.lure) && norm(a.color) === norm(b.color));

/** Whether two rods carry the same bait: the lure, its colour, and on an A-rig the same trailers. */
export function sameBait(a, b) {
  if (!a || !b || norm(a.lure) !== norm(b.lure) || norm(a.color) !== norm(b.color)) return false;
  // the same bait on another rig is not the same rod (12/27): behind the diver, on the spreader, behind a weight
  if (!!a.diver !== !!b.diver || !!a.spreader !== !!b.spreader) return false;
  const ta = a.trailers || null; const tb = b.trailers || null;
  if (!ta && !tb) return true;
  return sameTrailer(ta && trailerOf(ta.outside), tb && trailerOf(tb.outside))
      && sameTrailer(ta && trailerOf(ta.middle), tb && trailerOf(tb.middle));
}

/** "A-Rig – five 1/2oz heads · outside Swimbait 4" Chartreuse/Pearl, middle Swimbait 4.6" silver shad". */
export function baitSaid(r) {
  if (!r || !str(r.lure)) return '';
  const t = r.trailers || null;
  const tr = t ? [['outside', t.outside], ['middle', t.middle]]
    .filter(([, x]) => x && str(x.lure)).map(([k, x]) => `${k} ${str(x.lure)}${str(x.color) ? ` ${str(x.color)}` : ''}`) : [];
  // what pulls it (12/27): "behind the Jet Diver 20", "on the spreader", "behind a 2 oz weight"
  const carrier = str(r.carrier).replace(/^Luhr-Jensen /, '');
  const rig = r.diver ? ` · behind the ${carrier || 'diver'}` : r.spreader ? ` · on the ${carrier || 'spreader'}`
    : Number(r.inlineWeightOz) > 0 ? ` · behind a ${Number(r.inlineWeightOz)} oz weight` : '';
  return `${str(r.lure)}${str(r.color) ? ` · ${str(r.color)}` : ''}${tr.length ? ` · ${tr.join(', ')}` : ''}${rig}`;
}
