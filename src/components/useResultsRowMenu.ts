import { createSignal } from "solid-js";
import { playbackActionLabel } from "../format";
import { desktopPlatform } from "../platform";
import type { ResultsTableProps } from "./ResultsTable";
import type { RowMenuItem } from "./RowMenu";

const revealLabels = {
  macos: "Show in Finder",
  windows: "Show in File Explorer",
  other: "Show in Folder",
};

type Props = Pick<
  ResultsTableProps,
  | "editingPath"
  | "files"
  | "missing"
  | "nowPlaying"
  | "onCompareSelectedFiles"
  | "onCopyPaths"
  | "onDelete"
  | "onGeneratePdf"
  | "onInspect"
  | "onRevealPaths"
  | "onSelectRow"
  | "onStartRename"
  | "onTogglePlay"
  | "selectedPaths"
  | "tagEditor"
  | "trackActionsDisabled"
>;

export function useResultsRowMenu(props: Props) {
  const [rowMenu, setRowMenu] = createSignal<{ x: number; y: number; path: string } | null>(null);
  // A right-click on a selected row acts on the whole selection; on any other
  // row it selects that row first, as in Finder.
  const openRowMenu = (path: string, event: MouseEvent) => {
    event.preventDefault();
    if (props.editingPath || props.tagEditor?.editing()) return;
    if (!props.selectedPaths.includes(path)) {
      props.onSelectRow(path, new MouseEvent("click"));
      // The selection can be waiting on the unsaved-tag dialog.
      if (!props.selectedPaths.includes(path)) return;
    }
    setRowMenu({ x: event.clientX, y: event.clientY, path });
  };
  const rowMenuTargets = () => {
    const path = rowMenu()?.path;
    if (!path) return [];
    return props.selectedPaths.includes(path) ? props.selectedPaths : [path];
  };
  const rowMenuItems = (): RowMenuItem[] => {
    const path = rowMenu()?.path;
    if (!path) return [];
    const targets = rowMenuTargets();
    const file = props.files.find((f) => f.path === path);
    const unavailable = props.trackActionsDisabled || props.missing.has(path) || !!file?.error;
    const playing = props.nowPlaying?.path === path;
    const platform = desktopPlatform();
    const onMac = platform === "macos";
    const compare = props.onCompareSelectedFiles;
    const generatePdf = props.onGeneratePdf;
    const inspect = props.onInspect;
    return [
      ...(inspect ? [{ label: "Inspect", disabled: unavailable, run: () => inspect(path) }] : []),
      {
        label: playbackActionLabel(playing, props.nowPlaying?.requestId ?? null),
        disabled: unavailable && !playing,
        run: () => props.onTogglePlay(path),
      },
      ...(compare
        ? [
            {
              label: "Compare Two Selected Files…",
              disabled: props.trackActionsDisabled,
              run: compare,
            },
          ]
        : []),
      {
        label: revealLabels[platform],
        shortcut: onMac ? "⇧⌘R" : "Ctrl+Shift+R",
        separated: true,
        run: () => props.onRevealPaths(targets),
      },
      {
        label: targets.length === 1 ? "Copy Path" : "Copy Paths",
        shortcut: onMac ? "⌥⌘C" : "Ctrl+Alt+C",
        run: () => props.onCopyPaths(targets),
      },
      ...(generatePdf
        ? [
            {
              label: "Generate PDF…",
              disabled: props.trackActionsDisabled,
              run: () => generatePdf(targets),
            },
          ]
        : []),
      {
        label: "Rename…",
        separated: true,
        disabled: targets.length !== 1 || props.trackActionsDisabled || props.missing.has(path),
        run: () => props.onStartRename(path),
      },
      {
        label: "Remove from List",
        disabled: props.trackActionsDisabled,
        run: () => props.onDelete(path, props.selectedPaths.includes(path)),
      },
    ];
  };

  return {
    anchor: rowMenu,
    title: () => {
      const count = rowMenuTargets().length;
      return count > 1 ? `${count} files selected` : null;
    },
    items: rowMenuItems,
    open: openRowMenu,
    close: () => setRowMenu(null),
  };
}
