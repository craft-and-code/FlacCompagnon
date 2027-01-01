import { reportTranslate } from "../../site/report-copy.js";
import { reportRenderer } from "../../site/report-render.js";
import { mountAnalyzer } from "./Analyzer.tsx";

const locale = navigator.language.startsWith("fr") ? "fr" : "en";
document.documentElement.lang = locale;
document.title = (locale === "fr" ? "Analyse FLAC" : "FLAC analysis") + " · FlacCompagnon";
mountAnalyzer(
  document.getElementById("root"),
  locale,
  reportRenderer(locale, reportTranslate(locale, "local")),
);
