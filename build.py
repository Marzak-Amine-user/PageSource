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


def chart(report):
    """Render one square per labelled question in fixed evaluation order."""
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="336" viewBox="0 0 1040 336">',
        '<title>Rang du passage de référence pour chacune des 40 questions</title>',
        '<rect width="1040" height="336" fill="#162542" rx="18"/>',
        '<g font-family="Arial,sans-serif" fill="#fff">',
        '<text x="34" y="46" font-size="25" font-weight="bold">Retrouver la bonne page</text>',
        '<text x="34" y="77" fill="#bdcbe6" font-size="16">40 questions identiques par moteur · une case par question, dans le même ordre</text>',
    ]
    colors = ["#6de0bf", "#ffbe69", "#ee7e80"]
    for row, (key, name) in enumerate([("words", "Mots exacts"), ("bm25", "BM25"), ("hybrid", "Hybride")]):
        y = 110 + row * 50
        metric = report[key]
        svg.append(f'<text x="34" y="{y+17}" font-size="18">{name}</text>')
        for i, test in enumerate(metric["results"]):
            color = colors[0 if test["rank"] == 1 else 1 if test["rank"] else 2]
            svg.append(f'<rect x="{173 + i*18}" y="{y}" width="14" height="23" rx="3" fill="{color}"/>')
        svg.append(f'<text x="923" y="{y+18}" font-size="20" font-weight="bold">{metric["top1"]} / {metric["n"]}</text>')
    for x, color, label in zip([35, 245, 480], colors, ["Premier résultat", "Deuxième ou troisième", "Absent du top 3"]):
        svg.append(f'<rect x="{x}" y="276" width="14" height="14" rx="3" fill="{color}"/>')
        svg.append(f'<text x="{x+25}" y="289" font-size="16">{label}</text>')
    svg.append('<text x="760" y="289" font-size="15" fill="#bdcbe6">Corpus de démonstration</text>')
    Path("ranking.svg").write_text("\n".join(svg + ["</g></svg>", ""]),encoding="utf8")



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
    chart(data["metrics"])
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
