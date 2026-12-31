// Pure helpers behind the analysis screen: the estimate, the labels and the
// log lines, kept apart from Solid so they can be tested directly.
import { fmtSize } from "../format";
import type { AnalysisFileDone, AnalysisStage, AnalysisStatus } from "../types";
import type { MissingCheck } from "../inspection/coverage";

export const STAGE_LABELS: Record<AnalysisStage, string> = {
  fingerprinting: "Reading and fingerprinting",
  probing: "Opening",
  decoding: "Decoding and measuring",
  transcoding_search: "Transcoding search",
};

/// No estimate before this much analysis time: the first files are often the
/// slowest (cold disk cache), so an early figure would jump around.
export const ESTIMATE_AFTER_MS = 10_000;

export interface Estimate {
  /// null until there is enough history to estimate from.
  remainingMs: number | null;
  bytesPerSecond: number;
  filesPerSecond: number;
  /// 0–100, by bytes when sizes are known: one long mix weighs what it costs.
  percent: number;
}

export function estimate(status: AnalysisStatus): Estimate {
  const analyzingMs = Math.max(0, status.elapsed_ms - status.scan_ms);
  const seconds = analyzingMs / 1000;
  const bytesPerSecond = seconds > 0 ? status.done_bytes / seconds : 0;
  const filesPerSecond = seconds > 0 ? status.done / seconds : 0;
  const byBytes = status.total_bytes > 0;
  const fraction = byBytes
    ? status.done_bytes / status.total_bytes
    : status.total > 0
      ? status.done / status.total
      : 0;
  let remainingMs: number | null = null;
  if (status.phase === "analyzing" && analyzingMs >= ESTIMATE_AFTER_MS && status.done > 0) {
    remainingMs = byBytes
      ? bytesPerSecond > 0
        ? ((status.total_bytes - status.done_bytes) / bytesPerSecond) * 1000
        : null
      : ((status.total - status.done) / filesPerSecond) * 1000;
  }
  return {
    remainingMs,
    bytesPerSecond,
    filesPerSecond,
    percent: Math.min(100, Math.round(fraction * 100)),
  };
}

/// "about 6 min left": rounded the way people say it, never to the second.
export function fmtRemaining(ms: number | null): string {
  if (ms == null) return "estimating…";
  const minutes = ms / 60_000;
  if (minutes < 1) return "less than a minute left";
  if (minutes < 60) return `about ${Math.round(minutes)} min left`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `about ${h} h ${m} min left` : `about ${h} h left`;
}

/// Wall-clock time the batch should end, e.g. "19:09".
export function fmtFinishAt(ms: number | null, now = new Date()): string | null {
  if (ms == null) return null;
  const at = new Date(now.getTime() + ms);
  return at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/// Elapsed time as "m:ss" or "h:mm:ss".
export function fmtElapsed(ms: number): string {
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function fmtRate(bytesPerSecond: number): string {
  return bytesPerSecond > 0 ? `${fmtSize(Math.round(bytesPerSecond))}/s` : "—";
}

export type LogKind = "scan" | "done" | "warn" | "note" | "fail";
export interface LogLine {
  at: string;
  kind: LogKind;
  file?: string;
  text: string;
}

function clock(date: Date): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** The ceiling includes codec searches inside a track, even for a single file. */
export function fmtThreadLimit(threads: number): string {
  return `up to ${threads} ${threads === 1 ? "thread" : "threads"}`;
}

export function scanLines(status: AnalysisStatus, now = new Date()): LogLine[] {
  const at = clock(now);
  const lines: LogLine[] = [
    {
      at,
      kind: "scan",
      text: `found ${status.found} audio ${status.found === 1 ? "file" : "files"} in ${(status.scan_ms / 1000).toFixed(1)} s`,
    },
  ];
  if (status.skipped)
    lines.push({
      at,
      kind: "scan",
      text: `${status.skipped} unchanged since the last results, reused`,
    });
  if (status.total)
    lines.push({
      at,
      kind: "scan",
      text: `${status.total} to analyze · ${fmtSize(status.total_bytes)} · ${fmtThreadLimit(status.threads)}`,
    });
  return lines;
}

/// One line per finished file, including its findings and any incomplete checks.
export function fileLine(
  event: AnalysisFileDone,
  observations: { reasons: string[]; missing: MissingCheck[] },
  now = new Date(),
): LogLine {
  const f = event.file;
  const { reasons, missing } = observations;
  const kind = f.error ? "fail" : reasons.length ? "warn" : missing.length ? "note" : "done";
  const spec = f.error
    ? ""
    : `${f.format} ${f.declared_bits ? `${f.declared_bits}/` : ""}${(f.sample_rate / 1000).toFixed(1)} · `;
  const detail = [
    ...reasons,
    ...(!f.error && missing.length ? [`Incomplete: ${missing.map(({ label }) => label).join(", ")}`] : []),
  ];
  return {
    at: clock(now),
    kind,
    file: f.file_name,
    text: `${spec}${(event.elapsed_ms / 1000).toFixed(1)} s · ${detail.join(" · ") || "Analysis complete"}`,
  };
}

export function logText(lines: readonly LogLine[]): string {
  return lines
    .map((l) => `[${l.at}] ${l.kind.padEnd(5)} ${l.file ? `${l.file}  ` : ""}${l.text}`)
    .join("\n");
}

/// Files per second, or per minute when slower than one every ten seconds
/// (a slow disk or long Hi-Res tracks), so the rate never reads "0.0".
export function fmtFileRate(perSecond: number): string {
  if (!(perSecond > 0)) return "—";
  return perSecond >= 0.1
    ? `${perSecond.toFixed(1)} files/s`
    : `${(perSecond * 60).toFixed(1)} files/min`;
}
