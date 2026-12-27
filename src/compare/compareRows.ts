import { detectionLabels, fmtDuration, measuredClipping } from "../format";
import type { Comparison, FileAnalysis } from "../types";

interface CompareRow {
  label: string;
  a: string;
  b: string;
  delta: string;
}

const num = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? v : null);
const signed = (v: number, unit: string, digits: number) =>
  `${v > 0 ? "+" : ""}${v.toFixed(digits)}${unit}`;

function row(
  label: string,
  a: number | null,
  b: number | null,
  show: (v: number) => string,
  unit: string,
  digits = 1,
): CompareRow {
  return {
    label,
    a: a == null ? "—" : show(a),
    b: b == null ? "—" : show(b),
    delta: a == null || b == null ? "—" : signed(b - a, unit, digits),
  };
}

function categorical(label: string, a: string, b: string): CompareRow {
  return { label, a, b, delta: a === "—" || b === "—" ? "—" : a === b ? "same" : "differs" };
}

const spec = (f: FileAnalysis) =>
  [
    f.format,
    f.codec,
    f.declared_bits ? `${f.declared_bits}-bit` : "",
    f.sample_rate > 0 ? `${f.sample_rate / 1000} kHz` : "",
    f.channels > 0 ? `${f.channels} ch` : "",
  ]
    .filter(Boolean)
    .join(" ") || "—";

const verdict = (f: FileAnalysis) => (f.error ? "—" : detectionLabels(f.detections).join(", "));
const cutoff = (f: FileAnalysis) => (f.cutoff_hz == null ? null : num(f.cutoff_hz / 1000));

export function compareRows(a: FileAnalysis, b: FileAnalysis): CompareRow[] {
  const clipA = measuredClipping(a);
  const clipB = measuredClipping(b);
  return [
    categorical("Format", spec(a), spec(b)),
    row("Duration", num(a.duration_secs), num(b.duration_secs), fmtDuration, " s"),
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
      num(clipA?.true_peak_dbtp),
      num(clipB?.true_peak_dbtp),
      (v) => `${v.toFixed(1)} dBTP`,
      " dB",
    ),
    row(
      "Clipped samples",
      num(clipA?.clipped_samples),
      num(clipB?.clipped_samples),
      String,
      "",
      0,
    ),
    row("Cutoff", cutoff(a), cutoff(b), (v) => `${v.toFixed(1)} kHz`, " kHz"),
    categorical("Verdict", verdict(a), verdict(b)),
  ];
}

const count = new Intl.NumberFormat("en-US");

function frameTime(frames: number, rate: number): string {
  const ms = (Math.abs(frames) / rate) * 1000;
  if (ms < 0.1) return "<0.1 ms";
  if (ms < 1000) return `${ms.toFixed(1)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function comparisonSummary(r: Comparison) {
  if (r.incomparable) {
    return { title: "Cannot compare audio", detail: r.incomparable, metrics: [] };
  }
  const metrics = [];
  if (r.offset_frames !== 0) {
    const track = r.offset_frames > 0 ? "B" : "A";
    metrics.push({
      label: "Leading silence skipped",
      value: `${frameTime(r.offset_frames, r.sample_rate)} from ${track}`,
    });
  }
  if (r.max_difference_dbfs != null) {
    metrics.push({
      label: "Peak sample difference",
      value: `${r.max_difference_dbfs.toFixed(1)} dBFS`,
    });
  }
  if (r.length_difference_frames !== 0) {
    const track = r.length_difference_frames > 0 ? "B" : "A";
    metrics.push({
      label: "Extra audio at the end",
      value: `${frameTime(r.length_difference_frames, r.sample_rate)} in ${track}`,
    });
  }
  if (r.differing === 0) {
    return {
      title: r.identical
        ? r.offset_frames === 0
          ? "Audio matches"
          : "Audio matches after alignment"
        : "Matching audio, different lengths",
      detail: `All ${count.format(r.compared)} compared samples match.`,
      metrics,
    };
  }
  const percent = (r.differing / r.compared) * 100;
  const share =
    percent < 0.1 ? "<0.1" : percent > 99.9 && percent < 100 ? ">99.9" : percent.toFixed(1);
  return {
    title: "Audio differs",
    detail: `${share}% of compared samples differ (${count.format(r.differing)} of ${count.format(r.compared)}).`,
    metrics,
  };
}
