import { reportTranslate } from "../../site/report-copy.js";
import { reportRenderer } from "../../site/report-render.js";
import { mountAnalyzer } from "./Analyzer.tsx";

const root = document.getElementById("root");
const locale = (root.dataset.locale ?? navigator.language).startsWith("fr") ? "fr" : "en";
document.documentElement.lang = locale;
if (!root.dataset.locale)
  document.title = (locale === "fr" ? "Analyse FLAC" : "FLAC analysis") + " · FlacCompagnon";
mountAnalyzer(
  root,
  locale,
  reportRenderer(locale, reportTranslate(locale, "local")),
  { home: root.dataset.home, report: root.dataset.report },
);
