// What each results-table column measures, in a sentence or two, for the
// Help window. One long static list (AGENTS.md's exception to the size rule).
// Typed by `ColumnKey`, so a new column does not compile until it is
// described here too. Fuller articles live in docs/, one per measurement.
import type { ColumnKey } from "./resultColumns";

export const CLIP_EVENT_RULE =
  "An event starts when at least three consecutive samples on one channel reach 0.9997 of full scale in either direction.";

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
  rate:
    "How many times per second the sound was measured, in kHz: 44.1k is CD quality. It sets the highest pitch a file can hold, half the rate. A high rate alone says nothing about the source: compare it with Cutoff.",
  bits:
    "Bit depth the file declares: how finely each sample is stored. CD uses 16-bit, studio files often 24-bit. MP3, AAC, Ogg and Opus store no samples and so declare no depth; they show float, as do real floating-point WAV files. Float says nothing about quality.",
  realBits:
    "Bit depth the samples really use. 24-bit in Bits next to 16-bit here suggests a 16-bit recording saved in a larger file. The ≈ symbol marks an estimate. Integer APE and lossless integer WavPack use the same check as FLAC. A dash can mean digital silence, a skipped check, or unavailable integer samples such as float, DSD, hybrid WavPack or lossy audio.",
  bitrate:
    "Average bitrate of the audio, without tags or cover art. Formats whose decoder does not count its packets, such as APE, WavPack and DSD, use the whole file: size × 8 ÷ duration.",
  estBitrate:
    "The bitrate the audio is worth, to compare with Bitrate. The same number means nothing suggests a lower one. A lower number with ⚠ means the file was probably made from a lower-quality MP3 or AAC: 320 next to ⚠ 128 is a 128 kbps track saved again as 320. A lower number without ⚠ in a lossless file is a sharp treble cut no codec trace confirms. Grey means not tested (Opus, mono, DSD). Hover for the reason. An estimate, never proof.",
  length: "Playing time.",
  modified: "The file’s modification date on disk.",
  size: "File size on disk in decimal units (1 kB = 1000 bytes); hover for the exact byte count.",
  detections:
    "Checks for Upscaling (unused precision), Upsampling (a persistent spectral drop on every active channel at a high sample rate) and Transcoding (AAC or MP3 evidence in a lossless file). Hover over Transcoded for both signatures and AAC stability. Uncertain keeps the alert. Unverified means the extra check was unavailable. Digital silence means every sample on all channels is zero. Clean means the checks found no issues in the signal.",
  cutoff:
    "The highest frequency with appreciable energy across all channels. Opposite polarities cannot cancel. If only the last partial window contains sound, the analyzer uses that shorter passage. Short clips give less precise frequencies. The cutoff alone cannot identify a codec.",
  channels: "Number of audio channels.",
  stereo:
    "Relationship between left and right: Fake stereo when both channels are the same or nearly so, the whole-track correlation, and a likely polarity inversion. +1 means both channels move together, 0 that they are unrelated or widely spread, −1 that they are opposite and can cancel out on a mono speaker.",
  localPhase:
    "The lowest left/right correlation in any short passage, from +1 (together) to −1 (opposite). Around −0.5 or below, that passage can lose volume on a mono speaker. The whole-track average can hide it. Hover for the time.",
  bandPhase:
    "The same check in four frequency bands, for example to find opposite treble hidden under aligned bass. Read it like Local phase.",
  balance: "Level difference between left and right (RMS), or a silent channel.",
  hfStereo:
    "Whether the treble (6–20 kHz) is much narrower in stereo than the range below it (1.5–5 kHz). Low-bitrate encoders can cause this to save space, but it can also be intentional.",
  dcOffset:
    "How far the waveform’s average sits from zero, as a percentage of full scale. Close to 0 is normal. A large offset wastes headroom and can click at edits. Hover for each channel’s signed value.",
  clicks:
    "Candidates for short click-like impulses, with times on hover. A dash means no reading is available.",
  dropouts:
    "Exact-zero gaps inside the audio, which can come from a damaged rip or edit. A dash means no reading is available.",
  clipping: `${CLIP_EVENT_RULE} The count helps locate possible clipping. A dash indicates a missing measurement. The sample peak is capped at 0 dBFS. Raw PCM peak in Full analysis results also shows floating-point values above full scale.`,
  truePeak:
    "The highest level the sound reaches once played, including between the stored samples (4× oversampling), in dBTP. Above 0 some players and converters may distort; common on loud masters.",
  loudness:
    "How loud the whole track sounds, in LUFS (EBU R128). Closer to 0 is louder: −8 is louder than −14. It is not a quality score.",
  albumLoudness:
    "Integrated loudness of the album the track belongs to, from Analysis › Measure Album Loudness.",
  momentary: "Loudest 400 ms window, in LUFS; hover for where it is.",
  shortTerm: "Loudest 3-second window, in LUFS; hover for where it is.",
  lra:
    "Loudness range in LU: the difference between the quiet and loud parts of the track. A low value means an even level throughout; a high one means quiet and loud passages.",
  dynamics:
    "Dynamic range (DR), in dB: how far the peaks rise above the loudest passages. 12 or more is shown in green. Below 8 usually means heavily compressed, “loud” mastering. It says nothing about losslessness.",
  trackRms:
    "Average signal level of the entire track in dBFS, including all channels and silent passages. Closer to 0 is higher. Unlike LUFS, it does not follow how the ear hears different pitches.",
  crestFactor:
    "How far the highest sample rises above the average level (RMS) of the entire track, in dB. Dynamics (DR) uses only the loudest passages.",
  artist: "Artist tag.",
  album: "Album tag.",
  title: "Title tag.",
  track: "Track number tag.",
  year: "Year or date tag.",
  genre: "Genre tag.",
  encoder: "The tool that produced the file, when it left its name (FLAC vendor string, ID3 TSSE).",
  md5: "For FLAC files, OK means the decoded audio matches the stored MD5. A mismatch can indicate damaged audio or an incorrect stored signature.",
  folder: "Name of the folder holding the track; hover for the full path.",
  path: "Full folder path of the track.",
  fileMd5:
    "A fingerprint of the whole file, tags included: two files with the same one are identical. Editing a tag changes it.",
  fileCrc32:
    "A short checksum of the file’s bytes, as used by .sfv files; searchable.",
};
