# Données — Kerkennah GeoGraph Analytics

## raw/
Archive originale du professeur, conservée sans modification. Les notebooks la recherchent dans `data/raw/` ou `../data/raw/`.

## processed/
- `kerkennah_ml_dataset.csv` : 528 nœuds, 14 colonnes, dont 6 features, label et partition spatiale.
- `kerkennah_prepared.gpkg` : huit couches extraites sans modification du GeoPackage final `kerkennah_results.gpkg` : emprise, routes originales et recalées, trait de côte, secteurs, adjacence et deux bandes côtières. CRS EPSG:32632. Les secteurs peuvent contenir des attributs calculés lors des analyses.

La translation (+40 m, +465 m) est expérimentale. Les routes originales sont conservées.

Le GeoPackage cartographique final complet et les résultats analytiques restent dans `outputs/`; les GeoJSON du site restent dans `docs/data/`.
