import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { decodeRate, openingLine, readRate, stepShare } = await loadSolid(
  `export * from "./src/inspection/openingSteps";`,
);

test("reading the file fills the same bar as decoding", () => {
  const reading = { stage: "hashing", done: 250, total: 1000 };
  assert.equal(stepShare(reading), 0.25);
  assert.equal(stepShare({ stage: "decoding", done: 1, total: 4 }), 0.25);
  assert.equal(stepShare({ stage: "measuring" }), null);
  assert.equal(openingLine(reading), "Reading the file · 25%");
  const unknown = { stage: "decoding", done: 50, total: 0 };
  assert.equal(stepShare(unknown), null);
  assert.equal(openingLine(unknown), "Decoding audio…");
});

test("the read speed waits for a second of reading, then gives time left", () => {
  const reading = { stage: "hashing", done: 200, total: 1000 };
  assert.equal(readRate(reading, 0.5).perSecond, null);
  const rate = readRate(reading, 2);
  assert.equal(rate.perSecond, 100);
  assert.equal(rate.remaining, 8);
  assert.equal(readRate({ stage: "measuring" }, 2), null);
});

test("the decode speed counts only the time spent decoding", () => {
  // Half of a 60 s track decoded in 3 s of decoding is ten times real time,
  // however long reading the file took before it.
  const rate = decodeRate({ stage: "decoding", done: 50, total: 100 }, 60, 3);
  assert.equal(rate.speed, 10);
  assert.equal(rate.remaining, 3);
});
