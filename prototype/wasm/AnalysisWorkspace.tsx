import { createSignal, For, Show } from "solid-js";
import { Button, CheckboxRow, IconButton } from "@phemios/ui";
import { AudioLines, FolderOpen, X } from "lucide-solid";
import { useLanguage } from "../../src/inspection/translation";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import { ReaderFrame } from "../../site/reader/ReaderFrame";
import type { useReader } from "../../site/reader/useReader";
import { isReportFile } from "../../site/report-import.js";
import { AnalysisProgress } from "./AnalysisProgress";
import { BatchResults } from "./BatchResults";
import { picked, dropped, type Input } from "./inputs";
import { useBatch } from "./useBatch";
import { AnalyzedTrack, type SavedViews } from "./AnalyzedTrack";

export function AnalysisWorkspace(props: {
  report: RenderReport;
  reader: ReturnType<typeof useReader>;
}) {
  const t = useLanguage();
  const job = useBatch(t);
  const views: SavedViews = new WeakMap();
  const [full, setFull] = createSignal(true);
  const loaded = () => job.isBatch() || !!job.progress() || !!job.current();
  let files!: HTMLInputElement, folder!: HTMLInputElement;
  let picker!: HTMLDialogElement;
  const folders = "webkitdirectory" in document.createElement("input");
  function openSelection(
    files: File[],
    scan: (signal: AbortSignal) => Input[] | Promise<Input[]>,
    fromFolder = false,
  ) {
    if (!fromFolder && files.some(isReportFile)) props.reader.open(files);
    else {
      props.reader.clear();
      void job.start(scan, full(), fromFolder);
    }
  }
  function choose(input: HTMLInputElement) {
    const selection = Array.from(input.files ?? []);
    input.value = "";
    if (selection.length) openSelection(selection, () => picked(selection), input === folder);
  }
  function drop(data: DataTransfer) {
    openSelection(Array.from(data.files), (signal) => dropped(data, signal));
  }
  function clear() {
    props.reader.clear();
    job.clear();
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
    <ReaderFrame
      title={t(
        "Drop FLAC files, a folder or a JSON report here",
        "Déposez des fichiers FLAC, un dossier ou un rapport JSON ici",
      )}
      hint={t(
        "or click to browse · Subfolders included",
        "ou cliquez pour parcourir · Sous-dossiers inclus",
      )}
      browse={() => (folders ? picker.showModal() : files.click())}
      loaded={loaded()}
      drop={drop}
    >
      <input
        ref={files}
        hidden
        type="file"
        multiple
        accept=".flac,audio/flac,.json,application/json"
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
              {t("Select files or a folder", "Choisir des fichiers ou un dossier")}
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
          <Show
            when={
              loaded() ||
              job.cancelled() ||
              job.errors().length ||
              props.reader.busy() ||
              props.reader.error()
            }
          >
            <IconButton
              label={t("Clear all", "Tout effacer")}
              tone="close"
              icon={<X size={18} />}
              onClick={clear}
            />
          </Show>
        </div>
      </div>
      <Show when={props.reader.busy()}>
        <p role="status">{t("Reading locally…", "Lecture locale…")}</p>
      </Show>
      <Show when={props.reader.error()}>{(error) => <p role="alert">{error()}</p>}</Show>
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
  );
}
