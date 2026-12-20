import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { estimate, fmtFileRate, fmtRemaining, fileLine, logText, scanLines, english, missingChecks, trackWarnings } = await loadSolid(
  `export * from "./src/components/analysisStatusFormat"; export * from "./src/inspection/coverage";`,
);

const status = {
  phase: "analyzing",
  root: "/m",
  found: 10,
  skipped: 0,
  scan_ms: 1_000,
  total: 10,
  total_bytes: 1_000,
  done: 2,
  done_bytes: 100,
  elapsed_ms: 21_000,
  threads: 4,
  active: [],
};

test("the estimate follows bytes read, not files counted, and waits ten seconds", () => {
  const e = estimate(status);
  assert.equal(e.percent, 10);
  assert.equal(e.bytesPerSecond, 5);
  assert.equal(Math.round(e.remainingMs), 180_000);
  assert.equal(estimate({ ...status, elapsed_ms: 9_000 }).remainingMs, null);
  assert.equal(estimate({ ...status, done: 0, done_bytes: 0 }).remainingMs, null);
  assert.equal(estimate({ ...status, phase: "scanning" }).remainingMs, null);
});

test("time left reads the way people say it", () => {
  assert.equal(fmtRemaining(null), "estimating…");
  assert.equal(fmtRemaining(30_000), "less than a minute left");
  assert.equal(fmtRemaining(6.2 * 60_000), "about 6 min left");
  assert.equal(fmtRemaining(80 * 60_000), "about 1 h 20 min left");
});

test("log lines name the file, its format, its duration and its findings", () => {
  const file = {
    file_name: "02 Song.flac",
    format: "FLAC",
    declared_bits: 16,
    sample_rate: 44_100,
    detections: { upscaling: false, upsampling: false, transcoding: true, summary: "Flagged", detail: "" },
    lattice_score: 0.2,
    flac_md5: { state: "Match" },
    clipping: { clipped: false },
  };
  const line = fileLine({ file, elapsed_ms: 1_900 }, {
    reasons: trackWarnings(file, english), missing: missingChecks(file, english),
  });
  assert.equal(line.kind, "warn");
  assert.match(line.text, /^FLAC 16\/44\.1 · 1\.9 s · Possible AAC or MP3 source/);
  const copied = logText([...scanLines(status), line]);
  assert.match(copied, /scan +found 10 audio files in 1\.0 s/);
  assert.match(copied, /warn +02 Song\.flac {2}FLAC/);
});

test("a slow file rate reads per minute instead of 0.0 files/s", () => {
  assert.equal(fmtFileRate(2.5), "2.5 files/s");
  assert.equal(fmtFileRate(2 / 57), "2.1 files/min");
  assert.equal(fmtFileRate(0), "—");
});
