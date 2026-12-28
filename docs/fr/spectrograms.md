# Spectrogrammes PNG natifs

**Spectrograms → Generate Spectrograms** crée un PNG par piste dans l’ordre du tableau, dans
un dossier `spectrograms/` à côté des fichiers audio. Les pistes de même nom de
base dans un dossier reçoivent des PNG distincts, y compris lorsque la casse ou
l’encodage d’un accent diffère. Les noms restent les mêmes lorsque seules certaines
pistes du dossier figurent dans la liste. Les noms de PNG très longs sont
raccourcis pour laisser la place à l’extension et au numéro ajouté en cas de
doublon. Les sources restent en lecture seule.
Le lecteur identifie le format audio d’après le contenu du fichier, même si son
extension diffère. Un rendu réussi remplace l’image précédente de façon atomique.
Une erreur ou une annulation la préserve. Si le fichier audio change avant l’écriture du PNG, l’image précédente est conservée.

Si le rendu échoue pour une piste, l’aperçu l’indique. **Spectrogram results** indique le chemin de cette piste
et la cause de l’échec, ainsi que les dossiers où des PNG ont été créés.

Le calcul, la composition, les textes et l’encodage PNG sont entièrement écrits
en Rust. Aucun processus Python ni moteur graphique externe n’intervient.
Les profils PCM admis, DSF/DFF DSD64/128/256/512 et DST64/128/256 utilisent le lecteur natif partagé. Les images SACD ISO à secteurs logiques de 2 048 octets sont décodées en DSD brut ou DST. FFmpeg reste optionnel pour les seuls anciens profils DSD non compressés hors admission native ; il ne réalise ni extraction ni rendu d’image.

Une ISO sélectionnée dans l’application représente son programme préféré complet, stéréo lorsqu’il existe. Les API partagées de spectrogrammes et d’enveloppes acceptent aussi une piste SACD explicite et revalident ses limites dans la TOC. Secteurs chiffrés, disques physiques et autres géométries restent hors périmètre.

## Ligne de commande

La [CLI](cli.md) permet de produire les mêmes PNG avec la palette bleue et la taille standard dans un script. La première commande enregistre une image et un rapport. La seconde place un PNG par piste dans le sous-dossier `spectrograms/` voisin pour que l’aperçu de l’application puisse le retrouver.

```sh
flaccompagnon titre.flac --png titre.png --json titre.json
flaccompagnon "Musique/Album" --spectrograms
```

La CLI exige `--force` pour remplacer des PNG existants. Si vous demandez uniquement les images, elle ignore les contrôles d’analyse.

## Un seul fichier sans analyse

Déposez un fichier audio sur **Preview one file** à l’accueil ou cliquez sur le bloc pour le choisir. **Spectrograms → Open File Spectrogram…** reste accessible depuis le tableau de résultats. L’aperçu affiche le spectrogramme complet d’un seul fichier en mode Fast, dessiné pendant le décodage, quel que soit le réglage de qualité de l’inspecteur. L’aperçu ne lance aucune analyse et n’écrit rien. Il vérifie le fichier avant d’afficher un canal déjà calculé. Si vous revenez à un canal dont le calcul est encore en cours, son tracé progressif reprend à l’écran. Recliquez sur le canal sélectionné pour relancer un calcul qui a échoué. Une échelle en kHz figure à droite, et des repères pointillés facultatifs à 16, 20 et 22 kHz marquent le filtre passe-bas habituel du MP3/AAC vers 128 kbps, du MP3 vers 256–320 kbps, et la bande complète du CD. Cet aperçu utilise toujours le signal audio, même si des vues enregistrées existent. Le tableau privilégie les PNG déjà présents. Pendant un export par lot, le spectrogramme du fichier en cours se dessine au-dessus du tableau. Le spectrogramme est validé si le fichier correspond toujours après les dernières fenêtres FFT. Seules les images terminées sont enregistrées. Voir le [guide d’utilisation](user-guide.md#analyser-des-fichiers-par-glisser-deposer).

## Consulter les images enregistrées

Quand vous sélectionnez un résultat, l’aperçu peut réutiliser un PNG portant le
nom attribué à la piste dans `spectrograms/` ou dans l’ancien dossier `spectres/`. L’aperçu tient compte du numéro ajouté par l’export quand plusieurs pistes portent le même nom de base. Si plusieurs variantes correspondent, il privilégie le nom exact de l’export lorsque son en-tête PNG est valide. Une image dont l’en-tête est invalide laisse place à l’aperçu calculé, même si elle est annotée.
Cliquez sur **Compute spectrogram** en haut à droite de cette image pour calculer l’aperçu à partir de l’audio.
Dans **Full analysis → Advanced → Saved images**, cliquez sur une miniature
pour agrandir un spectre ou une forme d’onde, y compris les versions avec notes. L’inspecteur s’ouvre sur le spectrogramme interactif. Il vérifie le fichier avant de réutiliser un aperçu décodé ou un spectrogramme déjà calculé pendant la session. Si plusieurs images sont disponibles, la visionneuse indique la position et le total. Les boutons latéraux et les touches fléchées permettent de passer d’une image à l’autre. **Save view** vérifie que le fichier correspond toujours à la vue, puis enregistre le spectrogramme et la forme d’onde du même passage dans un seul PNG. L’image apparaît dans la galerie une fois l’enregistrement terminé.

Passez à **Waveform** pour lire la crête échantillon, le niveau RMS et le facteur de crête du passage affiché. Chaque échantillon a le même poids, quelle que soit la résolution du graphique. Les [niveaux de la piste entière](dynamic-range.md) dans le rapport restent fixes quand vous zoomez ou sélectionnez un canal.

## Taille et couleur

Le menu **Spectrograms** propose deux sous-menus, **Size** et **Color** :

- **Standard (1200 × 627)** est le format par défaut. La hauteur est l’arrondi
  de 1200 × 470 / 900.
- **Large (1800 × 940)** conserve la surface détaillée existante.
- **Blue** reprend la couleur d’accent de FlacCompagnon par défaut.
  **Green**, **Amber** et **Violet** proposent d’autres dégradés monochromes,
  avec la même échelle de niveaux.

Ces choix sont mémorisés. Le menu change la préférence ; les images sont écrites
uniquement après avoir choisi **Spectrograms → Generate Spectrograms**. Une ancienne préférence
`half` sélectionne désormais Standard ; `full` conserve Large.

Ces dimensions concernent la zone spectrale. Avec le cadre par défaut, le PNG
complet mesure 1448 × 903 ou 2048 × 1216. Sa compression est sans perte.

## Lire l’image

Le temps est horizontal, les fréquences verticales jusqu’à la limite de Nyquist
du signal décodé. La légende à droite représente −120…0 dBFS/bin du sombre au
clair. La couleur décrit un niveau, pas une catégorie de détection ni un canal.
Un gain automatique par morceau ne vient pas déplacer cette correspondance.

La signature de l’application apparaît en haut à droite, le titre et l’artiste
en bas à gauche, les caractéristiques réelles en bas à droite : fréquence
décodée, profondeur disponible et Mono/Stereo/nombre de canaux. Un titre absent
est remplacé par le nom du fichier. Une profondeur inconnue reste inconnue.
Le DSD est explicitement présenté comme une vue de son décodage PCM.

Chaque canal est transformé avant de combiner les puissances ; le contenu en
opposition de phase reste ainsi visible. Le réglage par défaut emploie une FFT
avec fenêtre de Hann et 87,5 % de recouvrement. Les pixels retiennent les crêtes,
y compris les événements brefs. Le pied de page et les métadonnées du PNG
conservent les réglages. Le [contrat du crate](https://github.com/craft-and-code/FlacCompagnon/tree/main/spectrogram#readme) détaille
la normalisation et les limites de résolution temporelle et fréquentielle.

Une limite spectrale peut venir d’un filtre, de l’enregistrement ou d’un encodeur.
Elle ne prouve pas, isolément, une origine avec perte. Le moteur accepte des
repères mesurés de coupure ou de temps ; l’application n’affiche pas de ligne de
coupure supposée automatiquement.

Sur le spectrogramme interactif de la vue **Advanced**, **Lines** affiche ou
masque les repères fixes de 16, 20 et 22 kHz compris dans la plage visible. Ils
aident à lire le graphique et ne figurent pas dans les PNG enregistrés.

Dans **Advanced → Settings**, **FFT size** va de **256** à **16384** échantillons par puissances de deux. À 44,1 kHz, **256** couvre environ 5,8 ms avec un espacement de 172 Hz entre les cases du spectre. **512** couvre environ 11,6 ms avec un espacement de 86 Hz. Une fenêtre courte situe mieux les attaques rapides. Une fenêtre longue sépare mieux les fréquences proches.

Dans **Overview**, les poignées de chaque côté du cadre règlent la plage temporelle du spectrogramme ou de la forme d’onde. Chaque poignée déplace un seul bord. Glissez le milieu du cadre pour déplacer le même intervalle le long de la piste.

Le temps affiché entre le curseur de lecture et **Loop** indique la fin du passage visible.

## Réutilisation et vérification

`flaccompagnon-spectrogram` ne dépend ni de Tauri, ni d’une application, ni d’un
décodeur et n’accède pas au système de fichiers. Le module
`flaccompagnon-core::spectrogram` réexporte son API et fournit l’adaptateur de
lecture audio. Aède utilise ce même crate issu du même tag via sa dépendance au
cœur d’analyse. L’application appelante choisit signature, textes, couleurs,
dimensions et annotations.

Le service Rust de l’application peut aussi être exercé directement :

```sh
cargo run -p flaccompagnon-services --example spectrogram -- input.flac output.png green
cargo run -p flaccompagnon-services --example spectrogram -- input.flac output.png blue 1800 940
```

Pour du DSD, cet exemple demande aussi `FLACCOMPAGNON_FFMPEG` avec le chemin du
décodeur. L’application le recherche automatiquement pour le DSD uniquement.

```sh
cargo test -p flaccompagnon-spectrogram
cargo test -p flaccompagnon-core spectrogram
cargo test -p flaccompagnon --lib spectrogram
cargo test -p flaccompagnon-cli --test spectrograms
```
