"""A report's "N feet deep" is how deep the fish or the bait are, not the water under them (12/22).

Personal use only, not for distribution or resale; not for navigation.

Ryan on Wateree, 12/22: "And you are 100 percent sure that those reports that named a depth were talking water depth and
the area I am fishing in?" They were not: of the 12 striper figures read as the water for his December sweeps, five were
the fish or the bait, each "N feet deep". The sentences below are those reports' own words.
"""
import os, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import report_text as T  # noqa: E402


def kinds(text):
    return [(d['ft'], d['kind']) for d in T.depths(text)]


class FeetDeepIsTheFish(unittest.TestCase):
    def test_the_five_wateree_figures_are_the_fish_or_the_bait(self):
        self.assertEqual(kinds('Stripers are suspended about 10-18 feet deep over the channel.'), [([10, 18], 'fish')])
        self.assertEqual(kinds('Anglers are using down-lines about 20 feet deep.'), [([20], 'fish')])
        self.assertEqual(kinds('They are anywhere from the surface down to about 6-feet deep.'), [([6], 'fish')])
        self.assertEqual(kinds('We are seeing them at 20-feet deep on the graph.'), [([20], 'fish')])
        self.assertEqual(kinds('He wants his baits to be 16- or 17-feet deep.')[-1], ([17], 'fish'))

    def test_the_water_is_still_the_water(self):
        self.assertEqual(kinds('Fish the main lake in 25-40 feet of water.'), [([25, 40], 'water')])
        self.assertEqual(kinds('Try the main creek mouths in 25 feet.'), [([25], 'water')])
        self.assertEqual(kinds('Look for them in 30 foot deep water near the dam.'), [([30], 'water')])
        self.assertEqual(kinds('The water there is about 35 feet deep.'), [([35], 'water')])
        self.assertEqual(kinds('Work the 20-foot deep channel edges.'), [([20], 'water')])

    def test_the_rest_reads_as_before(self):
        self.assertEqual(kinds('They are holding at 22 feet.'), [([22], 'fish')])
        self.assertEqual(kinds('Run baits 15 feet down.'), [([15], 'fish')])
        self.assertEqual(kinds('the middle of the water column in 15-30 feet'), [([15, 30], 'fish')])


if __name__ == '__main__':
    unittest.main()
