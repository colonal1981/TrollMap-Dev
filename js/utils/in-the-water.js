/**
 * in-the-water.js -- which rods are in the water, and how much line he thinks is out on each (12/31).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/31, the night before a Wateree day he meant to start on the crankbaits still tied on: "Something to think
 * about is a way to set what's tied on and in the water". Not on the steering panel (his "Steering panel is pretty
 * busy"), but on the "Tied on now" list: "That might work... And I could change out lures on that panel...". Asked
 * whether to also set the line out, "Should I also have a way to set how much line i think is out? Would that help
 * anything"; shown both sketches, "I'm good with both sketches".
 *
 * So a rod on the list carries `inWater` and `lineFt`, and the record `waterDay`, the device's day they were set. What
 * is ticked counts only that day: another day starts again from the plan's rods, as before, with nothing to untick.
 * The line out is in colours of his colour line (about 10 m a colour, 12/29-30), half a colour at a time: his line out
 * is his guess, and this is where he says it.
 *
 * What reads it: the fish readout on the steering panel (live-fish.js, through autopilot-panel.js rodsNow()), a day-log
 * line each time it changes (so the trip review knows what was in the water when), and the catch log (these baits
 * first). Pure but for `NOW`, the last record the card saved or loaded.
 */
import { lureByName } from '../data/tackle-inventory.js';
import { rodsSaid, rodForPlan, localDay } from './on-the-boat.js';

export const COLOUR_M = 10;                               // his colour line, about 10 m a colour
export const COLOUR_FT = COLOUR_M / 0.3048;
export const MOST_COLOURS = 6;                             // mine: the longest choice on the list (about 197 ft)

/**
 * The line-out choices: 1 colour to MOST_COLOURS, whole colours only, {colours, ft}. Half colours went 1/2/27, his 12/31: "no
 * half of a color is difficult to judge... can we just use full colors to get close?"
 */
export const LINE_CHOICES = Object.freeze(Array.from({ length: MOST_COLOURS }, (_, i) => i + 1)
  .map((c) => Object.freeze({ colours: c, ft: Math.round(c * COLOUR_FT) })));

const half = (c) => (Math.abs(c - Math.round(c)) < 1e-9 ? String(Math.round(c)) : `${Math.floor(c) || ''}\u00bd`);

/**
 * "4 colours (131 ft)"; a half colour set before 1/2/27, "2\u00bd colours (82 ft)", "\u00bd colour (16 ft)"; any other length in
 * feet.
 */
export function colourSay(ft) {
  const v = Number(ft);
  if (!(v > 0)) return '';
  const c = Math.round((v / COLOUR_FT) * 2) / 2;
  if (!(c > 0) || Math.round(c * COLOUR_FT) !== Math.round(v)) return `${Math.round(v)} ft`;
  return `${half(c)} colour${c === 1 || c === 0.5 ? '' : 's'} (${Math.round(v)} ft)`;
}

/** Whether rod `id` is in the water today by his word. */
export function inWaterToday(boat, id, today = localDay()) {
  const r = boat && boat.rods && boat.rods[id];
  return !!(boat && boat.waterDay === today && r && r.inWater && String(r.lure || '').trim());
}

/**
 * The rods in the water today, as live-fish.js reads a rod: {id, lure, color, leadFt, diver?, spreader?,
 * inlineWeightOz?, carrier?, trailers?, from: 'water'}, the bait behind his diver, spreader or weight as the lure
 * (rodForPlan()). [] when he has ticked nothing today. A rig with nothing behind it yet is left out: no bait to set.
 */
export function waterRods(boat, rig = {}, today = localDay()) {
  if (!boat || boat.waterDay !== today) return [];
  return rodsSaid(boat).filter((r) => inWaterToday(boat, r.id, today)).map((r) => {
    const p = rodForPlan(r, rig[r.id]);
    const ft = Number(boat.rods[r.id].lineFt);
    return { ...p, leadFt: ft > 0 ? Math.round(ft) : null, from: 'water' };
  }).filter((r) => r.lure);
}

/** The day log's line: "RODS in the water: R1 Freedom Tackle Ultra Diver Shad 80, chartreuse/white, on 4 colours (131 ft); ...". */
export function waterLine(rods) {
  if (!rods || !rods.length) return 'RODS in the water: none said (the plan\u2019s rods)';
  return 'RODS in the water: ' + rods.map((r) => {
    const t = r.trailers || {};
    const tr = [t.outside && `outside ${t.outside.lure}${t.outside.color ? `, ${t.outside.color}` : ''}`,
                t.middle && `middle ${t.middle.lure}${t.middle.color ? `, ${t.middle.color}` : ''}`].filter(Boolean);
    return `${r.id} ${r.lure}${r.color ? `, ${r.color}` : ''}${r.carrier ? ` behind the ${r.carrier}` : ''}`
      + (tr.length ? ` (${tr.join('; ')})` : '') + (r.leadFt ? `, on ${colourSay(r.leadFt)}` : ', line out not said');
  }).join('; ');
}

// ── the record as the card last saved or loaded it ───────────────────────────────────────────────────────────────────
let NOW = null;
export function setBoatForWater(boat) { NOW = boat || null; }
/** The rods in the water today from the last record the card saved or loaded; [] when none. */
export function rodsInWaterNow(today = localDay()) { return waterRods(NOW, {}, today); }
/** The baits in the water today, by name, for the catch log: the lures and an A-rig's trailers. */
export function baitsInWaterNow(today = localDay()) {
  const out = [];
  for (const r of rodsInWaterNow(today)) {
    if (r.lure && lureByName(r.lure)) out.push(r.lure);
  }
  return [...new Set(out)];
}
