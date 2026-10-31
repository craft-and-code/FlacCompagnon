import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
});
for (const key of ["window", "document", "HTMLElement", "Element", "Node"])
  globalThis[key] = dom.window[key];
// An identity screen transform isolates event ownership from native SVG layout.
globalThis.DOMPoint = class {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
  matrixTransform() {
    return this;
  }
};
const { mountPoints } = await loadSolid(
  'export { mountPoints } from "./tests/equalizer-points-fixture.tsx";',
  {},
  "dom",
);
function fixture(axes = {}) {
  const points = [],
    ends = [],
    keys = [];
  const dispose = mountPoints(document.getElementById("root"), points, ends, keys, axes);
  const circle = document.querySelector("circle"),
    svg = document.querySelector("svg");
  const capture = new Set();
  svg.getScreenCTM = () => ({ inverse: () => ({}) });
  circle.setPointerCapture = (id) => capture.add(id);
  circle.hasPointerCapture = (id) => capture.has(id);
  circle.releasePointerCapture = (id) => capture.delete(id);
  const event = (type, id = 7, x = 770, y = 100) => {
    const e = new dom.window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    Object.defineProperty(e, "pointerId", { value: id });
    circle.dispatchEvent(e);
  };
  return { points, ends, keys, dispose, event, circle };
}
for (const type of ["pointercancel", "lostpointercapture"]) {
  test(`a different pointer's ${type} does not end the current gesture`, () => {
    const f = fixture();
    try {
      f.event("pointerdown");
      f.event(type, 8);
      assert.deepEqual(f.ends, []);
      f.event("pointermove", 7, 770, 80);
      f.event("pointerup", 7, 770, 80);
      assert.ok(f.points.length > 0);
      assert.deepEqual(f.points.at(-1)[1].position, { y: 0.3125 });
      assert.deepEqual(f.ends, [[1, false]]);
    } finally {
      f.dispose();
    }
  });
  test(`the owning pointer's ${type} cancels its draft exactly once`, () => {
    const f = fixture();
    try {
      f.event("pointerdown");
      f.event(type);
      f.event("pointerup");
      assert.deepEqual(f.ends, [[1, true]]);
    } finally {
      f.dispose();
    }
  });
}

test("graphic and gainless handles ignore unavailable keyboard axes without native errors", () => {
  for (const axes of [
    { move_x: false, move_y: true, adjust_q: false },
    { move_x: true, move_y: false, adjust_q: true },
  ]) {
    const f = fixture(axes);
    try {
      const key = (name, alt = false) =>
        f.circle.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", { bubbles: true, key: name, altKey: alt }),
        );
      if (!axes.move_x) key("ArrowLeft");
      if (!axes.move_y) key("ArrowUp");
      if (!axes.adjust_q) key("ArrowUp", true);
      assert.deepEqual(f.keys, []);
      key(axes.move_x ? "ArrowLeft" : "ArrowUp");
      assert.equal(f.keys.length, 1);
    } finally {
      f.dispose();
    }
  }
});
