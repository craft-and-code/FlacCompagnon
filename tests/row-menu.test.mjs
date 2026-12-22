import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
});
for (const key of ["window", "document", "HTMLElement", "Element", "Node"])
  globalThis[key] = dom.window[key];
const { mountRowMenu } = await loadSolid(
  'export {mountRowMenu} from "./tests/row-menu-fixture.tsx";',
  {},
  "dom",
);
const item = (label) =>
  Array.from(document.querySelectorAll('[role="menuitem"]')).find((b) =>
    b.textContent.startsWith(label),
  );

test("a menu item runs its action once and closes the menu", () => {
  const runs = [];
  const menu = mountRowMenu(document.getElementById("root"), runs);
  try {
    assert.match(document.body.textContent, /2 files selected/);
    assert.equal(item("Show in Finder").textContent, "Show in Finder⇧⌘R");
    assert.equal(document.querySelectorAll('[role="separator"]').length, 1);
    item("Show in Finder").click();
    assert.deepEqual(runs, ["reveal"]);
    assert.equal(document.querySelector('[role="menu"]'), null);
  } finally {
    menu.dispose();
  }
});

test("disabled items do nothing, and Escape closes the menu", () => {
  const runs = [];
  const menu = mountRowMenu(document.getElementById("root"), runs);
  try {
    assert.equal(item("Rename").disabled, true);
    item("Rename").click();
    assert.deepEqual(runs, []);
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(document.querySelector('[role="menu"]'), null);
  } finally {
    menu.dispose();
  }
});
