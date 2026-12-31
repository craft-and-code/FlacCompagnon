// The Help window's topics and their text. One long static list (AGENTS.md's
// exception to the size rule). HelpModal adds the column descriptions from columnHelp.ts.

export type HelpTopicId = "overview" | "results" | "columns" | "inspector" | "shortcuts";

export type HelpEntry = { term: string; text: string };
export type HelpTopic = { id: HelpTopicId; title: string; intro: string; entries: HelpEntry[] };

/** The native Help menu's items (src-tauri/src/menu.rs), by topic. */
export function helpTopicOf(action: string): HelpTopicId | null {
  const id = action.startsWith("help_") ? action.slice("help_".length) : "";
  return HELP_TOPICS.some((t) => t.id === id) ? (id as HelpTopicId) : null;
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "overview",
    title: "Getting started",
    intro:
      "FlacCompagnon checks whether “lossless” files really are: it looks for upscaled, upsampled and transcoded audio and damaged FLAC files, measures levels and channels, and lets you inspect, play, tag and convert the tracks. Analysis never changes your files.",
    entries: [
      {
        term: "Analyze",
        text: "Drop folders or audio files on the window, or click the analysis block or Add titles… to open the native picker. On macOS the picker accepts files and folders together. On Windows and Linux, choose files in the picker or use File → Analyze Folders… for folders. The analysis screen shows progress, stages and findings as files finish. Speed shows the thread limit shared by files and AAC/MP3 searches. Playback lowers it by one when possible. Pausing or stopping restores it. The table appears when analysis ends. Drop an audio file on Preview one file or click the block to choose it. Spectrograms → Open File Spectrogram… also works from the results table. The viewer shows one file’s Fast spectrogram without analyzing it or adding it to the list, with a kHz scale and optional guides at 16, 20 and 22 kHz.",
      },
      {
        term: "Open without analysis",
        text: "On the start screen, drop files or folders on Open without analysis, or click it to open the native picker. On Windows and Linux, File → Open Folder Without Analysis… opens the folder picker. Click a tag cell again after selecting its track to edit it. Enter or leaving the cell prepares a change and Escape cancels the current edit. Selecting tracks opens the left tag panel. Use Edit selected tags… to reopen a panel you have hidden. Apply prepares only fields you edited. Use a changed cell’s undo button to restore its original value, or Save tags to write all pending changes. Search online… stages tags from MusicBrainz or Discogs. Select one track and choose Spectrogram… to see it in the same viewer as Preview one file.",
      },
      {
        term: "Read the results",
        text: "See Detections, MD5 and Checks for individual results. Hover a cell for details. The bottom bar shows ≥ before a partial duration and only the size if no duration is available. Right-click the header to show or hide columns. Hold a header and drag it to move it. New lists start grouped by album folder. Click File to cycle through filenames A–Z, filenames Z–A and album order. Use Manual order in the header context menu to restore the manual list. Drag past the window’s edge to copy the files to Finder or another app, even with a column sort active.",
      },
      {
        term: "Dock progress",
        text: "On macOS, the bar inside the Dock icon follows the analysis window once progress advances. When a scan finishes in the background, the badge shows how many files were added. Settings › General controls these alerts.",
      },
      {
        term: "Inspect a track",
        text: "Select a row to preview its analysis and spectrogram above the table. Double-click it or choose Full analysis to open the inspector. Expand Full analysis results to see the report and any skipped checks. Phémios uses the same summary for saved JSON reports. Use the Inspect panel beside the graph to jump to a finding.",
      },
      {
        term: "Playback position",
        text: "Drag the playback slider in Advanced or in the results footer to preview a position. Release it to move there while preserving playback or pause. Dragging on the signal graph in Advanced uses the active graph tool.",
      },
      {
        term: "Tags",
        text: "Selecting rows in the analysis results opens the tag panel. Each session starts in View. Switch to Edit in the panel and select Save to write your changes. Drag the panel’s right edge to resize it.",
      },
      {
        term: "Save and export",
        text: "Save… writes a CSV and a JSON report you can reload later. File › Export writes M3U playlists, CSV or JSON in the table’s track order. CSV columns are fixed. For failed analyses, status shows Error and the last column, analysis_error, gives the reason. Skipped checks and incomplete AAC/MP3 searches leave cells empty. A DSD header alone gives Not analyzed. A measured count of zero stays 0. Digital silence leaves the cutoff, rolloff and both decibel peak cells empty.",
      },
      {
        term: "PDF report",
        text: "Select one or more tracks, then choose Generate PDF from File › Export or the context menu. Each track gets a page with measurements, spectrogram, waveform and loudness. The loudness curves leave gaps where a level could not be measured and show isolated measurements as points. The preview follows each track as its charts are drawn. The progress indicator switches to Writing PDF report once the charts are drawn. Cancel remains available while the PDF pages are prepared and encoded. Multiple tracks also get a linked summary. Bandwidth for bitrate shows Not checked when the measurement or comparison with the lossy bitrate is unavailable. Clipped samples shows a dash when the check gave no measurement.",
      },
      {
        term: "Tools",
        text: "Settings… chooses the checks for the next analysis and groups the spectrogram, tag and update preferences. Compare Two Selected Files… shows two tracks side by side, with Compare audio to check whether their decoded samples match. It is also available when you right-click either of two selected tracks. Add Missing MD5 Signatures… re-encodes unsigned FLAC files losslessly and verifies the new signature before replacing each file. Check for Updates… asks GitHub for the latest release and can download the installer for the version shown, checked against GitHub’s checksum.",
      },
      {
        term: "More",
        text: "The docs folder of the project has one article per measurement with its method and limits.",
      },
    ],
  },
  {
    id: "results",
    title: "Reviewing results",
    intro:
      "Open the funnel to the right of the three selection buttons. The table shows files that match any selected filter.",
    entries: [
      { term: "To review", text: "Show files with a finding or an analysis error." },
      {
        term: "Checks without results",
        text: "Show files with a check that was skipped or gave no result.",
      },
      { term: "Missing files", text: "Show files the app could not find at the listed path." },
      {
        term: "Result badges",
        text: "Click a badge to show only matching tracks. The funnel lets you combine badge filters, counts the active filters and clears them.",
      },
      {
        term: "Clear filters",
        text: "Turn off the filters in this menu and keep the search text.",
      },
      {
        term: "Estimated bit depth",
        text: "Integer APE and lossless integer WavPack use the same depth and authenticity checks as FLAC. Checks explains when a profile lacks the original integer samples. On a 24-bit export, ≈16-bit can indicate a 16-bit grid under shaped dither. Quiet audio can resemble export noise. Keep the original file even when the estimate is lower.",
      },
      {
        term: "Digital silence",
        text: "Every sample is zero on every channel for the entire track. Bits shows the declared depth. Real bits shows a dash because the original precision is unknown. The analyzer skips the AAC/MP3 signature search and leaves its score empty.",
      },
      {
        term: "Possible upsampling",
        text: "Above 48 kHz, the detector can compare both the shape of a spectral drop and the noise floor above it across channels. Each active channel still needs at least 70% agreement across its own windows. A sharp filter on the original can give the same result.",
      },
      {
        term: "Bitrate and Est. bitrate",
        text: "Both columns start hidden. Right-click a table header to enable them. The app remembers your choices across launches. Both values also appear in Full analysis results → Source & integrity, with Est. bitrate directly below Bitrate. Matching values mean the spectral cutoff gives no indication of a lower bitrate. 320 kbps next to ⚠ 128 kbps means the file was probably a 128 kbps track saved again as 320. A greyed number was not tested, for example Opus or mono. Hover Est. bitrate for the reason. It is a reason to listen, not proof.",
      },
      { term: "MD5", text: "OK means the decoded FLAC samples match the MD5 stored in the file. The preview and inspector show a green shield for a match and a red shield for a mismatch or verification error. Hover over the shield for the result. Missing or unverified signatures show no shield. Re-add the audio with FLAC MD5 enabled to verify a signature that a saved report only recorded as present." },
      {
        term: "Signal",
        text: "Enable this optional column to open the inspector on a reported signal event.",
      },
      { term: "Rename a file", text: "Select one row. The text cursor over the filename indicates that you can click to edit it after a short pause." },
      { term: "Right-click a row", text: "Inspect, play or stop the active track, show in the file browser, copy paths, rename or remove from the list. With several rows selected, The file browser and Copy Paths actions cover the selection." },
    ],
  },
  {
    id: "columns",
    title: "Columns and measurements",
    intro:
      "Right-click the header row to show hidden columns. The app remembers your layout and visibility choices. The CSV exports its own fixed set of analysis columns.",
    entries: [
      {
        term: "Lossless and lossy",
        text: "Lossless formats (FLAC, ALAC, WAV) keep every sample. Lossy formats (MP3, AAC, Ogg, Opus) discard sound you are unlikely to hear to save space. What was discarded cannot come back: a FLAC made from an MP3 still has MP3 quality.",
      },
      {
        term: "Sample",
        text: "One stored measurement of the sound wave. A CD has 44,100 of them per second for each channel.",
      },
      {
        term: "16-bit and 24-bit",
        text: "How finely each sample is stored, like the marks on a ruler: 16-bit has 65,536 steps, 24-bit about 16.7 million. More bits lower the background noise. They do not add treble.",
      },
      {
        term: "Float",
        text: "Samples stored as numbers with a decimal point instead of fixed steps. Quiet sounds stay precise and peaks above the maximum are not cut off, so audio software uses it for processing. An MP3, AAC, Ogg or Opus file holds a description of the sound rather than samples; the samples are calculated on playback, usually as float. That is why Bits shows float for them. It is neither better nor worse quality.",
      },
      {
        term: "kbps",
        text: "Kilobits per second: how much data each second of audio takes. Compare it only within one format. An Opus file can sound better than an MP3 of the same size.",
      },
      {
        term: "dB and dBFS",
        text: "dB compares two levels. dBFS measures down from the loudest value a file can store, which is 0, so most levels are negative: −3 is louder than −20.",
      },
      {
        term: "LUFS and LU",
        text: "LUFS measures loudness as the ear hears it, over time. LU is a difference between two loudness values; 1 LU equals 1 dB.",
      },
      {
        term: "Correlation",
        text: "How alike the left and right channels are, from +1 (the same movement) through 0 (unrelated) to −1 (opposite).",
      },
      {
        term: "Mono compatibility",
        text: "Possible cancellation in mono means parts of the left and right channels may weaken when mixed together. The inspector can locate the passage to audition. If you plan to play the track in mono, listen to it in mono to judge the effect.",
      },
    ],
  },
  {
    id: "inspector",
    title: "Inspector and spectrograms",
    intro:
      "The inspector shows one track in depth. Neither spectrogram setting changes a finding or a measurement: they only change how the picture is drawn and when.",
    entries: [
      {
        term: "Inspector Quality: Normal",
        text: "The default. Draws an overlapping 4096-point FFT during decoding. The preview and inspector fill from left to right. Zoom and channel changes also draw progressively.",
      },
      {
        term: "Inspector Quality: Fast",
        text: "Draws the whole track during decoding with a 2048-point FFT and no overlap. Both quality settings preserve analysis results.",
      },
      {
        term: "Preview Loading: Automatically",
        text: "The default. Selecting a row loads its spectrogram once the selection settles.",
      },
      {
        term: "Preview Loading: On click",
        text: "Selecting a row waits for Load spectrogram, which saves decoding while you move through a long list. Full analysis always loads the track.",
      },
      {
        term: "Saved spectrogram preview",
        text: "When the preview shows a saved image, use Compute spectrogram in its top-right corner to calculate the preview from the audio.",
      },
      {
        term: "Imported reports",
        text: "Preview Loading also applies to reopened reports. Automatic previews wait for the file presence check.",
      },
      {
        term: "Where to change them",
        text: "Choose Inspector Quality or Preview Loading in the Spectrograms menu. Both choices are remembered. When an inspector opens again, a remembered zoom uses the current quality. An explicitly chosen FFT size or a size from a restored view stays with that view.",
      },
      {
        term: "Opening a track",
        text: "After Reading the file, Counting audio samples determines the exact length for the time axis. The spectrogram area shows progress and a time estimate when available. The step list, speeds and elapsed time appear below the bar. The inspector and one-file viewer check the file again before showing a cached spectrogram. Analyze the file again if it was replaced. Open Saved images to load the gallery.",
      },
      {
        term: "Graph tools",
        text: "Choose Spectrogram or Waveform. Drag to zoom and drag the Overview frame to pan. Marker and Area add notes. Use Clear selection beside Area to discard an unsaved area or restore the view from before a drag zoom. The timestamp to the right of the playback slider marks the end of the visible passage. Loop follows it and repeats the passage. Playback and Save view verify that the file still matches the inspected signal. For playback started here, the footer and media controls also check the file when they resume or seek. Save view adds a numbered PNG to spectrograms/ beside the audio once the save completes. A saved spectrogram also shows the waveform of the same passage.",
      },
      {
        term: "FFT size",
        text: "Open Settings on the Advanced spectrogram. Choose 256 or 512 samples for short transients, or use a larger size to separate nearby frequencies.",
      },
      {
        term: "Resize the zoomed interval",
        text: "Drag either edge of the Overview frame to change the visible time range. You can also tab to an edge and use the arrow keys.",
      },
      {
        term: "Waveform levels",
        text: "Below Waveform, Peak and RMS are in dBFS and Crest factor is in dB. These values follow zoom and pan. Full analysis results → Levels & dynamics shows Track RMS and Crest factor for the entire track. Right-click a table header to show either column. JSON, CSV and each PDF track page include both measurements.",
      },
      {
        term: "File quality, clipping and dynamics",
        text: "File quality shows the declared resolution, source evidence and the comparison with any quality tag. The other cards explain clipping and available headroom, and describe dynamics using DR and the whole-track crest factor when available. The numbers remain in Levels & dynamics and Full analysis results.",
      },
      {
        term: "Track measurements",
        text: "Advanced shows the Container, the current encoding, source Nyquist and actual decoded samples per channel. Clipping provides signed PCM min / max and Raw PCM peak in Full analysis results. Global Side/Mid includes a descriptive stereo width guide. Full analysis results also shows the raw Mid and Side energies and the inferred MIME type. Spectral rolloff (85%) shows where cumulative spectral power reaches 85% and appears in CSV, JSON and PDF. Analyze the audio files again to fill measurements missing from older reports.",
      },
      {
        term: "Authenticity and fingerprints",
        text: "No alerts means the available authenticity checks found no signs of bit-depth upscaling, upsampling or transcoding. Hover over Transcoded to see the MP3 and AAC signatures. Stable AAC evidence repeats after three small shifts and across two more groups. Uncertain keeps the alert. Unverified means the extra check was unavailable. The MP3 check prefers loud passages without full-scale samples because clipping can mask its signature. On a single-channel track, it also checks how much the MP3 alignment stands out. Use the buttons beside File MD5 and File CRC32 under Full analysis results → Source & integrity to copy the complete fingerprints.",
      },
      {
        term: "Channel mode and album loudness",
        text: "Stereo & signal shows the channel mode and L/R balance. The decoder supplies the channel count. On two-channel tracks, Dual mono means the analysis found nearly identical audio on both channels. Use Measure album under Full analysis results → Additional measurements to measure the open track's album. If a FLAC MD5 mismatch blocks the measurement, check the source file.",
      },
      {
        term: "Noise floor estimate",
        text: "Advanced estimates the level of quiet passages in dBFS. Cannot estimate means the check ran and found too few eligible windows or quiet levels close to the track's median. Not run or Not measured indicates that the report has no measurement. JSON retains the window counts and levels.",
      },
      {
        term: "Saved images",
        text: "The preview and inspector show the track’s quality and detection badges. Hover a badge with the help cursor to read its explanation. The preview can use the track’s PNG from spectrograms/ or spectres/, including the numbered filename assigned by the export when tracks share a base name. The exact export name takes priority when its PNG header is valid. Advanced opens on the live signal. Open Saved images to browse spectrograms, waveforms and versions with notes. Click a thumbnail to enlarge it. With several images, the viewer shows the current position and total. Use the side buttons or arrow keys to browse adjacent images.",
      },
      {
        term: "Lines",
        text: "In Advanced, toggle the 16, 20 and 22 kHz reference lines on the live spectrogram. The app remembers your choice. The lines are reading guides and stay out of saved PNGs.",
      },
      {
        term: "Full screen",
        text: "Full screen (F) shows the current spectrogram with frequency, time and dB scales. During a zoom or channel change, the plot keeps filling in. Save view is available once the plot is complete.",
      },
      {
        term: "PNG spectrograms",
        text: "Spectrograms › Generate Spectrograms writes one PNG per track in table order. The preview follows the current file above the table and indicates when a render fails. If the audio changes before the PNG is saved, the previous image is preserved. Spectrograms › Size sets the PNG size. Color sets the palette for previews, the inspector and PNG exports.",
      },
      {
        term: "Command-line export",
        text: "Run flaccompagnon track.flac --png track.png --json track.json for a single track or use --spectrograms for an album. The CLI uses the standard blue plot and requires --force to replace existing images.",
      },
    ],
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    intro:
      "Text fields, buttons and sliders keep their own keys; these apply elsewhere in the window.",
    entries: [
      { term: "Space", text: "Play or pause." },
      { term: "Cmd/Ctrl + → / ←", text: "Next or previous track." },
      { term: "↑ / ↓", text: "Move the selection in the table." },
      { term: "Cmd/Ctrl + A", text: "Select every track shown." },
      { term: "Shift + Cmd/Ctrl + R", text: "Show the selected files in Finder or Explorer (one window per folder, at most five)." },
      { term: "Option/Alt + Cmd/Ctrl + C", text: "Copy the selected files’ paths, one per line." },
      {
        term: "Delete / Backspace",
        text: "Remove the selected rows from the list (never from disk).",
      },
      { term: "Enter / Escape", text: "Apply or cancel a rename in the File column." },
      { term: "F", text: "Spectrogram full screen in the inspector; F or Escape returns." },
      { term: "Escape", text: "Close a pop-in or go back from the inspector to the table." },
      {
        term: "← / → on a panel handle",
        text: "Resize the adjacent panel. Shift moves further, and Home resets the width.",
      },
    ],
  },
];
