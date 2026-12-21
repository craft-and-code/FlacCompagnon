import { detectionLabels, fmtDuration } from "../format";
import type { Comparison } from "../api";
import type { FileAnalysis } from "../types";

// The measurement table of the Compare window: what the analysis already
// knows about A and B, side by side, with B − A where a difference means
// something. Pure, so it is tested without the window.

export interface CompareRow {
  label: string;
  a: string;
  b: string;
  delta: string;
}

const num = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? v : null);
const signed = (v: number, unit: string) => `${v > 0 ? "+" : ""}${v.toFixed(1)}${unit}`;

function row(
  label: string,
  a: number | null,
  b: number | null,
  show: (v: number) => string,
  unit: string,
): CompareRow {
  return {
    label,
    a: a == null ? "—" : show(a),
    b: b == null ? "—" : show(b),
    delta: a == null || b == null ? "—" : signed(b - a, unit),
  };
}

const spec = (f: FileAnalysis) =>
  [f.format, f.declared_bits ? `${f.declared_bits}-bit` : "", `${f.sample_rate / 1000} kHz`]
    .filter(Boolean)
    .join(" ");

export function compareRows(a: FileAnalysis, b: FileAnalysis): CompareRow[] {
  const verdict = (f: FileAnalysis) =>
    f.detections.lossy ? "Lossy" : detectionLabels(f.detections).join(", ");
  return [
    { label: "Format", a: spec(a), b: spec(b), delta: spec(a) === spec(b) ? "same" : "differs" },
    row("Duration", a.duration_secs, b.duration_secs, fmtDuration, " s"),
    row(
      "Integrated loudness",
      num(a.integrated_lufs),
      num(b.integrated_lufs),
      (v) => `${v.toFixed(1)} LUFS`,
      " LU",
    ),
    row("Dynamics (DR)", num(a.dr_db), num(b.dr_db), (v) => `${v.toFixed(1)} dB`, " dB"),
    row(
      "True peak",
      num(a.clipping?.true_peak_dbtp),
      num(b.clipping?.true_peak_dbtp),
      (v) => `${v.toFixed(1)} dBTP`,
      " dB",
    ),
    row(
      "Clipped samples",
      a.clipping?.clipped_samples ?? null,
      b.clipping?.clipped_samples ?? null,
      String,
      "",
    ),
    row(
      "Cutoff",
      num(a.cutoff_hz) == null ? null : a.cutoff_hz! / 1000,
      num(b.cutoff_hz) == null ? null : b.cutoff_hz! / 1000,
      (v) => `${v.toFixed(1)} kHz`,
      " kHz",
    ),
    { label: "Verdict", a: verdict(a), b: verdict(b), delta: "" },
  ];
}

/** Different masterings never compare as identical: warn before the
 * bit-identity result, so a difference is not read as damage. */
export function differentMasterings(a: FileAnalysis, b: FileAnalysis): boolean {
  const la = num(a.integrated_lufs);
  const lb = num(b.integrated_lufs);
  const da = num(a.dr_db);
  const db = num(b.dr_db);
  return (
    (la != null && lb != null && Math.abs(la - lb) > 1) ||
    (da != null && db != null && Math.abs(da - db) >= 2)
  );
}

/** The bit-identity result in one sentence. */
export function verdict(r: Comparison, rate: number): string {
  if (r.incomparable) return r.incomparable;
  const shift =
    r.offset_frames === 0
      ? ""
      : ` after B was shifted ${r.offset_frames > 0 ? "earlier" : "later"} by ${Math.abs(r.offset_frames)} samples (${((Math.abs(r.offset_frames) / rate) * 1000).toFixed(1)} ms)`;
  if (r.identical) return `Audio identical${shift}: 0 of ${r.compared} samples differ.`;
  const share = r.compared ? ((r.differing / r.compared) * 100).toFixed(1) : "0";
  const parts = [`Audio differs${shift}: ${share} % of ${r.compared} samples differ`];
  if (r.max_difference_dbfs != null)
    parts.push(`largest difference ${r.max_difference_dbfs.toFixed(1)} dBFS`);
  if (r.length_difference_frames !== 0)
    parts.push(
      `B is ${Math.abs(r.length_difference_frames)} samples ${r.length_difference_frames > 0 ? "longer" : "shorter"}`,
    );
  return `${parts.join("; ")}.`;
}
