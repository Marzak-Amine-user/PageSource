import unittest
from main import Search, passages


class Retrieval(unittest.TestCase):
    def setUp(self):
        self.engine = Search(passages('cours'))

    def test_reference(self):
        self.assertEqual(self.engine.find('date au plus tôt')[0][1], 'graphes.txt:3:1')

    def test_unknown(self):
        self.assertEqual(self.engine.find('zoologie australienne'), [])

    def test_empty(self):
        with self.assertRaises(ValueError):
            Search([])

    def test_accents(self):
        self.assertEqual(self.engine.find('cle etrangere')[0][1], 'donnees.txt:1:1')


class Ranking(unittest.TestCase):
    def setUp(self):
        self.engine = Search([("a:1:1", "marge critique"), ("b:2:1", "marge marge totale")])

    def test_bm25(self):
        scores = self.engine.bm25("marge totale")
        self.assertGreater(scores[1], scores[0])
        self.assertEqual(self.engine.find("marge totale", scores=scores)[0][1], "b:2:1")

    def test_missing_query(self):
        self.assertEqual(float(self.engine.bm25("zoologie").max()), 0)

    def test_no_repetition_bonus(self):
        self.assertTrue((self.engine.bm25("marge") == self.engine.bm25("marge marge")).all())

    def test_multilingual(self):
        engine = Search([("a", "شبكات الحاسوب"), ("b", "اللغة العربية")])
        self.assertEqual(engine.find("شبكات")[0][1], "a")


class PublicBuild(unittest.TestCase):
    def test_filter_benchmark(self):
        from evaluate import evaluate

        report = evaluate()
        for mode, expected in (("words", 22), ("bm25", 26), ("hybrid", 26)):
            with self.subTest(mode=mode):
                result = report[mode]
                self.assertEqual(result["strict"]["unsupported"], [])
                self.assertEqual(result["strict"]["false_hits"], [])
                self.assertEqual(result["strict"]["top1"], expected)
                self.assertEqual(len(result["unsupported"]), 10)

    def test_only_explicit_examples(self):
        import json
        from pathlib import Path
        from build import SUBJECTS
        from evaluate import CASES

        self.assertEqual(set(SUBJECTS), set(CASES))
        data = Path("web/data.js").read_text(encoding="utf8")
        payload = json.loads(data.removeprefix("const DEMO=").strip().removesuffix(";"))
        self.assertEqual({r["id"] for r in payload["rows"]}, set(SUBJECTS))
        for report in payload["metrics"].values():
            for case in report["results"]:
                for ref in case["ids"]:
                    self.assertIn(ref.split(".")[0], SUBJECTS)

    def test_all_references_exist(self):
        from evaluate import QUERIES
        refs = {ref for ref, _ in passages("cours")}
        self.assertTrue(all(ref in refs for _, ref in QUERIES))
