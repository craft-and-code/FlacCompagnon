import { createMemo } from "solid-js";
// The chip strip above the table: how many files, and how many tripped each
// detection. Only non-zero counts get a chip, so a clean folder shows one
// chip rather than a row of zeroes.
import { Folder } from "lucide-solid";
import * as api from "../api";
import { detectionLabels } from "../format";
import type { FolderReport } from "../types";
import { IconButton } from "./IconButton";
import "./ResultsSummary.css";
export interface ResultsSummaryProps {
  report: FolderReport;
  /// Deepest folder containing every listed file.
  rootPath: string;
  /// How many rows are currently selected; only shown once there's a
  /// selection, same as `visibleCount` only showing once a filter is active.
  selectedCount: number;
  /// How many rows the search filter (TopBar) currently shows; `null` when no
  /// filter is active, in which case the count line only shows the total —
  /// exactly as before the filter existed.
  visibleCount: number | null;
  /// Paths that no longer resolve on disk. Frontend-only state — never in the
  /// report, never exported (see useMissingFiles.ts).
  missing: Set<string>;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function ResultsSummary(props: ResultsSummaryProps) {
  const chips = createMemo(() => {
    let clean = 0;
    let errors = 0;
    let upscaled = 0;
    let upsampled = 0;
    let transcoded = 0;
    let md5Bad = 0;
    let md5Missing = 0;
    for (const f of props.report.files) {
      const d = f.detections;
      if (f.error) {
        errors++;
      } else {
        if (detectionLabels(d).includes("Clean")) clean++;
        if (d.upscaling) upscaled++;
        if (d.upsampling) upsampled++;
        if (d.transcoding) transcoded++;
      }
      if (f.flac_md5?.state === "Mismatch") md5Bad++;
      if (f.flac_md5?.state === "NoSignature") md5Missing++;
    }
    const chips = [
      { cls: "v-clean", label: "clean", n: clean },
      { cls: "v-bad", label: "errors", n: errors },
      { cls: "v-upscaled", label: "upscaled", n: upscaled },
      { cls: "v-upsampled", label: "upsampled", n: upsampled },
      { cls: "v-transcoded", label: "transcoded", n: transcoded },
    ];
    // Last chip, and the only one about the files rather than the audio: it is
    // what gives the struck-through rows below their meaning. Without a word for
    // it somewhere on screen, a struck-through name is just a style nobody can
    // interpret.
    chips.push({ cls: "v-bad", label: "missing", n: props.missing.size });
    if (props.report.has_flac) {
      chips.push({ cls: "v-bad", label: "MD5 mismatch", n: md5Bad });
      // A missing signature is not an error, just missing information.
      chips.push({ cls: "v-muted", label: "no MD5", n: md5Missing });
    }

    return chips;
  });
  return (
    <div class="results-head">
      <div class="summary">
        <span class="count">
          {props.report.files.length} files
          {props.selectedCount > 0 && (
            <span class="count-filtered"> · {props.selectedCount} selected</span>
          )}
          {props.visibleCount != null && (
            <span class="count-filtered"> · {props.visibleCount} shown</span>
          )}
        </span>{" "}
        {chips()
          .filter((c) => c.n > 0)
          .map((c) => (
            <span class={`chip ${c.cls}`}>
              {c.n} {c.label}
            </span>
          ))}
      </div>
      <div class="results-meta">
        <span class="muted results-meta-path" title={props.rootPath}>
          {props.rootPath}
        </span>
        {props.rootPath && (
          <IconButton
            icon={<Folder size={14} strokeWidth={1.5} />}
            title="Open this folder"
            onClick={() => {
              api.openFolder(props.rootPath).catch((e) => props.onToast(String(e), "error"));
            }}
          />
        )}
      </div>
    </div>
  );
}
