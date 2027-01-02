/**
 * plan-one-page.js -- the plan as one page: what he uses the night before and at the ramp (1/2/27).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 1/2/27: "actually i am not even certain i am reading the html anymore because it has too much crap on it... is there
 * a better way to present it? now that my phone is open and used on the water?" (and 12/31, of the old report: "i think
 * this is almost too much stuff on it to useable... how many times are my rods shown on this... and how many different
 * versions..."). Put to him: at the ramp, the day, only the warnings that ask him to do something, and a short why; his
 * "yeah lets do it". The phone's Plan tab is the plan on the water; this is Preview, Print and the saved HTML.
 *
 * What is not here, and where it went: the model's raw answer (in the saved plan file, `model`), the research briefing,
 * the spread, colours-per-lure and A-rig tables (the rods are said once, at the ramp), the leg, sonar-settings and battery
 * tables, and the fixed fish-fight and pre-launch text.
 *
 * `p` is collectPlan()'s (plan-builder.js). Pure: no window, no state.
 */
import { rodsAtLaunchHtml } from './rods-at-launch.js';
import { colourSay } from '../utils/in-the-water.js';

const clean = (v) => (v == null ? '' : String(v).trim());

/** "10:06" plus 341 minutes, as "15:47"; '' when either is missing. */
export function clockPlus(hhmm, min) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(clean(hhmm));
  const add = Number(min);
  if (!m || !Number.isFinite(add)) return '';
  const t = (Number(m[1]) * 60 + Number(m[2]) + Math.round(add)) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** The model's why, its first paragraph only: the reasons for the day, not the rest of what it wrote. */
export function whyThisDay(rationale) {
  const t = clean(rationale);
  if (!t) return '';
  return t.split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, ' ').trim();
}

/** One rod on the day's table: "Port R5 A-Rig ..., 1 colour (33 ft) · 11–15 ft · 5 ft up". */
function rodSaid(r, esc) {
  const gap = r.clearance ? (r.clearance.taps ? ' · taps bottom' : ` · ${r.clearance.gap} ft up`) : '';
  const rig = [r.trailerSize ? `trailers ${r.trailerSize}` : '', r.jigWeight ? `${r.jigWeight} head` : '',
               r.inlineWeight ? `${r.inlineWeight} weight` : '', r.snapWeight ? `snap weight ${r.snapWeight}` : '',
               r.diver ? `behind the ${r.diver}` : ''].filter(Boolean).join(', ');
  return `<b>${esc(clean(r.side))} ${esc(clean(r.rod))}</b> ${esc(clean(r.lure))}${r.color ? `, ${esc(clean(r.color))}` : ''}`
    + `${rig ? ` <span class="rp-small">(${esc(rig)})</span>` : ''}`
    + ` — ${Number(r.lead) > 0 ? `<b>${esc(colourSay(r.lead))}</b> · ` : ''}${r.depth ? `${esc(String(r.depth))} ft` : ''}${esc(gap)}`;
}

/** The day, one row a step, in order: the run out, the troll (its sweeps, the two rods and the swap), the run home. */
export function dayRowsHtml(timeline, esc) {
  const rows = [];
  let end = '';
  for (const e of (Array.isArray(timeline) ? timeline : [])) {
    if (!e || (e.type === 'troll' && e.trollCont)) continue;   // one troll, one row (12/1, one-troll.js)
    const at = clean(e.estStartTime);
    const mins = Number(e.estDurationMin);
    if (at && Number.isFinite(mins)) end = clockPlus(at, mins) || end;
    const speed = Number(e.speedMph) > 0 ? `${e.speedMph} mph` : '';
    if (e.type === 'troll' && e.legType === 'transit') {
      const what = e.role === 'return' ? 'Home' : 'Out';
      const rods = (e.rods || []).filter((r) => r && r.lure);
      rows.push(`<tr><td>${esc(at)}</td><td><b>${what}</b>${e.stats && e.stats.distMi != null ? ` · ${esc(String(e.stats.distMi))} mi` : ''}`
        + `${Number.isFinite(mins) ? ` · ${Math.round(mins)} min` : ''}</td><td>${esc(speed)}</td>`
        + `<td class="rp-small">${rods.length ? rods.map((r) => rodSaid(r, esc)).join('<br>') : 'Lines up'}</td></tr>`);
    } else if (e.type === 'troll') {
      const rods = (e.rods || []).filter((r) => r && r.lure).map((r) => rodSaid(r, esc));
      rows.push(`<tr><td>${esc(at)}</td><td><b>${esc(clean(e.label) || 'Troll')}</b>`
        + `${Number.isFinite(mins) ? ` · ${Math.round(mins)} min` : ''}`
        + `${e.sweepsSaid ? `<br><span class="rp-small">${esc(clean(e.sweepsWord) || 'Sweeps')}: ${esc(e.sweepsSaid)}</span>` : ''}</td>`
        + `<td>${esc(speed)}</td><td>${rods.join('<br>') || '—'}`
        + `${e.fallbackSaid ? `<br><span class="rp-small">${esc(e.fallbackSaid)}</span>` : ''}</td></tr>`);
    } else if (e.type === 'change') {
      rows.push(`<tr><td>${esc(at)}</td><td><b>Change ${esc(clean(e.rodId))}</b></td><td></td>`
        + `<td>${esc(clean(e.from) || '—')} → <b>${esc(clean(e.to))}</b>${e.why ? `<br><span class="rp-small">${esc(e.why)}</span>` : ''}</td></tr>`);
    } else {
      rows.push(`<tr><td>${esc(at)}</td><td><b>Stop: ${esc(clean(e.name) || 'cast')}</b></td><td></td>`
        + `<td class="rp-small">${esc(clean(e.presentation))}</td></tr>`);
    }
  }
  if (!rows.length) return '';
  if (end) rows.push(`<tr><td><b>${esc(end)}</b></td><td colspan="3"><b>At the ramp</b></td></tr>`);
  return `<table><thead><tr style="background:#eef4fa"><th>When</th><th>What</th><th>Speed</th><th>Rods: line out · depth</th></tr></thead>`
    + `<tbody>${rows.join('')}</tbody></table>`;
}

/** The whole page. `esc` is the caller's HTML escape. */
export function planOnePageHtml(p, esc) {
  const m = (p && p.meta) || {};
  const plan = (p && p.plan) || {};
  const when = m.date ? new Date(`${m.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
  const water = [m.waterTemp ? `water ${clean(m.waterTemp)}°F` : '', clean(m.clarity).toLowerCase(), clean(m.weather)].filter(Boolean).join(' · ');
  const noGo = plan.safety && plan.safety.isGo === false
    ? `<div class="rp-callout" style="background:#fff0f0;border-left:5px solid #b3261e"><b>🚫 NO-GO</b> — ${esc(clean(plan.safety.warning) || 'unsafe conditions for a kayak')}</div>`
    : '';
  const day = dayRowsHtml(p && (p.timeline || p.unifiedTimeline), esc);
  // THE APP'S WARNINGS, the ones written to be acted on. The notes the model and the gauges add (what the water did, what
  // the app settled) stay in the saved plan's `model.problems`.
  const warn = (Array.isArray(plan.warnings) ? plan.warnings : []).map(clean).filter(Boolean);
  const why = whyThisDay(p && p.rationale);
  return `
<div class="report-page">
<header>
  <h1>🎣 ${esc(clean(m.name) || 'Fishing Trip Plan')}</h1>
  <div class="rp-sub">${esc(clean(m.ramp))}${(m.waterbodyLabel || m.lake) ? ` · ${esc(clean(m.waterbodyLabel || m.lake))}` : ''} · ${esc((m.species || []).join(', ') || '—')}</div>
  <div class="rp-meta">
    ${when ? `<span><b>${esc(when)}</b></span>` : ''}
    <span><b>Launch</b> ${esc(clean(m.launchTime) || '—')} · <b>back</b> ${esc(clean(m.returnTime) || '—')}</span>
    ${water ? `<span>${esc(water)}</span>` : ''}
  </div>
</header>
<div class="report-body">
<button class="no-print" onclick="window.print()" style="margin:10px 0;background:#0d4f8b;color:#fff;border:none;border-radius:8px;padding:8px 16px;font-size:13px;font-weight:700;cursor:pointer">🖨 Print / Save PDF</button>
${noGo}
${rodsAtLaunchHtml(p, esc)}
${day ? `<h2>🧭 The Day</h2>${day}` : ''}
${warn.length ? `<h2>⚠ Before You Launch</h2><ul>${warn.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
${why ? `<h2>Why This Day</h2><p>${esc(why)}</p>` : ''}
</div>
<div class="rp-footer">TrollMap · ${esc(new Date().toLocaleString())}</div>
</div>`;
}
