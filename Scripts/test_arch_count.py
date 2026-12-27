#!/usr/bin/env python3
"""Tests for arch_count.py: his fish counted by the arch (12/27), on pictures drawn here (no recording needed).

Personal use only, not for distribution or resale; not for navigation.

Checked end to end on the pictures he judged (HIS_STRIPER_RULE_ON_MOULTRIE_2026-12-26.md): by the ramp 4 ("about 4"),
0072 7 ("7-8 or more"), the 11/8 school 39, the bait cloud he called bait 4 of 42 candidates, the bubble column 0.

    python -m unittest Scripts\\test_arch_count.py
"""
import os, sys, unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import arch_count as AC
import trip_reader as T

Z = np.round(np.arange(0, 40, 0.1), 1)
N = 240


def picture(bottom=35.0):
    return np.zeros((N, len(Z)), np.float32), np.full(N, bottom)


def arch(Sc, mid, top_ft, half=20, curve=0.004, thick=0.4, lit=0.6):
    """An arch as the sounder draws one: its top edge comes up to `top_ft` at ping `mid` and goes back down."""
    for i in range(mid - half, mid + half + 1):
        z = top_ft + curve * (i - mid) ** 2
        a = int(round(z / 0.1)); b = int(round((z + thick) / 0.1))
        Sc[i, a:b] = lit


class TestTheArchCount(unittest.TestCase):
    def test_one_arch_is_one_fish(self):
        Sc, D = picture()
        arch(Sc, 100, 20.0)
        f = AC.fish(Sc, Z, D)
        self.assertEqual(len(f), 1)
        self.assertAlmostEqual(f[0][1], 20.0, delta=0.3)
        self.assertLessEqual(abs(f[0][0] - 100), 3)

    def test_two_arches_touching_are_two_fish(self):
        # a foot apart, the way his 4:19 PM stack by the ramp sat: the reader's marks saw one thick piece
        Sc, D = picture()
        arch(Sc, 100, 20.0)
        arch(Sc, 102, 21.0)
        arch(Sc, 104, 22.0)
        self.assertEqual(len(AC.fish(Sc, Z, D)), 3)

    def test_a_school_counts_each_arch(self):
        Sc, D = picture()
        for k, (mid, top) in enumerate([(40, 12), (60, 15), (80, 13), (100, 18), (120, 16), (140, 22), (160, 20), (190, 25)]):
            arch(Sc, mid, float(top))
        self.assertEqual(len(AC.fish(Sc, Z, D)), 8)

    def test_a_speck_is_not_a_fish(self):
        Sc, D = picture()
        arch(Sc, 100, 20.0, half=3)            # 7 pings: a speck of bait, not a whole arch
        self.assertEqual(AC.fish(Sc, Z, D), [])

    def test_a_cloud_of_bait_is_not_fish(self):
        Sc, D = picture()
        rng = np.random.default_rng(1)
        a, b = int(10 / 0.1), int(16 / 0.1)
        Sc[60:140, a:b] = 0.35 + 0.3 * rng.random((80, b - a))
        self.assertLessEqual(len(AC.fish(Sc, Z, D)), 1)

    def test_a_thing_standing_on_the_bottom_is_not_a_fish(self):
        # bait lying on a hump, or grass: lit from its top all the way down to the bottom line
        Sc, D = picture(bottom=30.0)
        for i in range(60, 140):
            top = 25.0 + 0.003 * (i - 100) ** 2
            Sc[i, int(round(top / 0.1)):int(round(30.0 / 0.1))] = 0.6
        self.assertEqual(AC.fish(Sc, Z, D), [])

    def test_nothing_within_2_ft_of_the_bottom(self):
        Sc, D = picture(bottom=30.0)
        arch(Sc, 100, 28.5)                     # in the reader's 2 ft over the bottom
        self.assertEqual(AC.fish(Sc, Z, D), [])


class TestWhatIsKept(unittest.TestCase):
    def test_water_fish_keeps_the_miles_and_the_fish(self):
        wf = T.water_fish([[44.0, 31.2], [45.5, 33.0]], {22: 1609.344, 20: 0.0, 15: 804.672})
        self.assertEqual(wf['bin_ft'], T.WATER_BIN_FT)
        self.assertEqual(wf['km'], [[30, 0.805], [44, 1.609]])
        self.assertEqual(wf['fish'], [[44.0, 31.2], [45.5, 33.0]])

    def test_it_goes_to_the_app(self):
        s = {'trip': '27Dec26_Trip', 'track': [[-80.0, 33.2, 40.0, 1]], 'water_fish': T.water_fish([[44.0, 31.0]], {22: 1000.0})}
        rec, raw = T.trip_record(s)
        self.assertIn('water_fish', rec)
        self.assertNotIn('track', rec)


if __name__ == '__main__':
    unittest.main()