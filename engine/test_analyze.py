#!/usr/bin/env python3
import json
import os
import unittest

from analyze import analyze_image, model_status

ROOT = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(ROOT, "fixtures")


class EngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not os.path.isfile(os.path.join(FIX, "event_landscape.png")):
            from generate_fixtures import main
            main()

    def test_status(self):
        s = model_status()
        self.assertTrue(s["opencv"]["available"])

    def test_event_has_regions_and_heatmap(self):
        r = analyze_image(os.path.join(FIX, "event_landscape.png"))
        self.assertEqual(r["imageSize"]["width"], 1920)
        self.assertGreater(len(r["localRegions"]), 0)
        self.assertIn("impression", r["saliencyMap"])
        self.assertTrue(r["saliencyMap"]["impression"]["pngBase64"])
        self.assertGreater(r["compositionMetrics"]["whitespaceRatio"], 0)
        person_areas = [x["metrics"]["areaRatio"] for x in r["localRegions"] if x["type"] == "person"]
        self.assertTrue(all(a < 0.4 for a in person_areas), person_areas)

    def test_no_person_poster(self):
        r = analyze_image(os.path.join(FIX, "no_person.png"))
        faces = [x for x in r["localRegions"] if x["type"] == "face"]
        self.assertEqual(faces, [])
        texts = [x for x in r["localRegions"] if x["type"] == "text"]
        self.assertGreater(len(texts), 0)

    def test_square_and_portrait(self):
        sq = analyze_image(os.path.join(FIX, "product_square.png"))
        self.assertEqual(sq["imageSize"]["width"], sq["imageSize"]["height"])
        po = analyze_image(os.path.join(FIX, "religious_portrait.png"))
        self.assertGreater(po["imageSize"]["height"], po["imageSize"]["width"])

    def test_json_serializable(self):
        r = analyze_image(os.path.join(FIX, "tiny_text.png"))
        json.dumps(r, default=str)


if __name__ == "__main__":
    unittest.main()
