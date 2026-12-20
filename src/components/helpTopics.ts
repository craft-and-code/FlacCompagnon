// The Help window's topics and their text. One long static list (AGENTS.md's
// exception to the size rule). Verdicts and columns are not written here:
// HelpModal builds them from verdict.ts and columnHelp.ts, so the help can
// never describe a level or a column differently from the app itself.

export type HelpTopicId = "overview" | "verdicts" | "columns" | "inspector" | "shortcuts";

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
        text: "Drop a folder or audio files on the window, or click the empty area to pick a folder. The analysis screen shows progress, stages and verdicts as files finish; the table replaces it at the end.",
      },
      {
        term: "Read the results",
        text: "Start with the Verdict column, then hover any cell for its reason. Right-click the header to show or hide columns; hold a header and drag it to move it.",
      },
      {
        term: "Inspect a track",
        text: "Select a row to preview its verdict and spectrogram above the table; double-click it or choose Full analysis for the inspector with the graph, findings and playback.",
      },
      {
        term: "Tags",
        text: "Selecting rows opens the tag panel. View shows every tag the files carry; Edit changes them and writes on Save. Drag the panel’s right edge to resize it.",
      },
      {
        term: "Save and export",
        text: "Save… writes a CSV and a JSON report you can reload later. File › Export writes M3U playlists, CSV or JSON in the table’s order.",
      },
      {
        term: "Tools",
        text: "Settings… (⌘,) chooses the checks an analysis runs, the spectrogram settings, the tag panel’s mode and the update check. Add Missing MD5 Signatures… writes the FLAC MD5 an encoder left out, after decoding each file completely; existing signatures are never replaced. Check for Updates… asks GitHub for the latest release and can download its installer, checked against GitHub’s checksum.",
      },
      {
        term: "More",
        text: "The docs folder of the project has one article per measurement with its method and limits.",
      },
    ],
  },
  {
    id: "verdicts",
    title: "Verdicts",
    intro:
      "The Verdict column folds the detections and the FLAC MD5 check into one word per file. It adds no measurement of its own, so it never disagrees with the columns beside it. Sorting by Verdict brings the files that need attention first.",
    entries: [],
  },
  {
    id: "columns",
    title: "Columns and measurements",
    intro:
      "Every column the table can show. Hidden ones can be turned on by right-clicking the header row; the CSV report always contains all of them in a fixed order.",
    entries: [],
  },
  {
    id: "inspector",
    title: "Inspector and spectrograms",
    intro:
      "The inspector shows one track in depth. Neither spectrogram setting changes a verdict or a measurement: they only change how the picture is drawn and when.",
    entries: [
      {
        term: "Quality: Normal",
        text: "The default. Waits for the decoded track, then draws an overlapping 4096-point FFT: slower, finer detail.",
      },
      {
        term: "Quality: Fast",
        text: "Draws the whole track while it is decoded, one 2048-point FFT per step without overlap. The preview fills in from the left; a long Hi-Res track is ready in about half the time.",
      },
      {
        term: "Loading: Automatically",
        text: "The default. Selecting a row loads its spectrogram once the selection settles.",
      },
      {
        term: "Loading: On click",
        text: "Selecting a row waits for Load spectrogram, which saves decoding while you move through a long list. Full analysis always loads the track.",
      },
      {
        term: "Where to change them",
        text: "On the inspector’s toolbar, or in Spectrograms › Inspector Quality and Inspector Loading in the menu bar. Both apply from the next track opened and are remembered.",
      },
      {
        term: "Opening a track",
        text: "The inspector lists each step while it works: fingerprinting the file, decoding (with speed and time left), measuring peaks, loading saved views.",
      },
      {
        term: "Graph tools",
        text: "Choose Spectrogram or Waveform, click a finding to jump to it, drag to zoom and drag the Overview frame to pan. Markers and areas add notes; Save view stores a numbered PNG in spectrograms/ beside the audio.",
      },
      {
        term: "Full screen",
        text: "Full screen (F) shows the current spectrogram with only the data: black background, kHz and time axes, a dB scale and the file’s facts.",
      },
      {
        term: "PNG spectrograms",
        text: "Generate spectrograms writes one PNG per track. Spectrograms › Size and Color choose the image size and palette.",
      },
    ],
  },
  {
    id: "shortcuts",
    title: "Keyboard shortcuts",
    intro: "Text fields, buttons and sliders keep their own keys; these apply elsewhere in the window.",
    entries: [
      { term: "Space", text: "Play or pause." },
      { term: "Cmd/Ctrl + → / ←", text: "Next or previous track." },
      { term: "↑ / ↓", text: "Move the selection in the table." },
      { term: "Cmd/Ctrl + A", text: "Select every track shown." },
      { term: "Delete / Backspace", text: "Remove the selected rows from the list (never from disk)." },
      { term: "Enter / Escape", text: "Apply or cancel a rename in the File column." },
      { term: "F", text: "Spectrogram full screen in the inspector; F or Escape returns." },
      { term: "Escape", text: "Close a pop-in or go back from the inspector to the table." },
      { term: "← / → on the panel edge", text: "Resize the tag panel; Shift moves further." },
    ],
  },
];
