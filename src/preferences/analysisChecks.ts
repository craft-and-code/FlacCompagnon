import { createSignal } from "solid-js";
// Settings › Analysis: which checks the next analysis runs. The names are
// the core's measurement names (`core::selection::ANALYSES`), so a row
// analyzed with fewer checks says which ones it is missing, as the CLI's
// `--analysis` already does. All checks are on until the user narrows them.

export interface CheckChoice {
  name: string;
  label: string;
  hint: string;
}

/** Every check, grouped as the Settings window shows them. */
export const CHECK_GROUPS: { title: string; checks: CheckChoice[] }[] = [
  {
    title: "Authenticity",
    checks: [
      {
        name: "authenticity",
        label: "Upscaling, upsampling, transcoding",
        hint: "The Detections, Verdict and Est. source columns.",
      },
      {
        name: "spectrum",
        label: "Spectral cutoff",
        hint: "The Cutoff column; also needed by the authenticity checks.",
      },
      { name: "bit-depth", label: "Real bit depth", hint: "The Real bits column." },
    ],
  },
  {
    title: "Integrity",
    checks: [
      {
        name: "flac-md5",
        label: "FLAC MD5 signature",
        hint: "Decodes every FLAC frame against its stored MD5.",
      },
      {
        name: "fingerprints",
        label: "File MD5 and CRC32",
        hint: "Fingerprints of the file's bytes, for checksum lists.",
      },
    ],
  },
  {
    title: "Levels",
    checks: [
      {
        name: "loudness",
        label: "Loudness and true peak",
        hint: "LUFS, loudness range and true peak.",
      },
      { name: "dynamics", label: "Dynamic range", hint: "The DR column." },
      { name: "clipping", label: "Clipping", hint: "Sample and inter-sample clipping." },
    ],
  },
  {
    title: "Channels",
    checks: [
      {
        name: "stereo",
        label: "Stereo and balance",
        hint: "Fake stereo, mono and channel balance.",
      },
      { name: "phase", label: "Phase", hint: "Polarity, band phase and local phase." },
      { name: "hf-stereo", label: "High-frequency stereo", hint: "Stereo width above 10 kHz." },
      { name: "dc-offset", label: "DC offset", hint: "A constant offset on either channel." },
    ],
  },
  {
    title: "Defects",
    checks: [
      { name: "clicks", label: "Clicks", hint: "Short impulses that may be audible." },
      { name: "dropouts", label: "Dropouts", hint: "Short silences inside the music." },
    ],
  },
];

export const ALL_CHECKS = CHECK_GROUPS.flatMap((group) => group.checks.map((c) => c.name));
const KEY = "analysisChecks";

function stored(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const names = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(names)) return ALL_CHECKS;
    const known = ALL_CHECKS.filter((name) => names.includes(name));
    return known.length ? known : ALL_CHECKS;
  } catch {
    return ALL_CHECKS;
  }
}

const [checks, setChecksSignal] = createSignal<string[]>(stored());

/** The checks the next analysis runs, in the order Settings lists them. */
export const analysisChecks = checks;

/** Choose the checks; an empty choice is refused, since it would measure nothing. */
export function setAnalysisChecks(names: string[]) {
  const next = ALL_CHECKS.filter((name) => names.includes(name));
  if (next.length === 0) return;
  setChecksSignal(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage disabled: the choice lasts until the app quits */
  }
}

/** What `analyze_paths` receives: `null` when every check runs. */
export function analysesToRun(names: string[] = checks()): string[] | null {
  return names.length >= ALL_CHECKS.length ? null : names;
}
