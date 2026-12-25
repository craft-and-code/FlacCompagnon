import type { JSX } from "solid-js";
import type { AlbumLoudness } from "../albumEvidence";
// Definitions for the results table's toggleable, reorderable columns —
// everything shown/hidden and reordered via the header's right-click menu
// (ColumnMenu.tsx, state in useColumnPrefs.ts).
//
// Quality (badge) and MD5 are columns like any other here — reorderable and
// toggleable the same way Format or Size are — but each carries a
// `conditional` marker: ResultsTable additionally hides it when the current
// files don't warrant it at all (no file has a badge; no file is FLAC), on
// top of whatever the user's own show/hide choice says. That's an AND, not
// an override — a user who explicitly hid Quality doesn't see it come back
// just because a badge shows up, and a table with no FLAC files doesn't grow
// an all-"—" MD5 column nobody asked to see. An earlier version pinned these
// two outside the reorderable system entirely, which is exactly the "can't
// move Quality/MD5" complaint this shape fixes.
//
// These optional columns show tags from the shared cache. The separate
// tag-editing table defines its own editable and sortable columns.
import {
  analysisWasRun,
  fmtBitrate,
  fmtCutoff,
  fmtDuration,
  fmtModified,
  fmtSize,
  fmtTrackLevel,
  folderName,
  parentDir,
} from "../format";
import type { FileAnalysis, TagSet } from "../types";
import { COLUMN_HELP } from "./columnHelp";
import { BitrateEstimateCell } from "./BitrateEstimateCell";
import { DcOffsetCell } from "./DcOffsetCell";
import { DiscontinuityCell } from "./DiscontinuityCell";
import { HighFrequencyStereoCell } from "./HighFrequencyStereoCell";
import { LocalPhaseCell } from "./LocalPhaseCell";
import { LoudnessPeakCell } from "./LoudnessPeakCell";
import { ChecksCell, SignalCell } from "./AnalysisCells";
import type { Finding } from "../inspection/evidence";
import {
  ClippingCell,
  DetectionsCell,
  DynamicRangeCell,
  FileHashCell,
  LoudnessCell,
  Md5Cell,
  QualityBadgeCell,
  RealBitsCell,
  StereoBalanceCell,
  StereoCell,
  TruePeakCell,
} from "./ResultCells";
import type { SortColumn } from "./tableSort";
import type { ResultFilterControls } from "./resultFilters";
export type ColumnKey =
  | "format"
  | "quality"
  | "codec"
  | "rate"
  | "bits"
  | "realBits"
  | "bitrate"
  | "estBitrate"
  | "length"
  | "modified"
  | "size"
  | "detections"
  | "checks"
  | "signal"
  | "cutoff"
  | "channels"
  | "stereo"
  | "balance"
  | "hfStereo"
  | "dcOffset"
  | "localPhase"
  | "bandPhase"
  | "clicks"
  | "dropouts"
  | "clipping"
  | "truePeak"
  | "fileMd5"
  | "fileCrc32"
  | "dynamics"
  | "trackRms"
  | "crestFactor"
  | "loudness"
  | "albumLoudness"
  | "momentary"
  | "shortTerm"
  | "lra"
  | "artist"
  | "album"
  | "title"
  | "track"
  | "year"
  | "genre"
  | "encoder"
  | "md5"
  | "folder"
  | "path";
export interface ColumnDef {
  key: ColumnKey;
  label: string;
  /// Present for columns `tableSort.ts` knows how to compare — omitted for
  /// the tag-derived ones (see the module doc comment above).
  sort?: SortColumn;
  /// Whether a fresh install, or a genuinely new column an existing install
  /// has never seen before, starts with this column shown.
  defaultVisible: boolean;
  /// Position a newly introduced column after this neighbour; later user moves persist.
  initialAfter?: ColumnKey;
  /// A neighbour this column is read against: shown once, along with it, when
  /// the column is new to an existing install. Later user choices persist.
  reveals?: ColumnKey;
  /// Quality/MD5 only: an extra, data-driven condition ResultsTable applies
  /// on top of the user's own visibility choice — see the module doc
  /// comment. `undefined` for every other column, which is shown/hidden by
  /// user preference alone.
  conditional?: "badge" | "md5";
  /// Renders this column's `<td>` for one row. `tag` is `null` until that
  /// file's tags have loaded (or it has none/failed to read) — same
  /// "placeholder first, fill in later" contract as the thumbnail column.
  render: (
    f: FileAnalysis,
    tag: TagSet | null,
    album?: AlbumLoudness,
    inspect?: (finding: Finding) => void,
    filterControls?: ResultFilterControls,
  ) => JSX.Element;
}
/// A plain text tag field, muted when absent — the shape every tag-derived
/// column below shares.
function tagCell(value: string | null | undefined): JSX.Element {
  return <td class={value ? undefined : "c-muted"}>{value || "—"}</td>;
}
function trackLevelColumn(
  key: "trackRms" | "crestFactor",
  label: string,
  initialAfter: ColumnKey,
): ColumnDef {
  const field = key === "trackRms" ? "rms_dbfs" : "crest_factor_db";
  return {
    key,
    label,
    sort: key,
    defaultVisible: false,
    initialAfter,
    render: (file) => {
      const value = fmtTrackLevel(file, field);
      return <td class={value === "—" ? "c-muted" : "has-tip"} title={COLUMN_HELP[key]}>{value}</td>;
    },
  };
}

const columns: ColumnDef[] = [
  {
    key: "format",
    label: "Format",
    sort: "format",
    defaultVisible: true,
    render: (f) =>
      f.ext_mismatch ? (
        <td
          class="c-bad has-tip"
          title={`Real container is ${f.format}, which does not match the file extension`}
        >
          {f.format}
        </td>
      ) : (
        <td>{f.format}</td>
      ),
  },
  {
    key: "quality",
    label: "Quality",
    sort: "badge",
    defaultVisible: true,
    conditional: "badge",
    render: (f) => <QualityBadgeCell badge={f.badge} />,
  },
  {
    key: "codec",
    label: "Codec",
    sort: "codec",
    defaultVisible: false,
    render: (f) => <td class={f.codec ? undefined : "c-muted"}>{f.codec ?? "—"}</td>,
  },
  {
    key: "rate",
    label: "Rate",
    sort: "rate",
    defaultVisible: true,
    render: (f) => <td>{(f.sample_rate / 1000).toFixed(1)}k</td>,
  },
  {
    key: "bits",
    label: "Bits",
    sort: "bits",
    defaultVisible: true,
    render: (f) => <td>{f.declared_bits != null ? `${f.declared_bits}-bit` : "float"}</td>,
  },
  {
    key: "realBits",
    label: "Real bits",
    sort: "realBits",
    defaultVisible: true,
    render: (f) => <RealBitsCell f={f} />,
  },
  {
    key: "bitrate",
    label: "Bitrate",
    sort: "bitrate",
    defaultVisible: true,
    render: (f) => (
      <td class={f.bitrate_kbps ? undefined : "c-muted"}>{fmtBitrate(f.bitrate_kbps)}</td>
    ),
  },
  {
    key: "estBitrate",
    label: "Est. bitrate",
    sort: "estBitrate",
    defaultVisible: true,
    initialAfter: "bitrate",
    // Only readable next to the bitrate it questions, which used to start hidden.
    reveals: "bitrate",
    render: (f) => <BitrateEstimateCell f={f} />,
  },
  {
    key: "length",
    label: "Length",
    sort: "length",
    defaultVisible: true,
    render: (f) => <td>{fmtDuration(f.duration_secs)}</td>,
  },
  {
    key: "modified",
    label: "Modified",
    sort: "modified",
    defaultVisible: false,
    render: (f) => (
      <td class={f.modified_unix ? undefined : "c-muted"}>{fmtModified(f.modified_unix)}</td>
    ),
  },
  {
    key: "size",
    label: "Size",
    sort: "size",
    defaultVisible: true,
    render: (f) => (
      <td class="size has-tip" title={`${f.size_bytes.toLocaleString()} bytes`}>
        {fmtSize(f.size_bytes)}
      </td>
    ),
  },
  {
    key: "detections",
    label: "Detections",
    sort: "detections",
    defaultVisible: true,
    render: (f, _tag, _album, _inspect, filterControls) => <DetectionsCell file={f} controls={filterControls} />,
  },
  {
    key: "checks",
    label: "Checks",
    defaultVisible: false,
    initialAfter: "detections",
    render: (file) => <ChecksCell file={file} />,
  },
  {
    key: "signal",
    label: "Signal",
    defaultVisible: false,
    initialAfter: "checks",
    render: (file, _tag, _album, inspect) => <SignalCell file={file} inspect={inspect} />,
  },
  {
    key: "cutoff",
    label: "Cutoff",
    sort: "cutoff",
    defaultVisible: true,
    render: (f) => <td>{fmtCutoff(f)}</td>,
  },
  {
    key: "channels",
    label: "Ch",
    sort: "channels",
    defaultVisible: true,
    render: (f) => <td>{f.channels}</td>,
  },
  {
    key: "stereo",
    label: "Stereo",
    sort: "stereo",
    defaultVisible: true,
    render: (f) => <StereoCell f={f} />,
  },
  {
    key: "localPhase",
    label: "Local phase",
    sort: "localPhase",
    defaultVisible: true,
    render: (f) => <LocalPhaseCell f={f} mode="local" />,
  },
  {
    key: "bandPhase",
    label: "Band phase",
    sort: "bandPhase",
    defaultVisible: true,
    render: (f) => <LocalPhaseCell f={f} mode="bands" />,
  },
  {
    key: "balance",
    label: "Balance",
    sort: "balance",
    defaultVisible: true,
    render: (f) => <StereoBalanceCell f={f} />,
  },
  {
    key: "hfStereo",
    label: "HF Stereo",
    sort: "hfStereo",
    defaultVisible: true,
    render: (f) => <HighFrequencyStereoCell f={f} />,
  },
  {
    key: "dcOffset",
    label: "DC (%)",
    sort: "dcOffset",
    defaultVisible: true,
    render: (f) => <DcOffsetCell f={f} />,
  },
  {
    key: "clicks",
    label: "Impulses",
    sort: "clicks",
    defaultVisible: true,
    render: (f) => <DiscontinuityCell summary={f.discontinuities?.clicks} kind="clicks" />,
  },
  {
    key: "dropouts",
    label: "Dropouts",
    sort: "dropouts",
    defaultVisible: true,
    render: (f) => <DiscontinuityCell summary={f.discontinuities?.dropouts} kind="dropouts" />,
  },
  {
    key: "clipping",
    label: "Clipping",
    sort: "clipping",
    defaultVisible: true,
    render: (f) => <ClippingCell c={f.clipping} />,
  },
  {
    key: "truePeak",
    label: "True Peak",
    sort: "truePeak",
    defaultVisible: true,
    render: (f) => <TruePeakCell dbtp={f.clipping.true_peak_dbtp} />,
  },
  {
    key: "loudness",
    label: "LUFS",
    sort: "loudness",
    defaultVisible: true,
    render: (f) => <LoudnessCell value={f.integrated_lufs} mode="integrated" />,
  },
  {
    key: "albumLoudness",
    label: "Album LUFS",
    sort: "albumLoudness",
    defaultVisible: true,
    initialAfter: "loudness",
    render: (_f, _tag, album) => (
      <LoudnessCell mode="album" value={album?.lufs} historical={album?.historical} />
    ),
  },
  {
    key: "momentary",
    label: "LUFS-M max",
    sort: "momentary",
    defaultVisible: true,
    initialAfter: "albumLoudness",
    render: (f) => <LoudnessPeakCell peak={f.loudness_peaks?.momentary} mode="momentary" />,
  },
  {
    key: "shortTerm",
    label: "LUFS-S max",
    sort: "shortTerm",
    defaultVisible: true,
    initialAfter: "momentary",
    render: (f) => <LoudnessPeakCell peak={f.loudness_peaks?.short_term} mode="short-term" />,
  },
  {
    key: "lra",
    label: "LRA",
    sort: "lra",
    defaultVisible: true,
    render: (f) => (
      <LoudnessCell value={f.loudness_range_lu} mode="range" duration={f.duration_secs} />
    ),
  },
  {
    key: "dynamics",
    label: "Dynamics",
    sort: "dynamics",
    defaultVisible: true,
    render: (f) => <DynamicRangeCell dr={f.dr_db} />,
  },
  trackLevelColumn("trackRms", "Track RMS", "dynamics"),
  trackLevelColumn("crestFactor", "Crest factor", "trackRms"),
  {
    key: "artist",
    label: "Artist",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.artist),
  },
  {
    key: "album",
    label: "Album",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.album),
  },
  {
    key: "title",
    label: "Title",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.title),
  },
  {
    key: "track",
    label: "Track",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.track),
  },
  {
    key: "year",
    label: "Year",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.year),
  },
  {
    key: "genre",
    label: "Genre",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.genre),
  },
  {
    key: "encoder",
    label: "Encoder",
    defaultVisible: false,
    render: (_f, t) => tagCell(t?.encoder),
  },
  // Where each file lives, for lists gathered from several folders. The full
  // folder is the tooltip of both, since a long one is cut to the column.
  {
    key: "folder",
    label: "Folder",
    sort: "folder",
    defaultVisible: false,
    initialAfter: "encoder",
    render: (f) => (
      <td class="c-path" title={parentDir(f.path)}>
        {folderName(f.path) || "—"}
      </td>
    ),
  },
  {
    key: "path",
    label: "Path",
    sort: "path",
    defaultVisible: false,
    initialAfter: "folder",
    render: (f) => (
      <td class="c-path c-path-full" title={parentDir(f.path)}>
        {parentDir(f.path) || "—"}
      </td>
    ),
  },
  {
    key: "md5",
    label: "MD5",
    sort: "md5",
    defaultVisible: true,
    conditional: "md5",
    render: (f) => <Md5Cell m={f.flac_md5} />,
  },
  // Last, and hidden by default: fingerprints of the file's bytes, for
  // checksum comparison and duplicate hunting. Distinct from the MD5 column
  // above, which is FLAC's own signature over the decoded *audio* — hence the
  // "File " prefix on both labels rather than a bare "MD5" that would sit two
  // columns away from a different MD5.
  {
    key: "fileMd5",
    label: "File MD5",
    sort: "fileMd5",
    defaultVisible: false,
    render: (f) => <FileHashCell hash={f.file_md5} />,
  },
  {
    key: "fileCrc32",
    label: "File CRC32",
    sort: "fileCrc32",
    defaultVisible: false,
    render: (f) => <FileHashCell hash={f.file_crc32} />,
  },
];
const measurementNames: Partial<Record<ColumnKey, string>> = {
  quality: "authenticity",
  detections: "authenticity",
  cutoff: "spectrum",
  estBitrate: "spectrum",
  realBits: "bit-depth",
  stereo: "stereo",
  balance: "stereo",
  localPhase: "phase",
  bandPhase: "phase",
  hfStereo: "hf-stereo",
  dcOffset: "dc-offset",
  clipping: "clipping",
  truePeak: "clipping",
  dynamics: "dynamics",
  trackRms: "dynamics",
  crestFactor: "dynamics",
  loudness: "loudness",
  momentary: "loudness",
  shortTerm: "loudness",
  lra: "loudness",
  clicks: "clicks",
  dropouts: "dropouts",
  md5: "flac-md5",
  fileMd5: "fingerprints",
  fileCrc32: "fingerprints",
};
export const ALL_COLUMNS: ColumnDef[] = columns.map((column) => {
  const analysis = measurementNames[column.key];
  return {
    ...column,
    render: (file, tag, album, inspect, filterControls) =>
      analysis && !analysisWasRun(file, analysis) ? (
        <td
          class="c-muted"
          title={
            analysis === "authenticity"
              ? file.detections?.detail
              : "Not available for this file or not requested."
          }
        >
          —
        </td>
      ) : (
        column.render(file, tag, album, inspect, filterControls)
      ),
  };
});
