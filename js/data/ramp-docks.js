/**
 * ramp-docks.js -- ramps whose docks have been measured off a photo from above: which way the lane between them runs.
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * Ryan, 2026-12-22, with two screenshots of his Wateree ramp: "is there any way to tell from these photos whether you
 * have the right heading and everything?" There was, and it was not right. His trips gave 230 (ramp-line.js): the runs
 * back in read 235-238, the runs out 222-231, because he starts round toward his first sweep before he is clear. The two
 * docks he launches between run 235-239 in both photos (Google 239 and 235, Esri 237 and 235). At 230 the stern is
 * pointed at the dock on his right as he sits, the one he fended off that morning.
 *
 * So a ramp here goes by its docks, whatever the trips say. `at` is where he launches, `out` the way out (true), `endM`
 * how far from there the docks end.
 */
export const RAMP_DOCKS = [
  // Wateree, the USAF recreation area: the lane between the north-west dock and the middle one, about 7.4 m clear.
  { at: [-80.73079, 34.38043], out: 236, endM: 16, from: 'docks in his photos, 2026-12-22' },
];
