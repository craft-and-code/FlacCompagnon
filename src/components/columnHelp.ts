// What each results-table column measures, in a sentence or two, for the
// Help window. One long static list (AGENTS.md's exception to the size rule).
// Typed by `ColumnKey`, so a new column does not compile until it is
// described here too. Fuller articles live in docs/, one per measurement.
import type { ColumnKey } from "./resultColumns";

export const COLUMN_HELP: Record<ColumnKey, string> = {
  checks: "Checks that were not performed or did not return a result. Hover for details.",
  signal:
    "Reported clipping, possible clicks or possible dropouts. Open a finding on the waveform.",
  format:
    "The real container, read from the file itself. Red when it does not match the extension.",
  quality:
    "A quality badge (Hi-Res, CD, lossy…) from the file’s specifications and any explicit quality tag, compared with the checks that ran.",
  codec:
    "The codec inside a container that can hold several (ALAC or AAC in M4A, Vorbis or Opus in OGG). Blank for single-codec formats such as FLAC.",
  rate: "Declared sample rate in kHz. A high rate alone says nothing about the source: compare it with Cutoff.",
  bits: "Declared bit depth, or float for floating-point files.",
  realBits:
    "Effective bit depth measured from the samples. The ≈ symbol marks a grid estimate, including when shaped export noise occupies the low bits. Digital silence leaves the depth unknown (—).",
  bitrate:
    "Average bitrate of the audio, without tags or cover art. Formats whose decoder does not count its packets, such as APE, WavPack and DSD, use the whole file: size × 8 ÷ duration.",
  estBitrate:
    "The bitrate the audio is worth, to compare with Bitrate. The same number means nothing suggests a lower one. A lower number with ⚠ means the file was probably made from a lower-quality MP3 or AAC: 320 next to ⚠ 128 is a 128 kbps track saved again as 320. A lower number without ⚠ in a lossless file is a sharp treble cut no codec trace confirms. Grey means not tested (Opus, mono, DSD). Hover for the reason. An estimate, never proof.",
  length: "Playing time.",
  modified: "The file’s modification date on disk.",
  size: "File size on disk in decimal units (1 kB = 1000 bytes); hover for the exact byte count.",
  detections:
    "Checks for Upscaling (unused precision), Upsampling (a persistent spectral drop on every active channel at a high sample rate) and Transcoding (a lossy codec’s quantization lattice inside a lossless file). Digital silence means every sample on all channels is zero. Clean means the checks found no issues in the signal.",
  cutoff:
    "Highest frequency with appreciable content after combining channel powers. Opposite polarities cannot cancel. A sharp cutoff near 16–20 kHz is typical of lossy sources, but a cutoff alone never names a codec.",
  channels: "Number of audio channels.",
  stereo:
    "Relationship between left and right: Fake stereo for identical or near-identical channels, the whole-track correlation, and a likely polarity inversion.",
  localPhase:
    "Lowest left/right correlation over short windows: finds passages in opposite phase that a positive whole-track average hides.",
  bandPhase: "The same short-window phase check in four frequency bands.",
  balance: "Level difference between left and right (RMS), or a silent channel.",
  hfStereo:
    "Width of the 6–20 kHz range compared with 1.5–5 kHz. Persistent narrowing can come from a lossy codec’s intensity stereo, or be intentional.",
  dcOffset:
    "Largest constant offset of a channel, as a percentage of full scale. Hover for each channel’s signed value.",
  clicks:
    "Conservative candidates for short click-like impulses, with times on hover. Places to listen to, not proof of damage.",
  dropouts: "Exact-zero gaps inside the audio, which can come from a damaged rip or edit.",
  clipping:
    "Clipping events (3 or more consecutive samples at full scale) and the sample peak in dBFS.",
  truePeak:
    "Inter-sample peak in dBTP (4× oversampling). Above 0 dBTP some players and converters may overload; common on loud masters.",
  loudness: "Integrated loudness in LUFS (EBU R128).",
  albumLoudness:
    "Integrated loudness of the album the track belongs to, from Analysis › Measure Album Loudness.",
  momentary: "Loudest 400 ms window, in LUFS; hover for where it is.",
  shortTerm: "Loudest 3-second window, in LUFS; hover for where it is.",
  lra: "Loudness range in LU: how much the loudness varies across the track.",
  dynamics:
    "Dynamic range (DR): peak against the RMS of the loudest passages. Low values mean heavy compression; it says nothing about losslessness.",
  trackRms: "Unweighted RMS level in dBFS across the entire track, including all channels and silent passages.",
  crestFactor: "Sample peak above the RMS of the entire track in dB. Dynamics (DR) uses only the loudest passages.",
  artist: "Artist tag.",
  album: "Album tag.",
  title: "Title tag.",
  track: "Track number tag.",
  year: "Year or date tag.",
  genre: "Genre tag.",
  encoder: "The tool that produced the file, when it left its name (FLAC vendor string, ID3 TSSE).",
  md5: "FLAC only: whether the decoded audio matches the MD5 stored in the file. Mismatch means the audio is damaged.",
  folder: "Name of the folder holding the track; hover for the full path.",
  path: "Full folder path of the track.",
  fileMd5: "MD5 of the file’s bytes, tags included: for comparing copies and downloads.",
  fileCrc32: "CRC32 of the file’s bytes, as used by .sfv files; searchable.",
};
