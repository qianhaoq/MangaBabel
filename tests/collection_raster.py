"""Synthetic rasters only. Supply the worker code directory as argv[1]."""

from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve()))
from cleanroom import intervene, on_white, paper_counter
from coverage_check import distributed_ink, unboxed


class PaperEvidence(unittest.TestCase):
    def test_manual_white_fill_preserves_the_plate_across_a_colour_rule(self):
        src = np.full((300, 300, 3), 255, np.uint8)
        src[85:96, :, 1:] = 0
        for manual in (False, True):
            with self.subTest(manual=manual):
                paper = src.copy()
                paper[60:240, 60:240] = 255
                layers = dict(src=src, paper=paper, A=paper.copy(),
                              text=np.zeros((300, 300, 4), np.uint8))
                block = dict(key="1", text="A", box=[200, 200, 800, 800],
                             kind="caption", solid=True, bg="#ffffff", size=30,
                             manual=manual, locked=manual)
                history, _ = intervene(layers, [block], None)
                if manual:
                    self.assertFalse(history)
                    self.assertTrue((layers["A"][90, 150] == 255).all())
                else:
                    self.assertEqual(history["1"]["mode"], "restore-edge")
                    np.testing.assert_array_equal(layers["A"][90, 150], src[90, 150])

    def test_rule_uses_a_stable_core_despite_an_intermittent_fringe(self):
        for width, em in [(3, 36), (5, 60), (7, 80)]:
            with self.subTest(width=width):
                src = np.full((400, 320), 255, np.uint8)
                src[70 : 70 + em * 2, 100 : 100 + width] = 12
                src[70 : 70 + em * 2 : 22, 100 + width] = 125
                mask = on_white(src, src, [70, 85, 235, 280], em)
                self.assertIsNotNone(mask)
                self.assertTrue(mask[src == 12].all())
                self.assertFalse(mask[:, :90].any())

    def test_edges_and_unstable_hairlines_stay_intact(self):
        for kind in ("touch", "edge", "slant", "unseen"):
            with self.subTest(kind=kind):
                src = np.full((400, 320), 255, np.uint8)
                src[70:190, 100:105] = 15
                old = src
                if kind == "touch":
                    src[65:194, 108:115] = 0
                if kind == "edge":
                    src[:100, 100:105] = 15
                if kind == "slant":
                    src[:, :] = 255
                    for i in range(120):
                        src[70 + i, 100 + i // 25 : 105 + i // 25] = 16
                if kind == "unseen":
                    old = np.full_like(src, 255)
                self.assertIsNone(on_white(src, old, [70, 85, 235, 280], 60))

    def test_bright_counter_cannot_cross_a_black_frame(self):
        for gate in (0, 202):
            with self.subTest(gate=gate):
                g = np.zeros((50, 60), np.uint8)
                g[19:43, 6:44] = 255
                sheet = g > 210
                g[12:18, 21:30] = 255
                g[18, 21:30] = gate
                bright = paper_counter(g, sheet, 19)
                self.assertEqual(bright[14, 23], gate == 202)
                self.assertFalse(bright[18].any())
                self.assertFalse((bright & (g <= 210)).any())

    def test_isolated_mark_and_large_decoration_do_not_pass_as_lettering(self):
        mark = np.zeros((30, 55), bool)
        for x in [3, 16]:
            mark[2:10, x : x + 7] = True
            self.assertFalse(distributed_ink(mark))
        mark[2:10, 29:36] = True
        self.assertTrue(distributed_ink(mark))
        mark[11:30, :] = True
        self.assertFalse(distributed_ink(mark))

    def test_sparse_glyphs_require_both_ink_and_line_votes(self):
        image = np.full((1200, 820, 3), 255, np.uint8)
        votes = np.zeros_like(image)
        for x in (80, 89, 98, 107, 116):
            image[105:114, x : x + 2] = 0
        votes[104:115, 78:120, 0] = 254
        self.assertFalse(unboxed(image, [], (votes, votes)))
        votes[104:115, 78:120, 1] = 255
        self.assertEqual(len(unboxed(image, [], (votes, votes))), 1)
        self.assertFalse(unboxed(image, [{"box": [83, 81, 160, 107]}], (votes, votes)))


if __name__ == "__main__":
    unittest.main()
