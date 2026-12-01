/**
 * on-the-boat-ui.js -- the "On the boat" card on the planner tab: the trays aboard today, what is tied on each rod, and
 * the trays set up once. The rules are on-the-boat.js's; this keeps the record and draws the card.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-11-30: "maybe a spot on the planner tab for me to say what is on the boat... i could see this allowing me
 * to choose which tackles trays are loaded and which soft plastics... be a pain the first time to set it up but it
 * might be easier after that... this would also allow me to say what is rigged on the rods".
 *
 * Kept in IndexedDB's `settings` store under `on_the_boat` (no new store, no version bump) and synced as type `boat`, so
 * what he sets on the PC the night before is what the phone's plan reads at the ramp, and the other way round.
 */
import { TACKLE_INVENTORY, colorsOf } from '../data/tackle-inventory.js';
import { ROD_IDS, ROD_RIG } from './plan-prompt.js';
import { get as dbGet, put as dbPut } from '../utils/db.js';
import { BOAT_KEY, BOAT_SYNC_TYPE, newBoat, reconcileBoat, moveBait, boatSummary, tiedOnFromBoat, aboardInventory }
  from '../utils/on-the-boat.js';

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const LURES = TACKLE_INVENTORY.filter((l) => l && l.id);
const lureOf = (id) => LURES.find((l) => l.id === id) || null;

let boat = null;
let pushTimer = 0;

/** The record as kept, or null when he has never opened the card (the plan is then what it always was). */
export async function loadBoat() {
  try {
    const r = await dbGet('settings', BOAT_KEY);
    if (!r || !Array.isArray(r.trays)) return null;
    return reconcileBoat(r, LURES).boat;
  } catch { return null; }
}

/**
 * WHAT THE PLANNERS READ: {inventory, tiedOn}. `inventory` is the baits the plan may choose from (only the trays aboard
 * and what is tied on, once he has set it up); `tiedOn` is his rods, or null to fall back to the last saved plan.
 */
export async function boatForPlan(inventory) {
  const b = await loadBoat();
  return { boat: b, inventory: aboardInventory(inventory, b), tiedOn: tiedOnFromBoat(b, ROD_RIG) };
}

async function save(msg) {
  boat = { ...boat, savedAt: new Date().toISOString() };
  try { await dbPut('settings', boat); } catch (e) { say(`Not saved on this device: ${e.message}`, true); return; }
  say(msg || 'Saved.');
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    try { (await import('./cloud-sync.js')).pushItemOnSave(BOAT_SYNC_TYPE, BOAT_KEY, boat); } catch { /* kept on this device */ }
  }, 1500);
  draw();
}

function say(msg, bad = false) {
  const el = document.getElementById('onTheBoatStatus');
  if (el) { el.textContent = msg; el.style.color = bad ? 'var(--bad)' : 'var(--muted)'; }
}

function rodRow(id) {
  const r = (boat.rods && boat.rods[id]) || {};
  const aboard = aboardInventory(LURES, boat).slice().sort(byName);
  if (r.lure && !aboard.some((l) => l.name === r.lure)) aboard.unshift({ id: `tied-${id}`, name: r.lure });
  const colours = r.lure ? colorsOf(r.lure) : [];
  const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
  return `<div style="display:flex;gap:6px;align-items:center;margin-top:5px;flex-wrap:wrap">`
    + `<b style="width:74px;font-size:12px">${id} <span style="font-weight:400;color:var(--muted)">${ROD_RIG[id] === 'snap' ? 'snap' : 'leader'}</span></b>`
    + `<select data-boat-rod="${id}" style="flex:2;min-width:160px">${opt('', '— nothing said —', !r.lure)}`
    + aboard.map((l) => opt(l.name, l.name, l.name === r.lure)).join('') + `</select>`
    + `<select data-boat-colour="${id}" style="flex:1;min-width:110px" ${r.lure ? '' : 'disabled'}>${opt('', colours.length ? '— colour —' : '—', !r.color)}`
    + colours.map((c) => opt(c.name, c.name, c.name === r.color)).join('')
    + (r.color && !colours.some((c) => c.name === r.color) ? opt(r.color, r.color, true) : '') + `</select></div>`;
}

function trayList(tray, all) {
  const items = (tray.items || []).map(lureOf).filter(Boolean).sort(byName);
  const moveTo = (l) => `<select data-boat-move="${esc(l.id)}" style="font-size:11px;max-width:150px">`
    + all.map((t) => `<option value="${esc(t.id)}"${t.id === tray.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')
    + `<option value="home"${tray.id === 'home' ? ' selected' : ''}>At home</option></select>`;
  return items.length
    ? items.map((l) => `<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;font-size:12px;padding:2px 0;border-bottom:1px solid var(--line)"><span>${esc(l.name)}</span>${moveTo(l)}</div>`).join('')
    : '<div class="muted" style="font-size:12px">Empty.</div>';
}

function draw() {
  const body = document.getElementById('onTheBoatBody');
  const sum = document.getElementById('onTheBoatSum');
  if (sum) sum.textContent = boat ? `· ${boatSummary(boat)}` : '';
  if (!body || !boat) return;
  const aboard = new Set(boat.aboard || []);
  const setupOpen = !!(body.querySelector('#onTheBoatSetup') || {}).open;
  const home = { id: 'home', name: 'At home', items: boat.home || [] };
  body.innerHTML = `<p class="muted" style="font-size:12px;margin:4px 0 6px">The plan picks only from the trays you tick and what is tied on, and judges each rod against what you say is on it: a toss-up keeps it. A rod on "nothing said" is picked fresh; with no rod said at all, the plan goes by your last saved plan.</p>`
    + `<div style="font-size:12px;font-weight:700;margin-top:6px">Trays on the boat today</div>`
    + boat.trays.map((t) => `<label style="display:flex;gap:8px;align-items:center;margin-top:4px;font-size:13px">`
      + `<input type="checkbox" data-boat-aboard="${esc(t.id)}"${aboard.has(t.id) ? ' checked' : ''}> ${esc(t.name)}`
      + ` <span class="muted" style="font-size:11px">${(t.items || []).length} baits</span></label>`).join('')
    + `<div style="font-size:12px;font-weight:700;margin-top:10px">Tied on now</div>`
    + ROD_IDS.map(rodRow).join('')
    + `<details id="onTheBoatSetup" style="margin-top:10px"${setupOpen ? ' open' : ''}><summary style="cursor:pointer;font-size:12px;font-weight:700">Set up the trays (once)</summary>`
    + `<p class="muted" style="font-size:12px;margin:4px 0">Filled the way you described them to start with. Move anything that is in the wrong place; a bait you never bring goes "At home". Rename a tray in its box.</p>`
    + [...boat.trays, home].map((t) => `<div style="margin-top:8px;padding:6px;border:1px solid var(--line);border-radius:8px">`
      + (t.id === 'home' ? '<b style="font-size:12px">At home</b>'
        : `<div style="display:flex;gap:6px"><input data-boat-name="${esc(t.id)}" value="${esc(t.name)}" style="flex:1;font-size:12px">`
          + `<button type="button" class="small ghost" data-boat-drop="${esc(t.id)}" title="Its baits go home">Remove tray</button></div>`)
      + `<div style="max-height:14em;overflow-y:auto;margin-top:4px">${trayList(t, boat.trays)}</div></div>`).join('')
    + `<button type="button" class="small" data-boat-add="1" style="margin-top:8px">Add a tray</button></details>`;
}

async function onChange(e) {
  const t = e.target;
  if (!boat || !t) return;
  if (t.matches('[data-boat-aboard]')) {
    const id = t.getAttribute('data-boat-aboard');
    const set = new Set(boat.aboard || []);
    if (t.checked) set.add(id); else set.delete(id);
    boat = { ...boat, aboard: boat.trays.map((x) => x.id).filter((x) => set.has(x)) };
    await save(t.checked ? 'On the boat.' : 'Left at home for this trip.');
  } else if (t.matches('[data-boat-rod]')) {
    const id = t.getAttribute('data-boat-rod');
    const rods = { ...(boat.rods || {}) };
    if (t.value) rods[id] = { lure: t.value, color: '' }; else delete rods[id];
    boat = { ...boat, rods };
    await save(t.value ? `${id}: ${t.value}. Pick its colour.` : `${id}: nothing said.`);
  } else if (t.matches('[data-boat-colour]')) {
    const id = t.getAttribute('data-boat-colour');
    const rods = { ...(boat.rods || {}) };
    if (rods[id]) rods[id] = { ...rods[id], color: t.value };
    boat = { ...boat, rods };
    await save(`${id}: ${rods[id] ? `${rods[id].lure}${t.value ? `, ${t.value}` : ''}` : ''}`);
  } else if (t.matches('[data-boat-move]')) {
    boat = moveBait(boat, t.getAttribute('data-boat-move'), t.value);
    await save('Moved.');
  } else if (t.matches('[data-boat-name]')) {
    const id = t.getAttribute('data-boat-name');
    const name = t.value.trim();
    if (!name) { draw(); return; }
    boat = { ...boat, trays: boat.trays.map((x) => (x.id === id ? { ...x, name } : x)) };
    await save('Renamed.');
  }
}

async function onClick(e) {
  const a = e.target.closest('[data-boat-add],[data-boat-drop]');
  if (!a || !boat) return;
  if (a.hasAttribute('data-boat-add')) {
    const id = `tray-${Date.now().toString(36)}`;
    boat = { ...boat, trays: [...boat.trays, { id, name: 'New tray', items: [] }], aboard: [...(boat.aboard || []), id] };
    await save('Added a tray. Name it, then move baits into it.');
  } else {
    const id = a.getAttribute('data-boat-drop');
    const tray = boat.trays.find((x) => x.id === id);
    if (!tray) return;
    if (!window.confirm(`Remove "${tray.name}"? Its ${(tray.items || []).length} baits go to At home, where you can move them back.`)) return;
    boat = { ...boat, trays: boat.trays.filter((x) => x.id !== id), aboard: (boat.aboard || []).filter((x) => x !== id),
             home: [...(boat.home || []), ...(tray.items || [])] };
    await save(`Removed ${tray.name}; its baits are at home.`);
  }
}

export async function initOnTheBoat() {
  const card = document.getElementById('onTheBoatCard');
  if (!card || card.dataset.wired) return;
  card.dataset.wired = '1';
  const body = document.getElementById('onTheBoatBody');
  body.addEventListener('change', onChange);
  body.addEventListener('click', onClick);
  const open = async () => {
    boat = (await loadBoat()) || newBoat(LURES);
    draw();
  };
  card.addEventListener('toggle', () => { if (card.open) open(); });
  // The heading's summary, before he opens it.
  const b = await loadBoat();
  if (b) { boat = b; draw(); }
}
