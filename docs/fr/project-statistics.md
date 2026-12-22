# Statistiques du projet

Instantané généré le 2026-12-22T23:04:26+00:00.

- Fichiers source : 729
- Lignes physiques : 98 295
- Lignes non vides : 93 479
- Commits accessibles depuis HEAD : 366
- Crates : 5
- Pages publiées par langue : 28
- Fichiers Markdown dans docs/ : 67

Les lignes physiques comprennent les commentaires et les lignes vides. Le périmètre couvre les sources rédigées du moteur, de l’interface, des tests, des outils et du site, y compris les modifications locales non committées. Les dépendances tierces, sorties générées, fichiers cachés, documents Markdown, JSON, manifests, fichiers de verrouillage et médias sont exclus. Ce total ne mesure ni la qualité ni les performances.

Le nombre de commits comprend tous les ancêtres de HEAD, merges compris, dans l’historique local complet. Il ne compte pas les modifications non committées et ne représente pas le nombre de commits déjà publiés. Aucun nombre de tests réussis n’est déduit de ce relevé.

## Par langage

- CSS: 6 595
- HTML: 575
- JavaScript: 14 318
- Python: 579
- Rust: 51 673
- Shell: 244
- TypeScript: 24 311

## Lignes par crate

| Crate                     | Production | Tests  | Exemples | Total  |
| ------------------------- | ---------- | ------ | -------- | ------ |
| flaccompagnon             | 6 458      | 3 060  | 0        | 9 518  |
| flaccompagnon-cli         | 773        | 1 200  | 0        | 1 973  |
| flaccompagnon-core        | 15 769     | 13 385 | 275      | 29 429 |
| flaccompagnon-services    | 5 103      | 3 678  | 49       | 8 830  |
| flaccompagnon-spectrogram | 1 527      | 478    | 0        | 2 005  |

## Tests Rust par crate

| Crate                     | Unitaires | Intégration | Doctests | Total actifs | Ignorés | Enregistrés |
| ------------------------- | --------- | ----------- | -------- | ------------ | ------- | ----------- |
| flaccompagnon             | 156       | 0           | 0        | 156          | 1       | 157         |
| flaccompagnon-cli         | 18        | 32          | 0        | 50           | 0       | 50          |
| flaccompagnon-core        | 484       | 109         | 7        | 600          | 2       | 602         |
| flaccompagnon-services    | 153       | 5           | 0        | 158          | 0       | 158         |
| flaccompagnon-spectrogram | 21        | 0           | 0        | 21           | 0       | 21          |
| **FlacCompagnon**         | 832       | 146         | 7        | 985          | 3       | 988         |

L’inventaire provient des exécutables Cargo et de rustdoc sur `aarch64-apple-darwin`, avec les fonctionnalités par défaut. Il compte les tests actifs et ignorés. Les tests JavaScript et les suites des dépendances sont hors de ce total. La liste des tests est indépendante des résultats d’exécution.

## Reproduire le relevé

Les sites se construisent indépendamment à partir de cet instantané conservé dans leur dépôt. La commande facultative de maintenance réutilise le compteur d’Aède :

La commande utilise le dépôt Aède voisin, les dépendances Cargo en cache et les outils npm déjà installés.

```sh
python3 scripts/update-project-statistics.py
```

Périmètre : `core/`, `services/`, `spectrogram/`, `cli/`, `src/`, `src-tauri/`, `scripts/`, `tools/`, `site/`, `tests/`.

Révision HEAD : `d590a3de783cceff6ee6214bfe1e5333bcd83ec1`.

[JSON](../../project-statistics.json)
