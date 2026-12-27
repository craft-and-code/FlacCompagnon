# Source PCM dans un fichier DSD

Cette analyse recherche une frontière de Nyquist PCM nette dans le contenu DSF ou DFF décodé. Le DSD natif présente généralement une remontée progressive du bruit sigma-delta au-dessus de l’audible ; un DSD créé depuis du PCM à 44,1 ou 48 kHz peut conserver une coupure nette à la limite de sa source. Un résultat positif alimente la détection DSD `Upsampled`.

## Calcul

FFmpeg décode le DSD en PCM flottant. Le spectre moyen déjà produit par l’analyse en continu sert à comparer les bandes autour des deux frontières :

| Frontière | Bande inférieure | Bande supérieure |
| --------- | ---------------- | ---------------- |
| 22,05 kHz | 20,05–21,85 kHz  | 22,35–24,05 kHz  |
| 24 kHz    | 22,0–23,8 kHz    | 24,3–26,0 kHz    |

La bande inférieure doit contenir une énergie supérieure à −80 dB par rapport à la crête spectrale. La différence entre les niveaux moyens inférieur et supérieur doit atteindre 30 dB. Si les deux frontières satisfont la règle, la plus forte chute est retenue.

Le seuil de 30 dB vient d’une calibration du projet : environ 3 dB pour le signal synthétique natif de référence, contre environ 50 dB après limitation à 44,1 kHz puis conversion delta-sigma.

## Interprétation et limites

Le résultat établit cette signature spectrale compatible avec du PCM, pas toutes les étapes de production. Filtres de conversion, absence d’énergie près de la frontière, mise en forme du bruit, filtrage ultérieur et bruit ajouté peuvent masquer ou imiter une coupure. Des signaux identiques ne permettent pas de distinguer des histoires différentes.

Sans FFmpeg utilisable ou si le décodage échoue, aucune analyse de contenu n’est disponible. Un en-tête DSF/DFF valide fournit encore les informations du conteneur.

Si seul l’en-tête a pu être vérifié, le badge de format indique **unverified** et l’authenticité reste indisponible. La CLI et le CSV indiquent `Not analyzed`. La règle s’applique aussi aux rapports rouverts.

## Vérification

```sh
cargo test -p flaccompagnon-core dsd::spectral
cargo test -p flaccompagnon-core pipeline::dsd
```

Utilisez du DSD de provenance connue avec FFmpeg installé. Un simple ton PCM converti en DSD teste le chemin de traitement, mais ne représente pas une référence de DSD natif musical.

## Décodeur natif en préparation

Le profil DSD64/128 mono/stéréo en préparation utilise le décodeur Rust partagé d’Aède sans FFmpeg. Les mesures conservent une large bande à 352,8/705,6 kHz PCM, indépendamment du filtrage d’écoute à 30 kHz. La réponse du filtre diffère du décodeur historique : les signaux synthétiques vérifient les niveaux et la conservation des ultrasons ; les comparaisons sur une bibliothèque réelle restent nécessaires. Une publication coordonnée du socle Aède et de FlacCompagnon doit précéder l’activation dans les builds habituels. Les autres fréquences/configurations déjà gérées peuvent conserver leur décodeur externe optionnel ; DST et les images SACD ISO restent exclus.
