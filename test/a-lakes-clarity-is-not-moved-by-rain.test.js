// On a lake the clarity is not moved by rain (12/29).
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, of the app's clarity against the satellite's: "Which is more accurate?", then, told the rain adjustment was the part
// that was wrong, "If it is wrong then yeah remove it". Against every state Secchi reading since 2019 at the stations the
// model reads, on the Clear / Stained / Muddy the plan picks colours from, the station's own average was right 79% on eleven
// lakes (4,670 readings) and the average with the rain term 59%; the rain in the three days before did not move the readings
// (claude/WHICH_CLARITY_IS_RIGHT_2026-12-29.md).
//
// What these hold: with three inches of rain in the forecast, a lake's every zone is its own normal and the payload says the
// rain was not counted; the coast, which nothing measured against the rain, still moves with it; the prompt and the card say
// a lake's clarity is the state's baseline with rain not counted.

import { describe, it } from './expect-shim.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const DAY = '2026-12-29';
const days = ['2026-12-26', '2026-12-27', '2026-12-28', DAY, '2026-12-30', '2026-12-31', '2027-01-01'];
globalThis.fetch = async (url) => (String(url).includes('api.open-meteo.com')
  ? new Response(JSON.stringify({ daily: { time: days, precipitation_sum: [25, 25, 25, 10, 0, 0, 0],
                                           windspeed_10m_max: days.map(() => 10), winddirection_10m_dominant: days.map(() => 200) } }))
  : new Response('no', { status: 503 }));
const { getLakeClarity } = await import('../Worker/worker-data.js');

describe('a lake', () => {
  it('is its own normal in every zone after three inches of rain, and says the rain was not counted', async () => {
    const d = await getLakeClarity('Lake Wateree', DAY, null, null);
    assert.ok(d.rain && d.rain.weighted72_in > 2.5, 'the rain was read');
    assert.equal(d.rainCounted, false);
    for (const z of d.zones) assert.equal(z.score, z.normalScore, z.name);
    assert.equal(d.versusNormal.bands, 0);
    assert.match(d.versusNormal.sentence, /rain is not counted on a lake/);
    assert.doesNotMatch(d.summary, /rain signal moves it/);
    assert.match(d.verify, /rain is not counted on a lake/);
  });
});

describe('the coast', () => {
  it('still moves with the rain: nothing here measured it against the rain', async () => {
    const d = await getLakeClarity('Charleston Harbor coast', DAY, null, { lat: 32.77, lon: -79.93 });
    assert.equal(d.rainCounted, true);
    assert.ok(d.zones.some((z) => z.score > z.normalScore));
  });
});

describe('what he reads', () => {
  it('the prompt and the card say the state\'s baseline, rain not counted, on a lake', async () => {
    const { conditionsPromptBlock } = await import('../js/modules/plan-prompt.js');
    const b = conditionsPromptBlock({ clarity: 'Stained', clarityIsMeasured: true, clarityRainCounted: false });
    assert.match(b, /Clarity Stained — the state's measured Secchi baseline for this water\. Rain is not counted on a lake/);
    assert.doesNotMatch(b, /adjusted for recent rain/);
    assert.match(conditionsPromptBlock({ clarity: 'Stained', clarityIsMeasured: true }), /adjusted for recent rain/);
    const strip = readFileSync(new URL('../js/modules/conditions-strip.js', import.meta.url), 'utf8');
    assert.match(strip, /c\.clarityIsMeasured && c\.clarityRainCounted === false/);
    const wc = readFileSync(new URL('../js/utils/water-conditions.js', import.meta.url), 'utf8');
    assert.match(wc, /out\.clarityRainCounted = typeof cl\.rainCounted === 'boolean' \? cl\.rainCounted : null;/);
  });
});
