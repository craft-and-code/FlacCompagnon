import assert from "node:assert/strict";
import test from "node:test";
import { buildSolid as build, importBundle } from "./solid-build.mjs";

// Exercise the actual table definition, rendering and sorting together.
const { outputFiles } = await build({
  stdin: {
    contents: `export { ALL_COLUMNS } from "./src/components/resultColumns";
      export { sortFiles } from "./src/components/tableSort";
      export { albumLoudnessByPath } from "./src/albumEvidence";
      export { mergeAnalysisReport } from "./src/components/analysisReport";
      export { reconcile } from "./src/components/useColumnPrefs";
      export { SPECTROGRAM_SIZE_STORAGE_KEY, readSpectrogramSize, writeSpectrogramSize, readSpectrogramColor } from "./src/components/useSpectrogramSettings";
      export { LookupModal } from "./src/components/LookupModal";
      export { createComponent as createElement } from "solid-js";
      import { renderToString } from "solid-js/web"; export const renderToStaticMarkup = view => renderToString(() => view);`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  jsx: "automatic",
  loader: { ".css": "empty" },
  // React's server renderer uses node built-ins via require.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(process.cwd() + "/package.json");',
  },
});
const {
  ALL_COLUMNS,
  sortFiles,
  albumLoudnessByPath,
  mergeAnalysisReport,
  renderToStaticMarkup,
  reconcile,
  SPECTROGRAM_SIZE_STORAGE_KEY,
  readSpectrogramSize,
  readSpectrogramColor,
  writeSpectrogramSize,
  LookupModal,
  createElement,
} = await importBundle(outputFiles[0].text);
const render = (key, file, album) =>
  renderToStaticMarkup(ALL_COLUMNS.find((c) => c.key === key).render(file, null, album));

test("refreshing an unchanged source keeps album loudness on the replaced row", () => {
  const path = "/music/album/song.flac";
  const proof = { files: [{ path }], measurement: { integrated_lufs: -19 } };
  const previous = { root: "/music", files: [{ path, album_loudness: proof }], has_flac: true };
  const fresh = { root: "/music", files: [{ path, signal_revision: 10 }], has_flac: true };
  const update = { report: fresh, album_updates: {}, changed_paths: [] };
  const refreshed = mergeAnalysisReport(previous, update);
  assert.equal(refreshed.report.files[0].album_loudness, proof);
  assert.equal(albumLoudnessByPath(refreshed.report.files).get(path).lufs, -19);
  const changed = mergeAnalysisReport(previous, { ...update, changed_paths: [path] });
  assert.equal(albumLoudnessByPath(changed.report.files).size, 0);
});

test("the effective depth distinguishes a grid estimate from exact padding", () => {
  const file = {
    declared_bits: 24, real_bit_depth: 16, detections: { summary: "Flagged" },
    bit_depth_evidence: { method: "NarrowGrid", stored_bits: 24 },
  };
  assert.match(render("realBits", file), /≈16-bit/);
  file.bit_depth_evidence = { method: "Stored", stored_bits: 16 };
  assert.doesNotMatch(render("realBits", file), /≈/);
});

test("digital silence keeps the declared depth and shows no effective bits", () => {
  const file = {
    declared_bits: 24,
    real_bit_depth: null,
    detections: { summary: "Digital silence", detail: "All samples are zero." },
  };
  assert.match(render("detections", file), /Digital silence/);
  assert.match(render("bits", file), /24-bit/);
  assert.match(render("realBits", file), />—</);
  assert.doesNotMatch(render("detections", file), /Upscaled|Clean/);
});

test("the clipping tooltip explains per-channel runs without inventing a missing peak", () => {
  const clipping = { clipped: true, clip_events: 1, peak_dbfs: null };
  const cell = render("clipping", { clipping });
  assert.match(cell, /three consecutive samples on one channel/);
  assert.match(cell, /0\.9997/);
  assert.doesNotMatch(cell, /0\.0 dBFS/);
  assert.match(render("clipping", { clipping: { ...clipping, peak_dbfs: 0 } }), /0\.0 dBFS/);
});

test("the table and its clipping sort distinguish an unavailable result from measured zero", () => {
  const unmeasured = {
    file_name: "unmeasured",
    analyses_run: ["clipping"],
    clipping: { clipped: false, clip_events: 0, clipped_samples: 0, peak: 0,
      peak_dbfs: null, true_peak_dbtp: null },
  };
  const measured = { ...unmeasured, file_name: "measured", pcm_range: { min: 0, max: 0 } };
  const failed = { ...measured, error: "Cannot decode audio" };
  assert.match(render("clipping", unmeasured), />—</);
  assert.match(render("clipping", failed), />—</);
  assert.match(render("clipping", measured), />none</);
  const staleTruePeak = { ...measured, analyses_run: ["spectrum"],
    clipping: { ...measured.clipping, true_peak_dbtp: -1 } };
  assert.match(render("truePeak", staleTruePeak), />—</);
  const sorted = sortFiles([unmeasured, measured], { column: "clipping", direction: "desc" });
  assert.deepEqual(sorted.map((row) => row.file_name), ["measured", "unmeasured"]);
});

test("partial reports show unrequested measurements as unavailable", () => {
  const file = {
    analyses_run: ["bit-depth"],
    real_bit_depth: 16,
    clipping: { clipped: false },
    detections: { summary: "Clean" },
    discontinuities: { clicks: { count: 0, events: [] } },
  };
  for (const key of ["clipping", "clicks", "detections", "truePeak", "loudness"]) {
    assert.match(render(key, file), />—</);
  }
  assert.match(render("realBits", file), /16/);
});

test("columns after the FLAC MD5 signature start hidden without overriding a saved choice", () => {
  const signature = ALL_COLUMNS.findIndex((column) => column.key === "md5");
  const later = ALL_COLUMNS.slice(signature + 1);
  assert.deepEqual(
    later.map((column) => column.key),
    ["fileMd5", "fileCrc32"],
  );
  assert.ok(later.every((column) => !column.defaultVisible));

  const fresh = reconcile({ order: [], hidden: [] });
  assert.ok(later.every((column) => fresh.hidden.has(column.key)));

  const saved = reconcile({ order: ALL_COLUMNS.map((column) => column.key), hidden: [] });
  assert.ok(later.every((column) => !saved.hidden.has(column.key)));
});

test("duplicate saved column keys cannot render the same column twice", () => {
  const keys = ALL_COLUMNS.map((column) => column.key);
  const state = reconcile({ order: [keys[0], keys[0], ...keys], hidden: [] });
  assert.deepEqual(state.order, keys);
});

test("disabled local storage does not crash the online lookup panel", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("storage disabled");
    },
  });
  try {
    assert.equal(
      renderToStaticMarkup(
        createElement(LookupModal, {
          open: false,
          onClose() {},
          selectedPaths: [],
          existingReleaseId: null,
          prefill: { artist: "", album: "" },
          onApply() {},
          onToast() {},
          discogsCredential: {
            configured: false,
            ready: true,
            busy: false,
            error: "Storage unavailable",
            recoveryPending: false,
            legacyCleanupPending: true,
            readyForLookup: async () => false,
            save: async () => false,
            forget: async () => false,
            retry: async () => false,
          },
        }),
      ),
      "",
    );
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
});

test("spectrogram size accepts only supported values and persists the menu choice", () => {
  assert.equal(readSpectrogramSize("half"), "half");
  assert.equal(readSpectrogramSize("full"), "full");
  assert.equal(readSpectrogramSize(null), "half");
  assert.equal(readSpectrogramSize("large"), "half");

  const writes = [];
  writeSpectrogramSize({ setItem: (key, value) => writes.push([key, value]) }, "full");
  assert.deepEqual(writes, [[SPECTROGRAM_SIZE_STORAGE_KEY, "full"]]);
});

test("spectrogram colors preserve monochrome preferences and accept two/three-hue choices", () => {
  for (const color of [
    "green",
    "blue",
    "amber",
    "violet",
    "blue_amber",
    "violet_amber",
    "blue_violet_amber",
    "legacy_intensity",
  ])
    assert.equal(readSpectrogramColor(color), color);
  for (const value of [null, "", "rainbow", "GREEN"])
    assert.equal(readSpectrogramColor(value), "blue");
});

test("album LUFS and loudness maxima are inserted after LUFS and stay movable", () => {
  const keys = ALL_COLUMNS.map((c) => c.key);
  const at = keys.indexOf("loudness");
  assert.deepEqual(keys.slice(at, at + 5), ["loudness", "albumLoudness", "momentary", "shortTerm", "lra"]);
  const old = [
    ...keys.filter((key) => !["albumLoudness", "momentary", "shortTerm", "loudness"].includes(key)),
    "loudness",
  ];
  const state = reconcile({ order: old, hidden: ["lra"] });
  assert.deepEqual(state.order, [...old, "albumLoudness", "momentary", "shortTerm"]);
  assert.equal(state.hidden.has("momentary"), false);
  assert.equal(state.hidden.has("shortTerm"), false);
  assert.equal(state.hidden.has("lra"), true);
  const moved = ["shortTerm", ...state.order.filter((key) => key !== "shortTerm")];
  assert.deepEqual(reconcile({ order: moved, hidden: ["momentary"] }).order, moved);
  assert.equal(reconcile({ order: moved, hidden: ["momentary"] }).hidden.has("momentary"), true);
});

test("album LUFS follow measured member paths and leave unavailable values last", () => {
  const proof = (lufs, members, extra = {}) => ({
    files: members.map((path) => ({ path })),
    measurement: { integrated_lufs: lufs },
    ...extra,
  });
  const files = [
    { path: "unmeasured" },
    { path: "a1", album_loudness: proof(-18, ["a1", "a2"]) },
    { path: "a2" },
    { path: "b1", album_loudness: proof(-22, ["old1", "a1"], {
      historical: true,
      source_paths: ["b1", "a1"],
    }) },
    { path: "old1" },
    { path: "malformed", album_loudness: proof(-16, ["malformed"], { complete: false }) },
  ];
  const byPath = albumLoudnessByPath(files);
  assert.deepEqual(byPath.get("a2"), { lufs: -18, historical: false });
  assert.deepEqual(byPath.get("a1"), { lufs: -18, historical: false });
  assert.deepEqual(byPath.get("b1"), { lufs: -22, historical: true });
  assert.equal(byPath.has("old1"), false);
  assert.equal(byPath.has("malformed"), false);
  assert.match(render("albumLoudness", files[2], byPath.get("a2")), />-18\.0</);
  assert.match(render("albumLoudness", files[3], byPath.get("b1")), /Historical album loudness/);
  assert.match(render("albumLoudness", files[0]), />—</);
  const sort = (direction) => sortFiles(files, { column: "albumLoudness", direction }, byPath).map((file) => file.path);
  assert.deepEqual(sort("asc"), ["b1", "a1", "a2", "unmeasured", "old1", "malformed"]);
  assert.deepEqual(sort("desc"), ["a1", "a2", "b1", "unmeasured", "old1", "malformed"]);
});

test("loudness maxima show numeric LUFS and window locations with independent availability", () => {
  const files = [
    { file_name: "old" },
    {
      file_name: "quiet",
      loudness_peaks: { momentary: { lufs: -80, start_secs: 0.5 }, short_term: null },
    },
    {
      file_name: "loud",
      loudness_peaks: {
        momentary: { lufs: -10, start_secs: 1 },
        short_term: { lufs: -17, start_secs: 2 },
      },
    },
    {
      file_name: "zero",
      loudness_peaks: {
        momentary: { lufs: 0, start_secs: 0 },
        short_term: { lufs: 0, start_secs: 0 },
      },
    },
  ];
  for (const column of ["momentary", "shortTerm"]) {
    assert.match(render(column, files[0]), />—</);
    assert.match(render(column, files[3]), />0\.0</);
  }
  assert.match(render("momentary", files[1]), />-80\.0</);
  assert.match(render("momentary", files[1]), /0\.500–0\.900 s/);
  assert.match(render("momentary", files[1]), /ungated/);
  assert.match(render("shortTerm", files[1]), />—</);
  assert.match(render("shortTerm", files[2]), /2\.000–5\.000 s/);
  const names = (column, direction) =>
    sortFiles(files, { column, direction }).map((f) => f.file_name);
  assert.deepEqual(names("momentary", "asc"), ["quiet", "loud", "zero", "old"]);
  assert.deepEqual(names("momentary", "desc"), ["zero", "loud", "quiet", "old"]);
  assert.deepEqual(names("shortTerm", "asc"), ["loud", "zero", "old", "quiet"]);
  assert.deepEqual(names("shortTerm", "desc"), ["zero", "loud", "old", "quiet"]);
});

test("local and band phase expose distinct signed minima, locations and coverage", () => {
  const summary = (minimum) => ({
    correlation: 0.4,
    minimum_correlation: minimum,
    minimum_start_secs: 2.5,
    opposed_fraction: 0.25,
    eligible_windows: 12,
  });
  const phase = (local, band) => ({
    window_secs: 16384 / 48000,
    hop_secs: 8192 / 48000,
    analyzed_windows: 15,
    broadband: summary(local),
    bands: [
      { low_hz: 20, high_hz: 200, summary: null },
      { low_hz: 6000, high_hz: 20000, summary: summary(band) },
    ],
  });
  const files = [
    { file_name: "old", sample_rate: 48000 },
    { file_name: "local opposition", sample_rate: 48000, local_phase: phase(-0.9, -0.2) },
    { file_name: "band opposition", sample_rate: 48000, local_phase: phase(0.6, -1) },
    { file_name: "zero", sample_rate: 48000, local_phase: phase(0, 0) },
  ];
  const names = (column, direction) =>
    sortFiles(files, { column, direction }).map((f) => f.file_name);
  assert.deepEqual(names("localPhase", "asc"), [
    "local opposition",
    "zero",
    "band opposition",
    "old",
  ]);
  assert.deepEqual(names("bandPhase", "asc"), [
    "band opposition",
    "local opposition",
    "zero",
    "old",
  ]);
  assert.deepEqual(names("bandPhase", "desc"), [
    "zero",
    "local opposition",
    "band opposition",
    "old",
  ]);
  assert.match(render("localPhase", files[1]), />-0\.900</);
  assert.match(render("localPhase", files[1]), /at 2\.500 s/);
  assert.match(render("localPhase", files[1]), /25\.0% of 12 eligible windows/);
  assert.match(render("localPhase", files[1]), /341\.3 ms/);
  assert.match(render("bandPhase", files[2]), />-1\.000</);
  assert.match(render("bandPhase", files[2]), /6000–20000 Hz/);
  assert.match(render("bandPhase", files[2]), /20–200 Hz: unavailable/);
  assert.match(render("bandPhase", files[3]), />0\.000</);
  for (const key of ["localPhase", "bandPhase"]) {
    assert.match(render(key, files[0]), />—</);
    assert.match(render(key, { local_phase: phase(NaN, NaN) }), />—</);
  }
  assert.doesNotMatch(
    render("localPhase", { sample_rate: 48000, local_phase: phase(-1e-10, 0) }),
    /-0\.000/,
  );
});

test("DC means retain channel signs while the column sorts absolute magnitudes", () => {
  const files = [
    { file_name: "old" },
    { file_name: "small", dc_offset: { channel_means: [0.001, -0.002], max_abs: 0.002 } },
    { file_name: "large", dc_offset: { channel_means: [-0.1], max_abs: 0.1 } },
    { file_name: "zero", dc_offset: { channel_means: [0, 0], max_abs: 0 } },
  ];
  const names = (direction) =>
    sortFiles(files, { column: "dcOffset", direction }).map((f) => f.file_name);
  assert.deepEqual(names("asc"), ["zero", "small", "large", "old"]);
  assert.deepEqual(names("desc"), ["large", "small", "zero", "old"]);
  assert.equal(ALL_COLUMNS.find((c) => c.key === "dcOffset").label, "DC (%)");
  assert.match(render("dcOffset", files[1]), />0\.200</);
  assert.match(render("dcOffset", files[1]), /Ch 1: \+0\.100%/);
  assert.match(render("dcOffset", files[1]), /Ch 2: -0\.200%/);
  assert.match(render("dcOffset", files[3]), />0\.000</);
  assert.match(render("dcOffset", files[0]), />—</);
  assert.doesNotMatch(
    render("dcOffset", { dc_offset: { channel_means: [-1e-10], max_abs: 1e-10 } }),
    /-0\.000/,
  );
});

test("balance sorts from left to right, with absent results last in both directions", () => {
  const files = [
    { file_name: "old" },
    { file_name: "right", stereo_balance: { state: "Measured", right_minus_left_db: 6 } },
    { file_name: "left only", stereo_balance: { state: "RightSilent" } },
    { file_name: "left", stereo_balance: { state: "Measured", right_minus_left_db: -6 } },
    { file_name: "right only", stereo_balance: { state: "LeftSilent" } },
    { file_name: "equal", stereo_balance: { state: "Measured", right_minus_left_db: 0 } },
  ];
  const names = (direction) =>
    sortFiles(files, { column: "balance", direction }).map((f) => f.file_name);
  assert.deepEqual(names("asc"), ["left only", "left", "equal", "right", "right only", "old"]);
  assert.deepEqual(names("desc"), ["right only", "right", "equal", "left", "left only", "old"]);
  assert.match(render("balance", files[2]), />R silent</);
  assert.match(render("balance", files[0]), />—</);
});

test("HF stereo shows the high-band ratio and sorts missing readings last", () => {
  const files = [
    { file_name: "old" },
    {
      file_name: "wide",
      high_frequency_stereo: {
        side_to_mid_db: -8,
        reference_side_to_mid_db: -4,
        narrowed_block_fraction: 0,
        narrowed: false,
      },
    },
    {
      file_name: "narrow",
      high_frequency_stereo: {
        side_to_mid_db: -31.3,
        reference_side_to_mid_db: -4,
        narrowed_block_fraction: 0.8,
        narrowed: true,
      },
    },
  ];
  const names = (direction) =>
    sortFiles(files, { column: "hfStereo", direction }).map((f) => f.file_name);
  assert.deepEqual(names("asc"), ["narrow", "wide", "old"]);
  assert.deepEqual(names("desc"), ["wide", "narrow", "old"]);
  assert.match(render("hfStereo", files[2]), />-31\.3 dB</);
  assert.match(render("hfStereo", files[2]), /intensity stereo/);
  assert.match(render("hfStereo", files[2]), /6–20 kHz/);
  assert.match(render("hfStereo", files[2]), /Experimental/);
  assert.match(
    render("hfStereo", {
      high_frequency_stereo: {
        side_to_mid_db: -120,
        reference_side_to_mid_db: -120,
        narrowed_block_fraction: 0,
        narrowed: false,
      },
    }),
    /reporting floor/,
  );
  assert.match(render("hfStereo", files[0]), />—</);
});

test("short LRA readings are visibly approximate and explained", () => {
  assert.match(render("lra", { loudness_range_lu: 10, duration_secs: 40 }), /≈10\.0 LU/);
  assert.match(render("lra", { loudness_range_lu: 10, duration_secs: 40 }), /Under 60 s/);
  assert.doesNotMatch(render("lra", { loudness_range_lu: 10, duration_secs: 60 }), /≈|Under 60 s/);
  assert.match(render("lra", { duration_secs: 60 }), />—</);
  assert.match(render("loudness", { integrated_lufs: -23, duration_secs: 5 }), />-23\.0</);
  assert.doesNotMatch(
    render("loudness", { integrated_lufs: -23, duration_secs: 5 }),
    />-23\.0 LUFS</,
  );
  assert.doesNotMatch(render("loudness", { integrated_lufs: -23, duration_secs: 5 }), /≈/);
});

test("suspected discontinuities expose channel/time and distinguish zero from unavailable", () => {
  const summary = { count: 2, events: [{ channel: 2, start_secs: 1.25, duration_secs: 0.02 }] };
  for (const kind of ["clicks", "dropouts"]) {
    const measured = { discontinuities: { [kind]: summary } };
    assert.match(render(kind, measured), />2</);
    assert.match(render(kind, measured), /Ch 2 · 1\.250 s · 20\.000 ms/);
    assert.match(render(kind, measured), /First 1 locations shown/);
    assert.match(render(kind, measured), /Counts are per channel/);
    assert.match(render(kind, { discontinuities: { [kind]: { count: 0, events: [] } } }), />0</);
    assert.match(render(kind, { discontinuities: { [kind]: { count: 1, events: [] } } }), />1</);
    assert.match(render(kind, {}), />—</);
  }
});

test("discontinuity counts sort numerically and leave missing reports last", () => {
  for (const column of ["clicks", "dropouts"]) {
    const files = [
      { file_name: "old" },
      { file_name: "skipped", analyses_run: ["spectrum"],
        discontinuities: { [column]: { count: 0, events: [] } } },
      { file_name: "ten", discontinuities: { [column]: { count: 10, events: [] } } },
      { file_name: "two", discontinuities: { [column]: { count: 2, events: [] } } },
      { file_name: "zero", discontinuities: { [column]: { count: 0, events: [] } } },
    ];
    const names = (direction) => sortFiles(files, { column, direction }).map((f) => f.file_name);
    assert.deepEqual(names("asc"), ["zero", "two", "ten", "old", "skipped"]);
    assert.deepEqual(names("desc"), ["ten", "two", "zero", "old", "skipped"]);
  }
});

test("native additional-codec coverage exposes signal results without fabricated authenticity", () => {
  const file = {
    analyses_run: ["spectrum", "stereo", "clipping", "loudness"],
    declared_bits: 16,
    real_bit_depth: null,
    cutoff_hz: 18000,
    cutoff_ratio: 0.82,
    sample_rate: 44100,
    clipping: { clipped: false, peak_dbfs: -6, true_peak_dbtp: -5.8 },
    integrated_lufs: -14,
    detections: {
      summary: "Not analyzed",
      detail: "Original integer checks are unavailable for this codec profile.",
    },
  };
  assert.match(render("detections", file), /unavailable/);
  assert.match(render("realBits", file), />—</);
  assert.match(render("quality", file), />—</);
  assert.match(render("md5", file), />—</);
  assert.doesNotMatch(render("loudness", file), />—</);
  assert.doesNotMatch(render("cutoff", file), />—</);
});
