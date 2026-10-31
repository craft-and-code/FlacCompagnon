import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
});
for (const key of ["window", "document", "HTMLElement", "Element", "Node"])
  globalThis[key] = dom.window[key];
const { mountEffects, mountFeedback } = await loadSolid(
  'export {mountEffects,mountFeedback} from "./tests/advanced-dsp-fixture.tsx";',
  {},
  "dom",
);
const input = (label) => document.querySelector(`[aria-label="${label}"]`);
test("advanced controls submit partial shared operations and IR inspection retains prepared dimensions", () => {
  const requests = [],
    dispose = mountEffects(document.getElementById("root"), requests);
  try {
    assert.deepEqual(requests, []);
    const cutoff = input("Crossfeed cutoff (Hz)");
    cutoff.value = "900";
    cutoff.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.deepEqual(requests.pop(), {
      action: "effects_patch",
      settings: { crossfeed_config: { cutoff_hz: 900 } },
    });
    const preset = input("Crossfeed preset");
    preset.value = "light";
    preset.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.deepEqual(requests.pop(), { action: "crossfeed_preset", id: "light" });
    assert.equal(input("Direct-path attenuation (dB)").disabled, true);
    assert.match(document.body.textContent, /44100 Hz · 1 ch · 3 frames/);
    assert.match(document.body.textContent, /48000 Hz · 4 frames/);
    assert.equal(document.querySelectorAll('svg[role="img"]').length, 2);
    const remove = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Remove IR from draft",
    );
    remove.click();
    assert.deepEqual(requests.pop(), { action: "effects_patch", settings: { impulse: null } });
  } finally {
    dispose();
  }
});
test("observed feedback keeps silence distinct from zero and identifies the generated stage", () => {
  const dispose = mountFeedback(document.getElementById("root"));
  try {
    assert.match(document.body.textContent, /— \/ — dBFS/);
    assert.match(document.body.textContent, /Generated PCM may lead listening/);
    assert.match(document.body.textContent, /2.0 \/ 3.0 dB/);
    assert.match(document.body.textContent, /Device and DAC queues are not measured/);
  } finally {
    dispose();
  }
});
