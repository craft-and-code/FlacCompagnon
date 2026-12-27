import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { english, missingChecks, trackWarnings, trackNotes, findings, reconcile, ALL_COLUMNS } =
  await loadSolid(
    `export { english, missingChecks, trackWarnings, trackNotes } from "./src/inspection/coverage";
   export { findings } from "./src/inspection/evidence";
   export { reconcile } from "./src/components/useColumnPrefs";
   export { ALL_COLUMNS } from "./src/components/resultColumns";`,
  );

const clean = {
  path: "/a/1.flac",
  file_name: "1.flac",
  format: "FLAC",
  sample_rate: 44100,
  detections: {
    upscaling: false,
    upsampling: false,
    transcoding: false,
    summary: "Clean",
    detail: "",
  },
  lattice_score: 0.001,
  clipping: { clipped: false, peak: 0.5 },
  flac_md5: { state: "Match" },
};

test("a missing AAC/MP3 check at 192 kHz is a coverage gap", () => {
  const highRate = { ...clean, sample_rate: 192000, lattice_score: null };
  assert.deepEqual(trackWarnings(clean, english), []);
  assert.deepEqual(missingChecks(clean, english), []);
  assert.deepEqual(trackWarnings(highRate, english), []);
  assert.match(missingChecks(highRate, english)[0].detail, /192 kHz/);
  const legacyFailure = {
    ...clean,
    lattice_score: null,
    detections: { ...clean.detections, detail: "The file is too short." },
  };
  assert.match(missingChecks(legacyFailure, english)[0].detail, /too short/);
});

test("a file can have several findings and checks that gave no result", () => {
  const file = {
    ...clean,
    sample_rate: 192000,
    lattice_score: null,
    flac_md5: { state: "Mismatch" },
    detections: { ...clean.detections, upsampling: true },
    discontinuities: {
      dropouts: { count: 1, events: [{ start_secs: 102, duration_secs: 0.1, channel: 1 }] },
    },
  };
  assert.deepEqual(trackWarnings(file, english), [
    "FLAC MD5 mismatch",
    "Possible upsampling",
    "Possible dropout · 1:42.000",
  ]);
  assert.equal(missingChecks(file, english).length, 1);
});

test("unverified FLAC signatures appear as incomplete and a declared MP3 has no FLAC checks", () => {
  const file = { ...clean, flac_md5: { state: "NoSignature" } };
  assert.deepEqual(trackWarnings(file, english), []);
  assert.deepEqual(
    missingChecks(file, english).map(({ label }) => label),
    ["MD5 · no signature"],
  );
  const mp3 = {
    ...clean,
    format: "MP3",
    flac_md5: null,
    lattice_score: null,
    detections: { ...clean.detections, lossy: true },
  };
  assert.deepEqual(trackWarnings(mp3, english), []);
  assert.deepEqual(missingChecks(mp3, english), []);
  const oggFlac = { ...clean, format: "OGG", codec: "FLAC", flac_md5: null };
  assert.deepEqual(
    missingChecks(oggFlac, english).map(({ label }) => label),
    ["MD5 · unverified"],
  );
});

test("default clipping counters count as an unavailable measurement", () => {
  const file = {
    ...clean, clipping: { clipped: false, clip_events: 0, clipped_samples: 0, peak: 0 },
  };
  assert.deepEqual(
    missingChecks(file, english).map(({ label }) => label),
    ["Clipping / true peak"],
  );
  assert.deepEqual(missingChecks({ ...file, pcm_range: { min: 0, max: 0 } }, english), []);
});

test("a true-peak note stays distinct from a reported signal event", () => {
  const hot = { ...clean, clipping: { clipped: false, true_peak_dbtp: 0.4 } };
  assert.deepEqual(trackWarnings(hot, english), []);
  assert.deepEqual(trackNotes(hot, english), ["Peak above 0 dBTP"]);
  const click = { ...hot, discontinuities: { clicks: { count: 2, events: [] } } };
  assert.deepEqual(trackWarnings(click, english), ["Possible click"]);
});

test("the inspector respects defect selection and labels multichannel events by number", () => {
  const file = {
    ...clean, channels: 6, analyses_run: ["dropouts"],
    discontinuities: {
      clicks: { count: 1, events: [] },
      dropouts: { count: 1, events: [{ channel: 3, start_secs: 1, duration_secs: 0.02 }] },
    },
  };
  const readings = findings(file, undefined, english);
  assert.equal(readings.some(({ title }) => title === "Possible click"), false);
  const dropout = readings.find(({ title }) => title === "Possible dropout");
  assert.equal(dropout.channel, 3);
  assert.match(dropout.detail, / · Ch 3 · /);
});

test("negative stereo correlation adds an informational mono playback note", () => {
  const opposite = { ...clean, phase_correlation: -0.75 };
  assert.deepEqual(trackWarnings(opposite, english), []);
  assert.deepEqual(trackNotes(opposite, english), ["Possible cancellation in mono"]);
  assert.deepEqual(trackNotes({ ...opposite, phase_correlation: 0.1 }, english), []);
});

test("the mono note only points to a passage with confirmed low local correlation", () => {
  const localPhase = (correlation) => ({
    window_secs: 0.1,
    broadband: { minimum_correlation: correlation, minimum_start_secs: 12 },
  });
  const note = (file) => findings(file, undefined, english)
    .find((finding) => finding.title === "Possible cancellation in mono");
  const global = note({ ...clean, phase_correlation: -0.1, local_phase: localPhase(-0.2) });
  assert.equal(global.detail, "Entire track");
  assert.equal(global.time, undefined);
  assert.equal(global.length, undefined);
  const local = note({ ...clean, local_phase: localPhase(-0.6) });
  assert.equal(local.time, 12);
  assert.equal(local.length, 0.1);
});

test("saved Verdict preferences keep Checks and Signal available on request", () => {
  const saved = [
    "verdict",
    ...ALL_COLUMNS.map((column) => column.key).filter(
      (key) => key !== "checks" && key !== "signal",
    ),
  ];
  const state = reconcile({ order: saved, hidden: ["verdict", "rate"] });
  const detections = state.order.indexOf("detections");
  assert.deepEqual(state.order.slice(detections, detections + 3), [
    "detections",
    "checks",
    "signal",
  ]);
  assert.equal(state.order.includes("verdict"), false);
  assert.deepEqual([...state.hidden], ["rate", "checks", "signal"]);
});

test("optional inspection and location columns start hidden and respect saved visibility", () => {
  const keys = ["checks", "signal", "folder", "path"];
  const fresh = reconcile({ order: [], hidden: [] });
  const shown = reconcile({ order: keys, hidden: [] });
  for (const key of keys) {
    assert.ok(fresh.hidden.has(key), `${key} starts hidden`);
    assert.equal(shown.hidden.has(key), false, `${key} can stay visible`);
  }
});
