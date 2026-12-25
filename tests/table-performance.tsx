// Browser fixture: real Solid controls and virtual table, without native IPC or audio.
import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { render } from "solid-js/web";
import { TopBar } from "../src/components/TopBar";
import { ResultsTable } from "../src/components/ResultsTable";
import type { TableScrollHandle } from "../src/components/useTableWindow";
import { nextSort, sortFiles, type SortState } from "../src/components/tableSort";
import { fileSearchFields, matchesSearch } from "../src/format";
import { fixtureFiles } from "./solid-ui-fixture";
import "../src/theme.css";
import "../src/shared.css";
import "../src/App.css";
import "../src/components/TagPanel.css";

const noop = () => {};
const params = new URLSearchParams(location.search);
const count = Number(params.get("count")) || 2000;
const width = Number(params.get("width")) || undefined;
const initial = fixtureFiles(count).map((file, index) => ({
  ...file,
  file_name: `${String(index).padStart(5, "0")} ${index % 100 === 0 ? "Zakk Wylde" : "Other Artist"}.flac`,
  error: index === count - 1 ? "Fixture decoding error" : null,
}));
function Fixture() {
  const [files, setFiles] = createSignal(initial);
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<SortState | null>(null);
  const [selected, setSelected] = createSignal<string[]>([]);
  const [editing, setEditing] = createSignal<string | null>(null);
  const [metrics, setMetrics] = createSignal("Ready");
  const [layout, setLayout] = createSignal("");
  const [renameLayout, setRenameLayout] = createSignal("");
  const tableRef: { current: TableScrollHandle | null } = { current: null };
  const empty = new Map(),
    missing = new Set<string>();
  let start = performance.now();
  const ordered = createMemo(() => {
    const ordering = sort();
    return ordering ? sortFiles(files(), ordering) : files();
  });
  const displayed = createMemo(() => query().trim()
    ? ordered().filter((file) => matchesSearch(fileSearchFields(file), query()))
    : ordered());
  function startRename(path: string) {
    if (!params.has("renameLayout")) return setEditing(path);
    const row = document.querySelector(`tr[data-path="${CSS.escape(path)}"]`)!;
    const table = row.closest(".table-wrap")!;
    const name = row.querySelector(".fname")!;
    const before = row.getBoundingClientRect();
    const beforeCell = name.getBoundingClientRect();
    const scrollTop = table.scrollTop;
    setEditing(path);
    requestAnimationFrame(() => {
      const after = row.getBoundingClientRect();
      const cell = name.getBoundingClientRect();
      const input = row.querySelector(".fname-input")!.getBoundingClientRect();
      const center = (rect: DOMRect) => rect.top + rect.height / 2;
      const stable =
        Math.abs(after.top - before.top) < 1 &&
        Math.abs(after.height - before.height) < 1 &&
        Math.abs(cell.left - beforeCell.left) < 1 &&
        Math.abs(cell.top - beforeCell.top) < 1 &&
        Math.abs(cell.height - beforeCell.height) < 1 &&
        Math.abs(center(cell) - center(input)) < 1 &&
        table.scrollTop === scrollTop;
      setRenameLayout(stable ? "Rename layout stable" : "Rename layout shifted");
    });
  }
  createEffect(
    on(
      () => [files(), query(), sort()],
      () => {
        let second = 0;
        const first = requestAnimationFrame(() => {
          second = requestAnimationFrame(() => {
            setMetrics(
              `${Math.round(performance.now() - start)} ms to paint; ${document.querySelectorAll("tr[data-path]").length} mounted rows`,
            );
            const toolbar = document.querySelector(".topbar")!;
            const rects = [...toolbar.querySelectorAll("button, input")].map((element) =>
              element.getBoundingClientRect(),
            );
            const lines = new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2)));
            setLayout(
              `${lines.size === 1 ? "one row" : "wrapped"}; ${toolbar.scrollWidth <= toolbar.clientWidth ? "all controls visible" : "OVERFLOW"}`,
            );
          });
        });
        onCleanup(() => {
          cancelAnimationFrame(first);
          cancelAnimationFrame(second);
        });
      },
    ),
  );
  return (
    <div id="app" style={{ width: width ? `${width}px` : undefined }}>
      <TopBar
        busy={false}
        exportBusy={false}
        hasReport
        selectionEnabled
        searchQuery={query()}
        resultFilters={[]}
        onClearResultFilters={noop}
        selectedCount={selected().length}
        onSearchChange={(value) => {
          start = performance.now();
          setQuery(value);
        }}
        onSelectAll={() => setSelected(files().map((file) => file.path))}
        onDeselectAll={() => setSelected([])}
        onInvertSelection={() =>
          setSelected(
            files()
              .filter((file) => !selected().includes(file.path))
              .map((file) => file.path),
          )
        }
        renumberBusy={false}
        renumberCount={selected().length}
        onRenumberTracks={noop}
        onPick={noop}
        onSave={noop}
        onExportPlaylist={noop}
        onReset={noop}
        onOpenConvert={noop}
        onRefreshPresence={noop}
        checkingPresence={false}
        missingCount={params.has("extraTools") ? 1 : 0}
        onRelocateMissing={noop}
        canUpdateReport={params.has("extraTools")}
        onUpdateReport={noop}
      />
      <div class="muted">
        {metrics()} · {layout()} · {selected().length} selected
        {renameLayout() && ` · ${renameLayout()}`}
      </div>
      <div>
        <button onClick={() => tableRef.current?.scrollToPath(files().at(-1)!.path)}>
          Jump to last row
        </button>
        <button onClick={() => tableRef.current?.scrollToPath(files()[0].path)}>
          Jump to first row
        </button>
      </div>
      <div class="main-row">
        {params.has("sidebar") && (
          <aside class="tag-panel" aria-label="Tag panel geometry">
            Tags
          </aside>
        )}
        <div class="main-col">
          <div class="results">
            <ResultsTable
              files={ordered()}
              displayedFiles={displayed()}
              filterKey={query()}
              scrollRef={tableRef}
              covers={empty}
              tags={empty}
              nowPlaying={null}
              selectedPaths={selected()}
              sort={sort()}
              onSortChange={(column) => setSort((value) => nextSort(value, column))}
              editingPath={editing()}
              renameBusy={false}
              trackActionsDisabled={false}
              missing={missing}
              onSelectRow={(path, event) =>
                setSelected(event.metaKey || event.ctrlKey ? [...selected(), path] : [path])
              }
              onStartRename={startRename}
              onCancelRename={() => setEditing(null)}
              onSubmitRename={(path, stem) => {
                setFiles((previous) =>
                  previous.map((file) =>
                    file.path === path ? { ...file, file_name: `${stem}.flac` } : file,
                  ),
                );
                setEditing(null);
              }}
              onReorder={(setFilesOrder) =>
                setFiles((previous) =>
                  setFilesOrder.map((path) => previous.find((file) => file.path === path)!),
                )
              }
              onReveal={noop}
              onTogglePlay={noop}
              onDelete={(path) =>
                setFiles((previous) => previous.filter((file) => file.path !== path))
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
render(() => <Fixture />, document.getElementById("root")!);
