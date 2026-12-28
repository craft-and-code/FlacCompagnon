// Thin typed wrappers around the Tauri backend commands.

import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { Channel, invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { DEFAULT_SPECTROGRAM_COLOR } from "./spectrogramColors";
import type {
  AddableTag,
  AlbumBatch,
  AlbumProgress,
  AnalysisBatch,
  Comparison,
  ConvertSettings,
  ConvertSource,
  ConvertSummary,
  CoverArt,
  DiscogsCredentialStatus,
  DownloadProgress,
  FileAnalysis,
  FolderReport,
  InspectionEnvelope,
  InspectionLoudnessPoint,
  InspectionOpenOptions,
  InspectionTransform,
  LookupCandidate,
  LookupRelease,
  OpenedInspection,
  PlaybackDevice,
  PlaybackGain,
  PlaybackOutputSettings,
  PlaybackWaveform,
  PlaylistEntry,
  PlaylistFormat,
  Relocation,
  RenameResult,
  SavedInspectionImage,
  SavedInspectionImages,
  SignBatch,
  SignProgress,
  PdfSummary,
  PdfTrack,
  SpectroSummary,
  SpectrogramColor,
  SpectrogramSize,
  TagEdits,
  TagReadResult,
  TagWriteSummary,
  UpdateInfo,
} from "./types";

export const setDockStatus = (progress: number | null, failed: boolean, badge: number | null) =>
  invoke<void>("set_dock_status", { progress, failed, badge });

// The plugin's sendNotification returns void, so use its command to handle
// delivery errors without interrupting the Dock alerts.
export const sendScanNotification = (body: string) =>
  invoke<void>("plugin:notification|notify", {
    options: { title: "FlacCompagnon: analysis finished", body },
  });

const listedTrack = (file: FileAnalysis) => ({
  path: file.path,
  size_bytes: file.size_bytes,
  modified_unix: file.modified_unix,
  modified_subsec_nanos: file.modified_subsec_nanos ?? null,
  analysis_failed: file.error != null,
  format: file.format,
  codec: file.codec,
  channels: file.channels,
  declared_bits: file.declared_bits,
  flac_md5: file.flac_md5 ?? null,
  file_md5: file.file_md5 ?? null,
  decoder_provenance: file.decoder_provenance ?? null,
  bit_depth_revision: file.bit_depth_revision ?? null,
  signal_revision: file.signal_revision ?? null,
  samples_per_channel: file.samples_per_channel ?? null,
  spectral_rolloff_85_hz: file.spectral_rolloff_85_hz ?? null,
  lossy_bandwidth_checked:
    file.lossy_bandwidth_checked === true || file.lossy_bandwidth_hint != null,
  has_album_evidence: file.album_loudness != null,
  analyses_run: file.analyses_run ?? null,
});

/** `analyses` is Settings › Checks to run; `null` runs every check. */
export const analyzePaths = (targets: string[], files: FileAnalysis[], analyses: string[] | null) =>
  invoke<AnalysisBatch>("analyze_paths", { targets, listed: files.map(listedTrack), analyses });

export const pickAudioTargets = (analyze: boolean) => invoke<string[]>("pick_audio_targets", { analyze });

export const openAudioPaths = (targets: string[]) =>
  invoke<FolderReport>("open_audio_paths", { targets });

export const measureAlbumLoudness = (
  files: FileAnalysis[],
  selected: string[],
  onProgress: (progress: AlbumProgress) => void,
) =>
  invoke<AlbumBatch>("measure_album_loudness", {
    listed: files.map((file) => ({
      ...listedTrack(file),
      album_loudness: file.album_loudness ?? null,
    })),
    selected,
    onProgress: new Channel(onProgress),
  });

// Tools → Add Missing MD5 Signatures… re-encodes and verifies unsigned FLAC files.
export const addFlacMd5 = (paths: string[], onProgress: (progress: SignProgress) => void) =>
  invoke<SignBatch>("add_flac_md5", { paths, onProgress: new Channel(onProgress) });

// Tools → Compare Two Selected Files… checks the decoded audio.
export const compareAudio = (a: string, b: string) => invoke<Comparison>("compare_audio", { a, b });

// Tools → Check for Updates…: the only other commands that reach the network.
export const checkForUpdates = () => invoke<UpdateInfo>("check_for_updates");
export const downloadUpdate = (version: string, onProgress: (progress: DownloadProgress) => void) =>
  invoke<string>("download_update", { version, onProgress: new Channel(onProgress) });
export const openUpdateInstaller = (path: string) =>
  invoke<void>("open_update_installer", { path });
export const openReleasePage = (page: string) => invoke<void>("open_release_page", { page });

export const generateSpectrograms = <T>(
  targets: string[],
  size: SpectrogramSize = "half",
  color: SpectrogramColor = DEFAULT_SPECTROGRAM_COLOR,
  preview: Channel<T>,
) => invoke<SpectroSummary>("generate_spectrograms", { targets, size, color, preview });

export const syncSpectrogramSize = (size: SpectrogramSize) => emit("spectrogram://size", size);
export const syncSpectrogramColor = (color: SpectrogramColor) => emit("spectrogram://color", color);
// The native menu shows the inspector's choices with the same checkmarks.
export const syncSpectrogramSpeed = (speed: string) => emit("spectrogram://speed", speed);
export const syncSpectrogramLoad = (load: string) => emit("spectrogram://load", load);

// Report export is two separate commands (not one that always writes both)
// so the menu bar's standalone "Export CSV"/"Export JSON" can write just one
// file — the toolbar's combined "Save…" calls both in sequence itself
// instead of the backend duplicating that combination. Each forces its own
// extension from `dest`'s stem, so either may be called with any `dest`.
export const saveReportCsv = (dest: string, report: FolderReport) =>
  invoke<string>("save_report_csv", { dest, report });

export const saveReportJson = (dest: string, report: FolderReport) =>
  invoke<string>("save_report_json", { dest, report });

// One PDF for the selected tracks; charts are measured from the audio again.
export const savePdfReport = <T>(dest: string, tracks: PdfTrack[], created: string, preview: Channel<T>) =>
  invoke<PdfSummary>("save_pdf_report", { dest, tracks, created, preview });

// Re-imports a previously-saved JSON report (dropped onto the window).
export const loadReport = (path: string) => invoke<FolderReport>("load_report", { path });

export const cancelTask = () => invoke<void>("cancel_task");

export const startFileDrag = (paths: string[], icon: string) =>
  startDrag({ item: paths, icon, mode: "copy" });

export const revealInFolder = (path: string) => invoke("reveal_in_folder", { path });

// Selects several files at once: one file-browser window per folder (at most
// five folders). Missing files are skipped; it fails only if none exist.
export const revealFiles = (paths: string[]) => invoke("reveal_files", { paths });

// Opens a folder's own contents in the OS file browser — unlike
// `revealInFolder`, which selects a file within its *parent*. Backs the
// results header's folder icon next to the analyzed root path.
export const openFolder = (path: string) => invoke("open_folder", { path });

// Which of `paths` are no longer files on disk. Returns only the missing
// ones, so an empty array means everything is where the table says it is.
// Backs the results table's refresh button and the automatic check after a
// saved report is reloaded — see useMissingFiles.ts for why the answer is
// never stored in `FileAnalysis`.
export const missingPaths = (paths: string[]) => invoke<string[]>("missing_paths", { paths });

// Looks for each missing file by name under `root`, returning the moves it
// found. Nothing is written — the caller repoints the listing, and the user
// still has to save the report for the new paths to survive the session.
export const relocatePaths = (missing: string[], root: string) =>
  invoke<Relocation[]>("relocate_paths", { missing, root });

// Renames a file on disk to `newStem` plus its existing extension — the
// backend re-appends the extension itself rather than trusting a full name
// from the frontend, so the results table's inline rename can never smuggle
// a different one through even if this wrapper were bypassed. Returns the
// new path and file name. Listed paths reserve names even for missing tracks.
export const renameFile = (path: string, newStem: string, listedPaths: string[]) =>
  invoke<RenameResult>("rename_file", { path, newStem, listedPaths });

// Tags: read-only batch used to pre-fill the thumbnail column and (later)
// the tag panel. Errors are per-file (e.g. DSD isn't taggable), not thrown.
export const readTagsBatch = (paths: string[], includePictures = true) =>
  invoke<TagReadResult[]>(
    "read_tags_batch",
    includePictures ? { paths } : { paths, includePictures },
  );

// Tags: batch write — the tag panel's Save button. Applies the same edits to
// every file in `paths`; per-file failures are reported in the summary
// rather than throwing, so one locked/read-only file doesn't abort the rest.
export const writeTagsBatch = (paths: string[], edits: TagEdits) =>
  invoke<TagWriteSummary>("write_tags_batch", { paths, edits });

// A plain image file (not one of the analyzed audio files) dropped onto the
// tag panel's cover box — backs "drop an image to replace every selected
// file's cover".
export const readCoverImage = (path: string) => invoke<CoverArt>("read_cover_image", { path });

// Writes a cover (already in hand as base64 — no re-read from any tag) out as
// a plain file in `dir`, backing the tag panel's "extract cover(s)" button.
// `pictureType` selects the base name ("cover", "back", etc.), and `index`
// numbers additional images of that type so they do not overwrite each other.
// Returns the path actually written.
export const extractCoverArt = (
  dir: string,
  mime: string,
  dataBase64: string,
  pictureType: string,
  index: number,
) => invoke<string>("extract_cover_art", { dir, mime, dataBase64, pictureType, index });

// The extended-tags pop-in's "+" picker: common tags this one representative
// file's format can actually take, curated on the Rust side (lofty has no
// full-enumeration API to derive this from).
export const listAddableTags = (path: string) =>
  invoke<AddableTag[]>("list_addable_tags", { path });

// Playback: single-track preview. `playTrack` returns a request id used to
// match the `playback://finished` event to the track that was actually
// still playing when it fired (a fast stop+replay could otherwise let a
// stale "finished" from the previous track trigger auto-advance).
export const playTrack = (
  path: string, output?: PlaybackOutputSettings, startSeconds?: number, inspectionId?: number,
) => invoke<number>("play_track", {
  path,
  output,
  ...(startSeconds == null ? {} : { startSeconds }),
  ...(inspectionId == null ? {} : { inspectionId }),
});
export const playbackGain = () => invoke<PlaybackGain>("playback_gain");
export const playbackProfile = (
  profile: string | null = null,
  responseRate: number | null = null,
  operation: string | null = null,
  applyRequestId: number | null = null,
) =>
  invoke<string>("playback_profile", {
    profile,
    ...(responseRate === null ? {} : { responseRate }),
    ...(operation === null ? {} : { operation }),
    ...(applyRequestId === null ? {} : { applyRequestId }),
  });
/** Shared live filter admission; source/clock/protection changes explicitly need reopen. */
export async function applyPlaybackProfile(
  profile: string,
  requestId: number,
): Promise<"live_filters" | "next_open"> {
  const result = JSON.parse(await playbackProfile(profile, null, null, requestId));
  if (result?.version !== 1 || !["live_filters", "next_open"].includes(result.application))
    throw Error("Invalid DSP update acknowledgement.");
  return result.application;
}
/** Shared local-user preset library; the host never parses or persists DSP records. */
export const playbackPresets = (request: string) => invoke<string>("playback_presets", { request });
export const playbackDevices = () => invoke<PlaybackDevice[]>("playback_devices");
export const mediaControlsStatus = () => invoke<void>("media_controls_status");

export const stopPlayback = () => invoke("stop_playback");

// Playback: pause the current track in place (the footer's play/pause
// button) and resume it — unlike `stopPlayback`, which tears the stream down
// and forgets the position, this keeps both, so resuming is instant.
/** Control only the exact accepted Play request, never whichever track starts later. */
export const pausePlayback = (requestId: number) => invoke("pause_playback", { requestId });
export const resumePlayback = (requestId: number, inspectionId?: number) =>
  invoke("resume_playback", { requestId, ...(inspectionId == null ? {} : { inspectionId }) });

// Playback: move the current track's playhead — the footer's seek bar,
// dragged or clicked.
export const seekPlayback = (requestId: number, seconds: number, seekRevision: number, inspectionId?: number) =>
  invoke("seek_playback", {
    requestId, seconds, seekRevision, ...(inspectionId == null ? {} : { inspectionId }),
  });
export const playbackWaveform = (requestId: number, path: string, prefetch = false) =>
  invoke<PlaybackWaveform>(
    "playback_waveform",
    prefetch ? { requestId, path, prefetch } : { requestId, path },
  );

// Playback: volume (0..1) and mute. Plain atomics on the Rust side (see
// `playback::set_volume`'s doc comment), so neither can fail.
export const setVolume = (volume: number) => invoke("set_volume", { volume });
export const setMuted = (muted: boolean) => invoke("set_muted", { muted });

// Online lookup: the tag panel's "Search online" button. Search returns a
// short candidate list; picking one fetches its full detail (track list +
// cover) to stage into the tag panel. Discogs calls need the user's own
// personal API token, read by the backend from system credential storage.
export const lookupMusicbrainz = (query: string) =>
  invoke<LookupCandidate[]>("lookup_musicbrainz", { query });

export const lookupMusicbrainzDetail = (id: string) =>
  invoke<LookupRelease>("lookup_musicbrainz_detail", { id });

export const getDiscogsCredentialStatus = () =>
  invoke<DiscogsCredentialStatus>("discogs_credential_status");

export const saveDiscogsToken = (token: string) =>
  invoke<DiscogsCredentialStatus>("save_discogs_token", { token });

export const deleteDiscogsToken = () => invoke<DiscogsCredentialStatus>("delete_discogs_token");

export const migrateDiscogsToken = (token: string) =>
  invoke<DiscogsCredentialStatus>("migrate_discogs_token", { token });

export const lookupDiscogs = (query: string) =>
  invoke<LookupCandidate[]>("lookup_discogs", { query });

export const lookupDiscogsDetail = (id: string) =>
  invoke<LookupRelease>("lookup_discogs_detail", { id });

// Playlist export: the frontend builds each entry (order, duration, cached
// tags) — this just turns them into Simple or Extended M3U text and writes
// it. Returns the path actually written: the backend forces the extension to
// match the chosen format, so it may differ from `dest`.
export const savePlaylist = (dest: string, entries: PlaylistEntry[], format: PlaylistFormat) =>
  invoke<string>("save_playlist", { dest, entries, format });

// Conversion: the panel's own imported tracks/folders (`targets`, independent
// of the main results table), re-encoded under `outputRoot` mirroring their
// source layout. `copyOthers` also copies every non-audio file sharing a
// source folder (covers, `.m3u` playlists, generated spectrograms, ...)
// verbatim, unconverted — "tout ou rien", no per-file choice. Progress
// arrives on the `convert://progress` event, same `Progress` shape analysis
// and spectrogram rendering already use.
// Expands dropped folders into the tracks they hold, so the conversion panel
// lists (and counts) real files rather than whatever was dropped. Same walk
// and same filtering `convert_files` performs, so the two cannot disagree.
// Each file comes back with the folder its output layout is measured
// against, recorded from what was dropped — see `ConvertSource`.
export const listConvertSources = (targets: string[]) =>
  invoke<ConvertSource[]>("list_convert_sources", { targets });

export const convertFiles = (
  targets: ConvertSource[],
  outputRoot: string,
  settings: ConvertSettings,
  copyOthers: boolean,
) =>
  invoke<ConvertSummary>("convert_files", {
    targets,
    outputRoot,
    settings,
    copyOthers,
  });

/** Stream a whole-track spectrogram during decoding unless a saved view or cache can supply it. */
export const openInspection = <T>(
  id: number,
  path: string,
  prefix: string,
  options: InspectionOpenOptions,
  preview: Channel<T>,
) => invoke<OpenedInspection>("open_inspection", { id, path, prefix, options, preview });
export const closeInspection = (id: number) => invoke<void>("close_inspection", { id });
export const verifyInspectionSource = (id: number) => invoke<void>("verify_inspection_source", { id });
export const inspectionSpectrum = <T>(
  id: number, request: InspectionTransform, fast: boolean, preview?: Channel<T>,
) => invoke<ArrayBuffer>("inspection_spectrum", { id, request, fast, preview: preview ?? new Channel<T>(), retry: !preview });
export const inspectionWaveform = (
  id: number,
  start: number,
  end: number,
  channel: string,
  split: boolean,
) => invoke<InspectionEnvelope[]>("inspection_waveform", { id, start, end, channel, split });
export const inspectionLoudness = (id: number) =>
  invoke<InspectionLoudnessPoint[]>("inspection_loudness", { id });
export const inspectionThumbnail = (path: string, legacyFolder?: boolean) =>
  invoke<ArrayBuffer>("inspection_thumbnail", { path, legacyFolder });
export const inspectionImage = (id: number, prefix: string, name: string) =>
  invoke<ArrayBuffer>("inspection_image", { id, prefix, name });
export const inspectionSavedImages = (path: string, prefix: string) =>
  invoke<SavedInspectionImages>("inspection_saved_images", { path, prefix });
export const inspectionSavedImage = (path: string, prefix: string, image: SavedInspectionImage) =>
  invoke<ArrayBuffer>("inspection_saved_image", { path, prefix, ...image });
export const saveInspection = (id: number, stem: string, bytes: ArrayBuffer) =>
  invoke<string>("save_inspection", bytes, {
    headers: { "x-inspection-id": String(id), "x-inspection-stem": stem },
  });
