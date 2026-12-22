import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { leftWindow, dragLabel } = await loadSolid(
  'export {leftWindow, dragLabel} from "./src/components/dragOut.ts";',
);

test("a row drag turns into a drag out only at the window's edge", () => {
  assert.equal(leftWindow(400, 300, 800, 600), false);
  assert.equal(leftWindow(1, 1, 800, 600), false);
  for (const [x, y] of [
    [0, 300],
    [-20, 300],
    [799, 300],
    [400, 0],
    [400, 599],
    [400, 900],
  ]) {
    assert.equal(leftWindow(x, y, 800, 600), true, `${x},${y}`);
  }
});

test("the drag image names one file or counts several", () => {
  assert.equal(dragLabel(["/Music/Album/01 Intro.flac"]), "01 Intro.flac");
  assert.equal(dragLabel(["C:\\Music\\02 Song.flac"]), "02 Song.flac");
  assert.equal(dragLabel(["/a.flac", "/b.flac", "/c.flac"]), "3 files");
});
