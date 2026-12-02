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
import { BOAT_KEY, BOAT_SYNC_TYPE, newBoat, reconcileBoat, moveBait, moveColour, colourPlace, placeOf, boatSummary,
  tiedOnFromBoat, aboardInventory, planReads, everyTrayAboard, boatSnapshot, PLAN_FROM, ROD_KEEP_EMPTY } from '../utils/on-the-boat.js';

/** The rod list's choice for "empty, and leave it that way" (12/2). */
const KEEP_EMPTY_VALUE = '__keep_empty__';

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const LURES = TACKLE_INVENTORY.filter((l) => l && l.id);
const lureOf = (id) => LURES.find((l) => l.id === id) || null;

let boat = null;
let pushTimer = 0;
const openColours = new Set();   // "tray|lure" colour lists he has open, kept open across redraws

/** The record as kept, or null when he has never opened the card (the plan is then what it always was). */
export async function loadBoat() {
  try {
    const r = await dbGet('settings', BOAT_KEY);
    if (!r || !Array.isArray(r.trays)) return null;
    return reconcileBoat(r, LURES).boat;
  } catch { return null; }
}

/**
 * WHAT THE PLANNERS READ: {inventory, tiedOn, reads, snapshot}. `inventory` is the baits the plan may choose from;
 * `tiedOn` is his rods, or null to fall back to the last saved plan. `date` is the trip's (YYYY-MM-DD): a plan for a
 * later day reads every tray (`reads: 'every'`) and keeps `snapshot` so its rigging list can say which boxes to load;
 * a plan for today reads the trays ticked. Never set up: the whole box, as before.
 */
export async function boatForPlan(inventory, { date } = {}) {
  const b = await loadBoat();
  const reads = b ? planReads(b, date) : null;
  const use = reads === 'every' ? everyTrayAboard(b) : b;
  return { boat: b, reads, inventory: aboardInventory(inventory, use), tiedOn: tiedOnFromBoat(b, ROD_RIG),
           snapshot: reads === 'every' ? boatSnapshot(b) : null };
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
  // The colours of it on the boat; a lure tied on from a tray left home offers all of its colours.
  const onBoard = r.lure ? aboard.find((l) => l.name === r.lure) : null;
  const colours = r.lure ? ((onBoard && Array.isArray(onBoard.colors) && onBoard.colors.length) ? onBoard.colors : colorsOf(r.lure)) : [];
  const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
  return `<div style="display:flex;gap:6px;align-items:center;margin-top:5px;flex-wrap:wrap">`
    + `<b style="width:74px;font-size:12px">${id} <span style="font-weight:400;color:var(--muted)">${ROD_RIG[id] === 'snap' ? 'snap' : 'leader'}</span></b>`
    // AN EMPTY ROD IS EMPTY (12/2): "empty needs to mean empty and available for rig... or empty and stay that way"
    + `<select data-boat-rod="${id}" style="flex:2;min-width:160px">`
    + opt('', 'Empty: free to rig', !r.lure && r.empty !== ROD_KEEP_EMPTY)
    + opt(KEEP_EMPTY_VALUE, 'Empty: leave it empty', !r.lure && r.empty === ROD_KEEP_EMPTY)
    + aboard.map((l) => opt(l.name, l.name, l.name === r.lure)).join('') + `</select>`
    + `<select data-boat-colour="${id}" style="flex:1;min-width:110px" ${r.lure ? '' : 'disabled'}>${opt('', colours.length ? '— colour —' : '—', !r.color)}`
    + colours.map((c) => opt(c.name, c.name, c.name === r.color)).join('')
    + (r.color && !colours.some((c) => c.name === r.color) ? opt(r.color, r.color, true) : '') + `</select></div>`;
}

/**
 * A tray's baits, each with where it goes, and under each bait its colours, each with where it goes (2026-11-30: his
 * bag holds some packs of an entry and not others). Below them, colours of baits kept elsewhere that he put in here.
 */
function trayList(tray, all) {
  const items = (tray.items || []).map(lureOf).filter(Boolean).sort(byName);
  const places = (here) => all.map((t) => `<option value="${esc(t.id)}"${t.id === here ? ' selected' : ''}>${esc(t.name)}</option>`).join('')
    + `<option value="home"${here === 'home' ? ' selected' : ''}>At home</option>`;
  const moveTo = (l) => `<select data-boat-move="${esc(l.id)}" style="font-size:11px;max-width:150px">${places(tray.id)}</select>`;
  const colourTo = (l, c) => `<select data-boat-colour-move="${esc(l.id)}" data-boat-colour-name="${esc(c.name)}" style="font-size:11px;max-width:130px">`
    + `${places(colourPlace(boat, l.id, c.name))}</select>`;
  const colourRow = (l, c, label) => `<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;font-size:11px;padding:1px 0 1px 10px">`
    + `<span>${esc(label)}${c.bag ? ` <span class="muted">${esc(c.bag)}</span>` : ''}</span>${colourTo(l, c)}</div>`;
  const row = (l) => {
    const cs = Array.isArray(l.colors) ? l.colors : [];
    const here = cs.filter((c) => colourPlace(boat, l.id, c.name) === tray.id).length;
    const key = `${tray.id}|${l.id}`;
    const list = cs.length > 1
      ? `<details data-boat-colours="${esc(key)}" style="margin:0 0 3px 0"${openColours.has(key) ? ' open' : ''}>`
        + `<summary class="muted" style="cursor:pointer;font-size:11px">colours: ${here} of ${cs.length} here</summary>`
        + cs.map((c) => colourRow(l, c, c.name)).join('') + `</details>`
      : '';
    return `<div style="border-bottom:1px solid var(--line);padding:2px 0">`
      + `<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;font-size:12px"><span>${esc(l.name)}</span>${moveTo(l)}</div>`
      + list + `</div>`;
  };
  // Colours of baits kept in another place that he put in this one.
  const visitors = [];
  for (const [id, m] of Object.entries(boat.colours || {})) {
    const l = lureOf(id);
    if (!l || placeOf(boat, id) === tray.id) continue;
    for (const [name, to] of Object.entries(m || {})) {
      if (to !== tray.id) continue;
      const c = (l.colors || []).find((x) => x.name === name);
      if (c) visitors.push({ l, c });
    }
  }
  visitors.sort((a, b) => byName(a.l, b.l) || String(a.c.name).localeCompare(String(b.c.name)));
  const visit = visitors.length
    ? `<div class="muted" style="font-size:11px;margin-top:4px">Colours from baits kept elsewhere</div>`
      + visitors.map((v) => colourRow(v.l, v.c, `${v.l.name} · ${v.c.name}`)).join('')
    : '';
  return items.length || visitors.length
    ? items.map(row).join('') + visit
    : '<div class="muted" style="font-size:12px">Empty.</div>';
}

function draw() {
  const body = document.getElementById('onTheBoatBody');
  const sum = document.getElementById('onTheBoatSum');
  if (sum) sum.textContent = boat ? `· ${boatSummary(boat)}` : '';
  if (!body || !boat) return;
  const aboard = new Set(boat.aboard || []);
  const setupOpen = !!(body.querySelector('#onTheBoatSetup') || {}).open;
  // Each tray's list keeps its scroll across a redraw, so moving colour after colour doesn't jump back to the top.
  const scrolls = {};
  body.querySelectorAll('[data-boat-scroll]').forEach((el) => { scrolls[el.getAttribute('data-boat-scroll')] = el.scrollTop; });
  const home = { id: 'home', name: 'At home', items: boat.home || [] };
  const visiting = (id) => Object.entries(boat.colours || {})
    .reduce((n, [lid, m]) => n + (placeOf(boat, lid) === id ? 0 : Object.values(m || {}).filter((to) => to === id).length), 0);
  const how = boat.planFrom || 'date';
  body.innerHTML = `<p class="muted" style="font-size:12px;margin:4px 0 6px">A plan for a later day (the night before) picks from every tray and says which boxes to load; a plan for today picks only from the trays you tick. Either way it judges each rod against what you say is on it: a toss-up keeps it. A rod on "Empty: free to rig" has only its snap or leader and the plan may rig it; one on "Empty: leave it empty" gets nothing. With no rod set at all, the plan goes by your last saved plan. "At home" is never brought.</p>`
    + `<label style="display:flex;gap:6px;align-items:center;font-size:12px;margin:2px 0 4px">Plans read`
    + `<select data-boat-planfrom="1" style="flex:1;min-width:0;font-size:12px">`
    + PLAN_FROM.map((o) => `<option value="${o.id}"${o.id === how ? ' selected' : ''}>${esc(o.label)}</option>`).join('')
    + `</select></label>`
    + `<div style="font-size:12px;font-weight:700;margin-top:6px">Trays on the boat today</div>`
    + boat.trays.map((t) => `<label style="display:flex;gap:8px;align-items:center;margin-top:4px;font-size:13px">`
      + `<input type="checkbox" data-boat-aboard="${esc(t.id)}"${aboard.has(t.id) ? ' checked' : ''}> ${esc(t.name)}`
      + ` <span class="muted" style="font-size:11px">${(t.items || []).length} baits${visiting(t.id) ? ` + ${visiting(t.id)} colours` : ''}</span></label>`).join('')
    + `<div style="font-size:12px;font-weight:700;margin-top:10px">Tied on now</div>`
    + ROD_IDS.map(rodRow).join('')
    + `<details id="onTheBoatSetup" style="margin-top:10px"${setupOpen ? ' open' : ''}><summary style="cursor:pointer;font-size:12px;font-weight:700">Set up the trays (once)</summary>`
    + `<p class="muted" style="font-size:12px;margin:4px 0">Filled the way you described them to start with. Move anything that is in the wrong place; a bait you never bring goes "At home". Open a bait's colours to send one colour somewhere else on its own: a pack that stays home, or one that rides in another tray. Rename a tray in its box.</p>`
    + [...boat.trays, home].map((t) => `<div style="margin-top:8px;padding:6px;border:1px solid var(--line);border-radius:8px">`
      + (t.id === 'home' ? '<b style="font-size:12px">At home</b>'
        : `<div style="display:flex;gap:6px"><input data-boat-name="${esc(t.id)}" value="${esc(t.name)}" style="flex:1;font-size:12px">`
          + `<button type="button" class="small ghost" data-boat-drop="${esc(t.id)}" title="Its baits go home">Remove tray</button></div>`)
      + `<div data-boat-scroll="${esc(t.id)}" style="max-height:18em;overflow-y:auto;margin-top:4px">${trayList(t, boat.trays)}</div></div>`).join('')
    + `<button type="button" class="small" data-boat-add="1" style="margin-top:8px">Add a tray</button></details>`;
  body.querySelectorAll('[data-boat-scroll]').forEach((el) => {
    const v = scrolls[el.getAttribute('data-boat-scroll')];
    if (v) el.scrollTop = v;
  });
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
    if (t.value === KEEP_EMPTY_VALUE) rods[id] = { lure: '', color: '', empty: ROD_KEEP_EMPTY };
    else if (t.value) rods[id] = { lure: t.value, color: '' };
    else delete rods[id];
    boat = { ...boat, rods };
    await save(t.value === KEEP_EMPTY_VALUE ? `${id}: empty, and no plan puts anything on it.`
      : t.value ? `${id}: ${t.value}. Pick its colour.` : `${id}: empty, free to rig.`);
  } else if (t.matches('[data-boat-colour]')) {
    const id = t.getAttribute('data-boat-colour');
    const rods = { ...(boat.rods || {}) };
    if (rods[id]) rods[id] = { ...rods[id], color: t.value };
    boat = { ...boat, rods };
    await save(`${id}: ${rods[id] ? `${rods[id].lure}${t.value ? `, ${t.value}` : ''}` : ''}`);
  } else if (t.matches('[data-boat-planfrom]')) {
    boat = { ...boat, planFrom: t.value === 'date' ? undefined : t.value };
    if (!boat.planFrom) delete boat.planFrom;
    await save(t.value === 'every' ? 'Every plan reads every tray.' : t.value === 'ticked'
      ? 'Every plan reads only the trays ticked.' : 'Plans go by the date.');
  } else if (t.matches('[data-boat-move]')) {
    boat = moveBait(boat, t.getAttribute('data-boat-move'), t.value);
    await save('Moved.');
  } else if (t.matches('[data-boat-colour-move]')) {
    const id = t.getAttribute('data-boat-colour-move');
    const name = t.getAttribute('data-boat-colour-name');
    boat = moveColour(boat, id, name, t.value);
    const where = t.value === 'home' ? 'At home' : ((boat.trays.find((x) => x.id === t.value) || {}).name || t.value);
    await save(`${name}: ${where}.`);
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
    const colours = {};
    for (const [lid, m] of Object.entries(boat.colours || {})) {
      colours[lid] = Object.fromEntries(Object.entries(m || {}).map(([n, to]) => [n, to === id ? 'home' : to]));
    }
    boat = { ...boat, trays: boat.trays.filter((x) => x.id !== id), aboard: (boat.aboard || []).filter((x) => x !== id),
             home: [...(boat.home || []), ...(tray.items || [])], colours };
    // A colour sent home that now sits with its bait at home is no exception any more.
    boat = reconcileBoat(boat, LURES).boat;
    for (const [lid, m] of Object.entries(boat.colours || {})) {
      for (const [n, to] of Object.entries(m || {})) if (to === placeOf(boat, lid)) boat = moveColour(boat, lid, n, to);
    }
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
  // A colour list stays open across redraws (a <details> toggle does not bubble, so listen on the way down).
  body.addEventListener('toggle', (e) => {
    const k = e.target && e.target.getAttribute && e.target.getAttribute('data-boat-colours');
    if (!k) return;
    if (e.target.open) openColours.add(k); else openColours.delete(k);
  }, true);
  const open = async () => {
    boat = (await loadBoat()) || newBoat(LURES);
    draw();
  };
  card.addEventListener('toggle', () => { if (card.open) open(); });
  // The heading's summary, before he opens it.
  const b = await loadBoat();
  if (b) { boat = b; draw(); }
}
