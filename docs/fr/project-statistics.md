# Statistiques du projet

Instantané généré le 2026-11-02T10:04:54+00:00.

- Fichiers source : 483
- Lignes physiques : 62 311
- Lignes non vides : 59 402
- Commits accessibles depuis HEAD : 197

Les lignes physiques comprennent les commentaires et les lignes vides. Le périmètre couvre les sources rédigées du moteur, de l’interface, des tests, des outils et du site, y compris les modifications locales non committées. Les dépendances tierces, sorties générées, fichiers cachés, documents Markdown, JSON, manifests, fichiers de verrouillage et médias sont exclus. Ce total ne mesure ni la qualité ni les performances.

Le nombre de commits comprend tous les ancêtres de HEAD, merges compris, dans l’historique local complet. Il ne compte pas les modifications non committées et ne représente pas le nombre de commits déjà publiés. Aucun nombre de tests réussis n’est déduit de ce relevé.

## Par langage

- CSS: 3 946
- HTML: 575
- JavaScript: 7 462
- Python: 397
- Rust: 37 116
- Shell: 31
- TypeScript: 12 784

## Reproduire le relevé

Les sites se construisent indépendamment à partir de cet instantané conservé dans leur dépôt. La commande facultative de maintenance réutilise le compteur d’Aède :

```sh
python3 ../aede/tools/publish-sibling-statistics.py --root . --project flaccompagnon
```

Périmètre : `core/`, `services/`, `spectrogram/`, `cli/`, `src/`, `src-tauri/`, `scripts/`, `tools/`, `site/`, `tests/`.

Révision HEAD : `752561869911e7d9c63ae3c42d44c9e3e6ad1a54`.

[JSON](../../project-statistics.json)
