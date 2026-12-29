/**
 * ONE READ FOR THE STATE OF THE WATER.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-08-16: *"i will almost never want anything alongside... i hate the bolt on
 * approach... merge reduce make better, make it smarter are almost always going to be my
 * answer."*
 *
 * WHAT THIS REPLACES, and it is three separate answers to one question:
 *
 *   utility-sync.js   UTILITY_FEEDS — SEVEN lakes, hand-typed `normalPool` and `minPool`,
 *                     then /lake, then the Duke dashboard, then USGS, each with its own
 *                     idea of what "level" means. Duke lakes came back as a PERCENT and
 *                     everything else as FEET, in the same form field.
 *   plan-builder.js   fetchDamLevels() plus a Duke/Dominion/Santee if-chain, matched with
 *                     `lakeLower.includes(k.split(' ')[1])` — the second word of the feed
 *                     name. "mountain island" reduces to `island`, so any water whose name
 *                     contains it took Mountain Island Lake's elevation.
 *   Worker            /conditions, which already resolves all of this from
 *                     water_bindings.json — 147 bound lakes, 19 with a live operator feed —
 *                     and which NOTHING IN THE APP HAS EVER CALLED.
 *
 * ONE UNIT: FEET BELOW FULL POOL. The percent scale was never a measurement, it was Duke's
 * display convention — a hundred-foot band hung under full pond, so 98.00 means two feet
 * down. The Worker converts it in normalizeDukeRow, so a percent never has to leave the feed.
 * A lake is not more or less drawn down because of who owns the dam.
 *
 * THE DRAWDOWN IS THE ANSWER, not `level - full`. Brookfield's Chilhowee and Calderwood
 * publish feet-below-full-pool and no absolute elevation at all, so a consumer that subtracts
 * two numbers gets nothing on those lakes while the number it wanted sits right there.
 *
 * Pure but for `fetchWaterConditions`, which takes its fetch. No DOM, no Leaflet, no globals —
 * so it can be tested.
 */

import { num } from './num.js';
import { chartLevelFor } from '../data/chart-levels.js';

/** Celsius to Fahrenheit, one decimal. Null in, null out. */
export function cToF(c) {
  return Number.isFinite(c) ? Math.round((c * 9 / 5 + 32) * 10) / 10 : null;
}

/**
 * The /conditions URL for a lake record.
 *
 * lat and lon are REQUIRED by the route and the reason is written into its 400: the Worker has
 * no lake registry, and the client already knows the centroid it selected.
 */
/**
 * `lat`/`lon` ARE NOT DECORATION ON THIS ROUTE — they choose the gauge.
 *
 * waterBlock() picks `water.gauge` as the nearest bound gauge to the point it was given, and
 * the point has always been the water's CENTROID. On the Congaree that centroid sits 46 km from
 * Bates Bridge, up toward Columbia, so a trip to Fort Motte was reading the upper river. The
 * gauge at the launch — CFMS1, 113 m from the ramp — was bound, fetched, and never chosen.
 *
 * Ryan, 2026-08-17: *"it would be nice to get the gauge and camera just for the ramp that is
 * selected."* So `opts.point` overrides the centroid. Nothing else changes: the Worker was
 * always answering the question "nearest to here", it was just being asked about the wrong here.
 */
export function conditionsUrl(worker, rec, opts = {}) {
  if (!worker || !rec || !rec.slug) return null;
  const pt = opts.point && Number.isFinite(Number(opts.point.lat))
          && Number.isFinite(Number(opts.point.lon)) ? opts.point : rec;
  const lat = Number(pt.lat);
  const lon = Number(pt.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const p = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  if (opts.date) p.set('date', opts.date);
  if (Number.isFinite(opts.tz)) p.set('tz', String(opts.tz));
  // The registry changes when the PIPELINE uploads, not when the Worker deploys, so a new
  // binding is invisible for up to an hour without this. See handleConditions.
  if (opts.fresh) p.set('fresh', '1');
  return `${String(worker).replace(/\/+$/, '')}/conditions/${encodeURIComponent(rec.slug)}?${p}`;
}

/** The first gauge carrying a temperature, and which one it was. Pool, then tailwater, then
 *  the nearest. A tailwater temperature is the river below the dam and is labelled as such
 *  rather than being passed off as the lake's. */
export function pickWaterTemp(water) {
  if (!water) return { f: null, from: null, name: null };
  for (const role of ['pool', 'tailwater', 'gauge']) {
    const g = water[role];
    const f = cToF(g && g.water_temp_c);
    if (f != null) return { f, from: role, name: (g && g.name) || null };
  }
  return { f: null, from: null, name: null };
}

/**
 * THE LAKE'S OWN SURFACE TEMPERATURE for the planner's reasoning, and where it came from.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * A reading taken below the dam is not the lake's surface. The app already said so in two places
 * -- the card labels it TAILWATER and `utility-sync.js` keeps it out of the Water Temp field --
 * and Smart Plan then handed that same reading to the squeeze as the surface anyway. Lake Murray,
 * 2026-09-26: the Saluda below the dam read 60.3 F while the lake's surface was near 80, so
 * "SQUEEZED FROM BOTH ENDS" (which fires when the surface is warmer than the species is recorded
 * in, and tells the model to come DOWN to the band above the oxygen floor) stayed silent, and the
 * plan put a squarebill at 2-5 ft over 48-67 ft of water. On Wateree the same kind of gauge read
 * 80.4 against Ryan's 77-78 on the water, because that dam draws nearer the top. Nothing here
 * knows how deep a dam draws, so no below-dam reading stands in for the surface.
 *
 * Order: a live reading taken on the lake, then what Ryan typed into Water Temp, then nothing.
 * The live reading comes first because it is the number the conditions block prints; a typed
 * number is his and fills in where the lake has no thermometer.
 *
 * @param {object} ws        readConditions() / fetchWaterState() output, or null
 * @param {*}      typedF    the Water Temp field, already parsed (null when blank)
 * @returns {{tempF: number|null, tempFrom: string|null, belowDamF: number|null, belowDamGauge: string|null}}
 */
export function lakeSurfaceTemp(ws, typedF) {
  // num(), not Number(): a null or blank reading is an absence, never 0 °F -- the eighth instance
  // of that family was on exactly this line of the wiring. See js/utils/num.js.
  const live = ws ? num(ws.waterTempF) : null;
  // ON A LAKE ONLY. On a river reach below a dam the tailrace IS the water being fished, and its
  // reading is exactly the one to plan on.
  const belowDam = live != null && ws.waterTempFrom === 'tailwater' && ws.featureType === 'lake';
  const typed = num(typedF);
  const tail = { belowDamF: belowDam ? live : null,
                 belowDamGauge: belowDam ? (ws.waterTempGauge || null) : null };
  if (live != null && !belowDam) return { tempF: live, tempFrom: ws.waterTempFrom || null, ...tail };
  if (typed != null) return { tempF: typed, tempFrom: 'typed', ...tail };
  return { tempF: null, tempFrom: null, ...tail };
}

/**
 * The conditions envelope as the three numbers a trip needs, or a stated reason there are none.
 *
 * `pending` and a null level are DIFFERENT from a level of zero, and both are different from a
 * failed request. Every one of those has bitten this codebase, so each gets its own field.
 */
export function readConditions(j) {
  const out = {
    ok: false,
    slug: (j && j.slug) || null,
    displayName: null,
    levelFt: null,
    fullPoolFt: null,
    belowFullPoolFt: null,
    // The level the CHART was made at, in the same units, where his sounder has measured it --
    // js/data/chart-levels.js. Null means nobody has measured it, which is not zero.
    chartBelowFullPoolFt: null,
    levelSource: null,
    levelUrl: null,
    feedName: null,
    observedAt: null,
    waterTempF: null,
    waterTempFrom: null,
    waterTempGauge: null,
    waterTempSite: null,
    waterTempStation: null,
    waterTempUpstreamFrom: null,
    waterTempAgeMin: null,
    waterTempKm: null,
    waterTempBelowDamF: null,
    waterTempBelowDamGauge: null,
    windFrom: null,
    windStation: null,
    windAgeMin: null,
    ndbc: null,
    usaceTargetFt: null,
    usaceProject: null,
    // The floor of the Corps' conservation band. The top is the target above; the Corps
    // publishes both edges and only one was read. See usaceShape in Worker/conditions.js.
    usaceFloorFt: null,
    flowCfs: null,
    flowGauge: null,
    flowGaugeKm: null,
    stageFt: null,
    stageBasis: null,
    stageGauge: null,
    stageGaugeKm: null,
    stageGaugeRole: null,
    clarity: null,
    turbidityFnu: null,
    turbidityGauge: null,
    oxygenMgL: null,
    oxygenPpm: null,
    oxygenGauge: null,
    oxygenBelowDam: false,
    clarityScore: null,
    clarityIsMeasured: false,
    clarityNote: null,
    // Whether the rain moved it: false on a lake since 12/29 (Worker getLakeClarity rainCounted), null when not said.
    clarityRainCounted: null,
    releases: null,
    releasesRefused: null,
    // WHAT IS SHUT AND WHY THE WATER IS LOW. Both come off Duke's access-alerts, and the second
    // is the reason behind a number already on the card.
    accessAlerts: [],
    accessAlertsExpired: [],
    operatorMessage: null,
    operatorMessages: [],
    droughtNotice: null,
    dukeGuide: null,
    currentKn: null,
    currentType: null,
    currentAt: null,
    currentStation: null,
    currentStationKm: null,
    currentBoundBy: null,
    tideStation: null,
    nextTide: null,
    floodCategory: null,
    floodActionFt: null,
    stageVsActionFt: null,
    gaugeOutOfService: null,
    flowAnomaly: null,
    flowBand: null,
    flowMedian: null,
    flowYears: null,
    flowPeriod: null,
    // This river's own measured clarity at flows in today's band, and at normal flow. See
    // clarityAtFlow() in Worker/conditions.js and flowClaritySentence() below.
    flowClarity: null,
    // Duke's release-calendar PDFs for this water's location, and the gauge they were tied by.
    // Declared here, not only assigned below, for the reason the note at the foot of this template
    // gives: a key missing from readConditions(null) is invisible to the test that holds the
    // prompt to full coverage of this object.
    dukeCalendars: [],
    dukeCalendarMatchedOn: [],
    flowAnomalyOf: null,
    generatingNow: null,
    generationNext: null,
    tvaVsGuideFt: null,
    tvaGuideFt: null,
    // TVA's FLOOD guide, a second and higher curve: above it the operator must move water.
    tvaFloodGuideFt: null,
    // [low, high] -- where TVA says it expects to hold the lake. The operator's own statement of
    // intent, which is the nearest thing to a forecast of the current this app has.
    tvaExpectedRangeFt: null,
    // Duke's Low Inflow Protocol stage off the level row (chartDatumShape), dated.
    dukeLipStage: null,
    dukeLipStageAsOf: null,
    droughtLevel: null,
    droughtLevels: null,
    salinityPpt: null,
    salinityPsu: null,
    conductanceUsCm: null,
    saltGaugeKm: null,
    saltBasis: null,
    saltGauge: null,
    tidalFlowCfs: null,
    trend24h: null,
    trend7d: null,
    trendUnits: null,
    trendMeasures: null,
    trendCoversHours: null,
    pressureMb: null,
    pressureFrom: null,
    windMph: null,
    windDirDeg: null,
    gustMph: null,
    obsStation: null,
    obsKmAway: null,
    pressure3h: null,
    pressureStale: null,
    civilDawn: null,
    civilDusk: null,
    sunrise: null,
    sunset: null,
    moonPhase: null,
    moonIllumination: null,
    popPct: null,
    surgeFt: null,
    currentDirDeg: null,
    tvaDischargeCfs: null,
    tvaTailwaterFt: null,
    unpublished: null,
    silent: null,
    // ── FIVE KEYS THIS TEMPLATE NEVER DECLARED ────────────────────────────────────────────
    //
    // Assigned further down and absent from here, so `Object.keys(readConditions(null))` -- the
    // only enumeration of what this function produces -- could not see them. That is invisible
    // to a reader and it was invisible to the test that now holds plan-prompt.js to full
    // coverage of this object: a field that is not in the template cannot be reported missing
    // from the prompt. Declared here so the enumeration is the whole truth.
    //
    // `hazards` is [] rather than null to match accessAlerts: every reader of it already tests
    // Array.isArray() && length, so the empty array and the absence behave identically.
    hazards: [],
    hazardsAllClear: null,
    windMeasured: null,
    seasonalDrawdownFt: null,
    seasonalDrawdownFrom: null,
    featureType: null,
    pending: null,
    error: null,
  };
  if (!j || typeof j !== 'object') { out.error = 'no response'; return out; }
  if (j.error) { out.error = String(j.error); return out; }
  out.ok = true;

  const w = j.water || null;
  if (!w) {
    // `water: null` means the slug is not in water_bindings.json at all, which is a registry
    // gap and not a quiet zero. handleConditions puts the fix in `pending`.
    out.pending = (j.pending && j.pending.water) || 'this water is not bound in the registry';
    return out;
  }
  out.displayName = w.display_name || null;
  out.featureType = w.feature_type || null;
  const chartLevel = chartLevelFor(out.slug || w.slug || null);
  out.chartBelowFullPoolFt = chartLevel ? chartLevel.belowFullPoolFt : null;

  const cd = w.chart_datum || null;
  if (cd) {
    out.levelFt = Number.isFinite(cd.level_ft) ? cd.level_ft : null;
    out.fullPoolFt = Number.isFinite(cd.full_pool_ft) ? cd.full_pool_ft : null;
    out.belowFullPoolFt = Number.isFinite(cd.below_full_pool_ft) ? cd.below_full_pool_ft : null;
    out.levelSource = cd.source || null;
    // ONLY chart_datum's own. The operator path already writes the feed row into `source`
    // ("Brookfield / safewaters.com — Chilhowee"), so reading w.operator.feed_name as a
    // fallback prints the same name twice.
    out.feedName = cd.feed_name || null;
    out.pending = cd.pending || null;
    // THE OPERATOR'S OWN SENTENCE ABOUT THE LEVEL. Parsed by normalizeDukeRow since it was
    // written, carried by /lake and /duke, and never surfaced by /conditions - which is the route
    // the card uses. On 2026-08-17 it was the only thing anywhere that explained why Lake Wateree
    // was running higher than 24 of 30 readings for the week: a barge, and planned maintenance.
    out.operatorMessage = cd.operator_message || null;
    out.operatorMessages = Array.isArray(cd.operator_messages) ? cd.operator_messages : [];
    // Duke's Low Inflow Protocol stage off the level row itself -- see chartDatumShape. null is
    // "no protocol in force", which the card does not print; undefined is "not a Duke lake".
    if ('lip_stage' in cd) {
      out.dukeLipStage = Number.isFinite(cd.lip_stage) ? cd.lip_stage : null;
      out.dukeLipStageAsOf = cd.lip_stage_as_of || null;
    }
  }
  if (w.operator) {
    if (w.operator.observed_at) out.observedAt = w.operator.observed_at;
    // The page a person can open to check the number themselves. Only from the operator,
    // because that is the only source here that publishes a per-lake page.
    if (w.operator.url) out.levelUrl = w.operator.url;
  }

  // `water.water_temp` is the RESOLVED answer: the Worker searches every USGS site the binding
  // knows, nearest first, because NWPS publishes no temperature at all and a lake whose pool
  // gauge is an NWPS lid can never answer this from its own gauge. Wateree is exactly that.
  // pickWaterTemp() stays as the fallback for a response from before that field existed.
  const wt = w.water_temp || null;
  if (wt && Number.isFinite(wt.f)) {
    out.waterTempF = wt.f;
    // A SONDE IS NOT A GAUGE ROLE. An NDBC reading carries no `role` and no `below_dam`, and
    // falling through to 'gauge' would label a NERRS water-quality sonde as a river gauge.
    // BORROWED IS ITS OWN STATE AND OUTRANKS EVERY OTHER LABEL. A reading taken on the water
    // immediately upstream is not a reading of THIS water, and the only thing that keeps it
    // honest on screen is that it never inherits a label meaning "measured here".
    out.waterTempFrom = wt.borrowed ? 'upstream'
      : wt.ndbc_station ? 'ndbc'
      : (wt.below_dam ? 'tailwater' : (wt.role || 'gauge'));
    out.waterTempUpstreamFrom = wt.borrowed ? (wt.from_water || null) : null;
    out.waterTempGauge = wt.name || null;
    out.waterTempSite = wt.usgs_site || null;
    out.waterTempStation = wt.ndbc_station || null;
    out.waterTempAgeMin = Number.isFinite(wt.age_minutes) ? wt.age_minutes : null;
    // HOW FAR FROM THE LAUNCH IT WAS TAKEN. Lake Murray's thermometers are at the heads of the
    // Saluda and Little Saluda arms, 21-22 km from Hilton; the number is honest only with that.
    out.waterTempKm = Number.isFinite(wt.km_from_point) ? wt.km_from_point : null;
  } else {
    const t = pickWaterTemp(w);
    out.waterTempF = t.f;
    out.waterTempFrom = t.from;
    out.waterTempGauge = t.name;
  }
  // THE BELOW-DAM READING A THERMOMETER ON THE LAKE REPLACED. The Worker keeps it rather than
  // dropping it; it is the release, not the lake, and it travels under its own name.
  const wtb = w.water_temp_below_dam || null;
  if (wtb && Number.isFinite(wtb.f)) {
    out.waterTempBelowDamF = wtb.f;
    out.waterTempBelowDamGauge = wtb.name || null;
  }

  // REPORTED, NEVER SUBTRACTED. The Corps publishes what the lake is SUPPOSED to be at today;
  // turning that into a drawdown needs an elevation from a gauge whose vertical datum is not
  // guaranteed to be the Corps'. It rides along so a person can see both numbers.
  if (w.usace && Number.isFinite(w.usace.conservation_pool_ft)) {
    out.usaceTargetFt = w.usace.conservation_pool_ft;
    out.usaceProject = w.usace.project || null;
  }
  if (w.usace && Number.isFinite(w.usace.bottom_of_conservation_ft)) {
    out.usaceFloorFt = w.usace.bottom_of_conservation_ft;
  }
  // FLOW AND STAGE, for a river. The pool gauge is the lake; on a river the nearest gauge is
  // the water you are on. Flow is the number that decides a river trip and it is separate from
  // level -- a river can be at a normal stage and pushing 8,000 cfs.
  // ONE GAUGE FOR THE STAGE AND ITS THRESHOLD, ON ONE DATUM.
  //
  // This used to run ['gauge','tailwater','pool'] for the stage while the flood block below ran
  // ['pool','tailwater','gauge'] for the action threshold — opposite orders, so the Congaree
  // card printed "Stage 154.64 ft, 9.82 ft below action stage of 14 ft" where 154.64 was an
  // ELEVATION ABOVE DATUM from one gauge and the −9.82 was a GAGE HEIGHT against another's
  // threshold. `stage_basis` exists on that response for exactly this reason and was unread.
  //
  // A reservoir elevation above NAVD88 and a stage above a local gage datum are both feet and
  // mean different things; subtracting one from the other produces a number that looks like
  // feet and is not.
  //
  // AND A LAKE HAS ONE SURFACE WHILE A RIVER DOES NOT.
  //
  // Once the point can be a ramp (see conditionsUrl), `gauge` is the nearest bound gauge to
  // where you are launching — which is what you want on a river and is a trap on a lake. Of the
  // 49 lakes carrying a pool gauge, 39 also carry gauges that are not the lake: Thurmond has
  // "Savannah River near Clarks Hill" and "Stevens Creek", Lake Murray has "Little Saluda River
  // near Saluda". Pick a ramp near the dam and nearest-to-you is the TAILRACE. Ryan, asked
  // directly, 2026-08-17: the pool stays the lake's number.
  //
  // So the order is by what the water IS, not by what is closest. The "x ft down from full
  // pool" line never came through here — that is the operator feed — so this only decides the
  // Stage and Flow rows, which is exactly the surface where the tailrace could have got in.
  let stageGauge = null;
  const order = out.featureType === 'lake'
    ? ['pool', 'tailwater', 'gauge']
    : ['gauge', 'tailwater', 'pool'];
  for (const role of order) {
    const g = w[role];
    if (!g) continue;
    if (out.flowCfs == null && Number.isFinite(g.flow)) {
      out.flowCfs = g.flow;
      out.flowGauge = g.name || null;
      out.flowGaugeKm = Number.isFinite(g.km_from_point) ? g.km_from_point : null;
    }
    if (out.stageFt == null && Number.isFinite(g.stage)) {
      out.stageFt = g.stage;
      out.stageBasis = g.stage_basis || null;
      out.stageGauge = g.name || null;
      // HOW FAR THE NUMBER WAS MEASURED FROM. The Worker has always returned this and nothing
      // read it. With a ramp as the point it is the distance from the launch, which is the
      // difference between "the river here" and "the river somewhere on this river".
      out.stageGaugeKm = Number.isFinite(g.km_from_point) ? g.km_from_point : null;
      out.stageGaugeRole = role;
      stageGauge = g;
    }
  }

  // A MEASURED turbidity beats a modelled clarity and is labelled differently everywhere it
  // appears. `clarity` below is a rainfall model over a historical Secchi baseline; this is an
  // instrument reading from today.
  if (w.turbidity && Number.isFinite(w.turbidity.fnu)) {
    out.turbidityFnu = w.turbidity.fnu;
    out.turbidityGauge = w.turbidity.name || null;
  }
  // TWO UNITS, NEVER ONE. USGS 00300 publishes mg/L and the NERRS sonde's column is ppm; on the
  // two zones where the sonde is the only instrument, dropping the ppm because it was not mg/L
  // meant the card and the plan both showed nothing. They are kept in separate fields so no
  // reader can print one unit over the other's number.
  if (w.dissolved_oxygen && Number.isFinite(w.dissolved_oxygen.mg_l)) {
    out.oxygenMgL = w.dissolved_oxygen.mg_l;
    out.oxygenGauge = w.dissolved_oxygen.name || null;
  } else if (w.dissolved_oxygen && Number.isFinite(w.dissolved_oxygen.ppm)) {
    out.oxygenPpm = w.dissolved_oxygen.ppm;
    out.oxygenGauge = w.dissolved_oxygen.name || null;
  }
  // The Worker already says whether the oxygen gauge is below the dam, as it does for the
  // temperature. It was dropped here, so the prompt printed Murray's tailrace 8.8 mg/L as the lake's.
  out.oxygenBelowDam = !!(w.dissolved_oxygen && w.dissolved_oxygen.below_dam);

  // ── LAUNCH DECISIONS THAT WERE ALREADY ON THE RESPONSE ──────────────────────────────────
  // flood_category, flood_thresholds, in_service and out_of_service_message come back on every
  // NWPS gauge and the string never appeared anywhere in js/. "Action stage" on a river is a
  // launch decision, and a gauge that is switched off is a different answer from a gauge
  // reading zero.
  for (const role of ['pool', 'tailwater', 'gauge']) {
    const g = w[role];
    if (!g) continue;
    // NWPS says "no_flooding" when it is fine. That is an answer, not an absence, so it is kept
    // and the consumer decides whether it is worth printing.
    if (out.floodCategory == null && g.flood_category) out.floodCategory = g.flood_category;
    // The threshold is only comparable to the stage we are SHOWING, from the same gauge. A
    // threshold on a different gauge is a fact about a different place.
    const act = g.flood_thresholds && g.flood_thresholds.action;
    if (out.floodActionFt == null && Number.isFinite(act) && g === stageGauge) {
      out.floodActionFt = act;
      if (Number.isFinite(g.stage)) out.stageVsActionFt = Math.round((g.stage - act) * 100) / 100;
    }
    if (!out.gaugeOutOfService && g.in_service === false) {
      out.gaugeOutOfService = { name: g.name || null, role,
                                message: g.out_of_service_message || null };
    }
  }

  // FLOW ALONE IS NOT A FACT ABOUT TODAY. 1,240 ft3/s means nothing without knowing what this
  // river usually runs. NOAA's anomaly_category is its own code and is deliberately NOT
  // translated here — the Worker refuses to guess its direction and so does this.
  // WHERE TODAY SITS IN THIS RIVER'S OWN HISTORY. This is what NOAA's anomaly_category was
  // standing in for, and it is a sentence rather than a code: "below the 10th percentile for
  // August 16, over 96 years". A band between published set points, never an interpolated
  // figure — the Worker refuses to invent one and so does this.
  const fh = w.flow_vs_history || null;
  if (fh && fh.label) {
    out.flowBand = fh.label;
    out.flowMedian = Number.isFinite(fh.median) ? fh.median : null;
    out.flowYears = Number.isFinite(fh.years) ? fh.years : null;
    out.flowPeriod = fh.period || null;
    out.flowClarity = fh.clarity || null;
  }

  const riv = j.rivers || null;
  if (riv) {
    // THE ANOMALY HAS TO BE ABOUT THIS WATER. The NWM block returns every reach in the box, so
    // taking the first one with a number put the BROAD RIVER's anomaly on the Congaree's card —
    // a different river, two miles upstream of the confluence, reported as though it were this
    // one. Match on a distinctive token of the water's own name, and say nothing otherwise.
    const wantTok = new Set(String(w.display_name || '')
      .replace(/\([^)]*\)/g, ' ').toLowerCase().split(/[^a-z]+/)
      .filter((t) => t.length > 3 && !['lake', 'river', 'creek', 'reservoir', 'north', 'south'].includes(t)));
    const named = (riv.named || []).filter((r) => Number.isFinite(r.anomaly));
    const mine = named.find((r) => String(r.name || '').toLowerCase().split(/[^a-z]+/)
      .some((t) => wantTok.has(t)));
    if (mine) {
      out.flowAnomaly = mine.anomaly;
      out.flowAnomalyOf = mine.name || null;
    }
  }

  // ── TVA: the generation IS the current ──────────────────────────────────────────────────
  // conditions.js says it in its own comment — "on a TVA tailwater the current is the whole
  // question" — and then nothing has ever read generating_now, generation or vs_guide_ft.
  const tva = w.tva || null;
  if (tva) {
    if (typeof tva.generating_now === 'boolean') out.generatingNow = tva.generating_now;
    const gen = Array.isArray(tva.generation) ? tva.generation : [];
    // The next entry that has units turning, not the first row of the feed.
    out.generationNext = gen.find((g) => g && g.generators > 0) || null;
    if (Number.isFinite(tva.discharge_cfs)) out.tvaDischargeCfs = tva.discharge_cfs;
    if (Number.isFinite(tva.tailwater_ft)) out.tvaTailwaterFt = tva.tailwater_ft;
    if (Number.isFinite(tva.vs_guide_ft)) out.tvaVsGuideFt = tva.vs_guide_ft;
    if (Number.isFinite(tva.guide_curve_ft)) out.tvaGuideFt = tva.guide_curve_ft;
    // Parsed by tvaShape since it was written and read by nothing until 2026-09-24.
    if (Number.isFinite(tva.flood_guide_ft)) out.tvaFloodGuideFt = tva.flood_guide_ft;
    if (Array.isArray(tva.expected_range_ft) && tva.expected_range_ft.length === 2
        && tva.expected_range_ft.every(Number.isFinite)) {
      out.tvaExpectedRangeFt = [...tva.expected_range_ft];
    }
  }

  // ── The Corps' drought state ────────────────────────────────────────────────────────────
  // A drought level is not a reading and not a target — it is the rule the lake will be run
  // under, and the Savannah district publishes the release cut in the level's own comment.
  const us = w.usace || null;
  if (us && Array.isArray(us.drought_levels) && us.drought_levels.length) {
    out.droughtLevels = us.drought_levels;
    // Which one today's elevation has actually fallen to, if any. Levels are elevations, so the
    // lake is IN a drought level when it sits at or below that level's elevation.
    const lvl = Number.isFinite(out.levelFt)
      ? us.drought_levels.filter((d) => Number.isFinite(d.ft) && out.levelFt <= d.ft)
          .sort((a, b) => a.ft - b.ft)[0] || null
      : null;
    out.droughtLevel = lvl;
  }

  // SALT. Salinity in ppt where a site publishes it, specific conductance otherwise, and
  // `saltBasis` says which — they are not the same number and the conversion between them is
  // deliberately not performed anywhere in this codebase.
  if (w.salt) {
    out.saltBasis = w.salt.basis || null;
    out.saltGauge = w.salt.name || null;
    // HOW FAR AWAY, for the same reason the tidal-current station carries it: Charleston Harbor
    // binds twenty-six gauges, EIGHT of which publish salinity or specific conductance, and one
    // up the Cooper reads a different water from one at the harbour mouth. "At the gauge" is not
    // an answer when eight of them could be it.
    //
    // COUNTED, 2026-09-15, from registry/water_bindings.json. An earlier revision of this comment
    // said twenty and was a number I invented rather than counted; the eight is a count.
    out.saltGaugeKm = Number.isFinite(w.salt.km_from_point) ? w.salt.km_from_point : null;
    if (Number.isFinite(w.salt.ppt)) out.salinityPpt = w.salt.ppt;
    // psu FROM A SONDE IS NOT ppt FROM USGS 00480, and the two never share a field. On ACE Basin
    // and St. Helena the sonde is the only salinity there is; before this line both zones sent a
    // plan with no salt in it while their own card showed the reading.
    if (Number.isFinite(w.salt.psu)) out.salinityPsu = w.salt.psu;
    if (Number.isFinite(w.salt.us_cm)) out.conductanceUsCm = w.salt.us_cm;
  }
  // Net flow with the tidal sloshing removed. On a tidal river the raw discharge swings sign
  // twice a day and its instantaneous value answers nothing.
  if (w.tidal_flow && Number.isFinite(w.tidal_flow.cfs)) out.tidalFlowCfs = w.tidal_flow.cfs;

  // A level is a point; a trip is a decision. Two feet down and steady is a different lake from
  // two feet down and falling.
  const tr = w.trend || null;
  if (tr) {
    if (Number.isFinite(tr.change_24h)) out.trend24h = tr.change_24h;
    if (Number.isFinite(tr.change_7d)) out.trend7d = tr.change_7d;
    out.trendUnits = tr.units || null;
    out.trendMeasures = tr.measures || null;
    out.trendCoversHours = Number.isFinite(tr.covers_hours) ? tr.covers_hours : null;
  }

  // WHY A FIELD IS EMPTY, where the site catalogue can say. "No USGS site bound to this water
  // publishes dissolved oxygen" is a registry gap somebody can close; a blank is a mystery.
  out.unpublished = (Array.isArray(w.unpublished_parameters) && w.unpublished_parameters.length)
    ? w.unpublished_parameters : null;
  // THE THIRD STATE. `unpublished` is "nobody bound to this water measures it". This is "a
  // bound site measures it and gave us nothing", which is a different job for a different
  // person: the first is a registry gap, the second is a gauge to go read.
  out.silent = (Array.isArray(w.silent_parameters) && w.silent_parameters.length)
    ? w.silent_parameters : null;

  // HOW FAR THIS LAKE IS MOVED ACROSS A YEAR, from whichever operator runs it.
  //
  // Ryan, 2026-09-04: "why only duke... i am still confused there". `seasonalDrawdownFt` is a
  // line researchIntel() prints, and the only producer was dukePoolManagement() on the research
  // path -- so a Duke lake could have it and Hartwell, Thurmond, Cherokee and Douglas could not,
  // on a number the Corps and TVA publish as plainly as Duke does.
  //
  // All three publish a seasonal curve and Worker/conditions.js already parses all three; each
  // now reports the swing across its own year of set points. Read in the order the operator
  // ACTUALLY runs the lake -- a water is bound to one of them, so the first that answers is the
  // one that owns it, and `seasonalDrawdownFrom` says which rather than leaving a bare number.
  for (const [from, v] of [['USACE', w.usace && w.usace.seasonal_drawdown_ft],
                           ['TVA', w.tva && w.tva.seasonal_drawdown_ft],
                           ['Duke Energy', w.duke_guide && w.duke_guide.seasonal_drawdown_ft]]) {
    if (Number.isFinite(v)) { out.seasonalDrawdownFt = v; out.seasonalDrawdownFrom = from; break; }
  }

  out.releases = w.releases || null;
  out.accessAlerts = Array.isArray(w.access_alerts) ? w.access_alerts : [];
  out.dukeGuide = w.duke_guide || null;
  out.accessAlertsExpired = Array.isArray(w.access_alerts_expired) ? w.access_alerts_expired : [];
  // Either path. The Worker attaches it to the schedule too so a consumer reading `releases`
  // alone cannot show a zero without its cause; here they are one field again.
  out.droughtNotice = w.operator_drought
    || (w.releases && w.releases.suspended_by) || null;
  // A projection that was REJECTED and one that was never available are different facts, and
  // only the first one names a table entry that needs fixing. It reaches the card so a wrong
  // hand-typed basin id is visible rather than looking like a river Duke does not publish.
  out.releasesRefused = w.releases_refused || null;
  // Duke's release-calendar PDFs for this water's location, tied by a gauge Duke names. See
  // dukeCalendarFor() in Worker/conditions.js.
  if (w.duke_calendar && Array.isArray(w.duke_calendar.calendars)) {
    out.dukeCalendars = w.duke_calendar.calendars;
    out.dukeCalendarMatchedOn = w.duke_calendar.matched_on || [];
  }

  // CLARITY IS A MODEL AND THE FLAG SAYS SO. `measured` non-null means a WQP Secchi or
  // turbidity baseline exists and the rainfall model adjusted it; null means the number is
  // rainfall and hand-authored zone offsets alone. Ryan should never see a modelled figure
  // printed the way a gauge reading is printed -- absence of data is not clear water, which is
  // the sentence the Worker itself puts in `measuredNote`.
  // ── TIDE AND CURRENT ────────────────────────────────────────────────────────────────────
  // The Worker has requested currents_predictions at MAX_SLACK since tideBlock was written and
  // nothing has ever read it. On the 16 coastal zones the current is the single biggest
  // variable — slack water and a running ebb are different trips on the same tide.
  const td = j.tide || null;
  if (td) {
    out.tideStation = (td.station && (td.station.name || td.station.id)) || null;
    const now = Date.now();
    // The next event, not the first of the day. A tide table you have to read past is not an
    // answer to "what is the water doing".
    const upcoming = (td.highs_lows || [])
      .map((x) => ({ ...x, ms: Date.parse(String(x.time).replace(' ', 'T')) }))
      .filter((x) => Number.isFinite(x.ms) && x.ms >= now)
      .sort((a, b) => a.ms - b.ms);
    if (upcoming.length) {
      out.nextTide = { type: upcoming[0].type === 'H' ? 'high' : 'low',
                       ft: upcoming[0].ft, at: upcoming[0].time };
    }
    const cev = ((td.currents && td.currents.events) || [])
      .map((x) => ({ ...x, ms: Date.parse(String(x.time).replace(' ', 'T')) }))
      .filter((x) => Number.isFinite(x.ms) && x.ms >= now)
      .sort((a, b) => a.ms - b.ms);
    // MEASURED VERSUS PREDICTED, WHICH IS THE SURGE. tideBlock has fetched the measured water
    // level for the stations flagged `measured` since it was written, and its own comment says
    // why: a predicted tide is astronomy, a measured one carries the wind. On a blow that
    // difference is the whole story and nothing has ever read it.
    if (td.measured_level && Number.isFinite(td.measured_level.ft)) {
      const near = (td.highs_lows || [])
        .map((x) => ({ ...x, ms: Date.parse(String(x.time).replace(' ', 'T')) }))
        .filter((x) => Number.isFinite(x.ms) && Number.isFinite(x.ft));
      const atMs = Date.parse(String(td.measured_level.at).replace(' ', 'T'));
      // Only against a prediction close in time. Comparing a measured level with a high three
      // hours away measures the tide, not the surge.
      let best = null;
      for (const p of near) {
        if (!Number.isFinite(atMs)) break;
        if (Math.abs(p.ms - atMs) > 45 * 60 * 1000) continue;
        if (!best || Math.abs(p.ms - atMs) < Math.abs(best.ms - atMs)) best = p;
      }
      if (best) out.surgeFt = Math.round((td.measured_level.ft - best.ft) * 100) / 100;
    }
    if (cev.length) {
      out.currentKn = Number.isFinite(cev[0].speed_kn) ? cev[0].speed_kn : null;
      // The set, in degrees. CO-OPS gives the mean flood and ebb directions on every event, so
      // which one applies depends on what the water is doing at that event.
      const md = /flood/i.test(cev[0].type || '') ? cev[0].mean_flood_dir : cev[0].mean_ebb_dir;
      if (Number.isFinite(Number(md))) out.currentDirDeg = Number(md);
      // CO-OPS types: flood, ebb, slack. Passed through rather than reworded.
      out.currentType = cev[0].type || null;
      out.currentAt = cev[0].time || null;
      out.currentStation = (td.currents.station && (td.currents.station.name || td.currents.station.id)) || null;
      // HOW FAR AWAY IT IS, which is the difference between a fact about this creek and a fact
      // about the harbour entrance. Charleston's nearest current station can be eight kilometres
      // from a marsh ramp, and a prediction from the jetties is not the water under the boat.
      out.currentStationKm = Number.isFinite(Number(td.currents.station && td.currents.station.km_from_point))
        ? Number(td.currents.station.km_from_point) : null;
      // WHICH REGISTRY CHOSE IT. See currentStationFor() in Worker/conditions.js: the pipeline's
      // own binding answers for two of sixteen coastal zones, and a boundary test fills the rest.
      out.currentBoundBy = (td.currents.station && td.currents.station.bound_by) || null;
    }
    // BAROMETRIC PRESSURE, and the trend is the part that matters. A stale reading is dropped
    // rather than shown: Charleston answered `date=latest` with an eleven-day-old value on
    // 2026-08-16, and a barometer from last week presented as now is worse than no barometer.
    const pr = td.pressure;
    if (pr && Number.isFinite(pr.mb) && !pr.stale) {
      out.pressureMb = pr.mb;
      out.pressure3h = Number.isFinite(pr.change_3h) ? pr.change_3h : null;
      out.pressureStale = false;
    } else if (pr && pr.stale) {
      out.pressureStale = true;
    }

    // COASTAL WATER TEMPERATURE. A tide station answers where no USGS site exists, which on the
    // coast is most of them. It does not outrank a USGS reading — it fills the hole.
    if (out.waterTempF == null && td.water_temp && Number.isFinite(td.water_temp.f)) {
      out.waterTempF = td.water_temp.f;
      out.waterTempFrom = 'tide_station';
      out.waterTempGauge = td.water_temp.name || null;
    }
  }

  // ── THE NEAREST WEATHER OBSERVATION ─────────────────────────────────────────────────────
  // MapClick returns it on a call already made for every water, and it is the only barometer
  // available on an inland lake — CO-OPS covers the 16 coastal zones and there are 348 lakes.
  // A coastal reading from the bound tide station is preferred where it exists, because that
  // station is on the water and the ASOS can be 50 km inland.
  const obs = (j.forecast && j.forecast.observation) || null;
  if (obs) {
    out.obsStation = obs.name || obs.station || null;
    out.obsKmAway = Number.isFinite(obs.km_from_point) ? obs.km_from_point : null;
    if (Number.isFinite(obs.wind_mph)) out.windMph = obs.wind_mph;
    if (Number.isFinite(obs.wind_dir_deg)) out.windDirDeg = obs.wind_dir_deg;
    if (Number.isFinite(obs.gust_mph)) out.gustMph = obs.gust_mph;
    if (out.pressureMb == null && Number.isFinite(obs.pressure_mb)) {
      out.pressureMb = obs.pressure_mb;
      out.pressureFrom = 'nws_station';
      // No trend from here. MapClick is one observation, not a series, and inventing a
      // direction from a single reading is not a trend.
    }
  }
  // ── A MEASUREMENT BEATS A MODEL, AND THE WHOLE READING COMES FROM ONE INSTRUMENT ─────────
  //
  // Every wind number this app has ever shown came from NWS MapClick, which is a forecast model.
  // NDBC station LMFS1 sits ON Lake Murray and measures wind and gust every ten minutes.
  // Ryan, 2026-08-25: "live data replacing model where available makes sense to me."
  //
  // ONE SOURCE FOR ONE LINE. The gust is taken from the same station as the sustained wind even
  // when that station publishes none -- NIWS1 at Oyster Landing reports WDIR and WSPD with GST
  // missing on every row. Showing a measured 9 mph beside a MODELLED gust of 14 would put two
  // sources in one string with no way to tell which was which, and "9g14" reads as one reading.
  // A null gust says the instrument does not measure it; the model's guess is not a substitute.
  //
  // THIS DOES NOT TOUCH THE FORECAST. An anemometer reports what the wind IS; it cannot report
  // what it will be at eight tomorrow, and plan-preflight is asking about a trip that has not
  // happened. Observed is replaced here; forecast stays forecast.
  const nd = (w && w.ndbc) || null;
  out.ndbc = nd;
  if (nd && nd.met && nd.met.stale !== true && Number.isFinite(nd.met.wind_mph)) {
    out.windMph = nd.met.wind_mph;
    out.windDirDeg = Number.isFinite(nd.met.wind_dir_deg) ? nd.met.wind_dir_deg : null;
    out.gustMph = Number.isFinite(nd.met.gust_mph) ? nd.met.gust_mph : null;
    out.windFrom = 'ndbc';
    out.windStation = nd.met.station || null;
    out.windAgeMin = Number.isFinite(nd.met.age_minutes) ? nd.met.age_minutes : null;
  } else if (out.windMph != null) {
    out.windFrom = 'model';
    // A STALE MEASUREMENT IS NOT NO MEASUREMENT, and dropping it outright is how Lake Wateree
    // came to show a model from an airport 54 km away while NDBC WATS1 -- a met station 0.1 km
    // from the water, owned by the Columbia forecast office -- was in the very same response
    // reporting 1.1 mph gusting 2.2 from 160 degrees.
    //
    // Ryan, 2026-08-28: "Lake wateree is not showing WATS1 weather reports anywhere on its map
    // page". It was in the payload the whole time; this line is where it stopped.
    //
    // The staleness is real -- the station's own file was 66 minutes behind a 10-minute
    // interval -- so the FRESHER number stays the headline and the measured one is shown beside
    // it with its age. An hour-old anemometer on the lake is a fact a person can weigh against
    // a model from another county. Which one they trust is theirs to decide; hiding one of them
    // is not.
    if (nd && nd.met && Number.isFinite(nd.met.wind_mph)) {
      out.windMeasured = {
        mph: nd.met.wind_mph,
        dirDeg: Number.isFinite(nd.met.wind_dir_deg) ? nd.met.wind_dir_deg : null,
        gustMph: Number.isFinite(nd.met.gust_mph) ? nd.met.gust_mph : null,
        station: nd.met.station || null,
        kmFromWater: Number.isFinite(nd.met.km_from_water) ? nd.met.km_from_water : null,
        ageMin: Number.isFinite(nd.met.age_minutes) ? nd.met.age_minutes : null,
        stale: nd.met.stale === true,
      };
    }
  }

  if (out.pressureMb != null && out.pressureFrom == null) out.pressureFrom = 'tide_station';

  // ── ACTIVE WATCHES, WARNINGS AND ADVISORIES, AND THE LIGHTNING OUTLOOK ───────────────────
  //
  // BOTH ARRIVE ON A REQUEST THIS FUNCTION ALREADY MAKES AND BOTH WERE BEING DISCARDED HERE.
  // `/conditions` has returned `hazards` and `convective` on every call for weeks; neither word
  // appeared anywhere in js/ until 2026-08-25. They are the two safety fields in the payload.
  //
  // Ryan: *"the weather alerts absolutely need to be included in the notifications.js that sends
  // alerts from my phone to the garmin echomap."* They cannot be until they survive this mapper.
  //
  // CURRENT AND FORECAST ARE BOTH IN HERE AND `severity` IS WHAT SEPARATES THEM. A Warning is in
  // effect; a Watch is a forecast, and measured live on 2026-08-25 its onset runs from under two
  // hours to two days out. `begins`/`ends` are the hazard's own clock and are the fields that
  // make the difference usable -- see the note on wwaSeverity in Worker/conditions.js.
  const hz = j.hazards || null;
  if (hz && Array.isArray(hz.items)) {
    out.hazards = hz.items.map((h) => ({
      type: h.type || null,
      severity: h.severity || null,          // Warning | Watch | Advisory | Statement
      begins: h.begins || null,              // when the HAZARD starts, not when the message was cut
      ends: h.ends || null,
      messageType: h.message_type || null,
      // TRUE if the statement's own text names a thunderstorm, FALSE if it names something else,
      // NULL if the text could not be read. Only ever set on a Statement -- every other product
      // says what it is in `severity`.
      storm: (h.storm === true || h.storm === false) ? h.storm : null,
      office: h.office || null,
      id: h.id || null,
      url: h.url || null,
    }));
    // An empty array and "nobody asked" are different facts, and only one of them is good news.
    out.hazardsAllClear = hz.all_clear === true;
  }

  // THE SPC CONVECTIVE OUTLOOK IS DELIBERATELY NOT MAPPED, and this note is here so the next
  // reader does not "fix" that.
  //
  // It was mapped for about an hour on 2026-08-25 and nothing read it, which is the same defect
  // this file was caught committing against `hazards` -- a field carried one layer further and
  // still consumed by nobody. Moving a corpse is not burying it.
  //
  // It is also the wrong instrument. The Day 1 CATEGORICAL outlook grades SEVERE risk --
  // Thunderstorm, Marginal, Slight, Enhanced, Moderate, High -- over a broad area, once or twice
  // a day. Only the first category means "storms expected" at all, and no polygon does NOT mean
  // no lightning. This app already holds two sharper answers for the same question: the hourly
  // forecast's thunder flag, which is per-hour and per-lake and already drives the strongest cue
  // in the plan, and the live WWA poll, which now escalates a thunderstorm Special Weather
  // Statement to a stop. SPC sits between them and is coarser than both.
  //
  // Ryan, on forecast weather generally: "if there is a forecast that is going to drive a watch
  // or warning i am not going to plan to be on the water."
  //
  // THE FETCH IS GONE TOO, as of 2026-08-25. A refusal written down here beside a live fetch in
  // the Worker was money spent on a field with a standing decision never to look at it -- the
  // same defect, one layer up. Worker/conditions.js carries the removal note.

  // ── ALMANAC ─────────────────────────────────────────────────────────────────────────────
  // CIVIL TWILIGHT, NOT SUNRISE. The fishing day starts when you can see to launch and ends
  // when you cannot, and in South Carolina that is roughly 25 minutes either side of the sun.
  // Sunrise has been read for as long as this route has existed; civil dawn never has.
  const alm = j.almanac || null;
  if (alm) {
    if (alm.sun) {
      out.civilDawn = alm.sun.civil_dawn || null;
      out.civilDusk = alm.sun.civil_dusk || null;
      out.sunrise = alm.sun.rise || null;
      out.sunset = alm.sun.set || null;
    }
    if (alm.moon) {
      out.moonPhase = alm.moon.phase || null;
      // USNO sends this as a string with a percent sign, e.g. "44%". Kept verbatim rather than
      // parsed to a number, because the only thing anyone does with it is read it.
      out.moonIllumination = alm.moon.illumination || null;
    }
  }

  // The chance of rain for the first forecast period. `pop` can legitimately be 0, so the
  // finite check matters — this is the Number('') family and a 0 here is a real answer.
  const per = (j.forecast && j.forecast.periods) || [];
  if (per.length && Number.isFinite(Number(per[0].pop_pct))) out.popPct = Number(per[0].pop_pct);

  const cl = j.clarity || null;
  if (cl && cl.overall) {
    out.clarity = cl.overall.clarity || null;
    out.clarityScore = Number.isFinite(cl.overall.score) ? cl.overall.score : null;
    out.clarityIsMeasured = !!cl.measured;
    out.clarityNote = cl.measuredNote || null;
    out.clarityRainCounted = typeof cl.rainCounted === 'boolean' ? cl.rainCounted : null;
  }
  return out;
}

/**
 * HOW LONG THE CONDITIONS READ WAITS. Ryan, 2026-11-22: "the conditions tab keeps saying conditions unavailable signal
 * is aborted without reason". It was 12 s, and the Worker's first answer after a deploy or an idle spell is slower than
 * that: timed from his PC the same day, 16.9 s and 15.3 s for the first request to a cold Worker, then 2.5 s. Every push
 * to main redeploys the Worker (.github/workflows/deploy-worker.yml), so after each one the next read was cut off. 30 s
 * let a cold Worker answer. On 12/24 USGS itself took 12 s a request, and the first answer for Short Stay and Wateree took
 * 35, 35, 38, 40 and 72 s from his PC, then 12: every one but the last was cut off. 90 s lets those answer, and a real hang
 * still ends.
 */
export const CONDITIONS_TIMEOUT_MS = 90000;

/** One request. `fetchImpl` is injectable so this is testable without a network. */
export async function fetchWaterConditions(worker, rec, opts = {}) {
  const url = conditionsUrl(worker, rec, opts);
  if (!url) return { ...readConditions(null), error: 'no slug or centroid for this water' };
  const impl = opts.fetch || (typeof fetch === 'function' ? fetch : null);
  if (!impl) return { ...readConditions(null), error: 'no fetch available' };
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const waitMs = opts.timeoutMs || CONDITIONS_TIMEOUT_MS;
  const timer = ctl ? setTimeout(() => ctl.abort(), waitMs) : null;
  try {
    const r = await impl(url, ctl ? { signal: ctl.signal } : undefined);
    const j = await r.json();
    const read = readConditions(j);
    if (!r.ok && !read.error) read.error = `HTTP ${r.status}`;
    return read;
  } catch (e) {
    // The browser's own words for our timer are "signal is aborted without reason", which says nothing he can use.
    if ((ctl && ctl.signal.aborted) || (e && e.name === 'AbortError')) {
      const said = waitMs >= 1000 ? `${Math.round(waitMs / 1000)} s` : `${waitMs} ms`;
      return { ...readConditions(null), error: `no answer from the conditions service in ${said}` };
    }
    return { ...readConditions(null), error: String((e && e.message) || e) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * THE RIVER'S OWN CLARITY AT FLOWS LIKE TODAY'S, as one sentence -- for the card and for the plan,
 * so the two cannot say it differently. Medians with their counts, never a bare number: two
 * readings and four hundred are different claims, and the count is how he tells them apart.
 *
 *   "At flows in this band, readings on this river have run about 18 NTU turbidity (291 readings);
 *    at normal flow, 9.2 NTU (447)."
 */
export function flowClaritySentence(fc) {
  if (!fc) return null;
  const say = (x) => {
    if (!x) return null;
    const bits = [];
    if (x.turbidity && Number.isFinite(x.turbidity.median_ntu)) {
      bits.push(`${x.turbidity.median_ntu} NTU turbidity (${x.turbidity.n} reading${x.turbidity.n === 1 ? '' : 's'})`);
    }
    if (x.secchi && Number.isFinite(x.secchi.median_ft)) {
      bits.push(`${x.secchi.median_ft} ft Secchi (${x.secchi.n} reading${x.secchi.n === 1 ? '' : 's'})`);
    }
    return bits.length ? bits.join(', ') : null;
  };
  const here = say(fc.at_this_flow);
  const normal = say(fc.normal);
  if (fc.band_is_normal) {
    return here ? `At normal flow like today's, readings on this river have run about ${here}.` : null;
  }
  if (!here && !normal) return null;
  return (here
    ? `At flows in this band, readings on this river have run about ${here}`
    : 'No reading on this river was taken at flows in this band')
    + (normal ? `; at normal flow, ${normal}.` : '.');
}

/** One sentence naming the number and where it came from, or why there is none. */
export function levelSentence(c) {
  if (!c) return 'No lake-level source was consulted.';
  if (c.error) return `Lake level lookup failed: ${c.error}`;
  if (c.belowFullPoolFt == null && c.levelFt == null) {
    return c.pending || 'No source publishes a level for this water.';
  }
  const bits = [];
  if (c.levelFt != null) bits.push(`${c.levelFt.toFixed(2)} ft`);
  if (c.belowFullPoolFt != null) {
    const d = c.belowFullPoolFt;
    bits.push(d === 0 ? 'at full pool'
      : d > 0 ? `${d.toFixed(2)} ft below full pool`
              : `${Math.abs(d).toFixed(2)} ft above full pool`);
  }
  if (c.fullPoolFt != null) bits.push(`full pool ${c.fullPoolFt} ft`);
  // BOTH NUMBERS AND NO DIFFERENCE MEANS THE WORKER WITHHELD IT, and says why: the level and the
  // full pool are measured from different marks (a NAVD88 gauge against a full pool whose datum
  // nobody stated), and across datums the subtraction can be a foot out or flip sign. Saying so
  // here keeps the card, the topbar and the plan's prompt from reading as an invitation to do it.
  if (c.belowFullPoolFt == null && c.levelFt != null && c.fullPoolFt != null) {
    bits.push('measured from different marks, so how far down it is is not given');
  }
  const src = c.feedName ? `${c.levelSource} — ${c.feedName}` : c.levelSource;
  return `${bits.join(' · ')}${src ? ` (${src})` : ''}`;
}

/**
 * HOW FAR BELOW FULL POOL, FROM A SAVED PLAN'S META -- and only when somebody actually said so.
 *
 * The plan form's level fields are hidden inputs filled by the conditions sync, never typed. So a
 * plan carrying a level and a full pool but NO `belowFullPool` is one where the Worker withheld the
 * difference because the two were on different marks. plan-builder's go/no-go and drawdown badge
 * used to subtract them anyway: Moultrie's 71.6 (NAVD88) from Marion's 76.8 printed "CAUTION: lake
 * is 5.2 ft below full pool" on 2026-10-03, and Marion and Murray do the same today. Ryan: "you can
 * fix both of those open items".
 *
 * A file saved before `belowFullPool` existed carries no key at all, and gets the old subtraction:
 * nothing about those files says the two numbers were on different marks.
 *
 * @returns {{below: number, withheld: boolean}}  below is NaN when not known; positive = down.
 */
export function statedDrawdown(meta) {
  const m = meta || {};
  const n = (v) => (v == null || v === '' ? NaN : Number(v));
  const stated = n(m.belowFullPool);
  if (Number.isFinite(stated)) return { below: stated, withheld: false };
  const lvl = n(m.poolLevel);
  const full = n(m.fullPool);
  const both = Number.isFinite(lvl) && Number.isFinite(full);
  if (both && !Object.prototype.hasOwnProperty.call(m, 'belowFullPool')) {
    return { below: Math.round((full - lvl) * 100) / 100, withheld: false };
  }
  return { below: NaN, withheld: both };
}

/**
 * HOW MANY FEET TO TAKE OFF A CHARTED DEPTH TODAY, or null when there is nothing to take off.
 *
 * THE LAKE'S LEVEL AGAINST THE LEVEL ITS CHART WAS MADE AT -- not against full pool.
 *
 * Until 2026-09-27 this returned the whole drawdown, on the premise that every chart was sounded
 * at full pool. Measured against Ryan's own sounder on Wateree that night, it is not: the chart
 * there was made about 2.3 ft below full pool, so on 9/28 (3.5 ft down) the water was about 1.2 ft
 * shallower than the chart and this function took off 3.5. Every "today" depth on that lake --
 * leg cards, GPX names, the Contour alarm band, `cannotUse`, the lead fitting -- read 2.3 ft
 * shallow. js/data/chart-levels.js holds the measurement and how it was taken.
 *
 * So: drawdown less the chart's own level, where his sounder has measured the chart
 * (`chartBelowFullPoolFt`, set by readConditions from that table), and NULL where it has not.
 * Ryan's call for an unmeasured water, the same night: the chart as it stands, and the plan says
 * it is not corrected. Null already means "the chart stands" to every reader of this function.
 *
 * Positive = the water is that much shallower than the chart. THE STATED DRAWDOWN WINS over a
 * subtraction, the same rule plan-builder.js's go/no-go reads: Chilhowee and Calderwood publish
 * feet below full pool and no elevation. Also null on a river or a coastal zone, which have no
 * pool, on a failed lookup, and where no level is published. Within 0.05 ft is no offset, so
 * nothing is "adjusted" by a rounding error.
 */
export function poolOffsetFt(c) {
  if (!c || c.error) return null;
  if (c.featureType && c.featureType !== 'lake') return null;
  const num = (v) => (v == null || v === '' ? NaN : Number(v));
  const chart = num(c.chartBelowFullPoolFt);
  if (!Number.isFinite(chart)) return null;
  const d = belowFullPoolTodayFt(c);
  if (d == null) return null;
  const off = Math.round((d - chart) * 100) / 100;
  return Math.abs(off) < 0.05 ? null : off;
}

/**
 * HOW FAR BELOW FULL POOL THE LAKE IS TODAY, IN FEET -- the first half of poolOffsetFt(), alone.
 *
 * The stated figure wins (`belowFullPoolFt`, what Chilhowee and Calderwood publish), otherwise full
 * pool less the level, to the hundredth. Null on a failed lookup, a river or a coastal zone, or where
 * neither is published. Positive = down.
 *
 * NOT LESS THE CHART'S OWN LEVEL. That is poolOffsetFt()'s job, and it is about the CHART. The wood
 * in a pack (wood.geojson, js/utils/wood.js) was measured by his own sounder, not by the chart, and
 * each read carries the lake's feet below full pool when it was taken -- on Marion, 76.8 less the
 * NGVD29 series of USGS 02169921, the same scale js/data/chart-levels.js settled on 2026-10-08. So a
 * read is brought to today by this number alone.
 */
export function belowFullPoolTodayFt(c) {
  if (!c || c.error) return null;
  if (c.featureType && c.featureType !== 'lake') return null;
  const num = (v) => (v == null || v === '' ? NaN : Number(v));
  const stated = num(c.belowFullPoolFt);
  const lvl = num(c.levelFt);
  const full = num(c.fullPoolFt);
  const d = Number.isFinite(stated) ? stated
    : (Number.isFinite(lvl) && Number.isFinite(full)) ? Math.round((full - lvl) * 100) / 100
    : NaN;
  return Number.isFinite(d) ? d : null;
}

/**
 * A charted depth as the water it is today: `chartedFt - offsetFt` (poolOffsetFt), to a tenth of a
 * foot. With no offset (null) the charted number comes back untouched; a non-number comes back
 * as it went in, so an absent depth stays absent.
 */
export function todayDepthFt(chartedFt, offsetFt) {
  const ch = chartedFt == null ? NaN : Number(chartedFt);
  if (!Number.isFinite(ch)) return chartedFt;
  const d = offsetFt == null ? NaN : Number(offsetFt);
  if (!Number.isFinite(d) || d === 0) return ch;
  return Math.round((ch - d) * 10) / 10;
}

/**
 * The one line that fits in a topbar, and the reason each piece earns its place.
 *
 * Ryan, 2026-08-16, on what he wants to know BEFORE he starts planning: *"current level,
 * current water temp, current water clarity... and if it is a river current flow rate and
 * projected releases if applicable."*
 *
 * So a river leads with FLOW, not level: a river at a normal stage pushing 8,000 cfs is a
 * different trip from the same stage at 400, and the stage alone does not say which. A lake
 * leads with the drawdown, because that is the number that decides whether the ramp works.
 *
 * A modelled clarity carries `~`. It is one character and it is the difference between a
 * reading and a guess.
 */
export function conditionsStrip(c) {
  if (!c) return { text: 'No water selected', tone: 'idle' };
  if (c.error) return { text: `Conditions unavailable — ${c.error}`, tone: 'bad' };

  const isRiver = c.featureType === 'river';
  const bits = [];

  // A COASTAL ZONE LEADS WITH THE CURRENT. It has no full pool to be below and its "level" is a
  // tide that is always moving; what decides the trip is which way the water is running and how
  // hard. Same reasoning that puts flow first on a river.
  if (c.currentKn != null || c.currentType) {
    const kn = c.currentKn != null ? `${Math.abs(c.currentKn).toFixed(1)} kn` : '';
    bits.push([c.currentType, kn].filter(Boolean).join(' ').trim());
  }
  // A foot of surge is not a rounding error on a two-foot tide.
  if (c.surgeFt != null && Math.abs(c.surgeFt) >= 0.3) {
    bits.push(`${c.surgeFt > 0 ? '+' : '−'}${Math.abs(c.surgeFt).toFixed(1)} ft vs predicted`);
  }
  if (c.nextTide) bits.push(`${c.nextTide.type} ${c.nextTide.at ? String(c.nextTide.at).slice(11, 16) : ''}`.trim());

  // The band goes next to the flow, because the number means nothing without it.
  if (isRiver && c.flowBand) bits.push(c.flowBand.replace(' percentile', 'th pct').replace(/the (\d+)th/g, '$1'));
  if (isRiver && (c.tidalFlowCfs != null || c.flowCfs != null)) {
    // The tidally filtered figure wins where it exists: on a tidal river the raw discharge
    // reverses twice a day, so its instantaneous value is not the river's flow.
    const net = c.tidalFlowCfs != null;
    bits.push(`${Math.round(net ? c.tidalFlowCfs : c.flowCfs).toLocaleString()} ft³/s${net ? ' net' : ''}`);
    if (c.stageFt != null) bits.push(`${c.stageFt.toFixed(1)} ft stage`);
  } else if (c.belowFullPoolFt != null) {
    const b = c.belowFullPoolFt;
    bits.push(Math.abs(b) < 0.05 ? 'at full pool'
      : b > 0 ? `${b.toFixed(2)} ft down` : `${Math.abs(b).toFixed(2)} ft up`);
  } else if (c.levelFt != null) {
    bits.push(`${c.levelFt.toFixed(2)} ft`);
  }

  // The arrow is the whole point of the trend on a single line. A flat 24 h says "steady",
  // which is an answer, not a gap.
  // A falling barometer is one of the few weather facts anglers act on directly. Only the
  // DIRECTION goes on the line; the absolute reading lives on the card.
  if (c.pressure3h != null && Math.abs(c.pressure3h) >= 0.5) {
    bits.push(`baro ${c.pressure3h > 0 ? '↑' : '↓'}${Math.abs(c.pressure3h).toFixed(1)}mb/3h`);
  }
  // Wind decides whether a bank is fishable at all. Only worth the line once it is blowing.
  if (c.windMph != null && c.windMph >= 8) {
    const dir = c.windDirDeg != null
      ? ['N','NE','E','SE','S','SW','W','NW'][Math.round(((c.windDirDeg % 360) / 45)) % 8] : '';
    bits.push(`${dir}${dir ? ' ' : ''}${Math.round(c.windMph)}${c.gustMph != null && c.gustMph > c.windMph ? `g${Math.round(c.gustMph)}` : ''} mph`);
  }
  if (c.trend24h != null) {
    const d = c.trend24h;
    bits.push(Math.abs(d) < 0.01 ? 'steady 24h'
      : `${d > 0 ? '↑' : '↓'}${Math.abs(d).toFixed(2)}${c.trendUnits ? ` ${c.trendUnits}` : ''}/24h`);
  }
  if (c.waterTempF != null) {
    // A tailwater temperature is the river below the dam. One character rather than silence.
    bits.push(`${c.waterTempF}°F${c.waterTempFrom === 'tailwater' ? '*' : ''}`);
  }
  // A live turbidity reading is a measurement and loses the tilde. The model keeps it.
  // A flood category worth naming. "no_flooding" is the normal state and saying it every day
  // trains you to stop reading the line.
  if (c.floodCategory && !/^no[_ ]?flood/i.test(c.floodCategory)) {
    bits.push(String(c.floodCategory).replace(/_/g, ' '));
  }
  if (c.gaugeOutOfService) bits.push('gauge out of service');
  // GENERATING is the current on a TVA tailwater, so it belongs on the line rather than behind
  // a click. `false` is as useful as `true` here — "not generating" is why nothing is moving.
  if (c.generatingNow === true) bits.push('generating');
  else if (c.generatingNow === false) bits.push('not generating');
  if (c.droughtLevel) bits.push(String(c.droughtLevel.level).toLowerCase());
  if (c.turbidityFnu != null) bits.push(`${c.turbidityFnu} FNU`);
  else if (c.clarity) bits.push(`${c.clarityIsMeasured ? '' : '~'}${c.clarity}`);
  if (c.oxygenMgL != null) bits.push(`${c.oxygenMgL} mg/L O₂`);
  else if (c.oxygenPpm != null) bits.push(`${c.oxygenPpm} ppm O₂`);
  // On an estuary this is the line trout and redfish sit on. Conductance is shown in its own
  // unit rather than converted, so nothing reads as a salinity that was not measured as one.
  if (c.salinityPpt != null) bits.push(`${c.salinityPpt} ppt`);
  else if (c.salinityPsu != null) bits.push(`${c.salinityPsu} psu`);
  else if (c.conductanceUsCm != null) bits.push(`${c.conductanceUsCm.toLocaleString()} µS/cm`);

  // Only a PROJECTION gets a place in the strip. An observed discharge is already the flow
  // number two fields to the left, and printing it again as though it were a schedule is the
  // mistake `kind` exists to prevent.
  if (c.releases && c.releases.kind === 'projected' && c.releases.next) {
    const n = c.releases.next;
    bits.push(`release → ${n.mileMarkerName || n.damName || 'downstream'}`);
  }

  if (!bits.length) {
    return { text: c.pending || 'No source publishes conditions for this water', tone: 'idle' };
  }
  const src = c.levelSource ? c.levelSource.split(' — ')[0] : null;
  return {
    text: bits.join(' · ') + (src ? ` · ${src}` : ''),
    tone: 'ok',
    // The strip cannot carry a caveat, so it carries a mark and the expanded card explains it.
    footnotes: [
      c.waterTempFrom === 'tailwater' ? '* water temperature is from the tailwater gauge, below the dam — not the lake' : null,
      (c.clarity && !c.clarityIsMeasured && c.turbidityFnu == null)
        ? '~ clarity is modelled from rainfall, not measured — absence of data is not clear water' : null,
    ].filter(Boolean),
  };
}
