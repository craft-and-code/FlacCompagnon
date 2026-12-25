# Estimation de dynamique DR

Le DR estime un facteur de crête : le rapport entre la crête des échantillons et le RMS des passages soutenus les plus forts. Il décrit la dynamique de niveau, indépendamment de l’origine du fichier ou de la normalisation du loudness.

## Niveaux de la piste entière

**Track RMS** mesure le niveau non pondéré de tous les échantillons décodés. Les canaux ont le même poids. Le calcul inclut les canaux muets, les pauses, la composante continue et le dernier bloc incomplet. **Crest factor** compare la plus grande amplitude absolue sur l’ensemble des canaux à ce RMS. La crête tient compte des valeurs flottantes qui dépassent la pleine échelle.

Le résumé de l’inspecteur reprend les seuils du DR. Il indique une **bonne plage dynamique** à partir de 12 dB, une **dynamique modérée** de 8 à moins de 12 dB et une **dynamique resserrée** sous 8 dB. Le facteur de crête indique l’écart entre le pic le plus haut et le niveau moyen de la piste. Si seul le facteur de crête est disponible, le résumé donne cet écart sans libellé de DR.

```text
Puissance = somme(échantillon²) / (trames × canaux)
RMS de la piste (dBFS) = 10 × log10(puissance)
Facteur de crête (dB) = 20 × log10(crête échantillon / √puissance)
```

Un sinus de crête 0,5 mesuré sur des périodes complètes donne un RMS de −9,03 dBFS et un facteur de crête de 3,01 dB. Ajouter la même durée de silence abaisse le RMS de 3,01 dB et augmente le facteur de crête de 3,01 dB. Le DR peut rester identique puisqu’il retient les blocs les plus forts.

Le contrôle **Dynamic range** fournit les deux mesures même sur une piste courte. Elles figurent dans **Levels & dynamics**, dans deux colonnes facultatives et sur chaque page de piste du PDF. Le CSV et le JSON utilisent `rms_dbfs` et `crest_factor_db`. Un silence numérique donne un RMS de −∞ dBFS et un facteur de crête indéfini. En cas de silence, de contrôle désactivé ou de mesure indisponible, l’application affiche un tiret, le CSV laisse les cases vides et le JSON indique `null`. Les anciens rapports peuvent omettre ces champs.

## Calcul

Le décodeur accumule l’énergie par blocs de 131 072 trames, soit environ trois secondes à 44,1 kHz. Un dernier bloc incomplet participe s’il atteint au moins un quart de cette longueur. Les 20 % de blocs les plus forts, arrondis au supérieur avec un minimum d’un bloc, sont moyennés.

```text
DR = 20 × log10(sample peak / RMS of loudest blocks)
```

La longueur est fixe en trames : à 96 kHz, elle correspond à environ 1,37 seconde. La mesure n’utilise donc pas une durée fixe à toutes les fréquences.

Le PCM flottant peut contenir des amplitudes supérieures à la pleine échelle. Le DR utilise leur crête réelle sans la plafonner à 1,0 : multiplier tout le signal par un gain constant ne change donc pas son facteur de crête.

## Interprétation

Une valeur plus grande indique un facteur de crête plus élevé dans les passages sélectionnés. L’interface utilise un repère vert à partir de 12 dB et un avertissement sous 8 dB. Ces couleurs ne prouvent ni la supériorité d’un mastering, ni du clipping ou une mauvaise qualité.

Silence, crête nulle ou RMS invalide donnent une absence de mesure. La crête est celle des échantillons, pas le [true peak](true-peak.md).

## Limites

Ce n’est pas le résultat officiel d’une version particulière de DR Meter, ni la LRA EBU. Les tailles de blocs, pondérations, portes et définitions de crête peuvent produire d’autres nombres. Les pistes courtes ont peu de blocs ; un événement isolé fort influence à la fois la crête et la sélection des blocs.

Utilisez le [LUFS intégré](integrated-loudness.md) pour le niveau du programme et la [LRA](loudness-range.md) pour sa variation dans le temps.

## Vérification

```sh
cargo test -p flaccompagnon-core analysis::analyzer
```

Des tests analytiques couvrent le facteur de crête de 3,0103 dB d’un sinus, y compris avec des crêtes flottantes de 0,9 et 1,8. Un autre test décrit indépendamment six blocs dont les 20 % les plus forts correspondent à deux blocs.

Comparez un sinus faible à une copie comportant une brève salve plus forte. Cette salve doit augmenter la crête davantage que le RMS des blocs forts, et donc augmenter le DR. Ce test illustre le calcul défini, sans établir de conformité à un logiciel externe.
