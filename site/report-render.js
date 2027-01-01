import { mountAnalysisReport } from "./vendor/phemios-analysis/flac-analysis-report.js";

export function reportRenderer(locale, translate) {
  return (host, track) => {
    const view = mountAnalysisReport(host, {
      document: JSON.stringify(track),
      locale,
      translate,
    });
    return () => view.dispose();
  };
}
