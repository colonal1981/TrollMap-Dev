/**
 * live-fish.js -- the fish under the boat, by the arch, as they come, set beside his baits (2026-12-28, app 1.12).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/28: "Biggest thing is an exact depth for the fish and whether or not we think my baits are in range... It's hard
 * on the creek with the split view to know exactly what depth the fish is at. I know this will still be telling me things
 * that have already happened I may also have already gotten a bite by the time it tells me lol but for when I don't get a
 * bite that could be useful to know whether I was below or above the fish or what".
 *
 * THE FISH. The app (1.12, FishFinder.java) counts them on the ECHOMAP's down beam as the PC does (arch_count.py, his "the
 * arch shape is what i use to count them"), two minutes at a time, and hands each on about 40 s to a minute after the boat
 * went over it: {kind: 'fish', t (when the boat went over), z (ft), bottom (ft)}. On his 22 Dec and 26 Dec recordings the
 * app's own count, run on the PC, gave the same fish as the PC's.
 *
 * HIS BAITS. The rods are the day's plan's (the lap the box is on when it is on the day; else every rod of the plan, one
 * a lure at its middle line out) and, with no plan on the map, the Spread tab's. Each bait's depth is the app's own
 * (lure-knowledge.js, the same the plan and the PC's baits_vs_fish.mjs use) at the boat's speed when the fish came in:
 * a crankbait at its depth (his own reading where he gave one), a bait whose depth is the line out on the plan's line
 * out, or his most (120 ft) where the plan gives none. Never under the bottom. The line out is what the plan said, not a
 * measurement: his line out is his guess. Since 12/30 each bait as the plan rigged it (asRigged()): on the spreader with
 * its weight, behind an inline weight, behind his diver.
 *
 * THE GAP is in feet, above or below, not graded: the newest fish, and the middle half of the last 15 minutes' fish.
 * Under 0.75 mph (the PC's line for not trolling: a drift, a fish on) the baits are not where they run, so it gives the
 * fish alone. Each fish goes in the day's log as an ARCH line at the time the boat went over it.
 */
import { lureByName } from '../data/tackle-inventory.js';
import { depthWindow, isLeadControlled } from '../data/lure-knowledge.js';
import { FISHING_STYLE } from '../data/fishing-style-profile.js';
import { asRigged } from './as-rigged.js';
import { ozFromLabel } from './oz.js';

export const MOST_LINE_FT = FISHING_STYLE.rigging?.maxLeadFt ?? 120;
export const TROLLING_MPH = 0.75;     // the PC's drift line (trip_reader.py DRIFT_MPH, baits_vs_fish.mjs)
export const RECENT_MIN = 15;         // mine: the stretch the middle half is read over
export const KEEP_MIN = 90;           // mine: how many minutes of fish are kept on the page
const MIN_FOR_HALF = 3;               // mine: fewer than this and the newest is what the baits are set against

const fin = Number.isFinite;
const r1 = (v) => (v == null || !fin(v) ? null : Math.round(v * 10) / 10);
const q = (a, p) => {
  const s = a.slice().sort((x, y) => x - y);
  if (!s.length) return null;
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};

/** + the bait above the fish's middle half [q25, q50, q75] by [least, most], - below, [0, 0] overlapping. */
export function gapFt(bait, fish) {
  const [b1, b2] = bait, [f1, f3] = [fish[0], fish[2]];
  if (b2 < f1) return [r1(f1 - b2), r1(f3 - b1)];
  if (b1 > f3) return [-r1(b1 - f3), -r1(b2 - f1)];
  return [0, 0];
}

/** The day's rods from a timeline (plan-to-timeline.js): those of the legs in legIds if any are, else all, one a lure. */
export function rodsFromTimeline(timeline, legIds = null) {
  const troll = (Array.isArray(timeline) ? timeline : []).filter((e) => e && e.type === 'troll' && Array.isArray(e.rods));
  let use = legIds && legIds.size ? troll.filter((e) => legIds.has(e.legId)) : [];
  if (!use.length) use = troll;
  return oneALure(use.flatMap((e) => e.rods), 'plan');
}

/** The Spread tab's rods (state.SPREAD), one a lure. */
export function rodsFromSpread(spread) {
  return oneALure(Array.isArray(spread) ? spread : [], 'spread');
}

/**
 * What pulls a row's bait (12/30): his diver, his spreader, an inline weight, the head on a paddle tail. A plan's own rows
 * carry the weights as numbers; one saved to a file has them as the card prints them ("1oz"), read back by ozFromLabel().
 */
function rigOf(r) {
  const n = (v, label) => (Number(v) > 0 ? Number(v) : ozFromLabel(label));
  const inline = n(r.inlineWeightOz, r.inlineWeight), head = n(r.jigheadOz, r.jigWeight);
  return { ...(r.diver ? { diver: true } : {}), ...(r.spreader ? { spreader: true } : {}),
           ...(inline != null ? { inlineWeightOz: inline } : {}), ...(head != null ? { jigheadOz: head } : {}),
           ...(Number(r.snapWeightOz) > 0 ? { snapWeightOz: Number(r.snapWeightOz) } : {}) };
}

function oneALure(rows, from) {
  const by = new Map();
  for (const r of rows) {
    if (!r || !r.lure) continue;
    const rig = rigOf(r), key = `${r.lure}|${JSON.stringify(rig)}`;   // the same bait on another rig is another bait
    if (!by.has(key)) by.set(key, { lure: r.lure, rig, leads: [] });
    if (Number(r.lead) > 0) by.get(key).leads.push(Number(r.lead));   // a lead of 0 is a plan that could not place it
  }
  return [...by.values()].map(({ lure, rig, leads }) => ({ lure, leadFt: leads.length ? Math.round(q(leads, 0.5)) : null, ...rig, from }));
}

/**
 * Where a rod's bait runs at mph over this bottom: {lure, leadFt (a bait whose depth is the line), lo, hi, onBottom}. The
 * bait as rigged (asRigged()): behind the diver, on the spreader with its weight, behind an inline weight.
 */
export function baitAt(rod, mph, bottomFt) {
  const lure = lureByName(rod && rod.lure);
  if (!lure || !(mph >= TROLLING_MPH)) return null;
  const rigged = asRigged(lure, rod);
  const byLine = isLeadControlled(lure) || !!(rigged.diver && typeof rigged.diver === 'object');
  const lead = byLine ? (rod.leadFt ?? MOST_LINE_FT) : null;
  const w = depthWindow(rigged, lead != null ? { speedMph: mph, leadFt: lead } : { speedMph: mph });
  if (!(fin(w.min) && fin(w.max))) return null;
  const floor = fin(bottomFt) && bottomFt > 0 ? bottomFt : Infinity;
  return { lure: rod.lure, leadFt: lead, lo: r1(Math.min(w.min, floor)), hi: r1(Math.min(w.max, floor)), onBottom: w.max >= floor };
}

// ── the fish as they come ────────────────────────────────────────────────────────────────────────────────────────────
const F = { list: [] };

/**
 * One fish from the app ({t, z, bottom}), with the boat's speed and the rods when it came in. Kept, and returned as
 * {t, z, bottom, mph, baits: [{lure, leadFt, lo, hi, onBottom}]}; null for one with no depth or one already kept.
 */
export function addArch(ev, { mph = null, rods = [] } = {}, now = Date.now()) {
  if (!ev || !fin(Number(ev.z))) return null;
  const t = fin(Number(ev.t)) ? Number(ev.t) : now;
  const z = r1(Number(ev.z)), bottom = fin(Number(ev.bottom)) ? r1(Number(ev.bottom)) : null;
  if (F.list.some((a) => a.t === t && a.z === z)) return null;
  const sp = fin(mph) ? r1(mph) : null;
  const baits = sp != null && sp >= TROLLING_MPH ? rods.map((r) => baitAt(r, sp, bottom)).filter(Boolean) : [];
  const a = { t, z, bottom, mph: sp, baits };
  F.list.push(a);
  F.list.sort((x, y) => x.t - y.t);
  const cut = now - KEEP_MIN * 60000;
  while (F.list.length && F.list[0].t < cut) F.list.shift();
  return a;
}

export function arches() { return F.list.slice(); }
export function _resetArchesForTest() { F.list = []; }

// The dock says whole feet (12/30); a gap there is at least 1 ft, as 0 would read as "in them". The day log keeps tenths.
const whole = (v) => Math.max(1, Math.round(Math.abs(v)));
const ftSay = (v, dock) => `${dock ? whole(v) : Math.abs(v) < 10 ? r1(Math.abs(v)) : Math.round(Math.abs(v))} ft`;
const range = (lo, hi) => (lo === hi ? `${lo}` : `${lo}-${hi}`);
const baitName = (b) => `${b.lure}${b.leadFt != null ? ` on ${b.leadFt} ft` : ''}`;

/** A bait against one fish: "4.5 ft above it" (the dock's "5 ft above it"), "3 ft below it", "at its depth". */
export function againstOne(b, z, { dock = false } = {}) {
  if (z > b.hi) return `${ftSay(z - b.hi, dock)} above it`;
  if (z < b.lo) return `${ftSay(b.lo - z, dock)} below it`;
  return 'at its depth';
}

/** A bait against the middle half of the fish, in whole feet: "4-9 ft above them", "2-6 ft below them", "in them". */
export function againstHalf(b, half) {
  const [a, c] = gapFt([b.lo, b.hi], half);
  if (a > 0) return `${range(whole(a), whole(c))} ft above them`;
  if (a < 0) return `${range(whole(a), whole(c))} ft below them`;
  return 'in them';
}

/**
 * A bait as the dock says it (12/30, his "Not sure this is easy enough to read"): "A-rig", "Bucktail", "Spoon"; else its
 * name without the maker, the weight or what is in brackets ("Ultra Diver Shad 80", "Deep Hit Stick 12", "Super Pogy").
 * The makers are the ones on his own baits' names (tackle-inventory.js).
 */
const SAID_AS = Object.freeze({ umbrella_rig: 'A-rig', bucktail: 'Bucktail', flutter_spoon: 'Spoon' });
const MAKERS = /^(?:Berkley|Bomber|Freedom Tackle|Rapala|Bandit|Bass Pro|Googan Squad|Salmo|Cotton Cordell|Yo-Zuri|Nichols|L\.B\. Huntington|Strike King|PROBEROS|P-Line|SPRO|XFISHMAN|Offshore Angler|Worden's|Luhr-Jensen)\s+/;
export function baitShort(name) {
  const l = lureByName(name);
  if (l && SAID_AS[l.type]) return SAID_AS[l.type];
  const s = String(name || '').split(/ \u2013 | \(/)[0]
    .replace(/\s*\b\d+(?:-\d+\/\d+|\/\d+|\.\d+)?oz\b/gi, '').replace(MAKERS, '').trim();
  return s || String(name || '');
}

/** The day log's line for one fish: "ARCH 24.5 ft over 31.2 ft at 2.1 mph: Hit Stick 12 17-20 ft, 4.5 ft above it; ...". */
export function archLogLine(a) {
  let s = `ARCH ${a.z} ft${a.bottom != null ? ` over ${a.bottom} ft` : ''}${a.mph != null ? ` at ${a.mph} mph` : ''}`;
  if (a.baits.length) s += ': ' + a.baits.map((b) => `${baitName(b)} ${range(b.lo, b.hi)} ft${b.onBottom ? ' (on the bottom)' : ''}, ${againstOne(b, a.z)}`).join('; ');
  else if (a.mph != null && a.mph < TROLLING_MPH) s += ' (not trolling)';
  return s;
}

const clock = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const ago = (ms) => (ms < 90000 ? `${Math.max(1, Math.round(ms / 1000))} s ago` : `${Math.round(ms / 60000)} min ago`);

/**
 * The dock's lines (12/30, his "Not sure this is easy enough to read", and "Yeah" to the layout put to him): the fish
 * first, then a line a bait, each with its depth first and the rest after " · ", in whole feet.
 *   Fish 29-36 ft · 7 in 15 min · last one 32 ft over 57 ft, 1 min ago     (the middle half of the last 15 minutes')
 *   A-rig 26-30 ft · in them · 120 ft back
 * With fewer than 3 fish the newest is what the baits are set against: "Fish 32 ft · 2 in 15 min · over 57 ft, 1 min
 * ago". [] when there is nothing to say and the app is not reading them (an app before 1.12, or no picture coming in).
 */
export function archLines(reading, now = Date.now(), list = F.list) {
  const last = list[list.length - 1];
  if (!last) return reading ? ['Fish: none yet · each shows about a minute after the boat goes over it'] : [];
  const recent = list.filter((a) => now - a.t <= RECENT_MIN * 60000);
  if (!recent.length) return [`No fish in ${RECENT_MIN} min · the last ${Math.round(last.z)} ft at ${clock(last.t)}`];
  const zs = recent.map((a) => a.z);
  const half = recent.length >= MIN_FOR_HALF ? [r1(q(zs, 0.25)), r1(q(zs, 0.5)), r1(q(zs, 0.75))] : null;
  const over = last.bottom != null ? `over ${Math.round(last.bottom)} ft, ` : '';
  const head = half
    ? `Fish ${range(Math.round(half[0]), Math.round(half[2]))} ft · ${recent.length} in ${RECENT_MIN} min · last one ${Math.round(last.z)} ft ${over}${ago(now - last.t)}`
    : `Fish ${Math.round(last.z)} ft · ${recent.length} in ${RECENT_MIN} min · ${over}${ago(now - last.t)}`;
  const newest = [...recent].reverse().find((a) => a.baits.length);
  if (!newest) return [head];
  const baits = newest.baits.map((b) => [
    `${baitShort(b.lure)} ${range(Math.round(b.lo), Math.round(b.hi))} ft`,
    half ? againstHalf(b, half) : againstOne(b, last.z, { dock: true }),
    ...(b.onBottom ? ['on the bottom'] : []),
    ...(b.leadFt != null ? [`${b.leadFt} ft back`] : []),
  ].join(' · '));
  return [head, ...baits];
}
