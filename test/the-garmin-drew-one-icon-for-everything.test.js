// THE GARMIN DREW ONE ICON FOR EVERYTHING, AND IT WAS PROBABLY THE BLANK ONE.
//
// Ryan, 2026-09-18: *"i dont remember any symbols being used on my echomap..."*. He would not have:
// every chart mark this app wrote carried `sym: 'Shallow Water'`. In the day he exported, 80 of the
// 81 waypoints had that one symbol and the 81st was the launch.
//
// AND `Shallow Water` IS PROBABLY NOT A SYMBOL HIS UNIT HAS. His ECHOMAP UHD2 93sv wrote its own
// GPX -- `creator="ECHOMAP UHD2 93sv"`, 788 waypoints -- and used seven symbols, none of them that
// one. A string the unit does not know falls back to the default pin, which is why they all looked
// the same and why nothing was lost by guessing here: a wrong name is exactly the status quo.
//
// THE NAMES ARE FROM HIS HARDWARE. `Triangle, Red` and `Square, Red` came out of an ActiveCaptain
// export he made on 2026-09-18, which is what settled the shape-comma-colour form; `Flag, Green`,
// `Flag, Red`, `Underwater Tree`, `Boat Ramp` and `Waypoint` came from the unit's own file.
//
// SINCE 12/30 NO CHARTED STRUCTURE GOES TO HIS UNIT, so the symbols went with it (plan-tracks.js planWaypoints(), his
// "Clutter"). What is left here is the label the model and the cards read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markLabel } from '../js/modules/plan-candidates.js';

test('the name on the waypoint is the name in the plan', () => {
  // One function, two readers. The GPX name and the model's `what` string came from two different
  // pieces of code, which is how a river bend reached the chartplotter called a cove.
  //
  // THE BEND BELONGS TO THE SCOUR, NOT TO THE BANK. Ryan, 2026-09-19: "an outside bend shouldn't be
  // in 1 ft of water... that should be the deepest part of the river", and "what the hell is a cove
  // on a river?" On congaree_river the holes run a median of 12.1 ft with 128 of 189 on the outside,
  // while the coves stamped outside run 3 ft -- so the hole wears the bend, a bank feature is named
  // for its bank, and no river feature is called a cove.
  assert.equal(markLabel('hole', 'outside'), 'outside bend hole');
  assert.equal(markLabel('ledge', 'outside'), 'outside bend ledge');
  assert.equal(markLabel('hole', 'inside'), 'inside bend hole');
  assert.equal(markLabel('cove', 'outside'), 'outside bank');
  assert.equal(markLabel('point', 'inside'), 'inside bank');
  assert.equal(markLabel('cove', 'inside'), 'inside bank');
  assert.equal(markLabel('point', 'outside'), 'outside bank');
  // A LAKE STILL HAS COVES. No bend_side, no rename.
  assert.equal(markLabel('cove', null), 'cove');
  assert.equal(markLabel('point', null), 'point');
  assert.equal(markLabel('hole', null), 'hole');
  assert.equal(markLabel('creek_mouth', null), 'creek mouth', 'underscores are not read at 2 mph');
  assert.equal(markLabel(undefined, null), 'mark');
});
