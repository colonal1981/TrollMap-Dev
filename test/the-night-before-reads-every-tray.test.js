// The night before, the plan reads every tray.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-11-30, evening, once the trays could hold single colours: "hmmm do we want the plan to limit to only whats on the
// boat... if i plan the night before things not on the boat could be put onto the boat? just thinking out loud". Given
// three ways (by the trip's date; the boat first and home only when clearly better; a switch), he picked the date: "#1...
// i always plan the night before... very rarely same day and very rarely from my phone... usually from the computer".
//
// What these hold:
//   1. a plan for a later day reads every tray, one for today (or before) the trays ticked; the card can fix it;
//   2. every tray is not "At home": a bait or a colour he never brings stays off;
//   3. the plan keeps the trays as they stood only when one was left unticked;
//   4. the rigging list names the boxes to load, and what from each, in both drawings;
//   5. both planners pass the trip's date and keep the snapshot on the plan.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TACKLE_INVENTORY } from '../js/data/tackle-inventory.js';
import { newBoat, moveBait, moveColour, aboardInventory, planReads, everyTrayAboard, boatSnapshot, trayToLoad, localDay }
  from '../js/utils/on-the-boat.js';
import { traysToLoad, rodsAtLaunchHtml, rodsAtLaunchPanelHtml } from '../js/modules/rods-at-launch.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const CHATTER = '3/8oz Chatterbait';
const SW4 = 'Swimbait 4" – Jighead';
const HIT = 'Berkley Deep Hit Stick 12';

/** His trays as saved on 11/30: Other boxes unticked, the cast-only baits at home. */
function hisBoat() {
  let b = newBoat(TACKLE_INVENTORY);
  for (const id of ['cast_stickbait', 'cast_creature', 'crappie_tube']) b = moveBait(b, id, 'home');
  return { ...b, aboard: ['deep', 'striper', 'arig', 'plastics'] };
}

describe('the night before, the plan reads every tray', () => {
  it('goes by the trip date unless the card fixes it', () => {
    assert.equal(planReads({}, '2026-12-02', '2026-12-01'), 'every', 'the night before');
    assert.equal(planReads({}, '2026-12-01', '2026-12-01'), 'ticked', 'the same day');
    assert.equal(planReads({}, '2026-11-30', '2026-12-01'), 'ticked', 'a day gone by');
    assert.equal(planReads({}, '', '2026-12-01'), 'ticked', 'no date');
    assert.equal(planReads({ planFrom: 'ticked' }, '2026-12-02', '2026-12-01'), 'ticked');
    assert.equal(planReads({ planFrom: 'every' }, '2026-12-01', '2026-12-01'), 'every');
    assert.match(localDay(new Date(2026, 10, 30, 20, 30)), /^2026-11-30$/, 'his evening is still his day');
  });

  it('reads every tray but never what stays at home', () => {
    let boat = hisBoat();
    boat = moveColour(boat, 'swimbait_4_0in', 'Smallmouth Magic', 'home');
    const ticked = aboardInventory(TACKLE_INVENTORY, boat).map((l) => l.name);
    assert.ok(!ticked.includes(CHATTER), 'Other boxes unticked');
    const every = aboardInventory(TACKLE_INVENTORY, everyTrayAboard(boat));
    const names = every.map((l) => l.name);
    assert.ok(names.includes(CHATTER), 'the night before, Other boxes can be loaded');
    assert.ok(!every.some((l) => l.id === 'cast_stickbait'), 'At home is never brought');
    assert.ok(!every.find((l) => l.name === SW4).colors.some((c) => c.name === 'Smallmouth Magic'), 'nor a colour sent home');
  });

  it('keeps the trays as they stood only when one was left unticked', () => {
    const boat = hisBoat();
    const snap = boatSnapshot(boat);
    assert.deepEqual(snap.aboard, ['deep', 'striper', 'arig', 'plastics']);
    assert.equal(snap.trays.length, 6);   // his five and the second striper tray (12/25)
    assert.deepEqual(trayToLoad(snap, 'chatter_3eighth'), { id: 'other', name: 'Other boxes' });
    assert.equal(trayToLoad(snap, 'cb_hitstick_12'), null, 'already on the boat');
    assert.equal(trayToLoad(snap, 'cast_stickbait'), null, 'at home');
    assert.equal(boatSnapshot({ ...boat, aboard: boat.trays.map((t) => t.id) }), null, 'every tray ticked: nothing to load');
  });

  it('names the boxes to load and what from each, in the report and on the tab', () => {
    let boat = hisBoat();
    boat = moveColour(boat, 'swimbait_4_0in', 'Pinfish', 'other');
    const snap = boatSnapshot(boat);
    const loadout = new Map([
      ['R1', { id: 'R1', lure: HIT, color: 'Black Gold' }],
      ['R4', { id: 'R4', lure: CHATTER, color: '', tryInstead: [{ lure: SW4, color: 'Pinfish' }, { lure: SW4, color: 'Live Sardine' }] }],
    ]);
    const rods = [{ id: 'R1', status: 'fishes' }, { id: 'R4', status: 'fishes' }];
    assert.deepEqual(traysToLoad(rods, loadout, snap), [{ tray: 'Other boxes', items: [
      { lure: CHATTER, color: '', uses: ['R4'] },
      { lure: SW4, color: 'Pinfish', uses: ['R4 if not producing'] },
    ] }]);
    assert.deepEqual(traysToLoad(rods, loadout, null), [], 'a plan for today keeps no snapshot');
    const p = { plan: { loadout: { rods: [...loadout.values()] }, onBoat: snap }, timeline: [
      { type: 'troll', key: 'L1', estStartTime: '07:00', rods: [{ rod: 'R1', side: 'Port', lure: HIT }, { rod: 'R4', side: 'Stbd', lure: CHATTER }] },
    ] };
    const html = rodsAtLaunchHtml(p, (x) => String(x));
    // One bait a line, not a box (12/28, his "it just needs to tell me what lure I need and I will add it to a box on the
    // boat already"); the tray it is kept in says where to find it.
    assert.match(html, /<h3>Baits To Bring<\/h3>/);
    assert.doesNotMatch(html, /Boxes To Load/);
    assert.match(html, /<tr><td><b>3\/8oz Chatterbait<\/b><\/td><td class="rp-small">R4<\/td><td class="rp-small">Other boxes<\/td><\/tr>/);
    assert.match(html, /<tr><td><b>Swimbait 4" – Jighead · Pinfish<\/b><\/td><td class="rp-small">R4 if not producing<\/td><td class="rp-small">Other boxes<\/td><\/tr>/);
    const panel = rodsAtLaunchPanelHtml(p, (x) => String(x));
    assert.match(panel, /Baits to bring<\/div>\s*<div[^>]*><b>3\/8oz Chatterbait<\/b> <span[^>]*>— R4 · in Other boxes<\/span>/);
    assert.doesNotMatch(panel, /Boxes to load/);
    const without = rodsAtLaunchHtml({ ...p, plan: { ...p.plan, onBoat: undefined } }, (x) => String(x));
    assert.doesNotMatch(without, /Baits To Bring/);
  });

  it('both planners pass the trip date and keep the trays on the plan; the card can fix it', () => {
    for (const f of ['js/modules/smart-plan-v2-wiring.js', 'js/modules/plan-water-ui.js']) {
      const src = read(f);
      assert.match(src, /boatForPlan\(TACKLE_INVENTORY\.filter\(\(l\) => l\.trollable \|\| l\.castable\), \{ date: (inp|T)\.dateStr \}\)/, f);
      assert.match(src, /if \(onBoat\.snapshot && r\.plan\) r\.plan\.onBoat = onBoat\.snapshot;/, f);
    }
    const ui = read('js/modules/on-the-boat-ui.js');
    assert.match(ui, /const use = reads === 'every' \? everyTrayAboard\(b\) : b;/);
    assert.match(ui, /data-boat-planfrom/);
  });
});

// Ryan, 2026-12-20: "the garage plastics bag doesn't really exist in a way that can be loaded onto the boat. this is the
// bag that the plastics in my garage are in", and "that bag has literally everything that is not in a tray or not already
// on the boat in some way". A soft plastic is packed by its bag ("Soft plastics to pack"), never loaded by the box.
describe('the garage plastics bag is never a box to load', () => {
  it('leaves a soft plastic with its bag off the boxes, and keeps it on the packing list', () => {
    let boat = hisBoat();
    boat = { ...boat, trays: [...boat.trays, { id: 'garage', name: 'Garage plastics bag', items: [] }] };
    boat = moveBait(boat, 'swimbait_4in', 'garage');           // Swimbait 4.6", all of it in the garage bag (11/30)
    const snap = boatSnapshot(boat);
    assert.deepEqual(trayToLoad(snap, 'swimbait_4in', 'Green Pumpkin D'), { id: 'garage', name: 'Garage plastics bag' });
    const middle = { lure: 'Swimbait 4.6" – Jighead', color: 'Green Pumpkin D', bag: 'Missile Baits Bomb Shad 4.5"' };
    const loadout = new Map([
      ['R5', { id: 'R5', lure: 'A-Rig – five 1/2oz heads (~4.1oz)', color: '',
        trailers: { outside: { lure: SW4, color: 'Live Threadfin Shad', bag: 'BioBait Shadow Swimmer 4"' }, middle } }],
      ['R4', { id: 'R4', lure: CHATTER, color: '' }],
    ]);
    const rods = [{ id: 'R5', status: 'fishes' }, { id: 'R4', status: 'fishes' }];
    const load = traysToLoad(rods, loadout, snap);
    assert.deepEqual(load.map((g) => g.tray), ['Other boxes'], 'the chatterbait still comes out of Other boxes');
    assert.ok(!JSON.stringify(load).includes('Garage plastics bag'));
    const p = { plan: { loadout: { rods: [...loadout.values()] }, onBoat: snap }, timeline: [
      { type: 'troll', key: 'L1', estStartTime: '07:00', rods: [{ rod: 'R5', side: 'Port', lure: 'A-Rig – five 1/2oz heads (~4.1oz)' }, { rod: 'R4', side: 'Stbd', lure: CHATTER }] },
    ] };
    const html = rodsAtLaunchHtml(p, (x) => String(x));
    assert.doesNotMatch(html, /Garage plastics bag/);
    assert.match(html, /Missile Baits Bomb Shad 4\.5"<\/b><\/td><td>Green Pumpkin D<\/td>/, 'the pack to grab from the garage');
  });
});
