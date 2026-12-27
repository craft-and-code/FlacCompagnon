import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { compareRows, comparisonSummary } = await loadSolid(
  'export {compareRows, comparisonSummary} from "./src/compare/compareRows.ts";',
  {},
  "dom",
);
const file = (lufs, dr) => ({
  path: "/a.flac",
  file_name: "a.flac",
  format: "FLAC",
  declared_bits: 16,
  sample_rate: 44100,
  duration_secs: 200,
  integrated_lufs: lufs,
  dr_db: dr,
  cutoff_hz: 22050,
  clipping: { clipped_samples: 0, true_peak_dbtp: -1 },
  detections: {
    upscaling: false,
    upsampling: false,
    transcoding: false,
    detail: "",
    summary: "Clean",
  },
});

test("the table shows B − A and recognizes matching analysis verdicts", () => {
  const a = file(-14.8, 11);
  const b = file(-8.9, 5);
  const rows = compareRows(a, b);
  assert.equal(rows.find((r) => r.label === "Integrated loudness").delta, "+5.9 LU");
  assert.equal(rows.find((r) => r.label === "Format").delta, "same");
  assert.equal(rows.find((r) => r.label === "Clipped samples").delta, "0");
  assert.deepEqual(
    rows.find((r) => r.label === "Verdict"),
    {
      label: "Verdict",
      a: "Clean",
      b: "Clean",
      delta: "same",
    },
  );
  const verdictDelta = () => compareRows(a, b).find((r) => r.label === "Verdict").delta;
  b.detections.upsampling = true;
  assert.equal(verdictDelta(), "differs");
  b.error = "Unable to decode audio";
  assert.equal(verdictDelta(), "—");
});

test("the comparison leaves an unavailable clipping measurement blank", () => {
  const a = file(-15, 11);
  const b = { ...a, analyses_run: ["loudness"] };
  const rows = compareRows(a, b);
  assert.deepEqual(rows.find((r) => r.label === "Clipped samples"),
    { label: "Clipped samples", a: "0", b: "—", delta: "—" });
  assert.deepEqual(rows.find((r) => r.label === "True peak"),
    { label: "True peak", a: "-1.0 dBTP", b: "—", delta: "—" });
});

const base = {
  identical: true,
  sample_rate: 44100,
  offset_frames: 0,
  compared: 1000,
  differing: 0,
  max_difference_dbfs: null,
  length_difference_frames: 0,
  incomparable: null,
};

test("the audio result separates a match, alignment, length and incompatible tracks", () => {
  assert.deepEqual(comparisonSummary(base), {
    title: "Audio matches",
    detail: "All 1,000 compared samples match.",
    metrics: [],
  });
  const shifted = comparisonSummary({ ...base, offset_frames: 2205 });
  assert.equal(shifted.title, "Audio matches after alignment");
  assert.deepEqual(shifted.metrics, [
    { label: "Leading silence skipped", value: "50.0 ms from B" },
  ]);

  const longer = comparisonSummary({ ...base, identical: false, length_difference_frames: -4410 });
  assert.equal(longer.title, "Matching audio, different lengths");
  assert.deepEqual(longer.metrics, [{ label: "Extra audio at the end", value: "100.0 ms in A" }]);
  assert.equal(
    comparisonSummary({ ...base, incomparable: "Rates differ" }).title,
    "Cannot compare audio",
  );
});

test("the audio result keeps a single different sample visible", () => {
  const different = comparisonSummary({
    ...base,
    identical: false,
    compared: 100000,
    differing: 1,
    max_difference_dbfs: -90.23,
  });
  assert.equal(different.title, "Audio differs");
  assert.equal(different.detail, "<0.1% of compared samples differ (1 of 100,000).");
  assert.deepEqual(different.metrics, [{ label: "Peak sample difference", value: "-90.2 dBFS" }]);
});
