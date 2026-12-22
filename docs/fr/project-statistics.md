# Statistiques du projet

Instantané généré le 2026-12-22T21:02:36+00:00.

- Fichiers source : 725
- Lignes physiques : 97 488
- Lignes non vides : 92 724
- Commits accessibles depuis HEAD : 364
- Crates : 5
- Pages publiées par langue : 28
- Fichiers Markdown dans docs/ : 65

Les lignes physiques comprennent les commentaires et les lignes vides. Le périmètre couvre les sources rédigées du moteur, de l’interface, des tests, des outils et du site, y compris les modifications locales non committées. Les dépendances tierces, sorties générées, fichiers cachés, documents Markdown, JSON, manifests, fichiers de verrouillage et médias sont exclus. Ce total ne mesure ni la qualité ni les performances.

Le nombre de commits comprend tous les ancêtres de HEAD, merges compris, dans l’historique local complet. Il ne compte pas les modifications non committées et ne représente pas le nombre de commits déjà publiés. Aucun nombre de tests réussis n’est déduit de ce relevé.

## Par langage

- CSS: 6 612
- HTML: 575
- JavaScript: 14 107
- Python: 579
- Rust: 51 141
- Shell: 244
- TypeScript: 24 230

## Lignes par crate

| Crate                     | Production | Tests  | Exemples | Total  |
| ------------------------- | ---------- | ------ | -------- | ------ |
| flaccompagnon             | 6 433      | 3 044  | 0        | 9 477  |
| flaccompagnon-cli         | 768        | 1 175  | 0        | 1 943  |
| flaccompagnon-core        | 15 524     | 13 211 | 275      | 29 010 |
| flaccompagnon-services    | 5 090      | 3 649  | 49       | 8 788  |
| flaccompagnon-spectrogram | 1 527      | 478    | 0        | 2 005  |

## Tests Rust par crate

| Crate                     | Unitaires | Intégration | Doctests | Total actifs | Ignorés | Enregistrés |
| ------------------------- | --------- | ----------- | -------- | ------------ | ------- | ----------- |
| flaccompagnon             | 155       | 0           | 0        | 155          | 1       | 156         |
| flaccompagnon-cli         | 17        | 32          | 0        | 49           | 0       | 49          |
| flaccompagnon-core        | 478       | 107         | 7        | 592          | 2       | 594         |
| flaccompagnon-services    | 151       | 5           | 0        | 156          | 0       | 156         |
| flaccompagnon-spectrogram | 21        | 0           | 0        | 21           | 0       | 21          |
| **FlacCompagnon**         | 822       | 144         | 7        | 973          | 3       | 976         |

L’inventaire provient des exécutables Cargo et de rustdoc sur `aarch64-apple-darwin`, avec les fonctionnalités par défaut. Il compte les tests actifs et ignorés. Les tests JavaScript et les suites des dépendances sont hors de ce total. La liste des tests est indépendante des résultats d’exécution.

## Reproduire le relevé

Les sites se construisent indépendamment à partir de cet instantané conservé dans leur dépôt. La commande facultative de maintenance réutilise le compteur d’Aède :

La commande utilise le dépôt Aède voisin, les dépendances Cargo en cache et les outils npm déjà installés.

```sh
python3 scripts/update-project-statistics.py
```

Périmètre : `core/`, `services/`, `spectrogram/`, `cli/`, `src/`, `src-tauri/`, `scripts/`, `tools/`, `site/`, `tests/`.

Révision HEAD : `7c804df1c64c89fc5d1462af2c351b83f98668e4`.

[JSON](../../project-statistics.json)
