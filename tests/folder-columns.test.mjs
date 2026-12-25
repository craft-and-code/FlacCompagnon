import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { besideFiles, commonDir, folderName, parentDir, sortFiles, nextSort } = await loadSolid(
  'export { besideFiles, commonDir, folderName, parentDir } from "./src/format"; export { sortFiles, nextSort } from "./src/components/tableSort";',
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

test("Windows drive roots stay absolute and separate network shares have no common folder", () => {
  assert.equal(parentDir("C:\\01.flac"), "C:\\");
  assert.equal(commonDir(["C:\\A\\01.flac", "c:/B/02.flac"]), "C:\\");
  assert.equal(besideFiles(["D:\\01.flac"], "report.json"), "D:\\report.json");
  assert.equal(commonDir(["\\\\server\\A\\01.flac", "\\\\server\\B\\02.flac"]), "");
  assert.equal(commonDir(["\\\\server\\A\\01.flac", "\\\\other\\A\\02.flac"]), "");
  assert.equal(
    commonDir(["\\\\server\\Share\\A\\01.flac", "\\\\server\\Share\\B\\02.flac"]),
    "\\\\server\\Share\\",
  );
  assert.equal(
    parentDir("\\\\?\\UNC\\server\\Share\\01.flac"),
    "\\\\?\\UNC\\server\\Share\\",
  );
  assert.equal(commonDir(["/Music\\Live/01.flac", "/Music\\Live/02.flac"]), "/Music\\Live");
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

test("File cycles through ascending filenames, descending filenames and album folders", () => {
  const paths = [
    "/b/Album/Disc 10/01.flac",
    "/a/Album/10.flac",
    "/b/Album/Disc 2/2.flac",
    "/a/Album/01.flac",
  ];
  const files = paths.map((path) => ({ path, file_name: path.split("/").pop() }));
  const first = nextSort(null, "file");
  assert.deepEqual(sortFiles(files, first).map((f) => f.path), [paths[0], paths[3], paths[2], paths[1]]);
  const second = nextSort(first, "file");
  assert.equal(second.direction, "desc");
  assert.deepEqual(sortFiles(files, second).map((f) => f.path), [paths[1], paths[2], paths[0], paths[3]]);
  const grouped = nextSort(second, "file");
  assert.deepEqual(sortFiles(files, grouped).map((f) => f.path), [paths[3], paths[1], paths[2], paths[0]]);
  assert.deepEqual(nextSort(grouped, "file"), first);
});
