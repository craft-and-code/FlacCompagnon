import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { folderName, parentDir, sortFiles } = await loadSolid(
  'export { folderName, parentDir } from "./src/format"; export { sortFiles } from "./src/components/tableSort";',
);

test("the Folder and Path columns name the folder holding each file", () => {
  assert.equal(parentDir("/Music/Artist/Album (2001)/01 Intro.flac"), "/Music/Artist/Album (2001)");
  assert.equal(folderName("/Music/Artist/Album (2001)/01 Intro.flac"), "Album (2001)");
  assert.equal(parentDir("C:\\Music\\Album\\01.flac"), "C:\\Music\\Album");
  assert.equal(folderName("C:\\Music\\Album\\01.flac"), "Album");
  assert.equal(parentDir("/01.flac"), "/");
  assert.equal(parentDir("01.flac"), "");
  assert.equal(folderName("01.flac"), "");
});

test("sorting by folder groups tracks from the same folder", () => {
  const files = ["/b/Zeta/1.flac", "/a/Alpha/2.flac", "/c/Zeta/3.flac"].map((path) => ({
    path,
    file_name: path.split("/").pop(),
  }));
  const byFolder = sortFiles(files, { column: "folder", direction: "asc" }).map((f) => f.path);
  assert.deepEqual(byFolder, ["/a/Alpha/2.flac", "/b/Zeta/1.flac", "/c/Zeta/3.flac"]);
  const byPath = sortFiles(files, { column: "path", direction: "desc" }).map((f) => f.path);
  assert.deepEqual(byPath, ["/c/Zeta/3.flac", "/b/Zeta/1.flac", "/a/Alpha/2.flac"]);
});
