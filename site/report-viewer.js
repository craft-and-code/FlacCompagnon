import { createReportHost } from "./report-host.js";
import { mountReader } from "./inspection.js";

class ReportViewer extends HTMLElement {
  connectedCallback() {
    if (this.dispose) return;
    const locale = document.documentElement.lang === "fr" ? "fr" : "en";
    this.dispose = mountReader(this, createReportHost(locale));
  }

  disconnectedCallback() {
    this.dispose?.();
    this.dispose = undefined;
  }
}
customElements.define("flac-report-viewer", ReportViewer);
