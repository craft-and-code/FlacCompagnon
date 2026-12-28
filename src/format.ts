// Pure, DOM-free helpers for formatting values.
//
// This file used to also build table-cell HTML as strings, which meant every
// value that reached the page had to be run through an `escapeHtml` by hand.
// Components render that markup now, and JSX escapes interpolated values
// itself, so that whole class of mistake is gone along with the helper.

import type {
  CoverArt,
  Detections,
  FileAnalysis,
  FlacMd5Status,
  LossyBandwidthHint,
  TagSet,
} from "./types";

export function formatSampleRate(rate: number): string {
  if (rate >= 1_000_000) return `${rate / 1_000_000} MHz`;
  if (rate >= 1000) return `${rate / 1000} kHz`;
  return `${rate} Hz`;
}

/** Recognize the DSD labels used by the decoder and saved reports. */
export function isDsdFormat(format: string): boolean {
  return /^(?:DSD(?:\d|\b)|DSF\b|DFF\b|SACD\b)/i.test(format);
}

export function isDsdHeaderOnly({ badge }: Pick<Partial<FileAnalysis>, "badge">): boolean {
  return typeof badge === "string" && badge.startsWith("DSD") && badge.endsWith(" (unverified)");
}

/// Audio extensions, stripped when suggesting a file name from a dropped
/// file and used by [`isAudioPath`]. Mirrors `SUPPORTED_EXTENSIONS` in
/// `core/src/scan.rs` — the backend decides what it can actually decode, this
/// copy only exists so a drop can be refused without a round trip.
export const AUDIO_EXTS = [
  "flac",
  "wav",
  "wave",
  "aif",
  "aiff",
  "aifc",
  "alac",
  "m4a",
  "mp4",
  "caf",
  "ogg",
  "oga",
  "opus",
  "mp3",
  "aac",
  "dsf",
  "dff",
  "iso",
  "wv",
  "mpc",
  "mp+",
  "mpp",
  "ape",
];

/// Image extensions a dropped cover may have — see [`isImagePath`].
const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "bmp", "webp"];

/// The lowercase extension of `path`, or `null` when it has none — which for
/// a dropped path most often means it's a folder.
function extOf(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : null;
}

/// Whether a dropped path could hold audio: a known audio extension, or no
/// extension at all (a folder, which the backend will walk). Deliberately
/// permissive — this only exists to catch the obvious mistake (dropping an
/// image on an audio target); deciding what's really decodable is the
/// backend's job, from the file's magic bytes rather than its name.
export function isAudioPath(path: string): boolean {
  return extOf(path) == null || isAudioFilePath(path);
}

/// Whether the path has a supported audio extension, as required by the one-file viewer.
export function isAudioFilePath(path: string): boolean {
  return AUDIO_EXTS.includes(extOf(path) ?? "");
}

/// Whether a dropped path looks like an image, for the cover drop target.
export function isImagePath(path: string): boolean {
  const ext = extOf(path);
  return ext != null && IMAGE_EXTS.includes(ext);
}

/// The image extensions [`isImagePath`] accepts, for error messages.
export const IMAGE_EXT_LIST = IMAGE_EXTS.join(", ");

/// Image MIME types a cover may legitimately declare. Anything else is treated
/// as "no usable image" rather than passed through.
const SAFE_IMAGE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/bmp",
  "image/webp",
  "image/tiff",
];

/// A `data:` URL for a cover.
///
/// The MIME string comes from the audio file's own tag — i.e. from a file the
/// user merely opened — so it is not trusted: only a known image type is
/// accepted, and `null` means "don't render an image". (`data_base64` needs no
/// such care: the backend base64-encodes it, so it can only ever contain
/// `A-Za-z0-9+/=`.)
export function coverDataUrl(cover: CoverArt): string | null {
  const mime = cover.mime.trim().toLowerCase();
  if (!SAFE_IMAGE_MIMES.includes(mime)) return null;
  return `data:${mime};base64,${cover.data_base64}`;
}

export function fmtFileCount(count: number): string {
  return `${count} ${count === 1 ? "file" : "files"}`;
}

/** A zero duration in a report means the decoder could not establish the length. */
export function hasDuration(seconds: number): boolean {
  return Number.isFinite(seconds) && seconds > 0;
}

export function fmtTrackDuration(seconds: number): string | undefined {
  return hasDuration(seconds) ? fmtDuration(seconds) : undefined;
}

export function fmtDuration(secs: number): string {
  const t = Math.round(secs);
  const m = Math.floor(t / 60);
  const s = t % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/// Same idea as `fmtDuration`, but for a summed total (the footer's "N files,
/// H:MM:SS, X GB" stats) rather than a single track — hours are broken out
/// once the total reaches 60 minutes, since a whole library reading
/// "743:12" is far harder to place than "12:23:12".
export function fmtDurationLong(secs: number): string {
  const t = Math.round(secs);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/// File size from the exact byte count the Rust core read off the filesystem.
///
/// Uses **decimal** units (1 kB = 1000 bytes), which is what macOS Finder and
/// most Linux file managers display — so the number matches what the OS shows
/// for the same file. Windows Explorer instead labels *binary* units "KB"/"MB",
/// so it reads slightly smaller there; switching `STEP` to 1024 and the labels
/// to KiB/MiB is the one-line change if that convention is ever preferred.
export function fmtSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const STEP = 1000;
  if (bytes < STEP) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / STEP;
  let unit = 0;
  while (value >= STEP && unit < units.length - 1) {
    value /= STEP;
    unit++;
  }
  // Sub-MB sizes are shown whole (Finder-style "573 kB"); larger ones keep a
  // decimal so a 32.3 MB track doesn't collapse to a bare "32 MB".
  const digits = unit === 0 ? 0 : value < 100 ? 1 : 0;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

export function fmtCutoff(f: FileAnalysis): string {
  if (f.cutoff_hz == null || f.cutoff_ratio == null) return "—";
  return `${(f.cutoff_hz / 1000).toFixed(1)} kHz (${Math.round(f.cutoff_ratio * 100)}%)`;
}

/** Infer the MIME type from the audio container shown in the analysis. */
export function audioMimeType(format: string): string | undefined {
  const container = format.toUpperCase();
  if (container.endsWith("/MP4")) return "audio/mp4";
  switch (container) {
    case "FLAC": return "audio/flac";
    case "WAV": return "audio/vnd.wave";
    case "MP4": return "audio/mp4";
    case "OGG":
    case "OPUS": return "audio/ogg";
    case "AAC": return "audio/aac";
    case "MP1":
    case "MP2":
    case "MP3": return "audio/mpeg";
  }
}

/** Include a unit only when the measurement is available. */
export function fmtMeasurement(value: unknown, unit = "", digits = 1): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) + unit : "—";
}

export function fmtPcmEnergy(value: number | undefined): string {
  return value == null || !Number.isFinite(value) || value < 0
    ? "—"
    : String(Number(value.toPrecision(7)));
}

export function fmtBitrate(kbps: number | null): string {
  if (kbps == null) return "—";
  return `${kbps} kbps`;
}

/// Locale-formatted date from a Unix-seconds timestamp (`FileAnalysis.
/// modified_unix`) — no time-of-day component, since the column is about
/// "which file changed last", not a precise moment.
export function fmtModified(unixSecs: number | null): string {
  if (unixSecs == null) return "—";
  return new Date(unixSecs * 1000).toLocaleDateString();
}

/// `CoverArt.picture_type` is Rust's `Debug` output for lofty's `PictureType`
/// enum (e.g. `"CoverFront"`). These keys are exactly the strings
/// `services::tags::parse_picture_type` understands on the Rust side; anything
/// else falls back to "Other" there too.
export const PICTURE_TYPE_LABELS: Record<string, string> = {
  CoverFront: "Front cover",
  CoverBack: "Back cover",
  Icon: "Icon",
  OtherIcon: "Other icon",
  Leaflet: "Leaflet page",
  Media: "Media (label/disc)",
  LeadArtist: "Lead artist",
  Artist: "Artist",
  Conductor: "Conductor",
  Band: "Band/orchestra",
  Composer: "Composer",
  Lyricist: "Lyricist/writer",
  RecordingLocation: "Recording location",
  DuringRecording: "During recording",
  DuringPerformance: "During performance",
  ScreenCapture: "Movie/video screen capture",
  BrightFish: "Bright colored fish",
  Illustration: "Illustration",
  BandLogo: "Band/artist logo",
  PublisherLogo: "Publisher/studio logo",
  Other: "Other",
};

export function pictureTypeLabel(raw: string): string {
  return PICTURE_TYPE_LABELS[raw] ?? raw;
}

/// One shared stereo classification for the table, sorting and search.
/// A -0.2 margin keeps independent channels whose measured correlation is
/// merely near zero from receiving a warning; negative values held across a
/// whole track are the mono-compatibility concern.
const PHASE_RISK_CORRELATION = -0.2;

export const DUAL_MONO_DETAIL = "Fake stereo. The two channels carry nearly identical audio.";

export function stereoStatus(
  f: Partial<Pick<FileAnalysis, "channels" | "fake_stereo" | "phase_inverted" | "phase_correlation">>,
): "mono" | "unknown" | "dual-mono" | "polarity" | "phase-risk" | "stereo" | "multi" {
  if (f.channels === 1) return "mono";
  if (f.fake_stereo == null) return "unknown";
  if (f.fake_stereo) return "dual-mono";
  if ((f.channels ?? 0) > 2) return "multi";
  if (f.phase_inverted) return "polarity";
  if (f.phase_correlation != null && f.phase_correlation <= PHASE_RISK_CORRELATION)
    return "phase-risk";
  return "stereo";
}

export function stereoLabel(f: FileAnalysis): string {
  const status = stereoStatus(f);
  return status === "unknown"
    ? "—"
    : status === "polarity"
      ? "polarity?"
      : status === "phase-risk"
        ? "phase risk"
        : status;
}

/// Shared display and search wording; 0.0 dB reflects display precision only.
export function stereoBalanceLabel(balance: FileAnalysis["stereo_balance"]): string {
  if (!balance) return "—";
  if (balance.state === "LeftSilent") return "L silent";
  if (balance.state === "RightSilent") return "R silent";
  const difference = balance.right_minus_left_db;
  if (!Number.isFinite(difference)) return "—";
  const magnitude = Math.abs(difference).toFixed(1);
  return magnitude === "0.0" ? "0.0 dB" : `${difference < 0 ? "L" : "R"} +${magnitude} dB`;
}

/// Missing measurements stay unranked in the table and absent from search.
export function dcOffsetMagnitude(dc: FileAnalysis["dc_offset"]): number | null {
  return dc && Number.isFinite(dc.max_abs) && dc.max_abs >= 0 ? dc.max_abs : null;
}

/// Shared percent precision for cells, tooltips and search; suppress negative zero.
export function dcOffsetPercent(value: number, signed = false): string {
  const rounded = Number((value * 100).toFixed(3));
  return `${signed && rounded > 0 ? "+" : ""}${rounded.toFixed(3)}`;
}

/// Both phase columns rank the lowest eligible local correlation, not its magnitude.
export function localPhaseMinimum(
  phase: FileAnalysis["local_phase"],
  mode: "local" | "bands",
): number | null {
  const summaries =
    mode === "local" ? [phase?.broadband] : (phase?.bands.map((band) => band.summary) ?? []);
  const values = summaries
    .map((summary) => summary?.minimum_correlation)
    .filter((value): value is number => value != null && Number.isFinite(value));
  return values.length ? Math.min(...values) : null;
}

export function phaseCorrelationLabel(value: number): string {
  return Number(value.toFixed(3)).toFixed(3);
}

/// Shared availability for loudness maximum cells, numeric sorting and search.
export function loudnessPeakValue(
  peak: { lufs: number; start_secs: number } | null | undefined,
): number | null {
  return peak &&
    Number.isFinite(peak.lufs) &&
    Number.isFinite(peak.start_secs) &&
    peak.start_secs >= 0
    ? peak.lufs
    : null;
}

/// The table already identifies the metric in its header; cells need only the count.
export function discontinuityCount(summary: { count: number } | null | undefined): string {
  return summary ? String(summary.count) : "—";
}

export function pathSeparator(path: string): "/" | "\\" {
  return !path.startsWith("/") && path.includes("\\") ? "\\" : "/";
}

function pathParts(path: string): string[] {
  return path.startsWith("/") ? path.split("/") : path.split(/[\\/]/);
}

function directoryParts(path: string) {
  const sep = pathSeparator(path);
  const parts = pathParts(path).slice(0, -1);
  // The host and share form one UNC root. Extended Windows paths put both
  // after the \\?\UNC\ prefix.
  const unc = path.startsWith("\\\\");
  const drive = /^[a-z]:[\\/]/i.test(path);
  const absolute = path.startsWith("/") || path.startsWith("\\") || drive;
  let rootLength = absolute ? 1 : 0;
  if (unc) rootLength = parts[2] === "?" && parts[3]?.toUpperCase() === "UNC" ? 6 : 4;
  if (parts.length < rootLength || (unc && !parts[rootLength - 1])) return;
  const root = rootLength ? parts.splice(0, rootLength).join(sep) + sep : "";
  const rootKey = drive || unc ? root.replace(/\\/g, "/").toLowerCase() : root;
  return { root, rootKey, parts, sep };
}

/// The deepest folder containing every one of `paths`. With a single folder of
/// files this is that folder; across several folders it is their common
/// ancestor. Recomputed as files are added.
export function commonDir(paths: string[]): string {
  const firstPath = paths[0];
  if (firstPath === undefined) return "";
  const first = directoryParts(firstPath);
  if (!first) return "";
  let common = first.parts;
  for (const path of paths.slice(1)) {
    const dir = directoryParts(path);
    if (!dir || dir.rootKey !== first.rootKey) return "";
    const d = dir.parts;
    let i = 0;
    while (i < common.length && i < d.length && common[i] === d[i]) i++;
    common = common.slice(0, i);
  }
  return first.root + common.join(first.sep);
}

/// A path's final component (file or folder name), the same split
/// `useNativeDrop` already did inline for a dropped cover image's extension —
/// centralized here now that the conversion panel's imported-items list needs
/// the same thing for a whole path, not just its extension.
export function baseName(path: string): string {
  return pathParts(path).filter(Boolean).pop() ?? path;
}

/// The folder holding a file, in full — what the results table's Path column
/// shows. Empty for a bare file name.
export function parentDir(path: string): string {
  const directory = directoryParts(path);
  return directory ? directory.root + directory.parts.join(directory.sep) : "";
}

/// The name of the folder holding a file — the Folder column.
export function folderName(path: string): string {
  const dir = parentDir(path);
  return dir ? baseName(dir) : "";
}

/// Splits a file name into its editable stem and its extension (dot
/// included, e.g. ".flac"), for the results table's inline rename field —
/// only the stem is editable there, the extension shows next to it as plain
/// text. Mirrors `Path::extension()`'s rule on the Rust side (rename.rs)
/// exactly, so what's pre-filled here is exactly what a resubmit without
/// changes round-trips back to: a name that's only a leading dot with no
/// other dot (".hidden") has no extension, anything else splits on the last
/// dot. This is purely a display convenience — the actual extension the file
/// ends up with after a rename is decided server-side from the file's real
/// current path, never from anything this function returns.
export function splitStem(fileName: string): { stem: string; ext: string } {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) return { stem: fileName, ext: "" };
  return { stem: fileName.slice(0, dot), ext: fileName.slice(dot) };
}

function nameFrom(path: string, fallback: string): string {
  const segments = pathParts(path).filter(Boolean);
  let name = segments[segments.length - 1] ?? fallback;
  const m = name.match(/\.([A-Za-z0-9]+)$/);
  if (m?.[1] && AUDIO_EXTS.includes(m[1].toLowerCase())) {
    name = name.slice(0, -(m[1].length + 1));
  }
  return name || fallback;
}

/// Suggested report file name from a single dropped path (folder or file name,
/// with an audio extension stripped).
///
/// `ext` must match the format actually being written. The save dialog appends
/// its own extension when the name it's given doesn't already carry the right
/// one, so offering `Album.csv` while saving JSON produced `Album.csv.json`.
export function reportNameFrom(
  path: string,
  ext: "csv" | "json" | "pdf" = "csv",
  fallback = "FlacCompagnon",
): string {
  return `${nameFrom(path, fallback)}.${ext}`;
}

/// Place an export in the folder its files share, or leave a bare name.
export function besideFiles(paths: string[], name: string): string {
  const dir = commonDir(paths);
  if (!dir || !name) return dir || name;
  const sep = pathSeparator(dir);
  return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
}

/// Same idea for a playlist. Extended M3U conventionally uses `.m3u8` (UTF-8),
/// Simple sticks to the plain `.m3u`.
export function playlistNameFrom(
  path: string,
  ext: "m3u8" | "m3u" = "m3u8",
  fallback = "Playlist",
): string {
  return `${nameFrom(path, fallback)}.${ext}`;
}

// --- Search filter (TopBar) --------------------------------------------------

export const DIGITAL_SILENCE = "Digital silence";

/** Match the precision indicator in the table and the detailed analysis. */
export function effectiveDepthLabel(
  file: Partial<Pick<FileAnalysis, "real_bit_depth" | "bit_depth_evidence">>,
  suffix: string,
): string {
  const bits = file.real_bit_depth;
  if (typeof bits !== "number" || !Number.isFinite(bits)) return "—";
  const prefix = file.bit_depth_evidence?.method === "NarrowGrid" ? "≈" : "";
  return `${prefix}${bits}${suffix}`;
}

type DetectionLabel =
  | "Lossy"
  | "Upscaled"
  | "Upsampled"
  | "Transcoded"
  | "Clean"
  | typeof DIGITAL_SILENCE
  | "—";

/** Shared detection labels for the table, sorting and search. */
export function detectionLabels(d: Detections): DetectionLabel[] {
  if (d.lossy) return ["Lossy"];
  const tags: DetectionLabel[] = [];
  if (d.upscaling) tags.push("Upscaled");
  if (d.upsampling) tags.push("Upsampled");
  if (d.transcoding) tags.push("Transcoded");
  if (tags.length === 0) {
    tags.push(d.summary === "Clean" || d.summary === DIGITAL_SILENCE ? d.summary : "—");
  }
  return tags;
}

export function bandwidthHintText(hint: LossyBandwidthHint): string {
  return `${hint.audio_bitrate_kbps} kbps audio, with an effective cutoff around ${(hint.cutoff_hz / 1000).toFixed(1)} kHz.`;
}

function md5SearchWords(m: FlacMd5Status | null): string {
  if (!m) return "";
  switch (m.state) {
    case "Match":
      return "md5 ok match";
    case "Mismatch":
      return "md5 mismatch";
    case "NoSignature":
      return "";
    case "Present":
      return "md5 present";
    case "Error":
      return `md5 error ${m.detail}`;
  }
}

/// Keep tag values separate so a phrase cannot start in one tag and finish in
/// another. The shared cache already reads them for the tag panel and columns.
export function tagSearchFields(tag: TagSet | null | undefined): string[] {
  if (!tag) return [];
  return [
    tag.title,
    tag.artist,
    tag.album,
    tag.album_artist,
    tag.composer,
    tag.year,
    tag.track,
    tag.track_total,
    tag.disc,
    tag.disc_total,
    tag.genre,
    tag.comment,
    tag.compilation ? "compilation" : "",
    tag.encoder,
    tag.musicbrainz_release_id,
    ...tag.extra.flat(),
  ].filter((value): value is string => Boolean(value));
}

// Reports saved before selective execution contain every analysis.
export function analysisWasRun(file: Pick<FileAnalysis, "analyses_run">, name: string): boolean {
  const checks = file.analyses_run;
  return checks == null || (Array.isArray(checks) && checks.includes(name));
}

/** A partial analysis stores an empty sibling summary for a skipped check. */
export function measuredDiscontinuity(
  file: Pick<Partial<FileAnalysis>, "analyses_run" | "discontinuities" | "error" | "format">,
  kind: "clicks" | "dropouts",
) {
  if (file.error != null || isDsdFormat(file.format ?? "") || !analysisWasRun(file, kind)) {
    return undefined;
  }
  return file.discontinuities?.[kind];
}

/** Match FileAnalysis::measured_clipping for the desktop and web report views. */
export function measuredClipping(
  file: Pick<
    Partial<FileAnalysis>,
    "analyses_run" | "badge" | "clipping" | "detections" | "error" | "pcm_range"
  >,
) {
  const clip = file.clipping;
  if (!clip || file.error != null || isDsdHeaderOnly(file) || !analysisWasRun(file, "clipping")) {
    return undefined;
  }
  const measured =
    file.pcm_range != null ||
    clip.peak > 0 ||
    Number.isFinite(clip.peak_dbfs) ||
    Number.isFinite(clip.true_peak_dbtp) ||
    clip.clipped_samples > 0 ||
    clip.clip_events > 0 ||
    file.detections?.summary === DIGITAL_SILENCE;
  return measured ? clip : undefined;
}

type TrackLevel = "rms_dbfs" | "crest_factor_db";

/** Headroom cue shared by the true peak column and the track summary. */
export const TRUE_PEAK_HEADROOM_DBTP = -1;

/** Describe the same DR bands used to colour the result table. */
export function dynamicRangeBand(dr: number | null | undefined): "good" | "moderate" | "limited" | undefined {
  if (dr == null || !Number.isFinite(dr)) return undefined;
  return dr >= 12 ? "good" : dr >= 8 ? "moderate" : "limited";
}

export function trackLevel(file: Partial<FileAnalysis>, key: TrackLevel) {
  const value = file[key];
  return !file.error && analysisWasRun(file, "dynamics") && value != null && Number.isFinite(value)
    ? value
    : null;
}

export function fmtTrackLevel(file: Partial<FileAnalysis>, key: TrackLevel): string {
  const value = trackLevel(file, key);
  if (value == null) return "—";
  return `${value.toFixed(2)} ${key === "rms_dbfs" ? "dBFS" : "dB"}`;
}

/// Searchable row values and embedded tags, kept as individual fields. A row
/// is searchable by its analysis data while its tags load, then by both.
export function fileSearchFields(f: FileAnalysis, tag?: TagSet | null, albumLufs?: number): string[] {
  const dc = dcOffsetMagnitude(f.dc_offset);
  const localPhase = localPhaseMinimum(f.local_phase, "local");
  const bandPhase = localPhaseMinimum(f.local_phase, "bands");
  const momentary = loudnessPeakValue(f.loudness_peaks?.momentary);
  const shortTerm = loudnessPeakValue(f.loudness_peaks?.short_term);
  const rms = fmtTrackLevel(f, "rms_dbfs");
  const crest = fmtTrackLevel(f, "crest_factor_db");
  const clip = measuredClipping(f);
  const truePeak = clip?.true_peak_dbtp;
  const clicks = measuredDiscontinuity(f, "clicks")?.count;
  const dropouts = measuredDiscontinuity(f, "dropouts")?.count;
  const parts = [
    f.file_name,
    f.path ? folderName(f.path) : "",
    f.format,
    f.codec ?? "",
    f.ext_mismatch ? "extension mismatch" : "",
    f.declared_bits != null ? `${f.declared_bits}-bit` : "float",
    f.real_bit_depth != null ? `${f.real_bit_depth}-bit real` : "",
    `${(f.sample_rate / 1000).toFixed(1)}k`,
    fmtTrackDuration(f.duration_secs) ?? "",
    fmtSize(f.size_bytes),
    fmtCutoff(f),
    `${f.channels}ch`,
    `${stereoLabel(f)}${f.fake_stereo ? " fake stereo" : ""}${f.phase_inverted ? " inverted polarity phase" : ""}`,
    localPhase == null ? "" : `${phaseCorrelationLabel(localPhase)} local phase`,
    bandPhase == null ? "" : `${phaseCorrelationLabel(bandPhase)} band phase`,
    momentary == null ? "" : `${momentary.toFixed(1)} LUFS-M max momentary loudness`,
    shortTerm == null ? "" : `${shortTerm.toFixed(1)} LUFS-S max short-term loudness`,
    f.stereo_balance ? `${stereoBalanceLabel(f.stereo_balance)} balance` : "",
    dc != null ? `${dcOffsetPercent(dc)}% dc offset` : "",
    f.high_frequency_stereo
      ? `${f.high_frequency_stereo.side_to_mid_db.toFixed(1)} dB high frequency hf stereo${f.high_frequency_stereo.narrowed ? " narrowed intensity" : ""}`
      : "",
    clicks ? `${clicks} impulses` : "",
    dropouts ? `${dropouts} dropouts` : "",
    clip
      ? clip.clipped
        ? `${clip.clip_events} clip events clipping`
        : "no clipping"
      : "",
    typeof truePeak === "number" && Number.isFinite(truePeak)
      ? `${truePeak.toFixed(1)} dbtp true peak`
      : "",
    rms === "—" ? "" : `${rms} track rms`,
    crest === "—" ? "" : `${crest} crest factor`,
    f.dr_db != null && Number.isFinite(f.dr_db) ? `${f.dr_db.toFixed(1)} db dynamics` : "",
    f.integrated_lufs != null && Number.isFinite(f.integrated_lufs)
      ? `${f.integrated_lufs.toFixed(1)} lufs loudness`
      : "",
    albumLufs == null ? "" : `${albumLufs.toFixed(1)} album lufs loudness`,
    f.loudness_range_lu != null && Number.isFinite(f.loudness_range_lu)
      ? `${f.loudness_range_lu.toFixed(1)} lu lra loudness range`
      : "",
    detectionLabels(f.detections).join(" ").toLowerCase(),
    f.detections.detail,
    f.lossy_bandwidth_hint ? `bandwidth hint ${bandwidthHintText(f.lossy_bandwidth_hint)}` : "",
    f.badge ?? "",
    md5SearchWords(f.flac_md5),
    // The whole-file fingerprints, so pasting a CRC32 from an .sfv (or an
    // MD5 from anywhere) finds its file — which is most of the reason to
    // have them at all. Included even though both columns are hidden by
    // default: the search filters files, not visible cells.
    f.file_md5 ?? "",
    f.file_crc32 ?? "",
    f.error ?? "",
  ];
  return [...parts.filter(Boolean), ...tagSearchFields(tag)];
}

/// Match the query as one phrase inside a single row or tag field. Separators
/// may vary (a space in the query also finds a hyphen in a filename), and the
/// last word may be a prefix while it is still being typed. Folding accents
/// lets a plain-letter query find names with diacritics.
///
/// A closed "16-" therefore finds "16-bit" without matching "160 MB".
export function matchesSearch(fields: readonly string[], query: string): boolean {
  const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const foldedQuery = fold(query);
  const words = foldedQuery.match(/[\p{L}\p{N}]+/gu);
  if (!words) return true;
  const lastWordOpen = /[\p{L}\p{N}]$/u.test(foldedQuery);
  const letterOrNumber = "[\\p{L}\\p{N}]";
  const pattern = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])${words.join("[^\\p{L}\\p{N}]+")}${lastWordOpen ? "" : `(?!${letterOrNumber})`}`,
    "u",
  );
  return fields.some((field) => pattern.test(fold(field)));
}

/** Label the same start/stop action in the results row and its context menu. */
export function playbackActionLabel(playing: boolean, requestId: number | null): string {
  if (!playing) return "Play";
  return requestId == null ? "Cancel opening" : "Stop";
}
