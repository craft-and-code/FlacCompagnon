import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { unsignedFlacPaths, signResultMessage } = await loadSolid(
  'export { unsignedFlacPaths, signResultMessage } from "./src/components/useMd5Signing";',
);

const row = (path, state) => ({ path, flac_md5: state ? { state } : null });
const files = [
  row("/a/1.flac", "NoSignature"),
  row("/a/2.flac", "Match"),
  row("/a/3.flac", "Mismatch"),
  row("/a/4.mp3", null),
  row("/a/5.flac", "NoSignature"),
];

test("only FLAC files with no signature are offered, never a mismatched one", () => {
  assert.deepEqual(unsignedFlacPaths(files, []), ["/a/1.flac", "/a/5.flac"]);
});

test("a selection narrows the files to sign", () => {
  assert.deepEqual(unsignedFlacPaths(files, ["/a/5.flac", "/a/3.flac"]), ["/a/5.flac"]);
  assert.deepEqual(unsignedFlacPaths(files, ["/a/2.flac"]), []);
});

test("the result message counts what happened and leads with a failure", () => {
  assert.deepEqual(
    signResultMessage({ signed: ["/a/1.flac"], already_signed: 0, errors: [], cancelled: false }),
    { text: "Added an MD5 signature to 1 file.", error: false },
  );
  const mixed = signResultMessage({
    signed: ["/a/1.flac", "/a/5.flac"],
    already_signed: 1,
    errors: ["x.flac: the audio could not be read completely: eof"],
    cancelled: false,
  });
  assert.equal(mixed.error, true);
  assert.match(mixed.text, /^Added an MD5 signature to 2 files\. 1 already had one\. 1 not signed: x\.flac/);
});
