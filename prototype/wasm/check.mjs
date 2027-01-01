// Exercise the compiled WebAssembly with the same slice interface as the worker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze, initSync } from "./dist/flac.js";

const read = (file) => readFileSync(new URL(file, import.meta.url));
const original = read("../../core/tests/fixtures/native-extra/padded24.flac");
const { memory } = initSync({ module: read("./dist/flac_bg.wasm") });
let input;
globalThis.readSlice = (start, length) => input.subarray(start, start + length);
globalThis.onStage = () => {};
function run(bytes, full = true) {
  input = bytes;
  return JSON.parse(analyze("fixture.flac", input.length, full)).report.files[0];
}

// The independent FLAC fixture contains 16-bit integers shifted left by 8.
const reference = run(original);
assert.equal(reference.real_bit_depth, 16);
assert.equal(reference.detections.upscaling, true);
assert.equal(reference.flac_md5.state, "Match");
const partial = run(original, false);
assert.equal(partial.analyses_run.includes("authenticity"), false);
assert.equal(partial.detections.summary, "Not analyzed");
assert.equal(partial.file_md5, reference.file_md5);
assert.equal(partial.flac_md5.state, "Match");

const altered = Buffer.from(original);
altered[26] ^= 1;
assert.equal(run(altered).flac_md5.state, "Mismatch");
altered.fill(0, 26, 42);
assert.equal(run(altered).flac_md5.state, "NoSignature");
assert.throws(() => run(original.subarray(0, 20)), /metadata/i);
assert.throws(() => run(original.subarray(0, -8)), /decode|incomplete/i);
const unsupported = read("../../core/tests/fixtures/flac-integrity/playback32-mono.flac");
assert.throws(() => run(unsupported), /up to 24 bits/);
// A file that becomes shorter after selection must not produce a partial report.
input = original.subarray(0, -1);
assert.throws(() => analyze("short.flac", original.length, true), /metadata/i);
// Forge only the rate and sample count in STREAMINFO. The prototype
// must reject the declaration before reserving space or reading frames.
for (const count of [0n, (1n << 24n) + 1n]) {
  const invalid = Buffer.from(original);
  const layout = invalid.readBigUInt64BE(18) & (0xffn << 36n);
  invalid.writeBigUInt64BE((44100n << 44n) | layout | count, 18);
  const before = memory.buffer.byteLength;
  assert.throws(() => run(invalid), /codec search memory limit/);
  assert.equal(memory.buffer.byteLength, before);
}
assert.deepEqual(run(original), reference);
console.log("Wasm FLAC checks passed");
