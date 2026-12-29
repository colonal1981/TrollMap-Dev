// A report's depth counts for the fish its own sentence names (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// APP_CHANGE_REQUESTS 147, the part left on 12/22: a 2019-01-09 Wateree report, "in 6-11 feet of water there is a very
// good shallow bite for catfish in creeks ... You also have a decent chance of picking up a nice striped bass on this
// pattern", put 6-11 ft into the striper water. The reader (Scripts/report_text.py depths()) now says which fish each
// depth is about (`about`); the plan counts a depth for a fish only when its sentence names that fish, or names none.
// Put to Ryan 12/29, his: "1 and 2 I am good with you doing".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trim, summarize, reportFish } from '../js/modules/reports-this-week.js';

const st = (species, depths) => ({ date: '2025-01-03', source: 'AHQ', species, text: 'x', depths });
const STRIPERS = reportFish(['Striped Bass']);

test('a depth about another fish does not count for this one; one about no fish counts for the report\'s', () => {
  const tw = { statements: [
    trim(st(['catfish', 'striped bass'], [{ ft: [6, 11], kind: 'water', about: ['catfish'] }])),
    trim(st(['striped bass'], [{ ft: [40, 45], kind: 'water', about: ['striped bass'] }])),
    trim(st(['striped bass'], [{ ft: [25], kind: 'water', about: [] }])),
  ] };
  const s = summarize(tw, STRIPERS);
  assert.equal(s.waterDepth.n, 2);
  assert.ok(s.waterDepth.lo >= 25, JSON.stringify(s.waterDepth));
  // the catfish depth still counts for catfish
  const c = summarize(tw, reportFish(['Blue Catfish']));
  assert.equal(c.waterDepth.n, 1);
  assert.equal(c.waterDepth.mid, 9);
});

test('a pack read before 12/29 (no `about`) counts as before', () => {
  const tw = { statements: [trim(st(['catfish', 'striped bass'], [{ ft: [6, 11], kind: 'water' }]))] };
  assert.equal(summarize(tw, STRIPERS).waterDepth.n, 1);
});
