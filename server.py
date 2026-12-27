"""Single-user local server. Public demo never connects to this API."""
import hashlib
import json
import os
import sqlite3
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from threading import RLock
from typing import Literal
from urllib.parse import quote

import httpx
from fastapi import FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from main import Search, chunks, extract
import local_ai
import ocr

ROOT = Path(os.getenv("PS_HOME", "private"))
LOCK = RLock()
MAX = 20 * 1024 * 1024
app = FastAPI(title="PageSource", version="2.0")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.headers.get("X-PageSource") != "1":
        return Response(status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    return response


def connect():
    ROOT.mkdir(exist_ok=True, parents=True)
    db = sqlite3.connect(ROOT / "index.sqlite", timeout=15)
    db.execute("PRAGMA secure_delete=ON")
    db.execute("""CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY, name TEXT UNIQUE, body BLOB, pages TEXT)""")
    return db


def unpack(payload):
    saved = json.loads(payload)
    # Older databases stored a bare array of pages.
    return (saved, []) if isinstance(saved, list) else (saved["pages"], saved["ocr"])


def records():
    with closing(connect()) as db:
        return [(key, name, *unpack(pages)) for key, name, pages in
                db.execute("SELECT id,name,pages FROM documents ORDER BY name")]


def summary(key, name, pages, scanned):
    return dict(id=key, name=name, pages=len(pages), blank=sum(not p for p in pages),
                scanned=scanned)


@lru_cache(maxsize=1)
def index():
    rows = records()
    if not rows:
        raise HTTPException(409, "Importez au moins un document.")
    engine = Search(pair for key, _, pages, _ in rows for pair in chunks(key, pages))
    return engine, {key: (name, pages, scanned) for key, name, pages, scanned in rows}


@app.get("/api/documents")
def documents():
    return [summary(*row) for row in records()]


@app.post("/api/documents", status_code=201)
def upload(file: UploadFile, scan: bool = False):
    name = (file.filename or "").replace("\\", "/").split("/")[-1].strip()
    if not name or len(name) > 160 or any(ord(c) < 32 for c in name):
        raise HTTPException(422, "Nom de fichier invalide.")
    body = file.file.read(MAX + 1)
    if len(body) > MAX:
        raise HTTPException(413, "Maximum 20 Mio par fichier.")
    key = hashlib.sha256(body).hexdigest()
    scanned = []

    def recognize(raw, number):
        text = ocr.recognize(raw, number)
        if text:
            scanned.append(number)
        return text

    try:
        pages = extract(name, body, scan=recognize if scan else None)
    except UnicodeError as exc:
        raise HTTPException(422, "Enregistrez le texte en UTF-8.") from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(422, "PDF illisible ou incomplet.") from exc
    with LOCK, closing(connect()) as db, db:
        try:
            db.execute("INSERT INTO documents VALUES(?,?,?,?)",
                       (key, name, body, json.dumps({"pages":pages, "ocr":scanned}, ensure_ascii=False)))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "Nom ou contenu déjà importé.") from exc
        db.commit()
        index.cache_clear()
    return summary(key, name, pages, scanned)


@app.delete("/api/documents/{key}", status_code=204)
def remove(key: str):
    with LOCK, closing(connect()) as db, db:
        if not db.execute("DELETE FROM documents WHERE id=?", (key,)).rowcount:
            raise HTTPException(404, "Document absent.")
        db.commit()
        index.cache_clear()


@app.get("/api/documents/{key}")
def original(key: str):
    with closing(connect()) as db:
        row = db.execute("SELECT name, body FROM documents WHERE id=?", (key,)).fetchone()
    if not row:
        raise HTTPException(404, "Document absent.")
    name, body = row
    mime = "application/pdf" if name.lower().endswith(".pdf") else "text/plain"
    return Response(body, media_type=mime, headers={
        "Content-Disposition": "inline; filename*=UTF-8''" + quote(name)
    })


class Query(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    document: str | None = None
    strict: bool = False
    mode: Literal["words", "hybrid", "bm25", "semantic", "reader"] = "hybrid"


@app.post("/api/search")
def search(query: Query):
    with LOCK:
        engine, lookup = index()
    q = query.question.strip()
    if not q:
        raise HTTPException(422, "Question vide.")
    if query.document and query.document not in lookup:
        raise HTTPException(404, "Document absent.")
    try:
        dense = query.mode in ("semantic", "reader")
        scores = local_ai.semantic(engine, q) if dense else None
        if query.mode == "bm25":
            scores = engine.bm25(q)
        cutoff = .37 if dense else (1e-8 if query.mode == "bm25" else .12)
        hits = engine.find(q, weight=0 if query.mode == "words" else .35,
                           threshold=cutoff, scores=scores,
                           document=query.document, strict=query.strict)
        if query.mode == "reader":
            hits = local_ai.select(q, hits)
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Vérifiez Ollama et les modèles installés, ou choisissez Hybride.") from exc
    output = []
    for score, ref, text in hits:
        key, page, block = ref.rsplit(":", 2)
        name, pages, scanned = lookup[key]
        output.append(dict(id=key, name=name, page=int(page), block=int(block),
                           ocr=int(page) in scanned, text=text, score=round(score, 5), context=pages[int(page)-1]))
    return output


@app.post("/api/answer")
def answer(query: Query):
    """Optional grounded synthesis with server-checked source spans."""
    sources = search(query)
    try:
        claims = local_ai.synthesize(query.question.strip(), sources)
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(503, "Synthèse indisponible. Vérifiez le modèle Ollama local.") from exc
    return dict(sources=sources, claims=claims, abstained=not claims)


@app.get("/")
def home():
    return FileResponse("web/index.html")


app.mount("/web", StaticFiles(directory="web"), name="web")
