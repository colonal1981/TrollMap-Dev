/**
 * Leaflet map initialization + base-layer switching + waypoint/track
 * rendering. The single largest non-data module in the app — pulled
 * out of the monolithic <script> with the rest of initMap's helpers
 * so that other modules can `import { initMap, renderAll, fitMap }`.
 *
 * Cross-module calls (renderEditTables, renderPlanStats,
 * refreshChartOverlayTransforms, persistWorkingData)
 * are looked up on `window` so this module can be loaded before those
 * modules are wired up.
 *
 * Persisted state:
 *   The current working data (waypoints + tracks) is autosaved to
 *   IndexedDB `settings.working_gpx_data` whenever renderAll() runs,
 *   and restored on next page load. The FILENAME is restored too so
 *   the toolbar label shows "Restored autosave — N wpts, M tracks"
 *   until the user loads another file.
 */

import { state } from './state.js';
import { esc } from '../utils/escape.js';
import { get as dbGet, put as dbPut, isReady as dbIsReady } from '../utils/db.js';
import { callGlobal } from '../utils/call-global.js';
import { optionBadge } from '../modules/plan-tracks.js';

// Tile-layer presets. Esri World Imagery for satellite, OSM for street.
// Both with attribution per the providers' terms.
const TILES = {
  sat: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attr: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  },
  street: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '&copy; OpenStreetMap contributors',
  },
  satLabels: {
    // Transparent reference labels overlaid on satellite tiles.
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attr: '',
  },
};

// Mutable map-init-local state. Not shared across modules.
let RESTORING_WORKING_DATA = false;
let FILENAME = 'Untitled';

/**
 * Initialize the Leaflet map, base layers, click handlers, and live UI
 * indicators (zoom pill, storage estimate).
 *
 * Safe to call only once per page load; calling twice will leak listeners.
 */
export function initMap() {
  if (typeof L === 'undefined') {
    const cr = document.getElementById('coordReadout2');
    if (cr) cr.textContent = '⚠ Leaflet offline.';
    return;
  }

  state.MAP = L.map('map', { center: [33.92, -80.34], zoom: 8, zoomControl: false });
  window.MAP = state.MAP;  // exposed for legacy cross-script integrations
  L.control.zoom({ position: 'bottomright' }).addTo(state.MAP);
  setBase('sat');

  state.LAYER = L.layerGroup().addTo(state.MAP);
  state.MAP_OK = true;

  state.MAP.on('click', onMapClick);
  state.MAP.on('mousemove', (e) => {
    const el = document.getElementById('coordReadout2');
    if (el) el.textContent = `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`;
  });

  // Leaflet rewrites raster image CSS transforms during zoom/pan; re-apply
  // chart overlay rotation so committed overlays don't visually drift.
  state.MAP.on('zoom zoomend moveend viewreset resize', () => {
    callGlobal('refreshChartOverlayTransforms');
  });

  wireZoomIndicator();
  wireStorageIndicator();
}

/** Update the "z 12.4" pill in the toolbar. */
function wireZoomIndicator() {
  const zoomIndicator = document.getElementById('zoomIndicator');
  if (!zoomIndicator) return;

  const update = () => {
    if (!state.MAP) return;
    const z = state.MAP.getZoom();
    zoomIndicator.textContent = `z ${z.toFixed(1)}`;
    zoomIndicator.title = `Map zoom ${z.toFixed(2)} — i-Boating contour capture will use this zoom`;
  };
  state.MAP.on('zoom zoomend', update);
  update();
}

/** Update the "storage 47 MB free" pill in the toolbar. */
function wireStorageIndicator() {
  const storageIndicator = document.getElementById('storageIndicator');
  if (!storageIndicator) return;

  const fmtMB = (b) => b >= 1048576 ? `${(b / 1048576).toFixed(0)} MB` : `${(b / 1024).toFixed(0)} KB`;

  async function refresh() {
    if (!navigator.storage?.estimate) return;
    try {
      const est = await navigator.storage.estimate();
      const quota = est.quota || 0;
      const usage = est.usage || 0;
      const avail = Math.max(0, quota - usage);
      const persistent = await navigator.storage.persisted?.().catch(() => false);
      storageIndicator.textContent = `storage ${fmtMB(avail)} free`;
      storageIndicator.style.color = avail < 50 * 1048576 ? 'var(--warn)' : 'var(--accent2)';
      storageIndicator.title =
        `Total quota: ${fmtMB(quota)} · Used: ${fmtMB(usage)} · Free: ${fmtMB(avail)}` +
        (persistent ? ' · Persistent: yes' : ' · Persistent: NO (click to request)');
    } catch (_) {
      // Audited 2026-08-04 -- this IS the report. navigator.storage.estimate() is absent or
      // blocked on plenty of browsers, and the indicator says "storage n/a" on screen, which
      // is more use to the person holding the phone than a console line they will never see.
      storageIndicator.textContent = 'storage n/a';
      storageIndicator.style.color = 'var(--muted)';
    }
  }

  storageIndicator.addEventListener('click', async () => {
    const est = await navigator.storage.estimate().catch(() => ({}));
    const quota = est.quota || 0;
    const usage = est.usage || 0;
    const avail = Math.max(0, quota - usage);
    const persistent = await navigator.storage.persisted?.().catch(() => false);
    const lines = [
      `Quota:   ${fmtMB(quota)}`,
      `Used:    ${fmtMB(usage)}`,
      `Free:    ${fmtMB(avail)}`,
      `Persistent: ${persistent ? 'yes' : 'no'}`,
    ];
    if (!persistent && navigator.storage.persist) {
      const ok = await navigator.storage.persist();
      lines.push(`Request persistent storage: ${ok ? 'GRANTED' : 'declined / already requested'}`);
      refresh();
    }
    alert(lines.join('\n'));
  });

  refresh();
  setInterval(refresh, 15000);
}

/**
 * Switch the base tile layer. `kind` is 'sat' or 'street'.
 * When 'sat' is selected, a transparent labels overlay is added on top.
 */
export function setBase(kind) {
  if (!state.MAP) return;
  if (state.BASE) state.MAP.removeLayer(state.BASE);
  if (state.BASE_LABELS) state.MAP.removeLayer(state.BASE_LABELS);

  const t = TILES[kind] || TILES.sat;
  state.BASE = L.tileLayer(t.url, {
    attribution: t.attr,
    maxZoom: 22,
  }).addTo(state.MAP);
  state.BASE.setZIndex(0);

  if (kind === 'sat') {
    state.BASE_LABELS = L.tileLayer(TILES.satLabels.url, {
      attribution: TILES.satLabels.attr,
      maxZoom: 22,
      pane: 'overlayPane',
    }).addTo(state.MAP);
    state.BASE_LABELS.setZIndex(1);
  }
}

/** Read the current edit-mode dropdown value. */
export function editMode() {
  return document.getElementById('editMode')?.value;
}

/**
 * Handle a click anywhere on the map: in "add" mode, prompt for a name and add a waypoint.
 * (A coordinate pick for the troll generator, and a chart georef click, were handled here first
 * until 2026-09-25, when nothing could start either any more.)
 */
export function onMapClick(e) {
  const mode = editMode();
  if (mode === 'add') {
    const name = prompt('Waypoint name:', suggestName());
    if (name === null) return;
    state.DATA.waypoints.push({ lat: e.latlng.lat, lon: e.latlng.lng, name: name || 'WPT', sym: 'Waypoint' });
    renderAll();
  }
}

/** Show or hide the georef banner (the orange strip across the map). */
export function setBanner(s) {
  const b = document.getElementById('georefBanner');
  if (!b) return;
  if (s) { b.style.display = 'block'; b.textContent = s; }
  else { b.style.display = 'none'; }
}

/** Auto-name like "WPT1", "WPT2", … based on the current count. */
export function suggestName() {
  return `WPT${state.DATA.waypoints.length + 1}`;
}

/**
 * Render every track and waypoint onto the map. Tracks get a black
 * halo + magenta core. Waypoints get a white halo + colored dot,
 * draggable in "move" mode and click-to-delete in "delete" mode.
 */
export function renderMap() {
  if (!state.MAP_OK) return;
  // A LOOP BEING LAID ON THE MAP (loop-on-map.js) ENDS when anything else draws it -- the plan it
  // builds, a saved plan opened -- and puts this layer back, so two days are never drawn at once.
  if (typeof window.endLoopPreview === 'function') window.endLoopPreview();
  state.LAYER.clearLayers();
  const bounds = [];

  // Phase-aware track colors for Smart Plan routes
  const PHASE_COLORS = {
    1: '#00e5ff',  // Phase 1 Dawn — cyan
    2: '#ffb300',  // Phase 2 Transition — amber
    3: '#ff4081',  // Phase 3 Deep — pink/magenta
  };
  // COLOUR IS A PROPERTY OF THE LEG, NOT OF ITS NAME.
  //
  // Ryan, 2026-08-09, looking at a v2 plan on the map: "the 2 routes and the transits need to be
  // in different colors... i can't tell what is what." He could not, and the reason is below:
  // this function decides by matching the track NAME against v1's phase names, and every v2
  // track is called `L1 · 22.4 ft`, `T2 · transit` or `T3 · home`. None of them match, so all of
  // them fell through to the default magenta -- trolling legs, deadheads and the run home drawn
  // identically on top of each other.
  //
  // plan-tracks.js now puts `color` and `dashed` on every track it writes, off the same palette
  // the timeline cards use, so a line on the water is the colour of its card. This stays for
  // tracks that carry no colour: v1's phase routes and anything the user loaded from a GPX.
  function getTrackColor(trackName) {
    if (!trackName) return '#ff00e6';
    const n = String(trackName);
    if (/Phase\s*1|Dawn/i.test(n))       return PHASE_COLORS[1];
    if (/Phase\s*2|Transition/i.test(n)) return PHASE_COLORS[2];
    if (/Phase\s*3|Deep/i.test(n))       return PHASE_COLORS[3];
    return '#ff00e6'; // default magenta for non-smart-plan tracks
  }

  for (const t of state.DATA.tracks) {
    if (t.pts.length > 1) {
      const isConnector = t.connector || /^Connector:|^Retrace Return:/i.test(t.name || '');
      const color = t.color || getTrackColor(t.name);
      if (isConnector) {
        // Connectors: thin dashed line, dimmed
        L.polyline(t.pts, { color, weight: 1.5, opacity: 0.4, dashArray: '6,8' }).addTo(state.LAYER);
      } else if (t.option) {
        // ANOTHER OPTION OF THE DAY (plan-tracks.js optionTracks()): its kind's colour, dotted where it
        // is water like his fish's rather than water they came from, and its number on it.
        L.polyline(t.pts, { color: '#000', weight: 5, opacity: 0.45 }).addTo(state.LAYER);
        L.polyline(t.pts, { color, weight: 2.5, opacity: 0.95, ...(t.like ? { dashArray: '3,6' } : {}) }).addTo(state.LAYER);
        L.marker(t.pts[Math.floor(t.pts.length / 4)], { interactive: false, keyboard: false,
          icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11],
            html: optionBadge(t.option, color) }) }).addTo(state.LAYER);
      } else if (t.loopHome) {
        // A loop's way home. It is fishing, so it keeps the fishing halo and weight; dashed so the
        // way out and the way home of one loop -- the same colour, home a shade darker -- read apart.
        L.polyline(t.pts, { color: '#000', weight: 6, opacity: 0.55 }).addTo(state.LAYER);
        L.polyline(t.pts, { color, weight: 2.5, opacity: 1, dashArray: '12,6' }).addTo(state.LAYER);
      } else if (t.dashed) {
        // A transit is not fishing. Dashed says that at a glance from across the screen, before
        // the colour has to be read -- and the run home carries its own colour on top of it.
        L.polyline(t.pts, { color: '#000', weight: 5, opacity: 0.4 }).addTo(state.LAYER);
        L.polyline(t.pts, { color, weight: 2.5, opacity: 0.95, dashArray: '10,7' }).addTo(state.LAYER);
      } else {
        // Fishing tracks: full weight with black halo
        L.polyline(t.pts, { color: '#000', weight: 6, opacity: 0.55 }).addTo(state.LAYER);
        L.polyline(t.pts, { color, weight: 2.5, opacity: 1 }).addTo(state.LAYER);
      }
      // Phase label at midpoint — only on fishing tracks, not connectors
      if (!isConnector && /Phase/i.test(t.name || '')) {
        const mid = t.pts[Math.floor(t.pts.length / 2)];
        if (mid) {
          const label = (t.name || '').match(/Phase\s*(\d+)/i)?.[0] || '';
          L.marker(mid, {
            icon: L.divIcon({
              className: '',
              html: `<div style="background:${color};color:#000;font-size:10px;font-weight:700;padding:2px 5px;border-radius:3px;white-space:nowrap;opacity:0.9">${label}</div>`,
              iconAnchor: [20, 10],
            })
          }).addTo(state.LAYER);
        }
      }
      t.pts.forEach((p) => bounds.push(p));
    }
  }

  // A WAYPOINT MOVES ONLY IN "Move" (12/5). It was draggable in View, the default, so a pan that started on one moved
  // it. Ryan on Wateree: "When I am dragging on the map trying to zoom and get to where I am the waypoints are being drug
  // around on the map... Will that cause issues". In View a drag is always the map.
  const draggable = (editMode() === 'move');
  state.DATA.waypoints.forEach((w, i) => {
    const isStart = /T1$/i.test(w.name) || /P1$/i.test(w.name);
    const fill = isStart ? '#ff1744' : '#ffffff';
    const circ = L.circleMarker([w.lat, w.lon], {
      radius: isStart ? 7 : 5,
      color: '#000', weight: 2.5,
      fillColor: fill, fillOpacity: 1,
    });
    const halo = L.circleMarker([w.lat, w.lon], {
      radius: isStart ? 9 : 7,
      color: '#fff', weight: 2, fill: false, opacity: 0.9,
    });

    halo.addTo(state.LAYER);
    circ.bindTooltip(w.name || '(unnamed)', { direction: 'top', offset: [0, -4] });
    circ.bindPopup(`
      <div style="font-family:system-ui,sans-serif;font-size:13px;min-width:180px">
        <b style="font-size:15px;color:#0d4f8b">${esc(w.name || '(unnamed)')}</b><br>
        <span style="font-family:monospace;font-size:11px;color:#555">${w.lat.toFixed(5)}, ${w.lon.toFixed(5)}</span><br>
        <span style="font-size:12px;color:#0e7c7b">${esc(w.sym || 'Waypoint')}</span>
      </div>`);
    circ.addTo(state.LAYER);

    if (editMode() === 'delete') {
      circ.on('click', () => {
        if (confirm(`Delete "${w.name}"?`)) {
          state.DATA.waypoints.splice(i, 1);
          renderAll();
        }
      });
    }

    if (draggable) {
      const m = L.marker([w.lat, w.lon], { draggable: true, opacity: 0 }).addTo(state.LAYER);
      m.on('drag', (ev) => {
        circ.setLatLng(ev.latlng);
        halo.setLatLng(ev.latlng);
      });
      m.on('dragend', (ev) => {
        const ll = ev.target.getLatLng();
        state.DATA.waypoints[i].lat = ll.lat;
        state.DATA.waypoints[i].lon = ll.lng;
        callGlobal('renderEditTables');
        callGlobal('renderPlanStats');
      });
    }
    bounds.push([w.lat, w.lon]);
  });

  if (bounds.length) state.MAP._lastBounds = bounds;
}

/** Render map + edit table + plan stats, then autosave. */
export function renderAll() {
  renderMap();
  callGlobal('renderEditTables');
  callGlobal('renderPlanStats');
  persistWorkingData();
}

/** Fit the map to the most recently rendered bounds. */
export function fitMap() {
  if (state.MAP_OK && state.MAP?._lastBounds?.length) {
    state.MAP.fitBounds(state.MAP._lastBounds, { padding: [30, 30] });
  }
}

// ── Working-data autosave / restore ─────────────────────────────────────

/**
 * Save the current waypoints + tracks + filename to IndexedDB so they
 * survive a page refresh. Skips during restore to avoid clobbering.
 */
export async function persistWorkingData() {
  if (RESTORING_WORKING_DATA) return;
  if (!dbIsReady()) return;
  try {
    await dbPut('settings', {
      key: 'working_gpx_data',
      filename: FILENAME,
      data: JSON.parse(JSON.stringify(state.DATA)),
      savedAt: new Date().toISOString(),
    });
    const fl = document.getElementById('fileLabel');
    if (fl) fl.title = 'Autosaved ' + new Date().toLocaleTimeString();
  } catch (e) {
    console.warn('Working GPX autosave failed', e);
  }
}

/**
 * Restore the autosaved working data on page load. Only fires if
 * the in-memory data is empty (so a freshly loaded GPX file isn't
 * overwritten by an older autosave).
 */
export async function restoreWorkingData() {
  if (!dbIsReady()) return;
  try {
    const rec = await dbGet('settings', 'working_gpx_data');
    if (!rec || !rec.data) return;
    if ((state.DATA.waypoints?.length) || (state.DATA.tracks?.length)) return;

    RESTORING_WORKING_DATA = true;
    state.DATA = rec.data;   // replace the empty working data
    FILENAME = rec.filename || 'autosaved_working_data.gpx';
    const fl = document.getElementById('fileLabel');
    if (fl) {
      fl.textContent = `Restored autosave — ${state.DATA.waypoints.length} wpts, ${state.DATA.tracks.length} tracks`;
    }
    renderMap();
    callGlobal('renderEditTables');
    callGlobal('renderPlanStats');
    RESTORING_WORKING_DATA = false;
  } catch (e) {
    console.warn('Working GPX restore failed', e);
    RESTORING_WORKING_DATA = false;
  }
}

/** Currently-loaded file name (set by the file loader). */
export function setFilename(name) { FILENAME = name || 'Untitled'; }
export function getFilename() { return FILENAME; }
