import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
import numpy as np
from fastapi.testclient import TestClient
from reportlab.pdfgen.canvas import Canvas

import local_ai
import server
from main import chunks, extract, passages, Search


def pdf():
    raw = io.BytesIO()
    canvas = Canvas(raw, invariant=True)
    for text in ["Introduction aux graphes", "", "La marge totale mesure le retard admissible."]:
        canvas.drawString(30, 600, text)
        canvas.showPage()
    canvas.save()
    return raw.getvalue()


class Documents(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = patch.object(server, "ROOT", Path(tmp.name))
        home.start()
        self.addCleanup(home.stop)
        server.index.cache_clear()
        self.addCleanup(server.index.cache_clear)
        self.client = TestClient(server.app, headers={"X-PageSource": "1"})
        self.addCleanup(self.client.close)

    def upload(self, name="cours.pdf", body=None):
        return self.client.post("/api/documents", files={"file": (name, pdf() if body is None else body)})

    def query(self, q="marge totale", **kw):
        return self.client.post("/api/search", json={"question": q, **kw})

    def test_strict_same_passage_and_document(self):
        doc = self.upload().json()
        for mode in ("hybrid", "words", "bm25"):
            with self.subTest(mode=mode):
                rows = self.query("marge totale", strict=True, document=doc["id"], mode=mode).json()
                self.assertEqual([r["page"] for r in rows], [3])
                self.assertEqual(self.query("marge graphes", mode=mode, strict=True).json(), [])
                self.assertEqual(self.query("marge inconnue", mode=mode, strict=True).json(), [])
                self.assertTrue(self.query("marge inconnue", mode=mode).json())

    def test_strict_typo(self):
        self.upload("cours.txt", b"Une transaction atomique")
        self.assertTrue(self.query("trasnaction", strict=True).json())
        self.assertEqual(self.query("trasnaction", strict=True, mode="words").json(), [])

    def test_extract_real_pdf_with_blank_page(self):
        data = self.upload().json()
        self.assertEqual((data["pages"], data["blank"]), (3, 1))
        ref = self.query().json()[0]
        self.assertEqual((ref["page"], ref["block"]), (3, 1))
        self.assertIn(ref["text"], ref["context"])
        raw = self.client.get("/api/documents/"+data["id"]).content
        self.assertEqual(raw, pdf())

    def test_form_feed(self):
        self.upload("abc.txt", "Mémoire\f\fUne transaction atomique".encode())
        self.assertEqual(self.query("transaction").json()[0]["page"], 3)

    def test_overlapping_windows(self):
        rows = list(chunks("abc", [" ".join("mot"+str(i) for i in range(201))]))
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[1][1].split()[:20], rows[0][1].split()[-20:])

    def test_empty(self):
        self.assertEqual(self.query().status_code, 409)

    def test_duplicates(self):
        self.upload()
        self.assertEqual(self.upload("bis.pdf").status_code, 409)
        self.assertEqual(self.upload().status_code, 409)
        self.assertEqual(len(self.client.get("/api/documents").json()), 1)

    def test_invalid_uploads(self):
        for name, body in [("bad.pdf",b"bad"), ("bad.txt",b"\xff"), ("x.csv",b"data"), ("empty.txt",b"  ")]:
            self.assertEqual(self.upload(name, body).status_code, 422)
        self.assertEqual(self.client.get("/api/documents").json(), [])

    def test_limit(self):
        with patch.object(server, "MAX", 4):
            self.assertEqual(self.upload().status_code, 413)

    def test_reload_and_delete(self):
        key = self.upload().json()["id"]
        self.assertTrue(self.query().json())
        server.index.cache_clear()
        self.assertTrue(self.query().json())
        self.assertEqual(self.client.delete("/api/documents/"+key).status_code, 204)
        self.assertEqual(self.client.get("/api/documents/"+key).status_code, 404)
        self.assertEqual(self.query().status_code, 409)

    def test_filter(self):
        key = self.upload().json()["id"]
        self.upload("other.txt", b"Orthographe lexicale")
        self.assertFalse(self.query("Orthographe", document=key).json())
        self.assertEqual(self.query(document="missing").status_code, 404)

    def test_same_origin_guard(self):
        with TestClient(server.app) as client:
            self.assertEqual(client.get("/api/documents").status_code, 403)
            self.assertEqual(client.get("/private/index.sqlite").status_code, 404)
            self.assertEqual(client.get("/", headers={"host":"unexpected.example"}).status_code, 400)

    def test_invalid_questions(self):
        self.upload()
        for q in ["", " ", "a"*501]:
            self.assertEqual(self.query(q).status_code, 422)
        self.assertEqual(self.query(mode="secret").status_code, 422)

    def test_unavailable_model(self):
        self.upload()
        with patch("local_ai.call", side_effect=httpx.ConnectError("offline")):
            self.assertEqual(self.query(mode="reader").status_code, 503)
            self.assertEqual(self.query().status_code, 200)


class Models(unittest.TestCase):
    def test_bad_vectors(self):
        for matrix in [[[0,0]], [[1, float("nan")]], []]:
            with patch("local_ai.call", return_value={"embeddings":matrix}):
                with self.assertRaises(ValueError):
                    local_ai.embed(["x"])

    def test_vector_cache(self):
        e = Search([("a", "marge totale"), ("b", "orthographe")])
        with patch("local_ai.call", side_effect=[
            {"embeddings":[[0,2],[5,0]]}, {"embeddings":[[0,3]]}, {"embeddings":[[3,0]]}
        ]) as mock:
            self.assertEqual(np.argmax(local_ai.semantic(e,"x")),0)
            self.assertEqual(np.argmax(local_ai.semantic(e,"y")),1)
            self.assertEqual(mock.call_count,3)

    def test_reader_cannot_fabricate_text(self):
        hits = [(.7, "a", "citation A"), (.5, "b", "citation B")]
        for n in [0, -1, 3, True, "2", 2]:
            with patch("local_ai.call",return_value={"response":json.dumps({"id":n,"text":"inventé"})}):
                result = local_ai.select("question",hits)
                self.assertEqual(result, hits[::-1] if n==2 else [])

    def test_no_result(self):
        self.assertEqual(local_ai.select("inconnu", []), [])

    def test_spelling(self):
        engine = Search(passages("cours"))
        self.assertEqual(engine.find("dijsktra")[0][1], "graphes.txt:1:1")

    def test_pages_cap(self):
        with self.assertRaises(ValueError):
            extract("big.txt", b"page\f"*1200)


class Synthesis(unittest.TestCase):
    sources = [{"text": "Une transaction regroupe plusieurs opérations."}]
    good = dict(statement="Les opérations sont regroupées.", source=1,
                quote="Une transaction regroupe plusieurs opérations.")

    def check_claims(self, claims):
        mock = dict(response=json.dumps(dict(claims=claims)))
        with patch("local_ai.call", return_value=mock):
            return local_ai.synthesize("transaction", self.sources)

    def test_exact_quote(self):
        self.assertEqual(self.check_claims([self.good]), [self.good])

    def test_partial_draft_rejected(self):
        for bad in (dict(quote="Une transaction détruit plusieurs opérations."),
                    dict(source=2), dict(source=True), dict(quote="transaction"),
                    dict(statement=""), dict(statement="x"*501)):
            self.assertEqual(self.check_claims([self.good, self.good | bad]), [])

    def test_empty_draft(self):
        self.assertEqual(self.check_claims([]), [])

    def test_without_evidence_no_model_call(self):
        with patch("local_ai.call") as generate:
            self.assertEqual(local_ai.synthesize("test", []), [])
            generate.assert_not_called()

    def test_api_citations(self):
        mock = dict(response=json.dumps(dict(claims=[self.good])))
        with TestClient(server.app,headers={"X-PageSource":"1"}) as client, \
                patch("server.search",return_value=self.sources), patch("local_ai.call",return_value=mock):
            res = client.post("/api/answer",json={"question":"Que fait une transaction ?"})
            self.assertEqual(res.status_code, 200)
            self.assertFalse(res.json()["abstained"])
            self.assertEqual(res.json()["claims"][0], self.good)


class ScanTests(unittest.TestCase):
    def test_legacy_pages(self):
        self.assertEqual(server.unpack('["premier","second"]'), (["premier", "second"], []))

    def test_only_blank_pages(self):
        requested = []

        def recognize(raw, number):
            requested.append(number)
            return "Station de mesure"

        pages = extract("a.pdf", pdf(), scan=recognize)
        self.assertEqual(requested, [2])
        self.assertIn("mesure", pages[1])
        self.assertIn("marge", pages[2])

    def test_without_tools(self):
        import ocr
        with patch("ocr.available", return_value=False), self.assertRaises(ValueError):
            ocr.recognize(b"", 1)

    def test_raster_page(self):
        import os
        import ocr
        import subprocess
        from reportlab.lib.utils import ImageReader

        if not ocr.available():
            self.skipTest("Tesseract and Poppler are required for raster verification")
        source = io.BytesIO()
        source_page = Canvas(source)
        source_page.setFont("Helvetica", 26)
        source_page.drawString(55, 650, "Dynamic programming and optimization")
        source_page.save()
        raster = subprocess.run(
            ["pdftoppm", "-singlefile", "-scale-to", "1800", "-png", "-"],
            input=source.getvalue(), capture_output=True, check=True,
        ).stdout
        target = io.BytesIO()
        canvas = Canvas(target)
        canvas.drawString(40, 600, "Introduction")
        canvas.showPage()
        canvas.drawImage(ImageReader(io.BytesIO(raster)), 0, 0, 595, 842)
        canvas.save()
        server.index.cache_clear()
        self.addCleanup(server.index.cache_clear)
        with tempfile.TemporaryDirectory() as folder, patch.object(server, "ROOT", Path(folder)), \
                patch.dict(os.environ, {"PS_OCR_LANG": "eng"}), \
                TestClient(server.app, headers={"X-PageSource":"1"}) as client:
            response = client.post("/api/documents?scan=true", files={
                "file": ("sample.pdf", target.getvalue())
            })
            self.assertEqual(response.status_code, 201, response.text)
            self.assertEqual(response.json()["scanned"], [2])
            hit = client.post("/api/search", json={"question":"programming"}).json()[0]
            self.assertEqual(hit["page"], 2)
            self.assertTrue(hit["ocr"])
            self.assertIn("optimization", hit["text"].lower())
