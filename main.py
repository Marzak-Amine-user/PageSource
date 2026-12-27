"""Page-aware French retrieval. Source locations are always one-based."""
import argparse
from collections import Counter
from math import log
import io
import re
import unicodedata
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

STOP = set("""de des du le la les un une en est pour quel quelle quels quelles
comment qui que sur et au aux avec dans ce ces entre ou on il elle se par
pourquoi peut faire son sa sont nous explique moi sert quoi faut quand
plus moins tout ses si en quoi donne exemple sans depuis calculer""".split())


def tokens(text):
    text = unicodedata.normalize("NFKD", text.lower())
    plain = "".join(c for c in text if not unicodedata.combining(c))
    return [w for w in re.findall(r"[^\W_]{2,}", plain) if w not in STOP]


def grams(text):
    return [("_" + word + "_")[i:i+3] for word in tokens(text)
            for i in range(len(word))]


def extract(name, raw, *, scan=None):
    if name.lower().endswith(".pdf"):
        from pypdf import PdfReader
        pdf = PdfReader(io.BytesIO(raw))
        if pdf.is_encrypted:
            raise ValueError("PDF protégé. Utilisez une copie déverrouillée.")
        if len(pdf.pages) > 1200:
            raise ValueError("Limite de 1 200 pages par fichier.")
        pages = ((page.extract_text() or "") for page in pdf.pages)
    elif name.lower().endswith(".txt"):
        pages = raw.decode("utf-8-sig").split("\f")
    else:
        raise ValueError("Fichier PDF ou TXT attendu.")
    chars = 0
    output = []
    scans = 0
    for number, page in enumerate(pages, 1):
        if scan and name.lower().endswith(".pdf") and not tokens(page):
            scans += 1
            if scans > 60:
                raise ValueError("Limite de 60 pages à reconnaître par document.")
            page = scan(raw, number) or page
        chars += len(page)
        if chars > 3_000_000 or len(output) >= 1200:
            raise ValueError("Document trop long.")
        output.append(page.strip())
    if not any(tokens(p) for p in output):
        raise ValueError("Aucun texte indexable. Les scans nécessitent un OCR.")
    return output


def chunks(name, pages):
    for number, page in enumerate(pages, 1):
        block = 0
        for paragraph in re.split(r"\n\s*\n", page):
            words = paragraph.split()
            for start in range(0, len(words), 90):
                text = " ".join(words[start:start + 110])
                if tokens(text):
                    block += 1
                    yield f"{name}:{number}:{block}", text
                if start + 110 >= len(words):
                    break


def passages(folder):
    for path in sorted(Path(folder).iterdir()):
        if path.is_file() and path.suffix.lower() in {".pdf", ".txt"}:
            yield from chunks(path.name, extract(path.name, path.read_bytes()))


class Search:
    def __init__(self, docs):
        self.docs = list(docs)
        if not self.docs:
            raise ValueError("Aucun passage indexable.")
        texts = [text for _, text in self.docs]
        self.models = []
        for analyzer in (tokens, grams):
            vec = TfidfVectorizer(analyzer=analyzer, dtype=np.float32)
            self.models.append((vec, vec.fit_transform(texts)))

        # Inverted postings avoid scanning every passage on each BM25 query.
        self.postings = {}
        self.lengths = []
        for i, text in enumerate(texts):
            bag = Counter(tokens(text))
            self.lengths.append(sum(bag.values()))
            for word, freq in bag.items():
                self.postings.setdefault(word, []).append((i, freq))
        self.avg_length = sum(self.lengths) / len(texts)

    def bm25(self, query):
        """Saturating term frequencies with length normalisation, k1=1.5, b=.75."""
        n = len(self.docs)
        scores = np.zeros(n)
        for word in sorted(set(tokens(self.correct(query)))):
            entries = self.postings.get(word, ())
            idf = log((n + 1) / (len(entries) + .5))
            for i, freq in entries:
                norm = .25 + .75 * self.lengths[i] / self.avg_length
                scores[i] += idf * freq * 2.5 / (freq + 1.5 * norm)
        return scores

    def correct(self, query):
        """Correct one adjacent swap only if the vocabulary gives a unique match."""
        vocab = self.models[0][0].vocabulary_
        words = tokens(query)
        for pos, word in enumerate(words):
            if word in vocab or len(word) < 6:
                continue
            candidates = {word[:i] + word[i:i+2][::-1] + word[i+2:]
                          for i in range(len(word) - 1)} & vocab.keys()
            if len(candidates) == 1:
                words[pos] = candidates.pop()
        return " ".join(words)

    def scores(self, query, weight=0.35):
        if weight:
            query = self.correct(query)
        scores = np.zeros(len(self.docs))
        for factor, (vec, matrix) in zip((1-weight, weight), self.models):
            if factor:
                scores += factor * (matrix @ vec.transform([query]).T).toarray().ravel()
        return scores

    def find(self, query, weight=0.35, threshold=0.12, limit=5, document=None,
             scores=None, strict=False):
        allowed = None
        if strict:
            terms = set(tokens(self.correct(query) if weight else query))
            if not terms or not terms.issubset(self.postings):
                return []
            for term in sorted(terms, key=lambda t: len(self.postings[t])):
                rows = (i for i, _ in self.postings[term])
                if allowed is None:
                    allowed = set(rows)
                else:
                    allowed.intersection_update(rows)
                if not allowed:
                    return []
        if scores is None:
            scores = self.scores(query, weight)
        hits = []
        for i in np.argsort(-scores, kind="stable"):
            if scores[i] < threshold:
                break
            if allowed is not None and i not in allowed:
                continue
            ref, text = self.docs[i]
            if document and ref.rsplit(":", 2)[0] != document:
                continue
            hits.append((float(scores[i]), ref, text))
            if len(hits) == limit:
                break
        return hits


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("question", nargs="?", default="Comment calculer la marge totale ?")
    parser.add_argument("--folder", default="cours")
    args = parser.parse_args()
    hits = Search(passages(args.folder)).find(args.question)
    for score, source, passage in hits:
        print(f"{source}  |  similarité {score:.3f}\n{passage}\n")
    if not hits:
        print("Aucun passage suffisamment proche.")
