import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { bitrateEstimateView, trackWarnings, sortFiles, reconcile, ALL_COLUMNS } = await loadSolid(
  `export { bitrateEstimateView } from "./src/bitrateEstimate";
   export { trackWarnings } from "./src/inspection/coverage";
   export { sortFiles } from "./src/components/tableSort";
   export { reconcile } from "./src/components/useColumnPrefs";
   export { ALL_COLUMNS } from "./src/components/resultColumns";`,
);
const english = (label) => label;

const mp3 = {
  path: "/a/track.mp3",
  file_name: "track.mp3",
  format: "MP3",
  codec: "MP3",
  sample_rate: 44100,
  channels: 2,
  bitrate_kbps: 320,
  cutoff_hz: 20284,
  band_edge: { hz: 20284, drop_db: 90 },
  bitrate_estimate: { kbps: 320, basis: "consistent" },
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
const fake = {
  ...mp3,
  band_edge: { hz: 16844, drop_db: 90 },
  bitrate_estimate: { kbps: 128, basis: "lower", lowpass_hz: 16844 },
};
const flac = {
  ...mp3,
  format: "FLAC",
  codec: null,
  bitrate_kbps: 900,
  detections: { ...mp3.detections, lossy: false },
  bitrate_estimate: { kbps: 900, basis: "consistent" },
};

test("genuine files show the same number twice, without a warning", () => {
  for (const [file, text] of [
    [mp3, "320 kbps"],
    [flac, "900 kbps"],
  ]) {
    const view = bitrateEstimateView(file);
    assert.equal(view.text, text);
    assert.equal(view.tone, "plain");
    assert.match(view.tip, /not a separate measurement/);
    assert.deepEqual(trackWarnings(file, english), []);
  }
});

test("a 320 kbps MP3 made from a 128 kbps one is marked and explained", () => {
  const view = bitrateEstimateView(fake);
  assert.equal(view.text, "⚠ 128 kbps");
  assert.equal(view.tone, "warn");
  assert.match(view.tip, /16\.8 kHz/);
  assert.match(view.tip, /uses 320 kbps/);
  assert.match(view.tip, /not proof/);
  assert.deepEqual(trackWarnings(fake, english), ["Unusually narrow bandwidth for this bitrate"]);
});

test("a lossless transcode explains where its number comes from", () => {
  const transcoded = {
    ...flac,
    detections: { ...flac.detections, transcoding: true, summary: "Flagged" },
    bitrate_estimate: { kbps: 192, basis: "lower", lowpass_hz: 18906 },
  };
  assert.equal(bitrateEstimateView(transcoded).text, "⚠ 192 kbps");
  assert.match(bitrateEstimateView(transcoded).tip, /cannot tell which.*18\.9 kHz/);
  const full = { ...transcoded, bitrate_estimate: { kbps: 320, basis: "lower" } };
  assert.equal(bitrateEstimateView(full).text, "⚠ 320 kbps");
  assert.match(bitrateEstimateView(full).tip, /does not narrow/);
  // Without the codec trace the number stays, the warning does not.
  const unconfirmed = {
    ...flac,
    bitrate_estimate: { kbps: 192, basis: "lower_unconfirmed", lowpass_hz: 18906 },
  };
  assert.equal(bitrateEstimateView(unconfirmed).text, "192 kbps");
  assert.equal(bitrateEstimateView(unconfirmed).tone, "plain");
  assert.match(bitrateEstimateView(unconfirmed).tip, /filter in the recording/);
  assert.deepEqual(trackWarnings(unconfirmed, english), []);
});

test("untested files repeat their bitrate in grey and say why", () => {
  const untested = (change) =>
    bitrateEstimateView({
      ...mp3,
      bitrate_kbps: 128,
      bitrate_estimate: { kbps: 128, basis: "untested" },
      ...change,
    });
  for (const [change, reason] of [
    [{ codec: "Opus" }, /Opus keeps/],
    [{ codec: "Musepack" }, /Musepack has no reference/],
    [{ channels: 1 }, /are stereo/],
    [{ sample_rate: 32000 }, /do not cover 32 kHz/],
    [{ cutoff_hz: 0, band_edge: null }, /silent/],
    [{ band_edge: null }, /older version/],
    [{ format: "DSD64", codec: null, detections: flac.detections, band_edge: null }, /DSD/],
  ]) {
    const view = untested(change);
    assert.equal(view.text, "128 kbps");
    assert.equal(view.tone, "muted");
    assert.match(view.tip, reason);
  }
  assert.equal(bitrateEstimateView({ ...mp3, bitrate_estimate: null }).text, "—");
  assert.equal(bitrateEstimateView({
    ...mp3, bitrate_estimate: { kbps: 320, basis: "unknown" },
  }).text, "—");
});

test("Est. bitrate sorts by its number, unknown last", () => {
  const at = (path, kbps) => ({
    ...mp3,
    path,
    bitrate_estimate: kbps && { kbps, basis: "consistent" },
  });
  const files = [at("/none", null), at("/flac", 900), at("/low", 128), at("/mp3", 320)];
  const paths = (direction) =>
    sortFiles(files, { column: "estBitrate", direction }).map((f) => f.path);
  assert.deepEqual(paths("asc"), ["/low", "/mp3", "/flac", "/none"]);
  assert.deepEqual(paths("desc"), ["/flac", "/mp3", "/low", "/none"]);
});

test("the two bitrate columns start hidden and keep saved visibility choices", () => {
  const fresh = reconcile({ order: [], hidden: [] });
  assert.equal(fresh.order[fresh.order.indexOf("bitrate") + 1], "estBitrate");
  assert.equal(fresh.hidden.has("bitrate"), true);
  assert.equal(fresh.hidden.has("estBitrate"), true);

  const keys = ALL_COLUMNS.map((column) => column.key);
  const old = ["bitrate", ...keys.filter((key) => !["bitrate", "estBitrate"].includes(key))];
  for (const hidden of [[], ["bitrate"]]) {
    const saved = reconcile({ order: old, hidden });
    assert.deepEqual(saved.order.slice(0, 2), ["bitrate", "estBitrate"]);
    assert.equal(saved.hidden.has("bitrate"), hidden.includes("bitrate"));
    assert.equal(saved.hidden.has("estBitrate"), true);
  }
  for (const hidden of [[], ["bitrate"], ["estBitrate"], ["bitrate", "estBitrate"]]) {
    assert.deepEqual(reconcile({ order: keys, hidden }).hidden, new Set(hidden));
  }
});
