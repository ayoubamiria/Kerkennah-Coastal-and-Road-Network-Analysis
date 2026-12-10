<div align="center">

# 🌴 Kerkennah GeoGraph Analytics

### Deux îles. Un réseau routier. Vingt-six années de littoral.

**Spatial Graph Mining · Coastal Change · Graph Neural Networks · Interactive Mapping**

![Python](https://img.shields.io/badge/Python-Data%20Science-3776AB?logo=python&logoColor=white)
![NetworkX](https://img.shields.io/badge/NetworkX-Graph%20Mining-315E83)
![PyTorch](https://img.shields.io/badge/PyTorch-GCN-EE4C2C?logo=pytorch&logoColor=white)
![QGIS](https://img.shields.io/badge/QGIS-Spatial%20Analysis-589632?logo=qgis&logoColor=white)
![Time span](https://img.shields.io/badge/Littoral-2000--2025-008B8B)

<img src="assets/readme/sunset-sea.jpg" alt="Coucher de soleil sur la mer à Kerkennah" width="100%" />

*À Kerkennah, la mer n'a pas attendu notre notebook pour changer de version.*

[Le projet](#-pourquoi-kerkennah) • [Les résultats](#-ce-que-les-données-racontent) • [La carte](#-une-carte-qui-raconte-26-années) • [Reproduire](#-reproduire-le-projet)

</div>

---

## 🌊 Pourquoi Kerkennah ?

Kerkennah, ce sont des paysages côtiers, des villages, des ports de pêche et des routes qui relient les habitants de **Gharbi** et **Chergui**. Derrière ces paysages se pose une question concrète : comment les infrastructures routières et le littoral évoluent-ils ou réagissent-ils face aux changements côtiers ?

Ce projet associe la science des graphes et l'analyse géospatiale pour explorer deux problématiques complémentaires. Il se limite aux deux îles principales couvertes par le dataset de référence.

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/harbour.jpg" alt="Port de pêche de Kerkennah" width="100%" />
<h3>🚗 Objectif 1 — Road Network Analysis</h3>
Identifier les connexions routières critiques, simuler des coupures et étudier la capacité du réseau à rester connecté. Comparer également un modèle de Machine Learning classique et un GCN.
</td>
<td width="50%" valign="top">
<img src="assets/readme/coastal-village.jpg" alt="Village et littoral au coucher du soleil" width="100%" />
<h3>🌊 Objectif 2 — Coastal Analysis</h3>
Étudier l'évolution du trait de côte entre 2000 et 2025, mesurer les reculs et avancées observés, puis estimer les variations locales de superficie terrestre.
</td>
</tr>
</table>

## 🧭 Le voyage des données

```mermaid
flowchart TD
    A[Dataset géographique du professeur] --> B[Profiling et préparation]
    B --> C[Graphes côtiers et routiers]
    C --> D[Graph Mining et résilience]
    D --> E[ML et GCN]
    E --> F[Graphe hétérogène]
    B --> G[Observations Digital Earth Africa]
    G --> H[Analyse temporelle 2000-2025]
    H --> I[Variations locales de surface]
    F --> J[Exports GeoPackage et GeoJSON]
    I --> J
    J --> K[Carte interactive]
```

### 01 — Avant de faire parler les graphes, faire parler les données

Le dataset original contient sept couches géographiques : emprise, routes, trait de côte, segments de 250 m, adjacence et bandes de 100/500 m. Le contrôle qualité a révélé 131 distances négatives et 681 noms de routes non renseignés.

**Décision :** conserver les routes, recalculer les distances géométriques et documenter les attributs manquants. Un décalage spatial important a aussi été identifié entre les routes et l'emprise. Plutôt que de supprimer les routes qui dépassent, nous avons testé une translation rigide de **+40 m vers l'est et +465 m vers le nord**.

| Contrôle | Original | Recalé |
|---|---:|---:|
| Tronçons conservés | 746 | 746 |
| Longueur du réseau dans l'emprise | 87,45 % | 99,02 % |

La translation conserve la topologie et les longueurs. Elle améliore la superposition mais n'est pas une validation de la position réelle des routes. Les données originales restent disponibles pour comparaison.

> Le réseau routier a déménagé de 465 mètres vers le nord. Les habitants, eux, n'ont pas bougé.

### 02 — Des routes aux graphes

| Graphe | Nœuds | Arêtes | Composantes |
|---|---:|---:|---:|
| `Gcoast` — adjacence côtière | 493 | 493 | 2 |
| `GX` — proximité à 550 m | 493 | 1 122 | 2 |
| `Groad` — réseau routier | 528 | 743 | 1 |

Les analyses mobilisent les centralités, Louvain, le Link Prediction, les motifs et les Random Walks. Le graphe hétérogène réunit ensuite les îles, les secteurs côtiers et les nœuds routiers : **1 023 nœuds, 2 851 relations, 5 types d'arêtes**.

## 📊 Ce que les données racontent

<div align="center">

| 🚦 Intersections critiques | 🌉 Arêtes-ponts | 🧩 Communautés côtières | 📅 Années d'observation |
| :---: | :---: | :---: | :---: |
| **94** | **106** | **21** | **26** |

</div>

### 🚗 Quand une route manque à l'appel

Nous avons simulé la suppression des arêtes intersectant les bandes côtières de 100 m et 500 m, puis comparé ces scénarios à des suppressions aléatoires de même taille. Les bandes sont des scénarios géométriques de stress, pas des prévisions d'inondation.

<img src="assets/readme/network-resilience.png" alt="Résultats des simulations de résilience du réseau routier" width="100%" />

| Scénario (réseau recalé) | Arêtes restantes | Composantes | Paires de nœuds encore reliées |
|---|---:|---:|---:|
| Initial | 743 | 1 | 100 % |
| Bande 100 m | 651 | 67 | 43,01 % |
| Bande 500 m | 481 | 184 | 13,58 % |

Une connexion courte peut avoir un impact considérable : l'arête critique n°502 (42,6 m) sépare le graphe en deux groupes lorsqu'elle est supprimée. La longueur ne suffit donc pas à mesurer l'importance d'une connexion.

### 🤖 Un peu d'intelligence artificielle, beaucoup de prudence

L'objectif est de prédire si un nœud routier est un point d'articulation. Six variables sont utilisées ; l'évaluation repose sur une séparation géographique 60/20/20 et un GCN à deux couches en mode transductif.

| Modèle | F1-score | Balanced Accuracy | Average Precision |
|---|---:|---:|---:|
| Baseline majoritaire | 0,000 | 0,500 | 0,104 |
| Régression logistique | **0,545** | 0,841 | **0,850** |
| GCN | 0,541 | **0,870** | 0,836 |

Le GCN détecte 10 des 11 nœuds critiques du test, contre 9 pour la régression logistique, mais produit plus de fausses alertes. Il n'est donc pas meilleur sur toutes les métriques. Les scores de Link Prediction (ROC-AUC proches de 0,5) montrent aussi les limites des méthodes locales sur ce réseau.

> Même un GCN ne connaît pas de raccourci magique. Et non, une accuracy élevée ne suffit pas à sauver le projet.

### 🌊 La mer, elle aussi, laisse des traces

Nous avons enrichi le dataset initial, non daté, avec les observations Digital Earth Africa Coastlines. Les données historiques extraites dans QGIS couvrent 2000–2025. Après contrôle de qualité et sélection spatiale, **4 403 points de mesure** ont été retenus.

<img src="assets/readme/coastal-trends.png" alt="Répartition des tendances du littoral sur Gharbi et Chergui" width="100%" />

| Indicateur | Gharbi | Chergui |
|---|---:|---:|
| Points analysés | 1 240 | 3 163 |
| Points en recul significatif | 17,74 % | 24,34 % |
| Vitesse médiane parmi les points en recul | −0,28 m/an | −0,41 m/an |
| Bilan de surface local estimé (2000–2025) | −9,57 ha | −38,73 ha |

Sur les 490 transects construits, 375 sont mesurables aux deux dates extrêmes et 48 disposent de mesures sur l'ensemble des 26 années. Chergui présente davantage de points en recul significatif en proportion. Les superficies du tableau ne couvrent que les secteurs mesurables ; elles ne sont pas les pertes totales des îles.

## 🗺️ Une carte qui raconte 26 années

<div align="center">
<img src="assets/readme/interactive-map.png" width="100%" alt="Capture réelle de la carte interactive Kerkennah GeoGraph Analytics" />
</div>

**19 couches géographiques**, un curseur temporel, une comparaison avec 2000, des filtres de qualité et les résultats du Graph Mining dans une même interface. L'itinéraire Dijkstra illustratif mesure 25,37 km dans le graphe de référence.

- **Mode local :** ouvrir [`docs/index.html`](docs/index.html) après avoir cloné ou téléchargé le dépôt. La carte intégrée fonctionne hors connexion.
- **Mode QGIS :** utiliser le [GeoPackage](outputs/geospatial/kerkennah_results.gpkg) et le [script de configuration](qgis/create_qgis_project.py).
- **Mode GitHub Pages :** Settings → Pages → Deploy from a branch → `main` → `/docs`. L'adresse publique sera disponible après activation.

La carte intégrée est une interface personnalisée ; l'export officiel avec qgis2web est à effectuer dans QGIS Desktop. Les deux vues peuvent coexister.

## 📂 Le projet, sans chasse au trésor

```text
kerkennah-geograph-analytics/
├── assets/readme/           # Photographies et illustrations du README
├── data/
│   ├── raw/                 # Données originales + observations historiques
│   └── processed/           # Données préparées et dataset ML
├── notebooks/               # Analyses indépendantes, étape par étape
├── outputs/
│   ├── graphs/              # Graphes GraphML
│   ├── tables/              # Résultats statistiques
│   ├── geospatial/          # GeoPackage et synthèse
│   └── coastal_change/      # Résultats historiques et transects
├── qgis/                    # Configuration du projet cartographique
├── docs/                    # Site interactif
├── scripts/                 # Reconstruction de la carte intégrée
├── references/              # Notebook et guide du professeur
├── KerkennahGraphMining.ipynb
├── requirements.txt
└── README.md
```

<details>
<summary><b>📓 Explorer les notebooks (01–10)</b></summary>

| Notebook | Sujet |
|---|---|
| [01](notebooks/01_data_understanding_and_preparation.ipynb) | Data Understanding, Profiling & Preparation |
| [02](notebooks/02_graph_construction.ipynb) | Construction des graphes |
| [03](notebooks/03_graph_mining.ipynb) | Centralités, communautés, prédiction de liens, motifs et Random Walk |
| [04](notebooks/04_network_resilience.ipynb) | Résilience du réseau |
| [05](notebooks/05_machine_learning_gcn.ipynb) | Machine Learning & GCN |
| [06](notebooks/06_heterogeneous_graph.ipynb) | Graphe hétérogène |
| [07](notebooks/07_qgis_web_mapping.ipynb) | Exports cartographiques |
| [08](notebooks/08_coastal_change_analysis_V2.ipynb) | Analyse du littoral 2000–2025 |
| [09](notebooks/09_land_area_validation.ipynb) | Validation des estimations locales |
| [10](notebooks/10_optional_raster_land_area.ipynb) | Extension raster facultative, non exécutée |

</details>

## ⚙️ Reproduire le projet

Depuis la racine du dépôt, dans un environnement Python :

```bash
pip install -r requirements.txt
jupyter notebook
```

Exécuter les notebooks 01 à 09 dans l'ordre, avec des noyaux séparés. Le notebook global [KerkennahGraphMining.ipynb](KerkennahGraphMining.ipynb) rassemble les cellules et sorties des analyses exécutées séparément ; il n'a pas été réexécuté intégralement après assemblage.

Pour régénérer le projet QGIS, ouvrir sa console Python, lancer le script `qgis/create_qgis_project.py` et sélectionner le GeoPackage dans `outputs/geospatial/`. Ouvrir le projet généré et lancer **Web → qgis2web → Create web map**, sélectionner Leaflet et exporter. Conserver cet export dans un dossier distinct, par exemple `docs/qgis2web/`, pour ne pas écraser le curseur personnalisé.

## 🔬 Ce que le projet ne prétend pas démontrer

| Limite | Conséquence |
|---|---|
| Recalage routier expérimental | L'exposition estimée dépend de l'alignement des sources. |
| Couverture des deux îles principales | Les résultats ne décrivent pas tout l'archipel. |
| Observations satellites à 30 m, qualité variable | Les déplacements faibles et les zones intertidales exigent de la prudence. |
| Traits de côte historiques non fermés | Pas de calcul fiable des superficies terrestres totales ; estimations locales seulement. |
| Simulations de coupures | Pas de prévision réelle de submersion ou de praticabilité des routes. |
| GCN transductif | La topologie du réseau complet est connue ; les labels test sont réservés à l'évaluation. |

Le recul du trait de côte ne mesure pas à lui seul la montée verticale du niveau de la mer et ne démontre pas l'effet causal des activités humaines. Le notebook raster optionnel n'a pas été exécuté faute d'accès aux données distantes. L'export qgis2web et la publication GitHub Pages restent à réaliser.

## 📚 Sources et crédits

- Dataset, guide et notebook de référence fournis dans le cadre du cours de Graph Mining.
- [Digital Earth Africa — Coastlines](https://docs.digitalearthafrica.org/en/latest/data_specs/Coastlines_specs.html) (v0.4.4 ; CC BY 4.0 selon la documentation).
- [Digital Earth Africa — Water Observations from Space](https://docs.digitalearthafrica.org/en/latest/data_specs/Landsat_WOfS_specs.html), source de l'extension raster facultative.
- Photographies de Kerkennah fournies pour ce projet ; ne pas les redistribuer sans vérifier les droits correspondants. Vérifier également l'autorisation de publication du dataset original du professeur avant de rendre le dépôt public.

---

## 💙 Au-delà des graphes

<div align="center">
<table>
<tr>
<td width="50%"><img src="assets/readme/island-view.jpg" alt="Vue sur la mer sous un palmier" width="100%" /></td>
<td width="50%"><img src="assets/readme/fishing-boats.jpg" alt="Barques de pêche traditionnelles" width="100%" /></td>
</tr>
</table>

**Un territoire n'est pas seulement un ensemble de nœuds et d'arêtes.**

Derrière chaque point sur une carte, il y a un lieu, une histoire et une réalité humaine.

*Des données pour comprendre Kerkennah, et non pour la réduire à des chiffres.*

🌴 **Made with curiosity, Python and a little sea breeze.** 🌊

</div>
