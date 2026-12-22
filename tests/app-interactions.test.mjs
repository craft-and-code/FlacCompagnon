import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";
import { loadSolid } from "./solid-build.mjs";

const { dispatchMenuAction } = await loadSolid(
  'export { dispatchMenuAction } from "./src/components/menuActions";',
);
const { dispatchGlobalShortcut } = await loadTypeScript(
  new URL("../src/components/globalShortcut.ts", import.meta.url),
);

function menuFixture() {
  const calls = [];
  const actions = {
    exportM3u: () => calls.push("simple"),
    exportM3uExtended: () => calls.push("extended"),
    exportCsv: () => calls.push("csv"),
    exportJson: () => calls.push("json"),
    exportPdf: () => calls.push("pdf"),
    openFileSpectrogram: () => calls.push("open file spectrogram"),
    generateSpectrograms: () => calls.push("generate spectrograms"),
    measureAlbumLoudness: () => calls.push("album loudness"),
    addMissingMd5: () => calls.push("add md5"),
    compareSelectedFiles: () => calls.push("compare selected files"),
    reset: () => calls.push("reset"),
    setSpectrogramSize: (size) => calls.push(size),
    setSpectrogramColor: (color) => calls.push(color),
    setSpectrogramSpeed: (speed) => calls.push(`speed ${speed}`),
    setSpectrogramLoad: (load) => calls.push(`load ${load}`),
  };
  return { calls, actions };
}

const nativeActions = [
  "export_m3u",
  "export_m3u_extended",
  "export_csv",
  "export_json",
  "export_pdf",
  "open_file_spectrogram",
  "generate_spectrograms",
  "measure_album_loudness",
  "add_flac_md5",
  "compare",
  "reset",
  "spectrogram_size_small",
  "spectrogram_size_full",
  "spectrogram_color_green",
  "spectrogram_color_blue",
  "spectrogram_color_amber",
  "spectrogram_color_violet",
  "spectrogram_color_blue_amber",
  "spectrogram_color_violet_amber",
  "spectrogram_color_blue_violet_amber",
  "spectrogram_color_legacy_intensity",
];

test("a native Reset cannot clear the listing while the toolbar is unavailable", () => {
  let files = ["existing.flac"];
  const { actions } = menuFixture();
  actions.reset = () => {
    files = [];
  };
  dispatchMenuAction("reset", actions, false);
  assert.deepEqual(files, ["existing.flac"]);
  dispatchMenuAction("reset", actions, true);
  assert.deepEqual(files, []);
});

test("conversion blocks every routed native action until the app becomes available", () => {
  const { calls, actions } = menuFixture();
  for (const action of nativeActions) dispatchMenuAction(action, actions, false);
  assert.deepEqual(calls, []);
  for (const action of nativeActions) dispatchMenuAction(action, actions, true);
  assert.deepEqual(calls, [
    "simple",
    "extended",
    "csv",
    "json",
    "pdf",
    "open file spectrogram",
    "generate spectrograms",
    "album loudness",
    "add md5",
    "compare selected files",
    "reset",
    "half",
    "full",
    "green",
    "blue",
    "amber",
    "violet",
    "blue_amber",
    "violet_amber",
    "blue_violet_amber",
    "legacy_intensity",
  ]);
  dispatchMenuAction("unknown", actions, true);
  assert.equal(calls.length, nativeActions.length);
});

test("inspector quality and preview loading can be chosen from the menu even while busy", () => {
  const { calls, actions } = menuFixture();
  for (const action of [
    "spectrogram_speed_fast",
    "spectrogram_speed_normal",
    "spectrogram_load_click",
    "spectrogram_load_auto",
  ])
    dispatchMenuAction(action, actions, false);
  assert.deepEqual(calls, ["speed fast", "speed normal", "load click", "load auto"]);
});

test("conversion blocks delete, selection and navigation shortcuts even without a modal", () => {
  const handled = [];
  const options = { enabled: false };
  const keys = ["Delete", "Backspace", "ArrowDown", "ArrowUp", "a"];
  for (const key of keys) {
    dispatchGlobalShortcut(
      { key, target: { tagName: "DIV", isContentEditable: false } },
      (event) => handled.push(event.key),
      options,
      () => false,
    );
  }
  assert.deepEqual(handled, []);
  options.enabled = true;
  for (const key of keys) {
    dispatchGlobalShortcut(
      { key, target: { tagName: "DIV", isContentEditable: false } },
      (event) => handled.push(event.key),
      options,
      () => false,
    );
  }
  assert.deepEqual(handled, keys);
});

test("enabling page shortcuts preserves text-field and modal keyboard ownership", () => {
  const handled = [];
  const onKey = (event) => handled.push(event.key);
  for (const target of [
    { tagName: "INPUT" },
    { tagName: "TEXTAREA" },
    { tagName: "DIV", isContentEditable: true },
  ]) {
    dispatchGlobalShortcut({ key: "Backspace", target }, onKey, { enabled: true }, () => false);
  }
  const event = { key: "Delete", target: { tagName: "DIV" } };
  dispatchGlobalShortcut(event, onKey, { enabled: true }, () => true);
  assert.deepEqual(handled, []);
  dispatchGlobalShortcut(event, onKey, { enabled: true, insideModal: true }, () => true);
  assert.deepEqual(handled, ["Delete"]);
  dispatchGlobalShortcut(event, onKey, { enabled: false, insideModal: true }, () => true);
  assert.deepEqual(handled, ["Delete"]);
});
