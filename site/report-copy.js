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

export function reportTranslate(locale) {
  return (message, ...parameters) => {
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
