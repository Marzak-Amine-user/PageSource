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
