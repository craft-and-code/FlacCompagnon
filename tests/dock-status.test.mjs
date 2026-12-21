import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

// The real Tauri window module loads fine in Node; only its calls need Tauri.
const { scanAlert } = await loadSolid('export {scanAlert} from "./src/components/dockStatus.ts";');
const base = { outcome: "done", focused: false, review: 3, bounce: true, badge: true };

test("a background finish bounces once and shows the files to review", () => {
  assert.deepEqual(scanAlert(base), { bounce: true, badge: 3, failed: false });
  assert.deepEqual(scanAlert({ ...base, review: 0 }), { bounce: true, badge: null, failed: false });
});

test("nothing happens in front of the user or after a cancel", () => {
  assert.deepEqual(scanAlert({ ...base, focused: true }), {
    bounce: false,
    badge: null,
    failed: false,
  });
  assert.deepEqual(scanAlert({ ...base, outcome: "cancelled" }), {
    bounce: false,
    badge: null,
    failed: false,
  });
});

test("preferences turn each alert off, and a failure keeps its own red state", () => {
  assert.deepEqual(scanAlert({ ...base, bounce: false, badge: false }), {
    bounce: false,
    badge: null,
    failed: false,
  });
  assert.deepEqual(scanAlert({ ...base, outcome: "failed" }), {
    bounce: true,
    badge: null,
    failed: true,
  });
});
