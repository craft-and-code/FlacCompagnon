import english from "./vendor/phemios-analysis/english.js";

const errors = {
  "Choose one JSON report at a time.": "Choisissez un seul rapport JSON à la fois.",
  "Choose a JSON report exported by FlacCompagnon.":
    "Choisissez un rapport JSON exporté par FlacCompagnon.",
  "The report exceeds the 16 MiB limit.": "Le rapport dépasse la limite de 16 Mio.",
  "Unable to read this report.": "Impossible de lire ce rapport.",
};
const importedMatch =
  "Conforme dans le rapport ; le fichier actuel n’a pas été vérifié par Phémios.";

export function reportTranslate(locale, source = "import") {
  return (message, ...parameters) => {
    // The pinned viewer assumes a saved JSON report. A newly measured File
    // has no import step, even when its embedded audio MD5 is absent.
    if (source === "local") {
      if (message === "Rapport conservé · fichier actuel non vérifié")
        return locale === "fr" ? "Analyse locale" : "Local analysis";
      if (message === importedMatch)
        message = "L’audio décodé correspond à la signature enregistrée dans le FLAC.";
    }
    const text =
      message === importedMatch
        ? locale === "fr"
          ? "Conforme dans le rapport ; cette page ne revérifie pas le fichier audio actuel."
          : "Matching in the report; this page does not reverify the current audio file."
        : locale === "fr"
          ? (errors[message] ?? message)
          : (english[message] ?? message);
    return text.replace(/\{(\d+)\}/g, (match, index) =>
      index < parameters.length ? String(parameters[index]) : match,
    );
  };
}
