import { Button, IconButton } from "@phemios/ui";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-solid";
import { createMemo, onCleanup, onMount, Show } from "solid-js";
import type { Finding } from "../../src/inspection/evidence";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import { useLanguage } from "../../src/inspection/translation";
import { AnalyzedTrack, type SavedViews } from "./AnalyzedTrack";
import type { Completed } from "./useBatch";
import "./BatchInspector.css";

export function BatchInspector(props: {
  tracks: Completed[];
  request: { path: string; finding?: Finding };
  navigate: (path: string) => void;
  close: () => void;
  views: SavedViews;
  render: RenderReport;
}) {
  const t = useLanguage();
  let dialog!: HTMLDialogElement;
  const index = createMemo(() =>
    props.tracks.findIndex((item) => item.path === props.request.path),
  );
  const active = createMemo(() => props.tracks[index()]);
  const findingRequest = createMemo(() => {
    const finding = props.request.finding;
    return finding ? { finding } : undefined;
  });
  function move(delta: number) {
    const next = props.tracks[index() + delta];
    if (!next) return;
    props.navigate(next.path);
    dialog.scrollTop = 0;
  }
  // The modal keeps the table mounted and the browser restores keyboard focus
  // on close. A new track only replaces the signal and report inside it.
  onMount(() => {
    dialog.showModal();
    // The browser may scroll while focusing a control in the new dialog.
    // Only an explicit finding should start the reader down at the graph.
    if (!props.request.finding) dialog.scrollTop = 0;
  });
  onCleanup(() => dialog.close());
  return (
    <dialog
      ref={dialog}
      class="batch-inspector"
      aria-label={t("Advanced analysis", "Analyse avancée")}
      onClose={props.close}
    >
      <div class="inspect-line batch-nav">
        <Button icon={<ArrowLeft />} onClick={() => dialog.close()}>
          {t("Back to table", "Retour au tableau")}
        </Button>
        <div class="inspect-actions">
          <IconButton
            label={t("Previous track", "Piste précédente")}
            icon={<ChevronLeft size={18} />}
            disabled={index() < 1}
            onClick={() => move(-1)}
          />
          <span>
            {index() + 1} / {props.tracks.length}
          </span>
          <IconButton
            label={t("Next track", "Piste suivante")}
            icon={<ChevronRight size={18} />}
            disabled={index() + 1 >= props.tracks.length}
            onClick={() => move(1)}
          />
        </div>
      </div>
      <Show when={active()} keyed>
        {(item) => (
          <AnalyzedTrack
            file={item.file}
            item={item}
            views={props.views}
            findingRequest={findingRequest()}
            render={props.render}
          />
        )}
      </Show>
    </dialog>
  );
}
