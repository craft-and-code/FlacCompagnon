# Détection d’un transcodage avec perte

`Transcoded` recherche une grille de quantification laissée dans le PCM après décodage d’une source AAC ou MP3 puis stockage sans perte. Le test ne prend pas un spectre sombre ou une coupure nette pour un verdict : ces formes existent aussi dans des enregistrements légitimes.

## Fichiers déjà encodés avec pertes

FlacCompagnon reconnaît le codec décodé. Le badge **Lossy** indique le type de format et la recherche de transcodage est ignorée pour ces pistes. La coupure, la sonie, l’écrêtage et les autres mesures du signal restent disponibles.

**Bandwidth hint** signale une chute marquée vers 17 kHz ou en dessous pour un MP3 ou AAC stéréo à 44,1 ou 48 kHz, avec au moins deux secondes de son et un débit audio moyen d’au moins 256 kbit/s. Le calcul du débit se fait sur les paquets audio, indépendamment de la pochette, des tags et de la taille du conteneur. Ces seuils servent à décider quand afficher l’indice.

L’infobulle indique le débit audio et la coupure effective. Cet indice cherche une chute marquée dans la partie principale du spectre, avec un seuil à −55 dB sous son maximum. La colonne de coupure utilise un seuil plus bas et peut inclure des résidus de faible niveau. Le contenu de l’enregistrement, les réglages de l’encodeur et un filtrage volontaire peuvent tous limiter la bande passante. L’indice invite à examiner la piste ou à l’écouter. Cliquez sur **lossy** ou **bandwidth hints** au-dessus du tableau pour le filtrer, ou saisissez ces termes dans le champ de recherche. Si un rapport enregistré est antérieur à cet indice, ajoutez à nouveau ses fichiers audio pour l’évaluer. La CLI actualise les mêmes pistes lorsque le scan demande une analyse spectrale.

## Principe

Un codec à transformée quantifie ses coefficients. Recalculer la transformée avec l’alignement de l’encodeur peut montrer que les valeurs restent anormalement proches des pas autorisés. Le détecteur évalue statistiquement cette proximité dans des fenêtres énergétiques sélectionnées. Son score est un indice pour le modèle testé, pas une probabilité que le fichier soit lossy ni une preuve d’origine.

L’AAC utilise des fenêtres longues de 2048 échantillons et courtes de 256. La recherche examine quatre formes de fenêtre et les 1024 alignements possibles ; un seul échantillon de décalage peut effacer l’effet. Elle est répétée pour les deux familles de fenêtres AAC, sinus et Kaiser-Bessel (KBD) : l’encodeur en choisit une et la grille n’apparaît qu’à travers la même. L’encodeur d’Apple utilise surtout le sinus, celui de FFmpeg la KBD. Le MP3 demande une chaîne hybride : banque polyphasée de 512 coefficients, 32 sous-bandes, MDCT à 18 points et réduction de repliement spectral. Les 576 alignements d’un granule sont examinés.

Les canaux stéréo sont étudiés en gauche/droite et en Mid/Side pour ne pas masquer la signature d’un codage joint stereo. Les fenêtres et bandes proviennent des standards des codecs ; la recherche porte sur les échantillons décodés fournis par FlacCompagnon.

### Juger le score par son contraste

Un score élevé ne suffit pas. Un son tonal, sombre ou très faible contient des bandes occupées par un seul partiel, ou seulement par du bruit, qui s’arrondissent bien à **tous** les alignements. La grille d’un codec n’existe qu’à **un** alignement, celui des trames de l’encodeur, et disparaît un ou deux échantillons plus loin.

Le verdict repose donc sur le **contraste** : l’écart entre le score du meilleur alignement et la médiane des autres, divisé par leur écart type. Chaque fichier fournit ainsi sa propre référence, au lieu d’un seuil de score commun à une nappe de synthétiseur et à une boucle de batterie. Un contraste d’au moins 8 crée l’alerte. Les échantillons voisins du meilleur alignement sont exclus de la référence, et la dispersion ne descend jamais sous celle que le hasard produirait seul.

## Résultat et domaine d’application

Le détail inclut le score même en l’absence de verdict, afin de distinguer une recherche terminée sans signature significative d’une recherche inachevée. Le verdict s’applique aux fréquences tabulées prises en charge, actuellement 32, 44,1 et 48 kHz. Aux autres taux, notamment au-dessus de 48 kHz, la recherche peut être indisponible : cela ne signifie pas que la source est sans perte.

Le résumé devient `Flagged` si ce test ou l’une des deux autres détections d’authenticité est positif. `Clean` signifie qu’aucun détecteur terminé n’a levé d’alerte, sans certifier l’histoire du fichier.

## Limites et calibration

Le modèle suppose qu’un signal non compressé se concentre moins fortement sur la grille du codec qu’un transcodage correspondant. Sons tonals, très faibles, traités ou inhabituels peuvent contredire cette hypothèse ; le contraste sert à ne pas les signaler. Gain, mélange, rééchantillonnage et réencodage peuvent affaiblir ou effacer la signature. Un codec ou réglage non couvert peut être manqué.

Le seuil de contraste a été réglé en décembre 2026 sur 12 nappes de synthétiseur sans perte (16 bits, 44,1 kHz, une par tonalité), des signaux synthétiques et des versions avec perte de six de ces nappes, produites avec LAME, l’AAC de FFmpeg et celui d’Apple. « Avant » désigne l’ancienne règle : un seuil de score fixe, des fenêtres sinus seules et une recherche MP3 plus réduite.

| Ensemble                                                          | Fichiers | Signalés avant | Signalés maintenant | Contraste actuel              |
| ----------------------------------------------------------------- | -------: | -------------: | ------------------: | ----------------------------- |
| Sans perte : extraits d’une minute des nappes                     |      108 |             42 |                   0 | jusqu’à 5,8                   |
| Sans perte : sons purs, accords, dents de scie, bruit, impulsions |       40 |             27 |                   0 | jusqu’à 6,6                   |
| MP3 128, 192, 256 et V0, décodés                                  |       24 |             22 |                  24 | 19 à 76                       |
| MP3 320, décodés                                                  |        6 |              2 |                   5 | 9 à 19, un à 6,2              |
| AAC FFmpeg 128 à 320, décodés                                     |       24 |             15 |                  24 | 14 à 218                      |
| AAC Apple 128 à 320, décodés                                      |       18 |             18 |                  16 | 8 à 267, deux en dessous de 8 |

Les trois fichiers avec perte qui ne sont plus signalés viennent de nappes dont l’original sans perte était lui aussi signalé par l’ancienne règle. Ces nappes ont peu de contenu au-dessus de 8 à 10 kHz, ce qui en fait un cas difficile. La calibration reste préliminaire : l’ensemble ne contient pas de sélection large de musique du commerce.

Les motifs d’indisponibilité et le domaine d’application doivent accompagner le score. Ne le convertissez pas en pourcentage de probabilité et ne l’utilisez pas seul pour affirmer une provenance.

## Vérification et exemple

```sh
cargo test -p flaccompagnon-core transcode
cargo test -p flaccompagnon-core analysis::detections
ffmpeg -n -f lavfi -i 'aevalsrc=0.2*sin(2*PI*997*t)+0.1*sin(2*PI*3401*t):s=48000:d=60' -c:a pcm_s24le source.wav
ffmpeg -n -i source.wav -c:a aac -b:a 128k encoded.m4a
ffmpeg -n -i encoded.m4a -c:a flac aac-roundtrip.flac
```

Les tests du core vérifient transformées, grilles, seuils, alignements et classification complète. Le parcours manuel WAV → AAC → FLAC vérifie l’utilisation ; son résultat peut varier avec l’encodeur installé et le signal. Une validation représentative demande aussi de la musique connue et des témoins sans perte.
