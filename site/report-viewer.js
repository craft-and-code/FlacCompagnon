import { createReportImport } from "./report-import.js";
import { reportTranslate } from "./report-copy.js";
import { reportRenderer } from "./report-render.js";
import { parseAnalysisDocument } from "./vendor/phemios-analysis/flac-analysis-report.js";
import { mountReader } from "./inspection.js";

class ReportViewer extends HTMLElement {
  connectedCallback() {
    if (this.dispose) return;
    const locale = document.documentElement.lang === "fr" ? "fr" : "en";
    const translate = reportTranslate(locale);
    this.dispose = mountReader(this, {
      french: locale === "fr",
      translate,
      reportImport: createReportImport,
      parse: parseAnalysisDocument,
      render: reportRenderer(locale, translate),
    });
  }

  disconnectedCallback() {
    this.dispose?.();
    this.dispose = undefined;
  }
}
customElements.define("flac-report-viewer", ReportViewer);
