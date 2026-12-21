import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { estimateSource } = await loadSolid(
  'export {estimateSource} from "./src/inspection/sourceEstimate.ts";',
);
const track = (codec, cutoff, transcoding = true) => ({
  file_name: "x.flac",
  format: "FLAC",
  detections: { transcoding, upscaling: false, upsampling: false, detail: "", summary: "" },
  lattice_codec: codec,
  cutoff_hz: cutoff,
});

test("a flagged MP3 transcode gets the range its cutoff is typical of", () => {
  assert.deepEqual(estimateSource(track("MP3", 16_844)), {
    codec: "MP3",
    range: [112, 160],
    confidence: "medium",
  });
  assert.deepEqual(estimateSource(track("AAC", 17_500)).range, [128, 192]);
});

test("a full-band transcode keeps the codec but drops to low confidence", () => {
  assert.deepEqual(estimateSource(track("MP3", 22_050)), {
    codec: "MP3",
    range: null,
    confidence: "low",
  });
});

test("nothing is estimated without a transcoding finding or a known codec", () => {
  assert.equal(estimateSource(track("MP3", 16_000, false)), null);
  assert.equal(estimateSource(track(undefined, 16_000)), null);
  assert.deepEqual(estimateSource(track("MP3 or AAC", 16_000)), {
    codec: "MP3 or AAC",
    range: null,
    confidence: "low",
  });
});
