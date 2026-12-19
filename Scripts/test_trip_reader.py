#!/usr/bin/env python3
"""Tests for trip_reader.py's bites, his depths and what it sends, and wood_from_trip.py's finder (no recording needed).

Personal use only, not for distribution or resale; not for navigation.

Checked end to end on 12/19: 18Dec26_Trip (TrollMap's recordings) gave the same 48 marks and 11 solid arches as on
12/18; 30Nov26_Trip (the card's) read its 12 bites from his journal and marks (0047-0058) with the arches before each.

    python -m unittest Scripts\\test_trip_reader.py
"""
import json, os, sys, tempfile, unittest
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


class TestWhatIsSent(unittest.TestCase):
    def test_the_track_and_the_arch_spots_stay_on_the_pc(self):
        s = {'trip': '30Nov26_Trip', 'files': [{'file': 'x'}], 'trolling_min': 300,
             'track': [[-80.7, 34.3, 30.0, 1], [-80.71, 34.31, 31.0, 2]], 'arch_spots': [[-80.7, 34.3, 28, 1]],
             'depths': {'cell_m': 10, 'pts': [[-80.7, 34.3, 30.0, 4]]}, 'bites': [{'kind': 'catch'}]}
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


if __name__ == '__main__':
    unittest.main()
