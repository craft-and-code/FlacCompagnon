# Utiliser la ligne de commande

La **CLI** permet d’utiliser FlacCompagnon sans fenêtre graphique : vous saisissez une commande dans Terminal ou PowerShell, vous indiquez un fichier ou un dossier, et les résultats s’affichent au même endroit. Elle utilise le même moteur Rust et le même format de rapport JSON que l’application. L’analyse lit vos fichiers audio sans les modifier.

La CLI peut analyser plusieurs pistes d’un même groupe en parallèle. Le traitement des fichiers et la recherche de signatures AAC/MP3 partagent un même plafond de threads. Le journal indique le démarrage de chaque tâche et la barre compte les pistes terminées. Les résultats et les exports conservent l’ordre du parcours.

Avec `-a flac-md5` seul et sans option d’export, la CLI se limite au décodage et au contrôle de l’intégrité des FLAC. Elle évite les analyses spectrales, la détection de transcodage et les empreintes du fichier entier. Un échec de comparaison MD5 ou de décodage donne un code de sortie non nul. Les autres sélections explicites exécutent elles aussi uniquement les mesures demandées. Les exports JSON conservent l’analyse complète. Ce contrôle appelle toujours le vérificateur Rust de `flaccompagnon-core`, sans lancer le programme externe `flac`.

## Installer et vérifier

Dans les [Releases GitHub](https://github.com/craft-and-code/FlacCompagnon/releases), choisissez une archive autonome nommée `FlacCompagnon-CLI_<version>_<plateforme>.tar.gz` ou `.zip`. Les fichiers de l’application graphique commencent par `FlacCompagnon-App`, pour distinguer les deux téléchargements. Les plateformes prévues sont macOS Apple Silicon, Linux x86_64 et Windows x64.

Décompressez l’archive. Depuis son dossier, lancez :

```sh
# macOS ou Linux
./flaccompagnon --help
./flaccompagnon --version
```

```powershell
# Windows PowerShell
.\flaccompagnon.exe --help
.\flaccompagnon.exe --version
```

Les exemples suivants supposent que le dossier de l’exécutable figure dans votre `PATH`, la liste des dossiers où le terminal cherche ses commandes. Sinon, remplacez `flaccompagnon` par `./flaccompagnon`, `.\flaccompagnon.exe` ou son chemin complet. Sur macOS, suivez les instructions de premier lancement de la release si le système bloque cette version non signée.

## Analyser un premier fichier

```sh
flaccompagnon "Music/Album/01 - Track.flac"
```

La progression et les erreurs sont envoyées sur stderr. Utilisez `--show-results` pour afficher le chemin de chaque fichier et ses mesures sur stdout. Un tiret (—) indique une mesure indisponible. Avec `-a` seul, un fichier unique affiche uniquement les mesures demandées. Pour un lot, le chemin précède chaque résultat. Un indicateur animé accompagne la préparation et le décodage dans un terminal interactif. Entourez de guillemets les chemins qui contiennent des espaces.

Pour analyser un album, y compris ses sous-dossiers :

```sh
flaccompagnon "Music/Album"
```

Vous pouvez mélanger plusieurs fichiers et dossiers. Pour rester au premier niveau des dossiers indiqués :

```sh
flaccompagnon "Music/Album A" "Music/Album B" --no-recursive
```

## Choisir les analyses à exécuter

```sh
flaccompagnon "Music/Album" --analysis loudness
flaccompagnon "Music/Album" --analysis phase --analysis hf-stereo
flaccompagnon "Music/Album" -a clipping,clicks,dropouts
```

**Sans export JSON, la sélection contrôle les calculs et l’affichage du terminal.** Seules les mesures demandées et leurs calculs préparatoires nécessaires sont exécutés. Les virgules et les options `--analysis` répétées permettent de combiner autant de mesures que nécessaire. Par exemple, `-a flac-md5,loudness` décode une seule fois pour vérifier l’intégrité audio et mesurer la loudness, sans analyse spectrale ni détection de transcodage. Sans sélection, tous les contrôles sont exécutés sauf si vous demandez uniquement des images. `--json` et `--json-layout` exigent toutes les analyses et ne peuvent pas être combinés avec `--analysis` (`-a`). La CLI refuse cette combinaison avant de parcourir les fichiers, avec le code de sortie 2 ; elle n’élargit pas silencieusement votre sélection.

| Nom            | Résultats dans le terminal                                          |
| -------------- | ------------------------------------------------------------------- |
| `authenticity` | Résumé d’authenticité et détails des détections                     |
| `bit-depth`    | Profondeur déclarée et profondeur effective                         |
| `spectrum`     | Coupure spectrale, débit et débit estimé                            |
| `stereo`       | Dual mono et balance des canaux                                     |
| `phase`        | Corrélation globale, polarité et phase locale/par bande             |
| `hf-stereo`    | Mesure de la stéréo dans les aigus                                  |
| `clipping`     | Événements de clipping, crête des échantillons et true peak         |
| `loudness`     | LUFS intégré, maxima M/S et LRA                                     |
| `dynamics`     | DR, RMS (dBFS) et facteur de crête (dB) de la piste entière         |
| `noise-floor`  | [Bruit de fond estimé et couverture des fenêtres](noise-floor.md)   |
| `clicks`       | Nombre d’impulsions suspectes (colonne Impulses dans l’application) |
| `dropouts`     | Nombre de coupures suspectes                                        |
| `dc-offset`    | Décalage continu des canaux                                         |
| `flac-md5`     | État de la signature audio FLAC                                     |
| `fingerprints` | MD5 et CRC32 du fichier complet                                     |

## Exporter des spectrogrammes PNG

Pour archiver une piste avec son [spectrogramme](spectrograms.md) et son rapport complet, demandez les deux exports dans une même commande.

```sh
flaccompagnon "01 - Titre.flac" --png "01 - Titre.png" --json "01 - Titre.json"
flaccompagnon "Musique/Album" --spectrograms --json-layout album
```

- **`--png PATH`** accepte un seul fichier audio. Choisissez un nom se terminant par `.png` dans un dossier existant.
- **`--spectrograms`** accepte des fichiers et des dossiers. Chaque piste reçoit un PNG dans le sous-dossier `spectrograms/` voisin. Les noms suivent les règles de l’application, y compris les suffixes numérotés en cas de doublon. Ajoutez `--no-recursive` pour ignorer les sous-dossiers.

Pour obtenir uniquement l’image, lancez `flaccompagnon titre.flac --png titre.png`. Les deux options de rendu utilisées seules évitent les contrôles d’analyse. Ajoutez `--show-results` pour afficher toutes les mesures ou `-a dynamics` pour limiter les contrôles à la dynamique. Un export JSON demande toujours une analyse complète. Même si la CLI réutilise un rapport, elle relit l’audio pour tracer le spectrogramme. Elle emploie la palette bleue et le graphique standard de 1200 × 627 pixels, auxquels s’ajoutent les marges et légendes, indépendamment des préférences de l’application.

La CLI protège les images existantes. Choisissez un autre chemin ou ajoutez `--force` pour autoriser leur remplacement. Cette option relance aussi les contrôles demandés. L’écriture de chaque PNG est atomique. Un échec du rendu préserve l’image précédente. Les autres pistes et le rapport peuvent tout de même être exportés. Vérifiez donc le code de sortie.

## Enregistrer et rouvrir un rapport JSON

```sh
flaccompagnon "Music/Album" --json "Music/Album/FlacCompagnon.json"
```

`--json` exige un **chemin de fichier avec l’extension `.json`**, pas seulement un dossier ou une option sans valeur. Le dossier parent doit déjà exister. Les résultats valides de fichiers inchangés sont réutilisés. `--force` refait les analyses et remplace le rapport sélectionné. Un JSON de destination invalide nécessite cette option. Un seul rapport regroupe tous les fichiers audio sélectionnés : `--json-layout album` ou `--json-layout artist` permet de créer un rapport par album.

Les anciens rapports restent lisibles. Quand une analyse demande la profondeur ou l’authenticité, la CLI recalcule les mesures 24 bits dont la révision `bit_depth_revision` est absente ou obsolète. Le terminal indique une estimation par `≈16` et une profondeur indéterminée par `—`.

Quand une analyse utilise le spectre, y compris pour l’authenticité, la CLI cherche un rolloff mesuré dans les anciens rapports. Pour les rapports antérieurs au fenêtrage des extraits courts, elle exige aussi au moins 8 192 échantillons par canal. Si les données requises manquent, la CLI recalcule le résultat. Les rapports à jour sont réutilisables même pour les pistes très courtes ou silencieuses.

Le contrôle `dynamics` comprend `rms_dbfs` et `crest_factor_db`. Une nouvelle analyse actualise les lignes dont la révision `signal_revision` est absente ou ancienne si vous demandez la dynamique ou le spectre de plusieurs canaux, y compris pour l’authenticité. La simple ouverture d’un rapport JSON conserve ses mesures d’origine.

Les destinations qui sont des liens symboliques ou des fichiers spéciaux sont refusées, même avec `--force`. Les rapports sont remplacés de façon atomique : un échec d’écriture ne tronque pas le rapport précédent. Les rapports JSON sont limités à 64 Mio à l’import comme à l’export. La CLI les enregistre sans indentation si cela permet de respecter la limite. La recherche de résultats en cache ignore les JSON voisins inutilisables.

Le schéma est le format complet et versionné `flaccompagnon-report` de l’application. Déposez le JSON sur sa liste de résultats pour rouvrir l’analyse sans redécoder le son. Les rapports enregistrent les chemins audio absolus, même si vous analysez un chemin relatif comme `./Album`. Le rapport est un instantané : il ne s’actualise pas après une modification du son et ses chemins peuvent devenir obsolètes après un déplacement. Consultez les [empreintes de fichiers](fingerprints.md) pour les possibilités et limites d’identification.

Un export JSON exige toujours toutes les analyses. Pour afficher les mesures complètes tout en les enregistrant, utilisez `--show-results` :

```sh
flaccompagnon "Music/Album" --show-results -j "Music/Album/FlacCompagnon.json"
```

## Rapports d’analyse avec Aède

[Aède](https://craft-and-code.github.io/aede/) est un catalogue de bibliothèque musicale écrit en Rust. Il organise les pistes et leurs métadonnées et intègre directement le moteur FlacCompagnon. Il n’a pas besoin de lancer cet exécutable.

Avec une version d’Aède qui inclut cette intégration, commencez par cataloguer les fichiers, puis analysez-les :

```sh
aede scan "Music"
aede analyze "Music" --json
```

Aède analyse les pistes cataloguées et écrit un `<album>.json` par album, selon les regroupements de son catalogue, y compris les albums multidisques. Les rapports peuvent être enregistrés dans les dossiers des albums ou des groupes, selon l’option `--json-layout album|artist` choisie ; `--json` utilise les dossiers d’album par défaut. Un rapport existant peut être importé avec `aede import "Music/Album/FlacCompagnon.json"`. Le README d’Aède précise les options de sa version.

## DSD et FFmpeg

Le décodeur natif prend en charge le PCM et les profils DSD admis. Pour les autres fréquences DSD non compressées compatibles, la CLI peut utiliser FFmpeg pour le décodage. Le rendu PNG est réalisé en Rust.

```sh
flaccompagnon "Music/DSD Album" --ffmpeg "/opt/homebrew/bin/ffmpeg"
```

La recherche utilise d’abord `--ffmpeg`, puis la variable d’environnement `FLACCOMPAGNON_FFMPEG`, puis le `PATH`. La CLI lit le titre et l’artiste dans les tags pour légender le PNG. Elle laisse le fichier audio intact.

## Référence des options

```text
flaccompagnon [OPTIONS] <FILE|FOLDER>...
```

| Option                        | Effet                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `-a, --analysis NAME`         | Exécute les analyses choisies ; répétable ou noms séparés par des virgules     |
| `--show-results`              | Affiche les mesures dans le terminal                                           |
| `--png PATH`                  | Enregistre le spectrogramme d’un seul fichier audio au format PNG              |
| `--spectrograms`              | Crée un PNG par piste dans les sous-dossiers `spectrograms/`                   |
| `--force`                     | Relance les analyses et autorise le remplacement des rapports et des PNG       |
| `--json-layout album\|artist` | Un rapport par album dans son dossier ou son parent                            |
| `-j, --json PATH`             | Exécute toutes les analyses et écrit le rapport JSON complet                   |
| `--recursive`                 | Inclut les sous-dossiers, par défaut                                           |
| `--no-recursive`              | Reste au niveau du dossier indiqué                                             |
| `--no-flac-md5`               | Lit les signatures FLAC sans les comparer à l’audio décodé                     |
| `--ffmpeg PATH`               | Choisit l’exécutable FFmpeg pour le DSD                                        |
| `-h, --help`                  | Affiche l’aide                                                                 |
| `-v, -V, --version`           | Affiche la version ; s’utilise seul                                            |
| `--`                          | Traite les arguments suivants comme des chemins, même s’ils commencent par `-` |

## Codes de sortie et automatisation

| Code | Signification                                                   |
| ---- | --------------------------------------------------------------- |
| `0`  | Traitement terminé sans erreur de fichier                       |
| `1`  | Échec d’accès, d’analyse audio ou d’export du rapport ou du PNG |
| `2`  | Arguments de commande invalides                                 |

Un chemin passé en argument provoque le code 1 s’il est introuvable, inaccessible ou s’il désigne un fichier non pris en charge. La CLI l’indique sur la sortie d’erreur et traite les entrées disponibles. Un rapport JSON peut tout de même contenir leurs résultats. Le parcours des dossiers continue d’ignorer les fichiers de formats non pris en charge et les liens cassés qu’il y découvre.

Si la signature du FLAC ne correspond pas à l’audio décodé, stderr indique le chemin du fichier et le message `FLAC MD5 mismatch`, même sans `--show-results`. La commande renvoie le code 1. Le rapport JSON conserve les autres mesures.

Une détection d’authenticité ou un événement de clipping ne provoque **pas** le code 1. Un script doit consulter les résultats JSON pour réagir à ces observations. Un rapport peut être écrit avant une sortie avec le code 1. Une erreur de contrôle d’intégrité FLAC renvoie ce code même quand les autres mesures ont abouti.

## Compiler et utiliser la bibliothèque Rust

Depuis la racine du dépôt, avec Rust installé :

```sh
cargo build --release -p flaccompagnon-cli
./target/release/flaccompagnon --help
```

Sur Windows, l’exécutable est `target\release\flaccompagnon.exe`. Cette compilation ne nécessite pas l’environnement graphique Tauri. Un autre logiciel Rust peut dépendre directement de `flaccompagnon-core` ; ses fonctions et types de rapports sont décrits dans [Rustdoc](https://craft-and-code.github.io/FlacCompagnon/doc/). Une dépendance Git nécessite un commit ou un tag envoyé sur le dépôt, sans attendre la fin de la compilation des binaires de release.

## Enregistrer les rapports

```sh
flaccompagnon "Musique/Groupe" --json-layout album
flaccompagnon "Musique/Groupe" --json-layout artist
flaccompagnon "Musique/Album" --json "Musique/Album/rapport.json"
```

`album` enregistre `<album>.json` dans chaque dossier d’album. `artist` enregistre ces fichiers séparés dans leur dossier parent, celui du groupe. Le regroupement repose sur les dossiers audio ; les sous-dossiers numérotés `CD`, `Disc` et `Disk` sont regroupés dans leur album parent. La CLI résout les chemins équivalents avant de regrouper les pistes. Un même album ne produit ainsi qu’un rapport. `--json-layout` active l’enregistrement et ne se combine pas avec `--analysis` ni avec `--json PATH`, qui produit un rapport unique. Le dossier de destination doit exister. Les JSON complets peuvent être réimportés dans l’application ou Aède.

## Réutiliser ou refaire une analyse

Les résultats réussis présents dans les rapports d’album ou de leur dossier parent sont réutilisés lorsque le chemin, la taille et l’horodatage complet correspondent. Un rapport qui ne conserve que les secondes reste lisible et ses pistes sont réanalysées. Cela fonctionne aussi sans option d’enregistrement. Les fichiers nouveaux, modifiés ou précédemment en erreur sont analysés.

Pour l’APE, le WavPack et Musepack décodés, la réutilisation exige uniquement les contrôles compatibles avec le profil enregistré. L’APE et le WavPack qui fournissent les échantillons entiers d’origine doivent toujours avoir des résultats de profondeur effective et d’authenticité lorsque ces contrôles sont demandés.

```sh
flaccompagnon "Musique/Groupe" --json-layout album --force
```

`--force` refait les analyses et remplace les rapports sélectionnés pour l’enregistrement. Une destination contenant un JSON invalide nécessite cette option. Ces contrôles reposent sur les métadonnées : utilisez également `--force` après une modification qui conserve taille et date, ou pour recalculer avec une nouvelle version du moteur.

Aède accepte les mêmes options `--force`, `--show-results` et `--json-layout album|artist` avec `aede analyze`. `--json` conserve l’enregistrement dans chaque album.

La vérification MD5 reconnaît le FLAC natif et le FLAC dans Ogg (`.oga`/`.ogg`) par leur codec réel. Lorsqu’elle est activée, la CLI vérifie aussi un FLAC dont l’ancien rapport indiquait seulement la présence de la signature. Les profils FLAC 32 bits qualifiés réutilisent le même vérificateur entier lorsque le lecteur d’analyse fusionné ne les prend pas en charge. Un Ogg Vorbis/Opus ne possède pas de signature MD5 FLAC.
