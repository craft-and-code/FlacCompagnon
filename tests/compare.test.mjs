import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { compareRows, differentMasterings, verdict } = await loadSolid(
  'export {compareRows, differentMasterings, verdict} from "./src/compare/compareRows.ts";',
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

test("the table shows B − A and flags different masterings", () => {
  const rows = compareRows(file(-14.8, 11), file(-8.9, 5));
  const loud = rows.find((r) => r.label === "Integrated loudness");
  assert.equal(loud.delta, "+5.9 LU");
  assert.equal(rows.find((r) => r.label === "Format").delta, "same");
  assert.equal(differentMasterings(file(-14.8, 11), file(-8.9, 5)), true);
  assert.equal(differentMasterings(file(-14.8, 11), file(-14.6, 11.5)), false);
});

test("the bit-identity verdict names the shift, the share and the length", () => {
  const base = {
    identical: true,
    offset_frames: 0,
    compared: 1000,
    differing: 0,
    max_difference_dbfs: null,
    length_difference_frames: 0,
    incomparable: null,
  };
  assert.equal(verdict(base, 44100), "Audio identical: 0 of 1000 samples differ.");
  assert.match(
    verdict(
      {
        ...base,
        identical: false,
        offset_frames: 2205,
        differing: 500,
        max_difference_dbfs: -12.04,
      },
      44100,
    ),
    /^Audio differs after B was shifted earlier by 2205 samples \(50\.0 ms\): 50\.0 % of 1000 samples differ; largest difference -12\.0 dBFS\.$/,
  );
  assert.equal(verdict({ ...base, incomparable: "formats differ" }, 44100), "formats differ");
});
