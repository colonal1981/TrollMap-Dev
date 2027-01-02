/**
 * as-rigged.js -- a bait as the depth maths reads it, with what pulls it on the line (2026-12-30).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 12/30 on Moultrie, of the dock's fish lines: "Not sure this is easy enough to read". They also had his bucktail
 * at 16-20 ft on 117 ft, the bait bare, when the plan had it on the spreader with the 1oz weight at 25-29. The depth
 * ladder (plan-assemble.js) already rigged a bait for its depth; this is that rule, one copy, read by the ladder and by
 * the dock (live-fish.js).
 *
 * Behind his diver the diver sets the depth (withDiver()), with the head the plan fitted when it fitted one. Else a bait
 * whose depth is the line gets its head (the one given, else castHeadOz() for a paddle tail with no weight of its own)
 * and the weight ahead of it: the one given (an inline weight, or the spreader's on its short arm), else the trolling
 * weight he keeps rigged when the bait fishes only behind one. A rated crankbait is its box's depth, whatever is said.
 */
import { DIVER, withDiver, RIGGED_TROLLING_WEIGHT_OZ } from '../data/tackle-inventory.js';
import { LURE_KNOWLEDGE, requiresInlineWeight } from '../data/lure-knowledge.js';
import { castHeadOz } from './cast-head.js';
import { diveChartOf, hasSnapChart } from '../data/dive-charts.js';

export function asRigged(lure, { diver = false, jigheadOz = null, inlineWeightOz = null, snapWeightOz = null } = {}) {
  if (!lure) return lure;
  if (diver && DIVER) return jigheadOz != null ? { ...withDiver(lure), weightOz: jigheadOz } : withDiver(lure);
  // On his 2 oz snap weight (1/1/27): a crank with a 50 Plus 2 chart (dive-charts.js).
  if (Number(snapWeightOz) > 0 && hasSnapChart(diveChartOf(lure))) return { ...lure, snapWeightOz: Number(snapWeightOz) };
  const k = LURE_KNOWLEDGE[lure.type];
  if (!k || k.depthMode !== 'lead') return lure;
  let rigged = lure;
  const head = jigheadOz != null ? jigheadOz
    : (k.jigheadOzByLengthIn && lure.weightOz == null ? castHeadOz(lure.name) : null);
  if (head != null) rigged = { ...rigged, weightOz: head };
  const inline = inlineWeightOz != null ? inlineWeightOz
    : (requiresInlineWeight(lure.type) && !(Number(lure.inlineWeightOz) > 0) ? RIGGED_TROLLING_WEIGHT_OZ : null);
  if (inline != null) rigged = { ...rigged, inlineWeightOz: inline };
  return rigged;
}
