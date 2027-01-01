import { Show } from "solid-js";
import { render } from "solid-js/web";
import { LockKeyhole } from "lucide-solid";
import { Language, useLanguage } from "../../src/inspection/translation";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import { ReportReader } from "../../site/reader/inspection";
import { useReader } from "../../site/reader/useReader";
import { createReportHost } from "../../site/report-host.js";
import { AnalysisWorkspace } from "./AnalysisWorkspace";
import logo from "../../site/assets/logo.svg";
import "../../site/styles.css";
import "../../site/vendor/phemios-analysis/flac-analysis-report.css";
import "../../site/report-viewer.css";
import "./Analyzer.css";

type AnalyzerLinks = { home?: string };

export function mountAnalyzer(
  root: HTMLElement,
  locale: string,
  report: RenderReport,
  links: AnalyzerLinks = {},
) {
  return render(
    () => (
      <Language.Provider value={(en, fr) => (locale === "fr" ? fr : en)}>
        <Analyzer locale={locale} report={report} links={links} />
      </Language.Provider>
    ),
    root,
  );
}

function Analyzer(props: { locale: string; report: RenderReport; links: AnalyzerLinks }) {
  const t = useLanguage();
  const host = createReportHost(props.locale);
  const reader = useReader(host, t);
  return (
    <>
      <header class="nav">
        <Show
          when={props.links.home}
          fallback={
            <div class="brand">
              <Brand />
            </div>
          }
        >
          {(home) => (
            <a class="brand" href={home()}>
              <Brand />
            </a>
          )}
        </Show>
        <div class="nav-right">
          <LockKeyhole size={15} aria-hidden="true" />
          {t("Local analysis", "Analyse locale")}
        </div>
      </header>
      <main class="report-page batch-page">
        <h1>{t("Analyze FLAC files", "Analyser des fichiers FLAC")}</h1>
        <p class="lead">
          {t(
            "Analyze FLAC files or open an analysis report. Your files stay in this browser.",
            "Analysez des FLAC ou ouvrez un rapport d’analyse. Vos fichiers restent dans ce navigateur.",
          )}
        </p>
        <Show
          when={reader.tracks().length}
          fallback={<AnalysisWorkspace report={props.report} reader={reader} />}
        >
          <ReportReader host={host} t={t} reader={reader} />
        </Show>
      </main>
    </>
  );
}

function Brand() {
  return (
    <>
      <img src={logo} width="28" height="28" alt="" />
      FlacCompagnon
    </>
  );
}
