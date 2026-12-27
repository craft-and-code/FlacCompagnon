# Détection de la profondeur entière

L’application fournit une indication binaire `Upscaled`. Un résultat négatif signifie qu’aucune des signatures ci-dessous n’a été établie, sans certifier l’historique d’enregistrement. Les contrôles indisponibles sont expliqués dans les détails ; les échecs de lecture restent des erreurs explicites.

## Bits inutilisés exacts

Chaque échantillon entier décodé, dans tous les canaux et jusqu’à la fin, contribue à un OU binaire. Les bits de poids faible toujours nuls identifient exactement une précision inutilisée. Élargir du PCM 16 bits à 24 bits par multiplication par 256 laisse ainsi huit bits bas à zéro. Les valeurs négatives sont traitées en complément à deux.

**Digital silence** signifie que tous les échantillons de tous les canaux valent zéro sur une piste entière non vide. La profondeur déclarée reste visible. **Real bits** affiche un tiret et les exports laissent vides les profondeurs effective et occupée. Le silence seul ne justifie ni une alerte **Upscaled** ni un badge **Hi-Res**. Un flux vide ou endommagé reste une erreur de décodage.

Une fois le silence confirmé sur tous les canaux, FlacCompagnon évite le second décodage et la recherche de signatures AAC/MP3. Le score de grille reste vide. Un canal muet ou une introduction silencieuse ne suffit pas à déclencher cette optimisation. Les contrôles d’intégrité demandés restent actifs.

Le détecteur examine les valeurs entières exactes jusqu’à 32 bits. Pour l’APE entier et le WavPack entier sans perte, le décodeur partagé divise les valeurs par une puissance de deux en double précision. FlacCompagnon inverse exactement cette opération et vérifie que chaque valeur est entière et dans la plage déclarée avant de réduire la précision pour le calcul du spectre. Les bits de remplissage du conteneur WavPack sont exclus du calcul. Une source en virgule flottante n’a pas de profondeur entière mesurée.

## Grille sous un faible bruit d’export

Un export peut ajouter un petit résidu à un signal élargi. Le OU binaire détecte alors correctement tous les bits occupés, mais masque l’ancienne grille de précision. Pour un pas candidat `S = 2^(declared_bits - candidate_bits)`, un second contrôle calcule en arithmétique entière la distance au multiple de S le plus proche.

Les conditions sont conservatrices :

- profondeur source candidate d’au moins 8 bits, écart d’au moins 6 bits ;
- le test initial exige que chaque échantillon reste à une distance maximale de `S/16` de la grille. Seule la grille de 16 bits en PCM 24 bits dispose d’un test complémentaire pour le bruit d’export.
- au moins trois fenêtres disjointes de 4096 échantillons par canal non nul doivent chacune couvrir 64 pas de grille et peupler au moins 32 des 64 résidus de codes grossiers ;
- chaque canal est traité séparément et le fichier retient la plus grande profondeur nécessaire ; un canal natif n’est pas masqué par plusieurs canaux élargis ou silencieux ;
- tous les échantillons restent contrôlés même après l’obtention d’assez de fenêtres riches.

Les signaux à peu de niveaux, un DC avec un bruit minuscule, les signaux très faibles, impulsions rares et silence ne fournissent pas cette preuve de grille. Les seuils sont des choix techniques, pas des niveaux de confiance publiés. Pour une grille 16 bits dans du 24 bits, les résidus acceptés par le test initial occupent 33 entiers sur 256 : ce ratio n’est pas un taux de faux positifs, la musique n’étant pas un bruit uniforme indépendant.

L’export Audacity étudié contient 16 558 080 échantillons. Une mesure PCM indépendante avec FFmpeg trouve un résidu de −10 à +10 LSB de destination, de RMS 2,050271, autour d’une grille 16 bits couvrant 64 972 codes. Les 24 bits sont occupés. 142 échantillons dépassent ±8, d’où le choix de la borne ±16 ; les tests incluent aussi des contre-exemples, sans se limiter à ce fichier.

## Exports de 16 vers 24 bits avec dither

Quand la tolérance initiale est dépassée, FlacCompagnon mesure l’écart signé au multiple de 256 le plus proche. L’unité est le dernier bit du PCM 24 bits. Il faut au moins 16 fenêtres variées de 4 096 échantillons par canal actif. Seules les valeurs à ±16 ou moins comptent pour la diversité de la grille. Les fenêtres entièrement silencieuses n’augmentent donc jamais le nombre d’exceptions admises.

Ces limites proviennent d’exports SoX de sources 16 bits connues et d’essais avec des signaux mélangés. Les proportions se rapportent à l’effectif des fenêtres variées.

- Le profil F-weighted a produit environ 30 dépassements par million. Le premier cas en tolère un pour 10 000, avec au maximum 12 par fenêtre et huit consécutifs. La distance maximale est de 32.
- Sur les signaux de référence, Shibata atteint environ 4,1 % à 44,1 kHz et 0,35 % à 48 kHz. Le second cas accepte de 0,1 % à 6,25 % de dépassements, avec au maximum 512 par fenêtre et 64 consécutifs. La distance maximale est de 48.
- Dans les deux cas, les résidus compris entre −16 et +16 doivent représenter au moins 5 % de l’effectif pour chaque signe. Le rapport entre la somme des produits de deux résidus successifs et l’énergie totale du résidu doit rester entre −0,97 et −0,80. Les valeurs de référence allaient d’environ −0,94 à −0,89.
- Une moyenne pondérée de quatre résidus avec les coefficients 1, 3, 3, 1 divisés par huit doit rester inférieure à une unité en valeur absolue. Ce contrôle protège les impulsions et les fins de piste faibles même à cheval sur deux fenêtres. Une valeur à pleine échelle invalide les moyennes qui la contiennent. Au maximum un échantillon sur mille peut atteindre une borne du PCM.
- Une tonalité très aiguë peut disparaître dans la moyenne. Un contrôle spectral ouvre un bloc de 4 096 échantillons dès que l’écart dépasse quatre unités. Si une fréquence concentre plus de 60 % de la puissance d’une bande locale de 32 fréquences, l’estimation complémentaire est écartée. La dernière bande inclut la fréquence de Nyquist. Les contrôles temporels couvrent aussi les blocs incomplets.

Les [signaux de référence](../../core/tests/fixtures/upscaling/README.md) contiennent uniquement du bruit généré. La [validation sur corpus](#validation-sur-corpus) compare les règles sur des titres entiers et des signaux volontairement mélangés.

## Résultat et rapports

L’affichage `≈16-bit` signale l’estimation. Le champ `bit_depth_evidence.stored_bits` conserve les bits exactement occupés, et les détails expliquent le résidu. Le JSON retient les deux valeurs ; le CSV garde `bit_depth_method` et `stored_bits` en complément de `real_bit_depth`. Les anciens rapports sans ce champ restent lisibles.

## Limites et approches écartées

Un signal synthétique sur une grille, ou une musique de grille 16 bits mélangée à un vrai signal plus faible que le résidu accepté, peut être impossible à distinguer d’un export avec dither. Le résultat est donc une estimation, pas une affirmation sur la nature du résidu. Bruit plus fort, gain, rééchantillonnage ou traitement peuvent effacer la grille.

Il ne faut pas déduire une profondeur source d’un plancher à −98 dBFS. La formule `6,02×N + 1,76 dB` concerne un quantificateur idéal avec sinus pleine échelle dans des conditions particulières. Bruit acoustique, gain, dither, bande FFT et normalisation empêchent un seuil universel. Un enregistrement natif 24 bits bruité n’est pas forcément élargi ; un plancher faible ne certifie pas non plus un master natif. Un arrêt après 100 000 échantillons serait insuffisant : une introduction élargie ne décrit pas la suite du fichier.

## Sources et reproductibilité

Le tableau indique comment le détecteur actuel interprète les deux exemples fournis. Des tests de régression couvrent le silence en WAV et en FLAC.

| Fichier fourni                        | Déclaré | Effectif            | Bits occupés | Upscaled |
| ------------------------------------- | ------- | ------------------- | ------------ | -------- |
| `test_upscaled.flac`                  | 24      | environ 16          | 24           | oui      |
| `11 You Can Make Your Own Music.flac` | 16      | — (Digital silence) | —            | non      |

Les 13 pistes 24 bits / 96 kHz de l’album No More Tears fourni ont également été vérifiées dans le pipeline complet : 24 bits effectifs, Clean, aucune détection et aucune erreur de lecture. Ces cas et le corpus synthétique ne constituent pas un taux d’erreur universel.

À l’ouverture d’un ancien rapport JSON, l’application rétablit le verdict neutre si le détail de l’alerte mentionne explicitement le silence numérique. Une profondeur d’un bit à elle seule ne suffit pas pour conclure au silence. Les rapports dont le statut est inconnu nécessitent une nouvelle analyse.

- [RFC 9639, bits inutilisés du FLAC](https://www.rfc-editor.org/rfc/rfc9639.html#section-9.2.2) : bourrage exact et restauration des bits, prise en charge de 4–32 bits.
- [Dither dans Audacity](https://manual.audacityteam.org/man/dither.html) : traitement flottant et export ; la valeur illustrative ±3 ne borne pas l’export étudié, mesuré à ±10.
- [Analog Devices, bruit des convertisseurs](https://www.analog.com/en/resources/technical-articles/selecting-the-best-data-converter-for-a-given-noise-budget-part-3.html) : hypothèses du SNR et de l’ENOB, distincts de la largeur de stockage.
- [Lipshitz, Wannamaker et Vanderkooy, Quantization and Dither (1992)](https://hajim.rochester.edu/ece/sites/zduan/teaching/ece472/reading/Lipshitz_1992.pdf) : propriétés du dither et hypothèses statistiques.

L’implémentation est dérivée de l’arithmétique entière et de ces principes. Pour lancer le corpus synthétique puis une sonde en lecture seule :

```sh
cargo test -p flaccompagnon-core --offline
cargo run --release -p flaccompagnon-core --example bitdepth -- /path/to/track.flac
```

## Validation sur corpus

La campagne de décembre 2026 a représenté **environ 2 h 30** pour affiner le détecteur, tester le dither et le silence numérique, puis comparer les résultats avec LAC. Le total des durées des sessions de travail enregistrées est arrondi à la demi-heure.

Sur **105 conversions connues de titres entiers**, FlacCompagnon retrouve les 105 grilles 16 bits, contre 46 avant ces changements. Sur les **59 originaux qui occupent les 24 bits**, il ne déclenche aucune alerte. Ces chiffres décrivent les fichiers testés. Plusieurs exports proviennent du même morceau.

### Démarche

L’[étude du suréchantillonnage](upsampling.md#validation-sur-corpus) décrit le travail initial de décompilation locale de **Lossless Audio Checker 2.0.5** (LAC) pour macOS, mené avec **ChatGPT Astra 6.3** en mode **Très élevé**. Pour la profondeur, nous avons établi nos propres seuils en mesurant des conversions connues et des signaux volontairement modifiés. Nous avons exécuté le logiciel original de LAC sur les mêmes WAV que le calcul Rust.

1. **Passer des extraits aux titres entiers.** Tolérer quatre écarts par canal récupérait 4 extraits F-weighted sur 16 à trois secondes, puis aucun à douze secondes. Sur _In Mist She Was Standing_ d’Opeth, deux échantillons du canal gauche suffisaient à faire échouer le test strict en Low Shibata sur plus de quatorze minutes.
2. **Tenir compte de la durée utile.** Le prototype B rapporte les dépassements au nombre d’échantillons dans les passages variés et vérifie l’alternance du bruit. Il retrouve les exports F-weighted. Le dither Shibata produit beaucoup plus d’écarts et demande une deuxième plage de tolérance.
3. **Protéger les passages courts.** Deux impulsions et deux fins de piste de 64 échantillons passaient inaperçues dans les moyennes du prototype. Le contrôle local écarte désormais ces quatre estimations. Le contrôle spectral protège aussi des tonalités très aiguës.

### Conversions connues de 16 vers 24 bits

Chaque cellule compte les alertes **Upscaled**. Ici, une alerte est attendue. **Initial** désigne l’ancien calcul de FlacCompagnon, **B** le prototype statistique et **Actuel** le calcul publié. LAC donne un verdict global. Ses réponses _Transcoded_ ou _Upsampled_ ne comptent pas comme alertes de profondeur.

| Export SoX          |        LAC |    Initial |          B |      Actuel |
| ------------------- | ---------: | ---------: | ---------: | ----------: |
| Élargissement exact |      16/16 |      16/16 |      16/16 |       16/16 |
| Triangulaire (TPDF) |       0/16 |      16/16 |      16/16 |       16/16 |
| Low Shibata         |       0/16 |      14/16 |      16/16 |       16/16 |
| F-weighted          |       0/24 |       0/24 |      24/24 |       24/24 |
| Shibata à 44,1 kHz  |       0/24 |       0/24 |       0/24 |       24/24 |
| Shibata à 48 kHz    |        0/9 |        0/9 |        0/9 |         9/9 |
| **Total**           | **16/105** | **46/105** | **72/105** | **105/105** |

Les 96 premiers exports proviennent de 24 titres à 44,1 kHz. Pour les neuf autres, à 48 kHz, nous avons préparé deux versions de chaque titre avec le même gain et le même profil Shibata. Seule la version réduite à 16 bits avant l’export a déclenché une alerte. Les neuf versions conservant les 24 bits figurent dans les contrôles ci-dessous. Le profil Shibata standard représente ainsi **33 conversions retrouvées sur 33**.

### Originaux et signaux de contrôle

Sur ces fichiers, **zéro est le résultat recherché**. Un compteur à zéro signifie que l’outil ne signale aucun élargissement de profondeur. Le fait d’occuper 24 bits ne suffit pas à certifier l’origine d’un master. Les captations documentées et les essais par paires complètent donc les mesures sur les albums.

| Contrôles                                                                     |      LAC |  Initial |        B |   Actuel |
| ----------------------------------------------------------------------------- | -------: | -------: | -------: | -------: |
| Titres d’albums occupant les 24 bits                                          |     0/43 |     0/43 |     0/43 |     0/43 |
| Captations de concerts en 24 bits                                             |     0/16 |     0/16 |     0/16 |     0/16 |
| **Sous-total des originaux occupant les 24 bits**                             | **0/59** | **0/59** | **0/59** | **0/59** |
| Shibata à 48 kHz en conservant les 24 bits                                    |      0/9 |      0/9 |      0/9 |      0/9 |
| Signaux de contrôle, dont canaux de précisions différentes et silence partiel |     0/13 |     0/13 |     0/13 |     0/13 |
| **Total**                                                                     | **0/81** | **0/81** | **0/81** | **0/81** |

Sur les 60 originaux déclarés en 24 bits, un titre est classé à part. Les huit bits faibles restent à zéro sur les deux canaux de _The Triumph of King Freak_ de Rob Zombie. Les quatre calculs signalent correctement cette piste. Cela explique le bilan de **1 alerte sur 60 originaux**.

### Limites et silence numérique

Sur 176 montages où nous avons ajouté du contenu à préserver, B déclenchait 52 alertes. Le calcul actuel en conserve **3 sur 176**, contre zéro pour LAC et le calcul initial. Il s’agit du dernier ou des deux derniers échantillons du canal droit remplacés par +1, la plus petite valeur positive possible. Sur cinq autres mélanges musicaux, le plus faible reste dans la tolérance historique et les trois versions de FlacCompagnon le signalent, contre zéro pour LAC. **Conservez l’original** même si la profondeur affichée est ≈16 bits.

Les 388 WAV distincts comprennent également 14 exports rejoués à demi-niveau après un avertissement d’écrêtage et six signaux de référence. Le calcul actuel retrouve ces 20 conversions. Les doublons et dix essais exploratoires avec FFmpeg sont exclus. Les résultats concernant le dither portent sur les profils SoX testés.

Nous avons testé séparément trois WAV entièrement nuls en 16, 24 et 32 bits. LAC et l’ancienne version de FlacCompagnon signalaient les trois comme _Upscaled_. FlacCompagnon indique désormais **Digital silence** dans les trois cas. Une piste sans signal ne permet pas de mesurer la profondeur utile.

[Étapes de développement](../research/upscaling/development/README.md) · [Protocole et limites](../research/upscaling/comparison/README.md) · [388 résultats et empreintes](../research/upscaling/comparison/results.tsv) · [Totaux par groupe](../research/upscaling/comparison/groups.tsv) · [Silence numérique](../research/upscaling/comparison/silence.tsv)

### Temps de traitement

Sur les 388 WAV du corpus Upscaling, l’analyse d’authenticité a pris **2 min 01,8 s avec LAC** et **26 min 46,7 s avec FlacCompagnon**. Les deux outils ont analysé les mêmes fichiers jusqu’à six en parallèle. Le [tableau des deux corpus](upsampling.md#temps-de-traitement-par-corpus) donne aussi les durées sur le corpus Upsampling et le total sur 892 WAV. [Durées par groupe](../research/upscaling/comparison/timings.tsv)

#### Avec et sans recherche de signatures MP3 et AAC

Un fichier WAV ou FLAC peut provenir d’un MP3 ou d’un AAC. FlacCompagnon recherche des traces statistiques des arrondis que ces codecs laissent dans le signal. Cette recherche contribue au verdict de transcodage et s’ajoute aux contrôles de fréquence d’échantillonnage et de profondeur effective. [Détection du transcodage](transcoding.md)

| Mesure sur le corpus Upscaling                                              |    LAC 2.0.5 | FlacCompagnon 0.12.1 |
| --------------------------------------------------------------------------- | -----------: | -------------------: |
| Détection d’authenticité standard, 388 WAV                                  | 2 min 01,8 s |        26 min 46,7 s |
| Second passage, 388 WAV, recherche MP3 et AAC désactivée dans FlacCompagnon | 1 min 54,3 s |           **26,9 s** |

La variante a été compilée pour ce test. Elle désactive uniquement la recherche MP3 et AAC et la seconde lecture audio associée. Les vérifications de suréchantillonnage et de profondeur et leur classification restent actives. LAC a exécuté sa commande habituelle dans les deux passages. Son exécutable indique uniquement `LAC WaveFile` et peut toujours renvoyer le verdict _Transcoded_. La seconde ligne compare donc deux périmètres différents et sert à mesurer le poids de cette recherche dans FlacCompagnon.

Sur **280 WAV strictement identiques d’un passage à l’autre**, regroupés dans les mêmes 47 groupes, FlacCompagnon passe de **20 min 34,2 s à 18,8 s**, soit **98,5 % de temps en moins**. Les autres groupes contiennent les 62 WAV recréés avec un nouveau tirage de dither. Dans le second passage, les deux outils reçoivent toujours les mêmes fichiers. Les contrôles croisés sur 18 WAV avec le même exécutable de test confirment les verdicts de fréquence et de profondeur dans les deux modes. [Chronométrage sans recherche de signatures](../research/upscaling/comparison/timings-without-codec.tsv) · [Empreintes des WAV](../research/upscaling/comparison/timed-wavs-without-codec.tsv) · [Protocole](../research/upscaling/comparison/README.md)

## Annexe – Enregistrements testés

Le [catalogue des 84 sources](../research/upscaling/comparison/sources.tsv) indique la profondeur déclarée, la fréquence et l’empreinte SHA-256 de chaque fichier. Pour les 16 concerts, la première colonne renvoie à la fiche de la captation et la seconde au FLAC testé.

| Concert et piste                                                                                                                                     | Fichier source                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Akashic Record · Piste 5](https://archive.org/details/AkashicRecord2007-03-03.MG200.24-96)                                                          | [FLAC · 96 kHz](https://archive.org/download/AkashicRecord2007-03-03.MG200.24-96/AkashicRecord2007-03-03_24-96_T05.flac)                                                |
| [Andrew Altman and Friends · Come And Go Moon](https://archive.org/details/aakw2019-02-23.grg.cm3.flac24)                                            | [FLAC · 96 kHz](https://archive.org/download/aakw2019-02-23.grg.cm3.flac24/aakw2019-02-23.grg.cm3.flac24_t04.flac)                                                      |
| [Andrew Bird · Left Handed Kisses](https://archive.org/details/abird2019-09-20.flac24)                                                               | [FLAC · 96 kHz](https://archive.org/download/abird2019-09-20.flac24/abird20190920s01t10.flac)                                                                           |
| [Blues Traveler · Jam](https://archive.org/details/bt2015-10-10.bsc1.flac24)                                                                         | [FLAC · 88,2 kHz](https://archive.org/download/bt2015-10-10.bsc1.flac24/bt2015-10-10t06.flac)                                                                           |
| [Brave Combo · Somewhere Over the Rainbow](https://archive.org/details/bravecombo2014-04-27.at853.flac24)                                            | [FLAC · 88,2 kHz](https://archive.org/download/bravecombo2014-04-27.at853.flac24/bravecombo2014-04-27t34.flac)                                                          |
| [Assembly of Dust · Cold Coffee](https://archive.org/details/aod2012-12-30.dpa4011.flac24)                                                           | [FLAC · 96 kHz](https://archive.org/download/aod2012-12-30.dpa4011.flac24/aod2012-12-30s1t11.flac)                                                                      |
| [Furthur · Mama Tried](https://archive.org/details/FURTHER2012-04-07.AKGC33GracV3anoutSD744T24-192.8thRwCenAudFlac24192)                             | [FLAC · 192 kHz](https://archive.org/download/FURTHER2012-04-07.AKGC33GracV3anoutSD744T24-192.8thRwCenAudFlac24192/Fur2012-04-07s104MamaTried-.flac)                    |
| [David Gray · The One I Love](https://archive.org/details/dgray2006-08-06.dpa4026.flac24)                                                            | [FLAC · 88,2 kHz](https://archive.org/download/dgray2006-08-06.dpa4026.flac24/dgray2006-08-06t09.flac)                                                                  |
| [Jackie Greene · Gone Wanderin’](https://archive.org/details/jackiegreene2011-05-07.mk4.flac24)                                                      | [FLAC · 88,2 kHz](https://archive.org/download/jackiegreene2011-05-07.mk4.flac24/jackiegreene2011-05-07s1t04.flac)                                                      |
| [JJ Grey and MOFRO · The Sweetest Thing](https://archive.org/details/JJGreyMofro2018-03-04.mk4.flac24)                                               | [FLAC · 88,2 kHz](https://archive.org/download/JJGreyMofro2018-03-04.mk4.flac24/JjGreyMofro2018-03-04T03.flac)                                                          |
| [HogMaw · Foggy Mountain Breakdown](https://archive.org/details/hogmaw2011-02-19.mk4.NOS.flac24)                                                     | [FLAC · 88,2 kHz](https://archive.org/download/hogmaw2011-02-19.mk4.NOS.flac24/hogmaw2011-02-19s1t10.flac)                                                              |
| [56 Hope Road · Disque 1, piste 4](https://archive.org/details/56hr2006-10-19.adktl.flac24)                                                          | [FLAC · 96 kHz](https://archive.org/download/56hr2006-10-19.adktl.flac24/56hr2006-10-19d01t04.flac)                                                                     |
| [Railroad Earth · Shockenawe Mountain Breakdown](https://archive.org/details/rre2011-02-11.mk41.DINa.flac24)                                         | [FLAC · 88,2 kHz](https://archive.org/download/rre2011-02-11.mk41.DINa.flac24/rre2011-02-11s1t03.flac)                                                                  |
| [New Riders of the Purple Sage · Whatcha Gonna Do](https://archive.org/details/NRPS2011-09-15.MastrScheopMK41CMC6xtGraceV3SD744T192-24AudFlac24-192) | [FLAC · 192 kHz](https://archive.org/download/NRPS2011-09-15.MastrScheopMK41CMC6xtGraceV3SD744T192-24AudFlac24-192/Nrps2011-9-15.scheopsmasters1.07WhatchaGonnaDo.flac) |
| [311 · Rub A Dub](https://archive.org/details/311-2007-07-20.4023.flac24)                                                                            | [FLAC · 96 kHz](https://archive.org/download/311-2007-07-20.4023.flac24/311-2007-07-20t13.flac)                                                                         |
| [God Street Wine · One And One](https://archive.org/details/gsw2025-03-15.cmc6.mk4.flac24)                                                           | [FLAC · 192 kHz](https://archive.org/download/gsw2025-03-15.cmc6.mk4.flac24/gsw2025-03-15t13.flac)                                                                      |

### Titres des éditions commerciales

Les 24 sources 16 bits et les 44 originaux déclarés en 24 bits sont listés ci-dessous. Le catalogue donne les empreintes des éditions testées. Nous ne disposons pas de liens publics vers ces fichiers précis.

| 16 bits         | Titres                           |
| --------------- | -------------------------------- |
| Alastis         | Through Your Torpor              |
| Billy Martin    | Food World Shooter               |
| Black Sabbath   | End Of The Beginning             |
| Bolt Thrower    | Final Revelation                 |
| Danzig          | Twist of Cain                    |
| David Bowie     | Space Oddity                     |
| Deicide         | Lunatic of God's Creation        |
| Emigrate        | Eat You Alive                    |
| Euzen           | More From More                   |
| James Brown     | I Got You (I Feel Good)          |
| Marilyn Manson  | Cake and Sodomy                  |
| Nephasth        | Flames Triumph                   |
| Opeth           | In Mist She Was Standing         |
| Ozzy Osbourne   | Working Class Hero               |
| Portishead      | Mysterons                        |
| Rob Zombie      | Superbeast                       |
| Samael          | Sleep of Death · Jupiterian Vibe |
| Sepultura       | From the Past Comes the Storms   |
| Slayer          | Black Magic                      |
| Various Artists | The Ancient Queen                |
| Von Thronstahl  | National Anarchy in the EU       |
| Wardruna        | Ár var alda · Gravbakkjen        |

| 24 bits                              | Titres                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deicide                              | One With Satan · From Unknown Heights You Shall Fall                                                                                                                                                                                                                                                                                                                                                                       |
| Judas Priest featuring Ozzy Osbourne | War Pigs (charity version)                                                                                                                                                                                                                                                                                                                                                                                                 |
| Marilyn Manson                       | Killing Strangers · God’s Gonna Cut You Down · Red Black and Blue · In the Air Tonight                                                                                                                                                                                                                                                                                                                                     |
| Opeth                                | Eternal Rains Will Come · Persephone · Garden of Earthly Delights · §1                                                                                                                                                                                                                                                                                                                                                     |
| Ozzy Osbourne                        | I Don’t Know · Over the Mountain · Bark at the Moon · The Ultimate Sin · Miracle Man · Mr. Tinkertrain · I Don’t Want to Change the World · Mama, I’m Coming Home · Desire · No More Tears · S.I.N. · Hellraiser · Time After Time · Zombie Stomp · A.V.H. · Road to Nowhere · Don’t Blame Me · Party With the Animals · Perry Mason · Gets Me Through · Not Going Away · Let It Die · Straight to Hell · Patient Number 9 |
| Portishead                           | Humming                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Rob Zombie                           | Teenage Nosferatu Pussy · The Triumph of King Freak (A Crypt of Preservation and Superstition) · F.T.W. 84                                                                                                                                                                                                                                                                                                                 |
| Royal Blood                          | Dead Company · Ten Over Ten                                                                                                                                                                                                                                                                                                                                                                                                |
| Sepultura                            | Tainted Love                                                                                                                                                                                                                                                                                                                                                                                                               |
| Various Artists                      | Misirlou (single version)                                                                                                                                                                                                                                                                                                                                                                                                  |
| Wardruna                             | Hertan                                                                                                                                                                                                                                                                                                                                                                                                                     |
