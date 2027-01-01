// Exercise the compiled WebAssembly with the same slice interface as the worker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze, initSync } from "./dist/flac.js";

const read = (file) => readFileSync(new URL(file, import.meta.url));
const original = read("../../core/tests/fixtures/native-extra/padded24.flac");
const { memory } = initSync({ module: read("./dist/flac_bg.wasm") });
let input;
const stages = [];
globalThis.readSlice = (start, length) => input.subarray(start, start + length);
globalThis.onStage = (stage) => stages.push(stage);
function run(bytes, full = true) {
  stages.length = 0;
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
// Exercise the codec search path with a supported sample rate. Zero denotes
// an unknown sample count, so streaming checks must still complete.
function withCount(frames) {
  const bytes = Buffer.from(original);
  const layout = bytes.readBigUInt64BE(18) & (0xffn << 36n);
  bytes.writeBigUInt64BE((44100n << 44n) | layout | frames, 18);
  return bytes;
}
const unknown = run(withCount(0n));
assert.equal(unknown.flac_md5.state, "Match");
assert.equal(unknown.real_bit_depth, 16);
assert.equal(unknown.lattice_score, null);
assert.match(unknown.detections.detail, /no sample count/);
assert.deepEqual(stages, ["probing", "decoding"]);
const noSignature = withCount(2048n);
noSignature.fill(0, 26, 42);
const unsigned = run(noSignature);
assert.equal(unsigned.flac_md5.state, "NoSignature");
assert.match(unsigned.detections.detail, /too short/);
assert.ok(stages.includes("transcoding_search"));
// The frame itself carries 24-bit values even if STREAMINFO claims 16 bits.
const wrongDepth = Buffer.from(noSignature);
const header = wrongDepth.readBigUInt64BE(18);
wrongDepth.writeBigUInt64BE((header & ~(31n << 36n)) | (15n << 36n), 18);
assert.throws(() => run(wrongDepth), /exceeds STREAMINFO bit depth/);
assert.throws(() => run(wrongDepth, false), /exceeds STREAMINFO bit depth/);
assert.throws(() => run(withCount(2047n)), /exceeds STREAMINFO/);
// Both sides of the budget must reject a truncated stream. Even the largest
// admissible declaration must allocate only in proportion to decoded blocks.
const before = memory.buffer.byteLength;
const maxMono24 = (128n << 20n) / 3n;
for (const count of [maxMono24, maxMono24 + 1n, 1n << 35n]) {
  assert.throws(() => run(withCount(count)), /incomplete audio stream/);
  assert.ok(memory.buffer.byteLength - before < 4 * 1024 * 1024);
}
assert.deepEqual(run(original), reference);
console.log("Wasm FLAC checks passed");
