import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

// The real Tauri modules load fine in Node; only their calls need Tauri.
const { scanAlert } = await loadSolid('export {scanAlert} from "./src/components/dockStatus.ts";');
const base = { outcome: "done", focused: false, imported: 8, review: 3, bounce: true, badge: true };
const quiet = { bounce: false, badge: null, failed: false, notification: null };

test("a background finish bounces once and badges the newly imported files", () => {
  assert.deepEqual(scanAlert(base), { ...quiet, bounce: true, badge: 8 });
  assert.deepEqual(scanAlert({ ...base, review: 0 }), { ...quiet, bounce: true, badge: 8 });
  assert.deepEqual(scanAlert({ ...base, imported: 0 }), { ...quiet, bounce: true });
});

test("nothing happens in front of the user or after a cancel", () => {
  assert.deepEqual(scanAlert({ ...base, focused: true, notify: true }), quiet);
  assert.deepEqual(scanAlert({ ...base, outcome: "cancelled", notify: true }), quiet);
});

test("preferences turn each alert off, and a failure keeps its own red state", () => {
  assert.deepEqual(scanAlert({ ...base, bounce: false, badge: false }), quiet);
  assert.deepEqual(scanAlert({ ...base, outcome: "failed" }), {
    ...quiet,
    bounce: true,
    failed: true,
  });
});

test("the optional notification says how many files need review", () => {
  const notify = { ...base, bounce: false, badge: false, notify: true };
  assert.equal(scanAlert(notify).notification, "3 files to review.");
  assert.equal(scanAlert({ ...notify, review: 1 }).notification, "1 file to review.");
  assert.equal(scanAlert({ ...notify, review: 0 }).notification, "No files to review.");
  assert.equal(
    scanAlert({ ...notify, outcome: "failed" }).notification,
    "The analysis stopped with an error.",
  );
});
