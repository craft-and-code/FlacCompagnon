import { For } from "solid-js";
import type { AlbumLoudness } from "../albumEvidence";
import { copyText } from "../clipboard";
import { FileHashCell } from "../components/ResultCells";
import { ALL_COLUMNS, type ColumnKey } from "../components/resultColumns";
import { analysisWasRun } from "../format";
import type { FileAnalysis } from "../types";
import "./TrackReportTables.css";

export function TrackReportTables(props: {
  track: FileAnalysis;
  album?: AlbumLoudness;
  onToast: (message: string, kind?: "info" | "error") => void;
}) {
  async function copyFingerprint(label: string, hash: string) {
    const copied = await copyText(hash);
    props.onToast(copied ? `${label} copied to the clipboard.` : "Could not reach the clipboard.",
      copied ? "info" : "error");
  }

  return (
    <>
      <p>{props.track.detections?.detail}</p>
      <div class="track-groups">
        <For each={groups}>
          {(group) => (
            <table>
              <caption>{group.title}</caption>
              <tbody>
                <For each={group.columns}>
                  {(column) => {
                    const track = props.track;
                    const hash = column.key === "fileMd5" ? track.file_md5
                      : column.key === "fileCrc32" ? track.file_crc32 : null;
                    const label = column.key === "format" ? "Container" : column.label;
                    return (
                      <tr>
                        <th scope="row">{label}</th>
                        {hash && analysisWasRun(track, "fingerprints") ? (
                          <FileHashCell hash={hash} copy={{
                            label: `Copy ${label}`,
                            run: (value) => void copyFingerprint(label, value),
                          }} />
                        ) : column.key === "codec" && !track.codec && track.format === "FLAC" ? (
                          <td>FLAC</td>
                        ) : column.render(track, null, props.album)}
                      </tr>
                    );
                  }}
                </For>
              </tbody>
            </table>
          )}
        </For>
      </div>
    </>
  );
}

// Reuse the table's exact formatting and analysis availability checks, including hidden columns.
function group(title: string, keys: ColumnKey[]) {
  return { title, columns: ALL_COLUMNS.filter((c) => keys.includes(c.key)) };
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
    "length",
    "modified",
    "size",
    "detections",
    "cutoff",
    "fileMd5",
    "fileCrc32",
    "md5",
  ]),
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
