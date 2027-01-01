/**
 * dive-charts.js -- HOW DEEP A CRANKBAIT RUNS FOR THE LINE OUT, READ OFF A MEASURED DIVE CHART.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/31: "We know that lead matters for crankbaits... Other than pay apps is there any charts out there?" He then
 * bought Precision Trolling's charts for the cranks he trolls (divers watching the bait run, on 10# Berkley XT and on
 * 10# FireLine, no speed given: the app prints "MPH N/A") and read them to me. The box put his Deep Hit Stick 12 at 26-33
 * ft and his Ultra Diver Shad 80 at 26-30 at any line out; the charts put the Hit Stick about 20 ft on two colours and
 * the Ultra Diver about 35 on four. His: "holy shit are we wrong with this one", and "i want to go ahead and update the
 * app with the numbers... i want it right for tomorrow".
 *
 * A CHART is [feet down, feet back] pairs on each of the two lines, as he read them off the chart's wheel. The last pair
 * of a line is where that chart ends (the wheel rolls back to 1 after it): past it more line is taken to buy nothing.
 * Between pairs the depth is read in the log of the line (mine: his charts run close to straight in it); short of the
 * first pair the first stretch carries on down, never above the top.
 *
 * HIS BRAID IS BETWEEN THE TWO LINES: 10# XT is .0135 in (0.343 mm, Precision Trolling's line page), 10# FireLine .008
 * in (0.203 mm, Berkley's table), his RUNCL Seaniffer X8 30 lb 0.26 mm. The depth on his line is taken between the two
 * charts' depths at the same line out, by the log of the thickness (mine): 47% of the way from the FireLine's depth to
 * the XT's. The two charts' own depths are the band it is printed as, the thicker line the shallow end.
 *
 * Pure: no imports. The caller hands in the line's thickness (lure-knowledge.js, hisLine()).
 */

/** Precision Trolling's 10# Berkley XT, .0135 in. */
export const XT_10_MM = 0.0135 * 25.4;
/** 10# Berkley FireLine, .008 in. */
export const FIRELINE_10_MM = 0.008 * 25.4;
/** A colour of his line, 10 m (in-the-water.js). */
const COLOUR_FT = 10 / 0.3048;

const pairs = (p) => Object.freeze(p.map(([d, l]) => Object.freeze([Number(d), Number(l)])));
const chart = (o) => Object.freeze({ ...o, xt: pairs(o.xt), fireline: pairs(o.fireline) });

/** By the inventory's id (tackle-inventory.js). */
export const DIVE_CHARTS = Object.freeze({
  // 12/31 ~9:43 pm, his screenshots. Both charts end where the wheel rolls over: XT 26 ft on 179, FireLine 32 on 175.
  cb_hitstick_12: chart({
    name: 'Deep Hit Stick 12', source: 'Precision Trolling', read: '2026-12-31',
    said: "Precision Trolling's dive chart for it (divers watching it run) on 10# XT and 10# FireLine",
    xt: [[15, 46], [20, 79], [25, 153], [26, 179]],
    fireline: [[15, 37], [20, 58], [25, 93], [32, 175]],
  }),
  // 12/31 ~9:54 pm, the ends from his screenshots (XT 40 ft on 209, FireLine 46 on 221), the rest as he typed them.
  cb_ultradiver_80: chart({
    name: 'Ultra Diver Shad 80', source: 'Precision Trolling', read: '2026-12-31',
    said: "Precision Trolling's dive chart for it (divers watching it run) on 10# XT and 10# FireLine",
    xt: [[10, 24], [15, 39], [20, 56], [25, 76], [30, 102], [35, 140], [40, 209]],
    fireline: [[10, 21], [15, 34], [20, 50], [25, 68], [30, 91], [35, 119], [40, 155], [45, 205], [46, 221]],
  }),
  // 12/31 ~10:10 pm, as he typed them: XT ends 28 ft on 175, FireLine 31 on 175.
  cb_reef_runner_800: chart({
    name: 'Reef Runner Deep Diver 800', source: 'Precision Trolling', read: '2026-12-31',
    said: "Precision Trolling's dive chart for it (divers watching it run) on 10# XT and 10# FireLine",
    xt: [[10, 24], [15, 43], [20, 73], [25, 130], [28, 175]],
    fireline: [[10, 21], [15, 36], [20, 59], [25, 97], [30, 158], [31, 175]],
  }),
  // 12/31 ~10:10 pm, "Bandit walleye deep 5/8" as he typed it: FireLine ends 29 ft on 192, XT 22 on 195.
  cb_bandit_wd: chart({
    name: 'Bandit Walleye Deep', source: 'Precision Trolling', read: '2026-12-31',
    said: "Precision Trolling's dive chart for it (divers watching it run) on 10# XT and 10# FireLine",
    xt: [[10, 32], [15, 59], [20, 117], [22, 195]],
    fireline: [[10, 24], [15, 42], [20, 69], [25, 125], [29, 192]],
  }),
  // Not in Precision Trolling's free reach: Troll Master's numbers (12/31 ~10:20 pm, as he typed them), 2 mph, rod tip 1
  // ft, a 5 ft leader, no weights. Its "Mono, 10 lb" line and leader stands for the XT: on the Flicker Shad 7 it came
  // within about 5% of Precision Trolling's 10# XT chart (87, 110, 138 ft for 12, 13, 14 ft against 89, 107, 131), and
  // its FireLine 10 lb line and leader within about 4% of the FireLine one. Troll Master works any depth out; the
  // deepest he asked for, 25 ft, is taken as the end.
  cb_flicker_11d: chart({
    name: 'Berkley Flicker Minnow 11', source: 'Troll Master', read: '2026-12-31',
    said: "Troll Master's numbers for it (worked out, not watched) on 10 lb mono and 10 lb FireLine",
    xt: [[10, 51.5], [15, 91.6], [18, 121.2], [20, 143.4], [22, 169.8], [25, 214.2]],
    fireline: [[10, 50.2], [15, 86.9], [18, 113.2], [20, 134.2], [22, 156.3], [25, 195.2]],
  }),
});

/** The chart for this bait, or null. */
export function diveChartOf(lure) {
  const id = lure && lure.id;
  return id && Object.prototype.hasOwnProperty.call(DIVE_CHARTS, id) ? DIVE_CHARTS[id] : null;
}

/** Feet down on one line's chart for this much line. */
function depthOnLine(pts, lineFt) {
  const L = Number(lineFt);
  if (!(L > 0) || !pts || !pts.length) return 0;
  const last = pts[pts.length - 1];
  if (L >= last[1]) return last[0];
  if (pts.length === 1) return (last[0] * L) / last[1];
  let i = 0;
  while (i < pts.length - 2 && L > pts[i + 1][1]) i += 1;
  const [d1, l1] = pts[i];
  const [d2, l2] = pts[i + 1];
  return Math.max(0, d1 + ((d2 - d1) * Math.log(L / l1)) / Math.log(l2 / l1));
}

/** How far his line sits from the FireLine (0) toward the XT (1), by the log of the thickness. */
export function xtShare(mm) {
  const m = Number(mm);
  if (!(m > 0)) return 0.5;
  const w = Math.log(m / FIRELINE_10_MM) / Math.log(XT_10_MM / FIRELINE_10_MM);
  return Math.min(1, Math.max(0, w));
}

/** The line out past which neither chart goes deeper. */
export function chartEndFt(c) {
  return Math.max(c.xt[c.xt.length - 1][1], c.fireline[c.fireline.length - 1][1]);
}

/**
 * Where the bait runs on `lineFt` of a line `mm` thick: {ft (on that line), xt, fireline (each chart's own), atEnd}.
 */
export function chartDepths(c, lineFt, mm) {
  const xt = depthOnLine(c.xt, lineFt);
  const fireline = depthOnLine(c.fireline, lineFt);
  return { ft: fireline + xtShare(mm) * (xt - fireline), xt, fireline, atEnd: Number(lineFt) >= chartEndFt(c) };
}

/** The deepest it gets on that line: {ft, leadFt}. */
export function chartDeepest(c, mm) {
  const leadFt = chartEndFt(c);
  return { ft: chartDepths(c, leadFt, mm).ft, leadFt };
}

/** The line out (whole feet) that puts it at `depthFt` on that line; past its deepest, the line for its deepest. */
const LEADS = new WeakMap();   // chart -> Map(`${depth}|${mm}` -> feet): the planner asks the same ones in its loops
export function chartLeadFt(c, depthFt, mm) {
  const want = Math.max(0, Number(depthFt) || 0);
  const key = `${want}|${Number(mm)}`;
  let memo = LEADS.get(c);
  if (!memo) { memo = new Map(); LEADS.set(c, memo); }
  if (memo.has(key)) return memo.get(key);
  const top = chartDeepest(c, mm);
  let out;
  if (want >= top.ft) out = Math.round(top.leadFt);
  else {
    let lo = 1;
    let hi = top.leadFt;
    for (let i = 0; i < 40; i += 1) {
      const mid = (lo + hi) / 2;
      if (chartDepths(c, mid, mm).ft < want) lo = mid; else hi = mid;
    }
    out = Math.max(1, Math.round(hi));
  }
  memo.set(key, out);
  return out;
}

/** "about 14 ft on 1 colour, 24 on 2, 30 on 3 and 35 on 4; the deepest about 43 ft, on 221 ft of line". */
export function chartSay(c, mm) {
  const at = [1, 2, 3, 4].map((n) => Math.round(chartDepths(c, n * COLOUR_FT, mm).ft));
  const top = chartDeepest(c, mm);
  return `about ${at[0]} ft on 1 colour, ${at[1]} on 2, ${at[2]} on 3 and ${at[3]} on 4; the deepest about `
    + `${Math.round(top.ft)} ft, on ${Math.round(top.leadFt)} ft of line`;
}
