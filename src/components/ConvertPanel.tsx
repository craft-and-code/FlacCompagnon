import { Button } from "@phemios/ui";
import { createMemo, Show } from "solid-js";
// The conversion panel: imports audio files/folders independently of the
// main results table and re-encodes them to another format. Mirrors
// TagPanel's shape on purpose (same width/radius/close button, a drop target
// where the cover sits) since the two are meant to read as siblings — one
// panel per side of the results table.
import { X } from "lucide-solid";
import { baseName } from "../format";
import type { ConvertFormat, ConvertSource, ConvertSummary, FlacEffort } from "../types";
import { ConvertDropzone } from "./ConvertDropzone";
import "./ConvertPanel.css";
import { ConvertSettingsFields } from "./ConvertSettingsFields";
import { IconButton } from "./IconButton";
export interface ConvertPanelProps {
  width?: number | null;
  /// Imported files. Only `path` is used here — `base` exists so the batch
  /// can reproduce each file's folder at the destination (see types.ts).
  targets: ConvertSource[];
  selected: Set<string>;
  format: ConvertFormat;
  bitrateKbps: number | null;
  flacEffort: FlacEffort;
  preserveModtime: boolean;
  copyOthers: boolean;
  /// A dropped folder is being expanded — see ConvertDropzone's own prop.
  importing: boolean;
  busy: boolean;
  canConvert: boolean;
  cancelling: boolean;
  progressLabel: string;
  issues: Pick<ConvertSummary, "errors" | "tag_warnings"> | null;
  dragOver: boolean;
  /// How many rows are selected in the *main* results table right now —
  /// entirely separate from `selected` above (this panel's own list), but
  /// surfaced here so "Add selected" has something to show a count for.
  mainSelectionCount: number;
  onClose: () => void;
  onSetFormat: (f: ConvertFormat) => void;
  onSetBitrateKbps: (kbps: number | null) => void;
  onSetFlacEffort: (e: FlacEffort) => void;
  onSetPreserveModtime: (v: boolean) => void;
  onSetCopyOthers: (v: boolean) => void;
  onRemoveTarget: (path: string) => void;
  onClearTargets: () => void;
  onToggleSelected: (path: string) => void;
  /// Imports the main table's current selection into this panel's own list —
  /// the only bridge between the two, and only on explicit click: selecting
  /// rows in the table never imports them by itself, since that table
  /// selection drives other things too (tag editing, playback, delete).
  onAddSelected: () => void;
  onConvert: () => void;
  onCancel: () => void;
}
export function ConvertPanel(props: ConvertPanelProps) {
  // No count in the label itself — the count is shown once, in the info bar
  // under the drop zone (see .convert-info-bar below), not duplicated here.
  const convertLabel = createMemo(() => (props.selected.size > 0 ? "Convert selected" : "Convert"));
  const infoText = createMemo(() =>
    props.targets.length === 0
      ? "No tracks imported yet"
      : props.selected.size > 0
        ? `${props.selected.size} of ${props.targets.length} selected`
        : `${props.targets.length} track${props.targets.length === 1 ? "" : "s"} imported`,
  );
  return (
    <aside
      id="convert-sidebar"
      class="convert-panel"
      style={{ width: props.width == null ? undefined : `${props.width}px` }}
    >
      <div class="convert-panel-head">
        <h2>Convert</h2>
        <IconButton
          icon={<X size={14} strokeWidth={1.8} />}
          title="Close"
          variant="close"
          class="convert-panel-close"
          disabled={props.busy}
          onClick={props.onClose}
        />
      </div>

      <ConvertDropzone
        dragOver={props.dragOver}
        importing={props.importing}
        busy={props.busy}
        progressLabel={props.progressLabel}
        itemCount={props.targets.length}
      />

      {/* Same slot/styling as TagPanel's .tag-cover-info band under the
                cover — carries the imported/selected count that used to live in
                the Convert button's own label, plus the only way to pull the main
                table's selection into this panel without a drag. */}
      <div class="convert-info-bar">
        <span>{infoText()}</span>
        {props.mainSelectionCount > 0 && (
          <button type="button" class="convert-info-action" onClick={props.onAddSelected}>
            Add {props.mainSelectionCount} selected
          </button>
        )}
      </div>

      <div class="convert-panel-body">
        <Show when={props.issues}>
          {(issue) => (
            <details class="convert-issues" open>
              <summary>Conversion details</summary>
              <ul>
                {issue().errors.map((error) => <li>{error}</li>)}
                {issue().tag_warnings.map((warning) => <li>Tags: {warning}</li>)}
              </ul>
            </details>
          )}
        </Show>
        <ConvertSettingsFields
          format={props.format}
          bitrateKbps={props.bitrateKbps}
          flacEffort={props.flacEffort}
          preserveModtime={props.preserveModtime}
          copyOthers={props.copyOthers}
          busy={props.busy}
          onSetFormat={props.onSetFormat}
          onSetBitrateKbps={props.onSetBitrateKbps}
          onSetFlacEffort={props.onSetFlacEffort}
          onSetPreserveModtime={props.onSetPreserveModtime}
          onSetCopyOthers={props.onSetCopyOthers}
        />

        {props.targets.length > 0 && (
          <ul class="convert-item-list">
            {props.targets.map(({ path }) => (
              <li
                class={props.selected.has(path) ? "convert-item selected" : "convert-item"}
                onClick={() => props.onToggleSelected(path)}
              >
                <span class="convert-item-name" title={path}>
                  {baseName(path)}
                </span>
                <IconButton
                  icon={<X size={12} strokeWidth={2} />}
                  title="Remove from the list"
                  variant="close"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    props.onRemoveTarget(path);
                  }}
                />
              </li>
            ))}
          </ul>
        )}

        {/* A link rather than a second button beside Convert: emptying the
            list is a correction, not an action of the same weight as running
            the batch, and pairing them made the footer read as a choice
            between two equals. Same `.link-btn` treatment as the tag panel's
            "Extended tags" on the other side of the table. Below three
            entries it isn't worth the row — removing them one by one with
            each line's own × is quicker than reading a new control. */}
        {props.targets.length > 2 && (
          <button class="link-btn" type="button" onClick={props.onClearTargets}>
            Clear the list <span class="link-btn-count">({props.targets.length})</span>
          </button>
        )}
      </div>

      <div class="convert-panel-actions">
        {props.busy ? (
          <Button
            class="btn btn-ghost"
            disabled={props.cancelling}
            onClick={props.onCancel}
            tone="ghost"
          >
            {props.cancelling ? "Cancelling…" : "Cancel"}
          </Button>
        ) : (
          <Button
            class="btn"
            disabled={!props.canConvert}
            title={props.targets.length === 0 ? "Drop audio files or folders above first" : undefined}
            onClick={props.onConvert}
            tone="primary"
          >
            {convertLabel()}
          </Button>
        )}
      </div>
    </aside>
  );
}
