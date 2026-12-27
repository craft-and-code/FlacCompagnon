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

L’aperçu et l’inspecteur affichent un bouclier vert quand le MD5 concorde, et rouge en cas de discordance ou d’échec du contrôle. L’infobulle distingue ces deux situations. Aucun bouclier ne s’affiche quand la signature est absente ou non vérifiée, ou quand la piste n’a aucun état MD5.

Ajoutez de nouveau les fichiers audio avec **FLAC MD5** activé pour vérifier une signature qu’un rapport indiquait seulement comme présente. Cela vaut aussi pour les rapports créés avec l’option `--no-flac-md5` de la CLI.

Pour un flux FLAC dans Ogg, **Checks** et le PDF se fient au codec pour indiquer si la vérification FLAC est disponible.

## Ajouter une signature manquante

**Tools → Add Missing MD5 Signatures…** réencode les FLAC natifs dont le bloc STREAMINFO contient seize octets nuls. La commande traite les pistes sélectionnées ou tous les FLAC sans signature de la liste quand la sélection est vide.

1. Le fichier doit commencer par `fLaC` puis un bloc STREAMINFO de 34 octets (RFC 9639 §8.2). Une signature existante est conservée, même en cas de discordance.
2. Aède valide la source entière et réencode les échantillons PCM entiers à leur fréquence et profondeur d’origine, dans le même ordre de canaux. L’encodeur écrit le nouveau MD5 dans STREAMINFO et Aède le compare au MD5 du PCM original.
3. FlacCompagnon conserve les blocs de métadonnées, dont les tags, les pochettes et le cuesheet. Sur macOS, il conserve aussi les attributs étendus et les ACL. L’ancienne table de recherche est retirée, car elle pointe vers les trames compressées d’origine. La taille du fichier peut changer.
4. FlacCompagnon vérifie le fichier temporaire et s’assure que la source est restée identique avant de la remplacer. Une annulation ou un échec avant le remplacement préserve l’original.

Les tests comparent le PCM décodé avec un décodeur indépendant, vérifient le MD5 et contrôlent que les trames compressées changent et que les tags et les pochettes sont conservés.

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
