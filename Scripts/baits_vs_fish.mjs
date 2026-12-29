// Personal use only, not for distribution or resale; not for navigation.
//
// baits_vs_fish.mjs: for each catch on his trips that has the lure in his journal and the sonar under the boat before it,
// where the fish were and where that bait ran by the app's own bait depths (js/data/lure-knowledge.js, the same the plan
// uses). Ryan, 12/28: "Biggest thing is an exact depth for the fish and whether or not we think my baits are in range",
// and of starting on the PC with his past trips: "Sure for logged catches that we have data for you should also have the
// lure that was used... That should help".
//
// FROM EACH TRIP'S SUMMARY (trip_reader.py): the bite's time, lure, speed, the bottom and the sonar's marks in the 90 s
// before it under the boat ([seconds before, depth, solid arch]). The fish that bit is one of those or one the boat never
// went over; the marks are the fish that were there.
//
// THE BAIT: a bait whose depth is its own (a crankbait) runs at its box depth, the shallow end what to count on (his
// 8/30: "most of them run more shallow than they say they do"); for a bait whose depth is the line out (an A-rig, a
// swimbait on a head), his line out was his guess and is in no record, so it says where the bait runs on his most line
// (FISHING_STYLE.rigging.maxLeadFt, his 120 ft: "i dont think i would want much more than that dragging behind me with
// 2 lines out") at that speed, and the line that would have put it at the fish (Troll Master's numbers on his line).
// A bait cannot run deeper than the bottom: a box deeper than the water is a bait on the bottom.
//
//   node Scripts\baits_vs_fish.mjs [root]      root: F:\TrollMapPipeline (the trip folders); writes
//                                              <root>\_reports\baits_vs_fish.txt and .json
import fs from 'node:fs';
import path from 'node:path';
import { lureByName } from '../js/data/tackle-inventory.js';
import { depthWindow, leadForDepth, isLeadControlled, hisRunningDepthFt, LURE_KNOWLEDGE } from '../js/data/lure-knowledge.js';
import { FISHING_STYLE } from '../js/data/fishing-style-profile.js';

const MOST_LINE_FT = FISHING_STYLE.rigging?.maxLeadFt ?? 120;

const TROLLING_MPH = 0.75;   // the trip reader's drift line: under it he was not trolling (a jig, a drift)

const q = (a, p) => {
  const s = a.slice().sort((x, y) => x - y);
  if (!s.length) return null;
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

/** + the bait above the fish's middle half by [least, most], - below, [0, 0] overlapping. */
export function gapFt(bait, fish) {
  const [b1, b2] = bait, [f1, f3] = [fish[0], fish[2]];
  if (b2 < f1) return [r1(f1 - b2), r1(f3 - b1)];
  if (b1 > f3) return [-r1(b1 - f3), -r1(b2 - f1)];
  return [0, 0];
}
const gapSaid = ([a, b]) => (a > 0 ? `${a}-${b} ft above them` : a < 0 ? `${-a}-${-b} ft below them` : 'in among them');

/** One bite read against its lure. Exported for the tests. */
export function readBite(b) {
  const out = { trip: b.trip, time: b.time, species: b.species || null, lure: b.lure || null, mph: b.mph ?? null,
                bottom_ft: Array.isArray(b.bottom_ft) ? b.bottom_ft[1] : null };
  const marks = Array.isArray(b.marks) ? b.marks.filter((m) => Array.isArray(m) && Number.isFinite(m[1])) : [];
  const zs = marks.map((m) => m[1]), arches = marks.filter((m) => m[2]).map((m) => m[1]);
  out.marks = zs.length;
  out.fish_ft = zs.length ? [r1(q(zs, 0.25)), r1(q(zs, 0.5)), r1(q(zs, 0.75))] : null;
  out.arches_ft = arches.length ? [r1(Math.min(...arches)), r1(Math.max(...arches))] : null;
  const lure = lureByName(b.lure);
  if (!b.lure) { out.why = 'no lure in the journal'; return out; }
  if (!lure) { out.why = 'the lure is not in the box list'; return out; }
  out.lure_id = lure.id;
  if (!(Number(b.mph) >= TROLLING_MPH)) { out.why = `not trolling (${b.mph} mph)`; return out; }
  if (!zs.length) { out.why = 'no marks under the boat before it'; return out; }
  const mid = out.fish_ft[1];
  const k = LURE_KNOWLEDGE[lure.type] || {};
  const floor = Number.isFinite(out.bottom_ft) ? out.bottom_ft : Infinity;
  if (isLeadControlled(lure)) {
    out.bait = 'line';
    const w = depthWindow(lure, { speedMph: Number(b.mph), leadFt: MOST_LINE_FT });
    if (Number.isFinite(w.min) && Number.isFinite(w.max)) {
      out.at_most_line_ft = [Math.min(w.min, floor), Math.min(w.max, floor)];
      out.on_bottom = w.max >= floor;
      out.above_ft = gapFt(out.at_most_line_ft, out.fish_ft);
    }
    const lead = leadForDepth(lure, mid, Number(b.mph));
    out.line_for_fish_ft = Number.isFinite(lead) ? lead : null;
    return out;
  }
  const w = depthWindow(lure, { speedMph: Number(b.mph) });
  if (!(Number.isFinite(w.min) && Number.isFinite(w.max))) { out.why = `no running depth for it (${k.label || lure.type})`; return out; }
  out.bait = 'box';
  out.runs_ft = [w.min, w.max];
  out.bait_ft = [Math.min(w.min, floor), Math.min(w.max, floor)];
  out.on_bottom = w.min >= floor;
  if (hisRunningDepthFt(lure) && lure.ratedDepthFt) {
    out.his_word = true;                       // the depth is his reading, not the box's
    out.box_ft = [Number(lure.ratedDepthFt.min), Number(lure.ratedDepthFt.max)];
  }
  out.above_ft = gapFt(out.bait_ft, out.fish_ft);
  return out;
}

// ── EVERY ARCH AGAINST THE DAY'S BAITS (12/28, the "when I don't get a bite" half) ──────────────────────────────────────
// His: "for when I don't get a bite that could be useful to know whether I was below or above the fish or what". The
// day's baits are the plan he saved for that day (its rods: the lure and the plan's lead, a lure once with its middle
// lead when the plan has legs) and any lure he caught a fish on that day that the plan did not have (on his most line).
// Each solid arch the trip reader found at trolling speed (summary.arch_spots, [lon, lat, ft, t]) is set against each
// bait's depth at the boat's speed then (the track's distance over 30 s), never under the bottom there: above, among or
// below. The plan's lead is what the plan said, not a measurement of what he let out (his line out is his guess).
const SPEED_WINDOW_S = 15;   // mine: the speed over the 30 s around an arch

function trackNear(track, t, s) {
  return (track || []).filter((p) => Array.isArray(p) && Number.isFinite(p[3]) && Math.abs(p[3] - t) <= s);
}

/** The boat's speed (mph) by the track's distance over the SPEED_WINDOW_S either side of t, or null. */
export function speedAt(track, t) {
  const w = trackNear(track, t, SPEED_WINDOW_S).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (w.length < 2) return null;
  let m = 0;
  for (let i = 1; i < w.length; i++) {
    const lat = (w[i][1] * Math.PI) / 180;
    const dx = (w[i][0] - w[i - 1][0]) * 111320 * Math.cos(lat), dy = (w[i][1] - w[i - 1][1]) * 110540;
    m += Math.hypot(dx, dy);
  }
  const s = w[w.length - 1][3] - w[0][3];
  return s > 0 ? r1((m / s) * 2.23694) : null;
}

function bottomAt(track, t) {
  const d = trackNear(track, t, SPEED_WINDOW_S).map((p) => p[2]).filter(Number.isFinite);
  return d.length ? q(d, 0.5) : null;
}

/** The day's rods from a saved plan: one a lure, its middle lead. */
export function planRods(plan) {
  const by = new Map();
  for (const r of (plan && plan.spread) || []) {
    if (!r || !r.lure) continue;
    if (!by.has(r.lure)) by.set(r.lure, []);
    if (Number(r.lead) > 0) by.get(r.lure).push(Number(r.lead));   // a lead of 0 is a plan that could not place it
  }
  return [...by].map(([lure, leads]) => ({ lure, leadFt: leads.length ? Math.round(q(leads, 0.5)) : null, from: 'plan' }));
}

/** Each arch against each rod: {lure, leadFt, from, above, among, below, gapFt (median, + above), n}. */
export function readDay(summary, rods) {
  const arches = (summary.arch_spots || []).filter((a) => Array.isArray(a) && Number.isFinite(a[2]) && Number.isFinite(a[3]));
  const out = [];
  for (const rod of rods) {
    const lure = lureByName(rod.lure);
    const res = { lure: rod.lure, leadFt: rod.leadFt, from: rod.from, n: 0, above: 0, among: 0, below: 0, gaps: [] };
    if (!lure) { res.why = 'the lure is not in the box list'; out.push(res); continue; }
    const lead = isLeadControlled(lure) ? (rod.leadFt ?? MOST_LINE_FT) : null;
    for (const a of arches) {
      const mph = speedAt(summary.track, a[3]);
      if (!(mph >= TROLLING_MPH)) continue;
      const w = depthWindow(lure, lead != null ? { speedMph: mph, leadFt: lead } : { speedMph: mph });
      if (!(Number.isFinite(w.min) && Number.isFinite(w.max))) continue;
      const floor = bottomAt(summary.track, a[3]) ?? Infinity;
      const lo = Math.min(w.min, floor), hi = Math.min(w.max, floor), z = a[2];
      res.n++;
      if (z > hi) { res.above++; res.gaps.push(z - hi); } else if (z < lo) { res.below++; res.gaps.push(z - lo); } else { res.among++; res.gaps.push(0); }
    }
    res.leadUsed = lead;
    res.gapFt = res.gaps.length ? r1(q(res.gaps, 0.5)) : null;
    delete res.gaps;
    out.push(res);
  }
  return out;
}

async function savedPlans() {
  try {
    const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
    const url = /export const CF_WORKER_URL\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(repo, 'js', 'core', 'state.js'), 'utf8'));
    const tok = /export const SYNC_TOKEN\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(repo, 'js', 'utils', 'worker-auth.js'), 'utf8'));
    if (!url || !tok) return [];
    const get = async (p) => (await fetch(url[1] + p, { headers: { 'X-Sync-Token': tok[1], 'User-Agent': 'TrollMap-baits-vs-fish/1' } })).json();
    const lst = await get('/sync/list-updates');
    const keys = ((lst && lst.items) || []).filter((it) => String(it.key || '').startsWith('plan/') && !it.deleted);
    const out = [];
    for (const it of keys) {
      const p = await get('/sync/item/' + it.key);
      if (p && p.meta && p.meta.date) out.push({ ...p, _modified: String(it.lastModified || p.lastModified || '') });
    }
    return out;
  } catch (e) {
    console.warn('saved plans not read:', e.message);
    return [];
  }
}

async function main() {
  const root = process.argv[2] || 'F:\\TrollMapPipeline';
  const trips = fs.readdirSync(root).filter((d) => /^\d{1,2}[A-Z][a-z]{2}\d{2}_Trip$/.test(d))
    .filter((d) => fs.existsSync(path.join(root, d, 'trip_summary.json')));
  const rows = [], sums = [];
  for (const d of trips) {
    const s = JSON.parse(fs.readFileSync(path.join(root, d, 'trip_summary.json'), 'utf8'));
    sums.push(s);
    for (const b of s.bites || []) if (b.kind === 'catch') rows.push(readBite({ ...b, trip: s.date || d }));
  }
  rows.sort((a, b) => (a.trip + a.time < b.trip + b.time ? -1 : 1));
  const L = ['Personal use only, not for distribution or resale; not for navigation.',
    'HIS CATCHES, THE FISH UNDER THE BOAT BEFORE EACH, AND WHERE THAT BAIT RAN (the app\'s bait depths)', ''];
  for (const r of rows) {
    let line = `${r.trip} ${String(r.time).slice(0, 5)} ${r.species || 'fish'} on ${r.lure || '(no lure)'}`;
    if (r.why) { L.push(`${line}: ${r.why}`); continue; }
    line += ` at ${r.mph} mph over ${r.bottom_ft} ft: ${r.marks} marks at ${r.fish_ft[0]}-${r.fish_ft[2]} ft (middle half)`
      + (r.arches_ft ? `, arches ${r.arches_ft[0]}-${r.arches_ft[1]} ft` : '');
    if (r.bait === 'box') {
      line += `; the bait ${r.bait_ft[0]}-${r.bait_ft[1]} ft (${r.his_word ? `your reading; the box ${r.box_ft[0]}-${r.box_ft[1]}` : 'the box'})`
        + (r.on_bottom ? ', on the bottom' : '') + `: ${gapSaid(r.above_ft)}`;
    } else {
      line += r.at_most_line_ft
        ? `; on your most line (${MOST_LINE_FT} ft) it runs ${r.at_most_line_ft[0]}-${r.at_most_line_ft[1]} ft`
          + (r.on_bottom ? ', on the bottom' : '') + `: ${gapSaid(r.above_ft)}`
        : '; no depth for it on your most line';
      line += r.line_for_fish_ft != null
        ? (r.line_for_fish_ft <= MOST_LINE_FT ? `; ${r.line_for_fish_ft} ft of line puts it at ${r.fish_ft[1]} ft`
          : `; it takes ${r.line_for_fish_ft} ft of line to reach ${r.fish_ft[1]} ft at that speed`) : '';
    }
    L.push(line);
  }
  L.push('', 'BY LURE');
  const by = new Map();
  for (const r of rows) if (!r.why) { if (!by.has(r.lure)) by.set(r.lure, []); by.get(r.lure).push(r); }
  for (const [lure, rs] of by) {
    const mids = rs.map((r) => r.fish_ft[1]);
    let line = `  ${lure}: ${rs.length} catch${rs.length === 1 ? '' : 'es'} with marks; the fish's middle depth ${r1(q(mids, 0))}-${r1(q(mids, 1))} ft`
      + ` (median ${r1(q(mids, 0.5))})`;
    const above = rs.filter((r) => r.above_ft && r.above_ft[0] > 0).length, below = rs.filter((r) => r.above_ft && r.above_ft[0] < 0).length;
    if (rs[0].bait === 'box') line += `; the app runs it ${rs[0].runs_ft[0]}-${rs[0].runs_ft[1]} ft`
      + (rs[0].his_word ? ` (your reading; the box ${rs[0].box_ft[0]}-${rs[0].box_ft[1]})` : ' (the box)');
    else line += `; on ${MOST_LINE_FT} ft of line`;
    line += `: above the fish ${above}, among them ${rs.length - above - below}, below them ${below}`;
    L.push(line);
  }
  const plans = await savedPlans();
  L.push('', "EVERY ARCH AGAINST THE DAY'S BAITS (the plan you saved for the day, and any lure you caught a fish on)");
  const days = [];
  for (const s of sums.sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))) {
    if (!s.date || !(s.arch_spots || []).length) continue;
    const mine = plans.filter((x) => x.meta.date === s.date).sort((a, b) => (a._modified < b._modified ? 1 : -1))[0];
    const rods = mine ? planRods(mine) : [];
    for (const b of s.bites || []) {
      if (b.kind === 'catch' && b.lure && !rods.some((r) => r.lure === b.lure)) rods.push({ lure: b.lure, leadFt: null, from: 'catch' });
    }
    if (!rods.length) continue;
    const res = readDay(s, rods);
    const zs = s.arch_spots.map((a) => a[2]).filter(Number.isFinite);
    days.push({ date: s.date, plan: mine ? mine.meta.name : null, arches: zs.length, rods: res });
    L.push(`${s.date}${mine ? ` (${mine.meta.name})` : ' (no saved plan)'}: ${zs.length} arches at trolling speed, middle half `
      + `${r1(q(zs, 0.25))}-${r1(q(zs, 0.75))} ft`);
    for (const r of res) {
      if (r.why) { L.push(`  ${r.lure}: ${r.why}`); continue; }
      const how = r.leadUsed != null ? ` on ${r.leadUsed} ft (${r.from === 'plan' && r.leadFt != null ? "the plan's lead" : 'your most line'})` : '';
      L.push(`  ${r.lure}${how}${r.from === 'catch' ? ' [caught on that day, not in the plan]' : ''}: above ${r.above}, among ${r.among}, `
        + `below ${r.below} of ${r.n}`
        + (r.gapFt == null ? '' : r.gapFt === 0 ? '; typically among them' : `; typically ${Math.abs(r.gapFt)} ft ${r.gapFt > 0 ? 'above' : 'below'} them`));
    }
  }
  L.push('', 'The marks are every fish the sonar saw under the boat (in the 90 s before a bite, above), not the fish that bit. The bait depths are the app\'s estimates, not measured; the plan\'s lead is what the plan said.');
  const out = path.join(root, '_reports');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'baits_vs_fish.txt'), L.join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'baits_vs_fish.json'), JSON.stringify({ catches: rows, days }));
  console.log(L.join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) main().catch((e) => { console.error(e); process.exit(1); });
