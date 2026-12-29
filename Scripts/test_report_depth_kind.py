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


class ADepthIsAboutTheFishItsSentenceNames(unittest.TestCase):
    """12/29: a depth counts for the fish its own sentence names, else the nearest one before it (his "1 and 2 I am
    good with you doing")."""
    CATFISH_CREEKS = ('The water is high and muddy, but Captain Rodger Taylor (803-517-7828) reports that in 6-11 feet '
                      'of water there is a very good shallow bite for catfish in creeks. The creeks are full of bait, and '
                      'numbers of blue catfish from 8-25 pounds are very good at anchor with cut bait. You also have a '
                      'decent chance of picking up a nice striped bass on this pattern.')

    def about(self, text):
        return [(d['ft'], d['about']) for d in T.depths(text)]

    def test_the_catfish_creek_depth_is_the_catfish(self):
        self.assertEqual(self.about(self.CATFISH_CREEKS)[0], ([6, 11], ['catfish']))

    def test_a_sentence_with_no_fish_takes_the_one_before(self):
        text = 'Stripers are on the main lake points. Look for them in 25-35 feet of water. Crappie are in 12 feet.'
        self.assertEqual(self.about(text), [([25, 35], ['striped bass']), ([12], ['crappie'])])

    def test_bass_minnows_are_bait_not_the_fish(self):
        text = ('Also, look for striped bass action in the same areas as the blue cats. Down-lining live shad or bass '
                'minnows 15 to 18 feet down should bring them to the boat.')
        self.assertEqual(self.about(text), [([15, 18], ['striped bass', 'catfish'])])

    def test_no_fish_named_before_it_is_the_reports(self):
        self.assertEqual(self.about('Fish the main lake in 25-40 feet of water.'), [([25, 40], [])])


if __name__ == '__main__':
    unittest.main()
