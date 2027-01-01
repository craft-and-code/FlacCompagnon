// Column sorting for the results table's headers.
//
// Pure logic, no Solid. The sort state itself lives in App.tsx, not
// ResultsTable — Play/Previous/Next (usePlaybackQueue) and the natural
// end-of-track auto-advance (usePlayback) both need to walk the same order
// the table is actually showing, not a copy of it only ResultsTable knows
// about. ResultsTable stays the one place that renders the chevrons and
// reports clicks; this module only knows how to compare two `FileAnalysis`
// values for a given column.
import type { AlbumLoudness } from "../albumEvidence";
import {
  baseName,
  dcOffsetMagnitude,
  detectionLabels,
  folderName,
  localPhaseMinimum,
  loudnessPeakValue,
  measuredClipping,
  measuredDiscontinuity,
  parentDir,
  stereoLabel,
  trackLevel,
} from "../format";
import type { FileAnalysis, TagSet } from "../types";
import { isTagSortColumn, tagTableValue, type TagSortColumn, type TagTableField } from "./tagTableColumns";
// An unreadable or queued file has an identity, but no measured values.
export type UnmeasuredFile = Pick<FileAnalysis, "path" | "file_name" | "format" | "error"> & {
  unmeasured: true;
  badge?: never;
  flac_md5?: never;
};
export type ListedFile = FileAnalysis | UnmeasuredFile;

type FileSortColumn =
  | "file"
  | "folder"
  | "path"
  | "filePath"
  | "format"
  | "codec"
  | "badge"
  | "rate"
  | "bits"
  | "realBits"
  | "bitrate"
  | "estBitrate"
  | "length"
  | "modified"
  | "size"
  | "detections"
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
  | "md5";
export type SortColumn = FileSortColumn | TagSortColumn;
export type SortDirection = "asc" | "desc";
export interface SortState {
  column: SortColumn;
  direction: SortDirection;
  byAlbum?: true;
}
export const byAlbumSort: SortState = { column: "file", direction: "asc", byAlbum: true };
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// Match the album report convention for numbered disc directories. Group by
// full path so two editions or artists with the same album name stay distinct.
function albumFolders(file: ListedFile) {
  const folder = parentDir(file.path);
  const disc = /^(?:cd|disc|disk)[ _-]*(\d+)$/i.exec(baseName(folder));
  const album = disc ? parentDir(folder) || folder : folder;
  return { album, disc: disc ? Number(disc[1]) : 0 };
}
/// Not alphabetical on the state name (that would put "Error" before "Match"
/// for no good reason) — worst first, so sorting the MD5 column surfaces the
/// files worth looking at.
function md5Rank(m: FileAnalysis["flac_md5"]): number | null {
  if (!m) return null;
  switch (m.state) {
    case "Mismatch":
      return 0;
    case "Error":
      return 1;
    case "Present":
      return 2;
    case "NoSignature":
      return 3;
    case "Match":
      return 4;
  }
}
/// The value to sort `col` by. For a column whose cell only *formats* a
/// number (Rate, Size, Clipping's event count, …) this is that raw number, so
/// "20 events" sorts after "9 events" instead of before it as plain text
/// would. For a column whose cell is inherently a short label (Format,
/// Detections, Stereo) it's that exact label, lower-cased, so sorting matches
/// what's on screen. `null` means "no measurement for this file" and always
/// sorts last, in either direction — it isn't the smallest value, it's simply
/// unranked.
function sortValue(
  f: ListedFile,
  col: FileSortColumn,
  albumLevels?: ReadonlyMap<string, AlbumLoudness>,
): string | number | null {
  switch (col) {
    case "file":
      return f.file_name.toLowerCase();
    case "folder":
      return folderName(f.path).toLowerCase();
    case "path":
      return parentDir(f.path).toLowerCase();
    case "filePath":
      return f.path;
  }
  if ("unmeasured" in f) return null;
  switch (col) {
    case "format":
      return f.format.toLowerCase();
    case "codec":
      return f.codec?.toLowerCase() ?? null;
    case "badge":
      return f.badge?.toLowerCase() ?? null;
    case "rate":
      return f.sample_rate;
    case "bits":
      return f.declared_bits;
    case "realBits":
      return f.real_bit_depth;
    // Hex strings sort lexicographically, which for a fixed-width hex value
    // is the same order as sorting the number it encodes.
    case "fileMd5":
      return f.file_md5;
    case "fileCrc32":
      return f.file_crc32;
    case "bitrate":
      return f.bitrate_kbps;
    case "estBitrate":
      return f.bitrate_estimate?.kbps ?? null;
    case "length":
      return f.duration_secs;
    case "modified":
      return f.modified_unix;
    case "size":
      return f.size_bytes;
    case "detections":
      return detectionLabels(f.detections).join(" ").toLowerCase();
    case "cutoff":
      return f.cutoff_hz;
    case "channels":
      return f.channels;
    case "stereo":
      return stereoLabel(f);
    case "balance": {
      const balance = f.stereo_balance;
      if (!balance) return null;
      // Sort from left-heavy to right-heavy; keep silent-channel endpoints
      // finite so comparing two identical endpoints cannot produce NaN.
      if (balance.state === "LeftSilent") return Number.MAX_VALUE;
      if (balance.state === "RightSilent") return -Number.MAX_VALUE;
      return Number.isFinite(balance.right_minus_left_db) ? balance.right_minus_left_db : null;
    }
    case "hfStereo": {
      const measurement = f.high_frequency_stereo;
      return measurement && Number.isFinite(measurement.side_to_mid_db)
        ? measurement.side_to_mid_db
        : null;
    }
    case "dcOffset":
      return dcOffsetMagnitude(f.dc_offset);
    case "localPhase":
    case "bandPhase":
      return localPhaseMinimum(f.local_phase, col === "localPhase" ? "local" : "bands");
    case "clipping": {
      const clip = measuredClipping(f);
      return clip ? (clip.clipped ? clip.clip_events : 0) : null;
    }
    case "clicks":
    case "dropouts":
      return measuredDiscontinuity(f, col)?.count ?? null;
    case "truePeak": {
      const peak = measuredClipping(f)?.true_peak_dbtp;
      return typeof peak === "number" && Number.isFinite(peak) ? peak : null;
    }
    case "dynamics":
      return f.dr_db;
    case "trackRms":
      return trackLevel(f, "rms_dbfs");
    case "crestFactor":
      return trackLevel(f, "crest_factor_db");
    case "loudness":
      return f.integrated_lufs ?? null;
    case "albumLoudness":
      return albumLevels?.get(f.path)?.lufs ?? null;
    case "momentary":
      return loudnessPeakValue(f.loudness_peaks?.momentary);
    case "shortTerm":
      return loudnessPeakValue(f.loudness_peaks?.short_term);
    case "lra":
      return f.loudness_range_lu ?? null;
    case "md5":
      return md5Rank(f.flac_md5);
  }
}
function compareValues(
  va: string | number | null,
  vb: string | number | null,
  direction: SortDirection,
  natural: boolean,
): number {
  if (va == null && vb == null) return 0;
  if (va == null) return 1;
  if (vb == null) return -1;
  const cmp =
    typeof va === "string" && typeof vb === "string"
      ? natural ? naturalOrder.compare(va, vb) : va.localeCompare(vb)
      : (va as number) - (vb as number);
  return direction === "asc" ? cmp : -cmp;
}
/// A new, sorted array — `files` itself is never mutated, since callers
/// (`ResultsTable`) also rely on it for the natural/manual order underneath.
export function sortFiles<T extends ListedFile>(
  files: T[],
  sort: SortState,
  albumLevels?: ReadonlyMap<string, AlbumLoudness>,
  tags?: Pick<ReadonlyMap<string, TagSet | null>, "get">,
): T[] {
  const { column, direction } = sort;
  // Read each tag once. Artwork loads separately from text and may publish
  // new cache snapshots while the table is displaying this order.
  if (isTagSortColumn(column)) {
    const field = column.slice("tag:".length) as TagTableField;
    return files.map((file) => ({ file, value: tagTableValue(tags?.get(file.path), field) }))
      .sort((a, b) => compareValues(a.value, b.value, direction, true))
      .map(({ file }) => file);
  }
  const compare = (a: T, b: T) =>
    compareValues(sortValue(a, column, albumLevels), sortValue(b, column, albumLevels), direction,
      column === "file" || column === "filePath");
  if (column === "file" && sort.byAlbum) {
    return files
      .map((file) => ({ file, ...albumFolders(file) }))
      .sort((a, b) => naturalOrder.compare(a.album, b.album)
        || (a.album === b.album ? 0 : a.album < b.album ? -1 : 1)
        || a.disc - b.disc
        || compare(a.file, b.file))
      .map(({ file }) => file);
  }
  return [...files].sort(compare);
}
/// File cycles through filename ascending, filename descending and album order. Other headers cycle
/// through ascending, descending and manual order.
export function nextSort(current: SortState | null, col: SortColumn): SortState | null {
  if (col === "file") {
    if (current?.column !== "file" || current.byAlbum) return { column: "file", direction: "asc" };
    return current.direction === "asc" ? { column: "file", direction: "desc" } : byAlbumSort;
  }
  if (current?.column !== col) return { column: col, direction: "asc" };
  if (current.direction === "asc") return { column: col, direction: "desc" };
  return null;
}
