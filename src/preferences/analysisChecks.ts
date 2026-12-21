import { createSignal } from "solid-js";
import { CHECK_GROUPS } from "./checkCatalog";
// Settings › Analysis: which checks the next analysis runs. The names are
// the core's measurement names (`core::selection::ANALYSES`), so a row
// analyzed with fewer checks says which ones it is missing, as the CLI's
// `--analysis` already does. All checks are on until the user narrows them.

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
