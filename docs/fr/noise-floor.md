# Estimation du bruit de fond

Dans la vue avancée, **Noise floor estimate** donne le niveau RMS approximatif, en dBFS, des passages les plus calmes que l’on peut mesurer. On peut y trouver du bruit ambiant, du souffle de bande, du dither, une fin de note, de la réverbération ou un passage musical volontairement calme. Le résultat décrit le fichier fourni. La mesure du bruit propre d’un enregistreur ou d’un convertisseur demande une source et des conditions contrôlées.

## Calcul

FlacCompagnon découpe le PCM décodé en fenêtres complètes d’une demi-seconde, sans recouvrement. Il soustrait la moyenne de chaque canal dans la fenêtre, calcule la puissance moyenne sur les échantillons et les canaux, puis la convertit en dBFS. Le calcul est sans pondération et couvre toute la bande décodée. Il additionne les puissances des canaux pour conserver les signaux qui s’annuleraient dans un mélange mono. La dernière fenêtre incomplète est écartée.

Une fenêtre est admissible si sa puissance est positive et qu’au moins 90 % de ses trames contiennent un échantillon non nul sur au moins un canal. Le silence numérique, un décalage continu constant et les passages remplis de zéros sont ainsi écartés. Dès 20 fenêtres admissibles, FlacCompagnon prend leur dixième percentile par rang et affiche la valeur si elle se situe au moins 20 dB sous le niveau médian. Ces seuils de couverture et d’écart sont des conventions prudentes propres à cette mesure. Un extrait court ou une piste de niveau régulier peut donc afficher **Cannot estimate** même s’il contient du bruit audible.

Le CSV indique l’estimation dans `noise_floor_dbfs`. La cellule reste vide quand aucune estimation n’est disponible.

## Rapport JSON

L’objet facultatif `noise_floor` conserve la valeur et les données de calcul. Exemple mesuré :

```json
{
  "noise_floor": {
    "window_secs": 0.5,
    "complete_windows": 100,
    "eligible_windows": 96,
    "quiet_percentile_dbfs": -63.25,
    "median_dbfs": -18.0,
    "estimate_dbfs": -63.25
  }
}
```

Les champs `quiet_percentile_dbfs`, `median_dbfs` et `estimate_dbfs` valent `null` si moins de 20 fenêtres sont admissibles. Si le nombre de fenêtres suffit mais que les niveaux restent proches, seuls les percentiles sont renseignés. L’objet est absent si le contrôle a été ignoré ou si le rapport est antérieur à son ajout. Pour actualiser un ancien rapport, relancez l’analyse des fichiers avec **Noise floor estimate** activé. Dans la CLI, ce contrôle se nomme `noise-floor`.

## Vérification

`cargo test -p flaccompagnon-core noise_floor` couvre des niveaux RMS connus, le décalage continu, l’opposition des canaux, un signal régulier, les extraits courts et les fenêtres remplies de zéros. La mesure est descriptive et reste indépendante des verdicts d’authenticité et de qualité.
