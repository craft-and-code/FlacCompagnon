// Types mirroring the Rust `serde` payloads exchanged with the Tauri backend.

export type InspectionEnvelope = { min: number[]; max: number[]; rms: number[]; mean_square: number };
export type InspectionLoudnessPoint = {
  time: number;
  momentary: number | null;
  shortTerm: number | null;
};
export interface InspectionPeaks {
  clips: { start: number; channel: number; end?: number }[];
  count: number;
  peak: number;
  truePeak: number;
  time: number;
  channel: number;
}
export interface InspectionOverview {
  sampleRate: number;
  numberOfChannels: number;
  duration: number;
  digest: string;
  crc: string;
  overview: InspectionEnvelope;
  peaks: InspectionPeaks;
}
export interface OpenedInspection extends InspectionOverview {
  savedViews: string[] | null;
  streamed: boolean;
}
export interface InspectionOpenOptions {
  fast: boolean;
  policy: "auto" | "live" | "cached";
  expectedCrc32?: string | null;
}
export interface ExportPreviewFile {
  file: string;
  unavailable?: boolean;
}
export interface SavedInspectionImage {
  folder: "spectrograms" | "spectres";
  name: string;
}
export interface SavedInspectionImages {
  images: SavedInspectionImage[];
  digest: string | null;
  batchName: string;
}
export type InspectionTransform = import("./inspection/model").AnalysisRequest;

export interface Detections {
  upscaling: boolean;
  upsampling: boolean;
  // A plain boolean like its two siblings above. It used to be a three-state
  // enum whose middle value, "suspected", was raised by a gentle spectral
  // roll-off — which is what naturally dark acoustic and analog-tape masters
  // look like, so it accused a whole genre. Transcoding is now decided only
  // by the codec-lattice detectors, which either find the lattice or don't.
  transcoding: boolean;
  transcode_signatures?: {
    mp3: boolean;
    aac: "stable" | "uncertain" | "unverified" | null;
  } | null;
  lossy?: boolean;
  detail: string;
  // "Clean", "Flagged", "Digital silence" or the placeholder "Not analyzed".
  summary: string;
}

export interface LossyBandwidthHint {
  audio_bitrate_kbps: number;
  cutoff_hz: number;
}

/// Mirrors `core::analysis::spectrum::BandEdge`: where the spectrum stops and
/// how abruptly.
export interface BandEdge {
  hz: number;
  drop_db: number;
}

/// Mirrors `core::analysis::bitrate_estimate::BitrateEstimate`: what the audio
/// is worth, never above the file's own bitrate.
export interface BitrateEstimate {
  kbps: number;
  basis: "consistent" | "lower" | "lower_unconfirmed" | "untested";
  /// The lowpass that set a lower number.
  lowpass_hz?: number | null;
}

export interface ClippingInfo {
  clipped_samples: number;
  clip_events: number;
  peak: number;
  peak_dbfs: number;
  true_peak: number;
  true_peak_dbtp: number;
  clipped: boolean;
}

export type FlacMd5Status =
  | { state: "NoSignature" }
  | { state: "Present" }
  | { state: "Match" }
  | { state: "Mismatch" }
  | { state: "Error"; detail: string };

export type StereoBalance =
  | { state: "Measured"; right_minus_left_db: number }
  | { state: "LeftSilent" }
  | { state: "RightSilent" };

export interface HighFrequencyStereo {
  // Side/Mid energy ratios in dB. More negative means less high-band stereo width.
  side_to_mid_db: number;
  reference_side_to_mid_db: number;
  narrowed_block_fraction: number;
  // A conservative high-frequency narrowing cue, not a codec verdict.
  narrowed: boolean;
}

export interface DcOffset {
  // Normalized amplitude means in decoded channel order; multiply by 100 for %.
  channel_means: number[];
  max_abs: number;
}

export interface PhaseSummary {
  correlation: number;
  minimum_correlation: number;
  minimum_start_secs: number;
  opposed_fraction: number;
  eligible_windows: number;
}

export interface LoudnessPeak {
  lufs: number;
  start_secs: number;
}

export interface LoudnessPeaks {
  momentary: LoudnessPeak | null;
  short_term: LoudnessPeak | null;
}

export interface BandPhase {
  low_hz: number;
  high_hz: number;
  summary: PhaseSummary | null;
}

export interface LocalPhase {
  window_secs: number;
  hop_secs: number;
  analyzed_windows: number;
  broadband: PhaseSummary | null;
  bands: BandPhase[];
}

export interface DiscontinuityEvent {
  channel: number;
  start_secs: number;
  duration_secs: number;
}

export interface EventSummary {
  // Events on different channels count separately; at most 32 locations.
  count: number;
  events: DiscontinuityEvent[];
}

export interface DiscontinuityAnalysis {
  clicks: EventSummary;
  dropouts: EventSummary;
}

export interface Comparison {
  identical: boolean;
  sample_rate: number;
  offset_frames: number;
  compared: number;
  differing: number;
  max_difference_dbfs: number | null;
  length_difference_frames: number;
  incomparable: string | null;
}

export interface FileAnalysis {
  /** Complete album evidence is opaque to the UI; native code owns admission. */
  album_loudness?: unknown;
  // Missing on legacy reports; affected decoder results need a fresh analysis.
  decoder_provenance?: string | null;
  // Missing/null means a complete legacy or desktop analysis.
  analyses_run?: string[] | null;
  path: string;
  file_name: string;
  format: string;
  // The codec inside `format`, when that distinction means something (an MP4
  // can hold ALAC or AAC) — `null` for single-codec containers, where it
  // would just repeat `format`. See core's `FileAnalysis::codec` doc comment.
  codec: string | null;
  ext_mismatch: boolean;
  sample_rate: number;
  channels: number;
  declared_bits: number | null;
  duration_secs: number;
  samples_per_channel?: number | null;
  // On-disk size in bytes, read from the filesystem by the Rust side so it
  // matches what the OS reports (never derived from bitrate × duration).
  size_bytes: number;
  // Average bitrate of the audio in kbps, tags and cover art excluded where
  // the decoder counts its packets — `null` when the duration isn't known.
  bitrate_kbps: number | null;
  lossy_bandwidth_checked?: boolean;
  lossy_bandwidth_hint?: LossyBandwidthHint | null;
  band_edge?: BandEdge | null;
  bitrate_estimate?: BitrateEstimate | null;
  // Filesystem modification time, Unix seconds — `null` if unreadable.
  modified_unix: number | null;
  modified_subsec_nanos?: number | null;
  detections: Detections;
  cutoff_hz: number | null;
  cutoff_ratio: number | null;
  spectral_rolloff_85_hz?: number | null;
  real_bit_depth: number | null;
  bit_depth_revision?: number | null;
  signal_revision?: number | null;
  // Exact occupied bits can include low-level noise around an inferred grid.
  bit_depth_evidence?: { stored_bits: number; method: "Stored" | "NarrowGrid" } | null;
  // The transcoding evidence, 0..1 — see Rust's `FileAnalysis::lattice_score`.
  // `null` means the search did not run, which is not the same as a low score.
  lattice_score: number | null;
  fake_stereo: boolean | null;
  // Older JSON reports omit these measurements.
  phase_correlation?: number | null;
  stereo_side_mid?:
    | { state: "Measured"; side_to_mid_db: number }
    | { state: "MidOnly" | "SideOnly" }
    | null;
  stereo_mid_side_energy?: { mid: number; side: number } | null;
  phase_inverted?: boolean | null;
  stereo_balance?: StereoBalance | null;
  high_frequency_stereo?: HighFrequencyStereo | null;
  dc_offset?: DcOffset | null;
  local_phase?: LocalPhase | null;
  badge: string | null;
  clipping: ClippingInfo;
  pcm_range?: { min: number; max: number } | null;
  dr_db: number | null;
  // Whole-track levels, absent in older JSON reports.
  rms_dbfs?: number | null;
  crest_factor_db?: number | null;
  noise_floor?: {
    window_secs: number;
    complete_windows: number;
    eligible_windows: number;
    quiet_percentile_dbfs: number | null;
    median_dbfs: number | null;
    estimate_dbfs: number | null;
  } | null;
  integrated_lufs?: number | null;
  loudness_peaks?: LoudnessPeaks | null;
  loudness_range_lu?: number | null;
  discontinuities?: DiscontinuityAnalysis | null;
  flac_md5: FlacMd5Status | null;
  // Fingerprints of the *file's bytes* — tags and cover art included — as
  // lowercase hex. Not to be confused with `flac_md5`, which is about the
  // decoded audio: see Rust's `core::hash` module docs. `null` when the file
  // could not be read.
  file_md5: string | null;
  file_crc32: string | null;
  error: string | null;
}

// One file's move, found by `relocate_paths` — mirrors Rust's
// `services::relocate::Relocation`.
export interface Relocation {
  from: string;
  to: string;
}

export interface FolderReport {
  root: string;
  files: FileAnalysis[];
  has_flac: boolean;
}

export type ProgressTask = "analysis" | "spectrogram" | "pdf";

export interface Progress {
  current: number;
  total: number;
  file: string;
}

/// Mirrors `analysis_status.rs`: a snapshot of a running analysis batch.
export type AnalysisStage = "fingerprinting" | "probing" | "decoding" | "transcoding_search";
export interface AnalysisActiveFile {
  /** Position in the batch's scan order, unique even for identical basenames. */
  index: number;
  file: string;
  stage: AnalysisStage;
  elapsed_ms: number;
  size_bytes: number;
}
export interface AnalysisStatus {
  phase: "scanning" | "analyzing";
  root: string;
  found: number;
  skipped: number;
  scan_ms: number;
  total: number;
  total_bytes: number;
  done: number;
  done_bytes: number;
  elapsed_ms: number;
  /** Current compute limit across all files and their codec searches. */
  threads: number;
  active: AnalysisActiveFile[];
}
/// One finished file of a running batch (`analyze://file`).
export interface AnalysisFileDone {
  file: FileAnalysis;
  elapsed_ms: number;
}

export type AlbumUpdates = Record<string, unknown>;

export interface AnalysisBatch {
  report: FolderReport;
  album_updates: AlbumUpdates;
  changed_paths: string[];
  skipped: number;
  cancelled: boolean;
}

export interface AlbumProgress {
  position: number;
  total: number;
  album: string;
}

export interface AlbumBatch {
  album_updates: AlbumUpdates;
  measured: number;
  errors: string[];
  cancelled: boolean;
}

/** Mirrors `commands::signature::SignProgress`. */
export interface SignProgress {
  position: number;
  total: number;
  file: string;
}

/** Mirrors `commands::signature::SignBatch`. */
export interface SignBatch {
  signed: string[];
  already_signed: number;
  errors: string[];
  cancelled: boolean;
}

/** Mirrors `updates::release::UpdateInfo`. */
export interface UpdateInfo {
  current: string;
  latest: string;
  newer: boolean;
  notes: string;
  published: string;
  page: string;
  asset: { name: string; size: number } | null;
}

/** Mirrors `commands::lookup::DownloadProgress`. */
export interface DownloadProgress {
  received: number;
  total: number;
}

export interface SpectroSummary {
  total: number;
  rendered: number;
  failed: number;
  cancelled: boolean;
  spectrogram_dirs: string[];
  errors: string[];
}

/** Mirrors `commands::pdf_report::PdfTrack`. */
export interface PdfTrack {
  file: FileAnalysis;
  warnings: string[];
}

/** Mirrors `commands::pdf_report::PdfSummary`. */
export interface PdfSummary {
  path: string;
  tracks: number;
  cancelled: boolean;
  without_charts: string[];
}

export type SpectrogramSize = "half" | "full";
export type { SpectrogramColor } from "./spectrogramColors";

// --- Tags (editor panel + thumbnail column) ----------------------------------

export interface CoverArt {
  mime: string;
  width: number;
  height: number;
  size_bytes: number;
  // Picture role from the tag ("CoverFront", "CoverBack", "Other", ...) —
  // localized for display by the frontend.
  picture_type: string;
  data_base64: string;
}

export interface TagSet {
  title: string | null;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  composer: string | null;
  year: string | null;
  track: string | null;
  track_total: string | null;
  disc: string | null;
  disc_total: string | null;
  genre: string | null;
  comment: string | null;
  compilation: boolean;
  extra: [string, string][];
  pictures: CoverArt[];
  // Preview failures do not make the text tags unreadable or remove original artwork.
  picture_warnings: string[];
  // MusicBrainz Release ID already in the file's tags (e.g. from Picard), if
  // any — lets "Search online" skip straight to that exact release.
  musicbrainz_release_id: string | null;
  // The tool that produced this file, when it left a signature behind (FLAC's
  // Vorbis comment vendor string, an MP3's ID3v2 TSSE frame, ...). Read-only —
  // no counterpart in TagEdits.
  encoder: string | null;
}

export interface TagReadResult {
  path: string;
  tags: TagSet | null;
  error: string | null;
}

// Backs the results table's inline rename — the new path and file name of a
// file just renamed on disk (`rename_file`). `file_name` comes from the
// backend rather than being re-derived from `path` on the frontend, so a
// Windows-style "\" separator doesn't need its own regex here too.
export interface RenameResult {
  path: string;
  file_name: string;
}

// Rust's `FieldEdit` is three-way (leave alone / clear / set),
// not a plain optional value — needed so a field the user never touched
// doesn't clobber files in the selection that had a *different* value than
// the one shown ("multiple values"). Default (externally tagged) serde
// representation: unit variants serialize as bare strings, the `Set` tuple/
// struct variant as `{ Set: ... }`.
export type FieldEdit = "Unset" | "Clear" | { Set: string };
export type CoverEdit =
  | { Clear: { picture_type: string } }
  | { Set: { mime: string; data_base64: string; picture_type: string } };

export interface TagEdits {
  title: FieldEdit;
  artist: FieldEdit;
  album: FieldEdit;
  album_artist: FieldEdit;
  composer: FieldEdit;
  year: FieldEdit;
  track: FieldEdit;
  track_total: FieldEdit;
  disc: FieldEdit;
  disc_total: FieldEdit;
  genre: FieldEdit;
  comment: FieldEdit;
  // `null` leaves the compilation flag untouched.
  compilation: boolean | null;
  pictures: CoverEdit[];
  // Sparse add/edit/remove instructions for extended tags, keyed by the same
  // raw format-specific tag name `TagSet.extra` pairs use — see Rust's
  // `TagEdits::extra` doc comment.
  extra: [string, FieldEdit][];
}

// One entry in the extended-tags pop-in's "+" picker — mirrors Rust's
// `services::tags::AddableTag`.
export interface AddableTag {
  key: string;
  label: string;
}

export interface TagWriteSummary {
  total: number;
  written: number;
  failed: number;
  errors: string[];
}

export interface PlaybackWaveform {
  duration_ms: number;
  peaks: number[];
  bucket_frames: number;
  sample_rate: number;
}

export interface PlaybackFinished {
  request_id: number;
}

// An approximate loudness reading (0..1, an RMS of the samples about to play,
// not a calibrated measurement) for the equalizer bars — see
// `src-tauri/src/playback.rs`'s emission side.
export interface PlaybackLevel {
  request_id: number;
  level: number;
}

// The current playhead, throttled the same way as `PlaybackLevel` — drives
// the footer's seek bar.
export interface PlaybackPosition {
  request_id: number;
  position_secs: number;
  seek_revision: number;
}

// --- Online tag lookup (MusicBrainz + Discogs) -------------------------------

export type LookupSource = "MusicBrainz" | "Discogs";

// The system credential store reports presence only, never its secret value.
export interface DiscogsCredentialStatus {
  configured: boolean;
}

export interface LookupCandidate {
  source: LookupSource;
  id: string;
  title: string;
  artist: string;
  year: string | null;
  track_count: number | null;
}

export interface LookupTrack {
  position: string;
  title: string;
}

export interface LookupRelease {
  title: string;
  artist: string;
  year: string | null;
  tracks: LookupTrack[];
  cover: CoverArt | null;
}

// --- Playlist export (Extended M3U) ------------------------------------------

export interface PlaylistEntry {
  path: string;
  duration_secs: number;
  title: string | null;
  artist: string | null;
}

export type PlaylistFormat = "Simple" | "Extended";

// --- Conversion (ConvertPanel) ------------------------------------------------

// Mirrors Rust's `services::convert::ConvertFormat` (`#[serde(rename_all =
// "lowercase")]` on a unit-only enum serializes as a plain string).
export type ConvertFormat = "flac" | "opus" | "mp3" | "wav";

// How hard the FLAC encoder should search for a smaller representation.
// Deliberately not libFLAC's -0..-8: this app encodes with `flacenc`, whose
// knobs are its own, so those labels would promise an equivalence the output
// does not have. Every level is lossless — only the time spent and the
// resulting size change. Mirrors Rust's `services::convert::FlacEffort`.
export type FlacEffort = "fast" | "balanced" | "maximum";

export interface ConvertSettings {
  format: ConvertFormat;
  // kbps, only meaningful for "opus"/"mp3" — ignored (and may be omitted) for
  // "flac"/"wav". `null`/omitted falls back to the backend's own default for
  // whichever lossy format is picked.
  bitrate_kbps: number | null;
  // How hard to search when the target is FLAC. Ignored for other formats.
  flac_effort: FlacEffort;
  // Stamp the converted file with the source's last-modified date. Applies to
  // every format — it describes the file written, not the codec that wrote
  // it — which is why it sits beside "copy other files" and not under FLAC.
  preserve_modtime: boolean;
}

// One audio file queued for conversion, and the folder its output layout is
// measured against — the parent of whatever the user dropped, so a dropped
// folder is itself recreated at the destination. Carried per file rather than
// recomputed later: once folders are expanded into files, nothing downstream
// can tell what was dropped. Mirrors `SourceEntry` in commands/convert.rs.
export interface ConvertSource {
  path: string;
  base: string;
}

export interface ConvertSummary {
  total: number;
  converted: number;
  failed: number;
  // Non-audio files (covers, playlists, spectrograms, ...) copied verbatim —
  // 0 unless the "copy other files" option was on.
  copied: number;
  output_root: string;
  // One "name: reason" message per failed file — a batch keeps going past a
  // single bad file rather than aborting the rest.
  errors: string[];
  // Files that converted but whose tags could not be carried over. Separate
  // from `errors` because these files exist and play: reporting them as
  // failures would send the user looking for output that is already there.
  tag_warnings: string[];
}

/** Exact-request decode/device failure; separate from natural completion. */
export interface PlaybackFailure {
  request_id: number;
  message: string;
}

// Desired settings are captured per track; actual output arrives in Started.
/** Source-owner evidence, captured with one Play; DSP documents remain opaque. */
export interface PlaybackAnalysis {
  analyses_run: string[] | null;
  path: string;
  size_bytes: number;
  modified_unix: number | null;
  format: string;
  codec: string | null;
  channels: number;
  bits_per_sample: number | null;
  decoder_provenance: string | null;
  track_lufs: number | null;
  peak: number | null;
}
export interface PlaybackOutputSettings {
  mode: "pcm" | "dop" | "integer";
  device_id: string | null;
  dop_compatible: boolean;
  profile_json?: string | null;
  /** Entire captured playback selection; never reconstructed from a changed filter mid-session. */
  album_programme?: string[];
  album_reports?: unknown[];
  analysis?: PlaybackAnalysis | null;
}

/** Native OS transport commands; mirrored by media_controls::MediaAction. */
export type MediaAction = "play" | "pause" | "toggle" | "previous" | "next" | "stop";
export interface PlaybackDevice {
  id: string;
  name: string;
}
export type PlaybackTransport =
  | { mode: "pcm"; source_rate: number; output_rate: number }
  | {
      mode: "integer";
      source_rate: number;
      source_bits: number;
      source_channels: number;
      duration_secs: number | null;
    }
  | {
      mode: "dop";
      source_rate: number;
      carrier_rate: number;
      source_channels: number;
      duration_secs: number;
    };
export interface PlaybackStarted {
  request_id: number;
  transport: PlaybackTransport;
}

export interface PlaybackGain {
  volume: number;
  muted: boolean;
}
