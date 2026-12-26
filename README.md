# PageSource

[![Tests et déploiement](https://github.com/Marzak-Amine-user/PageSource/actions/workflows/tests.yml/badge.svg)](https://github.com/Marzak-Amine-user/PageSource/actions/workflows/tests.yml)
[**Essayer la démo**](https://marzak-amine-user.github.io/PageSource/) · [Résultats détaillés](metrics.json) · [Installation](#installation)

Comment calculer la marge totale d’une tâche ? PageSource retrouve le paragraphe, affiche les mots de la question dans leur contexte et permet de vérifier la page d’origine. La réponse est un extrait du document. La référence associe le nom du fichier, la page physique et le numéro du passage.

La [démo](https://marzak-amine-user.github.io/PageSource/) embarque six fiches originales de 33 pages au total. Elle fonctionne dans le navigateur. Les requêtes de recherche y sont traitées sur place. Pour interroger ses propres documents, lancer l’application locale et choisir **Mes documents locaux**. Les deux bibliothèques sont séparées.

## Installation

Python 3.12, depuis la racine du dépôt. Sous Windows, exécuter dans PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000
```

Sous Linux ou macOS

```bash
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn server:app --host 127.0.0.1 --port 8000
```

Avec Docker, `docker compose up --build` lance le moteur lexical sur la même adresse. Un volume nommé conserve les imports entre les redémarrages. Pour la recherche sémantique, utiliser le lancement Python natif avec Ollama sur la même machine.

1. Ouvrir [localhost](http://127.0.0.1:8000) et choisir **Mes documents locaux**.
2. Sélectionner un ou plusieurs PDF avec texte sélectionnable ou fichiers TXT en UTF-8. Les scans nécessitent un OCR préalable.
3. Choisir un document ou tous les fichiers, puis poser la question.
4. Vérifier la page, copier la citation ou exporter la sélection en texte brut. Le numéro du lecteur PDF peut différer du numéro imprimé dans un polycopié.

## Recherche

| Mode | Fonctionnement | Dépendance |
|---|---|---|
| Mots exacts | Cosinus TF-IDF sur les mots normalisés | Python ou démo |
| Hybride | 65 % mots et 35 % trigrammes de caractères, correction des inversions adjacentes non ambiguës | Python ou démo |
| Sémantique | 60 % cosinus dense et 40 % score hybride | Ollama local |
| Sélection IA | Recherche sémantique puis choix d’un passage ou abstention par un modèle de langue | Ollama local |

Les fenêtres de 110 mots se recouvrent sur 20 mots, sans franchir une page. Les numéros commencent à 1 et les pages blanches conservent leur place. Le moteur renvoie au plus cinq passages. Les seuils de 0,12 pour la recherche lexicale et de 0,37 pour la recherche dense sont heuristiques. Le score de similarité ne donne pas une probabilité de réponse correcte.

### Utiliser Ollama

Mettre en service Ollama en local avec des modèles téléchargés sur le poste, puis exécuter

```bash
ollama pull bge-m3
ollama pull qwen2.5:3b
```

Les noms peuvent être modifiés via `PS_EMBED` et `PS_MODEL` avant le lancement. Le serveur contacte uniquement la boucle locale sur le port 11434. Utiliser des modèles locaux pour les documents confidentiels. Les vecteurs sont calculés par lots de 24 au premier appel et gardés en mémoire jusqu’au prochain changement du corpus ou redémarrage. Le modèle reçoit la question et les passages candidats. Seul un identifiant valide est accepté, le texte affiché provient du fichier. Un passage authentique peut néanmoins être hors sujet.

## Mesurer la qualité

| Jeu de régression | Top 1 | Top 3 | MRR@3 | Hors sujet écartés |
|---|---:|---:|---:|---:|
| Mots exacts | 33/40 | 34/40 | 0,8375 | 10/10 |
| Hybride | 38/40 | 39/40 | 0,9583 | 10/10 |

Les questions ont été écrites à partir des fiches de démonstration. Quatre inversions de lettres favorisent explicitement le correcteur. Le test ne mesure ni les performances sur un corpus indépendant ni les capacités des modèles Ollama. La requête « comment détecter un circuit de coût inférieur à zéro » illustre la difficulté des paraphrases sans vocabulaire commun. Les échecs peuvent être rejoués dans **Évaluation**.

```bash
python -m pip install -r requirements-dev.txt
python -m unittest -v
python evaluate.py
python build.py
node scripts/parity.js
```

`build.py` génère les données de démonstration et un HTML autonome dans `dist/index.html`. La liste des six fiches est explicite. Pour reproduire les tests navigateur, installer Chrome et `playwright==1.51.0` puis exécuter `python scripts/browser.py`. La CI teste deux largeurs d’écran, construit l’image Docker et publie le HTML après validation.

## Architecture et limites

- [main.py](main.py) traite les fichiers, segmente les pages et construit deux matrices creuses. Exemple en terminal avec `python main.py "marge totale" --folder cours`.
- [server.py](server.py) enregistre les originaux et leurs pages dans SQLite. Le SHA-256 du contenu et le nom du fichier préviennent les doublons. L’index en mémoire est reconstruit après ajout ou suppression.
- [local_ai.py](local_ai.py) isole les appels facultatifs aux modèles. Les tests simulent les réponses, y compris les index invalides et les indisponibilités.
- [web](web) contient l’interface sans dépendance externe. Le contrôle de parité compare le classement des trois premières réponses à Python.
- [API locale](http://127.0.0.1:8000/docs) avec en-tête `X-PageSource: 1` pour les routes `/api/`. Les documents se gèrent par `/api/documents` et la recherche par `POST /api/search`.

Application mono-utilisateur, à conserver sur la boucle locale, avec un seul processus. Les fichiers restent en clair dans `private/index.sqlite` ou le volume Docker. Importer des fichiers de confiance uniquement. Limites par document de 20 Mio, 1 200 pages et trois millions de caractères extraits. Les tableaux complexes et les colonnes peuvent être mal ordonnés. La capacité dépend de la mémoire disponible et de la taille des passages. Aucune promesse de performance sur des centaines de grands manuels.

Mohammed Amine Marzak · EFREI Paris
