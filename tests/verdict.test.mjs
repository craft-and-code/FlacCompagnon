import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { verdictOf, verdictRank, sortFiles, reconcile, ALL_COLUMNS } = await loadSolid(
  `export { verdictOf, verdictRank } from "./src/verdict";
   export { sortFiles } from "./src/components/tableSort";
   export { reconcile } from "./src/components/useColumnPrefs";
   export { ALL_COLUMNS } from "./src/components/resultColumns";`,
);

const clean = {
  path: "/a/1.flac", file_name: "1.flac", format: "FLAC", sample_rate: 44100,
  detections: { upscaling: false, upsampling: false, transcoding: false, summary: "Clean", detail: "" },
  lattice_score: 0.001, clipping: { clipped: false }, flac_md5: { state: "Match" },
};

test("the verdict column folds detections into one level per file", () => {
  assert.equal(verdictOf(clean).level, "ok");
  assert.equal(verdictOf({ ...clean, error: "Unsupported stream" }).level, "unreadable");
  assert.equal(verdictOf({ ...clean, flac_md5: { state: "Mismatch" } }).level, "damaged");
  const transcoded = { ...clean, detections: { ...clean.detections, transcoding: true, summary: "Flagged" } };
  assert.equal(verdictOf(transcoded).level, "fake");
  assert.match(verdictOf(transcoded).reason, /transcoded/);
  // A Hi-Res rate the transcoding tables do not cover is a note, not a doubt.
  const hires = verdictOf({ ...clean, sample_rate: 96000, lattice_score: null });
  assert.equal(hires.level, "notice");
  assert.match(hires.reason, /only covers 32, 44.1 and 48 kHz/);
  // At a covered rate the same gap still means the search failed to run.
  assert.equal(verdictOf({ ...clean, lattice_score: null }).level, "doubtful");
  const mp3 = { ...clean, format: "MP3", detections: { ...clean.detections, lossy: true, summary: "Clean" }, lattice_score: null };
  assert.equal(verdictOf(mp3).level, "ok");
  assert.equal(verdictOf({ ...mp3, lossy_bandwidth_hint: { audio_bitrate_kbps: 320, cutoff_hz: 16000 } }).level, "doubtful");
});

test("the verdict says Doubtful wherever the inspector says Check this track", () => {
  const dual = { ...clean, fake_stereo: true };
  assert.equal(verdictOf(dual).level, "doubtful");
  assert.match(verdictOf(dual).reason, /Identical stereo channels/);
  assert.equal(verdictOf({ ...clean, ext_mismatch: true }).level, "doubtful");
});

test("a peak above 0 dBTP or a click notes an OK file instead of making it Doubtful", () => {
  const hot = { ...clean, clipping: { clipped: false, true_peak_dbtp: 0.4 } };
  assert.equal(verdictOf(hot).level, "notice");
  assert.match(verdictOf(hot).reason, /Peak above 0 dBTP/);
  const click = { ...clean, discontinuities: { clicks: { count: 2, events: [] } } };
  assert.equal(verdictOf(click).level, "notice");
  // A dropout can be rip damage, so it still asks for a check.
  const dropout = { ...clean, discontinuities: { dropouts: { count: 1, events: [] } } };
  assert.equal(verdictOf(dropout).level, "doubtful");
  // A real warning still wins over a note.
  assert.equal(verdictOf({ ...hot, fake_stereo: true }).level, "doubtful");
  // Sorted between Doubtful and OK.
  assert.ok(verdictRank({ ...clean, fake_stereo: true }) < verdictRank(hot));
  assert.ok(verdictRank(hot) < verdictRank(clean));
});

test("an integrity failure outranks an authenticity finding", () => {
  const both = { ...clean, flac_md5: { state: "Mismatch" }, detections: { ...clean.detections, upscaling: true } };
  assert.equal(verdictOf(both).level, "damaged");
});

test("sorting by verdict brings the files that need attention first", () => {
  const files = [
    { ...clean, path: "/ok" },
    { ...clean, path: "/fake", detections: { ...clean.detections, upsampling: true } },
    { ...clean, path: "/bad", error: "boom" },
  ];
  const order = sortFiles(files, { column: "verdict", direction: "asc" }).map((f) => f.path);
  assert.deepEqual(order, ["/bad", "/fake", "/ok"]);
  assert.ok(verdictRank(files[2]) < verdictRank(files[0]));
});

test("the new verdict column starts first in a saved column order", () => {
  const saved = ALL_COLUMNS.map((c) => c.key).filter((key) => key !== "verdict");
  assert.equal(reconcile({ order: saved, hidden: [] }).order[0], "verdict");
});

test("checks skipped in Settings are a note only while the verdict's own checks ran", () => {
  const partial = { ...clean, clipping: null, analyses_run: ["authenticity", "spectrum", "bit-depth", "flac-md5"] };
  const verdict = verdictOf(partial);
  assert.equal(verdict.level, "notice");
  assert.match(verdict.reason, /Some checks were skipped/);
  // Without the MD5 check a FLAC's integrity is unknown, and without the
  // authenticity checks nothing is known: both stay Doubtful.
  assert.equal(verdictOf({ ...partial, analyses_run: ["authenticity", "spectrum"] }).level, "doubtful");
  assert.equal(verdictOf({ ...partial, analyses_run: ["loudness"] }).level, "doubtful");
  assert.equal(verdictOf({ ...partial, format: "MP3", analyses_run: ["authenticity"] }).level, "notice");
});
