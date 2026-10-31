import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
});
for (const key of ["window", "document", "HTMLElement", "Element", "Node"])
  globalThis[key] = dom.window[key];
const { mountCatalogue } = await loadSolid(
  'export { mountCatalogue } from "./tests/autoeq-catalogue-fixture.tsx";',
  {},
  "dom",
);
const button = (name) =>
  Array.from(document.querySelectorAll("button")).find((el) => el.textContent === name);
test("mounting contacts nothing, search retains variants, and convolution needs explicit download consent", async () => {
  const reads = [],
    downloads = [];
  const dispose = mountCatalogue(document.getElementById("root"), reads, downloads);
  try {
    assert.deepEqual(reads, []);
    assert.deepEqual(downloads, []);
    const query = document.querySelector('input:not([type="checkbox"])');
    query.value = "example";
    query.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    button("Search").click();
    await new Promise(setImmediate);
    assert.deepEqual(reads, [
      { action: "autoeq_search", query: "example", offset: 0, refresh: false },
    ]);
    const select = document.querySelector("select");
    assert.match(select.textContent, /Studio example · Example lab/);
    select.value = "0";
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.equal(button("Download and preview correction").disabled, true);
    const consent = document.querySelector('input[type="checkbox"]');
    consent.checked = true;
    consent.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.equal(button("Download and preview correction").disabled, false);
    button("Download and preview correction").click();
    assert.deepEqual(downloads, [
      {
        action: "autoeq_download",
        id: 0,
        revision: "a".repeat(40),
        channel: 0,
        combine_impulse: true,
      },
    ]);
  } finally {
    dispose();
  }
});
