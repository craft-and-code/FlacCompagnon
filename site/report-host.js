import { reportTranslate } from "./report-copy.js";
import { createReportImport } from "./report-import.js";
import { reportRenderer } from "./report-render.js";
import { parseAnalysisDocument } from "./vendor/phemios-analysis/flac-analysis-report.js";

export function createReportHost(locale) {
  const translate = reportTranslate(locale);
  return {
    french: locale === "fr",
    translate,
    reportImport: createReportImport,
    parse: parseAnalysisDocument,
    render: reportRenderer(locale, translate),
  };
}
