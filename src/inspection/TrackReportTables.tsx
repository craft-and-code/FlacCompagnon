import { For, Show } from "solid-js";
import type { AlbumLoudness } from "../albumEvidence";
import { ALL_COLUMNS, type ColumnKey } from "../components/resultColumns";
import type { FileAnalysis } from "../types";
import { TrackIntegrityRows } from "./TrackIntegrityRows";
import { TrackReportTable } from "./TrackReportTable";
import "./TrackReportTables.css";

export function TrackReportTables(props: {
  track: FileAnalysis;
  album?: AlbumLoudness;
  onToast: (message: string, kind?: "info" | "error") => void;
}) {
  return (
    <>
      <p>{props.track.detections?.detail}</p>
      <div class="track-groups">
        <For each={groups}>
          {(group) => (
            <TrackReportTable title={group.title}>
              <For each={group.columns}>
                {(column) => (
                  <tr>
                    <th scope="row">{column.key === "format" ? "Container" : column.label}</th>
                    {column.key === "codec" && !props.track.codec && props.track.format === "FLAC"
                      ? <td>FLAC</td> : column.render(props.track, null, props.album)}
                  </tr>
                )}
              </For>
              <Show when={group.integrity}>
                <TrackIntegrityRows track={props.track} onToast={props.onToast} />
              </Show>
            </TrackReportTable>
          )}
        </For>
      </div>
    </>
  );
}

// Reuse the table's exact formatting and analysis availability checks, including hidden columns.
function group(title: string, keys: ColumnKey[], integrity = false) {
  return { title, columns: ALL_COLUMNS.filter((c) => keys.includes(c.key)), integrity };
}
const groups = [
  group("Source & integrity", [
    "format",
    "quality",
    "codec",
    "rate",
    "bits",
    "realBits",
    "bitrate",
    "estBitrate",
    "length",
    "modified",
    "size",
    "detections",
    "cutoff",
  ], true),
  group("Levels & dynamics", [
    "clipping",
    "truePeak",
    "dynamics",
    "trackRms",
    "crestFactor",
    "loudness",
    "albumLoudness",
    "momentary",
    "shortTerm",
    "lra",
  ]),
  group("Channels & defects", [
    "channels",
    "stereo",
    "balance",
    "hfStereo",
    "dcOffset",
    "localPhase",
    "bandPhase",
    "clicks",
    "dropouts",
  ]),
];
