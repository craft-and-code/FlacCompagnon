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

Si la piste est plus courte qu’une fenêtre, le calcul complète chaque canal par des zéros. La précision fréquentielle reste limitée par la durée réellement observée.

**Source Nyquist** dans l’inspecteur donne la moitié de la fréquence d’échantillonnage de la source. Pour le DSD, cette valeur correspond à son horloge. La coupure et son pourcentage de Nyquist sont calculés sur le spectre PCM décodé.

## Rolloff spectral (85 %)

Le rolloff est la première case de la FFT où la puissance cumulée depuis 0 Hz atteint 85 % du total. Il utilise les mêmes puissances par canal et par fenêtre que le calcul de la coupure, avant lissage et conversion en décibels. La puissance des cases intermédiaires est doublée pour compter les fréquences négatives correspondantes. Les cases 0 Hz et Nyquist comptent une seule fois. Une bande d’aigus peu énergétique peut repousser la coupure bien au-delà du rolloff.

La valeur affichée dans la vue avancée décrit la piste et reste fixe pendant le zoom ou le déplacement. Le champ reste vide pour un spectre silencieux ou indisponible. Le CSV et le JSON enregistrent `spectral_rolloff_85_hz` en hertz. La page de chaque piste dans le PDF affiche **Spectral rolloff (85%)** en kHz. Relancez **Spectral cutoff** sur les fichiers d’un ancien rapport pour obtenir cette valeur.

## Interprétation et limites

La mesure décrit une réponse moyenne et oriente l’inspection du spectrogramme. Elle reste distincte du [transcodage](transcoding.md), fondé sur les grilles de codecs, et de l’[upsampling](upsampling.md), fondé sur la stabilité de la coupure et la puissance résiduelle mesurées par canal.

Une coupure près de Nyquist indique seulement des cases au-dessus du plancher. Une coupure basse indique leur absence dans le spectre moyen. Ni l’une ni l’autre ne prouve la façon dont le son a été enregistré ou encodé.

Le seuil relatif permet à un faible bruit aigu de prolonger la coupure. Un enregistrement natif sombre peut au contraire la réduire. Le spectre moyen ne localise pas les changements de fréquence dans le temps. La coupure peut dépasser la fréquence d’un son pur en raison de l’étalement de son énergie sur les cases voisines.

## Vérification et exemple visuel

Les tests comparent des canaux identiques puis inversés, des aigus en opposition sur une basse commune et un troisième canal plus faible.

```sh
cargo test -p flaccompagnon-core analysis::spectrum
cargo test -p flaccompagnon-core analysis::analyzer
ffmpeg -n -f lavfi -i 'anoisesrc=color=white:amplitude=0.2:sample_rate=48000:duration=10:seed=42' -c:a pcm_s24le broadband-fixture.wav
ffmpeg -n -i broadband-fixture.wav -af 'lowpass=f=8000' -c:a pcm_s24le lowpass-fixture.wav
```

Comparez les spectres et spectrogrammes : le second doit atténuer les aigus. Ce passe-bas a une pente progressive, pas une coupure idéale ; il ne faut pas exiger un cutoff exactement à 8 kHz. Un sinus seul à 1 kHz ne constitue pas un témoin large bande adapté à cette comparaison.
