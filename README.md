# PageSource

[![Tests et déploiement](https://github.com/Marzak-Amine-user/PageSource/actions/workflows/tests.yml/badge.svg)](https://github.com/Marzak-Amine-user/PageSource/actions/workflows/tests.yml)
[**Essayer la démo**](https://marzak-amine-user.github.io/PageSource/) · [Résultats détaillés](metrics.json) · [Installation](#installation)

Comment calculer la marge totale d’une tâche ? PageSource retrouve le paragraphe, affiche les mots de la question dans leur contexte et permet de vérifier la page d’origine. La réponse est un extrait du document. La référence associe le nom du fichier, la page physique et le numéro du passage.

## Essayer en une minute

1. Ouvrir [PageSource](https://marzak-amine-user.github.io/PageSource/) et choisir **Importer mes PDF**. Sélectionner un PDF avec du texte ou un fichier TXT UTF-8. Il est aussi possible de commencer avec les six fiches de démonstration.
2. Saisir une question. **Comparer les moteurs** affiche les trois classements. Sélectionner un passage ouvre sa page dans le lecteur. Les flèches permettent de lire le contexte.
3. Ajouter une citation au **Carnet**, rédiger sa propre note et utiliser **Réviser mes fiches** pour masquer la réponse. Avec **À revoir**, reprendre uniquement les cartes manquées. La sauvegarde JSON (version 1, 5 Mio et 1 000 fiches maximum) permet de réimporter les fiches dans un autre onglet. Le fichier contient les extraits et annotations en clair, sans les PDF. Un carnet invalide est refusé en entier. Les doublons conservent la note locale. Exporter le carnet avant de recharger la page.

![Résultats de recherche sur les 40 questions de régression](ranking.svg)

## Où sont traités les fichiers ?

| Version | Traitement | Conservation |
|---|---|---|
| Site GitHub Pages | Lecture des PDF dans le navigateur avec PDF.js et index JavaScript | Mémoire de l’onglet, effacée au rechargement. Possibilité de vider la session |
| Serveur Python | Extraction pypdf, recherche dans les matrices creuses et modèles locaux facultatifs | Fichiers et pages dans SQLite sur le poste |
| HTML seul ouvert depuis le disque | Exemples et TXT | Mémoire de l’onglet |

Le site télécharge le lecteur PDF depuis le même domaine au premier import. Les fichiers et les questions ne sont pas transmis à une API de recherche. Le test Chrome surveille les requêtes lors d’un import synthétique. Le carnet reste temporaire dans les trois versions. Le passage à la démonstration conserve la session personnelle en mémoire. Utiliser **Documents → Vider la session** depuis la bibliothèque personnelle pour la retirer, ou recharger la page pour tout effacer.

Dans le navigateur, la bibliothèque accepte 25 fichiers, 500 pages par document, 20 Mio par fichier, 1,5 million de caractères et 6 000 passages au total. Ces plafonds ne garantissent pas la fluidité sur tous les appareils. Préférer le serveur Python pour les gros volumes. Pour les documents sensibles, utiliser une copie locale du code vérifiée et des modèles hors ligne.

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
2. Sélectionner un ou plusieurs PDF avec texte sélectionnable ou fichiers TXT en UTF-8. Pour les scans, cocher la reconnaissance OCR avant l’import.
3. Choisir un document ou tous les fichiers, puis poser la question.
4. Vérifier la page, copier la citation ou exporter la sélection en texte brut. Le numéro du lecteur PDF peut différer du numéro imprimé dans un polycopié.

### PDF scannés

Le serveur local propose une reconnaissance facultative des pages sans texte indexable. La version Docker embarque Poppler et Tesseract avec les langues française et anglaise. En installation native, rendre `pdftoppm` et `tesseract` accessibles dans le PATH, puis vérifier les langues avec `tesseract --list-langs`. Les langues par défaut sont `fra+eng`. La variable `PS_OCR_LANG` permet de choisir une autre combinaison installée.

L’option déclenche au maximum 60 reconnaissances par document, dans l’ordre physique des pages. La reconnaissance est indiquée sur les citations et dans le carnet. Si un PDF contient déjà un numéro de page ou un en-tête exploitable sur un scan, l’OCR automatique peut ignorer cette page. Les formules, tableaux et manuscrits nécessitent une vérification manuelle. Le site GitHub Pages n’exécute pas Tesseract.

## Recherche

| Mode | Fonctionnement | Dépendance |
|---|---|---|
| Mots exacts | Cosinus TF-IDF sur les mots normalisés | Python ou démo |
| Hybride | 65 % mots et 35 % trigrammes de caractères, correction des inversions adjacentes non ambiguës | Python ou démo |
| BM25 | Index inversé, fréquence saturée et correction de longueur (k1 = 1,5 et b = 0,75) avec la même correction orthographique | Python ou démo |
| Sémantique | 60 % cosinus dense et 40 % score hybride | Ollama local |
| Sélection IA | Recherche sémantique puis choix d’un passage ou abstention par un modèle de langue | Ollama local |

Les fenêtres de 110 mots se recouvrent sur 20 mots, sans franchir une page. Les numéros commencent à 1 et les pages blanches conservent leur place. Le moteur renvoie au plus cinq passages. BM25 conserve les passages ayant au moins un terme commun après correction. Les seuils de 0,12 pour les cosinus lexicaux et de 0,37 pour la recherche dense sont heuristiques. Le score de similarité ne donne pas une probabilité de réponse correcte.

### Utiliser Ollama

Mettre en service Ollama en local avec des modèles téléchargés sur le poste, puis exécuter

```bash
ollama pull bge-m3
ollama pull qwen2.5:3b
```

Les noms peuvent être modifiés via `PS_EMBED` et `PS_MODEL` avant le lancement. Le serveur contacte uniquement la boucle locale sur le port 11434. Utiliser des modèles locaux pour les documents confidentiels. Les vecteurs sont calculés par lots de 24 au premier appel et gardés en mémoire jusqu’au prochain changement du corpus ou redémarrage. En mode Sélection IA, le modèle reçoit la question et les passages candidats. Seul un identifiant valide est accepté, le texte affiché provient du fichier. Un passage authentique peut néanmoins être hors sujet.

### Synthèse locale avec citations

Dans la bibliothèque locale, cocher **Synthétiser avec Ollama** avant de chercher. Le moteur retenu fournit les passages. Le modèle propose jusqu’à quatre affirmations en JSON. Pour chaque affirmation, le serveur vérifie que le numéro de source existe et que la citation figure à l’identique dans le passage normalisé. Il rejette la synthèse entière si un seul extrait ne correspond pas. Les passages d’origine restent accessibles.

Cette vérification établit la provenance de la citation, sans prouver que le raisonnement est juste. Les tests simulent le modèle. Aucun score de fidélité sur un LLM réel n’est revendiqué. Le mode hybride avec synthèse requiert uniquement le modèle de génération. Le mode sémantique nécessite aussi le modèle d’embeddings.

## Mesurer la qualité

| Jeu de régression | Top 1 | Top 3 | MRR@3 | Hors sujet écartés |
|---|---:|---:|---:|---:|
| Mots exacts | 33/40 | 34/40 | 0,8375 | 10/10 |
| BM25 | 37/40 | 39/40 | 0,9458 | 10/10 |
| Hybride | 38/40 | 39/40 | 0,9583 | 10/10 |

**Test complémentaire sur dix questions sans réponse mais proches du cours.** Les trois moteurs renvoient un passage dans les dix cas. Par exemple, la fiche DNS explique la résolution des noms mais ne précise pas le numéro du port. Ce test montre pourquoi on doit distinguer une correspondance lexicale d’une réponse étayée. Le lecteur signale les termes absents et l’onglet Évaluation permet de rejouer ces questions.

### Filtrer sur tous les mots clés

Essayez « Quel est le port standard de DNS ? », puis cochez **Tous les mots clés**. Le filtre exige que chaque terme significatif figure dans le même extrait après normalisation et correction éventuelle. Le moteur intersecte les listes de passages avant de retenir les premiers résultats. L’API accepte `"strict": true` sur `/api/search` et `/api/answer`.

| Moteur filtré | Rang 1 | Rang ≤ 3 | Questions pièges sans résultat |
|---|---:|---:|---:|
| Mots exacts | 22/40 | 22/40 | 10/10 |
| BM25 | 26/40 | 26/40 | 10/10 |
| Hybride | 26/40 | 26/40 | 10/10 |

Le filtre est désactivé par défaut. Il élimine aussi les paraphrases utiles. La présence de tous les mots ne garantit pas que le passage réponde à la question.

Les questions ont été écrites à partir des fiches de démonstration. Quatre inversions de lettres favorisent explicitement le correcteur. Le test ne mesure ni les performances sur un corpus indépendant ni les capacités des modèles Ollama. La requête « comment détecter un circuit de coût inférieur à zéro » illustre la difficulté des paraphrases sans vocabulaire commun. Les échecs peuvent être rejoués dans **Évaluation**.

```bash
python -m pip install -r requirements-dev.txt
python -m unittest -v
python evaluate.py
python build.py
node scripts/parity.js
```

`build.py` génère les données de démonstration et un HTML autonome dans `dist/index.html`. La liste des six fiches est explicite. Pour reproduire les tests navigateur, installer Chrome et `playwright==1.51.0` puis placer les deux modules PDF.js et leur licence dans le dossier du site. Depuis la racine du dépôt sous Linux ou macOS, après avoir généré la démo, exécuter

```bash
npm install --prefix local/reader --ignore-scripts --no-audit --no-fund --omit=optional pdfjs-dist@5.4.530
mkdir -p dist/vendor
cp local/reader/node_modules/pdfjs-dist/build/pdf.min.mjs dist/vendor/
cp local/reader/node_modules/pdfjs-dist/build/pdf.worker.min.mjs dist/vendor/
cp local/reader/node_modules/pdfjs-dist/LICENSE dist/vendor/
python scripts/browser.py
```

[PDF.js](https://github.com/mozilla/pdf.js) est distribué sous licence Apache 2.0. La licence accompagne les modules publiés dans [vendor/LICENSE](https://marzak-amine-user.github.io/PageSource/vendor/LICENSE).

La CI teste deux largeurs d’écran, construit l’image Docker et publie le HTML après validation.

## Architecture et limites

- [main.py](main.py) traite les fichiers, segmente les pages et construit deux matrices creuses. Exemple en terminal avec `python main.py "marge totale" --folder cours`.
- [server.py](server.py) enregistre les originaux et leurs pages dans SQLite. Le SHA-256 du contenu et le nom du fichier préviennent les doublons. L’index en mémoire est reconstruit après ajout ou suppression.
- [local_ai.py](local_ai.py) isole les appels facultatifs aux modèles. Les tests simulent les réponses, y compris les index invalides et les indisponibilités.
- [web](web) contient l’interface JavaScript et le lecteur de documents. Le contrôle de parité compare le classement des trois premières réponses à Python.
- [API locale](http://127.0.0.1:8000/docs) avec en-tête `X-PageSource: 1` pour les routes `/api/`. Les documents se gèrent par `/api/documents`, la recherche par `POST /api/search` et la synthèse par `POST /api/answer`.

Application mono-utilisateur, à conserver sur la boucle locale, avec un seul processus. Les fichiers restent en clair dans `private/index.sqlite` ou le volume Docker. Importer des fichiers de confiance uniquement. Limites par document de 20 Mio, 1 200 pages et trois millions de caractères extraits. Les tableaux complexes et les colonnes peuvent être mal ordonnés. La capacité dépend de la mémoire disponible et de la taille des passages. Aucune promesse de performance sur des centaines de grands manuels.

Mohammed Amine Marzak · EFREI Paris
