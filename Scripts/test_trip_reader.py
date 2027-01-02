#!/usr/bin/env python3
"""Tests for trip_reader.py's bites, his depths and what it sends, and wood_from_trip.py's finder (no recording needed).

Personal use only, not for distribution or resale; not for navigation.

Checked end to end on 12/19: 18Dec26_Trip (TrollMap's recordings) gave the same 48 marks and 11 solid arches as on
12/18; 30Nov26_Trip (the card's) read its 12 bites from his journal and marks (0047-0058) with the arches before each.

    python -m unittest Scripts\\test_trip_reader.py
"""
import json, math, os, sys, tempfile, unittest
from datetime import date, datetime

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import trip_reader as T
import wood_from_trip as W


class TestBites(unittest.TestCase):
    def test_clock_time_reads_his_journal(self):
        d = date(2026, 11, 30)
        t = T.clock_t(d, '9:23 AM')
        self.assertEqual(datetime.fromtimestamp(t, T.S.EASTERN).strftime('%H:%M'), '09:23')
        self.assertEqual(datetime.fromtimestamp(T.clock_t(d, '12:05 PM'), T.S.EASTERN).hour, 12)
        self.assertEqual(datetime.fromtimestamp(T.clock_t(d, '12:05 AM'), T.S.EASTERN).hour, 0)
        self.assertIsNone(T.clock_t(d, 'noon'))

    def test_pause_presses_once_each_across_the_saved_logs(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            for n, lines in (('', ['08:25:38.889 STOP pause 1968mV pk2747', '08:25:38.989 HOLD off: pause']),
                             (' (2)', ['08:25:38.889 STOP pause 1968mV pk2747', '09:03:43.934 STOP pause 1991mV pk3119'])):
                with open(os.path.join(tmp, 'phone', f'trollmap_autopilot_log_2026-12-05{n}.txt'), 'w') as fh:
                    fh.write('\n'.join(lines) + '\n')
            p = T.pause_presses(tmp, date(2026, 12, 5))
            self.assertEqual([datetime.fromtimestamp(x, T.S.EASTERN).strftime('%H:%M:%S') for x in p],
                             ['08:25:38', '09:03:43'])

    def test_a_fish_press_is_a_bite_and_the_same_bite_as_his_mark_beside_it(self):
        # 12/19, the phone's Fish button: "FISH on" in the day log with the ECHOMAP's place, depth and water.
        d = date(2026, 12, 20)
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2026-12-20.txt'), 'w') as fh:
                fh.write('\n'.join(['08:55:10.100 FISH on 34.37544,-80.73054 31.5ft 56.7F', '08:55:10.300 > H',
                                    '08:58:00.000 FISH off', '09:40:02.500 FISH on', '10:15:00.000 STOP pause 1968mV pk2747'])
                         + '\n')
            f = T.fish_presses(tmp, d)
            self.assertEqual(len(f), 2)
            self.assertEqual((f[0]['lat'], f[0]['lon'], f[0]['depth_ft'], f[0]['water_f']), (34.37544, -80.73054, 31.5, 56.7))
            self.assertIsNone(f[1]['lat'])
            catch_t = f[0]['t'] + 25   # his ECHOMAP mark 25 s after the press
            real = T.logged_bites
            T.logged_bites = lambda day, say: [{'kind': 'catch', 'name': '0060', 't': catch_t, 'lat': 34.3755,
                                                'lon': -80.7306, 'species': 'Striped Bass', 'lure': '', 'length_in': '19'}]
            try:
                said = []
                bites = T.bites_for(tmp, d, [], [], said.append)
            finally:
                T.logged_bites = real
            self.assertEqual([b['kind'] for b in bites], ['catch', 'fish press'])
            self.assertEqual(bites[0]['fish_press'], -25, 'the press beside the fish it was')
            self.assertEqual(bites[1]['time'], '09:40:02')
            self.assertTrue(any('pause press' in s for s in said), 'a lone pause press is counted, not a bite')

    def test_a_fish_press_at_the_launch_or_before_a_rod_is_in_is_not_a_bite(self):
        # 1/1/27, his two tests: the run out 85 m from the start before the first rod went in, and the ramp at the end.
        d = date(2027, 1, 1)
        launch = (33.5, -80.5)
        north = lambda m: round(launch[0] + m / 111195.0, 6)
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2027-01-01.txt'), 'w') as fh:
                fh.write('\n'.join([f'11:06:12.000 FISH on {north(300)},-80.5 12.9ft 48.0F',
                                    '11:11:19.539 RODS in the water: R1 Freedom Tackle Ultra Diver Shad 80, chartreuse/white, on 2 colours (66 ft)',
                                    f'14:00:00.000 FISH on {north(2000)},-80.5 40.0ft 49.0F',
                                    f'17:01:27.000 FISH on {north(31)},-80.5 6.4ft 48.0F']) + '\n')
            real = T.logged_bites
            T.logged_bites = lambda day, say: []
            try:
                said = []
                bites = T.bites_for(tmp, d, [], [], said.append, launch=launch)
                said2 = []
                none = T.bites_for(tmp, d, [], [], said2.append)
            finally:
                T.logged_bites = real
            self.assertEqual([b['time'] for b in bites], ['14:00:00'])
            self.assertTrue(any('11:06:12 (before anything was in the water)' in s and '17:01:27 (at the launch)' in s
                                for s in said), said)
            # without the day's start only the card's word is read
            self.assertEqual([b['time'] for b in none], ['14:00:00', '17:01:27'])
            self.assertEqual(T.LAUNCH_NOT_FISH_M, 100)
            self.assertLess(T.metres_apart(launch, (north(31), -80.5)), 32)

    def test_a_fish_press_he_says_was_not_a_fish_is_left_out(self):
        # 12/26, his "I hit the fish on button instead of the left 10": <trip>\not_fish.txt, a press a line.
        d = date(2026, 12, 26)
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2026-12-26.txt'), 'w') as fh:
                fh.write('14:16:52.974 FISH on 33.26599,-80.01030 44.7ft 53.5F\n15:06:00.972 FISH on 33.24305,-80.00744 36.1ft 53.0F\n')
            with open(os.path.join(tmp, 'not_fish.txt'), 'w') as fh:
                fh.write('15:06:01  hit it instead of Left 10\n')
            real = T.logged_bites
            T.logged_bites = lambda day, say: []
            try:
                said = []
                bites = T.bites_for(tmp, d, [], [], said.append)
            finally:
                T.logged_bites = real
            self.assertEqual([b['time'] for b in bites], ['14:16:53'])
            self.assertTrue(any('15:06:01' in s and 'not a fish' in s for s in said), said)

    def test_under_a_bite(self):
        t0 = 1_800_000_000.0
        secs = [[t0 + s, 34.3 + s * 1e-5, -80.7, 30.0 + (s % 3) * 0.1, 2.0] for s in range(-200, 10)]
        sx = np.array(secs)
        marks = [(27.5, True, t0 - 40), (12.0, False, t0 - 70), (25.0, True, t0 - 150)]
        u = T.under_bite({'kind': 'catch', 't': t0, 'lat': None, 'lon': None}, sx, marks)
        self.assertTrue(u['sonar'])
        self.assertEqual(u['window_s'], 90)
        self.assertEqual(u['mph'], 2.0)
        self.assertEqual(u['bottom_ft'][1], 30.1)
        self.assertEqual(u['marks'], [[-40, 27.5, True], [-70, 12.0, False]])
        # A pause press alone looks back a minute more, and so finds the third.
        u2 = T.under_bite({'kind': 'pause press', 't': t0, 'lat': None, 'lon': None}, sx, marks)
        self.assertEqual(u2['window_s'], 150)
        self.assertEqual(len(u2['marks']), 3)
        # No sonar at the time.
        self.assertFalse(T.under_bite({'kind': 'catch', 't': t0 + 5000, 'lat': 1, 'lon': 1}, sx, marks)['sonar'])

    def test_the_days_bites_in_one(self):
        bites = [{'sonar': True, 'marks': [[-10, 28.0, True], [-20, 20.0, False]], 'bottom_ft': [30, 32, 33], 'mph': 2.0},
                 {'sonar': True, 'marks': [[-5, 30.0, True]], 'bottom_ft': [33, 34, 35], 'mph': 1.8},
                 {'sonar': False}]
        s = T.bites_summary(bites)
        self.assertEqual(s['bites'], 3)
        self.assertEqual(s['with_sonar'], 2)
        self.assertEqual(s['arches_ft_q'], [28.0, 29.0, 30.0])     # under 4: the range and the middle
        self.assertEqual(s['bottom_ft_q'], [32.0, 33.0, 34.0])
        self.assertIsNone(T.bites_summary([{'sonar': False}]))


class TestSnagsAndTheWoodNearThem(unittest.TestCase):
    # 12/21: wood pictured only near snags and bites, his "snags and bites works for me".
    def _secs(self, d, slow_from):
        t0 = datetime(d.year, d.month, d.day, 12, 37, 0, tzinfo=T.S.EASTERN).timestamp()
        # 1.9 mph, then from `slow_from` s the snag pulls it down to 1.0
        return t0, [[t0 + s, 33.25 + s * 1e-5, -79.99, 26.0, 1.9 if s < slow_from else 1.0] for s in range(-60, 60)]

    def _log(self, tmp, d, lines):
        os.makedirs(os.path.join(tmp, 'phone'), exist_ok=True)
        with open(os.path.join(tmp, 'phone', f'trollmap_autopilot_log_{d:%Y-%m-%d} (5).txt'), 'w') as fh:
            fh.write('\n'.join(lines) + '\n')

    def test_a_wrong_way_stop_with_the_boat_pulled_up_short_is_a_snag(self):
        d = date(2026, 12, 21)
        t0, secs = self._secs(d, 40)   # slowed 38-49 s past 12:37:00, as at 12:37:38-49
        with tempfile.TemporaryDirectory() as tmp:
            self._log(tmp, d, ['12:37:49.120 HOLD off: turning the wrong way? send X, then H', '12:37:49.300 CRUISE off: hold'])
            g = T.snag_stops(tmp, d, secs)
        self.assertEqual(len(g), 1)
        self.assertEqual(g[0]['mph'], [1.9, 1.0])

    def test_the_boxs_own_snag_stop_is_one_and_once(self):
        d = date(2026, 12, 21)
        t0, secs = self._secs(d, 40)
        with tempfile.TemporaryDirectory() as tmp:
            self._log(tmp, d, ['12:37:43.100 CRUISE off: snag? (your lever drives)', '12:37:43.110 HOLD off: snag? something pulled the bow',
                               '12:37:43.120 SNAG? the bow pulled 16 degrees round and 0.5 mph slower: motor stopped until your lever goes to off'])
            g = T.snag_stops(tmp, d, secs)
        self.assertEqual(len(g), 1)

    def test_a_wrong_way_stop_at_speed_is_not(self):
        d = date(2026, 12, 5)
        t0, secs = self._secs(d, 999)  # never slowed: a rejoin that outran its turn
        with tempfile.TemporaryDirectory() as tmp:
            self._log(tmp, d, ['12:37:49.120 HOLD off: turning the wrong way? send X, then H'])
            self.assertEqual(T.snag_stops(tmp, d, secs), [])

    def test_only_what_stood_near_a_bite_or_a_snag_is_pictured(self):
        cands = [{'no': 1, 'lat': 33.25929, 'lon': -79.99845}, {'no': 2, 'lat': 33.26929, 'lon': -79.99845},
                 {'no': 3, 'lat': 33.24200, 'lon': -80.00448}]
        near = [{'lat': 33.25950, 'lon': -79.99845, 'why': 'bite 13:13'}, {'lat': 33.24186, 'lon': -80.00448, 'why': 'snag 14:29'},
                {'lat': None, 'lon': None, 'why': 'bite with no place'}]
        got = W.near_of(cands, near)
        self.assertEqual([c['no'] for c in got], [1, 3])
        self.assertTrue(got[0]['near'].startswith('bite 13:13, '))
        self.assertEqual(W.near_of(cands, []), [])
        self.assertEqual(len(W.near_of(cands, None)), 3, 'a run by hand pictures them all')
        self.assertEqual(W.NEAR_M, 100.0)


class TestHisDepths(unittest.TestCase):
    def test_one_middle_reading_a_ten_metre_square(self):
        secs = [[0, 34.30000, -80.70000, 20.0, 2], [1, 34.30001, -80.70001, 22.0, 2], [2, 34.30002, -80.70000, 21.0, 2],
                [3, 34.30100, -80.70000, 30.0, 2], [4, 34.30200, -80.70000, float('nan'), 2]]
        cells = T.depth_cells(secs)
        self.assertEqual(len(cells), 2)
        by_ft = sorted(c[2] for c in cells)
        self.assertEqual(by_ft, [21.0, 30.0])
        self.assertEqual(sorted(c[3] for c in cells), [1, 3])
        self.assertEqual(T.depth_cells([]), [])


class TestWhichWayARampRuns(unittest.TestCase):
    """12/22, his "ramp line for backing can be built": the way out and the way in of a trip, both as the way out."""
    LAT, LON = 34.38, -80.73

    def track(self, legs, t0=1000.0, mps=0.5, step=2.0, sit=60):
        """Fixes sitting at the ramp, then along `legs` [(bearing, metres)], one every `step` seconds."""
        x = y = 0.0
        out = [(t0 + i * step, 0.2 * (i % 2), 0.2 * (i % 3)) for i in range(int(sit / step))]
        t = out[-1][0]
        for brg, m in legs:
            for _ in range(int(m / (mps * step))):
                x += mps * step * np.sin(np.radians(brg)); y += mps * step * np.cos(np.radians(brg)); t += step
                out.append((t, x, y))
        k = 111320 * np.cos(np.radians(self.LAT))
        return [[t, self.LAT + yy / 110540, self.LON + xx / k] for t, xx, yy in out]

    def test_out_and_back_in_along_one_ramp(self):
        w = T.ramp_ways(self.track([(229, 60), (180, 500), (0, 500), (49, 60)]))
        self.assertEqual([x['way'] for x in w], ['out', 'in'])
        for x in w:                                   # coming in on 49 is the way out on 229
            self.assertLess(abs(x['deg'] - 229), 4, w)
            self.assertLess(abs(x['at'][1] - self.LAT) * 110540, 12)

    def test_a_turn_at_once_a_jump_and_a_day_that_never_left_are_not_ways_out(self):
        self.assertEqual([x['way'] for x in T.ramp_ways(self.track([(229, 12), (300, 40), (180, 500)]))], ['in'])
        f = self.track([(229, 60), (180, 500)])
        jumped = [r for r in f if not 1060 < r[0] < 1190]      # no fixes from the ramp to 60 m out
        self.assertEqual([x['way'] for x in T.ramp_ways(jumped)], ['in'])
        self.assertEqual(T.ramp_ways(self.track([(229, 100), (49, 100)])), [])
        self.assertEqual(T.ramp_ways([]), [])

    def test_the_fixes_come_in_any_order_and_twice(self):
        f = self.track([(100, 60), (90, 500)])
        w = T.ramp_ways(f[200:] + f[:250])
        self.assertEqual(w, T.ramp_ways(f))
        self.assertLess(abs(w[0]['deg'] - 100), 4)


class TestWhatIsSent(unittest.TestCase):
    def test_the_track_and_the_arch_spots_stay_on_the_pc(self):
        s = {'trip': '30Nov26_Trip', 'files': [{'file': 'x'}], 'trolling_min': 300,
             'track': [[-80.7, 34.3, 30.0, 1], [-80.71, 34.31, 31.0, 2]], 'arch_spots': [[-80.7, 34.3, 28, 1]],
             'depths': {'cell_m': 10, 'pts': [[-80.7, 34.3, 30.0, 4]]}, 'bites': [{'kind': 'catch'}]}
        # a stretch with no fix is left out, and a NaN is never sent: the page could not read the trip at all (12/22)
        gap = T.trip_record({**s, 'track': s['track'] + [[None, None, None, 3]]})[0]
        self.assertEqual(len(gap['along']), 2)
        self.assertRaises(ValueError, T.trip_record, {**s, 'track': [[float('nan'), float('nan'), None, 3]]})
        rec, body = T.trip_record(s)
        self.assertNotIn('track', rec)
        self.assertNotIn('arch_spots', rec)
        self.assertEqual(rec['depths']['pts'], [[-80.7, 34.3, 30.0, 4]])
        self.assertEqual(rec['launch'], [-80.7, 34.3])
        self.assertEqual(rec['id'], 'trip_30Nov26_Trip')
        self.assertTrue(rec['lastModified'].endswith('Z'))
        self.assertEqual(json.loads(body)['kind'], 'trip_summary')
        self.assertTrue(T.worth_sending(s))
        self.assertFalse(T.worth_sending({**s, 'trolling_min': 0}))


class TestWoodFinder(unittest.TestCase):
    def test_a_clear_short_run_over_a_flat_bottom(self):
        n = 400
        t = np.arange(n) * 0.125
        lat = 34.3 + np.arange(n) * 0.9 / 111320 * 0.125 / 0.125 * 0.125   # about 0.9 m/s
        lon = np.full(n, -80.7)
        D = np.full(n, 10.0)
        stand = np.zeros(n)
        stand[200:208] = 2.5                     # 1 s, under a metre along: a stump
        stand[300:400] = 1.5                     # 12 s of it: thick bottom, not a tree
        mph = np.full(n, 2.0)
        found = W.find(t, lat, lon, D, stand, mph)
        self.assertEqual(len(found), 1)
        self.assertAlmostEqual(found[0][0], t[204])
        self.assertEqual(found[0][3], 10.0)
        # The same with no bottom on one side (a plume): not kept.
        D2 = D.copy()
        D2[180:200] = np.nan
        self.assertEqual(W.find(t, lat, lon, D2, stand, mph), [])

    def test_one_thing_on_two_passes_is_one_candidate(self):
        found = [(100.0, 34.30000, -80.70000, 10.0, 2.0, 1.0), (400.0, 34.30002, -80.70002, 10.2, 3.0, 1.5),
                 (500.0, 34.31000, -80.70000, 12.0, 1.0, 2.0)]
        c = W.merge(found)
        self.assertEqual(len(c), 2)
        self.assertEqual(c[0]['looks'], 2)
        self.assertEqual(c[0]['height_ft'], 3.0)
        self.assertEqual([x['no'] for x in c], [1, 2])


def _varint(v):
    out = bytearray()
    while True:
        b = v & 0x7f
        v >>= 7
        out.append(b | (0x80 if v else 0))
        if not v:
            return bytes(out)


def _fieldset(items):
    """Oppmann's RSD fields: a count, then (number << 3 | length) and the bytes; length 7 = a varint length after."""
    out = bytearray(_varint(len(items)))
    for fn, raw in items:
        if len(raw) < 7:
            out += _varint(fn << 3 | len(raw))
        else:
            out += _varint(fn << 3 | 7) + _varint(len(raw))
        out += raw
    return bytes(out)


def fake_rsd(path, pings):
    """A card recording in the shape rsd_clearvu() reads: records of the CHIRP (beam 1) and ClearVu (beam 4) in turn,
    each `pings` (time ms, beam, depth ft, span ft, samples)."""
    import struct
    zz = lambda x: (x << 1) ^ (x >> 63)
    mm = lambda ft: int(round(ft / 3.28084 * 1000))
    with open(path, 'wb') as fh:
        fh.write(b'\0' * 0x5000)
        for tms, beam, dep, span, s in pings:
            body = _fieldset([(1, _varint(zz(mm(dep)))), (3, _varint(0)), (4, _varint(zz(mm(span)))),
                              (7, struct.pack('<I', len(s))), (12, _varint(beam))]) + np.asarray(s, '<u2').tobytes()
            hdr = _fieldset([(0, struct.pack('<I', 0xB7E9DA86)), (4, struct.pack('<H', len(body))),
                             (5, struct.pack('<I', tms))])
            fh.write(hdr + b'\0' * 4 + body + b'\0' * 12)
        fh.write(b'\0' * 128)


class TestTheCardsClearVu(unittest.TestCase):
    """12/19: the wood finder on the card's recordings, ClearVu read by its fields (decode()'s offset is the CHIRP's)."""

    def test_only_beam_four_in_the_windows_on_the_chirps_clock(self):
        s = np.r_[np.full(10, 40000), np.linspace(100, 3000, 54)]   # a bright transmit band, then the water
        pings = []
        for k in range(400):
            pings.append((100 * k, 1, 20.0, 30.0, np.full(64, 7)))
            pings.append((100 * k + 5, 4, 20.0, 30.0, s))
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, 'X.RSD')
            fake_rsd(p, pings)
            r = W.rsd_clearvu(p, 1000.0, [(10.0, 20.0)])    # the CHIRP's offset: 1 s
            self.assertIsNotNone(r)
            t, Z, E, D = r
            self.assertTrue(np.all((t >= 10.0) & (t <= 20.0)))
            self.assertEqual(len(t), 100)                     # pings 90-189, every 0.1 s
            self.assertAlmostEqual(t[0], 10.005)
            self.assertAlmostEqual(float(np.median(D)), 20.0, places=2)
            self.assertAlmostEqual(Z[-1], 29.95, places=2)
            self.assertTrue(np.all(E[:, Z < 1.0] == 0))       # no bright bar at the top
            self.assertGreater(E[0, -20], E[0, 60])           # the ramp: brighter deeper
            self.assertIsNone(W.rsd_clearvu(p, 1000.0, [(500.0, 600.0)]))   # nothing in that window

    def test_a_card_with_no_clearvu(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, 'X.RSD')
            fake_rsd(p, [(100 * k, 1, 20.0, 30.0, np.full(64, 7)) for k in range(400)])
            self.assertIsNone(W.rsd_clearvu(p, 0.0, [(0.0, 40.0)]))


class TestTheWords(unittest.TestCase):
    def test_grass_is_a_kind_and_the_first_look(self):
        text = W.prompt_text()
        if text is None:
            self.skipTest("the kit's prompt.txt is not beside the repo")
        self.assertIn('"grass": weeds or grass', text)
        self.assertIn('| "grass" |', text)
        self.assertIn('Grass and weeds draw', text)
        self.assertNotIn('river in South Carolina', text.replace('lake or river in South Carolina', ''))
        self.assertTrue(W.first_look({'looks': 2, 'height_ft': 1.0}))
        self.assertTrue(W.first_look({'looks': 1, 'height_ft': 2.0}))
        self.assertFalse(W.first_look({'looks': 1, 'height_ft': 1.9}))


class TestTheRead(unittest.TestCase):
    def test_parse_and_an_old_answer_is_not_taken_for_a_new_candidate(self):
        self.assertEqual(W.parse('```json\n{"kind": "wood", "top_ft": 14.2}\n```')['top_ft'], 14.2)
        self.assertIsNone(W.parse('no object here'))
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'wood'))
            cands = [{'no': 1, 't': 100.0, 'picture': 'img\\w01.jpg', 'clearvu': True},
                     {'no': 2, 't': 200.0, 'picture': 'img\\w02.jpg', 'clearvu': True},
                     {'no': 3, 't': 300.0, 'picture': 'img\\w03.jpg', 'clearvu': False}]
            def put(name, obj):
                with open(os.path.join(tmp, 'wood', name), 'w', encoding='utf-8') as fh:
                    fh.write(obj if isinstance(obj, str) else json.dumps(obj))
            put('candidates.json', {'candidates': cands})
            put('prompt.txt', 'words')
            # w01 answered for this candidate; w02's answer was for one found at another time (the trip found again).
            put('answers.json', {'w01': {'t': 100.0, 'parsed': {'kind': 'wood'}}, 'w02': {'t': 950.0, 'parsed': {'kind': 'fish'}}})
            r = W.read(tmp, dry=True)
            self.assertEqual(r['answered'], 1)
            self.assertEqual(r['left'], 1, 'w02 asked again; w03 (the CHIRP alone) never sent')


class TestMotorStatus(unittest.TestCase):
    """12/28: the motor's own status (MSTAT, firmware 12/28b on) and the slow throttle test's steps, from the day log."""
    # His 100% in the garage (12/28 15:3x): prop -793 (forward), 26.41 V, running (03), running mode (14), 16 W.
    FULL = 'A001FFF3FCE70011FFAD069A069AFFF4FD62FBAA000314000000000030CD08A208A20A0F00100009FB'
    REST = 'A0010000000000000000069C069C00000000000000020400000000002F86094109410A8F0000000034'

    def _log(self, tmp, name, lines):
        os.makedirs(os.path.join(tmp, 'phone'), exist_ok=True)
        with open(os.path.join(tmp, 'phone', name), 'w') as fh:
            fh.write('\n'.join(lines) + '\n')

    def test_reads_the_motor_status_once_each(self):
        with tempfile.TemporaryDirectory() as tmp:
            self._log(tmp, 'trollmap_autopilot_log_2026-12-28.txt',
                      [f'15:31:00.100 MSTAT {self.REST}', f'15:31:02.100 MSTAT {self.FULL}', '15:31:03.000 MSTAT A0019',
                       '15:31:04.000 MSTAT 4001FFF3', '15:31:05.000 HDG 200 GPS s9 1.6'])
            self._log(tmp, 'trollmap_autopilot_log_2026-12-28 (2).txt', [f'15:31:02.100 MSTAT {self.FULL}'])
            ms = T.motor_lines(tmp, date(2026, 12, 28))
            self.assertEqual(len(ms), 2, 'the same line in two saved logs once; an odd, short or non-A0 line left out')
            self.assertEqual({k: ms[1][k] for k in ('run', 'mode', 'fault', 'prop', 'watts', 'volts', 'temp_a', 'temp_b')},
                             {'run': 3, 'mode': 0x14, 'fault': 0, 'prop': 793, 'watts': 16, 'volts': 26.41,
                              'temp_a': 2210, 'temp_b': 2575})
            self.assertEqual((ms[0]['run'], ms[0]['prop'], ms[0]['watts']), (2, 0, 0))

    def test_curve_starts_faults_and_the_slow_test(self):
        d = date(2026, 12, 30)
        t0 = datetime(2026, 12, 30, 10, 0, tzinfo=T.S.EASTERN).timestamp()
        # the boat going north at 1.0 mph, one fix a second, for 10 minutes
        secs = [[t0 + k, 33.2 + k * 0.447 / 110540, -80.0, 30.0, 1.0] for k in range(600)]
        hhmmss = lambda s: datetime.fromtimestamp(t0 + s, T.S.EASTERN).strftime('%H:%M:%S.000')
        lines = [f'{hhmmss(s)} MSTAT {self.FULL}' for s in range(20, 300, 2)]
        # 40 min with no status, then on again; then a fault reading
        cold = self.FULL[:50] + '01' + self.FULL[52:]          # byte 25 = 01
        lines += [f'{hhmmss(2700)} MSTAT {self.REST}', f'{hhmmss(2702)} MSTAT {cold}', f'{hhmmss(2704)} MSTAT {cold}']
        lines += [f'{hhmmss(200)} SLOW 20.00% (1 of 5): motor running, boat 1.02 mph, speed number 308 to 316, watts 5 to 5',
                  f'{hhmmss(210)} SLOW 0.25% (15 of 15): motor running, speed number 189 to 195',
                  f'{hhmmss(220)} SLOW 2.00% (9 of 18): motor running, speed number 200 to 205, watts 2 to 2',
                  f'{hhmmss(230)} SLOW 5.00% (3 of 5): motor running, boat --, speed number 218 to 223, watts 2 to 3']
        with tempfile.TemporaryDirectory() as tmp:
            self._log(tmp, 'trollmap_autopilot_log_2026-12-30.txt', lines)
            said = []
            mo = T.motor_summary(tmp, d, secs, said.append)
        self.assertEqual(mo['readings'], 140 + 3)
        self.assertAlmostEqual(mo['running_min'], 4.8, places=1)
        self.assertEqual([c[:3] for c in mo['curve']], [[780, 0, 139]], 'steady at 793 going north: one cell')
        self.assertAlmostEqual(mo['curve'][0][3], 1.0, places=2)
        self.assertEqual(mo['curve'][0][4], 16)
        self.assertEqual([(s['off_min'], s['temp_a']) for s in mo['starts']], [(None, 2210), (40, 2369)])
        self.assertEqual([f['byte25'] for f in mo['faults']], [1], 'a standing fault once')
        st = mo['slow_test']
        self.assertEqual([(s['pct'], s['step'], s['of'], s['boat_mph'], s['prop'], s['watts']) for s in st],
                         [(20.0, 1, 5, 1.02, [308, 316], [5, 5]), (0.25, 15, 15, None, [189, 195], None),
                          (2.0, 9, 18, None, [200, 205], [2, 2]), (5.0, 3, 5, None, [218, 223], [2, 3])])
        self.assertEqual(st[0]['course'], 0)
        self.assertAlmostEqual(st[0]['echomap_mph'], 1.0, places=2)
        self.assertTrue(any(s.startswith('  prop 780-799: 1.00 mph, 16 W') for s in said), said)

    def test_nothing_without_the_lines(self):
        with tempfile.TemporaryDirectory() as tmp:
            self._log(tmp, 'trollmap_autopilot_log_2026-12-30.txt', ['10:00:00.000 HDG 200'])
            self.assertIsNone(T.motor_summary(tmp, date(2026, 12, 30), [], [].append))


class TestChop(unittest.TestCase):
    """12/28: the chop he rode, the box's WAVE lines (firmware 12/28f on), by the hour while trolling."""

    def test_minutes_by_the_hour_without_the_fish(self):
        d = date(2026, 12, 30)
        t0 = datetime(2026, 12, 30, 9, 50, tzinfo=T.S.EASTERN).timestamp()
        # trolling at 1.8 mph for 30 minutes, then sitting still for 10
        secs = [[t0 + k, 33.2 + k * 0.8 / 110540, -80.0, 30.0, 1.8 if k < 1800 else 0.0] for k in range(2400)]
        hm = lambda s: datetime.fromtimestamp(t0 + s, T.S.EASTERN).strftime('%H:%M:%S.000')
        lines = [f'{hm(60 * k)} WAVE rms {0.5 + k / 100:.2f} p90 {1.0 + k / 50:.2f} max 2.00 swing 2.1 n 600' for k in range(1, 41)]
        lines += [f'{hm(60 * 20 + 5)} FISH on 33.2,-80.0', f'{hm(60 * 20 + 5)} WAVE rms 9.00 p90 9.00 max 9.00 swing x n 600',
                  '09:00:00.000 WAVE rms bad']
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2026-12-30.txt'), 'w') as fh:
                fh.write('\n'.join(lines) + '\n')
            said = []
            ch = T.chop_summary(tmp, d, secs, 3.0, said.append)
        self.assertEqual(len(ch['minutes']), 40, 'the badly formed lines left out')
        trolling = [r for r in ch['minutes'] if r[5]]
        # minutes 1-30 trolling, less those ending 0-6 min after the Fish press at 20:05 (minutes 21-26)
        self.assertEqual([int(round((r[0] - t0) / 60)) for r in trolling], [k for k in range(1, 31) if not 21 <= k <= 26])
        self.assertEqual([h[:2] for h in ch['by_hour']], [[9, 9], [10, 15]])
        self.assertTrue(any(s.startswith('  10:00  the boat') for s in said), said)

    def test_nothing_without_the_lines(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2026-12-30.txt'), 'w') as fh:
                fh.write('10:00:00.000 HDG 200\n')
            self.assertIsNone(T.chop_summary(tmp, date(2026, 12, 30), [], 3.0, [].append))


class TestPush(unittest.TestCase):
    """12/29: the push the boat felt, from the throttle the speed hold needed against the way the boat went."""

    @staticmethod
    def day(legs, push=6.0, frm=240.0, t0=None):
        """A pretend day: each leg (course, mph, seconds) straight, the hold's throttle 30 + 20 x mph + push x cos(course - frm)."""
        t0 = t0 or datetime(2026, 12, 30, 10, 0, tzinfo=T.S.EASTERN).timestamp()
        lat, lon, t, secs, lines = 33.2, -80.0, t0, [], []
        for crs, mph, n in legs:
            thr = 30 + 20 * mph + push * math.cos(math.radians(crs - frm))
            for _ in range(n):
                hm = datetime.fromtimestamp(t, T.S.EASTERN).strftime('%H:%M:%S.000')
                lines.append(f'{hm} CRUISE {mph:.1f} gps {mph:.1f} thr {int(round(thr))}% go running moved {mph:.2f}')
                secs.append([t, lat, lon, 30.0, mph])
                m = mph / 2.23694
                lat += m * math.cos(math.radians(crs)) / 110540
                lon += m * math.sin(math.radians(crs)) / (111320 * math.cos(math.radians(lat)))
                t += 1
        return secs, lines

    def run_day(self, secs, lines, wind=None):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2026-12-30.txt'), 'w') as fh:
                fh.write('\n'.join(lines) + '\n')
            said = []
            return T.push_summary(tmp, date(2026, 12, 30), secs, 3.0, said.append, wind), said

    def test_the_way_it_came_from_and_how_hard(self):
        legs = [(c, 2.0, 240) for c in range(0, 360, 45)] + [(c, 1.7, 240) for c in range(0, 360, 45)]
        secs, lines = self.day(legs)
        wind = {'name': 'plan', 'model': 'NBM', 'by_hour': {10: [5.0, 240.0, 11.0]}, 'other': None}
        pu, said = self.run_day(secs, lines, wind)
        self.assertAlmostEqual(pu['throttle_per_mph'], 20, delta=2)
        self.assertEqual([r[0] for r in pu['hours']], [10])
        h = pu['hours'][0]
        self.assertLess(abs(h[2] - 240), 10, h)
        self.assertAlmostEqual(h[3], 12, delta=1.5)     # twice the 6: straight into it against straight with it
        self.assertEqual(h[7:], [5.0, 240.0, 11.0])
        self.assertTrue(any('pushed from the WSW' in s and "forecast WSW 5 mph, gusts 11" in s for s in said), said)

    def test_no_read_going_one_way_or_turning(self):
        secs, lines = self.day([(90, 2.0, 1800)])
        pu, said = self.run_day(secs, lines)
        self.assertEqual(pu['hours'], [])
        self.assertEqual(pu['one_way_hours'], [10])
        # the turns: legs of 20 s, every half-minute has a corner in it
        secs, lines = self.day([(c, 2.0, 20) for c in list(range(0, 360, 45)) * 12])
        pu, said = self.run_day(secs, lines)
        self.assertLess(pu['stretches'], 20)

    def test_nothing_without_the_hold(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, 'phone'))
            with open(os.path.join(tmp, 'phone', 'trollmap_autopilot_log_2026-12-30.txt'), 'w') as fh:
                fh.write('10:00:00.000 THR lever +4% motor ready\n')
            self.assertIsNone(T.push_summary(tmp, date(2026, 12, 30), [], 3.0, [].append))


class TestWaterRoute(unittest.TestCase):
    """12/28: his water temperature along the route, a point a minute, from the readings the day's range came from."""

    def test_a_point_a_minute_with_the_warmest_and_coolest(self):
        t0 = datetime(2026, 12, 30, 10, 0, tzinfo=T.S.EASTERN).timestamp()
        # 5 minutes, 8 readings a second, the water warming 0.5 F a minute as the boat goes north; one bad row
        pts = [[t0 + k / 8, 33.2 + k / 8 * 1e-5, -80.0, 50.0 + 0.5 * int(k / 480)] for k in range(2400)]
        pts.append([t0 + 3, float('nan'), -80.0, 99.0])
        wr = T.water_route(pts)
        self.assertEqual(len(wr['pts']), 5)
        self.assertEqual([r[2] for r in wr['pts']], [50.0, 50.5, 51.0, 51.5, 52.0], 'the NaN row left out')
        self.assertEqual(wr['warmest'][2], 52.0)
        self.assertEqual(datetime.fromtimestamp(wr['coolest'][3], T.S.EASTERN).strftime('%H:%M'), '10:00')
        self.assertEqual(wr['cols'], ['lon', 'lat', 'F', 't'])
        self.assertAlmostEqual(wr['pts'][0][1], 33.2 + 30 * 1e-5, places=5)

    def test_nothing_without_readings(self):
        self.assertIsNone(T.water_route([]))
        self.assertIsNone(T.water_route([[1.0, float('nan'), 2.0, 3.0]]))


if __name__ == '__main__':
    unittest.main()
