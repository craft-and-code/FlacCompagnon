import { batch, createMemo, createSignal, onCleanup } from "solid-js";
// The conversion panel's own session: which tracks/folders were imported
// into it (entirely separate from the main results table — dropping a file
// here never analyzes it), the chosen output format/bitrate/copy-others
// setting, and the busy/progress state of a running batch.
//
// Mirrors useAnalysis's shape (targets list, busy flag, progress label/
// percent) deliberately — the two features already read as siblings in the
// UI (a right-hand panel next to a left-hand one, both driven by a native
// file drop), so their hooks should feel like siblings too.
import { open } from "@tauri-apps/plugin-dialog";
import * as api from "../api";
import type {
  ConvertFormat,
  ConvertSettings,
  ConvertSource,
  ConvertSummary,
  FlacEffort,
  Progress,
} from "../types";
import { LatestRequest } from "./latestRequest";
import { useBatchCancellation } from "./useBatchCancellation";
export interface UseConvertPanelArgs {
  blocked: boolean;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function useConvertPanel(props: UseConvertPanelArgs) {
  const [panelOpen, setPanelOpen] = createSignal(false);
  // Each entry carries the folder its output layout is measured against, set
  // when it was imported. Selection and the rendered list stay keyed by
  // `path`, so only `convert()` ever looks at `base`.
  const [targets, setTargets] = createSignal<ConvertSource[]>([]);
  const [selected, setSelected] = createSignal<Set<string>>(new Set());
  const [format, setFormat] = createSignal<ConvertFormat>("flac");
  const [bitrateKbps, setBitrateKbps] = createSignal<number | null>(null);
  // Kept even while another format is picked, so switching away from FLAC and
  // back doesn't silently reset a choice the user made on purpose — same
  // reason `bitrateKbps` survives a switch to a lossless format.
  const [flacEffort, setFlacEffort] = createSignal<FlacEffort>("balanced");
  const [preserveModtime, setPreserveModtime] = createSignal(false);
  const [copyOthers, setCopyOthers] = createSignal(false);
  const [pendingImports, setPendingImports] = createSignal(0);
  const importing = () => pendingImports() > 0;
  let importGeneration = 0;
  const [busy, setBusy] = createSignal(false);
  const [choosingOutput, setChoosingOutput] = createSignal(false);
  const outputPicker = new LatestRequest();
  onCleanup(() => outputPicker.cancel());
  const outputSettings = createMemo<ConvertSettings>(() => ({
    format: format(),
    bitrate_kbps: bitrateKbps(),
    flac_effort: flacEffort(),
    preserve_modtime: preserveModtime(),
  }));
  const canConvert = () =>
    !props.blocked && !busy() && !choosingOutput() && !importing() && targets().length > 0;
  const [progressLabel, setProgressLabel] = createSignal("");
  const [progressPercent, setProgressPercent] = createSignal(0);
  const { cancelling, cancel, settle } = useBatchCancellation(busy, (message) =>
    props.onToast(message, "error"),
  );
  const [issues, setIssues] = createSignal<Pick<ConvertSummary, "errors" | "tag_warnings"> | null>(null);
  /// The panel's own × — always "close", never "toggle". Kept separate from
  /// `togglePanel` on purpose: a close button that reopens what it just shut
  /// would be absurd, however tempting the code reuse.
  const closePanel = () => {
    if (busy()) return;
    outputPicker.cancel();
    setPanelOpen(false);
  };
  /// The toolbar button opens *and* closes. A control that only ever opens
  /// leaves the user hunting for the × to undo a click they may have made by
  /// accident — and the button stays lit while the panel is up, which reads
  /// as something that should turn it back off.
  const togglePanel = () => {
    if (panelOpen()) closePanel();
    else setPanelOpen(true);
  };
  /// Imports `paths` — audio files, folders, or a mix — into the panel's list.
  ///
  /// Folders are expanded by the backend first (`api.listConvertSources`)
  /// rather than kept as one row. Keeping them whole made the panel's own
  /// count a lie the moment a folder was dropped ("1 track imported" for an
  /// album), and left the tracks inside it unselectable and unremovable
  /// individually. Everything in `targets` is therefore a real file.
  const addTargets = async (paths: string[]) => {
    if (paths.length === 0 || busy()) return;
    const generation = importGeneration;
    setPendingImports((count) => count + 1);
    try {
      const files = await api.listConvertSources(paths);
      if (generation !== importGeneration) return;
      if (files.length === 0) {
        props.onToast("No supported audio files in what you dropped.", "error");
        return;
      }
      setTargets((prev) => {
        const next = [...prev];
        const known = new Set(prev.map((track) => track.path));
        // Re-importing a listed track keeps the output layout it already has.
        for (const file of files) {
          if (!known.has(file.path)) {
            known.add(file.path);
            next.push(file);
          }
        }
        return next.length === prev.length ? prev : next;
      });
    } catch (error) {
      if (generation === importGeneration) props.onToast(String(error), "error");
    } finally {
      if (generation === importGeneration) setPendingImports((count) => count - 1);
    }
  };
  const removeTarget = (path: string) => {
    setTargets((prev) => prev.filter((t) => t.path !== path));
    setSelected((prev) => {
      if (!prev.has(path)) return prev;
      const next = new Set<string>(prev);
      next.delete(path);
      return next;
    });
  };
  const clearTargets = () => {
    // A folder walk from before Clear must not repopulate the list.
    importGeneration++;
    batch(() => {
      setPendingImports(0);
      setTargets([]);
      setSelected(new Set<string>());
    });
  };
  const toggleSelected = (path: string) => {
    setSelected((prev) => {
      const next = new Set<string>(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };
  const updateProgress = (p: Progress) => {
    if (!busy()) return;
    setProgressPercent(p.total > 0 ? Math.round((p.current / p.total) * 100) : 0);
    setProgressLabel(
      p.file
        ? `Converting ${Math.min(p.current + 1, p.total)}/${p.total} — ${p.file}`
        : `Converting ${p.total}/${p.total}`,
    );
  };
  /// Converts every imported track, or just the selected ones if any are
  /// selected — no explicit selection means "convert everything imported",
  /// per the panel's own "one click converts every title" design.
  const convert = async () => {
    if (!canConvert()) return;
    const listed = targets();
    const selection = selected();
    const effectiveTargets = selection.size
      ? listed.filter((track) => selection.has(track.path))
      : listed;
    const settings = outputSettings();
    const includeOthers = copyOthers();

    setChoosingOutput(true);
    const destination = await outputPicker.run(() => open({ directory: true, multiple: false }));
    setChoosingOutput(false);
    if (!destination.isCurrent()) return;
    if (destination.status === "error") {
      props.onToast(String(destination.error), "error");
      return;
    }
    if (destination.status !== "success" || typeof destination.value !== "string") return;
    if (props.blocked) {
      props.onToast("Wait for the current batch before converting.", "error");
      return;
    }
    if (importing()) {
      props.onToast("Wait for the track import to finish before converting.", "error");
      return;
    }
    if (
      listed !== targets() ||
      selection !== selected() ||
      settings !== outputSettings() ||
      includeOthers !== copyOthers()
    ) {
      props.onToast("The conversion list or settings changed. Start conversion again.", "error");
      return;
    }
    setBusy(true);
    setProgressLabel("Converting…");
    setProgressPercent(0);
    setIssues(null);
    try {
      const summary = await api.convertFiles(
        effectiveTargets, destination.value, settings, includeOthers,
      );
      const tagged = summary.tag_warnings.length;
      const copyIncomplete = summary.errors.length > summary.failed;
      if (summary.errors.length > 0 || tagged > 0) setIssues(summary);
      props.onToast(
        `Converted ${summary.converted}/${summary.total}` +
          (summary.copied > 0 ? `, ${summary.copied} file(s) copied` : "") +
          (summary.failed > 0 ? ` — ${summary.failed} failed` : "") +
          (copyIncomplete ? " — companion copy incomplete" : "") +
          (tagged > 0 ? ` — ${tagged} without tags` : "") +
          ` → ${summary.output_root}`,
        summary.errors.length > 0 ? "error" : "info",
      );
    } catch (e) {
      if (String(e) === "cancelled") {
        props.onToast("Conversion cancelled.");
      } else {
        props.onToast(String(e), "error");
      }
    } finally {
      await settle(() => setBusy(false));
    }
  };
  return {
    get open() {
      return panelOpen();
    },
    closePanel,
    togglePanel,
    get targets() {
      return targets();
    },
    get selected() {
      return selected();
    },
    get format() {
      return format();
    },
    get bitrateKbps() {
      return bitrateKbps();
    },
    get flacEffort() {
      return flacEffort();
    },
    get preserveModtime() {
      return preserveModtime();
    },
    get copyOthers() {
      return copyOthers();
    },
    get importing() {
      return importing();
    },
    get busy() {
      return busy();
    },
    get canConvert() {
      return canConvert();
    },
    get cancelling() {
      return cancelling();
    },
    get issues() {
      return issues();
    },
    get progressLabel() {
      return cancelling() ? "Cancelling…" : progressLabel();
    },
    get progressPercent() {
      return progressPercent();
    },
    setFormat,
    setBitrateKbps,
    setFlacEffort,
    setPreserveModtime,
    setCopyOthers,
    addTargets,
    removeTarget,
    clearTargets,
    toggleSelected,
    updateProgress,
    convert,
    cancel,
  };
}
