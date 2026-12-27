# Mesure de la coupure spectrale

Le cutoff décrit la plus haute fréquence portant encore une énergie appréciable dans le spectre moyen. Une valeur basse peut venir de la musique, d’archives ou d’un choix de filtrage ; une valeur haute peut venir du bruit. Ce n’est pas, isolément, un verdict d’authenticité.

## Calcul

L’analyse applique une FFT de 8192 points avec fenêtre de Hann à chaque canal séparément. Elle calcule ensuite la puissance moyenne de chaque case sur tous les canaux et toutes les fenêtres complètes, puis convertit le résultat en décibels par rapport à la case la plus forte. Inverser la polarité d’un canal conserve sa puissance. Même des aigus qui disparaîtraient dans un mélange mono contribuent ainsi à la coupure. À 44,1 kHz, l’espacement nominal des cases est d’environ 5,4 Hz.

Une moyenne mobile inclut jusqu’à cinq cases voisines de chaque côté pour réduire l’effet des valeurs isolées. La coupure est la case lissée la plus haute dépassant −90 dB par rapport à la crête spectrale. Environ 3 kHz de part et d’autre servent aux mesures complémentaires :

| Valeur | Signification                                                               |
| ------ | --------------------------------------------------------------------------- |
| Cutoff | Fréquence la plus haute dépassant le plancher                               |
| Cliff  | Niveau moyen sous la coupure moins celui au-dessus ; positif pour une chute |
| Above  | Niveau moyen au-dessus, relatif à la crête spectrale                        |

La mesure utilise les fenêtres complètes. Si la piste est plus courte qu’une fenêtre ou si la puissance spectrale de toutes les fenêtres complètes est nulle, le moteur applique une fenêtre de Hann à la fin disponible avant de compléter par des zéros jusqu’à 8192 échantillons. La durée observée limite la précision en fréquence. Dès que les fenêtres complètes contiennent de l’énergie, la dernière fraction de fenêtre reste exclue de la moyenne.

Si toute l’énergie provient d’impulsions au premier échantillon de fenêtres complètes, le fenêtrage de Hann les efface. Dans ce cas, le moteur utilise leur réponse en fréquence plate.

Prenons un sinus de 1,5 kHz sur 4 096 échantillons à 96 kHz. Avec ou sans 8 192 échantillons nuls au début, la coupure se situe vers 1,57 kHz et le rolloff à 85 % vers 1,51 kHz. Le fenêtrage et le lissage répartissent une partie de l’énergie autour de la fréquence du sinus.

**Source Nyquist** dans l’inspecteur donne la moitié de la fréquence d’échantillonnage de la source. Pour le DSD, cette valeur correspond à son horloge. La coupure et son pourcentage de Nyquist sont calculés sur le spectre PCM décodé.

En l’absence d’énergie spectrale mesurée, notamment sur une piste silencieuse, la coupure et le rolloff sont indisponibles. Un rolloff mesuré à 0 Hz peut indiquer une énergie à fréquence nulle.

## Rolloff spectral (85 %)

Le rolloff est la première case de la FFT où la puissance cumulée depuis 0 Hz atteint 85 % du total. Il utilise les mêmes puissances par canal et par fenêtre que le calcul de la coupure, avant lissage et conversion en décibels. La puissance des cases intermédiaires est doublée pour compter les fréquences négatives correspondantes. Les cases 0 Hz et Nyquist comptent une seule fois. Une bande d’aigus peu énergétique peut repousser la coupure bien au-delà du rolloff.

La valeur affichée dans la vue avancée décrit la piste et reste fixe pendant le zoom ou le déplacement. Le champ reste vide pour un spectre silencieux ou indisponible. Le CSV et le JSON enregistrent `spectral_rolloff_85_hz` en hertz. La page de chaque piste dans le PDF affiche **Spectral rolloff (85%)** en kHz. Relancez **Spectral cutoff** sur les fichiers d’un ancien rapport pour obtenir cette valeur.

## Interprétation et limites

La mesure décrit une réponse moyenne et oriente l’inspection du spectrogramme. Elle reste distincte du [transcodage](transcoding.md), fondé sur les grilles de codecs, et de l’[upsampling](upsampling.md), fondé sur la stabilité de la coupure et la puissance résiduelle mesurées par canal.

Une coupure près de Nyquist indique seulement des cases au-dessus du plancher. Une coupure basse indique leur absence dans le spectre moyen. Ni l’une ni l’autre ne prouve la façon dont le son a été enregistré ou encodé.

Le seuil relatif permet à un faible bruit aigu de prolonger la coupure. Un enregistrement natif sombre peut au contraire la réduire. Le spectre moyen ne localise pas les changements de fréquence dans le temps. La coupure peut dépasser la fréquence d’un son pur en raison de l’étalement de son énergie sur les cases voisines.

## Estimation du bitrate

**Bitrate** et **Est. bitrate** sont masqués par défaut. Activez les deux colonnes depuis le menu des en-têtes. FlacCompagnon mémorise leur visibilité entre les lancements. Dans **Full analysis results → Source & integrity**, **Est. bitrate** figure juste sous **Bitrate**.

Le débit estimé repose sur la comparaison de la coupure spectrale avec des encodages de référence. Un encodeur avec perte supprime les aigus au-dessus d’une limite qui dépend de son débit, et un réenregistrement à un débit supérieur ne les rétablit pas : un MP3 à 320 kbps tiré d’un 128 kbps s’arrête toujours là où s’arrêtait le 128.

| Est. bitrate               | Signification                                                                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identique à Bitrate        | Rien n’indique un débit inférieur. Le nombre est répété, pas mesuré séparément                                                                              |
| Inférieur, avec ⚠          | Le fichier a probablement été créé à partir d’un encodage de moindre qualité                                                                                |
| Inférieur, sans ⚠          | Fichier sans perte à la coupure nette qu’aucune trace de codec ne confirme ; un filtre de l’enregistrement peut produire le même effet                      |
| Identique à Bitrate, grisé | Non testé : Opus (même bande dès 64 kbps environ), codecs sans référence, fichiers mono ou multicanaux, DSD, ou rapport enregistré par une ancienne version |

Survolez la cellule pour connaître la coupure et la raison.

Le PDF indique **Not checked** dans **Bandwidth for bitrate** quand le spectre ne fournit pas de mesure de bande passante exploitable ou que la comparaison avec le débit du codec avec perte est indisponible. Il indique **Normal** lorsque la mesure est cohérente avec le débit d’une piste MP3, AAC ou Vorbis compatible.

**Bitrate** compte les paquets audio, pas le fichier : une pochette de 1 Mo ajouterait environ 40 kbps à une piste de trois minutes et demie. Pour FLAC, les blocs de métadonnées sont exclus. APE, WavPack, Musepack et DSD utilisent la taille du fichier × 8 ÷ la durée.

Une coupure basse ne suffit pas : un enregistrement sombre en a une aussi. Le calcul compare le niveau moyen de part et d’autre de la coupure, entre 2 % et 6 % de distance. Les encodages de référence chutent de 42 à 102 dB, contre environ 6 dB pour une pente de 48 dB par octave. Sous 20 dB, la coupure est ignorée.

L’estimation est le débit le plus élevé dont la coupure de référence dépasse d’au plus 300 Hz la coupure mesurée. Pour MP3, AAC et Vorbis en stéréo à 44,1 ou 48 kHz, elle remplace le débit seulement s’il vaut au moins 1,2 fois cette borne ; l’analyse signale alors aussi une bande passante inhabituellement étroite. Un fichier sans perte est comparé aux références MP3 et AAC réunies. Si la recherche de transcodage a trouvé une trace de codec, l’estimation porte ⚠ et ne dépasse pas 320 kbps. Sans cette trace, seules les coupures typiques de 256 kbps ou moins abaissent le nombre, car des convertisseurs et des filtres de mastering coupent aussi à 20 kHz.

Les références ont été mesurées par FlacCompagnon sur le corpus synthétique de `tools/test-corpus/make.sh` (voir le tableau de la [version anglaise](../spectral-cutoff.md#comparison-with-reference-encodes)). Une source qui a gardé toute la bande ne laisse aucune coupure : un fichier Opus réenregistré en MP3 à 320 kbps affiche 320. Les encodeurs Fraunhofer, les anciens préréglages LAME et les services de streaming n’ont pas été mesurés. Un nombre inférieur est une raison d’écouter, jamais une preuve.

## Vérification et exemple visuel

Les tests comparent des canaux identiques puis inversés, des aigus en opposition sur une basse commune et un troisième canal plus faible.

```sh
cargo test -p flaccompagnon-core analysis::spectrum
cargo test -p flaccompagnon-core analysis::bitrate_estimate
cargo test -p flaccompagnon-core analysis::analyzer
ffmpeg -n -f lavfi -i 'anoisesrc=color=white:amplitude=0.2:sample_rate=48000:duration=10:seed=42' -c:a pcm_s24le broadband-fixture.wav
ffmpeg -n -i broadband-fixture.wav -af 'lowpass=f=8000' -c:a pcm_s24le lowpass-fixture.wav
```

Comparez les spectres et spectrogrammes : le second doit atténuer les aigus. Ce passe-bas a une pente progressive, pas une coupure idéale ; il ne faut pas exiger un cutoff exactement à 8 kHz. Un sinus seul à 1 kHz ne constitue pas un témoin large bande adapté à cette comparaison.
