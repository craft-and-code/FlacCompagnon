# Vérification de la signature MD5 FLAC

L’état MD5 FLAC compare l’audio décodé à la signature stockée dans le bloc de métadonnées `STREAMINFO`. Il vérifie l’intégrité, pas la qualité, le caractère sans perte de la source ou sa provenance.

## Calcul

La signature FLAC porte sur les échantillons audio non encodés, pas sur les octets du fichier `.flac`. Pendant le décodage, FlacCompagnon reçoit les entiers bruts et hache exactement la séquence définie par le format : canaux entrelacés, échantillons signés en complément à deux, chacun codé sur `ceil(bits per sample / 8)` octets en petit-boutiste.

Cela évite un aller-retour en flottant et rend la comparaison équivalente au contrôle audio de `flac -t`. La même passe alimente les analyses courantes ; aucune seconde passe de décodage n’est nécessaire pour le MD5. Tags, images et modifications des octets du conteneur n’entrent pas dans cette signature.

## États

| État                       | Signification                                                          |
| -------------------------- | ---------------------------------------------------------------------- |
| `MD5 OK`                   | Signature présente et identique au calcul sur l’audio décodé           |
| `MD5 MISMATCH`             | Signature différente ; corruption ou encodeur non conforme possibles   |
| `No MD5 signature`         | Signature entièrement nulle dans STREAMINFO, sans comparaison possible |
| `MD5 present (unverified)` | Signature présente, mais vérification désactivée                       |
| `MD5 check error`          | Décodage complet impossible pour cette vérification                    |

Un fichier peut rester `MD5 OK` alors que son MD5 ou CRC32 **de fichier** change après retagage. Inversement, une somme de contrôle du fichier peut être identique sur deux copies alors que la signature audio FLAC est absente. Les [empreintes de fichier](fingerprints.md) répondent à une autre question.

## Ajouter une signature manquante

**Tools → Add Missing MD5 Signatures…** écrit la signature dans les fichiers FLAC dont le bloc STREAMINFO contient seize octets nuls. La fonction est `flaccompagnon_services::flac_signature::add_missing_md5` :

1. Le fichier doit commencer par `fLaC` suivi d’un bloc STREAMINFO de 34 octets (RFC 9639 §8.2) ; les FLAC en Ogg et les fichiers précédés d’un autre en-tête sont refusés. Une signature non nulle n’est jamais remplacée, même fausse : une discordance est un indice de dommage et doit rester visible.
2. Le fichier entier passe par le même décodeur validant que la vérification, et l’empreinte est calculée sur la même disposition d’octets (`flaccompagnon_core::decode::compute_flac_md5`). Des trames manquantes, répétées ou tronquées font refuser le fichier au lieu de le signer.
3. Si la taille et la date de modification n’ont pas changé, les 16 octets situés à l’offset 26 sont écrits sur place puis synchronisés sur le disque. Rien d’autre ne bouge : tags, remplissage et taille du fichier restent identiques.
4. Le fichier est vérifié de nouveau avec la nouvelle signature. En cas d’échec, les zéros sont réécrits et le fichier est signalé comme non signé.

Les tests comparent la signature écrite avec un MD5 calculé indépendamment à partir des échantillons entiers encodés, la relisent avec un second décodeur FLAC (claxon) et vérifient que les fichiers signés, endommagés, étrangers ou annulés gardent tous leurs autres octets.

## Limites et vérification

Ce contrôle concerne seulement le FLAC. Un FLAC intact peut contenir une source avec perte, suréchantillonnée ou écrêtée. Le MD5 ne certifie pas l’historique de l’enregistrement.

```sh
cargo test -p flaccompagnon-core decode::flac
cargo test -p flaccompagnon-core flac_md5
flac -t /path/to/file.flac
```

Comparez le résultat de l’outil de référence `flac -t` à celui de l’application.

Référence : [RFC 9639, format FLAC](https://www.rfc-editor.org/rfc/rfc9639.html).

Le FLAC natif et le FLAC dans Ogg sont reconnus par leur codec réel, y compris avec les extensions `.oga`/`.ogg`. Le chemin natif habituel conserve sa passe fusionnée d’analyse et de calcul MD5. Pour les profils 32 bits ou Ogg qualifiés qui nécessitent le vérificateur entier partagé, une analyse combinée effectue une passe de vérification supplémentaire. Un échec reste signalé ; une simple inspection de signature ne devient jamais un résultat « MD5 OK ».
