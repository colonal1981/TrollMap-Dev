/**
 * trip-sonar.js -- his trips' sonar on the planner tab ("Your sonar"), and in the plan on that water.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-18: "have it automatically add that information into the app for use with plans somehow", then "ok
 * keep going with the next steps" -- a card the morning after a trip, and the fish depths feeding the next plan on that
 * water. The rules are in js/utils/trip-summary.js; this file reads the records out of `settings` (the PC sends them,
 * cloud-sync.js pulls them as type `trip`), finds the water with the access index, and draws the card.
 */

import { getAll as dbGetAll } from '../utils/db.js';
import { loadAccessIndex, nearestLakeByAccessPoint } from '../data/access-index.js';
import { tripRecords, tripWater, tripCard, withHisSonar, hisFishWater, fishOverHisWater, hisWaterTemp } from '../utils/trip-summary.js';
export { fishOverHisWater };

// The rule the catch journal uses for a fish (catch-journal.js): the nearest landing within 2 miles.
const lakeOf = (lat, lon) => nearestLakeByAccessPoint(lat, lon, 2.0);

/** His trip records, newest first. Empty when there are none or the store cannot be read. */
export async function loadTrips() {
  try { return tripRecords(await dbGetAll('settings')); } catch (_) { return []; }
}

/**
 * depthBandFor()'s answer with his sonar in it when a trip on this water in the last two weeks has fish depths; else
 * exactly what came in. Never throws: a plan is never stopped by this.
 */
export async function hisSonarFor(depth, { lakeName, when, species } = {}) {
  try {
    const trips = await loadTrips();
    if (!trips.length) return depth;
    await loadAccessIndex();
    const out = withHisSonar(depth, trips, { lakeName, when, lakeOf, species });
    if (out && out.fishDepthFrom === 'his-sonar') {
      console.log(`[plan] fish depth from his own sonar: ${out.basis}; band ${out.band.join('-')} ft`);
    } else if (out && out.sonarAside) console.log(`[plan] his sonar said beside the research's band: ${out.sonarAside}`);
    return out;
  } catch (e) {
    console.warn('[plan] his sonar not read:', e && e.message);
    return depth;
  }
}

/**
 * The water his own fish were over on his trips here this time of year (hisFishWater(), 12/27), or null. Never throws: a
 * plan is never stopped by this, and with null the reports' water stands.
 */
export async function hisFishWaterFor({ lakeName, when } = {}) {
  try {
    const trips = await loadTrips();
    if (!trips.length) return null;
    await loadAccessIndex();
    const out = hisFishWater(trips, { lakeName, when, lakeOf });
    if (out) console.log(`[plan] water from his own fish: ${out.waterFt.join('-')} ft (best ${out.best.join('-')}), trips ${out.trips.join(', ')}`);
    return out;
  } catch (e) {
    console.warn('[plan] his fish water not read:', e && e.message);
    return null;
  }
}

/**
 * His own ECHOMAP's water temperature on this water, from his newest trip here on or before the day (hisWaterTemp(),
 * 12/28), or null. Never throws: a plan or the conditions card is never stopped by this.
 */
export async function hisWaterTempFor({ lakeName, when } = {}) {
  try {
    const trips = await loadTrips();
    if (!trips.length) return null;
    await loadAccessIndex();
    return hisWaterTemp(trips, { lakeName, when, lakeOf });
  } catch (e) {
    console.warn('[plan] his water temperature not read:', e && e.message);
    return null;
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function render() {
  const card = document.getElementById('tripSonarCard');
  const body = document.getElementById('tripSonarBody');
  const sum = document.getElementById('tripSonarSum');
  if (!card || !body) return;
  const trips = await loadTrips();
  if (!trips.length) {
    if (sum) sum.textContent = '';
    body.innerHTML = '<div style="font-size:11px;color:var(--muted);margin-top:6px">No trips yet. When the phone '
      + 'moves a day\'s recordings to the PC, the PC reads them and the day shows here.</div>';
    return;
  }
  try { await loadAccessIndex(); } catch (_) { /* the water stays unnamed */ }
  const cards = trips.map((rec) => tripCard(rec, tripWater(rec, lakeOf)));
  const top = cards[0];
  if (sum) sum.textContent = `\u2014 ${top.title}${top.fresh ? ' (new)' : ''}`;
  // The tab's own look, inline as the "Which lake?" card is: small type, the muted colour for what is not the reading.
  const one = (c, i) => `<div style="font-size:12px;line-height:1.45;margin-top:${i ? 10 : 6}px;`
    + `display:flex;flex-direction:column;gap:2px">`
    + (i ? `<div style="font-weight:700">${esc(c.title)}</div>` : '')
    + c.lines.map((l) => `<div>${esc(l)}</div>`).join('')
    + (c.bites && c.bites.length
      ? `<details style="margin-top:2px"><summary style="cursor:pointer">Bites (${c.bites.length})`
        + '</summary>'
        + (c.bitesNote ? `<div style="color:var(--muted);margin:2px 0">${esc(c.bitesNote)}</div>` : '')
        + c.bites.map((l) => `<div>${esc(l)}</div>`).join('') + '</details>'
      : '')
    + `<div style="font-size:11px;margin-top:2px;color:${c.usable ? 'var(--accent2)' : 'var(--muted)'}">`
    + `${esc(c.plan)}</div></div>`;
  body.innerHTML = one(top, 0)
    + (cards.length > 1
      ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:11px;color:var(--muted)">`
        + `Earlier trips (${cards.length - 1})</summary>`
        + cards.slice(1).map((c) => one(c, 1)).join('') + '</details>'
      : '');
  // THE MORNING AFTER: open by itself on the trip's day and the day after (mine), shut otherwise unless he opens it.
  if (top.fresh && !card.dataset.opened) { card.open = true; card.dataset.opened = '1'; }
}

/** Draw the card now and again whenever a cloud pull brings something in. */
export async function initTripSonar() {
  if (!document.getElementById('tripSonarCard')) return;
  await render();
  window.addEventListener('trollmap:data-synced', () => { render().catch(() => {}); });
}
