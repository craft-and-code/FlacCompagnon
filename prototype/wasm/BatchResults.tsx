import { IconButton, SearchInput } from "@phemios/ui";
import { AudioLines, Search } from "lucide-solid";
import { createMemo, createSignal, Show } from "solid-js";
import { ResultsGrid } from "../../src/components/ResultsGrid";
import { ResultFilterMenu } from "../../src/components/ResultFilterMenu";
import { isInspectionClick, ResultValues } from "../../src/components/ResultValues";
import { resultFilterKey } from "../../src/components/resultFilters";
import { browserColumns } from "./columns";
import type { GridRowProps } from "../../src/components/TableRows";
import type { ListedFile } from "../../src/components/tableSort";
import type { TableScrollHandle } from "../../src/components/useTableWindow";
import { useResultView } from "../../src/components/useResultView";
import type { Finding } from "../../src/inspection/evidence";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import { useLanguage } from "../../src/inspection/translation";
import type { SavedViews } from "./AnalyzedTrack";
import { AnalysisProgress } from "./AnalysisProgress";
import { BatchInspector } from "./BatchInspector";
import type { useBatch } from "./useBatch";
import "./BatchResults.css";

export function BatchResults(props: {
  job: ReturnType<typeof useBatch>;
  views: SavedViews;
  render: RenderReport;
}) {
  const t = useLanguage();
  const columns = browserColumns(t);
  const view = useResultView(props.job.rows, {
    // The full relative path disambiguates names from different subfolders.
    extraFields: (file) => [file.path],
  });
  const scroll = { current: null as TableScrollHandle | null };
  const [selected, select] = createSignal<string>();
  const [opened, open] = createSignal<{ path: string; finding?: Finding }>();
  const completed = createMemo(() => new Map(props.job.results().map((item) => [item.path, item])));
  const playable = createMemo(() => {
    const ready = completed();
    return view.displayedFiles().flatMap((file) => ready.get(file.path) ?? []);
  });
  const duplicates = createMemo(() => {
    const names = new Set<string>(),
      repeated = new Set<string>();
    for (const file of props.job.rows()) {
      if (names.has(file.file_name)) repeated.add(file.file_name);
      names.add(file.file_name);
    }
    return repeated;
  });
  function inspect(path: string, finding?: Finding) {
    if (!completed().has(path)) return;
    select(path);
    open({ path, finding });
  }
  function close() {
    const path = opened()?.path;
    open(undefined);
    if (path) scroll.current?.scrollToPath(path);
  }

  function Row(row: GridRowProps<ListedFile>) {
    // Some browsers deliver "click" as a MouseEvent without pointerType.
    let touch = false;
    const path = row.file.path;
    const ready = () => completed().has(path);
    const waiting = () => "unmeasured" in row.file && !row.file.error;
    const status = () => {
      if (props.job.cancelled()) return t("Cancelled", "Annulée");
      const progress = props.job.progress();
      if (!progress) return t("Not analyzed", "Non analysée");
      return progress.path === path
        ? t("Analyzing…", "Analyse en cours…")
        : t("Waiting", "En attente");
    };
    return (
      <tr
        data-path={path}
        aria-rowindex={row.rowIndex}
        classList={{ selected: selected() === path }}
        onPointerDown={(event) => {
          touch = event.pointerType === "touch";
        }}
        onClick={(event) => {
          if (!isInspectionClick(event)) return;
          select(path);
          if (touch) inspect(path);
        }}
        onDblClick={(event) => {
          if (isInspectionClick(event)) inspect(path);
        }}
      >
        <td class="batch-open">
          <IconButton
            icon={<AudioLines size={16} />}
            size="row"
            label={t("Open advanced analysis", "Ouvrir l’analyse avancée") + " · " + path}
            disabled={!ready()}
            onClick={() => inspect(path)}
          />
        </td>
        <td class="fname" title={path}>
          {duplicates().has(row.file.file_name) ? path : row.file.file_name}
          <Show when={!row.columns.length && !ready()}> · {row.file.error || status()}</Show>
        </td>
        <Show
          when={!waiting()}
          fallback={
            row.columns.length > 0 && (
              <td class="c-muted" colSpan={row.columns.length}>
                {status()}
              </td>
            )
          }
        >
          <ResultValues
            file={row.file}
            columns={row.columns}
            filterControls={view.resultFilter}
            onInspect={(finding) => inspect(path, finding)}
          />
        </Show>
      </tr>
    );
  }
  return (
    <section class="batch-results">
      <div class="inspect-line batch-tools">
        <div class="inspect-actions">
          <h2>{t("Results", "Résultats")}</h2>
          <span class="batch-count" aria-live="polite">
            {view.displayedFiles().length === props.job.rows().length
              ? props.job.rows().length +
                " " +
                (props.job.rows().length === 1 ? t("track", "piste") : t("tracks", "pistes"))
              : view.displayedFiles().length + " / " + props.job.rows().length}
          </span>
        </div>
        <div class="batch-state">
          <Show
            when={props.job.progress()}
            fallback={
              <Show
                when={!props.job.cancelled()}
                fallback={<p role="status">{t("Analysis cancelled.", "Analyse annulée.")}</p>}
              >
                <span class="batch-hint">
                  {t(
                    "Double-click a track to inspect it.",
                    "Double-cliquez sur une piste pour l’examiner.",
                  )}
                </span>
                <span class="batch-tap">
                  {t("Tap a track to inspect it.", "Touchez une piste pour l’examiner.")}
                </span>
              </Show>
            }
          >
            <AnalysisProgress job={props.job} />
          </Show>
        </div>
        <div class="batch-search">
          <label>
            <Search size={16} aria-hidden="true" />
            <SearchInput
              placeholder={t("Filter…", "Filtrer…")}
              aria-label={t("Filter tracks", "Filtrer les pistes")}
              value={view.searchQuery()}
              onInput={(event) => view.setSearchQuery(event.currentTarget.value)}
            />
          </label>
          <ResultFilterMenu
            filters={view.resultFilters}
            onClear={view.clearResultFilters}
            disabled={false}
          />
        </div>
      </div>
      <ResultsGrid
        files={props.job.rows()}
        displayedFiles={view.displayedFiles()}
        filterKey={resultFilterKey(view.searchQuery(), view.resultFilters)}
        sort={view.sort()}
        onSortChange={view.onSortChange}
        readOnlyColumns={columns}
        row={Row}
        scrollRef={scroll}
      />
      <Show when={opened()}>
        {(request) => (
          <BatchInspector
            tracks={playable()}
            request={request()}
            navigate={inspect}
            close={close}
            views={props.views}
            render={props.render}
          />
        )}
      </Show>
    </section>
  );
}
