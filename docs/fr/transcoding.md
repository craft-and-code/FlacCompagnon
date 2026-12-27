# Détection d’un transcodage avec perte

`Transcoded` recherche une grille de quantification laissée dans le PCM après décodage d’une source AAC ou MP3 puis stockage sans perte. Le test ne prend pas un spectre sombre ou une coupure nette pour un verdict : ces formes existent aussi dans des enregistrements légitimes.

## Fichiers déjà encodés avec pertes

FlacCompagnon reconnaît le codec décodé. Le badge **Lossy** indique le type de format et la recherche de transcodage est ignorée pour ces pistes. La coupure, la sonie, l’écrêtage et les autres mesures du signal restent disponibles.

**Bandwidth hint** signale une chute marquée vers 17 kHz ou en dessous pour un MP3 ou AAC stéréo à 44,1 ou 48 kHz, avec au moins deux secondes de son et un débit audio moyen d’au moins 256 kbit/s. Le calcul du débit se fait sur les paquets audio, indépendamment de la pochette, des tags et de la taille du conteneur. Ces seuils servent à décider quand afficher l’indice.

L’infobulle indique le débit audio et la coupure effective. Cet indice cherche une chute marquée dans la partie principale du spectre, avec un seuil à −55 dB sous son maximum. La colonne de coupure utilise un seuil plus bas et peut inclure des résidus de faible niveau. Le contenu de l’enregistrement, les réglages de l’encodeur et un filtrage volontaire peuvent tous limiter la bande passante. L’indice invite à examiner la piste ou à l’écouter. Cliquez sur **lossy** ou **bandwidth hints** au-dessus du tableau pour le filtrer, ou saisissez ces termes dans le champ de recherche. Si un rapport enregistré est antérieur à cet indice, ajoutez à nouveau ses fichiers audio pour l’évaluer. La CLI actualise les mêmes pistes lorsque le scan demande une analyse spectrale.

## Principe

Un codec à transformée quantifie ses coefficients. Recalculer la transformée avec l’alignement de l’encodeur peut montrer que les valeurs restent anormalement proches des pas autorisés. Le détecteur évalue statistiquement cette proximité dans des fenêtres énergétiques sélectionnées. Son score est un indice pour le modèle testé, pas une probabilité que le fichier soit lossy ni une preuve d’origine.

L’AAC utilise des fenêtres longues de 2048 échantillons et courtes de 256. La recherche examine quatre formes de fenêtre et les 1024 alignements possibles ; un seul échantillon de décalage peut effacer l’effet. Le MP3 demande une chaîne hybride : banque polyphasée de 512 coefficients, 32 sous-bandes, MDCT à 18 points et réduction de repliement spectral. Les 576 alignements d’un granule sont examinés.

Les canaux stéréo sont étudiés en gauche/droite et en Mid/Side pour ne pas masquer la signature d’un codage joint stereo. Les fenêtres et bandes proviennent des standards des codecs ; la recherche porte sur les échantillons décodés fournis par FlacCompagnon.

## Choix des passages

Chaque groupe réunit les fenêtres disponibles les plus énergétiques, classées sur le signal mono ou la somme stéréo. Les groupes suivants excluent les fenêtres déjà utilisées et leur zone de recouvrement. Comme l’écrêtage peut masquer la signature MP3, le détecteur privilégie huit fenêtres non silencieuses qui évitent les limites numériques sur les deux canaux, y compris dans l’historique du filtre. À défaut, il conserve les huit fenêtres disponibles les plus énergétiques.

En stéréo, le détecteur MP3 compare la position du premier pic à celle de trois groupes supplémentaires au maximum. Si cette première position ne se répète pas, deux pics ultérieurs au même endroit au-dessus du seuil ou une position commune aux douze mesures gauche, droite et Mid peuvent encore révéler une signature. **En présence d’un indice AAC, ce rattrapage exige les deux concordances à la même position.** Les deux signatures sont alors conservées. Elles ne permettent pas de connaître l’ordre des encodages.

Pour l’AAC, chaque groupe contient 64 fenêtres. Les deux premiers groupes comparent les positions à un multiple de 128 échantillons près, la taille du bloc court. Les coefficients arrondis intégralement à zéro peuvent aider à localiser une position mais ne valident jamais un score. Sans détection MP3 principale, le moteur recherche aussi une position exacte parmi les quatre meilleurs candidats de chaque groupe, par score individuel ou par voisinage. Le voisinage comprend quatre positions de chaque côté et tient compte du retour au début de la grille. Seul le score du centre peut valider la position.

Quand un pic isolé dépasse le seuil AAC, deux groupes supplémentaires peuvent confirmer une position exacte. En cas d’échec sans détection MP3 principale, le moteur refait une passe **à amplitude divisée par huit** sur une copie de travail. Cette passe exige deux scores au-dessus du seuil à la même position. Les seuils restent fixés à **0,0125 pour l’AAC** et **0,031 pour le MP3**.

En mono ou lorsqu’un seul groupe complet est disponible, le détecteur conserve la recherche sur ce groupe. Sans groupe complet, il ne peut pas conclure à l’absence de signature. Lorsque les deux codecs réagissent, le score affiché provient du détecteur dont le rapport entre le score et le seuil est le plus élevé. Un pic isolé peut dépasser son seuil sans se répéter. Utilisez donc le verdict fourni avec le score.

## Contraste des alignements MP3 sur un seul canal

Certains sons tonals non compressés obtiennent des scores élevés à de nombreuses positions MP3. Après la recherche habituelle, la position retenue pour un fichier à un seul canal doit aussi se détacher du reste de la grille si celle-ci est complète. Le contrôle réutilise les scores et les nombres d’essais du balayage initial. Le seuil de détection habituel reste en vigueur et la recherche AAC s’appuie toujours sur le candidat MP3 initial.

Le contraste mesure la hauteur du score au-dessus de la médiane de la grille, rapportée à son écart type. Il écarte les deux voisins de chaque côté, y compris au raccord de la grille, et utilise le bruit statistique nominal comme écart minimal. Un contraste mesuré inférieur à **8** retire uniquement la signature MP3. Si la mesure est indisponible, le verdict initial s’applique. [Proposition du contrôle de contraste](https://github.com/craft-and-code/FlacCompagnon/pull/43)

Les 20 encodages MP3 LAME et les 20 encodages AAC mono testés à 32, 44,1 ou 48 kHz conservent la signature attendue. Le contrôle retire trois fausses signatures MP3 sur neuf témoins tonals non compressés. Ces trois tons mono gardent une signature AAC.

## Lire l’indicateur de confiance AAC

Survolez **Transcoded** ou ouvrez les résultats avancés. L’indicateur décrit la stabilité de la signature AAC. Il conserve l’alerte et le résultat MP3 indépendamment de son niveau. La provenance du fichier reste à vérifier.

| Indicateur  | Interprétation                                                                                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable      | Une même position dépasse le seuil dans les deux groupes après chacun des décalages virtuels de +37, +317 et −911 échantillons, puis dans deux autres groupes sans décalage. |
| Incertain   | La signature initiale ne se répète pas systématiquement. Des attaques brèves comme de véritables conversions AAC à haut débit peuvent produire ce résultat.                  |
| Non vérifié | Les passages indépendants sont insuffisants pour terminer ce contrôle ou le signal est mono.                                                                                 |

À chaque décalage, le moteur choisit de nouveaux passages et contrôle uniquement les positions prévues, avec l’amplitude qui a permis la détection. Il évite ainsi de parcourir à nouveau toute la grille. Une signature MP3 seule ne reçoit aucun indicateur AAC.

Les neuf lots de développement rassemblent 572 conversions connues et 179 témoins. Une confirmation obligatoire aurait fait perdre 29 conversions, dont 28 AAC FFmpeg, pour deux alertes de témoins en moins. Sur douze contrôles PCM synthétiques distincts, les six fausses alertes portent la mention « incertain ». L’historique des témoins musicaux reste inconnu. Ces chiffres décrivent le corpus étudié.

Le JSON conserve `detections.transcode_signatures` avec `mp3` et `aac` pour les nouvelles détections positives. Le CSV se termine par `transcode_signatures` et `aac_confidence` (`stable`, `uncertain` ou `unverified`). Les cellules restent vides quand l’information manque. Le PDF indique les signatures dans la rubrique Authenticity. Les anciens rapports restent lisibles. Relancez le contrôle d’authenticité pour les actualiser.

Dans le CSV, `transcoding=false` signifie que la recherche s’est terminée sans détection. Si la recherche est indisponible ou incomplète, `transcoding` et `lattice_score` restent vides.

## Étude de validation

Sur **751 WAV**, FlacCompagnon a repéré **551 des 572 conversions connues**, contre 536 avec son détecteur initial. Il a identifié le codec attendu sur 550 fichiers, contre 493 auparavant.

La campagne de décembre 2026 a représenté **environ 14 heures** pour affiner et valider le détecteur, y compris les derniers essais sur le MP3 mono. Le total des durées des sessions de travail enregistrées est arrondi à la demi-heure. Les chronométrages ci-dessous mesurent des exécutions individuelles des détecteurs.

### Comment nous avons testé le détecteur

1. **Préparer les entrées de référence.** Neuf lots rassemblent des titres entiers et leurs conversions en AAC avec FFmpeg ou Apple AudioToolbox, et en MP3 avec LAME ou Shine. Le dernier codec est connu pour chaque conversion. Tous les outils ont reçu des WAV PCM 24 bits. Les témoins comprennent des enregistrements avant conversion, des copies rééchantillonnées et des signaux synthétiques.
2. **Comparer les détecteurs.** Nous avons repris 216 verdicts de la première version de FlacCompagnon après vérification de leur empreinte WAV et relancé cette version sur les 535 autres fichiers. Les références sont LAC 2.0.5 et les scripts de recherche AAC et MP3 d’Olivier Derrien sous GNU Octave. Le moteur Rust reprend le principe publié et applique ses propres règles de sélection et de concordance. [Protocole et données](../research/transcoding/comparison/README.md).
3. **Contrôler les règles finales.** Nous avons conservé la comparaison de plusieurs groupes, la double concordance MP3 en présence d’AAC, la reprise AAC à amplitude divisée par huit et l’indicateur de confiance AAC. Après optimisation du calcul des grilles, nous avons comparé les scores, les positions, les signatures et la confiance sur les mêmes 32 WAV et deux cas qui nécessitent la reprise. [Notes de développement](../research/transcoding/development/README.md).

### Détections et identification du codec

| Détecteur                     | Conversions connues signalées | Bon codec parmi les signatures | Bon codec seul | Témoins signalés |
| ----------------------------- | ----------------------------: | -----------------------------: | -------------: | ---------------: |
| FlacCompagnon initial         |             536/572 (93,71 %) |                        493/572 |        203/572 |           41/179 |
| **FlacCompagnon actuel**      |         **551/572 (96,33 %)** |                    **550/572** |    **545/572** |       **21/179** |
| Scripts d’Olivier sous Octave |             505/572 (88,29 %) |                        424/572 |        262/572 |           33/179 |
| LAC 2.0.5                     |             217/572 (37,94 %) |                              — |              — |            6/179 |

Une conversion signalée compte même si le codec attendu est absent du résultat. La troisième colonne accepte une double signature. Pour LAC, seul le verdict global _Transcoded_ est compté. Sa sortie ne donne pas la famille du codec et un verdict d’un autre type ne compte pas comme un signalement de transcodage. Les 179 témoins comprennent des enregistrements dont l’historique est inconnu. Plusieurs conversions partagent la même source et ce corpus a servi à la mise au point. [Résultats par WAV](../research/transcoding/comparison/results.tsv).

FlacCompagnon récupère **28** alertes de conversion et en perd **13**, dont 11 sur des AAC FFmpeg. Les gains nets sur LAME et Shine, respectivement dix et douze détections, expliquent l’essentiel du progrès. Sur le groupe AAC FFmpeg, le nombre d’alertes passe de 157 à 150, tandis que le bon codec est identifié 150 fois contre 139 auparavant.

### Contrôles PCM

| Sur douze signaux PCM synthétiques complémentaires | Fausses alertes |
| -------------------------------------------------- | --------------: |
| FlacCompagnon initial                              |            9/12 |
| FlacCompagnon actuel                               |            6/12 |
| Scripts d’Olivier sous Octave                      |           10/12 |
| LAC 2.0.5                                          |            0/12 |

Les six fausses alertes actuelles de FlacCompagnon portent toutes la mention AAC **Incertain**. Les deux bruits synthétiques courts comptés dans le corpus principal sont distincts de ces douze cas. [Résultats PCM](../research/transcoding/comparison/pcm.tsv).

### Temps de calcul

Le comparatif des trois outils porte sur les mêmes **32 WAV**, issus de huit titres CC0 complets. Le prototype Rust inclut le contrôle de confiance AAC, la lecture du WAV et la sortie de diagnostic. LAC exécute son analyse standard sous Rosetta. Les scripts de recherche sont exécutés sous Octave 11.3.0 avec des routines numériques accélérées et six processus par modèle. Les durées des scripts AAC et MP3 sont additionnées.

| Session comparative                        |       Total |
| ------------------------------------------ | ----------: |
| LAC 2.0.5                                  | **27,06 s** |
| Prototype FlacCompagnon avec confiance AAC |    204,85 s |
| Scripts accélérés d’Olivier sous Octave    |    279,02 s |

Une seconde session mesure l’optimisation finale sur les mêmes WAV après chargement du PCM, en alternant l’ordre des deux versions pour chaque fichier. Cette session donne le gain de l’optimisation.

| Mesure appariée Rust    |    WAV |        Avant |     Optimisé |
| ----------------------- | -----: | -----------: | -----------: |
| Enregistrements sources |      8 |      77,10 s |      65,34 s |
| AAC FFmpeg et Apple     |     16 |     101,99 s |      87,62 s |
| MP3 LAME                |      8 |      28,21 s |      24,32 s |
| **Total**               | **32** | **207,30 s** | **177,28 s** |

L’optimisation économise **14,5 %** de temps sur cette série. Tous les résultats sont identiques entre les deux versions. Les deux contrôles complémentaires à 44,1 et 48 kHz conservent leur détection AAC grâce à la passe à ÷ 8. [Durées par WAV pour les deux sessions](../research/transcoding/comparison/timings.tsv) · [Contrôles du ÷ 8](../research/transcoding/comparison/aac-eighth-gain.tsv).

## Résultat et domaine d’application

Le détail inclut le score même en l’absence de verdict, afin de distinguer une recherche terminée sans signature significative d’une recherche inachevée. Le verdict s’applique aux fréquences tabulées prises en charge, actuellement 32, 44,1 et 48 kHz. Aux autres taux, notamment au-dessus de 48 kHz, la recherche peut être indisponible : cela ne signifie pas que la source est sans perte.

Le résumé devient `Flagged` si ce test ou l’une des deux autres détections d’authenticité est positif. `Clean` signifie qu’aucun détecteur terminé n’a levé d’alerte, sans certifier l’histoire du fichier.

## Limites et calibration

Le modèle suppose qu’un signal non compressé se concentre moins fortement sur la grille du codec qu’un transcodage correspondant. Sons tonals, très faibles, traités ou inhabituels peuvent contredire cette hypothèse. Gain, mélange, rééchantillonnage et réencodage peuvent affaiblir ou effacer la signature. Un codec ou réglage non couvert peut être manqué.

La calibration reste préliminaire : un sinus 24 bits sans perte peut encore franchir le seuil AAC. Les motifs d’indisponibilité et le domaine d’application doivent accompagner le score. Ne le convertissez pas en pourcentage de probabilité et ne l’utilisez pas seul pour affirmer une provenance.

## Vérification et exemple

```sh
cargo test -p flaccompagnon-core transcode
cargo test -p flaccompagnon-core analysis::detections
ffmpeg -n -f lavfi -i 'aevalsrc=0.2*sin(2*PI*997*t)+0.1*sin(2*PI*3401*t):s=48000:d=60' -c:a pcm_s24le source.wav
ffmpeg -n -i source.wav -c:a aac -b:a 128k encoded.m4a
ffmpeg -n -i encoded.m4a -c:a flac aac-roundtrip.flac
```

Les tests du core vérifient transformées, grilles, seuils, alignements et classification complète. Le parcours manuel WAV → AAC → FLAC vérifie l’utilisation ; son résultat peut varier avec l’encodeur installé et le signal. Une validation représentative demande aussi de la musique connue et des témoins sans perte.

## Annexe – Enregistrements publics

Le [catalogue des 144 sources publiques](../research/transcoding/comparison/sources.tsv) donne le titre, l’artiste, la fréquence et la fiche de chaque enregistrement. Les huit titres suivants ont servi aux deux chronométrages.

- [WinAAA · winaaa bgm alluring v1](https://archive.org/details/winaaa-bgm-cc0)
- [Sheila Firestone · Psalm 117](https://archive.org/details/sheilafirestone_psalm-117)
- [Various Artists · Albumleaf in E major](https://archive.org/details/musopen-chopin-complete-works-flac)
- [DJ Saint-Hubert · DJ Saint-Hubert - budgetlord 1 - 03 unecessacid (bonus)](https://archive.org/details/dj-saint-hubert-budgetlord-1_202605)
- [Erec Stebbins · 03TopsyAndTurvy](https://archive.org/details/still-life-with-typhoon-album)
- [JP Nyman · bug beat and small potatoes](https://archive.org/details/bug-beat-and-small-potatoes)
- [Keith and Elena Johnson · Singing Bowl Meditation in E CC0](https://archive.org/details/singing-bowl-meditation-in-e-cc0)
- [Pablo Perez · Sun Juice 1.2](https://archive.org/details/freemusictracks004)
