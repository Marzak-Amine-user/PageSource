"""Small public regression set. No tuning or claim of held-out generalisation."""
import json
from pathlib import Path
from main import Search, extract, chunks

CASES = {
    "graphes": [
        "chemins de distance minimale", "cycle de poids négatif",
        "marge des tâches critiques", "ordonner les sommets sans arc entrant",
        "Kruskal", "déterminiser un automate",
    ],
    "donnees": [
        "intégrité référentielle", "filtrer les groupes SQL", "fuite lors de la normalisation",
        "conserver toutes les lignes de gauche", "index de base de données", "annuler une transaction",
    ],
    "apprentissage": [
        "vrais positifs et rappel", "surapprentissage", "validation par plis",
        "erreur de Brier", "centres des groupes k-means", "cosinus de vecteurs",
    ],
    "reseaux": [
        "TCP ou UDP", "nom de domaine", "combien d'adresses IPv4 dans un /26",
        "bail DHCP", "table de routage",
    ],
    "systemes": [
        "threads et processus", "protéger une section critique", "défaut de page",
        "droits chmod 640", "relier deux commandes Linux",
    ],
    "optimisation": [
        "éviter le cyclage du simplexe", "coin nord ouest", "équilibrer offre et demande",
        "affectation bipartite", "sac à dos binaire",
    ],
}
QUERIES = [(q, f"{key}.txt:{i}:1") for key, items in CASES.items()
           for i, q in enumerate(items, 1)] + [
    ("dijsktra", "graphes.txt:1:1"), ("trasnaction", "donnees.txt:6:1"),
    ("paginaiton", "systemes.txt:3:1"), ("krsukal", "graphes.txt:5:1"),
    ("éliminer les doublons adjacents", "systemes.txt:5:1"),
    ("apprendre des exemples par cœur", "apprentissage.txt:2:1"),
    ("comment détecter un circuit de coût inférieur à zéro", "graphes.txt:2:1"),
]
UNKNOWN = ["zoologie australienne", "recette des crêpes", "orbite de Mars",
           "capitale du Japon", "peinture impressionniste", "anatomie du cœur",
           "partition de piano", "éruption volcanique", "température de fusion du cuivre",
           "comment construire une maison"]


# Questions with overlapping vocabulary but no direct answer in the corpus.
DISTRACTORS = [
    "Quelle année Dijkstra a-t-il publié son algorithme ?",
    "Quelle est la complexité amortie de Kruskal avec compression de chemins ?",
    "Quel est le port standard de DNS ?",
    "Quelle est la taille maximale d’un datagramme UDP ?",
    "Quel numéro de RFC définit DHCP ?",
    "Qui a inventé le langage SQL ?",
    "Combien de clusters K-means choisir avec la méthode du coude ?",
    "Quel est le coût économique du retard de la tâche critique ?",
    "Combien de pages mémoire sont installées sur mon ordinateur ?",
    "Quel est le temps maximal de validité d’un bail DHCP ?",
]


def evaluate():
    def public_examples():
        for key in sorted(CASES):
            path = Path("cours", key + ".txt")
            yield from chunks(path.name, extract(path.name, path.read_bytes()))
    engine = Search(public_examples())
    report = {}
    for mode, weight in [("words", 0), ("hybrid", .35), ("bm25", None)]:
        def retrieve(q, strict=False):
            if mode == "bm25":
                return engine.find(q, scores=engine.bm25(q), threshold=1e-8, limit=3, strict=strict)
            return engine.find(q, weight, limit=3, strict=strict)

        results = []
        for question, expected in QUERIES:
            hits = retrieve(question)
            ids = [ref for _, ref, _ in hits]
            rank = ids.index(expected) + 1 if expected in ids else None
            strict_ids = [ref for _, ref, _ in retrieve(question, True)]
            results.append(dict(question=question, expected=expected, rank=rank,
                                ids=ids, strict_ids=strict_ids))
        errors = [q for q in UNKNOWN if retrieve(q)]
        report[mode] = dict(
            n=len(results), top1=sum(r["rank"] == 1 for r in results),
            top3=sum(bool(r["rank"]) for r in results),
            mrr=round(sum(1/r["rank"] for r in results if r["rank"]) / len(results), 4),
            strict=dict(
                top1=sum(r["strict_ids"][:1] == [r["expected"]] for r in results),
                top3=sum(r["expected"] in r["strict_ids"] for r in results),
                unsupported=[q for q in DISTRACTORS if retrieve(q, True)],
                false_hits=[q for q in UNKNOWN if retrieve(q, True)],
            ),
            distractors=len(DISTRACTORS),
            unsupported=[q for q in DISTRACTORS if retrieve(q)],
            negatives=len(UNKNOWN), false_hits=errors, results=results,
        )
    return report


if __name__ == "__main__":
    report = evaluate()
    Path("metrics.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
    for mode, row in report.items():
        print(mode, {k:v for k,v in row.items() if k != "results"})
        print([r["question"] for r in row["results"] if r["rank"] != 1])
