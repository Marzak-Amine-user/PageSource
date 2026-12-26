"""Build the public demo from an explicit allowlist, never from local uploads."""
import json
from pathlib import Path
from main import STOP, chunks, extract
from evaluate import evaluate

SUBJECTS = {
    "graphes": "Graphes et automates",
    "donnees": "Bases de données",
    "apprentissage": "Apprentissage automatique",
    "optimisation": "Optimisation",
    "reseaux": "Réseaux",
    "systemes": "Systèmes",
}


def build():
    rows, docs = [], []
    for key, title in sorted(SUBJECTS.items()):
        path = Path("cours", key + ".txt")
        pages = extract(path.name, path.read_bytes())
        docs.append(dict(id=key, name=title, pages=len(pages)))
        for ref, text in chunks(key, pages):
            _, page, block = ref.rsplit(":", 2)
            rows.append(dict(id=key, name=title, page=int(page), block=int(block), text=text))
    data = dict(stop=sorted(STOP), docs=docs, rows=rows, metrics=evaluate())
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    Path("web/data.js").write_text("const DEMO=" + payload + ";\n", encoding="utf8")


def portable():
    html = Path("web/index.html").read_text(encoding="utf8")
    html = html.replace("<body>", '<body data-site="static">')
    css = Path("web/style.css").read_text(encoding="utf8")
    html = html.replace('<link rel="stylesheet" href="web/style.css">', f"<style>{css}</style>")
    for script in ("data", "retrieval", "session", "app", "notebook"):
        code = Path(f"web/{script}.js").read_text(encoding="utf8")
        html = html.replace(f'<script src="web/{script}.js"></script>', f"<script>{code}</script>")
    Path("dist").mkdir(exist_ok=True)
    Path("dist/index.html").write_text(html, encoding="utf8")


if __name__ == "__main__":
    build()
    portable()
