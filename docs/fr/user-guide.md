# Guide de l’utilisateur

FlacCompagnon rassemble l’analyse d’une bibliothèque, la lecture, les tags et la conversion au même endroit. Ce guide suit un usage simple : déposer des morceaux, parcourir les résultats, puis intervenir uniquement là où vous le souhaitez.

## Premier lancement sur macOS

Ouvrez le DMG et glissez **FlacCompagnon.app** dans **Applications**. Si macOS indique qu’il ne peut pas vérifier l’app au premier lancement, fermez l’alerte et ouvrez **Réglages Système → Confidentialité et sécurité**. Dans **Sécurité**, choisissez **Ouvrir quand même** si macOS propose ce bouton. [Instructions d’Apple](https://support.apple.com/fr-fr/102445)

## Avant de commencer

Vous pouvez déposer un fichier audio ou un dossier entier. Les sous-dossiers sont parcourus et les fichiers déjà présents dans la liste ne sont pas ajoutés une seconde fois.

L’analyse ne modifie jamais vos fichiers. Les écritures sur le disque demandent une action claire de votre part : enregistrer des tags ou une image, renommer ou renuméroter une piste, convertir, générer des spectrogrammes ou enregistrer un rapport.

Les fichiers **APE** (`.ape`) et **WavPack sans perte** (`.wv`) à échantillons entiers bénéficient des mêmes contrôles que le FLAC pour **Real bits**, **Upscaled**, **Upsampled** et **Transcoded**. La détection du suréchantillonnage s’applique au-delà de 48 kHz. La recherche de signatures MP3 et AAC s’applique à 32, 44,1 et 48 kHz si la piste est assez longue. À 96 kHz, la profondeur effective et le suréchantillonnage restent donc analysés.

Pour l’APE ou le WavPack en virgule flottante, le WavPack hybride et Musepack (`.mpc`, `.mp+`, `.mpp`), vous pouvez examiner le signal décodé et le spectrogramme. Ces profils ne fournissent pas les échantillons entiers d’origine nécessaires à la mesure de profondeur et au verdict complet d’authenticité. La colonne **Checks** et la vue avancée expliquent pourquoi ces contrôles sont indisponibles pour le profil décodé. FlacCompagnon lit le `.wv` seul. Les empreintes MD5 et CRC32 du fichier portent sur les octets enregistrés. La vérification du MD5 audio FLAC reste propre au FLAC.

**Lecture et analyse AAC.** Pour certains fichiers AAC dans un conteneur M4A, les informations temporelles ne permettent pas au décodeur de déterminer précisément les échantillons à conserver. Cela concerne notamment certains exports de FFmpeg et des encodeurs Apple. En cas d’erreur de décodage, le signal reste sans analyse. La recherche **Transcoded** dans les fichiers sans perte examine les traces AAC ou MP3 dans le son déjà décodé. Elle fonctionne indépendamment de la lecture directe des M4A.

## Analyser des fichiers par glisser-déposer

1. Ouvrez FlacCompagnon.
2. Glissez un dossier ou des fichiers audio sur la grande zone centrale, ou cliquez dessus pour ouvrir le sélecteur natif.
3. Les pistes et leurs résultats, dont les LUFS intégrés par piste, apparaissent à la fin de l’analyse. En cas d’échec de l’import, le motif s’affiche et les résultats précédents restent dans la liste. L’application vous indique aussi si le dossier ne contient aucun fichier audio pris en charge.

Pendant l’analyse, la fenêtre montre ce qui se passe au lieu d’une simple barre : le dossier, le temps restant et l’heure de fin prévue (estimés à partir des données déjà lues, après une dizaine de secondes), les fichiers terminés, la vitesse, le temps écoulé et la durée audio déjà vérifiée. **Stages** indique le parcours des dossiers, les fichiers inchangés repris des résultats précédents, puis chaque fichier en cours avec son étape : lecture et empreintes, ouverture, décodage et mesures, ou recherche de transcodage. **To review** affiche les observations des derniers fichiers terminés. **Incomplete checks** compte les fichiers par contrôle resté sans résultat. **Live log** contient une ligne par fichier terminé avec son format, sa durée de traitement et ses observations ; **Copy log** copie tout le journal. Le tableau habituel remplace cet écran à la fin de l’analyse.

Le bouton **Add titles…** ouvre le même sélecteur. Sur macOS, vous pouvez sélectionner plusieurs fichiers et dossiers ensemble. Sur Windows et Linux, le sélecteur ouvre les fichiers et **File → Analyze Folders…** permet de choisir des dossiers. Le glisser-déposer fonctionne sur les trois plateformes.

Pour voir le spectrogramme d’un seul fichier sans l’analyser, déposez un fichier audio sur **Preview one file** à l’accueil ou cliquez sur le bloc pour le choisir. **Spectrograms → Open File Spectrogram…** reste accessible lorsque le tableau contient des résultats. Après avoir choisi un fichier, son spectrogramme complet s’affiche en mode Fast pendant le décodage. Aucun contrôle n’est exécuté, il n’y a pas de verdict et le fichier n’est pas ajouté à la liste. Basculez entre les canaux **Mix**, **L** et **R** et une échelle de fréquences **Linear** ou **Log**. Une échelle en kHz longe le bord droit, et des lignes pointillées (**Lines**) à 16, 20 et 22 kHz marquent les coupures habituelles d’un encodeur avec pertes (MP3 ou AAC vers 128 kbps, MP3 vers 256–320 kbps, et la bande complète du CD) ; ce sont des repères, pas un verdict, et le bouton **Lines** les masque. **Open another file…** le remplace ; **Analyze this file** ferme la fenêtre et analyse le fichier avec les contrôles choisis dans Settings. Ce bouton est disponible depuis l’accueil ou les résultats d’analyse.

Cliquez sur **Cancel** pour interrompre une analyse, y compris pendant le parcours des dossiers. Les résultats déjà terminés sont conservés. Ajoutez de nouveau le même dossier pour analyser les pistes restantes, nouvelles ou modifiées. FlacCompagnon réutilise un résultat si la taille du fichier et son horodatage complet correspondent. Un ancien rapport qui ne conserve que les secondes reste lisible et ses pistes sont réanalysées à leur ajout. Pour forcer une nouvelle analyse, retirez d’abord la ligne de la piste. Si un fichier change pendant son analyse, la ligne signale la modification. Ajoutez de nouveau le fichier une fois la modification terminée.

Chaque ligne représente une piste. Les colonnes visibles décrivent par exemple le format, la fréquence d’échantillonnage, le nombre de bits, une éventuelle détection et les mesures de niveau. Un résultat attire votre attention sur une caractéristique mesurée ; il ne remplace pas l’écoute. **Folder** et **Path** indiquent où se trouve chaque piste, ce qui aide quand la liste réunit plusieurs dossiers ; survolez-les pour voir le dossier complet. Pour déplacer une colonne, maintenez son en-tête un instant puis faites-la glisser ; un clic droit sur les en-têtes affiche ou masque les colonnes.

Faites glisser une ligne par sa poignée (les points au début de la ligne) pour changer l’ordre de la liste. Continuez au-delà du bord de la fenêtre pour confier les fichiers à une autre application : déposez-les sur une fenêtre du Finder, un éditeur de tags ou toute application qui accepte des fichiers. La copie vers une autre application fonctionne aussi avec un tri par colonne. Si la ligne fait partie d’une sélection, toute la sélection part. Changer de fenêtre avant de relâcher la ligne annule le glissement. Les fichiers sont toujours copiés, jamais déplacés, et ceux absents du disque sont ignorés.

Les nouvelles listes sont regroupées par dossier d’album, avec une icône d’empilement à côté de **File**. Cliquez sur **File** pour parcourir les trois tris dans cet ordre : noms de fichier de A à Z, noms de Z à A, puis par album. Les sous-dossiers numérotés comme `CD 1` et `Disc 2` restent dans le même album, dans l’ordre des disques. Pour retrouver l’ordre manuel, faites un clic droit sur un en-tête puis choisissez **Manual order**. Les rapports rouverts conservent leur ordre enregistré.

**Upscaled** peut aussi apparaître sur un export 24 bits auquel on a ajouté un bruit de quantification (dither). **≈16-bit** dans **Real bits** indique que les valeurs restent proches d’une grille 16 bits, même si les 24 bits sont utilisés. Conservez l’original. Un signal très faible peut ressembler au bruit d’export et cette estimation ne garantit pas qu’une réduction de profondeur serait sans perte.

**Digital silence** apparaît quand tous les échantillons de tous les canaux valent zéro sur la totalité de la piste. **Bits** conserve la profondeur déclarée et **Real bits** affiche un tiret. Cliquez sur ce badge pour filtrer les pistes silencieuses. Une introduction silencieuse ou un seul canal muet laisse le reste du signal déterminer la [profondeur effective](upscaling.md). En cas de silence numérique intégral, le moteur ignore la recherche AAC/MP3 et laisse le score de grille vide.

Vous pouvez toujours ouvrir les anciens rapports. Relancez une analyse de profondeur ou d’authenticité sur les fichiers audio pour actualiser les résultats 24 bits. La [comparaison avec Lossless Audio Checker](upscaling.md#validation-sur-corpus) détaille les essais et les limites.

Ouvrir un rapport affiche les mesures enregistrées. Pour actualiser les mesures concernées, relancez l’analyse des fichiers audio avec **Spectral cutoff** ou **Authenticity**. La réutilisation dépend de la version du calcul, de la présence d’un rolloff mesuré dans le rapport et de la validité des autres contrôles demandés.

**Possible upsampling** indique une chute persistante de l’énergie spectrale. Au-delà de 48 kHz, [le détecteur](upsampling.md) peut comparer entre les canaux la forme de la coupure et le bruit de fond au-delà de celle-ci. Chaque canal actif doit la confirmer sur au moins 70 % de ses propres fenêtres. Un filtre abrupt sur l’enregistrement original peut produire le même résultat.

Cliquez sur un badge dans **Detections** ou au-dessus du tableau pour afficher uniquement les pistes correspondantes. L’entonnoir propose aussi chaque badge et les filtres généraux **To review**, **Checks without results** et **Missing files**. Une piste s’affiche si elle correspond à au moins un des filtres cochés. Le compteur de l’entonnoir indique le nombre de filtres actifs. **Clear filters** les réinitialise et conserve le texte de recherche. Survolez **Checks** pour lire le détail. **MD5** affiche **✓ OK** quand la signature FLAC concorde. Activez la colonne facultative **Signal** pour ouvrir l’inspecteur sur un écrêtage, un clic ou une coupure signalée.

**Bitrate** et **Est. bitrate** sont masqués par défaut. Activez-les dans le menu des en-têtes. L’application mémorise vos choix entre les lancements. Dans **Full analysis results → Source & integrity**, **Est. bitrate** figure juste sous **Bitrate**. Si elles sont identiques, la coupure spectrale n’a donné aucun indice d’un débit inférieur. `320 kbps` à côté de `⚠ 128 kbps` signifie que le fichier était probablement une piste à 128 kbps réenregistrée en 320 ; un FLAC tiré d’un MP3 affiche `⚠` de la même façon. Un nombre inférieur sans ⚠ sur un fichier sans perte indique une coupure nette des aigus qu’aucune trace de codec ne confirme. Un nombre grisé n’a pas été testé (Opus, mono, DSD) et répète le débit. Survolez la cellule pour connaître la raison et cliquez sur l’un des en-têtes pour trier. Chaque encodeur choisit sa propre limite dans les aigus : un nombre inférieur est une raison d’écouter, pas une preuve ; voir [Estimation du bitrate](spectral-cutoff.md#estimation-du-bitrate).

**Float** sous **Bits** est normal pour MP3, AAC, Ogg et Opus. Ces fichiers contiennent une description du son et non des échantillons : ils n’ont pas de nombre de bits à déclarer, et **Real bits** affiche un tiret. Cela ne dit rien de la qualité. L’aide de l’application, **Help → Columns and Measurements**, explique ce terme et les autres (dBFS, LUFS, corrélation) en langage simple.

> **Repère à l’écran :** utilisez la petite loupe d’une ligne pour retrouver le fichier dans le Finder ou l’Explorateur. Le bouton de lecture voisin lance directement cette piste.

Un clic droit sur une ligne propose **Inspect**, **Play**, **Show in Finder** / **Show in File Explorer** / **Show in Folder**, **Copy Paths**, **Rename…** et **Remove from List**. **Play** devient **Stop** sur la piste en cours de lecture. Utilisez Maj+Cmd+R et Option+Cmd+C sous macOS, ou Ctrl+Maj+R et Ctrl+Alt+C sous Windows et Linux. Si la ligne fait partie d’une sélection, ces actions portent sur les fichiers sélectionnés. Le gestionnaire de fichiers ouvre jusqu’à cinq dossiers et les chemins sont copiés un par ligne dans l’ordre du tableau. Remove from List ne supprime jamais de fichier.

Pour renommer une piste, sélectionnez-la seule. Le curseur de texte sur son nom indique que vous pouvez cliquer pour le modifier. Marquez une courte pause après le clic de sélection. **Enter** applique le nouveau nom en conservant l’extension ; **Escape** annule. Le renommage ne remplace jamais un fichier de destination existant. Les mesures audio, y compris le niveau sonore de l’album dans les exports, restent associées à la piste renommée. Attendez la fin du renommage avant d’ajouter d’autres fichiers.

Le bouton corbeille de la barre d’outils retire les pistes sélectionnées de la liste. Si aucune piste n’est sélectionnée, il vide la liste. Les fichiers restent sur le disque. FlacCompagnon demande confirmation avant d’abandonner des tags non enregistrés lors du retrait de pistes sélectionnées ou du remplacement du rapport.

Pour comprendre une colonne, ouvrez l’article correspondant dans la section [Analyses](index.md). Chaque article explique ce que la mesure regarde et ses limites.

Dans le tableau, **Format** indique le conteneur détecté à la lecture. La vue avancée le nomme **Container**. Un écart avec l’extension est signalé. **Codec** précise le codec lorsque le conteneur en accepte plusieurs. **Bits** indique la profondeur déclarée et **Real bits** la précision mesurée. **Rate** indique la fréquence d’échantillonnage, **Ch** le nombre de canaux et **Bitrate** le débit audio moyen lorsque la taille du flux est connue, ou la moyenne sur le fichier complet dans les autres cas. Le badge **Quality** tient compte du format et des contrôles d’authenticité disponibles. [Index des analyses](index.md#authenticity)

### Examiner une piste

Après l’analyse d’un album, les observations et les mesures de la première piste disponible apparaissent au-dessus du tableau. Le spectrogramme s’affiche dès qu’il est prêt. Cliquez sur une autre ligne pour changer de piste. Si vous chargez un rapport JSON, les résultats apparaissent immédiatement et le décodage du son attend l’ouverture de la vue détaillée.

Cliquez sur le spectrogramme ou sur **Full analysis**, ou double-cliquez sur une ligne. Deux clics espacés sur le nom permettent toujours de renommer le fichier. Les flèches suivent le tri et le filtre du tableau. **Back to table** ou **Échap** ramène à la liste.

Pendant l’ouverture d’une piste dans **Advanced**, un indicateur compact occupe l’emplacement du spectrogramme. Il affiche l’étape en cours, sa progression et le temps restant lorsque celui-ci peut être estimé. La liste des étapes, les vitesses et le temps écoulé apparaissent sous la barre.

L’inspecteur affiche les observations et les contrôles incomplets. Pour une piste PCM, **AAC/MP3 · unsupported rate** indique que la fréquence du fichier est hors des 32, 44,1 et 48 kHz pris en charge par la recherche de signatures d’encodage AAC et MP3. Les autres contrôles applicables, dont le suréchantillonnage et la profondeur, restent disponibles. Le DSD a son propre contrôle de contenu. **DSD content** s’affiche lorsque seul l’en-tête a pu être vérifié. [Détection du transcodage](transcoding.md)

**Transcoded** indique une possible source avec perte. Le contrôle AAC ou le contrôle MP3 peut déclencher cette alerte. Le contrôle MP3 privilégie les passages forts qui évitent les limites numériques, car l’écrêtage peut masquer la signature. Pour un fichier à un seul canal, il vérifie aussi que la position MP3 se détache des autres positions mesurées. Survolez **Transcoded** pour voir les indices MP3 et AAC. L’[indicateur de confiance AAC](transcoding.md) décrit la stabilité de la signature AAC. Un indice incertain conserve son alerte. « Non vérifié » indique que ce contrôle supplémentaire était indisponible. Relancez l’analyse pour actualiser un ancien rapport.

Les deux vues affichent les alertes et les mesures clés. **Advanced** ajoute le graphique et ses outils. Dépliez **Full analysis results** pour consulter les résultats, y compris ceux des colonnes masquées. Le rapport reste lisible si le fichier manque. Si son empreinte a changé, relancez l’analyse avant de comparer le son au rapport.

Au-dessus des mesures, le bloc **Qualité du fichier** indique la résolution déclarée, les indices sur la source et, si un tag de qualité est présent, le résultat de la comparaison. Le bloc sur l’écrêtage précise la marge avant le plafond quand elle a été mesurée. Le bloc sur la dynamique décrit les passages forts à partir du DR et indique le facteur de crête sur la piste entière lorsque cette mesure est disponible. [Écrêtage](clipping.md) · [Dynamique](dynamic-range.md)

Vous pouvez aussi ouvrir le rapport JSON dans Phémios. Le même résumé affiche les mesures de la piste sélectionnée. Dépliez les résultats pour identifier les contrôles non lancés. Aède conserve les positions, les durées et les canaux des défauts.

Le résumé regroupe les mesures dans **Source & spectrum**, **Levels & dynamics** et **Stereo & signal**. **Authenticity → No alerts** signifie que les contrôles effectués n’ont relevé aucun indice d’augmentation de la profondeur en bits, de suréchantillonnage ou de transcodage. Dans **Full analysis results → Source & integrity**, utilisez les icônes de copie à côté de **File MD5** et **File CRC32** pour copier l’empreinte complète. Ces deux empreintes couvrent les octets du fichier. La ligne **MD5** indique le résultat de la vérification de la signature audio FLAC.

Choisissez **Spectrogram** ou **Waveform**. Cliquez sur une alerte dans le panneau **Inspect** pour examiner la vue correspondante. Certaines observations concernent toute la piste. Seuls les événements datés sont localisés. Tracez une sélection pour zoomer, puis déplacez le cadre dans **Overview**. Un clic sur la barre de lecture déplace le curseur du lecteur natif en conservant la lecture ou la pause. Dans **Advanced** et dans le pied de la liste des résultats, faites glisser le curseur de lecture pour choisir une position, puis relâchez-le pour vous y rendre. Dans les deux vues, le curseur conserve la position demandée jusqu’à la confirmation du lecteur natif. Le canal choisi modifie le graphique. L’écoute suit la sortie audio configurée.

Dans **Advanced → Spectrogram**, **Lines** affiche ou masque les repères de 16, 20 et 22 kHz compris dans la plage visible. L’application mémorise ce choix. Les repères apparaissent uniquement sur le graphique interactif.

Dans **Settings → FFT size**, choisissez **256** ou **512** échantillons pour examiner des transitoires courts. L’inspecteur indique l’espacement des fréquences calculées et la durée de la fenêtre pour la fréquence d’échantillonnage de la piste. Les tailles supérieures donnent plus de détail en fréquence.

Après avoir zoomé, glissez le bord gauche ou droit du cadre dans **Overview** pour ajuster l’intervalle en gardant l’autre bord fixe. Au clavier, utilisez **Tab** pour atteindre un bord, puis les flèches pour le déplacer. Glissez le centre du cadre pour déplacer toute la vue.

**Spectrograms › Inspector Quality** règle le dessin des nouvelles pistes. **Normal** (par défaut) attend la piste décodée puis utilise une FFT de 4096 points avec chevauchement. **Fast** calcule le spectrogramme de toute la piste pendant le passage qui ouvre le fichier, avec une FFT de 2048 points par pas, sans chevauchement : l’aperçu se remplit depuis la gauche avec un pourcentage, et une longue piste Hi-Res est prête environ deux fois plus vite. Le zoom et les autres réglages calculent toujours leur propre vue. Aucun mode ne modifie une observation ou une mesure. Le choix s’applique à la piste ouverte suivante et reste mémorisé.

**Spectrograms › Color** définit la palette des aperçus à la volée, de l’inspecteur et des exports PNG. Le changement s’affiche immédiatement, y compris en plein écran. Une palette choisie dans **Settings** de l’inspecteur s’applique uniquement à la vue en cours. Les images enregistrées et les vues restaurées conservent leurs couleurs d’origine.

**Spectrograms › Preview Loading** indique si la sélection d’une ligne charge son spectrogramme. **Automatically** (par défaut) le lance dès que la sélection se stabilise. **On click** laisse l’aperçu vide avec un bouton **Load spectrogram**, ce qui évite des décodages quand vous parcourez une longue liste ; ouvrir **Full analysis** charge toujours la piste.

**Full screen (F)**, à côté des boutons de zoom, affiche la vue actuelle du spectrogramme sans rien d’autre que les données : fond noir, axes fins en kHz et en temps avec des valeurs rondes, échelle en dB et une ligne d’informations sur le fichier. Le zoom, la palette et la ligne de coupure de la vue sont conservés. **F** ou **Échap** ramène à l’inspecteur.

Utilisez **Marker** ou **Area** pour annoter le signal. **Clear selection**, à côté de **Area**, s’active après le tracé d’une zone ou un glisser avec **Zoom**. Le bouton efface la zone en cours d’annotation ou rétablit la vue d’avant le zoom, même après un déplacement dans **Overview**. Le temps affiché à droite de la barre de lecture indique la fin du passage visible. Quand toute la piste est affichée, ce temps correspond à sa durée totale. **Loop**, juste après ce repère, répète le passage et reste bleu quand il est actif. **Save view** crée un PNG numéroté dans le dossier `spectrograms/` voisin. Un PNG de spectrogramme contient aussi la forme d’onde du même passage. Utilisez **Saved images** pour retrouver les PNG exportés.

L’aperçu, l’inspecteur et le lecteur web affichent les badges de qualité et de détection de la piste. Le curseur en point d’interrogation indique qu’une explication est disponible au survol. Un bouclier vert à gauche des badges indique que le MD5 FLAC concorde avec l’audio. Un bouclier rouge indique une discordance ou un échec du contrôle. Survolez-le pour lire le résultat. Une signature absente ou non vérifiée n’affiche aucun bouclier. Un badge de qualité grisé décrit les caractéristiques déclarées du fichier. L’aperçu cherche un PNG du même nom que la piste dans `spectrograms/`, puis dans `spectres/` si la première image manque ou est illisible. Cliquez sur **Compute spectrogram** en haut à droite d’un aperçu enregistré pour afficher le spectrogramme calculé à partir de l’audio. La vue **Advanced** s’ouvre sur le signal interactif. Ouvrez **Saved images** pour voir les miniatures des spectrogrammes et des formes d’onde enregistrés, y compris les versions annotées. Cliquez sur une miniature pour l’agrandir. Avec plusieurs images, la visionneuse indique la position et le total (par exemple, 2 / 3). Utilisez les flèches latérales ou les touches gauche et droite pour passer d’une image à l’autre. Le graphique et ses réglages restent en place pendant la consultation.

Sous **Waveform**, la ligne indique la crête échantillon et le niveau RMS en dBFS, suivis du facteur de crête en dB. Les valeurs suivent le passage affiché quand vous zoomez ou déplacez la vue.

Pour la piste entière, ouvrez **Full analysis results → Levels & dynamics**. **Track RMS** (dBFS) et **Crest factor** (dB) tiennent compte de tous les canaux et des silences. Ces valeurs restent fixes pendant le zoom. **Dynamics** utilise uniquement les blocs les plus forts pour son RMS. Voir [le calcul des niveaux](dynamic-range.md).

La vue avancée indique le conteneur détecté sous le libellé **Container**, au-dessus de l’analyse. Si l’encodage est identifié, elle affiche par exemple **FLAC · Lossless**. Cette mention décrit l’encodage actuel. Les contrôles d’authenticité renseignent séparément sur l’origine du signal. **Source Nyquist** donne la moitié de la fréquence d’échantillonnage source, soit 48 kHz pour un fichier à 96 kHz. La vue affiche aussi **Global stereo correlation** pour les pistes à deux canaux dont la phase a été mesurée, ainsi que le [**rolloff spectral à 85 %**](spectral-cutoff.md) lorsque le contrôle **Spectral cutoff** a été effectué. Ces deux valeurs décrivent la piste sur sa durée.

Dépliez **Full analysis results → Additional measurements** pour consulter le **MIME type** déduit du conteneur reconnu, par exemple `audio/flac`. **Mid energy** et **Side energy** donnent les sommes brutes des carrés des échantillons PCM stéréo normalisés. Elles figurent aussi dans le JSON lorsque la mesure est disponible. [Registre des types multimédias](https://www.iana.org/assignments/media-types/media-types.xhtml#audio) · [Définition de Mid et Side](stereo-balance.md#side-mid-sur-toute-la-bande)

**Samples per channel** compte les trames réellement décodées, y compris les échantillons de la dernière fenêtre d’analyse incomplète. Une trame stéréo contient un échantillon par canal. Pour le DSD, la mesure porte sur le PCM décodé utilisé pour l’analyse. **PCM min / max** donne la plage signée des échantillons, tous canaux confondus. **Global Side/Mid** compare les puissances latérale et centrale sur la piste entière, en dB. Activez **Clipping and true peak** pour la plage et **Stereo and balance** pour le ratio. Réanalysez les fichiers pour renseigner ces valeurs dans un ancien rapport. [Plage PCM](clipping.md#plage-des-echantillons-pcm) · [Side/Mid sur toute la bande](stereo-balance.md#side-mid-sur-toute-la-bande)

**Stereo & signal** affiche le mode des canaux et la balance gauche/droite. **Mono** et **Multichannel** donnent la configuration indiquée par le décodeur. Sur une piste à deux canaux, **Stereo**, **Dual mono** et **One active channel** décrivent le signal analysé. **Dual mono** désigne deux canaux dont le signal est presque identique. **2 channels** indique le nombre de canaux quand le rapport ne contient aucun résultat du contrôle stéréo. Lorsque le ratio s’y prête, **Global Side/Mid** indique aussi la largeur stéréo. L’amplitude maximale des échantillons figure dans **Full analysis results → Additional measurements → Raw PCM peak**. [Repère de largeur stéréo](stereo-balance.md#side-mid-sur-toute-la-bande) · [Crête PCM](clipping.md#plage-des-echantillons-pcm)

**Atténuation possible en mono** indique que certaines parties du signal gauche et droit peuvent s’annuler quand on mélange les deux canaux. Le résumé affiche une note d’information. Dans **À examiner**, sélectionnez cette note pour localiser le passage si un repère est disponible. Si la piste doit être diffusée en mono, écoutez le mélange mono pour juger du rendu. [Phase locale](local-phase.md)

**Noise floor estimate** donne le niveau des passages calmes, en dBFS. **Cannot estimate** signifie que le contrôle a manqué de passages admissibles ou que leur niveau est trop proche de la médiane. **Not run** ou **Not measured** indique que le rapport ne contient pas cette mesure. Survolez la valeur pour lire le détail. Le JSON conserve le nombre de fenêtres admissibles et leurs niveaux. [Méthode et exemple JSON](noise-floor.md)

Un clic droit sur un en-tête du tableau permet d’afficher les deux colonnes facultatives. Les exports CSV et JSON incluent les champs `rms_dbfs` et `crest_factor_db`. Le PDF les indique sur la page de chaque piste. Pour actualiser un ancien rapport, relancez l’analyse des fichiers audio avec **Dynamic range** et **Spectral cutoff** activés. La [coupure spectrale](spectral-cutoff.md) tient désormais compte des fréquences en opposition de phase entre les canaux.

### Mesurer le niveau sonore d’un album

Choisissez **Analysis → Measure Album Loudness**. Sélectionnez une ou plusieurs pistes pour mesurer leurs albums. Sans sélection, la commande mesure tous les albums de la liste. Elle prend en compte toutes les pistes présentes dans la liste pour chaque dossier d’album, y compris les sous-dossiers de disques numérotés. Importez toutes les pistes de l’album avant de le mesurer pour Phémios.

Si la mesure échoue, le message indique la piste concernée et le motif. En cas de discordance MD5, vérifiez le FLAC source. Si l’analyse a échoué, consultez l’erreur dans le tableau. Si vous avez désactivé **Loudness**, réactivez-le dans **Settings → Analysis** et ajoutez la piste à nouveau.

Dans **Full analysis results → Additional measurements**, le bouton **Measure album** de la ligne **Album loudness** lance la mesure de l’album de la piste ouverte. Le graphique reste en place et l’inspecteur affiche la valeur dès qu’elle est disponible. La sonie de l’album et la sonie intégrée de la piste sont deux mesures distinctes.

La colonne **Album LUFS** affiche la mesure sur chacune des pistes qu’elle couvre. Un tiret indique qu’aucune valeur d’album n’est disponible pour la piste. Vous pouvez trier ou filtrer la liste selon cette valeur. Le retrait d’une ligne conserve la mesure sur les autres pistes qu’elle couvre. Actualiser d’autres contrôles conserve la mesure tant que les sources sont les mêmes. Ajouter ou modifier une piste invalide la mesure de l’album concerné. Une mesure historique est également retirée quand une piste relocalisée est analysée de nouveau.

Vous pouvez sélectionner des pistes et consulter leurs tags pendant la mesure. **Cancel album measurement** conserve les albums déjà mesurés pendant cette opération. Utilisez **Save…** ou **File → Export → JSON** pour garder les mesures dans le rapport.

### Réglages (Settings)

**Tools → Settings…** (⌘, sous macOS, Ctrl+, ailleurs) réunit les réglages de l’application. Les changements s’appliquent aussitôt et sont mémorisés. **Analysis** choisit les contrôles de la prochaine analyse. Utilisez **Authenticity and integrity only** pour une première passe rapide. La colonne **Checks** et le rapport d’analyse avancée indiquent les contrôles ignorés et ceux qui n’ont pas donné de résultat. Pour compléter le rapport, activez les contrôles supplémentaires et ajoutez de nouveau les mêmes fichiers. Pour les fichiers inchangés, l’application combine les deux sélections de contrôles et met à jour les lignes existantes.

**Spectrograms** regroupe la palette de couleurs, la taille des PNG, la qualité de l’inspecteur et le chargement de l’aperçu. **General** règle le comportement de l’icône du Dock à la fin d’une analyse en arrière-plan et la recherche de mises à jour au démarrage.

Sur macOS, une petite barre à l’intérieur de l’icône du Dock suit la progression de la fenêtre d’analyse dès qu’elle dépasse 0 %. Si l’analyse se termine en arrière-plan, l’icône rebondit une fois et affiche le nombre de fichiers nouvellement importés. Le badge disparaît quand vous revenez à la fenêtre. Chaque alerte peut être désactivée dans **General**. **General** peut aussi envoyer une notification système avec le nombre de fichiers à examiner. La réception des notifications dépend de vos réglages système. Une analyse en échec laisse une barre rouge jusqu’à votre retour. Une analyse annulée, ou terminée pendant que la fenêtre est au premier plan, n’affiche rien.

### Ajouter une signature MD5 FLAC manquante

Certains encodeurs laissent la signature MD5 FLAC vide : la colonne **MD5** indique alors **No signature** et le fichier ne pourra pas être vérifié plus tard. Choisissez **Tools → Add Missing MD5 Signatures…** pour l’écrire. Une sélection limite la commande aux pistes choisies ; sans sélection, elle traite tous les FLAC de la liste sans signature. Une confirmation indique d’abord le nombre de fichiers.

FlacCompagnon réencode sans perte chaque FLAC natif sans signature dans un fichier temporaire. Le résultat conserve le PCM d’origine, les tags et les pochettes. L’application vérifie la nouvelle signature avant de remplacer la source, puis actualise la colonne **MD5**. Les fichiers endommagés sont répertoriés dans le bilan. Une annulation ou un échec de vérification préserve l’original.

### Comparer deux pistes

Sélectionnez exactement deux pistes visibles. Choisissez **Compare Two Selected Files…** dans **Tools** ou faites un clic droit sur l’une des deux pistes pour retrouver la même commande. La fenêtre identifie les pistes **A** et **B** et affiche leurs mesures, avec B − A dans la dernière colonne. Un verdict **same** indique que les deux libellés d’analyse sont identiques. **Swap A and B** échange les pistes.

Utilisez **Compare audio** pour vérifier si les échantillons décodés sont identiques. Les pistes doivent avoir la même fréquence d’échantillonnage et le même nombre de canaux. Si les deux fichiers multicanaux indiquent la disposition des enceintes, celle-ci doit aussi correspondre. Si le même son commence avec un décalage d’au plus deux secondes, le test peut ignorer le silence supplémentaire au début et indiquer le décalage. En cas d’écart, il affiche la part d’échantillons différents, leur écart maximal et la durée supplémentaire en fin de piste. Le test compare les échantillons décodés indépendamment des tags et du format de fichier.

### Rechercher les mises à jour

Choisissez **Tools → Check for Updates…** pour demander à GitHub la dernière version publiée. La fenêtre indique votre version, la dernière et ses notes de version. **Download** enregistre l’installateur adapté à votre ordinateur dans le dossier Téléchargements et le contrôle avec la somme SHA-256 publiée par GitHub ; un fichier dont la somme ne correspond pas est supprimé. Vous pouvez fermer la fenêtre pendant que le téléchargement se termine en arrière-plan. Si la dernière version a changé depuis la vérification, cliquez sur **Try Again** pour consulter la version actuelle avant de la télécharger. **Open Installer** ouvre ensuite l’image disque sous macOS ou lance le programme d’installation sous Windows ; sous Linux, il affiche le fichier téléchargé. Quittez FlacCompagnon avant d’installer. Rien n’est installé sans votre action. Si aucun installateur ne correspond à votre ordinateur (un Mac Intel, par exemple), **Release Page** ouvre la publication dans le navigateur.

Cochez **Check when FlacCompagnon starts** dans la même fenêtre pour vérifier une fois par lancement ; la fenêtre ne s’ouvre alors que si une version plus récente existe. La case reste décochée tant que vous ne la cochez pas. La vérification envoie à GitHub une requête web ordinaire avec le nom et la version de l’application, et rien sur vos fichiers.

## Ouvrir des fichiers sans analyse

À l’accueil, déposez des fichiers ou des dossiers sur **Open without analysis**, ou cliquez sur ce bloc pour ouvrir le sélecteur natif. Sur macOS, vous pouvez sélectionner des fichiers et des dossiers ensemble. Sous Windows et Linux, le bloc ouvre le sélecteur de fichiers, et **File → Open Folder Without Analysis…** ouvre le sélecteur de dossiers. Utilisez **Add files…** ou déposez d’autres fichiers audio sur le tableau pour compléter la liste.

Le tableau affiche les tags dans l’ordre du volet d’édition, suivis des tags avancés trouvés dans la liste et des chemins complets. Cliquez sur l’en-tête d’un tag ou sur **Path** pour alterner entre l’ordre croissant, décroissant et manuel. Faites un clic droit sur un en-tête pour afficher ou masquer des colonnes. Maintenez l’en-tête enfoncé, puis faites-le glisser pour déplacer la colonne.

Sélectionnez une piste, puis cliquez de nouveau sur une cellule pour modifier son tag sur place. Au clavier, utilisez **Tab** pour atteindre une cellule, puis **Entrée** pour l’éditer. Quittez le champ ou appuyez sur **Entrée** pour préparer la modification. **Échap** annule la saisie en cours et **Maj+Entrée** insère un saut de ligne dans un commentaire. Une valeur vide efface le tag lors de l’enregistrement. Les cellules modifiées sont surlignées et leur flèche permet de rétablir la valeur d’origine. **Save tags** écrit tous les changements en attente, y compris ceux des pistes masquées par le filtre.

Sélectionnez une ou plusieurs pistes pour ouvrir le volet gauche des tags. Si vous avez masqué le volet, **Edit selected tags…** permet de le rouvrir. **Apply** prépare les changements pour chaque piste sélectionnée. Les champs laissés intacts conservent leurs valeurs propres à chaque piste. Vous pouvez vérifier ou annuler les changements dans le tableau avant de cliquer sur **Save tags**.

**Search online…** prépare les tags et la pochette de la parution choisie. Sélectionnez une piste et choisissez **Spectrogram…** pour ouvrir la même fenêtre que **Preview one file**. Pour convertir ou compresser les pistes, choisissez **Convert files…**, puis **Add N selected**. Videz la liste pour retrouver l’accueil. Vous pouvez aussi déposer un rapport JSON enregistré sur le tableau pour le rouvrir. Une confirmation est demandée avant d’abandonner les modifications de tags en attente.

## Modifier les tags et les images

Sélectionnez une ou plusieurs pistes dans la liste. Le volet **Tags** apparaît à gauche. **Renumber** met à jour le numéro et le nombre total de pistes pour les lignes sélectionnées et visibles, dans l’ordre du tri affiché. Si les résultats, la sélection ou l’ordre changent avant la confirmation, vérifiez la liste et ouvrez de nouveau **Renumber**. Si la mise à jour d’un fichier échoue, l’opération se poursuit et le bilan indique la première erreur.

Le volet des tags démarre en **View** à chaque ouverture de l’application. Passez en **Edit** depuis le volet pour modifier les tags. Ce choix vaut pour la session en cours. **View** affiche seulement les tags, chaque valeur sur une ligne : une valeur plus longue que le volet défile au survol, apparaît en entier dans son infobulle et se copie d’un clic ; le dossier et le chemin de la piste sont aussi indiqués. **Edit** ouvre l’éditeur décrit ci-dessous. Des modifications non enregistrées maintiennent le volet en Edit.

Vous y retrouvez l’image de l’album et les champs courants : titre, artiste, album, artiste de l’album, année, genre, numéro de piste et commentaire. Modifiez un ou plusieurs champs, puis utilisez **Save** au bas du volet pour écrire les changements dans les fichiers sélectionnés.

L’image suit le rôle choisi dans la liste sous la jaquette, par exemple _Front cover_ ou _Back cover_. Changez ce rôle pour afficher l’image correspondante. Vous pouvez :

- passer en **Edit**, puis déposer une image sur la jaquette pour la préparer pour les pistes sélectionnées ;
- utiliser le bouton d’export sous l’image pour l’extraire dans le dossier commun aux pistes sélectionnées. Sélectionnez séparément les pistes de chaque lecteur ou partage réseau. L’export de plusieurs images conserve le rôle sélectionné au départ.
- utiliser la corbeille pour préparer sa suppression.

Les images locales, téléchargées et intégrées sont limitées à 16 Mio et 64 millions de pixels. Redimensionnez une image trop grande avant de l’ajouter.

L’en-tête doit fournir des dimensions valides. Le TIFF classique est pris en charge ; BigTIFF, les TIFF avec SubIFDs et les BMP contenant un JPEG/PNG sont refusés. Ce contrôle lit la géométrie de l’image sans décoder tous ses pixels.

Les changements restent en attente jusqu’à **Save**. **Reset** efface le brouillon, y compris une pochette en cours de chargement. Si l’enregistrement échoue pour certains fichiers, FlacCompagnon affiche le premier motif d’erreur et conserve les modifications pour réessayer.

### Rechercher les tags en ligne

Appliquer un résultat prépare le titre de l’album, son artiste, l’année et la pochette avant lorsque ces informations sont disponibles. L’artiste de chaque piste, le nombre total de pistes et les images des autres rôles sont conservés. Sélectionnez un seul fichier, puis choisissez une piste du résultat pour renseigner son titre et, s’il est disponible, son numéro. FlacCompagnon ouvre directement une édition MusicBrainz si tous les fichiers sélectionnés partagent son identifiant. Un changement de sélection ferme la fenêtre de recherche pour que le résultat reste associé aux pistes choisies au départ.

**Search online** interroge MusicBrainz sans clé. Pour inclure Discogs, ouvrez **Discogs token** dans la fenêtre de recherche, saisissez un jeton personnel obtenu dans les réglages Discogs, puis choisissez **Save token**. Le jeton est enregistré dans le Trousseau macOS, Credential Manager Windows ou Secret Service Linux ; le champ ne réaffiche jamais un secret déjà enregistré. Sous Linux, un service Secret Service déverrouillé doit être disponible.

**Forget token** supprime l’identifiant enregistré par l’application. Pour révoquer le jeton lui-même, utilisez les réglages Discogs. MusicBrainz reste disponible si le coffre-fort est verrouillé ou indisponible. Fermer ou remplacer la recherche pendant l’attente du coffre-fort annule la requête Discogs en attente.

Les jetons enregistrés par les anciennes versions migrent automatiquement au démarrage. En cas d’échec, une copie de récupération reste uniquement en mémoire pour la session : déverrouillez le coffre-fort puis choisissez **Retry secure storage** avant de fermer l’application. Si le nettoyage du navigateur échoue, le panneau indique qu’une ancienne copie en clair peut subsister ; **Forget token** reste incomplet tant que ce nettoyage n’a pas réussi. La suppression de l’entrée active ne peut pas effacer les copies présentes dans d’anciennes sauvegardes.

## Convertir une sélection

Le bouton avec les deux flèches, dans la barre du haut, ouvre le volet **Convert** à droite.

Déposez directement des fichiers ou un dossier dans ce volet pour créer une liste de conversion indépendante. Vous pouvez lancer la conversion une fois les imports terminés. Vider la liste écarte aussi les imports en cours. Si les pistes ont déjà été analysées et sélectionnées, utilisez **Add selected** pour les ajouter à cette liste.

Choisissez le format voulu, puis les options proposées pour ce format. Pour les formats avec perte, le débit est disponible ; pour FLAC, l’effort d’encodage est proposé. L’option **Also copy other files** conserve à côté les jaquettes, listes de lecture et autres fichiers non audio. Pour une piste ajoutée seule, elle copie les fichiers voisins et les dossiers de spectrogrammes générés. Déposer un dossier d’album inclut aussi ses sous-dossiers.

Quand la liste et les réglages vous conviennent, sélectionnez **Convert** et choisissez le dossier de destination. FlacCompagnon laisse la liste d’analyse intacte : convertir n’efface ni ne remplace les originaux. Choisissez un dossier vide pour une nouvelle conversion : les fichiers existants sont conservés, les noms qui ne diffèrent que par la casse ou un encodage Unicode équivalent sont refusés comme doublons, et les liens symboliques ne permettent pas de sortir du dossier de destination. **Also copy other files** conserve les sorties existantes et ignore le dossier de sortie quand il se trouve dans le dossier source. Les pistes audio reconnues qui ne sont pas sélectionnées restent dans le dossier source. Si un fichier annexe ne peut pas être copié, FlacCompagnon poursuit avec les autres et affiche la première erreur. L’application exécute un seul lot à la fois, qu’il s’agisse d’une analyse, d’une conversion ou de spectrogrammes. **Cancel** interrompt aussi la copie des fichiers annexes et retire les sorties créées par ce lot. Le panneau conserve le détail des échecs et des avertissements de tags. Il reste ouvert pendant la conversion pour garder **Cancel** accessible. Si vous modifiez la liste ou les réglages pendant le choix de la destination, relancez la conversion.

Une écoute mise en pause par la conversion reprend à la fin du lot.

## Générer un rapport PDF

Sélectionnez une ou plusieurs pistes. Choisissez **Generate PDF…** dans **File → Export** ou via le clic droit. Choisissez où enregistrer le PDF. Avec plusieurs pistes, le PDF commence par une synthèse : totaux, alertes et tableau de toutes les pistes. Cliquez sur une ligne pour aller à la piste. Chaque piste occupe une page avec ses alertes, ses mesures dans quatre tableaux, puis son spectrogramme, sa forme d’onde et son niveau sonore dans le temps. Un champ rouge indique la mesure à l’origine d’une alerte.

Les pistes suivent l’ordre du tableau, y compris les lignes sélectionnées masquées par un filtre. Les tableaux reprennent l’analyse de la liste ; les graphiques sont mesurés à nouveau dans les fichiers audio, qui restent inchangés. Si un fichier est absent, a changé depuis l’analyse ou ne peut pas être décodé, sa page garde les tableaux et explique l’absence de graphiques. Vous pouvez annuler ; un PDF déjà présent à cet emplacement reste alors intact. Les noms de fichiers écrits dans un autre alphabet que latin, grec ou cyrillique apparaissent sous forme de cases vides. Le texte du PDF est en anglais.

## Générer des spectrogrammes PNG

En [ligne de commande](cli.md), `flaccompagnon titre.flac --png titre.png --json titre.json` enregistre les deux exports. Utilisez `--spectrograms` pour créer un PNG par piste à côté des fichiers audio. La CLI exige `--force` pour remplacer des images existantes.

**Spectrograms → Generate Spectrograms** produit des PNG en Rust. **Spectrograms → Size** propose **Standard (1200 × 627)** et **Large (1800 × 940)**. **Color** propose **Blue** par défaut, ainsi que **Green**, **Amber**, **Violet** et des palettes multicolores. Ces choix sont mémorisés et s’appliquent à la prochaine génération. Le profil DSF/DFF non compressé DSD64/128 mono/stéréo est décodé nativement ; les autres profils DSD applicables conservent le décodage FFmpeg optionnel. Consultez [Spectrogrammes PNG natifs](spectrograms.md).

## Écouter une piste

La barre inférieure est le lecteur. Cliquez sur le bouton lecture d’une ligne, ou sélectionnez des pistes puis utilisez le bouton principal de la barre. Pendant la lecture, la gauche de la barre affiche la pochette, le titre, l’artiste et le format de la piste ; la durée et la taille totales de la liste reviennent à l’arrêt. La bande à gauche des boutons fait défiler le niveau de la piste sur les dernières secondes ; elle reste plate si le système demande de réduire les animations.

La file de lecture est fixée au lancement. Parmi les pistes affichées, plusieurs pistes sélectionnées jouent dans l’ordre du tableau. Une seule piste sélectionnée lance la lecture à cet endroit, puis elle se poursuit dans la liste. Sans sélection visible, la lecture démarre en haut. Le bouton de lecture d’une ligne non sélectionnée lance la lecture à cet endroit et la poursuit dans la liste affichée. Modifier la sélection pendant la lecture ne change pas la file en cours. Les boutons précédent et suivant suivent cette file. Le curseur permet de régler le volume ; la barre de progression permet de se déplacer dans le morceau. Couper ou rétablir le son conserve le niveau du curseur, y compris à zéro.

Une piste en cours d’ouverture affiche un indicateur et peut être annulée avec son bouton ou le bouton principal. La barre ne démarre que des pistes visibles dans le filtre courant. Après rechargement de la WebView, la lecture s’arrête et le volume/mute natif conservé est réaffiché correctement.

**Playback output** utilise **PCM (DSD converted)** par défaut. Pour du DSF/DFF non compressé DSD64/128 mono/stéréo, choisissez **Original DSD (DoP)**, sélectionnez un DAC compatible et confirmez sa prise en charge du DoP. La sélection d’un autre DAC efface cette confirmation, y compris lors d’un changement en mode PCM entier. La présence dans la liste des périphériques ne prouve pas cette compatibilité. Le DoP contourne le volume logiciel : réglez le niveau matériel du DAC avant Play. Mute, pause et déplacement restent disponibles. Les autres sources et routes indisponibles produisent une erreur explicite, sans repli PCM silencieux. Les réglages s’appliquent à la piste suivante ; le statut décrit le transport réellement ouvert. La qualification des DAC et plateformes natives reste distincte des tests logiciels.

Cette écoute est particulièrement utile après une alerte : repérez le passage indiqué par l’analyse, puis comparez-le à ce que vous entendez réellement.

## Rechercher dans une bibliothèque

Le champ **Filter…**, en haut à gauche, réduit la liste pendant que vous écrivez. Il cherche dans le nom du fichier, les informations affichées par l’analyse et les tags déjà lus : artiste, album, titre, genre, numéro de catalogue, etc.

Saisissez plusieurs mots pour garder les pistes qui contiennent chacun de ces mots dans une même information. Effacez le champ pour retrouver toute la liste. Les exports conservent la liste complète et suivent le tri courant du tableau. Maj+clic et Maj+flèche sélectionnent une plage de lignes dans l’ordre du tableau affiché, y compris lorsqu’un filtre est actif.

## Enregistrer et reprendre plus tard

Utilisez **Save…** pour enregistrer un rapport CSV et un rapport JSON. Les mises à jour et les exports de rapports se font un par un pour éviter les écritures simultanées. Si le CSV est enregistré et que l’export JSON échoue, FlacCompagnon indique les deux résultats. Le JSON conserve les résultats d’analyse et l’ordre affiché des pistes. Un glisser-déposer dans FlacCompagnon permet de le rouvrir directement. Les lignes identiques sont regroupées. Si deux lignes pour le même chemin contiennent des mesures différentes, le rapport est refusé et le message indique le chemin concerné. Si vous ajoutez ensuite les fichiers audio, FlacCompagnon actualise les mesures faites avec un ancien décodeur pour les profils concernés de WavPack flottant, d’ALAC multicanal et de DSD. Le niveau sonore mesuré pour l’album reste associé à la liste pendant la session. Enregistrer un rapport conserve la mesure dans le JSON. La colonne `album_integrated_lufs` du CSV reste vide quand la mesure manque. Aède peut réutiliser une mesure JSON qui correspond à l’album pour la lecture normalisée dans Phémios. L’ajout de pistes invalide les anciennes mesures des albums concernés. La réanalyse d’une piste invalide aussi les mesures qui l’incluent encore après sa relocalisation. Utilisez **Measure Album Loudness** pour les recalculer.

| Format | Contenu                                                                                                                                                                                                                                                                             |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSV    | Une ligne par piste avec une sélection de mesures et de verdicts dans un ordre de colonnes fixe.                                                                                                                                                                                    |
| JSON   | Rapport réouvrable avec les caractéristiques des fichiers, les mesures structurées, les contrôles sélectionnés, le détail des alertes, les empreintes et le niveau sonore des albums mesurés. Les mesures PCM et stéréo de la vue avancée y figurent lorsqu’elles sont disponibles. |
| PDF    | Sélection de résultats et de graphiques pour la lecture et l’impression. Le rolloff figure sur la page de chaque piste où il est disponible.                                                                                                                                        |

Le CSV laisse vides les indicateurs de détection, les résultats d’écrêtage et les compteurs d’événements pour les contrôles non demandés ou les fichiers dont le décodage a échoué. Un décompte mesuré à zéro reste à `0`. Une piste entièrement silencieuse n’a pas de crête finie en décibels. Les deux cellules de crête en décibels restent donc vides.

En cas d’échec de l’analyse, `status` indique `Error` et `analysis_error` en précise la cause. La fréquence d’échantillonnage, le nombre de canaux et la durée restent vides si ces informations manquent. La vue détaillée masque la durée inconnue. La barre du bas affiche **≥** devant une durée partielle et uniquement la taille si toutes les durées sont inconnues.

Le tableau de résultats, l’inspecteur et la comparaison A/B affichent un tiret pour les mesures d’écrêtage indisponibles.

Pour **Impulses** et **Dropouts**, un zéro mesuré est trié avec les autres nombres. Les contrôles ignorés ou indisponibles restent en fin de liste dans les deux sens de tri.

Le CSV laisse `transcoding` et `lattice_score` vides quand la recherche AAC/MP3 ne donne aucun résultat, notamment à 96 kHz. Une recherche terminée sans détection affiche `false`. Si seul l’en-tête d’une piste DSD a été vérifié, le badge reste non vérifié, le statut est `Not analyzed` et les indicateurs de détection restent vides.

Les colonnes du CSV gardent le même ordre d’un export à l’autre. En fin de ligne figurent le nombre d’échantillons par canal, les extrêmes PCM signés, la crête PCM brute calculée à partir de ces extrêmes, le ratio Side/Mid global et son état, les énergies Mid et Side ainsi que les estimations du bruit de fond et du débit, la base de cette estimation, puis `transcode_signatures`, `aac_confidence` et `analysis_error`. Les cellules restent vides quand la mesure manque. L’[état du Side/Mid](stereo-balance.md#side-mid-sur-toute-la-bande) distingue un ratio fini, des canaux identiques et une annulation exacte en mono. Le JSON inclut aussi le nombre d’échantillons écrêtés, la couverture des contrôles, le détail des alertes et les chemins complets.

Le CSV et le JSON enregistrent les résultats de l’analyse. Les tags et les pochettes sont relus dans les fichiers audio. Les images du spectrogramme et de la forme d’onde ainsi que les annotations de l’inspecteur ont leur propre stockage et leurs propres exports. Pour les mesures d’un passage zoomé, consultez la ligne de mesure de l’inspecteur.

Dans le PDF, **Bandwidth for bitrate** indique **Not checked** quand la bande passante n’a pas pu être mesurée, notamment sur une piste silencieuse, ou quand la comparaison avec le débit du codec avec perte est indisponible. **Normal** indique que la mesure est cohérente avec le débit.

**Clipped samples** affiche un tiret quand l’écrêtage n’a pas été demandé ou n’a pas pu être mesuré. Un décompte mesuré à zéro reste à `0`.

Déposez un rapport JSON dans le [lecteur web](https://craft-and-code.github.io/FlacCompagnon/report.html) pour le lire dans le navigateur. Les badges de qualité et de détection ainsi que le bouclier MD5 FLAC apparaissent à côté du titre selon les données du rapport. Dans **Résultats d’analyse complets → Source et intégrité**, vous pouvez consulter le résultat du contrôle MD5 et copier les empreintes du fichier.

Le M3U étendu attend la lecture des tags en cours, ramène leurs libellés sur une seule ligne et utilise le nom du fichier si le titre est vide ou indisponible. Si un chemin de fichier contient un saut de ligne, FlacCompagnon le signale et conserve la playlist qui existe déjà à cet emplacement.

Pour les traitements automatisés, consultez aussi [Utiliser la CLI](cli.md). Elle permet les mêmes analyses depuis un terminal et peut écrire ce même format JSON. Lors d’un export automatisé, vérifiez le code de sortie en plus du rapport.

La taille des rapports JSON est limitée à 64 Mio à l’import comme à l’export. FlacCompagnon enregistre les gros rapports JSON sans indentation si cela permet de respecter la limite. Les rapports importés doivent être des fichiers ordinaires. La mise à jour d’un rapport ouvert conserve son nom exact, y compris si son extension est écrite `.JSON`. Les exports de rapports, playlists et images remplacent leur destination de façon atomique et refusent les liens symboliques.

FlacCompagnon vérifie la présence des pistes à chaque ouverture d’un rapport. L’ajout ou le retrait d’autres lignes conserve le signalement des fichiers introuvables. Le nouveau chemin d’une piste renommée doit être libre sur le disque et dans la liste, y compris parmi les pistes introuvables. Utilisez le contrôle de présence pour actualiser leur statut ou **Locate** pour les rechercher dans un autre dossier. La recherche compare les noms de fichiers et les suffixes de dossiers, pas les empreintes audio : les correspondances ambiguës ou aboutissant à un fichier déjà associé à une autre ligne restent introuvables. Pour vérifier les anciennes mesures, retirez chaque ligne relocalisée puis ajoutez de nouveau le fichier pour l’analyser.

Les rapports enregistrent la révision du décodeur utilisée pour les mesures. Les anciens rapports restent lisibles ; leur réutilisation automatique par le CLI demande une nouvelle analyse des WavPack flottants et ALAC multicanaux concernés par une correction du décodeur.
