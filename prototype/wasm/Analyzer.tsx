import "@phemios/ui/tokens.css";
import { createSignal, For, Show } from "solid-js";
import { render } from "solid-js/web";
import { Button, CheckboxRow, IconButton } from "@phemios/ui";
import { AudioLines, FolderOpen, LockKeyhole, X } from "lucide-solid";
import { Language, useLanguage } from "../../src/inspection/translation";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import { AnalysisProgress } from "./AnalysisProgress";
import { BatchResults } from "./BatchResults";
import { ReaderFrame } from "../../site/reader/ReaderFrame";
import { picked, dropped } from "./inputs";
import { useBatch } from "./useBatch";
import { AnalyzedTrack, type SavedViews } from "./AnalyzedTrack";
import logo from "../../site/assets/logo.svg";
import "../../src/shared.css";
import "../../src/inspection/inspection.css";
import "../../src/fieldFocus.css";
import "../../site/reader/inspection.css";
import "../../site/styles.css";
import "../../site/vendor/phemios-analysis/flac-analysis-report.css";
import "../../site/report-viewer.css";
import "./Analyzer.css";

type AnalyzerLinks = { home?: string; report?: string };

export function mountAnalyzer(
  root: HTMLElement,
  locale: string,
  report: RenderReport,
  links: AnalyzerLinks = {},
) {
  return render(
    () => (
      <Language.Provider value={(en, fr) => (locale === "fr" ? fr : en)}>
        <Analyzer report={report} links={links} />
      </Language.Provider>
    ),
    root,
  );
}

function Analyzer(props: { report: RenderReport; links: AnalyzerLinks }) {
  const t = useLanguage();
  const job = useBatch(t);
  const views: SavedViews = new WeakMap();
  const [full, setFull] = createSignal(true);
  const loaded = () => job.isBatch() || !!job.progress() || !!job.current();
  let files!: HTMLInputElement, folder!: HTMLInputElement;
  let picker!: HTMLDialogElement;
  const folders = "webkitdirectory" in document.createElement("input");
  function choose(input: HTMLInputElement) {
    const selection = Array.from(input.files ?? []);
    input.value = "";
    if (selection.length) void job.start(() => picked(selection), full(), input === folder);
  }
  function open(input: HTMLInputElement) {
    // Keep the native chooser in the same user gesture as the button click.
    if (picker?.open) picker.close();
    input.click();
  }
  function SourceActions() {
    return (
      <div class="inspect-actions">
        <Button icon={<AudioLines />} onClick={() => open(files)}>
          {t("Open files", "Ouvrir des fichiers")}
        </Button>
        <Show when={folders}>
          <Button icon={<FolderOpen />} onClick={() => open(folder)}>
            {t("Open folder", "Ouvrir un dossier")}
          </Button>
        </Show>
      </div>
    );
  }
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
          <Show when={props.links.report}>
            {(report) => (
              <a class="nav-docs" href={report()}>
                {t("Open a report", "Ouvrir un rapport")}
              </a>
            )}
          </Show>
          <LockKeyhole size={15} aria-hidden="true" />
          {t("Local analysis", "Analyse locale")}
        </div>
      </header>
      <main class="report-page batch-page">
        <h1>{t("Analyze FLAC files", "Analyser des fichiers FLAC")}</h1>
        <p class="lead">
          {t(
            "Check integrity and inspect the signal. Your files stay in this browser.",
            "Vérifiez l’intégrité et explorez le signal. Vos fichiers restent dans ce navigateur.",
          )}
        </p>
        <ReaderFrame
          title={t(
            "Drop FLAC files or a folder here",
            "Déposez des fichiers FLAC ou un dossier ici",
          )}
          hint={t(
            "or click to browse · Subfolders included",
            "ou cliquez pour parcourir · Sous-dossiers inclus",
          )}
          browse={() => (folders ? picker.showModal() : files.click())}
          loaded={loaded()}
          drop={(data) => void job.start((signal) => dropped(data, signal), full())}
        >
          <input
            ref={files}
            hidden
            type="file"
            multiple
            accept=".flac,audio/flac"
            onChange={(e) => choose(e.currentTarget)}
          />
          <input
            ref={(input) => {
              folder = input;
              input.webkitdirectory = true;
            }}
            hidden
            type="file"
            multiple
            onChange={(e) => choose(e.currentTarget)}
          />
          <Show when={folders && !loaded()}>
            <dialog
              class="batch-picker"
              ref={picker}
              aria-labelledby="batch-picker-title"
              onClick={(event) => {
                if (event.target === picker) picker.close();
              }}
            >
              <div class="inspect-line">
                <strong id="batch-picker-title">
                  {t("Select audio", "Choisir les sources audio")}
                </strong>
                <IconButton
                  label={t("Close", "Fermer")}
                  tone="close"
                  icon={<X size={18} />}
                  onClick={() => picker.close()}
                />
              </div>
              <SourceActions />
            </dialog>
          </Show>
          <div class="inspect-line batch-actions">
            <SourceActions />
            <div class="inspect-actions">
              <CheckboxRow
                checked={full()}
                disabled={!!job.progress()}
                onChange={(e) => setFull(e.currentTarget.checked)}
              >
                {t(
                  "Check authenticity (bit depth, upsampling, AAC/MP3)",
                  "Vérifier l’authenticité (profondeur, suréchantillonnage, AAC/MP3)",
                )}
              </CheckboxRow>
              <Show when={loaded() || job.cancelled() || job.errors().length}>
                <IconButton
                  label={t("Clear all", "Tout effacer")}
                  tone="close"
                  icon={<X size={18} />}
                  onClick={job.clear}
                />
              </Show>
            </div>
          </div>
          <Show when={!job.isBatch() && !job.progress()?.file}>
            <AnalysisProgress job={job} />
          </Show>
          <Show when={!job.isBatch() && job.cancelled()}>
            <p role="status">{t("Analysis cancelled.", "Analyse annulée.")}</p>
          </Show>
          <Show when={job.errors().length}>
            <div role="alert" class="batch-errors">
              <p>{job.errors()[0]}</p>
              <Show when={job.errors().length > 1}>
                <details>
                  <summary>
                    {t("Other errors", "Autres erreurs")} ({job.errors().length - 1})
                  </summary>
                  <For each={job.errors().slice(1)}>{(error) => <p>{error}</p>}</For>
                </details>
              </Show>
            </div>
          </Show>
          <Show when={job.isBatch()}>
            <BatchResults job={job} views={views} render={props.report} />
          </Show>
          <Show when={job.selectedFile()} keyed>
            {(file) => (
              <AnalyzedTrack
                file={file}
                item={job.current()}
                views={views}
                render={props.report}
                progress={<AnalysisProgress job={job} />}
                waitForProbe={
                  !job.current() && (!job.progress()?.stage || job.progress()?.stage === "probing")
                }
              />
            )}
          </Show>
        </ReaderFrame>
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
