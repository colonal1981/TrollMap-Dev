#!/usr/bin/env python3
"""Tests for satellite_water.py's own arithmetic (no network).

Personal use only, not for distribution or resale; not for navigation.

    python -m unittest Scripts\\test_satellite_water.py
"""
import math, os, sys, unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import satellite_water as SW


class TestUnits(unittest.TestCase):
    def test_sentinel_red_carries_its_offset_from_baseline_four(self):
        self.assertAlmostEqual(float(SW.s2_red(1500, '05.13')), 0.05)
        self.assertAlmostEqual(float(SW.s2_red(500, '03.01')), 0.05)

    def test_landsat_surface_temperature_in_f(self):
        # 293.15 K is 68 F
        dn = (293.15 - 149.0) / 0.00341802
        self.assertAlmostEqual(float(SW.landsat_f(dn)), 68.0, places=2)

    def test_landsat_water_without_cloud(self):
        water, cloud, shadow = 1 << 7, 1 << 3, 1 << 4
        got = SW.landsat_clear_water(np.array([water, water | cloud, water | shadow, 0]))
        self.assertEqual(got.tolist(), [True, False, False, False])


class TestRule(unittest.TestCase):
    def test_a_power_law_comes_back(self):
        red = np.linspace(0.01, 0.12, 40)
        sec = 0.35 * red ** -0.5
        r = SW.fit_rule(list(zip(red, sec)))
        self.assertAlmostEqual(r['a'], 0.35, places=3)
        self.assertAlmostEqual(r['b'], -0.5, places=3)
        self.assertLess(r['r'], -0.99)
        self.assertEqual(r['n'], 40)
        self.assertAlmostEqual(float(SW.secchi_from(0.04, r)), 0.35 * 0.04 ** -0.5, places=2)

    def test_too_few_and_bad_values(self):
        self.assertIsNone(SW.fit_rule([(0.02, 2.0), (0.0, 1.0), (0.03, -1)]))
        self.assertTrue(math.isnan(float(SW.secchi_from(0.0, {'a': 1, 'b': -0.5}))))


class TestCells(unittest.TestCase):
    def test_pixels_to_squares(self):
        # 2 x 2 squares of 250 m, each 8 x 8 pixels of ~31 m, the value the square's number; one pixel empty
        dy = 250 / 110540 / 8
        la0 = math.floor(34.4 * 110540 / 250) * 250 / 110540 + dy / 2
        kx = 111320 * math.cos(math.radians(la0 + 7.5 * dy))      # the squares' width at the pixels' middle latitude
        dx = 250 / kx / 8
        lon0 = math.floor(-80.8 * kx / 250) * 250 / kx + dx / 2
        LON, LAT = np.meshgrid(lon0 + np.arange(16) * dx, la0 + np.arange(16) * dy)
        val = (LON > lon0 + 7.5 * dx).astype(float) + 2 * (LAT > la0 + 7.5 * dy)
        val[0, 0] = np.nan
        c = SW.cells(LON, LAT, val)
        self.assertEqual(len(c), 4)
        self.assertEqual(sorted(x[2] for x in c), [0, 1, 2, 3])
        self.assertEqual(sorted(x[3] for x in c), [63, 64, 64, 64])
        self.assertEqual(SW.cells(LON, LAT, np.full_like(val, np.nan)), [])

    def test_each_square_carries_its_own_numbers_at_the_latitude_given(self):
        # The page puts a sweep's points in squares with the record's lat0 (js/utils/satellite-water.js squareOf()), so
        # a cell's ix, iy must be the floor of its pixels' positions at that same latitude.
        lat0 = 34.45
        kx = 111320 * math.cos(math.radians(lat0))
        LON, LAT = np.meshgrid(-80.8 + np.arange(20) * 0.0003, 34.4 + np.arange(20) * 0.0003)
        c = SW.cells(LON, LAT, np.ones_like(LON), lat0=lat0)
        for lon, lat, v, n, ix, iy in c:
            self.assertEqual(ix, math.floor(lon * kx / 250))
            self.assertEqual(iy, math.floor(lat * 110540 / 250))
        self.assertEqual(sum(x[3] for x in c), 400)


class TestRecord(unittest.TestCase):
    SEEN = {'slug': 'wateree_lake', 'made': '2026-12-28T23:00:00+00:00', 'to': '2026-12-28', 'days': 10, 'tdays': 16,
            'cell_m': 250, 'lat0': 34.4, 'clarity': {'pass': '2026-12-20T16:10Z', 'item': 'S2A_x', 'cells': [[-80.8, 34.4, 2.0, 60, 1, 2]]},
            'temperature': {'why': 'no Landsat pass'}, '_sec': 'never sent'}

    def test_filed_where_the_page_reads_it_in_its_own_time_spelling(self):
        rec, body = SW.record(self.SEEN)
        self.assertEqual((rec['id'], rec['key'], rec['kind']), ('satellite_wateree_lake', 'satellite_wateree_lake', 'satellite_water'))
        self.assertRegex(rec['lastModified'], r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$')
        self.assertNotIn('_sec', rec)
        self.assertIn(b'"kind":"satellite_water"', body)

    def test_the_same_passes_on_another_evening_are_not_sent_again(self):
        a, _ = SW.record(self.SEEN)
        b, _ = SW.record({**self.SEEN, 'made': '2026-12-29T23:00:00+00:00', 'to': '2026-12-29'})
        self.assertEqual(SW.digest(a), SW.digest(b))
        c, _ = SW.record({**self.SEEN, 'clarity': {**self.SEEN['clarity'], 'item': 'S2B_y'}})
        self.assertNotEqual(SW.digest(a), SW.digest(c))


if __name__ == '__main__':
    unittest.main()
