/**
 * my-depths.js -- "My depths" on the map: the bottom under the boat on every trip, from his own sonar.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Next step 5 of the sonar uses, 12/18-12/19 ("start wherever you like... i think all of those sound very useful",
 * then "Just keep going"). The PC reads each trip (Scripts/trip_reader.py) and sends the bottom as one middle reading a
 * 10 m square inside the trip's summary; this draws them, a dot a square, light for shallow and dark for deep, the
 * newest trip on top. A tap says the depth, the day and how many readings made it. As the sounder read it on the day:
 * the lake's level that day is in the number (trip-summary.js).
 */
import { state } from '../core/state.js';
import { registerLayer, wireButton, isVisible, replaceLayer } from '../core/layer-registry.js';
import { loadTrips } from './trip-sonar.js';
import { myDepthPoints, depthColor, shortDay } from '../utils/trip-summary.js';

let _n = 0;
let _bounds = null;

async function buildMyDepths() {
  const pts = myDepthPoints(await loadTrips());
  _n = pts.length;
  if (!pts.length) return null;
  // ONE CANVAS FOR ALL OF THEM: a season is tens of thousands of squares, which SVG markers would crawl over.
  const renderer = L.canvas({ padding: 0.3 });
  const group = L.layerGroup();
  let s = 90, w = 180, n = -90, e = -180;
  for (const p of pts) {
    const m = L.circleMarker([p.lat, p.lon], {
      renderer, radius: 4, stroke: false, fillColor: depthColor(p.ft), fillOpacity: 0.9,
    });
    m.bindPopup(`<b>${p.ft.toFixed(1)} ft</b> on ${shortDay(p.day)}<br>`
      + `<span style="font-size:11px">${p.n} sounder reading${p.n === 1 ? '' : 's'} in this 10 m square, at that day's `
      + `water level</span>`);
    group.addLayer(m);
    s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon);
  }
  _bounds = [[s, w], [n, e]];
  return group;
}

registerLayer({
  id: 'mydepths',
  button: 'btnShowMyDepths',
  rebuild: true,
  enabled: () => !!state.MAP_OK,
  activeBg: 'var(--accent2)',
  activeColor: '#062d00',
  label: (on) => (on ? `\u{1F50A} Hide (${_n.toLocaleString('en-US')})` : '\u{1F50A} My depths'),
  emptyMessage: 'No trips with depths yet: they come from the PC after a trip',
  build: buildMyDepths,
  // Framed on what is drawn only when nothing of it is in view already, so a look at one lake stays on that lake.
  onShow: () => {
    if (!_bounds || !state.MAP) return;
    const inView = state.MAP.getBounds && state.MAP.getBounds().intersects(_bounds);
    if (!inView) state.MAP.fitBounds(_bounds, { padding: [40, 40] });
  },
});

// A pull that brings a new trip redraws the dots if they are showing.
if (typeof window !== 'undefined') {
  window.addEventListener('trollmap:data-synced', () => {
    if (isVisible('mydepths')) buildMyDepths().then((g) => g && replaceLayer('mydepths', g)).catch(() => {});
  });
}

wireButton('mydepths');
