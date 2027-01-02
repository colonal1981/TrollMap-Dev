/**
 * autopilot-panel.js -- the steering box on the map: connect, see what it is doing, steer it, give it a route.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Built 2026-11-26 from claude/AUTOPILOT_IN_THE_APP_FOR_REVIEW_2026-11-26.md, after the first water test at
 * Second Mill. Ryan: "lets get second mill showing in the app planner tab and make the app changes for the
 * autopilot". His answers in that doc decide the shape:
 *
 *   - THE PANEL SLIDES OUT FROM THE SIDE OF THE MAP and folds to one line: "maybe a popup on the side of the
 *     map... so i can still see the map and the controls... phone screen isn't huge". SINCE 12/21 IT IS A DOCK ALONG
 *     THE BOTTOM that never scrolls (Left / Stop / Right, Fish on, the speed, Hold / Follow / More), with the rest in
 *     More, after a day on Moultrie with the side panel covering the map and Stop a scroll away (see CSS).
 *   - A ROUTE IS ONE LOOP AT A TIME: "route typically has been one lazy loop then there should be a way to
 *     choose to head to the next one maybe... end of the route, popup on phone asking if i am ready to head to
 *     the next leg maybe? select ok and it routes me there over water not over land". So the plan's day is
 *     cut into pieces (autopilot-route.js dayPieces()): each loop, and the runs between them. When a loop
 *     closes the box says LAP and the phone asks; yes sends the run to the next loop, and when the run ends
 *     the loop goes in by itself.
 *   - WHILE IT ASKS, THE BOX KEEPS GOING ROUND: "keep going is fine i guess".
 *   - A LAP WITH ITS TURNS WIDE IS ONE WAY AND CARRIES ON (11/28). Its turn onto the next lap is its own end, so it
 *     cannot close on itself without the sharp turn the plan took out. Asked what the box should do at its end:
 *     "Carry on into the next lap" -- the phone buzzes and says so. "Stay on <lap>" sends the lap closed into itself
 *     with a wide turn (`again`); from there LAP asks as above, and yes goes on along the lap as laid, through the
 *     plan's own turn, into the next (leaveRing()).
 *   - THE DAY'S LAST LAP, WITH NOTHING AFTER IT, GOES ROUND AGAIN, as a loop always did: it goes in to where its ring
 *     starts, and at its end the ring goes in, so the turn where it closes is wide too (a loop day's last loop).
 *   - A RELOAD DOES NOT LOSE THE DAY (11/28): the plan and the piece the box is on are kept on the phone
 *     (kept-day.js) and taken back up, so a lap's end still carries on and the popups still come up. No signal needed.
 *   - POPUPS INSTEAD OF BOUNDARIES (11/28): "we can actually use popups instead of boundaries to tell me where the
 *     casting stops are or speed changes or pretty much any change in the app". A card over the whole app with a
 *     buzz, until Done: the plan's stops, rod, lure and speed changes, lines in and up, shallows and wood, a minute
 *     ahead off the box's GPS (plan-popups.js); and the box's own news. The lap's question is a card too.
 *   - A DROPPED LINK KEEPS STEERING: "keep following". The pause button on the mount is the stop that
 *     always works; the panel just reconnects.
 *   - THE FIRST TEST ROUTE IS TAPPED ON THE MAP: "probably the easiest way to build a route for this test".
 *   - A DAY IN THE AREAS IS SWEEPS (2026-11-30, plan-areas.js): every lap from where the lines go in, one way then the
 *     other. Near a sweep's far end it asks: same side, across, or farther ("just have it offer it up and let me
 *     decide"), with the hour's wind and how much open water it has to build chop in; no answer is same side. Passing
 *     where the lines went in it asks: the other way, another pass the same way, or head in ("this allows me to come
 *     back by the ramp for a decision"); no answer is the other way. In the Android app each comes with buttons on the
 *     phone's notification, so it is answered with TrollMap off the screen (checkSweep()). From 12/5 the far end only
 *     says it is turning back on this side: "Leave the routes as same side for ease and simplicity" (askFarEnd()).
 *   - SEND LOADS, FOLLOW STEERS (12/4): "i want a follow press no matter what after the send... what if it sends the
 *     wrong plan". Send the plan, a piece picked from the list, a tapped route and an Option go in and wait, the panel
 *     saying what is in the box and how far it is; the day's own next pieces and his answers to its cards still follow
 *     at once (sendRoute()).
 *
 *   - THE BOX HOLDS A GPS SPEED (12/13, firmware 12/13p): the box sits in his throttle cable, and asked how it should
 *     set his speed: "Hold a GPS speed (mph)" -- cruise control. "Hold this speed" takes the speed the boat is doing;
 *     a speed can be typed; - and + a tenth of a mph. The box has the throttle only while his lever is a little forward
 *     and his power is on, so the lever back, the key out or his power off stops the motor as always ("When the key is
 *     removed and put back on the throttle has to go back to 0 to reset before it will work again"). The pause button
 *     and "Speed off" hand the throttle back to his lever. A lost link stops it while he steers by hand and not while
 *     the box holds a heading or follows a route ("Keep going, like a route"). Under Adjust: the most throttle it uses,
 *     and his rule against full steering with full throttle ("50% throttle, half steering" to start).
 *   - FOLLOW SETS THE STEERING AND THE SPEED (12/13): "Plan gets loaded checked then follow is pressed and it takes me to
 *     the start of leg 1 or sweep 1... and the speed for the plan is used" (planSpeedNow(), plan-speed.js).
 *   - BACKING STRAIGHT (12/13, firmware 12/13q): "lets build and test the straight in reverse mode", then "hold and
 *     follow is fine... but then i argue we want the box to control the speed in reverse and not me... so it can make it
 *     the easiest on itself". With Hold or Follow on, his lever pulled into reverse (any amount) has the box back the
 *     boat at the speed set under Adjust, the throttle coming up from 2% until the GPS shows it, and keep the bow where
 *     it pointed. Lever out of reverse: the hold or Follow carries on. The hold ending with his lever still in reverse:
 *     the motor stays stopped until it leaves reverse.
 *
 *   - HIS MARKS ON THE ECHOMAP, AND GOING TO ONE (12/26, app 1.11): "why can't i press mark and it get sent to the box...
 *     then i can say goto this waypoint". Mark on the ECHOMAP comes up here with its number (echomap-marks.js), listed at
 *     the top of More, or any waypoint by its number typed. Picking one asks, saying how far, which way and what the chart
 *     says of the water on the way; Follow on that card takes the boat over it on a line. Past it the box holds that heading
 *     and the card offers the route it was on.
 *
 * The box's commands are its own one-letter set (the terminal app still works beside this): H hold, < > ten
 * degrees, + - a step of the rod by hand, S stop, C center, G follow, R rod in, Q clear the route, W<lat>,<lon>; a point, J make it a loop,
 * V say what route it holds; and the speed, U<what><value>; (Uh; hold this speed, Us2.3; hold 2.3 mph, U+; U-; a tenth,
 * Uo; off, Um50; Ui50; Uf50; the most throttle and the steering limit, Ur1.0; the speed it backs at, Ub<lat>,<lon>,<deg>; the ramp he is at and the way out of it). Nothing here steers: the box does, on its own
 * GPS and compass.
 */
import { state } from '../core/state.js';
import { createLink } from './autopilot-ble.js';
import { newStatus, applyLine, bowTrue, offLineText, distText, motorText, holdingText, buttonStep } from '../utils/autopilot-status.js';
// THE RAMP CHECK (12/19, his "The launch check can be done"): cards, no sound but the buzz every card has.
import { newLaunchCheck, feedEcho, feedBox, launchItems, newProblems, launchLine } from '../utils/launch-check.js';
// THE FISH BUTTON (12/19): 1 mph and straight while he reels in the other line; Back to trolling puts back what was going.
import { FISH_MPH, fishOn, fishBack, fishLogLine, fishText, HOVER_CMD } from '../utils/fish-mode.js';
import { dayPieces, thin, routeCommands, leaveRing, loadedText, planName, metres } from '../utils/autopilot-route.js';
import { sweepDue, sweepTurnRoute, windNow, chopSaid, turnHereRoute, sweepHalves, FAR_END_DONE_M } from '../utils/sweep-day.js';
import { keepLine, countLines, saveLogFile } from '../utils/autopilot-log.js';
import { splitBoxClock, createBoxClock, LATE_MS } from '../utils/box-clock.js';
import { GAINS, DAMPINGS, CAPS, nextP, nextD, nextCap, pressesTo, nudgeText } from '../utils/box-settings.js';
import { planPopups, popupsDue, nextAfter, setPopupsLive } from './plan-popups.js';
// WHERE HIS LURES ARE (12/26): "however much line i have out minus about 5 feet", for the line on past a mark.
import { longestLeadFt, timelineOf } from './plan-popups.js';
import { addArch, archLines, archLogLine, rodsFromTimeline, rodsFromSpread } from '../utils/live-fish.js';
import { rodsInWaterNow } from '../utils/in-the-water.js';
import { FISHING_STYLE } from '../data/fishing-style-profile.js';
import { keepDay, keptDay } from '../utils/kept-day.js';
import { downloadGpx, gpxFileName, tappedRouteGpx } from '../utils/gpx-download.js';
import { withHisMarks } from './marks-for-the-unit.js';
import { putBack, saveUnitSnapshot } from './garmin-marks.js';
import { pairBattery, disconnectBattery, batteryState, batteryLine, BATTERY_STALE_MS } from './ble-motor.js';
import { echomapState, echomapLine, echomapWarn, setEchomapEnabled, echomapWantsWifi, askEchomapWifi, echomapMph, echomapMphForBox, markPlaceFrom, PICTURE_STALE_MS } from './echomap-depth.js';
import { legSpeedNear } from '../utils/plan-speed.js';
import { startGPS } from './gps.js';
// THE RAMP'S LINE (12/22): which way the ramp he is at runs, from his own trips, for the box to back him out along.
import { rampLines, rampLineNear, rampCommand } from '../utils/ramp-line.js';
import { loadTrips } from './trip-sonar.js';
// HIS MARKS ON THE ECHOMAP (12/26, app 1.11): the list, and the line to one.
import { loadMarks, saveMarks, marksOn, markName, markRest, numberLast, findMark, goToRoute, goText, wayTo, waterAlong, pastForLures } from '../utils/echomap-marks.js';

const S = {
  open: false, folded: false, built: false, moreOpen: false, moreEl: null, wasFollowing: false,
  status: newStatus(),
  link: null, linkState: 'off', linkWhy: '',
  tapping: false, tapPts: [], tapLoop: true, clickTimer: 0,
  sending: false,
  boxRoute: null,            // { coords, loop, label } -- what was last put in the box from here
  day: null,                 // { pieces, i, stay } -- the plan's day while it is being run; stay: the lap gone round again
  ask: null,                 // { text, sub, yes, no, yesLabel }
  waiters: [],
  msg: '', msgBad: false,
  el: null, layer: null,
  wake: null,
  logCount: 0,
  adjustOpen: false,         // the adjustments fold-out under the steering buttons (11/30)
  clock: createBoxClock(),   // the box's own clock on its lines (box-clock.js, 11/30): when each line really happened
  renderQueued: false,
  // THE POPUPS (plan-popups.js): the plan's, a minute ahead off the box's GPS, and the box's own news. One card at a
  // time, each until Done; `queue` is the rest, `plan` the plan `list` was read from.
  pops: { plan: undefined, list: [], st: { fired: new Set() }, queue: [], showing: null, el: null },
  // THE RAMP CHECK (launch-check.js): started each time the box connects; its items as last worked out.
  lc: null,
  lcItems: [],
  // THE FISH BUTTON (fish-mode.js): {t, was} from the press until Back to trolling.
  fish: null,
  // THE SWEEP BEING FISHED (checkSweep()): which piece, whether its far end and the pass by the start were asked, and
  // what he picked for the pass ('again'; nothing is the other way, and Head in goes in at once).
  sweep: null,
  rest: null,                // the second part of a route sent in two ({i, coords, label}): it goes in at the first part's END
  cards: new Map(),          // the cards with choices, by id, so a button on the phone's notification can answer one
  // THE PLAN'S SPEED (12/13): on from Follow with a plan's day in, off at Speed off; and the last speed it sent the box.
  planSpeed: false,
  planSpeedSent: null,
  trollSent: null,           // the speed last sent on a sweep or lap: the way home's with a rod in the water (homeTrollMph())
  homeFrom: null,            // the piece the way home took the box's speed on, so a later send on it keeps that one
  // HIS OWN SPEED (12/22): {base, mph}, the plan's speed he changed and what he changed it to, for the day.
  hisSpeed: null,
  // THE RAMP'S LINE (12/22, ramp-line.js): his ramps' lines, and what the box was last told since it connected.
  rampLines: [],
  rampSent: null,
  // GOING TO A MARK (12/26): {name, lat, lon, near}, near the closest it has come, in metres; and what the box was on
  // before it, {name, route, rest, sweep} or after a reload {name, piece}, for the way back.
  goTo: null,
  goToNext: null,
  before: null,
  marksAll: false,
};

const $q = (sel) => (S.el && S.el.querySelector(sel)) || (S.moreEl && S.moreEl.querySelector(sel)) || null;
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const map = () => state.MAP || null;
const ll = (c) => [c[1], c[0]];

// ── THE LINK ─────────────────────────────────────────────────────────────────────────────────────

function link() {
  if (!S.link) {
    S.link = createLink({
      onLine,
      onState: (st, why) => {
        S.linkState = st;
        S.linkWhy = why || '';
        // While the box's GPS reaches the popups, the phone's own position notices for the plan keep quiet.
        setPopupsLive(st === 'on');
        if (st === 'on') resumeDay();
        if (st === 'on') { S.rampSent = null; S.status.ramp = null; loadTrips().then((t) => { S.rampLines = rampLines(t); }).catch(() => {}); }
        if (st === 'on') {
          // The ramp check runs from the first connection; a link coming back (or the box restarted to fix something)
          // gives the GPS its minute again, and anything already put up is not put up twice.
          if (!S.lc) S.lc = newLaunchCheck();
          else { S.lc.since = Date.now(); S.lc.gone = null; S.lc.froze = null; }
          say('Connected.');
          // What route does it hold? (It keeps the last one it followed through a power cycle.)
          setTimeout(() => { if (S.linkState === 'on') send('V').catch(() => {}); }, 1800);
        }
        wakeLock();
        render();
      },
    });
  }
  return S.link;
}

function send(text) {
  keepLine(text, 'out');
  return link().send(text);
}

/** Resolves with the first line `test(line)` is true for; or at once when `test(null)` is already true. */
function waitFor(test, ms, what) {
  if (test(null)) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const w = { test, resolve };
    w.timer = setTimeout(() => {
      S.waiters = S.waiters.filter((x) => x !== w);
      reject(new Error(`the box did not answer${what ? ` (${what})` : ''}`));
    }, ms);
    S.waiters.push(w);
  });
}

function onLine(raw) {
  // THE BOX'S OWN CLOCK (11/30): a line that waited in the Bluetooth queue while TrollMap was off the screen is kept at
  // the time it happened, not when it got here; and the plan's popups are not fired off a place already passed.
  const { line, tenths } = splitBoxClock(raw);
  const arrived = Date.now();
  const { t, lateMs } = S.clock.at(tenths, arrived);
  keepLine(line, 'in', t, tenths == null ? null : { bt: tenths, ta: arrived });
  const late = lateMs > LATE_MS;
  const ev = applyLine(S.status, line, t);
  for (const w of [...S.waiters]) {
    if (w.test(line)) {
      clearTimeout(w.timer);
      S.waiters = S.waiters.filter((x) => x !== w);
      w.resolve(line);
    }
  }
  if (ev) onEvent(ev);
  if (S.lc && !late) {
    feedBox(S.lc, S.status, bowTrue(S.status.headingBox), t);
    if (/^(HDG |POT FAULT|SENSORS )/.test(String(line || ''))) checkLaunch(t);
  }
  if (S.goTo && S.status.fix && !late && Number.isFinite(S.goTo.lat)) {
    S.goTo.near = Math.min(Number.isFinite(S.goTo.near) ? S.goTo.near : Infinity, wayTo(S.status, S.goTo).m);
  }
  if (/^HDG /.test(String(line || '')) && S.status.fix && !late) { checkPops(); checkSweep(); boatToApp(t); planSpeedNow(false); tellRamp(); }
  render();
}

/**
 * THE RAMP CHECK, worked out again (each HDG line and every 2 s): a card for each new problem, put in front of the
 * others, and the one-line summary the panel shows under Connect. Ryan, 12/18: "a popup or something that says no gps
 * do not launch... Then all fixes could have been done before getting away from the ramp."
 */
function checkLaunch(now = Date.now()) {
  if (!S.lc || S.linkState !== 'on') return;
  S.lcItems = launchItems(S.lc, S.status, now);
  for (const p of newProblems(S.lc, S.lcItems)) {
    if (p.id === 'sensor') continue;   // a POT FAULT has its own card already (onEvent), not two
    popNow({ kind: 'bad', id: `ramp-${p.id}`, title: `Ramp check: ${p.label.toLowerCase()}`, sub: p.text }, { first: true });
  }
}

/**
 * THE RAMP'S LINE, told to the box by itself once the boat is near a ramp his trips agree on (ramp-line.js), so that
 * with Hold on his lever back takes him out along the ramp whichever way the bow happens to point. Nothing to press:
 * "I can't be pressing buttons on my phone while trying not to hit a dock lol" (12/22). Never sent to a box that has not
 * said it knows it (TSET ... ramp): an older one overruns on it and reads the rest as steering presses.
 */
function tellRamp() {
  if (!S.status.ramp || S.linkState !== 'on' || S.sending) return;
  const l = rampLineNear(S.rampLines, S.status.lat, S.status.lon);
  if (!l) return;
  const cmd = rampCommand(l);
  if (S.rampSent === cmd) return;
  S.rampSent = cmd;
  send(cmd).catch(() => { S.rampSent = null; });
}

/**
 * THE ECHOMAP'S SPEED, TOLD TO THE BOX (12/26, firmware 12/26c), one for each of its fixes while the box holds a speed, so
 * the box holds the speed he sees on the ECHOMAP. Ryan had asked for it on 12/21. Never to a box that has not said it takes
 * it, nor while a route is going in. Kept out of the day's log (one a second): the box's CRUISE line says what it holds.
 * When it stops, for any reason, the box carries on with its own within 3 s.
 */
function tellSpeed() {
  if (!S.status.takesEcho || S.linkState !== 'on' || S.sending || !(S.status.speed && S.status.speed.cruise)) return;
  const ec = echomapState(), nw = ec.track[ec.track.length - 1];
  if (!nw || nw.t === S.echoTold) return;
  const mph = echomapMphForBox(ec);
  if (!Number.isFinite(mph)) return;
  S.echoTold = nw.t;
  Promise.resolve(link().send(`Ue${mph.toFixed(2)};`)).catch(() => {});
}

/**
 * THE FISH BUTTON (12/19). Ryan: "a button on the phone that cuts the throttle to 1mph and keeps me heading straight".
 * The press is the bite's time in the day log ("FISH on" with the ECHOMAP's place, depth and water), which the PC's
 * trip reader reads as a bite. The pause button on the mount stays stop-everything ("keeping the pause button as just the
 * stop everything makes the most sense").
 */
async function fishPress() {
  if (S.linkState !== 'on') { say('Not connected.', true); return; }
  if (S.fish) return;
  noteHisSpeed();   // before Fish on's own slow speed, so his carries on after it
  const f = fishOn(S.status);
  S.fish = { t: Date.now(), was: f.was };
  // A CARD IS NEVER IN THE WAY OF A FISH (12/22, see fitAboveDock()): one with nothing to answer goes, the shoals and wood
  // queued with it go, and the rest waits for Back to trolling. A question stays: it is still his to answer.
  {
    const P = S.pops;
    P.queue = P.queue.filter((p) => p.kind !== 'depth' && p.kind !== 'wood');
    if (P.showing && !P.showing.yes && !P.showing.choices) { P.showing = null; drawPop(); }
  }
  keepLine(fishLogLine(echomapState(), S.status), 'app');
  buzz();
  render();
  try {
    for (const c of f.cmds) await send(c);
    say(`Fish on: ${FISH_MPH.toFixed(1)} mph, going straight. The button again for Hover, again for Back to trolling.`);
  } catch (er) { say(`Fish on was not all sent: ${er.message}`, true); }
}

async function fishBackPress() {
  const fish = S.fish;
  if (!fish) return;
  if (S.linkState !== 'on') { say('Not connected.', true); return; }
  S.fish = null;
  keepLine('FISH off', 'app');
  if (!S.pops.showing) showNextPop();   // the cards held while the fish was on
  // Following a day with the plan's speeds: Follow brings the leg's speed (planSpeedNow on the box's FOLLOW on).
  const planSpeed = !!(S.planSpeed && S.day && fish.was.mode === 'following');
  if (planSpeed) S.planSpeedSent = null;
  render();
  const hovered = !!(S.status.hover && S.status.hover.on);
  try {
    const cmds = fishBack(fish, { planSpeed, s: S.status });
    for (const c of cmds) await send(c);
    // After hover with no speed held before, the motor stays stopped until his lever goes to off (the box's 12/13 rule).
    const lever = hovered && cmds[cmds.length - 1] === 'Uo;' ? ' Your lever to off, then forward, to drive again.' : '';
    say((fish.was.mode === 'following' ? 'Back to trolling: on the route again.' : 'Back to trolling.') + lever);
  } catch (er) { say(`Back to trolling was not all sent: ${er.message}`, true); }
}

/**
 * THE BUTTON AT THE MOUNT (12/30, firmware 12/30a): the next of his Fish on, Hover and Back to trolling, read off what the
 * panel is in, so the button and the phone's own buttons stay in step. Ryan: "Let's make the pause button the fish on
 * button", and "Could a second button press go into hover then a third back to follow?" Each says itself aloud.
 */
function buttonPress() {
  const step = buttonStep(S.fish, !!(S.status.hover && S.status.hover.on));
  if (step === 'fish') fishPress(); else if (step === 'hover') hoverPress(); else fishBackPress();
}

/** HOVER (12/19, firmware 12/19t): the box keeps this spot. A box without it says nothing back. */
async function hoverPress() {
  if (S.linkState !== 'on') { say('Not connected.', true); return; }
  try {
    const answer = waitFor((l) => l != null && /^(HOVER on|NO:)/.test(l), 3000, 'Hover');
    await send(HOVER_CMD);
    await answer;
  } catch (er) {
    say(/did not answer/.test(er.message) ? "The box didn't answer Hover: it needs the 12/19 update." : er.message, true);
  }
}

/** The boat's place, once a minute, to the Android app's weather watch (11/30): alerts for where he is, not only the ramp. */
let lastBoatToApp = 0;
function boatToApp(t) {
  const N = typeof window !== 'undefined' ? window.TrollMapNative : null;
  if (!N || !N.setBoatPosition || t - lastBoatToApp < 60e3) return;
  lastBoatToApp = t;
  try { N.setBoatPosition(S.status.lat, S.status.lon); } catch { /* an older app */ }
}

function buzz() { try { navigator.vibrate && navigator.vibrate([250, 120, 250]); } catch { /* none */ } }

/**
 * THE PLAN'S SPEED (12/13). Ryan: "just have the follow button set speed and steering. Plan gets loaded checked then
 * follow is pressed and it takes me to the start of leg 1 or sweep 1... and the speed for the plan is used." Follow
 * with the day in turns it on; each start of following (Follow, the pause pressed again, the day's next piece) sends the
 * box the speed of the leg it steers, and while the box holds a speed, coming onto a leg with another speed sends that
 * one (plan-speed.js). Between the plan's changes a - or + of his stays. "Speed off" turns it off until Follow again.
 *
 * HIS OWN SPEED CARRIES ON (12/22, Wateree). He had the box at 2.0 from 11:26; at 12:14 the way back of lap 1 went in
 * and the plan's 1.8 with it, and he pressed + twice again. Asked whether a speed he sets should carry to the next leg:
 * "Probably". So a speed he set (+, - or typed) on legs the plan calls X goes in again on the next leg the plan calls X;
 * a leg the plan calls something else (a run at 3.5) gets the plan's. For the day: a new day starts on the plan's.
 */
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.05;

/**
 * THE WAY HOME AT THE TROLL'S SPEED WHILE A ROD IS IN THE WATER (1/2/27). Ryan, 1/1 on Wateree, after Head in put the
 * way home in at 3.5: "Plus I plan on trolling back so I had to decrease the speed back down" (17 taps). So while the
 * In the water card has a rod ticked, the way home goes at the speed the troll was going at (the box's, if it is holding
 * one, else the last one sent on a sweep or lap); with none ticked, the run's own speed as before. Null when it does not
 * apply: not the way home, no rod in the water, or no troll before it today.
 */
function homeTrollMph(cur) {
  if (!cur || cur.kind !== 'run' || cur.name !== 'The way home' || S.trollSent == null || !rodsInWaterNow().length) return null;
  const sp = (S.status && S.status.speed) || {};
  const last = S.day && S.day.pieces[S.day.i - 1];
  return !S.fish && sp.cruise && Number.isFinite(sp.setMph) && S.homeFrom !== S.day.i && last && last.kind === 'loop'
    ? sp.setMph : S.trollSent;
}

/** The box holding a speed other than the plan's last: his. Not while Fish on has its own slow speed in, nor on the way home trolled. */
function noteHisSpeed() {
  const sp = (S.status && S.status.speed) || {};
  if (S.fish || !sp.cruise || !Number.isFinite(sp.setMph) || !Number.isFinite(S.planSpeedSent)) return;
  if (S.day && homeTrollMph(S.day.pieces[S.day.i]) != null) return;
  if (!near(sp.setMph, S.planSpeedSent)) S.hisSpeed = { base: S.planSpeedSent, mph: sp.setMph };
  else if (S.hisSpeed && near(S.hisSpeed.base, S.planSpeedSent)) S.hisSpeed = null;   // he put it back to the plan's
}

function planSpeedNow(start) {
  if (!S.planSpeed || !S.day || S.goTo || S.linkState !== 'on') return;   // off to a mark: the speed stays as it is
  const s = S.status;
  if (!start && s.mode !== 'following') return;
  const cur = S.day.pieces[S.day.i];
  const mph = legSpeedNear(S.day.plan || window._planV2, cur && cur.legIds,
                           { lat: s.lat, lon: s.lon, courseDeg: s.courseDeg });
  if (mph == null) return;
  noteHisSpeed();
  if (!start && (!(s.speed && s.speed.cruise) || mph === S.planSpeedSent)) return;
  S.planSpeedSent = mph;
  const his = S.hisSpeed && near(S.hisSpeed.base, mph) ? S.hisSpeed.mph : null;
  let out = his != null ? his : mph;
  const home = homeTrollMph(cur);
  if (home != null) { out = home; S.trollSent = home; S.homeFrom = S.day.i; }
  else if (cur && cur.kind === 'loop') S.trollSent = out;
  send(`Us${out.toFixed(1)};`).catch((er) => say(`The plan's speed was not sent: ${er.message}`, true));
}

function onEvent(ev) {
  const day = S.day;
  const cur = day && day.pieces[day.i];
  const next = day && day.pieces[day.i + 1];
  if (ev.type === 'lap') {
    if (cur && cur.kind === 'loop' && next && !popAsking()) {
      // Off a lap gone round again: on along the lap as laid, through the plan's own wide turn, into the next one.
      const staying = day.stay === day.i;
      popNow({ kind: 'ask', title: `${cur.name} is done`, sub: 'Ready for the next leg?',
               lines: [`${next.name}, ${distText(next.lengthM)}`],
               note: `Until you say, it keeps going round ${cur.name.toLowerCase()}.`,
               yesLabel: 'Yes, go', yes: () => startPiece(day.i + 1, staying ? { coords: leaveRing(cur, next) } : {}) });
    } else say('Lap done. Going round again.');
  } else if (ev.type === 'end' && S.goTo) {
    pastMark();
  } else if (ev.type === 'end') {
    // THE FIRST PART'S END: the way back goes in (a sweep's far end, or a turn come round onto the way back). After a
    // reload nothing is kept, so a sweep that ends near its far end is taken as its way out ending (sweepHalves()).
    let rest = S.rest && day && S.rest.i === day.i ? S.rest : null;
    if (!rest && cur && cur.sweep && Number.isFinite(S.status.lat) && Number.isFinite(S.status.lon)
        && metres([S.status.lon, S.status.lat], cur.sweep.farEnd) <= FAR_END_DONE_M) {
      const h = sweepHalves(cur);
      if (h) rest = { i: day.i, coords: h.back, label: `${cur.name}, the way back` };
    }
    if (rest) {
      S.rest = null;
      if (S.sweep && S.sweep.i === day.i) S.sweep.far = true;
      say(`${cur.name}: on onto the way back.`);
      sendRoute(rest.coords, { loop: false, label: rest.label }).catch((e) => say(`${rest.label} not sent: ${e.message}`, true));
      return;
    }
    const picked = cur && cur.sweep && S.sweep && S.sweep.i === day.i ? S.sweep.choice : null;
    if (picked === 'again') {
      say(`${cur.name} done. Another pass the same way, as you said.`);
      startPiece(day.i);
      popNow({ kind: 'note', title: 'Another pass the same way', sub: cur.name });
    } else if (cur && cur.kind === 'loop' && next) {
      // A LAP FISHED ONE WAY CARRIES ON INTO THE NEXT. Ryan, 11/28, asked what the box should do at a lap's end now
      // its turns are wide: "Carry on into the next lap". The next one starts where this one ended, going the same
      // way, so there is no turn; holding the heading would run him off the end of the plan with a fish on.
      say(`${cur.name} done. On into ${next.name}.`);
      startPiece(day.i + 1);
      popNow({ kind: 'note', title: `${cur.name} done`, sub: `On into ${next.name}` });
    } else if (cur && cur.kind === 'loop' && !next && cur.toRing) {
      // THE DAY'S LAST LAP GOES ROUND AGAIN, as a loop with nothing after it always did, on its ring: from where the
      // boat is, so the turn where the lap closes is a wide one too (dayPieces()).
      say(`${cur.name} done. Going round it again until you say.`);
      dropPopAsks();
      stayOnPiece();
      popNow({ kind: 'note', title: `${cur.name} done`, sub: 'Going round it again until you say' });
    } else if (cur && cur.kind === 'run' && next) {
      if (next.kind === 'loop') { say(`${cur.name} done. Putting ${next.name} in.`); startPiece(day.i + 1); }
      else popNow({ kind: 'ask', title: `${cur.name} is done`, sub: `Next: ${next.name}, ${distText(next.lengthM)}`, yesLabel: 'Go', yes: () => startPiece(day.i + 1) });
    } else { say('End of the route. Holding the last heading.'); popNow({ kind: 'note', title: 'End of the route', sub: 'Holding the last heading' }); }
  } else if (ev.type === 'no') say(`The box said no: ${ev.text}`, true);
  // A FULL STOP with a route kept (12/30: his lever to off, or the button with no phone): Follow rejoins it.
  else if (ev.type === 'paused') say(`Stopped: ${ev.text.replace(/^HOLD off: /, '').replace(/ \(.*\)$/, '')}. Follow rejoins the route.`);
  else if (ev.type === 'button') buttonPress();
  else if (ev.type === 'hold-off') { if (!/^HOLD off: hover/.test(ev.text)) say(ev.text.replace(/^HOLD off: /, 'Steering off: ')); }
  // A SNAG (12/23): the motor is stopped already, so the card says that first. Ahead of anything showing, as a fault is.
  else if (ev.type === 'snag') {
    say('Snag? The motor is stopped. Your lever to off, then it drives.', true);
    popNow({ kind: 'bad', title: 'Snag? Motor stopped', sub: 'Something pulled the bow round hard. Your lever to off, then it drives. '
      + 'Follow when you are clear.' }, { first: true });
    buzz();
  }
  // HOVER (12/19): its pushes end their own holds ("HOLD off: hover..."), said by its own lines instead.
  else if (ev.type === 'hover-on') say('Hovering: the motor stays stopped near this spot and pushes back slowly if you drift. Your lever to off stops it.');
  else if (ev.type === 'hover-off') { say(ev.text.replace(/^HOVER off: /, 'Hover off: ')); buzz(); }
  // THE SLOW THROTTLE TEST (12/28c): each line as it comes; its end other than "done" in red.
  else if (ev.type === 'slow') say(ev.text.replace(/^SLOW /, 'Slow throttle test '), /^SLOW off: (?!done)/.test(ev.text));
  else if (ev.type === 'hover') say(ev.text.replace(/^HOVER /, 'Hover: '), /^HOVER (not getting|no GPS|can't)/.test(ev.text));
  else if (ev.type === 'fault') {
    say(`${ev.text} -- check the rod's wiring.`, true);
    popNow({ kind: 'bad', title: 'Steering fault', sub: `${ev.text} -- check the rod's wiring: the plug on the yellow wire `
      + 'first (12/18 in the garage it was that crimp)' }, { first: true });
  }
  else if (ev.type === 'wp-bad') say(`The box refused a point (${ev.text}).`, true);
  else if (ev.type === 'follow-on') planSpeedNow(true);
  else if (ev.type === 'cruise-on') say(`Holding ${S.status.speed && S.status.speed.setMph != null ? S.status.speed.setMph.toFixed(1) : '--'} mph. The box has the throttle while your lever is a little forward.`);
  else if (ev.type === 'cruise-off') { say(ev.text.replace(/^CRUISE off: /, 'Speed off: ')); buzz(); }
  else if (ev.type === 'cruise') say(ev.text.replace(/^CRUISE /, 'Speed: '), /^CRUISE (waiting|no GPS|top|bottom)/.test(ev.text));
  else if (ev.type === 'limit') say(ev.text.replace(/^LIMIT /, 'Steering limit: '));
  else if (ev.type === 'rev-on') say(`${S.status.reverse && S.status.reverse.rampOut != null ? `Backing out along the ramp's line (${S.status.reverse.rampOut}\u00b0)` : 'Backing straight'} at ${S.status.reverse && S.status.reverse.setMph != null ? S.status.reverse.setMph.toFixed(1) : '--'} mph. The box has the reverse throttle; your lever out of reverse stops it.`);
  else if (ev.type === 'rev-off') say(ev.text.replace(/^REV off: /, 'Backing off: '));
  else if (ev.type === 'rev-stopped') { say('Backing stopped: the motor stays stopped until your lever leaves reverse.', true); buzz(); }
  else if (ev.type === 'rev') say(ev.text.replace(/^REV /, 'Backing: '), /^REV (no GPS|the bow is)/.test(ev.text));
  else if (ev.type === 'ramp') say(`This ramp's line is in the box (out ${S.status.ramp.outDeg}\u00b0). With Hold on, your lever back takes you out along it.`);
  else if (ev.type === 'ramp-bad') say('The box refused the ramp\'s line. It will back straight on where the bow points.', true);
  else if (ev.type === 'compass') say(ev.text, /^(not a full|fit |BOW bad|[KL] is learning)/.test(ev.text));
}

// ── ROUTES ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Put a route in the box and, unless `follow` is false, start following it. Points go at most 8 ahead of the box's "WP n".
 *
 * SEND LOADS, FOLLOW STEERS (12/4), for what he starts himself: `follow: false` puts the route in and stops there. His
 * garage test sent the plan 58 km from it and the box turned for sweep 1 at once ("it tried to get me to sweep 1 lol");
 * then: "i want a follow press no matter what after the send... what if it sends the wrong plan or something... then does
 * it try to steer me somewhere else?" So Send the plan, a piece picked from the list, a tapped route and an Option go in
 * and wait, the panel saying what is in the box and how far it is; Follow steers. What the day does on its own once he is
 * following (a lap carrying on into the next, a run into its loop, going round again) and his answers to its cards (Turn
 * here, Across, Farther, Go, another pass, Head in) still follow at once: those come with lines out, the phone maybe in a
 * pocket, and on 11/28 he chose "Carry on into the next lap" so the end of a lap does not leave him on a held heading.
 * Sending clears the box's route first ("Q"); a box following something drops to holding its heading there, not a turn.
 */
async function sendRoute(coords, { loop, label, follow = true, of = '' }) {
  if (S.linkState !== 'on') throw new Error('not connected');
  const pts = thin(coords, { loop });
  if (pts.length < 2) throw new Error('a route needs two points or more');
  S.sending = true;
  S.rest = null;
  S.goTo = S.goToNext;      // set by goToMark(); any other route sent ends going to a mark
  S.goToNext = null;
  if (!S.goTo) S.before = null;
  render();
  try {
    say(`Sending ${label}: ${pts.length} points…`);
    const cmds = routeCommands(pts, { loop });
    const cleared = waitFor((l) => l != null && /^ROUTE cleared/.test(l), 5000, 'clear');
    await send('Q');
    await cleared;
    let sent = 0;
    for (const c of cmds.slice(1)) {
      if (c[0] === 'W') {
        if (sent - S.status.wpAck >= 8) await waitFor(() => sent - S.status.wpAck < 8, 6000, `point ${sent - 7}`);
        await send(c);
        sent += 1;
        if (sent % 20 === 0) say(`Sending ${label}: ${sent} of ${pts.length} points…`);
      } else if (c === 'V') {
        await waitFor(() => S.status.wpAck >= sent, 8000, 'the last point');
        const held = waitFor((l) => l != null && /^ROUTE \d+ points/.test(l), 5000, 'the route');
        await send('V');
        await held;
      } else await send(c);
    }
    if (S.status.route.n !== pts.length || S.status.route.loop !== !!loop) {
      throw new Error(`the box holds ${S.status.route.n} of ${pts.length} points`);
    }
    S.boxRoute = { coords: pts, loop: !!loop, label };
    drawRoute();
    if (!follow) {
      say(loadedText(S.status, coords, label, of));
      return;
    }
    const go = waitFor((l) => l != null && (/^FOLLOW on:/.test(l) || /^NO: /.test(l)), 6000, 'follow');
    await send('G');
    const r = await go;
    if (/^NO: /.test(r)) throw new Error(r.slice(4));
    say(`Following ${label}.`);
  } finally {
    S.sending = false;
    render();
  }
}

/**
 * THE GPX FOR THE ECHOMAP, saved to the phone as the plan goes to the box (gpx-download.js). Ryan, 11/29: "the button
 * that sends the plan to autopilot" should "also download the gpx", and "i use activecaptain to import it from my phone so
 * it just needs to be saved to my device". Called in the tap itself, before anything waits, so the phone's browser
 * treats it as his download.
 */
function saveGpxForUnit() {
  if (!dayPieces(window._planV2).length) return null;
  // HIS OWN MARKS ON THE DAY'S WATER GO IN TOO (1/1/27, marks-for-the-unit.js): "when I hit send the plan the gpx I get
  // can have all those previous points and the new from the plan?". Only the file; the map is left as it is.
  const data = withHisMarks(state.DATA, window._planV2);
  const marks = (data.waypoints || []).filter((w) => w && w.hisMark).length;
  const name = downloadGpx(data, gpxFileName(window._planV2));
  // Once in a file they count as back on the unit, so the next file does not carry them again (garmin-marks putBack()).
  if (name && marks && state.UNIT_MARKS_SEEN) {
    state.UNIT_MARKS_SEEN = putBack(state.UNIT_MARKS_SEEN, data.waypoints);
    saveUnitSnapshot(state.UNIT_MARKS_SEEN);
  }
  const more = marks ? `, with ${marks} of your marks on this water that the ECHOMAP no longer has` : '';
  if (name) say(`${name} saved to the phone for ActiveCaptain${more}.`);
  return name;
}

/**
 * SEND, ONE BUTTON (12/18). Ryan, of Send the plan beside Send N points: "that would make sense to combine them then you
 * wouldn't need a save button either since the send button would also download it?" With points tapped on the map it
 * sends those; with none, the plan. Either way the GPX is saved first, in the tap. With no box connected (a route laid
 * at home on the PC) it is only saved, and the panel says so.
 */
function sendWhatIsOnTheMap() {
  const tapped = S.tapping || S.tapPts.length > 0;
  if (tapped && S.tapPts.length < 2) { say('Tap two points or more on the water first.', true); return; }
  const saved = tapped ? saveTapped() : saveGpxForUnit();
  if (S.linkState === 'on') { if (tapped) sendTapped(); else startDay(); return; }
  say(`${saved ? `${saved} saved to Downloads. ` : ''}Not sent: not connected to the box.`, true);
}

function startDay() {
  const pieces = dayPieces(window._planV2);
  if (!pieces.length) { say('No plan on the map to send. Build one, or tap a route.', true); return; }
  S.day = { pieces, i: 0, plan: window._planV2 };
  S.hisSpeed = null;   // a new day starts on the plan's speeds
  S.trollSent = null;
  S.homeFrom = null;
  startPiece(0, { follow: false });
}

/**
 * AFTER A RELOAD, THE DAY TAKES UP WHERE IT WAS (kept-day.js). The box kept steering the piece it held; the phone had
 * forgotten which piece that was, so at its end nothing sent the next one. The plan comes back from the phone and so
 * does the piece, for the same plan and the same day; then a lap's end carries on as it did. Ryan, 11/28: "you are
 * just now telling me that if my phone reloads i have to hope to have signal to get it to steer?"
 */
async function resumeDay() {
  if (S.day || !window._planV2) return;
  const plan = window._planV2;
  const k = await keptDay(plan);
  if (!k || S.day || window._planV2 !== plan) return;
  const pieces = dayPieces(plan);
  if (!pieces[k.i]) return;
  S.day = { pieces, i: k.i, stay: k.stay === k.i ? k.i : null, plan };
  if (k.away) {              // the box was on its way to a mark: its end is not the piece's end
    S.goTo = { name: k.away };
    S.before = { name: pieces[k.i].name, piece: k.i };
    say(`The box is going to ${k.away}. The day is on ${pieces[k.i].name}.`);
    render();
    return;
  }
  say(`Back on ${pieces[k.i].name} of the plan${S.day.stay != null ? ', going round it' : ''}. It carries on from there.`);
  render();
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('trollmap:plan-back', () => resumeDay());

/**
 * Put piece `i` of the day in the box: as laid, or `o.coords` (the way off a lap gone round again into this one).
 * `o.follow: false` (Send the plan, a piece picked from the list) puts it in without steering: Follow does that.
 */
async function startPiece(i, o = {}) {
  if (!S.day || !S.day.pieces[i]) return;
  S.day.i = i;
  S.day.stay = null;
  S.ask = null;
  S.sweep = S.day.pieces[i] && S.day.pieces[i].sweep ? { i, far: false, ramp: false, choice: null } : null;
  dropPopAsks();
  keepDay(window._planV2, S.day);
  const p = S.day.pieces[i];
  render();
  // A sweep goes in as its way out; its way back goes in at the far end (sweepHalves(), 12/5).
  const halves = !o.coords && p.sweep ? sweepHalves(p) : null;
  try {
    await sendRoute(o.coords || (halves ? halves.out : p.coords), { loop: p.kind === 'loop' && p.closed !== false, label: p.name,
                                            follow: o.follow !== false, of: o.follow === false ? planName(window._planV2) : '' });
    if (halves) S.rest = { i, coords: halves.back, label: `${p.name}, the way back` };
  } catch (e) { say(`${p.name} not sent: ${e.message}`, true); }
  if (p.sweep) offerTurnHere(i, p);
}

// ── TURN HERE (12/1) ─────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * On the way out of a sweep, Turn here: on the panel, and on the phone's notification in the Android app, so it can be
 * pressed with TrollMap in a pocket. A card kept by id (answerCard()), never popped on the screen: the panel has the
 * button. Asked of nothing; offered.
 */
function offerTurnHere(i, p) {
  const id = `turn-${i}-${Date.now().toString(36)}`;
  S.cards.set(id, { kind: 'offer', id, piece: i, what: 'turn' });
  if (S.cards.size > 20) S.cards.delete(S.cards.keys().next().value);
  const n = typeof window !== 'undefined' ? window.__tmNative : null;
  if (n && typeof n.notify === 'function') {
    n.notify(`turn-${i}`, `${p.name}: on the way out`, 'Turn here: over his width and back beside it, from where the boat is',
             false, [{ id: `${id}|turn`, label: 'Turn here' }]);
  }
}

/**
 * TURN HERE: from where the boat is, on a little, round his turn's width, and in onto the sweep's own way back (sweep-day.js
 * turnHereRoute()), the turn's water checked on the chart when the map has the lake's (plan-held.js corridorOf()). It goes
 * in in place of the rest of the sweep; the pass by where the lines went in is asked as usual. The box is not changed:
 * after a pause it still picks the route up by distance (his call, 12/1).
 */
async function turnHere() {
  const d = S.day, p = d && d.pieces[d.i], sw = p && p.sweep, s = S.status;
  if (!sw) { say('Turn here: the box is not on a sweep.', true); return; }
  if (S.goTo) { say(`Turn here: the box is going to ${S.goTo.name}, not on the sweep.`, true); return; }
  if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) { say('Turn here: no GPS fix from the box yet.', true); return; }
  const st = S.sweep && S.sweep.i === d.i ? S.sweep : (S.sweep = { i: d.i, far: false, ramp: false, choice: null });
  if (st.far) { say(`${p.name}: already past its far end, on the way back.`); return; }
  const boat = [s.lon, s.lat];
  let r = turnHereRoute(p, boat);
  if (!r) { say('Turn here: this sweep has no way back to join.', true); return; }
  // THE CHART UNDER THE TURN, when the map has the lake's (supplemental-layers.js)
  const floor = Number.isFinite(sw.floorFt) ? sw.floorFt : null;
  if (floor != null) {
    try {
      const gj = (await import('./supplemental-layers.js')).getDepthAreaGeoJSON();
      if (gj && Array.isArray(gj.features) && gj.features.length) {
        const { corridorOf } = await import('./plan-held.js');
        const C = corridorOf(gj.features, [r.coords.slice(0, 80)], { padM: 250 });
        r = turnHereRoute(p, boat, { okAt: (pt) => C.shallowAt(pt) >= floor }) || r;
      }
    } catch (_) { /* no chart: the turn as laid, unchecked */ }
  }
  try {
    // the turn first, onto the way back; the rest of the way back at its end (the box would join the way back beside it)
    const two = Number.isInteger(r.joinAt) && r.joinAt > 1 && r.joinAt < r.coords.length - 1;
    await sendRoute(two ? r.coords.slice(0, r.joinAt + 1) : r.coords, { loop: false, label: `${p.name}, turned here` });
    if (two) S.rest = { i: d.i, coords: r.coords.slice(r.joinAt), label: `${p.name}, the way back` };
    st.far = true;                 // the far end is behind it now: the pass by where the lines went in is asked next
    say(`${p.name}: turned here, ${r.acrossM} m across, back beside it.`
      + `${r.checked ? '' : ' No chart on the map here, so the turn\'s water was not checked: watch it.'}`);
  } catch (e) { say(`Turn here not sent: ${e.message}`, true); }
  render();
}

/**
 * STAY ON THIS LAP: the lap closed into itself with a wide turn (`again`, plan-areas.js), round until he says. The box
 * joins it on the line nearest the boat, which is the lap he is on. Ryan, 11/28: "Carry on into the next lap" -- and
 * to stay on a lap that is producing, a tap.
 */
async function stayOnPiece() {
  const day = S.day;
  const p = day && day.pieces[day.i];
  if (!p || !p.again) return;
  try {
    await sendRoute(p.again, { loop: true, label: `${p.name}, round again` });
    day.stay = day.i;
    keepDay(window._planV2, day);
    say(`Going round ${p.name.toLowerCase()} until you say. At each lap it asks.`);
  } catch (e) { say(`${p.name} not sent again: ${e.message}`, true); }
  render();
}

// ── GOING TO A MARK (12/26) ──────────────────────────────────────────────────────────────────────

/** The chart under a route, when the map has the lake's (as turnHere()); null without it. */
async function chartUnder(coords) {
  try {
    const gj = (await import('./supplemental-layers.js')).getDepthAreaGeoJSON();
    if (!gj || !Array.isArray(gj.features) || !gj.features.length) return null;
    const { corridorOf } = await import('./plan-held.js');
    const far = metres(coords[0], coords[coords.length - 1]) > 1500;
    const C = corridorOf(gj.features, [coords], { padM: 100, ...(far ? { cellM: 15 } : {}) });
    return waterAlong(coords, (pt) => C.shallowAt(pt));
  } catch (e) { console.warn('[autopilot] the chart on the way to a mark:', e.message); return null; }
}

/**
 * HIS LINE OUT FOR A MARK: the longest in the day's plan (his most, 120 ft, with none), and never less than five colours
 * (12/30). On Moultrie he ran the A-rig on 4-5 colours (his "Yep it's out on 5 colors right now"; about 10 m a colour),
 * and the card said his lures were over 0081 on the plan's 120 ft while they were still up to about 40 ft short. Put to
 * him: the line runs on past far enough for 5 colours and the card names no length. His: "That works.... But the fish
 * were actually before the mark so it works out... Which makes sense because it takes me a few seconds to press mark".
 */
const FIVE_COLOURS_FT = Math.round(5 * 10 * 3.28084);
function leadForMark() {
  const plan = (S.day && S.day.plan) || window._planV2;
  return Math.max(longestLeadFt(plan) || FISHING_STYLE.rigging.maxLeadFt, FIVE_COLOURS_FT);
}

/** The way there from where the boat is now, the way it is going now, on past it until his lures have been over it. */
function wayToMark(m) {
  const s = S.status;
  const course = s.mph != null && s.mph >= 0.5 && Number.isFinite(s.courseDeg) ? s.courseDeg : bowTrue(s.headingBox);
  return goToRoute({ lat: s.lat, lon: s.lon }, course, m,
                   { pastM: pastForLures(leadForMark(), FISHING_STYLE.rigging.rodsForwardFt) });
}

/**
 * GO TO A MARK HE PICKED: a card first (how far, which way, the water on the way), and Follow on it steers: "i want a
 * follow press no matter what after the send". The line is laid again at the press, from where the boat is by then.
 */
async function askGoTo(m) {
  const s = S.status, name = markName(m);
  if (S.linkState !== 'on') { say('Not connected to the box.', true); return; }
  if (!Number.isFinite(m.lat) || !Number.isFinite(m.lon)) { say(`${name} has no place: the ECHOMAP had no GPS when it was marked.`, true); return; }
  if (!s.fix || !Number.isFinite(s.lat)) { say(`Go to ${name}: no GPS fix from the box yet.`, true); return; }
  const r = wayToMark(m);
  if (!r) { say(`You are on ${name} already.`); return; }
  say(`Looking at the water on the way to ${name}…`);
  const water = await chartUnder(r);
  S.moreOpen = false;
  say('');
  ask({ text: `Go to ${name}?`, sub: goText(wayTo(s, m), m, water), yesLabel: 'Follow', yes: () => goToMark(m) });
}

async function goToMark(m) {
  const name = markName(m), r = wayToMark(m);
  if (!r) { say(`You are on ${name} already.`); return; }
  // what it was on, for the way back: kept from the first mark when he goes from one to another
  if (!S.goTo && !S.before) {
    const b = S.boxRoute, name0 = S.day ? S.day.pieces[S.day.i].name : b && b.label;
    if (b && !b.mark && (S.status.mode === 'following' || S.day)) S.before = { name: name0, route: b, rest: S.rest, sweep: S.sweep };
    else if (S.day) S.before = { name: name0, piece: S.day.i };
  }
  S.goToNext = { name, lat: m.lat, lon: m.lon, leadFt: leadForMark() };
  dropPopAsks();
  keepDay(window._planV2, S.day ? { ...S.day, away: name } : null);
  try {
    await sendRoute(r, { loop: false, label: `the line to ${name}` });
    if (S.boxRoute) S.boxRoute.mark = true;
  } catch (e) { S.goTo = null; say(`Not going to ${name}: ${e.message}`, true); }
}

/**
 * The end of the line to a mark, far enough past it that his lures have been over it (wayToMark()): the box holds its
 * heading; what it was on before is offered. Go to it again needs no wait: the lures are past it.
 */
function pastMark() {
  const g = S.goTo, b = S.before;
  S.goTo = null;
  const near = Number.isFinite(g.near) ? `Closest ${Math.round(g.near * 3.28084)} ft. ` : '';
  const lures = 'Your lures should be over it now. ';   // no length: his line out is his guess (12/30)
  say(`Past ${g.name}. ${near}${lures}Holding this heading.`);
  popNow({ kind: b ? 'ask' : 'note', title: `Past ${g.name}`, sub: `${near}${lures}Holding this heading`,
           ...(b ? { yesLabel: `Back on ${b.name}`, yes: () => backToRoute() } : {}) });
}

/** Back onto what the box was on before the mark: the box joins it on the line nearest the boat. */
async function backToRoute() {
  const b = S.before;
  if (!b) return;
  if (!b.route) { await startPiece(b.piece); return; }
  try {
    await sendRoute(b.route.coords, { loop: b.route.loop, label: b.route.label });
    S.rest = b.rest;
    S.sweep = b.sweep;
    keepDay(window._planV2, S.day);
  } catch (e) { S.before = b; say(`${b.name} not sent: ${e.message}`, true); }
  render();
}

/** A mark just made on the ECHOMAP: said, felt, and on the map. */
/**
 * THE FISH BY THE ARCH (12/28, app 1.12). Ryan: "Biggest thing is an exact depth for the fish and whether or not we think
 * my baits are in range". Each fish from the app is set beside the baits he has out: the lap's rods when the box is on
 * the day, else the plan's, else the Spread tab's; at the ECHOMAP's speed (the box's without it) when it came in, which
 * is about a minute after the boat went over it (live-fish.js). It goes in the day's log at the time the boat went over.
 */
function rodsNow() {
  // WHAT HE SAYS IS IN THE WATER TODAY comes first (12/31, the "Tied on now" list's ticks and line out, in-the-water.js).
  const wet = rodsInWaterNow();
  if (wet.length) return wet;
  const plan = (S.day && S.day.plan) || (typeof window !== 'undefined' ? window._planV2 : null);
  const tl = timelineOf(plan);
  if (tl.length) {
    const cur = S.day && S.day.pieces[S.day.i];
    const rods = rodsFromTimeline(tl, cur && Array.isArray(cur.legIds) ? new Set(cur.legIds) : null);
    if (rods.length) return rods;
  }
  return rodsFromSpread(state.SPREAD);
}

function onArch(ev) {
  const mph = echomapMph(8) ?? (Number.isFinite(S.status.mph) ? S.status.mph : null);
  const a = addArch(ev, { mph, rods: rodsNow() });
  if (!a) return;
  keepLine(archLogLine(a), 'in', a.t);
  render();
}

function onMark(m) {
  drawMarks();
  if (m && Date.now() - m.t < 60000) { say(`${markName(m)} from the ECHOMAP is in TrollMap.`); buzz(); }
  render();
}

/** The number typed in More: the waypoint by that number, from the marks or the GPX on the map. */
function typedMark() {
  const box = $q('[data-ap="mark-no"]');
  return { box, text: box ? String(box.value).trim() : '' };
}

async function sendTapped() {
  if (S.tapPts.length < 2) { say('Tap two points or more on the water first.', true); return; }
  S.day = null;
  keepDay(window._planV2, null);
  try {
    await sendRoute(S.tapPts, { loop: S.tapLoop, label: `The tapped route (${S.tapPts.length} points)`, follow: false });
    setTapping(false);
  } catch (e) { say(`Not sent: ${e.message}`, true); }
}

/**
 * THE TAPPED ROUTE AS A GPX (12/18), in Downloads, to send for a check or load on the ECHOMAP through ActiveCaptain.
 * Saved by Send (sendWhatIsOnTheMap), in the tap itself, so the phone treats it as his download. Returns the file's name.
 */
function saveTapped() {
  const { data, name } = tappedRouteGpx(S.tapPts, { loop: S.tapLoop });
  return downloadGpx(data, name);
}

/** Option 2, 3... of an options day: each is laid from the ramp and back, so it goes in as a loop. */
function optionTracks() {
  return ((state.DATA && state.DATA.tracks) || []).filter((t) => t && t.option > 1 && Array.isArray(t.pts) && t.pts.length > 1);
}

async function sendOption(n) {
  const t = optionTracks().find((x) => x.option === n);
  if (!t) return;
  S.day = null;
  keepDay(window._planV2, null);
  const coords = t.pts.map((p) => (Array.isArray(p) ? [p[1], p[0]] : [p.lon, p.lat]));
  try { await sendRoute(coords, { loop: true, label: `Option ${n}`, follow: false }); } catch (e) { say(`Option ${n} not sent: ${e.message}`, true); }
}

// ── TAPPING A ROUTE ──────────────────────────────────────────────────────────────────────────────

function setTapping(on) {
  S.tapping = !!on;
  // loop-on-map.js reads this so a tap for a route point is not also a turn for the loop.
  window.autopilotTapping = S.tapping;
  if (on) say('Tap the water for each point, in order. Two or more.');
  drawTap();
  render();
}

function onMapClick(e) {
  if (!S.tapping) return;
  if (document.getElementById('editMode')?.value === 'add') return;   // adding a waypoint
  clearTimeout(S.clickTimer);
  // A double tap zooms; it is not two points.
  S.clickTimer = setTimeout(() => {
    S.tapPts.push([e.latlng.lng, e.latlng.lat]);
    drawTap();
    render();
  }, 260);
}

// ── THE MAP ──────────────────────────────────────────────────────────────────────────────────────

let routeLayer = null;
let tapLayer = null;
let boatLayer = null;

function drawRoute() {
  const m = map();
  if (!m || typeof L === 'undefined') return;
  if (routeLayer) routeLayer.remove();
  routeLayer = L.layerGroup();
  const r = S.boxRoute;
  if (r && r.coords.length > 1) {
    const c = r.coords.map(ll);
    if (r.loop) c.push(c[0]);
    L.polyline(c, { color: '#000', weight: 7, opacity: 0.5, interactive: false }).addTo(routeLayer);
    L.polyline(c, { color: '#ff4081', weight: 3.5, opacity: 1, interactive: false }).addTo(routeLayer);
  }
  routeLayer.addTo(m);
}

let markLayer = null;
/** Today's marks from the ECHOMAP, with their numbers. */
function drawMarks() {
  const m = map();
  if (!m || typeof L === 'undefined') return;
  if (markLayer) markLayer.remove();
  markLayer = L.layerGroup();
  for (const k of marksOn(loadMarks())) {
    if (!Number.isFinite(k.lat)) continue;
    L.circleMarker([k.lat, k.lon], { radius: 6, color: '#000', weight: 2, fillColor: '#ff9100', fillOpacity: 1, interactive: false }).addTo(markLayer);
    L.marker([k.lat, k.lon], { interactive: false, icon: L.divIcon({ className: '', iconSize: [44, 18], iconAnchor: [-8, 9],
      html: `<div style="background:#ff9100;color:#000;font:700 12px/18px system-ui;text-align:center;border-radius:4px">${esc(markName(k))}</div>` }) }).addTo(markLayer);
  }
  markLayer.addTo(m);
}

function drawTap() {
  const m = map();
  if (!m || typeof L === 'undefined') return;
  if (tapLayer) tapLayer.remove();
  tapLayer = null;
  if (!S.tapping && !S.tapPts.length) return;
  tapLayer = L.layerGroup();
  const c = S.tapPts.map(ll);
  if (c.length > 1) {
    const line = S.tapLoop && c.length > 2 ? [...c, c[0]] : c;
    L.polyline(line, { color: '#18ffff', weight: 3, dashArray: '8,6', interactive: false }).addTo(tapLayer);
  }
  c.forEach((p, i) => {
    L.marker(p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [20, 20], iconAnchor: [10, 10],
      html: `<div style="width:20px;height:20px;border-radius:50%;background:#18ffff;color:#000;font:700 11px/20px system-ui;text-align:center;border:2px solid #000">${i + 1}</div>` }) }).addTo(tapLayer);
  });
  tapLayer.addTo(map());
}

function drawBoat() {
  const m = map();
  const s = S.status;
  if (!m || typeof L === 'undefined') return;
  if (boatLayer) boatLayer.remove();
  boatLayer = null;
  if (!s.fix || !Number.isFinite(s.lat) || !Number.isFinite(s.lon) || S.linkState === 'off') return;
  boatLayer = L.layerGroup();
  const at = [s.lat, s.lon];
  const hdg = bowTrue(s.headingBox);
  if (hdg != null) {
    const r = 60 / 111320;
    const k = Math.cos(s.lat * Math.PI / 180);
    const tip = [s.lat + r * Math.cos(hdg * Math.PI / 180), s.lon + (r / k) * Math.sin(hdg * Math.PI / 180)];
    L.polyline([at, tip], { color: '#000', weight: 6, opacity: 0.6, interactive: false }).addTo(boatLayer);
    L.polyline([at, tip], { color: '#ffeb3b', weight: 3, interactive: false }).addTo(boatLayer);
  }
  const r = S.boxRoute;
  if (s.mode === 'following' && r && Number.isFinite(s.wp) && r.coords[s.wp - 1]) {
    L.circleMarker(ll(r.coords[s.wp - 1]), { radius: 10, color: '#ff4081', weight: 3, fill: false, interactive: false }).addTo(boatLayer);
  }
  L.circleMarker(at, { radius: 7, color: '#000', weight: 2.5, fillColor: '#ffeb3b', fillOpacity: 1, interactive: false }).addTo(boatLayer);
  boatLayer.addTo(m);
  if (S.linkState === 'on') S.boxFixT = Date.now();   // a lost link's last place is not the boat's
  // 12/21 (item 123): following a route, the map follows the boat by itself and comes in close.
  const followingNow = s.mode === 'following';
  if (followingNow && !S.wasFollowing) autoFollow(at);
  S.wasFollowing = followingNow;
  followTo(at);
}

// ── THE MAP FOLLOWS THE BOAT (12/5) ──────────────────────────────────────────────────────────────
//
// Ryan on Wateree: "Can it follow the boat when I am moving... The boat moves on the map but I would like to not have
// to move the map to find the boat". The ◎ button under the 🧭 one: on, the map keeps the box's boat (the yellow dot)
// in its middle half, panning when it leaves; with no box, or the box quiet 10 s, the phone's own GPS (the cyan "You").
// A drag by hand pauses it (the button turns amber) so he can look around; a tap brings it back to the boat. Pinching to
// zoom does not pause it. Kept on or off on this phone.

const FOLLOW_KEY = 'trollmap-follow-boat';
// 12/21 (item 123). Ryan on Moultrie: "Also the map needs to auto zoom and follow when I am following a route". When the
// box starts following, the map follows the boat (as ◎) and comes to FOLLOW_ZOOM: about 2 m a pixel at Moultrie's
// latitude, so with the boat in the middle of the map above the dock about 400 m ahead of it shows (mine, the distance
// drawn on the redesign; his call how near). A pinch afterwards is kept; a drag pauses it as before.
const FOLLOW_ZOOM = 16;

/** How much of the map the dock covers at the bottom (the panel along the bottom, 12/21). */
function dockPx() {
  return S.open && S.el && S.el.style.display !== 'none' ? S.el.offsetHeight || 0 : 0;
}

/** The map's centre that puts `at` in the middle of the part of the map above the dock. */
function centreAbove(m, at) {
  const p = m.latLngToContainerPoint(at);
  return m.containerPointToLatLng([p.x, p.y + dockPx() / 2]);
}

function followTo(at) {
  const m = map();
  if (!m || !S.follow || S.followPaused || !at) return;
  // In the middle half of the map above the dock, it stays; else the map moves to put the boat in the middle of it.
  const size = m.getSize();
  const h = Math.max(80, size.y - dockPx());
  const p = m.latLngToContainerPoint(at);
  const inside = p.x > size.x * 0.25 && p.x < size.x * 0.75 && p.y > h * 0.25 && p.y < h * 0.75;
  if (!inside) m.panTo(centreAbove(m, at), { animate: true });
}

function autoFollow(at) {
  const m = map();
  if (!m) return;
  S.follow = true;
  S.followPaused = false;
  drawFollow();
  if (m.getZoom() !== FOLLOW_ZOOM) m.setView(at, FOLLOW_ZOOM, { animate: false });
  m.panTo(centreAbove(m, at), { animate: false });
}

function followPhone() {
  if (!S.follow || S.followPaused || Date.now() - (S.boxFixT || 0) < 10000) return;
  if (!state.GPS_WATCH && typeof navigator !== 'undefined' && navigator.geolocation) startGPS();
  if (state.GPS_MARKER) followTo(state.GPS_MARKER.getLatLng());
}

function drawFollow() {
  const a = S.followEl;
  if (!a) return;
  a.className = S.follow ? (S.followPaused ? 'paused' : 'on') : '';
  a.title = S.follow ? (S.followPaused ? 'Paused: tap to follow the boat again' : 'Following the boat: tap to stop') : 'Follow the boat';
}

function toggleFollow() {
  if (S.follow && !S.followPaused) S.follow = false;
  else { S.follow = true; S.followPaused = false; }
  try { localStorage.setItem(FOLLOW_KEY, S.follow ? '1' : '0'); } catch { /* private mode */ }
  drawFollow();
  if (!S.follow) return;
  const s = S.status;
  const m = map();
  if (m && Date.now() - (S.boxFixT || 0) < 10000 && Number.isFinite(s.lat)) m.panTo(centreAbove(m, [s.lat, s.lon]), { animate: true });
  else followPhone();
}

// ── KEEP THE SCREEN ON WHILE IT IS STEERING ──────────────────────────────────────────────────────

async function wakeLock() {
  const want = S.open && S.linkState !== 'off';
  try {
    if (want && !S.wake && navigator.wakeLock && document.visibilityState === 'visible') {
      S.wake = await navigator.wakeLock.request('screen');
      S.wake.addEventListener('release', () => { S.wake = null; });
    } else if (!want && S.wake) { await S.wake.release(); S.wake = null; }
  } catch { /* the screen may sleep; nothing steers from here */ }
}

// ── THE POPUPS ───────────────────────────────────────────────────────────────────────────────────
//
// Ryan, 11/28: "we can actually use popups instead of boundaries to tell me where the casting stops are or speed
// changes or pretty much any change in the app... lure changes, rod changes all of that can be actual popups in the
// app", and to the cards put to him, "lets build that". A card over the whole app, whichever tab is up, with a buzz;
// it stays until Done. What the plan asks comes up about a minute ahead off the box's own GPS (plan-popups.js); what
// the box says (a lap done, the end of the route, a fault) comes up as it happens.

/** The lap the box is on and the next: a plan's popups only for those, so a lap passed close by keeps quiet. */
function dayLegIds() {
  const d = S.day;
  if (!d) return null;
  const cur = d.pieces[d.i], nxt = d.pieces[d.i + 1];
  return new Set([...((cur && cur.legIds) || []), ...((nxt && nxt.legIds) || [])]);
}

function checkPops() {
  const P = S.pops;
  const plan = typeof window !== 'undefined' ? window._planV2 : null;
  if (plan !== P.plan) {
    P.plan = plan;
    try { P.list = planPopups(plan); } catch (e) { P.list = []; console.warn('[autopilot] popups:', e.message); }
    P.st.fired = new Set();
  }
  if (!P.list.length) return;
  const s = S.status;
  const legIds = dayLegIds();
  // The piece the box is on now: "Lines in" waits for it (12/21, popupsDue()), not for a minute ahead of its start.
  const cur = S.day && S.day.pieces[S.day.i];
  const nowLegIds = cur ? new Set(cur.legIds || []) : null;
  // A course from the GPS at a standstill is noise: then a popup comes up on distance alone.
  const boat = { lat: s.lat, lon: s.lon, mph: s.mph, courseDeg: s.mph != null && s.mph >= 0.5 ? s.courseDeg : null };
  const due = popupsDue(P.list, boat, P.st, { legIds, nowLegIds });
  if (!due.length) return;
  // WITH A FISH ON (12/22) a shoal or wood passed while landing it is not news after; the rest waits for Back to trolling.
  for (const p of due) {
    if (S.fish && (p.kind === 'depth' || p.kind === 'wood')) continue;
    P.queue.push({ ...p, next: nextAfter(P.list, p, { legIds }) });
  }
  if (!P.showing && !S.fish) showNextPop();
}

/** A card now: behind the one showing, or in front of it (`first`) for news that cannot wait. */
function popNow(card, { first = false } = {}) {
  notifyOffScreen(card);
  const P = S.pops;
  if (first && P.showing) { P.queue.unshift(P.showing); P.showing = null; }
  if (first) P.queue.unshift(card); else P.queue.push(card);
  if (!P.showing) showNextPop();
  else drawPop();
}

/**
 * IN THE ANDROID APP, WITH TROLLMAP OFF THE SCREEN (11/30), every card also goes out as a phone notification, which
 * Garmin's app puts on the ECHOMAP. Ryan: "is there anyway... to get it to be able to do notifications if the app is not
 * open". The card still waits on the screen for when he looks. In Chrome `__tmNative` does not exist and nothing changes.
 */
function notifyOffScreen(card) {
  const n = typeof window !== 'undefined' ? window.__tmNative : null;
  if (!n || n.foreground || !card) return;
  const body = [card.sub, ...(Array.isArray(card.lines) ? card.lines : []), card.note].filter(Boolean).join(' · ');
  // A CARD WITH CHOICES GOES OUT WITH THEM AS BUTTONS (2026-11-30): the far end and the pass, answered from the phone.
  const choices = Array.isArray(card.choices) && card.id
    ? card.choices.map((c) => ({ id: `${card.id}|${c.id}`, label: c.label })) : null;
  n.notify(card.id ? `pop-${card.id}` : `pop-${card.kind || 'note'}`, card.title || 'TrollMap', body,
           card.kind === 'bad' || card.kind === 'ask' || !!card.yes, choices);
}

const popAsking = () => [S.pops.showing, ...S.pops.queue].some((p) => p && (p.yes || p.choices));
/**
 * A question the boat has moved past (another piece went in) is no longer asked. The pass by where the lines went in is
 * kept (`keep`): it is still his to answer just after the next sweep goes in.
 */
function dropPopAsks() {
  const P = S.pops;
  const asks = (p) => p && (p.yes || (p.choices && !p.keep));
  P.queue = P.queue.filter((p) => !asks(p));
  if (asks(P.showing)) { P.showing = null; showNextPop(); }
}

function showNextPop() {
  const P = S.pops;
  P.showing = P.queue.shift() || null;
  drawPop();
  if (P.showing) buzz();
}

// The cards sit at the top of the screen, over the map (12/21): the steering dock is along the bottom, and a card there
// would cover Stop.
const POP_CSS = `
.ap-pop{position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top, 0px) + 56px);z-index:20000;max-width:560px;margin:0 auto;max-height:55vh;overflow:auto;
  background:#0b1623;color:#f3f7fa;border:3px solid #ffd54f;border-radius:14px;padding:14px 16px 12px;
  font:16px/1.35 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.6)}
.ap-pop.k-stop{border-color:#ffb300}.ap-pop.k-in,.ap-pop.k-up{border-color:#69f0ae}
.ap-pop.k-rods,.ap-pop.k-speed,.ap-pop.k-change{border-color:#4fc3f7}
.ap-pop.k-depth,.ap-pop.k-wood,.ap-pop.k-bad{border-color:#ff5252}.ap-pop.k-ask{border-color:#ff4081}
.ap-pop-t{font-size:26px;font-weight:800;line-height:1.15;text-wrap:balance}
.ap-pop-s{font-size:19px;margin-top:4px;color:#cfe3f0}
.ap-pop ul{margin:8px 0 0;padding-left:20px}.ap-pop li{font-size:17px;margin:3px 0}
.ap-pop-n{font-size:14px;color:#b0c4d2;margin-top:8px}
.ap-pop-x{font-size:14px;color:#9fb3c3;margin-top:8px}
.ap-pop-b{display:flex;gap:8px;margin-top:12px}
.ap-pop-b button{flex:1;min-height:56px;border-radius:10px;border:1px solid rgba(243,247,250,.3);background:#1c3349;color:#f3f7fa;
  font:700 18px system-ui,sans-serif;cursor:pointer}
.ap-pop-b button.go{background:#0277bd}
.ap-pop-b button:focus-visible{outline:3px solid #ffd54f;outline-offset:2px}
`;

function popEl() {
  if (S.pops.el) return S.pops.el;
  if (typeof document === 'undefined') return null;
  const st = document.createElement('style');
  st.textContent = POP_CSS;
  document.head.appendChild(st);
  const el = document.createElement('div');
  el.className = 'ap-pop';
  el.setAttribute('role', 'alertdialog');
  el.style.display = 'none';
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pop]');
    if (!b) return;
    const p = S.pops.showing;
    const what = b.getAttribute('data-pop');
    if (what.startsWith('c:') && p && p.id) { answerCard(p.id, what.slice(2)); return; }
    const f = what === 'yes' && p && p.yes;
    S.pops.showing = null;
    showNextPop();
    if (f) f();
  });
  document.body.appendChild(el);
  S.pops.el = el;
  return el;
}

function drawPop() {
  const el = popEl();
  if (!el) return;
  const p = S.pops.showing;
  if (!p) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.className = `ap-pop k-${p.kind || 'note'}`;
  const more = S.pops.queue.length;
  el.innerHTML = `<div class="ap-pop-t">${esc(p.title)}</div>`
    + (p.sub ? `<div class="ap-pop-s">${esc(p.sub)}</div>` : '')
    + (p.lines && p.lines.length ? `<ul>${p.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '')
    + (p.note ? `<div class="ap-pop-n">${esc(p.note)}</div>` : '')
    + (p.next ? `<div class="ap-pop-x">${esc(p.next)}</div>` : '')
    + (more ? `<div class="ap-pop-x">${more} more after this</div>` : '')
    + (Array.isArray(p.choices) && p.choices.length
      ? `<div class="ap-pop-b" style="flex-wrap:wrap">${p.choices.map((c, k) => `<button class="${k === 0 ? 'go' : ''}" data-pop="c:${esc(c.id)}">${esc(c.label)}</button>`).join('')}</div>`
      : p.yes
      ? `<div class="ap-pop-b"><button class="go" data-pop="yes">${esc(p.yesLabel || 'Yes')}</button><button data-pop="done">Not yet</button></div>`
      : '<div class="ap-pop-b"><button class="go" data-pop="done">Done</button></div>');
  el.style.display = '';
  fitAboveDock(el);
}

/**
 * A CARD NEVER COVERS THE DOCK (12/22). Ryan, after a striper at 14:03 on Wateree: "I had to dismiss or acknowledge the
 * shallow warning to press fish on". The card's own cap (55% of the screen down from the top) is not the dock's top on
 * every phone and every text size, so it is measured: the card ends 8 px above the dock, and scrolls inside if longer.
 */
function fitAboveDock(el) {
  try {
    const dock = S.el;
    if (!dock || typeof dock.getBoundingClientRect !== 'function') return;
    const d = dock.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    if (!(d.height > 0) || !(d.top > c.top)) return;
    el.style.maxHeight = `${Math.max(120, Math.floor(d.top - c.top - 8))}px`;
  } catch { /* no layout yet */ }
}

// ── A SWEEP'S FAR END, AND THE PASS BY WHERE THE LINES WENT IN (2026-11-30) ──────────────────────────────────────

function checkSweep() {
  const d = S.day;
  const p = d && d.pieces[d.i];
  const sw = p && p.sweep;
  const s = S.status;
  if (S.goTo) return;        // off to a mark: the sweep's ends are asked when it is back on it
  if (!sw || !Array.isArray(sw.farEnd) || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return;
  if (!S.sweep || S.sweep.i !== d.i) S.sweep = { i: d.i, far: false, ramp: false, choice: null };
  const st = S.sweep;
  const due = sweepDue(st, sw, [s.lon, s.lat]);
  if (due === 'far') { st.far = true; askFarEnd(d.i, p, sw); }
  else if (due === 'pass') { st.ramp = true; askPass(d.i, p); }
}

/** A card with choices, kept by id so the phone's notification can answer it too. The first choice is the default. */
function askChoices(card) {
  S.cards.set(card.id, card);
  if (S.cards.size > 20) S.cards.delete(S.cards.keys().next().value);
  popNow(card);
}

function askFarEnd(i, p, sw) {
  // SAME SIDE ONLY (12/5, Wateree). The Across at 12:4x went the long way round and left him asking how to get back to
  // the plain return: "We have made this too complicated... I don't know how we can make changes on the fly because of
  // weather boats or conditions on the water". Then, after two clean same-side hand-offs: "So as long as I run same side
  // things work fairly cleanly it looks like... If I want to run the other side I just use heading holds... Leave the
  // routes as same side for ease and simplicity?" and "Ok that works for me". So the far end tells him, it no longer
  // asks; the other bank is a heading hold by hand. sweepTurnRoute() and answerCard() still know Across and Farther.
  const back = Math.max(0, p.lengthM - (sw.outM || 0));
  popNow({ kind: 'note', title: `Far end of ${p.name}`,
           sub: `Turning back on this side: ${distText(back)} to where the lines went in`,
           note: chopSaid(sw, windNow(window._planV2)) });
}

function askPass(i, p) {
  const day = S.day;
  const next = day.pieces[i + 1];
  const home = homeIndex();
  const lines = [next ? `The other way: ${next.name}, ${distText(next.lengthM)}` : 'Nothing after this one in the plan'];
  const choices = [{ id: 'other', label: next ? 'The other way' : 'Carry on' }, { id: 'again', label: 'Another pass' }, { id: 'home', label: 'Head in' }];
  lines.push(`Another pass: ${p.name} again, the same way`);
  lines.push(home >= 0 ? `Head in: ${day.pieces[home].name}, ${distText(day.pieces[home].lengthM)}` : 'Head in: steering off, take it in yourself');
  askChoices({ kind: 'ask', id: `pass-${i}-${Date.now().toString(36)}`, title: 'Passing where the lines went in',
               sub: next ? `${next.name} unless you say` : 'Carries on unless you say', lines, choices, piece: i, what: 'pass', keep: true });
}

/** The day's way home, if it has one: its last run. */
function homeIndex() {
  const ps = (S.day && S.day.pieces) || [];
  for (let k = ps.length - 1; k >= 0; k--) if (ps[k].kind === 'run' && ps[k].name === 'The way home') return k;
  return -1;
}

async function headIn() {
  const k = homeIndex();
  dropPopAsks();
  if (k >= 0) {
    say('Heading in, as you said.');
    popNow({ kind: 'note', title: 'Heading in', sub: S.day.pieces[k].name });
    await startPiece(k);
    return;
  }
  try { await send('S'); } catch { /* the box says if not */ }
  say('Steering off: take it in.');
  popNow({ kind: 'note', title: 'Heading in', sub: 'Steering off: take it in yourself' });
}

/** His answer to a card with choices, from the card on the screen or a button on the phone's notification. */
async function answerCard(id, choice) {
  const card = S.cards.get(id);
  S.cards.delete(id);
  const P = S.pops;
  if (P.showing && P.showing.id === id) { P.showing = null; showNextPop(); }
  P.queue = P.queue.filter((x) => x.id !== id);
  drawPop();
  if (!card || !S.day) return;
  const i = card.piece;
  const p = S.day.pieces[i];
  if (!p) return;
  if (card.what === 'turn') {
    if (S.day.i === i) await turnHere();
    return;
  }
  if (card.what === 'far') {
    if (S.day.i !== i || choice === 'same') { if (choice === 'same') say(`${p.name}: same side.`); return; }
    const o = choice === 'cross' ? p.sweep.cross : choice === 'farther' ? p.sweep.farther : null;
    if (!o) return;
    const coords = sweepTurnRoute(p, choice, [S.status.lon, S.status.lat]);
    try {
      await sendRoute(coords, { loop: false, label: `${p.name}, ${choice === 'cross' ? 'across and back' : 'farther'}` });
      say(choice === 'cross' ? `${p.name}: across, back down the other bank, and over again.` : `${p.name}: farther along the line.`);
    } catch (e) { say(`${p.name}, ${choice}: not sent: ${e.message}`, true); }
  } else if (card.what === 'pass') {
    const st = S.sweep;
    if (choice === 'other') { say(`${p.name}: the other way next.`); return; }
    // HEAD IN IS AT THE PASS, NOT AFTER THE TURN TOWARD THE NEXT SWEEP (1/2/27). Ryan, 1/1 on Wateree: "End of sweep 3
    // into head in is dumb also... I am turned away from the ramp and it had to turn all the way around": the sweep's last
    // piece carried the turn onto the next sweep, and the way home went in after it. The card comes on the way back,
    // short of where the lines went in and heading for it, so the way home goes in now and carries on from there.
    if (choice === 'home') { await headIn(); return; }
    if (S.day.i === i && st && st.i === i) {
      // Before the pass: the end of this sweep does it (onEvent, 'end').
      st.choice = choice;
      say(`${p.name}: another pass the same way when it gets back.`);
      return;
    }
    // After it: the next sweep is already in; do it now.
    if (choice === 'again') { say(`${p.name} again, the same way.`); await startPiece(i); } else await headIn();
  }
}
if (typeof document !== 'undefined' && document.addEventListener) {
  // A button on the phone's notification (native-shim.js, the Android app): "far-3-xyz|cross".
  document.addEventListener('trollmap-note-action', (e) => {
    const a = String((e && e.detail && e.detail.action) || '');
    const k = a.lastIndexOf('|');
    if (k > 0) answerCard(a.slice(0, k), a.slice(k + 1));
  });
}

// ── THE PANEL ────────────────────────────────────────────────────────────────────────────────────

function say(msg, bad = false) {
  S.msg = msg;
  S.msgBad = bad;
  render();
}

/** A question the boat is waiting on opens the panel, folded or shut. */
function ask(a) {
  S.ask = a;
  S.folded = false;
  if (!S.open) toggle();
  render();
  // 12/21: the card is drawn at the top of the panel, so a button low in a scrolled panel (Save center, Park, Clear the
  // route) asked off screen and nothing was sent. Ryan: "I hit the button to save center don't know why it didn't
  // work", then "I pressed it before I told you to load it". The panel comes back to its top, where the card is.
  if (S.el) S.el.scrollTop = 0;
}

// THE DOCK (12/21, item 122). Ryan on Moultrie: "the steering panel covers the entire map", "The steering panel also has
// wayyyyy too much stuff on it I have to scroll to do something then can't see the buttons for turning or stopping or
// fish mode", and "while on the water I am not going to remove the only thing that controls my boat from the screen".
// Then, to the redesign: "just make and push the changes and if it needs to be tweaked we can do that". The panel is a
// dock along the bottom of the map that never scrolls: the status, the numbers, the speed, Left / Stop / Right, Fish on
// and Hold / Follow / More. Everything else is in More, a sheet over the map above the dock, never over it.
const CSS = `
.ap-panel{position:absolute;left:0;right:0;bottom:0;z-index:1000;max-width:560px;margin:0 auto;
  background:rgba(11,22,35,.97);color:#e8eff4;border:1px solid rgba(232,239,244,.25);border-bottom:0;border-radius:12px 12px 0 0;
  font:13px/1.35 system-ui,sans-serif;box-shadow:0 -4px 18px rgba(0,0,0,.45);padding-bottom:env(safe-area-inset-bottom, 0px)}
.ap-more{position:absolute;left:0;right:0;top:0;z-index:1001;max-width:560px;margin:0 auto;overflow:auto;box-sizing:border-box;
  background:#102033;color:#e8eff4;font:13px/1.35 system-ui,sans-serif;padding:10px 12px 14px}
.ap-more-h{display:flex;align-items:center;gap:8px}.ap-more-h b{flex:1;font-size:17px}
.ap-status{display:flex;gap:8px;align-items:baseline;font-size:12px;color:#9fb3c3;white-space:nowrap;overflow:hidden}
.ap-chip{flex:1;color:#9fb3c3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ap-chip.on{color:#69f0ae}.ap-chip.warn{color:#ffd54f}.ap-chip.bad{color:#ff8a80}
.ap-body{padding:6px 10px 10px;display:flex;flex-direction:column}
.ap-nums{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px 6px;margin:5px 0 2px}
.ap-nums div{display:flex;flex-direction:column;min-width:0}
.ap-nums span{color:#9fb3c3;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ap-nums b{font-size:17px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ap-btns{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0}
.ap-panel button,.ap-more button{min-height:44px;border-radius:8px;border:1px solid rgba(232,239,244,.28);background:#1c3349;
  color:#e8eff4;font:600 15px system-ui,sans-serif;cursor:pointer;padding:4px 6px}
.ap-panel button:disabled,.ap-more button:disabled{opacity:.38;cursor:default}
.ap-panel button.ap-on,.ap-more button.ap-on{background:#2e7d32;border-color:#69f0ae}
.ap-panel button.ap-go,.ap-more button.ap-go{background:#0277bd}
.ap-panel button.ap-stop,.ap-more button.ap-stop{background:#8e2424;border-color:#ff8a80}
.ap-panel .ap-steer button.ap-stop{font-size:18px;font-weight:800}
.ap-panel input,.ap-more input{min-height:44px;border-radius:8px;border:1px solid rgba(232,239,244,.28);background:#0b1623;
  color:#e8eff4;font:600 15px system-ui,sans-serif;padding:0 8px;box-sizing:border-box}
.ap-wide{width:100%}
.ap-sec{border-top:1px solid rgba(232,239,244,.15);margin-top:7px;padding-top:6px}
.ap-row{display:flex;gap:5px;margin-top:5px}.ap-row button{flex:1}
.ap-day{margin-top:5px;display:flex;flex-direction:column;gap:3px}
.ap-day button{min-height:32px;text-align:left;font-weight:500}
.ap-day button.ap-cur{border-color:#ff4081;background:#3a1a2a}
.ap-msg{margin-top:4px;color:#ffd54f}.ap-msg.bad{color:#ff8a80}
.ap-ask{background:#263d55;border:2px solid #ffd54f;border-radius:8px;padding:8px;margin:6px 0}
.ap-ask b{display:block;font-size:14px}.ap-ask p{margin:4px 0;color:#cfd8dc}
.ap-muted{color:#9fb3c3}
.ap-warn{color:#ffd54f}
.ap-panel button.ap-small,.ap-more button.ap-small{min-height:38px;font-weight:500;flex:0 0 auto;padding:4px 10px;font-size:14px}
.ap-batt{display:flex;align-items:center;gap:6px;margin:4px 0}.ap-batt-t{flex:1;font-size:13px;line-height:1.3}
.ap-toggle a{display:block;width:30px;height:30px;line-height:30px;text-align:center;font-size:18px;background:#fff;color:#000;text-decoration:none}
.ap-follow a.on{background:#2e7d32;color:#fff}.ap-follow a.paused{background:#ffd54f;color:#000}
`;

function build() {
  const m = map();
  if (!m || S.built) return;
  S.built = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);

  const Toggle = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const d = L.DomUtil.create('div', 'leaflet-bar ap-toggle');
      d.innerHTML = '<a href="#" title="Autopilot" role="button" aria-label="Autopilot">🧭</a>';
      L.DomEvent.disableClickPropagation(d);
      d.firstChild.addEventListener('click', (e) => { e.preventDefault(); toggle(); });
      return d;
    },
  });
  new Toggle().addTo(m);
  const Follow = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const d = L.DomUtil.create('div', 'leaflet-bar ap-toggle ap-follow');
      d.innerHTML = '<a href="#" title="Follow the boat" role="button" aria-label="Follow the boat">◎</a>';
      L.DomEvent.disableClickPropagation(d);
      d.firstChild.addEventListener('click', (e) => { e.preventDefault(); toggleFollow(); });
      S.followEl = d.firstChild;
      return d;
    },
  });
  new Follow().addTo(m);
  try { S.follow = localStorage.getItem(FOLLOW_KEY) === '1'; } catch { S.follow = false; }
  drawFollow();
  m.on('dragstart', () => { if (S.follow && !S.followPaused) { S.followPaused = true; drawFollow(); } });
  setInterval(followPhone, 3000);

  // THE BUTTONS ARE NOT REDRAWN WITH THE NUMBERS. Lines come two or three a second; a button whose
  // element is replaced between the finger going down and coming up gets no click, and Stop has to
  // work the first time. So each part is its own box, rewritten only when its own text changes:
  // the numbers every line, the buttons when the mode does.
  // The dock (12/21) holds DOCK_PARTS in that order; the More sheet holds the rest.
  const el = document.createElement('div');
  el.className = 'ap-panel';
  el.style.display = 'none';
  el.innerHTML = `<div class="ap-body">${DOCK_PARTS.map((p) => `<div data-part="${p}"></div>`).join('')}</div>`;
  const more = document.createElement('div');
  more.className = 'ap-more';
  more.style.display = 'none';
  more.innerHTML = '<div class="ap-more-h"><b>More</b><button class="ap-small" data-ap="more">Close ▾</button></div>'
    + [...MORE_FIRST, ...PARTS.filter((p) => !DOCK_PARTS.includes(p) && !MORE_FIRST.includes(p))].map((p) => `<div data-part="${p}"></div>`).join('');
  S.parts = {};
  for (const p of PARTS) S.parts[p] = el.querySelector(`[data-part="${p}"]`) || more.querySelector(`[data-part="${p}"]`);
  for (const box of [el, more]) {
    m.getContainer().appendChild(box);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    box.addEventListener('click', onPanelClick);
    // A FISH PRESS THAT DID NOTHING (12/22, 14:03 on Wateree): "I pressed fish on. Nothing happened. Dismissed the shallow
    // water warning then pressed again and it went into the correct mode". The day log had only the second press, and
    // nothing to say where the first went. So each touch on Fish on, Back to trolling and Stop goes in the day log, with
    // the card up if one is, and each click that reaches them too: a touch with no click after it was lost on the page.
    box.addEventListener('pointerdown', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-ap="fish"],[data-ap="fish-back"],[data-ap-cmd="S"]') : null;
      if (!b) return;
      const card = S.pops.showing;
      keepLine(`TOUCH ${b.getAttribute('data-ap') || 'stop'}${card ? ` (card up: ${card.title})` : ''}`, 'app');
    });
    box.addEventListener('change', (e) => {
      if (e.target && e.target.matches('[data-ap="loop"]')) { S.tapLoop = e.target.checked; drawTap(); }
    });
  }
  S.el = el;
  S.moreEl = more;
  m.on('click', onMapClick);
  m.on('dblclick', () => clearTimeout(S.clickTimer));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wakeLock(); });
  setInterval(async () => { if (S.open) { S.logCount = await countLines(); render(); } }, 15000);
  // A plan built while the panel is open, with no line coming in, still lights "Send the plan".
  setInterval(() => { if (S.open) render(); }, 2000);
  // The battery line (12/5): redrawn on each reading, and by the 2 s tick above when readings stop.
  document.addEventListener('trollmap-battery', render);
  // The ECHOMAP's depth line (12/18, app 1.4): redrawn on each reading and change, and by the 2 s tick when they stop.
  document.addEventListener('trollmap-echomap-state', render);
  document.addEventListener('trollmap-echomap-state', tellSpeed);   // 12/26: and its speed, for the box to hold
  markPlaceFrom(() => (S.linkState === 'on' && S.status.fix ? { lat: S.status.lat, lon: S.status.lon } : null));
  document.addEventListener('trollmap-echomap-mark', (e) => onMark(e.detail));   // he pressed Mark on it (12/26, app 1.11)
  document.addEventListener('trollmap-echomap-arch', (e) => onArch(e.detail));   // a fish by the arch (12/28, app 1.12)
  drawMarks();
  // THE RAMP CHECK (12/19): the ECHOMAP's positions are what the box's GPS speed is checked against, and the check is
  // worked out every 2 s whether or not lines are coming in (a box that went quiet still has its cards up).
  document.addEventListener('trollmap-echomap-state', () => {
    if (!S.lc) return;
    const ec = echomapState();
    feedEcho(S.lc, ec.t, ec.lat, ec.lon);
  });
  setInterval(() => checkLaunch(), 2000);
}

function toggle() {
  S.open = !S.open;
  if (S.el) S.el.style.display = S.open ? '' : 'none';
  if (!S.open) { S.moreOpen = false; if (S.moreEl) S.moreEl.style.display = 'none'; }
  if (S.open) countLines().then((n) => { S.logCount = n; render(); });
  wakeLock();
  render();
}

async function onPanelClick(e) {
  const a = e.target.closest('[data-ap],[data-ap-cmd],[data-ap-piece],[data-ap-option],[data-ap-set],[data-ap-mark]');
  if (!a) return;
  // the click that follows a TOUCH line (12/22, see the pointerdown listener)
  const tapped = a.getAttribute('data-ap') || (a.getAttribute('data-ap-cmd') === 'S' ? 'stop' : null);
  if (tapped === 'fish' || tapped === 'fish-back' || tapped === 'stop') {
    keepLine(`CLICK ${tapped}${S.fish ? ' (fish already on)' : ''}${S.linkState !== 'on' ? ` (link ${S.linkState})` : ''}`, 'app');
  }
  if (a.hasAttribute('data-ap-set')) { setOnBox(a.getAttribute('data-ap-set')); return; }
  if (a.hasAttribute('data-ap-cmd')) {
    const c = a.getAttribute('data-ap-cmd');
    if (c === 'R') {
      ask({ text: 'Park: pull the rod all the way in?', sub: 'Steering stops. Use it to lift the motor with the pin out.',
            yesLabel: 'Park', yes: () => send('R').catch((er) => say(er.message, true)) });
      return;
    }
    if (c === 'G' && S.day) { S.ask = null; dropPopAsks(); S.planSpeed = true; S.planSpeedSent = null; }
    if (c === 'Uo;') S.planSpeed = false;
    // Stop stops the throttle too (firmware 12/21x, his "Stop should stop both steering and throttle"), so the plan's
    // speed is not sent again after it.
    if (c === 'S') S.planSpeed = false;
    send(c).catch((er) => say(er.message, true));
    return;
  }
  if (a.hasAttribute('data-ap-piece')) { startPiece(Number(a.getAttribute('data-ap-piece')), { follow: false }); return; }
  if (a.hasAttribute('data-ap-option')) { sendOption(Number(a.getAttribute('data-ap-option'))); return; }
  if (a.hasAttribute('data-ap-mark')) {
    const m = loadMarks().find((x) => x.uuid === a.getAttribute('data-ap-mark'));
    if (m) askGoTo(m);
    return;
  }
  const what = a.getAttribute('data-ap');
  if (what === 'mark-go') {
    const { box, text } = typedMark();
    const m = findMark(loadMarks(), text, state.DATA && state.DATA.waypoints);
    if (!text) say('Type the waypoint\'s number first.', true);
    else if (!m) say(`No ${text.padStart(4, '0')} here: not one TrollMap heard, and not in the GPX on the map.`, true);
    else { box.value = ''; box.blur(); askGoTo(m); }
  } else if (what === 'mark-number') {
    const { box, text } = typedMark(), list = loadMarks();
    if (!list.length) say('No mark from the ECHOMAP yet.', true);
    else if (!/^\d{1,4}$/.test(text) || Number(text) < 1) say('Type the number the ECHOMAP shows for the last mark.', true);
    else { saveMarks(numberLast(list, text)); box.value = ''; box.blur(); drawMarks(); say(`The last mark is ${text.padStart(4, '0')}.`); render(); }
  } else if (what === 'marks-all') { S.marksAll = !S.marksAll; render(); }
  else if (what === 'back-on') backToRoute();
  else if (what === 'fold') { S.folded = !S.folded; render(); }
  else if (what === 'more') { S.moreOpen = !S.moreOpen; render(); }
  else if (what === 'adjust') { S.adjustOpen = !S.adjustOpen; render(); }
  else if (what === 'save-center') {
    ask({ text: 'Save where the rod is now as center?', sub: 'Best on a straight run: Hold, let it settle a minute, Stop, then this.',
          yesLabel: 'Save center', yes: () => send('Z').catch((er) => say(er.message, true)) });
  } else if (what === 'slow-test') {
    ask({ text: 'Run the slow throttle test?', sub: 'For the water, with Hold on, once each way. The box gives the motor 20%, 10%, 5%, 2% and 0.25%, 45 s each, '
            + 'about 4 minutes, and says the boat\'s speed, the prop\'s speed and the watts on each. Your lever a little forward '
            + 'starts it; to off, Stop or the pause button stops it.',
          yesLabel: 'Start', yes: () => send('Ut;').catch((er) => say(er.message, true)) });
  } else if (what === 'clear-route') {
    ask({ text: 'Clear the route out of the box?', sub: 'Follow has nothing to follow until a route or the plan is sent.',
          yesLabel: 'Clear it', yes: () => send('Q').catch((er) => say(er.message, true)) });
  }
  else if (what === 'close') toggle();
  else if (what === 'connect') {
    try { await link().connect(); } catch (er) { if (!/cancel/i.test(er.message)) say(`Not connected: ${er.message}`, true); return; }
    // ONE CONNECT (12/21). Ryan: "Pairing the app to the box and battery should be one button the battery powers the box
    // so it can't have box without battery while on the boat". The box first, then the battery if it isn't on already
    // (its own Pair stays in More, for a battery let go to the XZNY app).
    const bs = batteryState();
    if (bs.here && bs.state !== 'on' && bs.state !== 'connecting' && bs.state !== 'lost') {
      try { await pairBattery(); } catch { /* its line in More says why */ }
    }
  } else if (what === 'disconnect') link().disconnect();
  else if (what === 'batt-pair') pairBattery();
  else if (what === 'batt-off') disconnectBattery();
  else if (what === 'echo-on') setEchomapEnabled(true);
  else if (what === 'echo-off') setEchomapEnabled(false);
  else if (what === 'echo-wifi') askEchomapWifi();
  else if (what === 'tap') setTapping(!S.tapping);
  else if (what === 'undo') { S.tapPts.pop(); drawTap(); render(); }
  else if (what === 'clear') { S.tapPts = []; drawTap(); render(); }
  else if (what === 'send') sendWhatIsOnTheMap();
  else if (what === 'stay') stayOnPiece();
  else if (what === 'turn-here') turnHere();
  else if (what === 'yes') { const f = S.ask && S.ask.yes; S.ask = null; render(); if (f) f(); }
  else if (what === 'no') { S.ask = null; render(); }
  else if (what === 'fish') fishPress();
  else if (what === 'fish-back') fishBackPress();
  else if (what === 'hover') hoverPress();
  else if (what === 'log') { const n = await saveLogFile(); say(n ? `Saved ${n} lines from the day.` : 'Nothing kept yet.'); }
  else if (what === 'speed-set') {
    // ONE HOLD (12/21): the box empty holds the speed the boat is going now (Uh;); a typed speed holds that.
    const box = $q('[data-ap="mph"]');
    const typed = box && String(box.value).trim();
    const v = Number(typed);
    if (S.linkState !== 'on') say('Not connected.', true);
    else if (!typed) send('Uh;').catch((er) => say(er.message, true));
    else if (!Number.isFinite(v) || v < 0.5 || v > 6) say('Type a speed, 0.5 to 6 mph, or leave it empty for the speed now.', true);
    else { send(`Us${v.toFixed(1)};`).catch((er) => say(er.message, true)); box.value = ''; }
  }
  else if (what === 'set-bow') {
    const v = Number(($q('[data-ap="bow"]') || {}).value);
    if (S.linkState !== 'on') say('Not connected.', true);
    else if (!Number.isFinite(v) || v < 0 || v >= 360) say("Type the bow's true bearing, 0 to 359.", true);
    else send(`B${Math.round(v) % 360};`).catch((er) => say(er.message, true));
  }
}

/**
 * THE ADJUSTMENTS (11/30): "p:1.5", "d:0", "cap:20" are sent as the presses of the box's own key that step it there
 * (box-settings.js); "[" and "]" move the saved center half a degree to the boat's left or right.
 */
function setOnBox(what) {
  if (S.linkState !== 'on') { say('Not connected.', true); return; }
  if (what === '[' || what === ']') { send(what).catch((er) => say(er.message, true)); return; }
  const [k, v] = what.split(':');
  // The speed's settings (12/13) go as one command with the number in it.
  const u = { ilk: 'i', ilkf: 'f', rev: 'r' }[k];
  if (u) { send(`U${u}${Number(v)};`).catch((er) => say(er.message, true)); return; }
  const set = S.status.set || {};
  const keys = k === 'p' ? pressesTo('P', nextP, set.p, Number(v))
    : k === 'd' ? pressesTo('D', nextD, set.d, Number(v))
      : pressesTo('T', nextCap, set.cap, Number(v));
  if (keys == null) { say("The box hasn't said its settings yet.", true); return; }
  if (keys) send(keys).catch((er) => say(er.message, true));
}

function chip() {
  const s = S.status;
  if (S.linkState === 'off') return ['Not connected', ''];
  if (S.linkState === 'connecting') return ['Connecting…', 'warn'];
  if (S.linkState === 'lost') return ['Link lost: box still steering', 'bad'];
  if (s.reverse && s.reverse.on && s.reverse.rampOut != null) return ['Backing out', 'on'];
  if (s.reverse && s.reverse.on) return ['Backing straight', 'on'];
  if (s.mode === 'following' && S.goTo) return [`To ${S.goTo.name}${Number.isFinite(S.goTo.lat) && s.fix ? ` · ${distText(wayTo(s, S.goTo).m)}` : ''}`, 'on'];
  if (s.mode === 'following') return [`Following ${s.wp ? `${s.wp}/${s.wpOf}` : ''}`, 'on'];
  if (s.mode === 'holding') return [`Holding ${bowTrue(s.targetBox) ?? '--'}°`, 'on'];
  if (s.mode === 'paused') return ['Paused', 'warn'];
  return ['Connected, not steering', ''];
}

function render() {
  if (S.renderQueued) return;
  S.renderQueued = true;
  requestAnimationFrame(() => { S.renderQueued = false; draw(); });
}

const PARTS = ['ask', 'conn', 'check', 'fish', 'nums', 'batt', 'echo', 'speed', 'mph', 'btns', 'adjust', 'route', 'compass', 'bow', 'log', 'msg',
  'status', 'arch', 'steer', 'bar', 'marks', 'markno'];
// The dock along the bottom (12/21), top to bottom; every other part is in More.
const DOCK_PARTS = ['ask', 'msg', 'status', 'arch', 'check', 'nums', 'speed', 'mph', 'steer', 'fish', 'bar'];
// His marks come first in More (12/26): the rest of it is set up on land.
const MORE_FIRST = ['marks', 'markno'];
// The speed's settings under Adjust (12/13): his rule against full steering with full throttle, the throttle above which
// the steering is held in, and to how much of its travel. THE MOST THROTTLE THE BOX USES IS NOT A SETTING (12/29): it held
// the plan's run speed back unseen on 12/21 (his "pretty silly to build it to follow a plan and then build in a buttons that
// I forget about that limit it from doing shat the plan calls for lol"), and 12/29: "#3 remove it. Boat handled fine...".
// The box uses all of it from 12/28g; before that it keeps the 100 he set.
const LIMITS = [30, 40, 50, 60, 75];
const HALVES = [33, 50, 67];
// The speed it backs at (12/13q), mph: 1.0 to start, the middle of the 0.4-1.6 he backed at on 12/5.
const BACKS = [0.6, 0.8, 1.0, 1.2, 1.5];

function put(name, html) {
  const el = S.parts && S.parts[name];
  if (el && el._html !== html) { el.innerHTML = html; el._html = html; }
}

const bluetoothHere = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;

function draw() {
  drawBoat();
  if (!S.el || !S.open) return;
  const s = S.status;
  const on = S.linkState === 'on';
  const steering = s.mode === 'holding' || s.mode === 'following';
  const [chipText, chipCls] = chip();
  const live = on || S.linkState === 'lost';   // the steering rows show while the box is on, or steering on its own
  if (S.moreEl) S.moreEl.style.display = S.moreOpen ? '' : 'none';

  const target = s.mode === 'following' ? s.aimTrue : (s.mode === 'holding' ? bowTrue(s.targetBox) : null);
  const gps = s.fix ? `${s.mph != null ? s.mph.toFixed(1) : '--'} mph` : (s.sats != null ? `no fix (${s.sats})` : '--');
  const following = s.mode === 'following';
  const askHtml = S.ask ? `<div class="ap-ask"><b>${esc(S.ask.text)}</b>${S.ask.sub ? `<p>${esc(S.ask.sub)}</p>` : ''}`
    + `<div class="ap-row"><button class="ap-go" data-ap="yes">${esc(S.ask.yesLabel || 'Yes')}</button><button data-ap="no">Not yet</button></div></div>` : '';

  const plan = dayPieces(window._planV2);
  const day = S.day;
  const dayHtml = day ? `<div class="ap-day">${day.pieces.map((p, i) => `<button data-ap-piece="${i}" class="${i === day.i ? 'ap-cur' : ''}" ${on && !S.sending ? '' : 'disabled'}>`
      + `${i === day.i ? '▶ ' : ''}${esc(p.name)} <span class="ap-muted">${distText(p.lengthM)}</span></button>`).join('')}</div>`
      // TURN HERE, on a sweep's way out (12/1): over his width and back beside it, from where the boat is.
      + (day.pieces[day.i] && day.pieces[day.i].sweep && !S.goTo && !(S.sweep && S.sweep.i === day.i && S.sweep.far)
        ? `<div class="ap-row"><button data-ap="turn-here" ${on && !S.sending ? '' : 'disabled'}>Turn here, back beside it</button></div>` : '')
      // STAY ON THIS LAP, while the box is on a lap fished one way: it goes round this one instead of on into the next.
      + (day.pieces[day.i] && day.pieces[day.i].again
        ? (day.stay === day.i
          ? `<div class="ap-muted" style="margin-top:4px">Going round ${esc(day.pieces[day.i].name)}; it asks at each lap.</div>`
          : `<div class="ap-row"><button data-ap="stay" ${on && !S.sending ? '' : 'disabled'}>Stay on ${esc(day.pieces[day.i].name)} (go round again)</button></div>`)
        : '') : '';
  const opts = optionTracks();
  const optHtml = opts.length ? `<div class="ap-row">${opts.map((t) => `<button data-ap-option="${t.option}" ${on && !S.sending ? '' : 'disabled'}>Option ${t.option}</button>`).join('')}</div>` : '';
  // The tapped points stay on the map after Done tapping, and Send sends them, so their rows stay too: Clear is how
  // Send goes back to the plan (12/18: he pressed Done and the rows went with it).
  const tapMode = S.tapping || S.tapPts.length > 0;
  const tapHtml = tapMode ? `<div class="ap-muted" style="margin-top:5px">${S.tapping
      ? `Tap the water for each point: ${S.tapPts.length} so far.`
      : `${S.tapPts.length} tapped point${S.tapPts.length === 1 ? '' : 's'} on the map.${plan.length ? ' Send sends these; Clear them to send the plan.' : ''}`}</div>`
    + `<label style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" data-ap="loop" ${S.tapLoop ? 'checked' : ''}> A loop (back to point 1 and round again)</label>`
    + `<div class="ap-row"><button data-ap="undo" ${S.tapPts.length ? '' : 'disabled'}>Undo</button><button data-ap="clear" ${S.tapPts.length ? '' : 'disabled'}>Clear</button></div>` : '';
  // ONE SEND (12/18): the tapped points when there are any, else the plan. It saves the GPX too, so it works with no box.
  const sendBtn = tapMode
    ? `<button class="ap-go" data-ap="send" ${!S.sending && S.tapPts.length > 1 ? '' : 'disabled'}>Send ${S.tapPts.length} points</button>`
    : `<button data-ap="send" ${!S.sending && plan.length ? '' : 'disabled'} title="${plan.length ? `${plan.length} pieces` : 'no plan on the map'}">Send the plan</button>`;
  const held = s.route.n ? `${s.route.n} points, ${s.route.loop ? 'loop' : 'one way'}${S.boxRoute ? ` (${esc(S.boxRoute.label)})` : ''}` : 'none';

  put('ask', askHtml);
  // THE RAMP CHECK (12/19), one line under Connect while the box is connected: what is right, what is wrong (its card is
  // up), and what waits for the boat to move.
  // In the dock (12/21) only while something is wrong or waiting; all good, it gives the room back to the map.
  const rc = on && S.lc ? launchLine(S.lcItems.length ? S.lcItems : launchItems(S.lc, s)) : null;
  put('check', rc && rc.cls !== 'ok' ? `<div class="ap-check ${rc.cls === 'bad' ? 'ap-msg bad' : rc.cls === 'warn' ? 'ap-warn' : 'ap-muted'}" `
    + `style="margin:4px 0">${esc(rc.text)}</div>` : '');
  // THE FISH BUTTON (12/19), big and near the top: one tap on a bite.
  const bigBtn = 'style="min-height:54px;font-size:18px;font-weight:700"';
  const hovering = !!(s.hover && s.hover.on);
  put('fish', !on ? '' : S.fish
    ? `<div class="ap-sec"><div class="ap-warn">${esc(fishText(S.fish, s))}</div>`
      + (hovering ? '' : `<div class="ap-row"><button class="ap-wide" data-ap="hover" ${bigBtn}>Hover here</button></div>`)
      + `<div class="ap-row"><button class="ap-wide ap-go" data-ap="fish-back" ${bigBtn}>Back to trolling</button></div></div>`
    : `<div class="ap-row"><button class="ap-wide" data-ap="fish" ${bigBtn}>Fish on</button></div>`);
  // HIS MARKS ON THE ECHOMAP (12/26), first in More: today's, newest first, a tap asks to go there. Nothing in a row changes
  // by itself, so a button is never redrawn under his finger; how far it is, is on the card.
  const allMarks = loadMarks(), today = marksOn(allMarks), rows = S.marksAll ? allMarks : today;
  put('marks', `<b>Marks from the ECHOMAP</b>${S.before && !S.goTo ? `<div class="ap-row"><button class="ap-go" data-ap="back-on" ${on && !S.sending ? '' : 'disabled'}>Back on ${esc(S.before.name)}</button></div>` : ''}`
    + (rows.length ? `<div class="ap-day">${rows.map((k) => `<button data-ap-mark="${esc(k.uuid)}" style="min-height:44px" ${on && !S.sending && Number.isFinite(k.lat) ? '' : 'disabled'}>`
      + `Go to ${esc(markName(k))} <span class="ap-muted">${esc(markRest(k))}</span></button>`).join('')}</div>`
      : '<div class="ap-muted" style="margin-top:4px">None today. Press Mark on the ECHOMAP and it comes up here.</div>')
    + (allMarks.length > today.length ? `<div class="ap-row"><button class="ap-small" data-ap="marks-all">${S.marksAll ? 'Only today' : `Earlier days too (${allMarks.length - today.length})`}</button></div>` : ''));
  // Drawn once, so a number being typed is never redrawn away.
  put('markno', '<div class="ap-row"><input data-ap="mark-no" type="number" inputmode="numeric" min="1" max="9999" placeholder="number" '
    + 'aria-label="Waypoint number" style="width:96px;flex:0 0 96px"><button class="ap-go" data-ap="mark-go">Go to this number</button>'
    + '<button data-ap="mark-number">The last mark is this number</button></div>');
  // More, Connection: the box's Disconnect (the battery's is on its own line under it).
  put('conn', `<div class="ap-sec"><b>Connection</b>`
    + (on || S.linkState === 'lost'
      ? `<div class="ap-row"><button data-ap="disconnect">Disconnect the box${S.link && S.link.name ? ` (${esc(S.link.name)})` : ''}</button></div>`
      : `<div class="ap-row"><button class="ap-go" data-ap="connect" ${S.linkState === 'connecting' || !bluetoothHere() ? 'disabled' : ''}>Connect the box and battery</button></div>`
        + (!bluetoothHere() ? '<div class="ap-msg bad">Web Bluetooth is not on here. Chrome on the phone, over https.</div>' : ''))
    + (S.linkState === 'lost' ? `<div class="ap-msg bad">${esc(S.linkWhy)}</div>` : '') + '</div>');
  // The dock's numbers, four across: Heading, Steering to (or Target), then Off the line and Next point while
  // following, the Motor and GPS otherwise.
  put('nums', !live ? '' : `<div class="ap-nums">`
    + `<div><span>Heading</span><b>${bowTrue(s.headingBox) ?? '--'}${bowTrue(s.headingBox) != null ? '°' : ''}</b></div>`
    + `<div><span>${following ? 'Steering to' : 'Target'}</span><b>${target ?? '--'}${target != null ? '°' : ''}</b></div>`
    + (following ? `<div><span>Off the line</span><b>${offLineText(s.xteM)}</b></div>`
      + `<div><span>Next point</span><b>${s.wp}/${s.wpOf}</b></div>`
      : `<div><span>Motor</span><b>${steering ? motorText(s.motorDeg) : '--'}</b></div>`
        + `<div><span>GPS</span><b style="font-size:13px">${esc(gps)}</b></div>`)
    + `</div>`);
  // THE BATTERY (12/5), one line under the numbers: "moving this to the steering page or somewhere closer to the steering
  // page now makes sense since that screen is always going to be open", and a Disconnect so the XZNY app can have it.
  // The same battery as the Plan tab's card (ble-motor.js). The box is redrawn only when the state changes; the reading
  // goes into its line in place, so a tap on the button is never lost to a redraw.
  const b = batteryState();
  const bOn = b.state === 'on';
  const bWarn = (bOn && b.last && Date.now() - b.lastT >= BATTERY_STALE_MS) || (!bOn && b.state !== 'connecting' && !!b.why);
  // A dropped battery is tried again by itself (12/22, ble-motor.js); Disconnect stops that too.
  put('batt', '<div class="ap-batt"><span class="ap-batt-t"></span>'
    + (bOn || b.state === 'connecting' || b.state === 'lost'
      ? '<button class="ap-small" data-ap="batt-off">Disconnect</button>'
      : `<button class="ap-small" data-ap="batt-pair" ${b.here ? '' : 'disabled'}>Pair</button>`) + '</div>');
  const bt = S.parts.batt && S.parts.batt.querySelector('.ap-batt-t');
  if (bt) { bt.textContent = `🔋 ${batteryLine(b)}`; bt.className = `ap-batt-t ${bWarn ? 'ap-warn' : ''}`; }
  // THE ECHOMAP'S DEPTH (12/18), one line under the battery, only in the Android app (1.4): the app takes it over the
  // ECHOMAP's own Wi-Fi whenever the phone is on it (echomap-depth.js). "Off" stops it; it stays off until "On".
  // From app 1.6 the app joins that Wi-Fi itself, as ActiveCaptain does; "Wi-Fi" shows only while it needs the password
  // typed (nothing yet, never joined, or refused), and opens the app's own dialog for it.
  const ec = echomapState();
  if (ec.here) {
    put('echo', '<div class="ap-batt"><span class="ap-batt-t ap-echo-t"></span>'
      + (echomapWantsWifi(ec) ? '<button class="ap-small" data-ap="echo-wifi">Wi-Fi</button>' : '')
      + (ec.enabled ? '<button class="ap-small" data-ap="echo-off">Off</button>' : '<button class="ap-small" data-ap="echo-on">On</button>')
      + '</div>');
    const et = S.parts.echo && S.parts.echo.querySelector('.ap-echo-t');
    if (et) { et.textContent = `🌊 ECHOMAP ${echomapLine(ec)}`; et.className = `ap-batt-t ap-echo-t ${echomapWarn(ec) ? 'ap-warn' : ''}`; }
  } else put('echo', '');
  // THE SPEED (12/13): the box holding a GPS speed through his throttle (see the top).
  const sp = s.speed || {};
  const cruise = !!sp.cruise;
  const n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '--');
  const rv = s.reverse || {};
  const speedSub = rv.on
    ? `${rv.rampOut != null ? 'backing out on the ramp\'s line' : 'backing straight'} · ${n1(rv.setMph)} mph · GPS ${n1(rv.gpsMph)} · reverse ${Number.isFinite(rv.thrPct) ? rv.thrPct : '--'}%`
    : rv.zero ? 'motor stopped until your lever leaves reverse'
    : cruise
    ? holdingText(sp, echomapMph(8))     // 12/21: the speed the box holds, and the ECHOMAP's beside it
      + (sp.go ? '' : ' · waiting: your lever a little forward, power on')
    : (Number.isFinite(sp.leverPct) ? `off · your lever ${sp.leverPct > 0 ? '+' : ''}${sp.leverPct}% · motor ${sp.motor || '--'}`
      : (on ? "the box hasn't heard your throttle" : '--'));
  // The dock's speed: the line, and -0.1 / the set mph / +0.1 while the box holds a speed. Speed off is in More, away
  // from -0.1 (12/21 at 13:06:57 it was hit between thirteen -0.1 taps). Fish on hides it, for Hover and Back to trolling.
  put('speed', !live || S.fish ? '' : `<div class="ap-muted ${(cruise && !sp.go && !rv.on) || rv.zero ? 'ap-warn' : ''}" `
    + `style="font-size:12px;margin-top:4px">${esc(speedSub)}${sp.limitOn ? ' · steering held in' : ''}</div>`
    + (cruise
      ? `<div class="ap-row"><button data-ap-cmd="U-;" ${on ? '' : 'disabled'}>− 0.1</button>`
        + `<button class="ap-on" disabled style="flex:1.3">${n1(sp.setMph)} mph</button>`
        + `<button data-ap-cmd="U+;" ${on ? '' : 'disabled'}>+ 0.1</button></div>`
      : ''));
  // ONE HOLD (12/21): "Hold this speed" and the typed "Hold this mph" are one button; the box left empty holds the speed
  // the boat is going now. Drawn only when the speed hold is off, and redrawn only then, so a number being typed stays.
  put('mph', !live || cruise || S.fish ? '' : '<div class="ap-row"><input data-ap="mph" type="number" inputmode="decimal" step="0.1" '
    + 'min="0.5" max="6" placeholder="now" aria-label="Speed to hold, mph (empty: the speed now)" style="width:96px;flex:0 0 96px">'
    + `<button class="ap-go" data-ap="speed-set" ${on ? '' : 'disabled'}>Hold speed</button></div>`);
  // WHILE IT STEERS, Left and Right move the heading it holds 10 degrees. WHEN IT DOES NOT, they turn the
  // motor by hand, a step of the rod each tap (the terminal's + and -, about 1/4" or 6 degrees). Ryan,
  // 2026-11-26: "there is no way to manually steer the boat with that screen". + (extend) turns the
  // bow left on his mount (garage_test.ino, steerSign, measured 11/26).
  // STOP (12/21): one button for the steering and the throttle (firmware 12/21x: the speed hold ends, and with his lever
  // forward the motor stays stopped until the lever comes back to off). Ryan: "Stop should stop both steering and
  // throttle". Always in the dock, in the middle.
  put('steer', !live ? '' : `<div class="ap-row ap-steer">`
    + (steering
      ? `<button data-ap-cmd="<" ${on ? '' : 'disabled'}>◀ Left 10°</button>`
        + `<button data-ap-cmd="S" class="ap-stop" ${on ? '' : 'disabled'}>Stop</button>`
        + `<button data-ap-cmd=">" ${on ? '' : 'disabled'}>Right 10° ▶</button>`
      : `<button data-ap-cmd="+" ${on ? '' : 'disabled'}>◀ Turn left</button>`
        + `<button data-ap-cmd="S" class="ap-stop" ${on ? '' : 'disabled'}>Stop</button>`
        + `<button data-ap-cmd="-" ${on ? '' : 'disabled'}>Turn right ▶</button>`)
    + `</div>`);
  // The dock's last row: Hold / Follow / More, or Connect (the box and the battery together, 12/21) / More.
  put('bar', `<div class="ap-row">`
    + (live
      ? `<button data-ap-cmd="H" class="${steering ? 'ap-on' : ''}" ${on && !steering ? '' : 'disabled'}>Hold</button>`
        + `<button data-ap-cmd="G" class="${following ? 'ap-on' : ''}" ${on && s.route.n > 1 && !following && !S.sending ? '' : 'disabled'}>Follow</button>`
      : `<button class="ap-go" data-ap="connect" style="flex:2" ${S.linkState === 'connecting' || !bluetoothHere() ? 'disabled' : ''}>`
        + `${S.linkState === 'connecting' ? 'Connecting…' : 'Connect the box and battery'}</button>`)
    + `<button data-ap="more" class="${S.moreOpen ? 'ap-on' : ''}">${S.moreOpen ? 'More ▾' : 'More ▴'}</button></div>`);
  // The dock's top line: what it is doing, the battery and the ECHOMAP's depth (their full lines are in More).
  const bShort = bOn && b.last ? `Battery ${b.last.soc}%` : b.state === 'connecting' ? 'Battery…'
    : b.state === 'lost' ? 'Battery reconnecting' : 'Battery not paired';
  const eShort = ec.here ? (echomapLine(ec).split(' · ')[0] || '') : '';
  put('status', `<div class="ap-status"><span class="ap-chip ${chipCls}">${esc(chipText)}</span>`
    + `<span class="${bWarn ? 'ap-warn' : ''}">${esc(bShort)}</span>`
    + (eShort ? `<span class="${echomapWarn(ec) ? 'ap-warn' : ''}">${esc(eShort)}</span>` : '') + `</div>`);
  // The fish by the arch (12/28, app 1.12) under it: the last 15 minutes', and a line a bait against them. 12/30, his "Not
  // sure this is easy enough to read": each line's depth first and big, the rest after it (archLines(), live-fish.js).
  const reading = !!(ec.pic && ec.pic.arches && ec.pic.channels > 0 && Date.now() - ec.pic.t < PICTURE_STALE_MS);
  const al = ec.here ? archLines(reading) : [];
  const archRow = (l) => {
    const i = l.indexOf(' · ');
    return `<div><b style="font-size:16px">${esc(i < 0 ? l : l.slice(0, i))}</b>`
      + `${i < 0 ? '' : esc(l.slice(i))}</div>`;
  };
  put('arch', al.length ? `<div style="font-size:14px;margin-top:4px;line-height:1.35">${al.map(archRow).join('')}</div>` : '');
  // More: Speed off, Center and Park.
  put('btns', `<div class="ap-sec"><b>Speed and steering</b><div class="ap-btns">`
    + `<button class="ap-stop" data-ap-cmd="Uo;" ${on && cruise ? '' : 'disabled'} style="grid-column:1/3">Speed off (your lever drives)</button>`
    + `<button data-ap-cmd="C" ${on ? '' : 'disabled'}>Center</button>`
    + `<button data-ap-cmd="R" ${on ? '' : 'disabled'}>Park (rod all the way in)</button>`
    // THE SLOW THROTTLE TEST (12/28, firmware 12/28c). Ryan: "could we send a percentage lower than 1 to see if the motor
    // will go any slower?" Not over a speed or a hover (the box says no to it then too).
    + `<button data-ap="slow-test" ${on && !cruise && !hovering && !s.slow ? '' : 'disabled'} style="grid-column:1/3">`
    + `${s.slow ? 'Slow throttle test running' : 'Slow throttle test'}</button>`
    + `</div></div>`);
  // THE ADJUSTMENTS (11/30), folded under the steering buttons: "so I don't have to switch apps out on the water".
  const set = s.set || {};
  const seg = (k, vals, cur, fmt) => vals.map((v) => `<button data-ap-set="${k}:${v}" class="${Number.isFinite(cur) && Math.abs(cur - v) < 0.01 ? 'ap-on' : ''}" `
    + `${on && Number.isFinite(cur) ? '' : 'disabled'}>${fmt(v)}</button>`).join('');
  const num = (v, f) => (Number.isFinite(v) ? f(v) : '--');
  put('adjust', `<div class="ap-sec"><button class="ap-wide" data-ap="adjust">${S.adjustOpen ? '▾' : '▸'} Adjust`
    + `<span class="ap-muted"> · gain ${num(set.p, (v) => v.toFixed(1))} · damping ${num(set.d, (v) => v.toFixed(1))} · limit ${num(set.cap, (v) => `${v}°`)}`
    + `</span></button>`
    + (S.adjustOpen
      ? `<div class="ap-muted" style="margin-top:6px">Gain: how hard it steers back for each degree off</div><div class="ap-row">${seg('p', GAINS, set.p, (v) => v.toFixed(1))}</div>`
        + `<div class="ap-muted" style="margin-top:6px">Damping: how much it eases off while the bow is already swinging back</div><div class="ap-row">${seg('d', DAMPINGS, set.d, (v) => v.toFixed(1))}</div>`
        + `<div class="ap-muted" style="margin-top:6px">Turn limit: the most motor it uses</div><div class="ap-row">${seg('cap', CAPS, set.cap, (v) => `${v}°`)}</div>`
        + `<div class="ap-muted" style="margin-top:6px">Center: ${set.nudge != null ? esc(nudgeText(set.nudge)) : '--'}</div>`
        + `<div class="ap-row"><button data-ap-set="[" ${on ? '' : 'disabled'}>◀ ½° left</button><button data-ap-set="]" ${on ? '' : 'disabled'}>½° right ▶</button></div>`
        + `<div class="ap-muted" style="margin-top:6px">Steering held in above this much throttle (your lever or the box)</div><div class="ap-row">${seg('ilk', LIMITS, sp.limitPct, (v) => `${v}%`)}</div>`
        + `<div class="ap-muted" style="margin-top:6px">... to this much of its travel each way</div><div class="ap-row">${seg('ilkf', HALVES, sp.half, (v) => `${v}%`)}</div>`
        + `<div class="ap-muted" style="margin-top:6px">Backing straight (Hold or Follow on, your lever in reverse): the speed it backs at, mph</div><div class="ap-row">${seg('rev', BACKS, sp.revMph, (v) => v.toFixed(1))}</div>`
        + `<div class="ap-row"><button data-ap="save-center" ${on && !steering ? '' : 'disabled'}>Save the rod's spot as center</button></div>`
        + `<div class="ap-row"><button data-ap="clear-route" ${on && s.route.n && !S.sending ? '' : 'disabled'}>Clear the route in the box</button></div>`
        + (on && !s.set ? '<div class="ap-muted" style="margin-top:4px">Waiting for the box to say its settings (it does when it connects, from the 11/30 upload on).</div>' : '')
      : '')
    + `</div>`);
  put('route', `<div class="ap-sec"><b>Route</b> <span class="ap-muted">in the box: ${held}</span>`
    + `<div class="ap-row"><button data-ap="tap" class="${S.tapping ? 'ap-on' : ''}">${S.tapping ? 'Done tapping' : 'Tap a route'}</button>`
    + `${sendBtn}</div>`
    + tapHtml + dayHtml + optHtml + `</div>`);
  // THE COMPASS ON THE BOAT (firmware 11/26). In the driveway the heading was 17 deg low one way and 7 high
  // the other: the boat pulls the compass, and K, done off the boat, can't know it. L learns it from one
  // slow flat circle of the whole boat; then the bow on a known bearing (the driveway, 239-241 true) and
  // "The bow points here" sends B<deg>; for whatever steady error is left.
  put('compass', `<div class="ap-sec"><b>Compass</b> <span class="ap-muted">${s.flat
      ? 'turn the whole boat one slow full circle'
      : (s.trim != null ? `trim ${s.trim > 0 ? '+' : ''}${s.trim.toFixed(1)}°` : '')}</span>`
    + `<div class="ap-row"><button data-ap-cmd="L" class="${s.flat ? 'ap-on' : ''}" ${on && !steering ? '' : 'disabled'}>`
    + `${s.flat ? `Finish (${s.flatTurned} of 360°)` : 'Learn on the boat'}</button></div></div>`);
  // The bearing box is drawn once, so a number being typed is never redrawn away.
  put('bow', '<div class="ap-row"><input data-ap="bow" type="number" inputmode="numeric" min="0" max="359" placeholder="bow °" '
    + 'style="width:84px;min-height:40px;border-radius:7px;border:1px solid rgba(232,239,244,.28);background:#0b1623;'
    + 'color:#e8eff4;font:600 15px system-ui,sans-serif;padding:0 8px">'
    + '<button data-ap="set-bow">The bow points here</button></div>');
  put('log', `<div class="ap-sec"><span class="ap-muted">Log: ${S.logCount} lines on this phone</span>`
    + `<div class="ap-row"><button data-ap="log">Save the day's log</button></div></div>`);
  put('msg', S.msg ? `<div class="ap-msg ${S.msgBad ? 'bad' : ''}">${esc(S.msg)}</div>` : '');
  // More sits over the map from its top down to the dock, never over the dock (12/21).
  if (S.moreEl && S.moreOpen) S.moreEl.style.bottom = `${S.el.offsetHeight || 0}px`;
}

// ── START ────────────────────────────────────────────────────────────────────────────────────────
(function waitForMap() {
  let tries = 0;
  const t = setInterval(() => {
    tries += 1;
    if (state.MAP_OK && state.MAP && typeof L !== 'undefined') { clearInterval(t); build(); }
    else if (tries > 240) clearInterval(t);
  }, 500);
}());

// For the console and the tests: what the panel holds, and a way to hand it a line as if the box sent it.
if (typeof window !== 'undefined') { window._autopilot = S; S.feed = onLine; }
