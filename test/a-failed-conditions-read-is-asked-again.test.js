// A conditions read that failed is asked again, not given back.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// 2026-12-24. Ryan: "how do i "retry" the conditions tab? i switched ramps... it pulled from blacks, i switched back to short
// stay and it says unavailable". The strip keeps an answer five minutes and kept the failure too, so going back to the ramp,
// or clicking the line, showed it again without asking.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const el = () => ({ style: { setProperty() {} }, dataset: {}, innerHTML: '', textContent: '', value: '', on: {},
  addEventListener(k, f) { (this.on[k] ||= []).push(f); }, querySelectorAll: () => [], querySelector: () => null });
const els = { condStrip: el(), condLine: el(), condCaret: el(), condCard: el() };
globalThis.document = { readyState: 'complete', documentElement: el(), getElementById: (id) => els[id] || null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: el };
globalThis.window = globalThis;
globalThis.dispatchEvent ||= () => true;
const asked = [];
let down = true;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (!u.includes('/conditions/')) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  asked.push(u);
  if (down) throw new Error('down');
  return { ok: true, status: 200, json: async () => ({ slug: 'lake_moultrie', water: null }) };
};
const { showConditionsFor } = await import('../js/modules/conditions-strip.js');
const REC = { slug: 'lake_moultrie', displayName: 'Lake Moultrie', lat: 33.3, lon: -80.05, state: '' };
const RAMP = { name: 'Short Stay', lat: 33.2545, lon: -79.9887 };

test('a failed read is not kept, and the line says how to ask again', async () => {
  const c = await showConditionsFor(REC, { ramp: RAMP });
  assert.ok(c.error);
  assert.match(els.condLine.innerHTML, /Conditions unavailable.*Click here to try again/);
  down = false;
  const again = await showConditionsFor(REC, { ramp: RAMP });
  assert.equal(asked.length, 2, 'asked a second time');
  assert.ok(!again.error, String(again.error));
  assert.doesNotMatch(els.condLine.innerHTML, /try again/);
  // one that answered is kept, as before
  await showConditionsFor(REC, { ramp: RAMP });
  assert.equal(asked.length, 2);
});
