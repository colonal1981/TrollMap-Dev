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

function main() {
  const root = process.argv[2] || 'F:\\TrollMapPipeline';
  const trips = fs.readdirSync(root).filter((d) => /^\d{1,2}[A-Z][a-z]{2}\d{2}_Trip$/.test(d))
    .filter((d) => fs.existsSync(path.join(root, d, 'trip_summary.json')));
  const rows = [];
  for (const d of trips) {
    const s = JSON.parse(fs.readFileSync(path.join(root, d, 'trip_summary.json'), 'utf8'));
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
  L.push('', 'The marks are every fish the sonar saw under the boat in the 90 s before the bite, not the fish that bit. The bait depths are the app\'s estimates, not measured.');
  const out = path.join(root, '_reports');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'baits_vs_fish.txt'), L.join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'baits_vs_fish.json'), JSON.stringify(rows));
  console.log(L.join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) main();
