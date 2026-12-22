import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { sourceEstimateView, trackWarnings, sortFiles } = await loadSolid(
  `export { sourceEstimateView } from "./src/sourceEstimate";
   export { trackWarnings } from "./src/inspection/coverage";
   export { sortFiles } from "./src/components/tableSort";`,
);

const lossy = {
  path: "/a/fake.mp3",
  file_name: "fake.mp3",
  format: "MP3",
  codec: "MP3",
  sample_rate: 44100,
  detections: {
    upscaling: false,
    upsampling: false,
    transcoding: false,
    lossy: true,
    summary: "Clean",
    detail: "",
  },
  lattice_score: null,
  clipping: { clipped: false },
};
const inflated = {
  ...lossy,
  source_estimate: {
    codec: "MP3",
    cutoff_hz: 18906,
    bound: { kind: "at_most", kbps: 192 },
    declared_kbps: 320,
    inflated: true,
  },
};

test("a 320 kbps MP3 with a 192 kbps bandwidth is marked and explained", () => {
  const view = sourceEstimateView(inflated);
  assert.equal(view.text, "⚠ ~192 kbps");
  assert.equal(view.inflated, true);
  assert.match(view.tip, /18\.9 kHz/);
  assert.match(view.tip, /declares 320 kbps, well above/);
  assert.match(view.tip, /not proof/);
  const english = (label) => label;
  assert.deepEqual(trackWarnings(inflated, english), [
    "Unusually narrow bandwidth for this bitrate",
  ]);
  assert.deepEqual(trackWarnings(lossy, english), []);
});

test("a lossless transcode names both codec families, never one", () => {
  const flac = {
    ...lossy,
    format: "FLAC",
    codec: null,
    detections: { ...lossy.detections, lossy: false, transcoding: true, summary: "Flagged" },
    source_estimate: {
      codec: "MP3 or AAC",
      cutoff_hz: 16844,
      bound: { kind: "at_most", kbps: 128 },
      inflated: false,
    },
  };
  assert.equal(sourceEstimateView(flac).text, "MP3/AAC ~128 kbps");
  assert.match(sourceEstimateView(flac).tip, /cannot tell which/);
  const full = {
    ...flac,
    source_estimate: { ...flac.source_estimate, bound: { kind: "full_band" } },
  };
  assert.equal(sourceEstimateView(full).text, "MP3/AAC, full band");
});

test("files the references do not cover say Not tested, clean lossless says nothing", () => {
  assert.equal(sourceEstimateView({ ...lossy, codec: "Opus" }).text, "Not tested");
  assert.match(sourceEstimateView({ ...lossy, codec: "Opus" }).tip, /not Opus/);
  const hires = {
    ...lossy,
    format: "FLAC",
    codec: null,
    sample_rate: 96000,
    analyses_run: null,
    detections: { ...lossy.detections, lossy: false },
  };
  assert.equal(sourceEstimateView(hires).text, "Not tested");
  assert.equal(sourceEstimateView({ ...hires, sample_rate: 44100, lattice_score: 0.01 }).text, "—");
});

test("Est. source sorts by the bound, full band above every bitrate", () => {
  const at = (kbps, path) => ({
    ...inflated,
    path,
    source_estimate: { ...inflated.source_estimate, bound: { kind: "at_most", kbps } },
  });
  const full = {
    ...inflated,
    path: "/f",
    source_estimate: { ...inflated.source_estimate, bound: { kind: "full_band" } },
  };
  const sorted = sortFiles([full, at(320, "/c"), at(128, "/a")], {
    column: "estSource",
    direction: "asc",
  });
  assert.deepEqual(
    sorted.map((f) => f.path),
    ["/a", "/c", "/f"],
  );
});
