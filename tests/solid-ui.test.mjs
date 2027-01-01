import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";

const pcmTransport = { mode: "pcm", source_rate: 44100, output_rate: 44100 };
const savedSpectrogramPng = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=",
  "base64",
)).buffer;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: "http://localhost",
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLHeadElement",
  "Element",
  "Node",
  "MouseEvent",
  "KeyboardEvent",
  "Event",
  "InputEvent",
  "localStorage",
])
  globalThis[key] = dom.window[key];
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
globalThis.devicePixelRatio = 1;
globalThis.ResizeObserver = class {
  constructor(resize) { this.resize = resize; }
  observe() {}
  disconnect() {}
};
globalThis.CSS = { escape: (value) => value };
const root = document.getElementById("root");
Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", {
  get() {
    return this.classList.contains("table-wrap") ? 600 : 36;
  },
});
dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
  const zone = this.dataset.dropZone;
  const left = zone === "cover" ? 110 : zone === "convert" ? 220 : 0;
  return {
    x: left,
    y: 0,
    left,
    top: 0,
    right: left + 100,
    bottom: zone ? 100 : 36,
    width: 100,
    height: zone ? 100 : 36,
  };
};
document.elementFromPoint = (x) => {
  if (x >= 330) return document.querySelector('[data-drop-zone="tags"]');
  const zone = x >= 220 ? "convert" : x >= 110 ? "cover" : "list";
  return document.querySelector(`[data-drop-zone="${zone}"]`) ??
    (zone === "list" ? document.querySelector('.table-wrap[data-drop-zone="tags"]') : null);
};
const calls = [],
  listeners = new Map();
let conversionResult, jsonExportError, jsonExportGate, convertImportGates;
let trackTags, tagReadGate, lookupCandidates, lookupRelease, coverExtraction, tagWriteResult;
let dropHandler, files, nextCover, openResult, saveResult, analysisGate, analysisResult, spectrogramResult;
let albumGate, albumResult;
let inspectionRevisions, inspectionCrcs, streamFastPreview, savedInspectionImages, legacyImages, thumbnailRequests;
let inspectionSources;
let cancelGate, reportGate, renameGate, missingFixtures, missingCheckGate, relocationFixtures;
let signingGate;
let notificationPermission, notificationError;
let lastSaveOptions;
let folderDialogs;
const tag = {
  title: "Original title",
  artist: "Example Artist",
  album: "Example Album",
  album_artist: null,
  composer: null,
  year: null,
  track: null,
  track_total: null,
  disc: null,
  disc_total: null,
  genre: null,
  comment: null,
  compilation: false,
  pictures: [],
  extra: [],
};
const native = {
  async invoke(command, args) {
    calls.push([command, args]);
    switch (command) {
      case "plugin:notification|notify":
        if (notificationError) throw notificationError;
        return;
      case "pick_audio_targets": {
        const chosen = await openResult;
        return Array.isArray(chosen) ? chosen : chosen ? [chosen] : [];
      }
      case "open_audio_paths":
        return {
          root: "/fixture",
          files: files.map((file) => ({ ...file, analyses_run: [], flac_md5: null, duration_secs: 0 })),
          has_flac: false,
        };
      case "analyze_paths": {
        await analysisGate;
        if (analysisResult instanceof Error) throw analysisResult;
        const listed = new Set((args.listed ?? []).map((file) => file.path));
        const fresh = files.filter((file) => !listed.has(file.path));
        return (
          analysisResult ?? {
            report: { root: "/fixture", files: fresh, has_flac: fresh.length > 0 },
            skipped: files.length - fresh.length,
            cancelled: false,
            album_updates: {},
          }
        );
      }
      case "measure_album_loudness":
        await albumGate;
        return albumResult ?? { album_updates: {}, measured: 0, errors: [], cancelled: false };
      case "generate_spectrograms":
        return (
          spectrogramResult ?? {
            rendered: args.targets.length,
            total: args.targets.length,
            failed: 0,
            cancelled: false,
            errors: [],
            spectrogram_dirs: [],
          }
        );
      case "add_flac_md5":
        return signingGate;
      case "cancel_task":
        return cancelGate;
      case "load_report":
        await reportGate;
        return { root: "/fixture", files, has_flac: true };
      case "read_tags_batch":
        await tagReadGate;
        return args.paths.map((path) => ({
          path,
          tags: { ...tag, compilation: path.endsWith("-1.flac"), ...trackTags.get(path) },
        }));
      case "lookup_musicbrainz":
        return lookupCandidates;
      case "lookup_musicbrainz_detail":
        return lookupRelease;
      case "write_tags_batch":
        if (typeof tagWriteResult === "function") return tagWriteResult(args.paths);
        return tagWriteResult ?? { total: args.paths.length, written: args.paths.length, failed: 0, errors: [] };
      case "discogs_credential_status":
        return { configured: false };
      case "playback_gain":
        return { volume: 1, muted: false };
      case "missing_paths":
        await missingCheckGate;
        return args.paths.filter((path) => missingFixtures.has(path));
      case "relocate_paths":
        return relocationFixtures;
      case "playback_devices":
      case "list_addable_tags":
        return [];
      case "convert_files":
        return conversionResult ?? {
          total: args.targets.length,
          converted: args.targets.length,
          failed: 0,
          copied: 0,
          output_root: args.outputRoot,
          errors: [],
          tag_warnings: [],
        };
      case "list_convert_sources":
        await Promise.all(args.targets.map((path) => convertImportGates.get(path)));
        return args.targets.map((path) => ({
          path,
          file_name: "Track.flac",
          format: "FLAC",
          duration_secs: 180,
          sample_rate: 44100,
          channels: 2,
          bit_depth: 16,
          size_bytes: 20000000,
        }));
      case "rename_file": {
        await renameGate;
        const path = `/fixture/${args.newStem}.flac`;
        if (path !== args.path && args.listedPaths?.includes(path)) {
          throw new Error("A track with that path is already listed.");
        }
        return { path, file_name: `${args.newStem}.flac` };
      }
      case "save_pdf_report":
        return { path: args.dest, tracks: args.tracks.length, without_charts: [], cancelled: false };
      case "save_report_json":
        await jsonExportGate;
        if (jsonExportError) throw jsonExportError;
        return args.dest;
      case "read_cover_image":
        return nextCover;
      case "extract_cover_art":
        return coverExtraction(args);
      case "play_track":
        return 42;
      case "playback_waveform":
        return { duration_ms: 180000, peaks: [0.2, 0.6, 0.4], bucket_frames: 2646000, sample_rate: 44100 };
      case "inspection_thumbnail": {
        if (!args.legacyFolder && thumbnailRequests.has(args.path)) return thumbnailRequests.get(args.path);
        const name = args.path.split("/").at(-1).replace(/\.[^.]+$/, ".png");
        return (args.legacyFolder ? legacyImages : savedInspectionImages).get(name) ?? new ArrayBuffer(0);
      }
      case "inspection_saved_images": {
        const batch = args.path.split("/").at(-1).replace(/\.[^.]+$/, ".png");
        const images = [
          ...[...savedInspectionImages.keys()].map((name) => ({ folder: "spectrograms", name })),
          ...[...legacyImages.keys()].map((name) => ({ folder: "spectres", name })),
        ].filter(({ name }) => name === batch || name.startsWith(args.prefix + "_"));
        return { images, digest: inspectionRevisions.get(args.path) ?? args.path, batchName: batch };
      }
      case "inspection_saved_image":
        return (args.folder === "spectres" ? legacyImages : savedInspectionImages).get(args.name);
      case "open_inspection": {
        const { fast, policy, expectedCrc32 } = args.options;
        const crc = inspectionCrcs.get(args.path) ??
          (files.find((file) => file.path === args.path)?.file_crc32 ?? "12345678").toLowerCase();
        if (expectedCrc32 && expectedCrc32.toLowerCase() !== crc)
          throw Error("The file has changed since analysis. Analyze it again.");
        const digest = inspectionRevisions.get(args.path) ?? args.path;
        inspectionSources.set(args.id, { path: args.path, digest });
        const savedViews = [...savedInspectionImages.keys()];
        const fastPreview = fast && policy !== "cached" && (policy === "live" || savedViews.length === 0);
        if (fastPreview && streamFastPreview) {
          const height = 2048 / 2 + 1;
          args.preview.onmessage({ sampleRate: 44100, frames: 180 * 44100, width: 1, height });
          args.preview.onmessage(new ArrayBuffer(4 + height * 4));
          args.preview.onmessage({ ready: true });
        }
        return {
          duration: 180, sampleRate: 44100, numberOfChannels: 2,
          streamed: fastPreview, savedViews,
          digest, crc,
          overview: { min: [-1], max: [1], rms: [0.5], mean_square: 0.25 },
          peaks: { peak: 0.9, truePeak: 0.95, time: 12, channel: 1, count: 0, clips: [] },
        };
      }
      case "verify_inspection_source": {
        const source = inspectionSources.get(args.id);
        if (!source || (inspectionRevisions.get(source.path) ?? source.path) !== source.digest)
          throw Error("Invalid or changed inspection source or range");
        return;
      }
      case "close_inspection":
        inspectionSources.delete(args.id);
        return;
      case "inspection_image":
        return savedInspectionImages.get(args.name);
      case "inspection_spectrum":
        return new Float32Array(args.request.fft / 2 + 1).buffer;
      case "inspection_waveform":
        return [{ min: [-1], max: [1], rms: [0.5], mean_square: 0.25 }];
      case "save_inspection":
        return "track_v01.png";
      case "inspection_loudness":
        return [{ time: 12, momentary: -18, shortTerm: -20 }];
      default:
        return undefined;
    }
  },
  async open() {
    folderDialogs++;
    return openResult ?? null;
  },
  async save(options) {
    lastSaveOptions = options;
    if (saveResult instanceof Error) throw saveResult;
    return saveResult ?? null;
  },
  async listen(name, callback) {
    const set = listeners.get(name) ?? new Set();
    set.add(callback);
    listeners.set(name, set);
    return () => set.delete(callback);
  },
  async drop(callback) {
    dropHandler = callback;
    return () => {
      if (dropHandler === callback) dropHandler = undefined;
    };
  },
};
globalThis.__flacSolidNative = native;
const actual = await loadSolid(
  'export * from "./tests/solid-ui-fixture";',
  {
    plugins: [
      {
        name: "controlled-native",
        setup(builder) {
          builder.onResolve({ filter: /^@tauri-apps\// }, (args) => ({
            path: args.path,
            namespace: "native",
          }));
          builder.onLoad({ filter: /.*/, namespace: "native" }, ({ path }) => ({
            loader: "js",
            contents: path.endsWith("/core")
              ? "export const invoke = (...args) => globalThis.__flacSolidNative.invoke(...args); export class Channel { constructor(onmessage) { this.onmessage = onmessage; } }"
              : path.endsWith("/event")
                ? "export const listen = (...args) => globalThis.__flacSolidNative.listen(...args); export async function emit() {}"
                : path.endsWith("/webview")
                  ? "export const getCurrentWebview = () => ({onDragDropEvent: callback => globalThis.__flacSolidNative.drop(callback)});"
                  : path.endsWith("/window")
                    ? "export const getCurrentWindow = () => ({show: async () => {}, setFocus: async () => {}, requestUserAttention: async () => {}}); export const UserAttentionType = {Critical: 1, Informational: 2};"
                    : path.endsWith("/plugin-notification")
                      ? "export const isPermissionGranted = async () => false; export const requestPermission = () => globalThis.__flacNotificationPermission();"
                      : "export const open = (...args) => globalThis.__flacSolidNative.open(...args); export const save = (...args) => globalThis.__flacSolidNative.save(...args);",
          }));
        },
      },
    ],
  },
  "dom",
);
const tick = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
function click(element, modifiers = {}) {
  assert.ok(element, "control exists");
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, ...modifiers }));
}
function tagModeSwitch() {
  return root.querySelector('input[role="switch"][aria-label="Edit tags"]');
}
function enableTagEditing() {
  const toggle = tagModeSwitch();
  assert.ok(toggle);
  if (!toggle.checked) click(toggle);
  assert.equal(toggle.checked, true);
}
function input(element, value) {
  element.value = value;
  element.dispatchEvent(new InputEvent("input", { bubbles: true }));
}
function button(text) {
  return [...root.querySelectorAll("button")].find(
    (element) => element.textContent.trim() === text || element.getAttribute("aria-label") === text,
  );
}
function menu(payload) {
  for (const listener of listeners.get("menu://action") ?? []) listener({ payload });
}
async function appFixture({ fileCount = 3, playbackOutput, spectrogramColor, previousTagMode } = {}) {
  calls.length = 0;
  openResult = null;
  folderDialogs = 0;
  conversionResult = null;
  convertImportGates = new Map();
  jsonExportError = null;
  jsonExportGate = undefined;
  saveResult = null;
  lastSaveOptions = undefined;
  analysisGate = undefined;
  cancelGate = undefined;
  reportGate = undefined;
  renameGate = undefined;
  missingFixtures = new Set();
  missingCheckGate = undefined;
  relocationFixtures = [];
  analysisResult = undefined;
  albumGate = undefined;
  albumResult = undefined;
  inspectionRevisions = new Map();
  inspectionCrcs = new Map();
  inspectionSources = new Map();
  savedInspectionImages = new Map();
  legacyImages = new Map();
  thumbnailRequests = new Map();
  streamFastPreview = false;
  spectrogramResult = undefined;
  signingGate = undefined;
  notificationPermission = "denied";
  notificationError = undefined;
  files = actual.fixtureFiles(fileCount);
  trackTags = new Map();
  tagReadGate = undefined;
  lookupCandidates = [];
  lookupRelease = null;
  coverExtraction = undefined;
  tagWriteResult = undefined;
  localStorage.clear();
  localStorage.setItem("theme", "light");
  if (previousTagMode) localStorage.setItem("tagPanelMode", previousTagMode);
  if (spectrogramColor) localStorage.setItem("spectrogramColor", spectrogramColor);
  if (playbackOutput) localStorage.setItem("playbackOutput", JSON.stringify(playbackOutput));
  const dispose = actual.mountApp(root);
  await tick();
  return dispose;
}
globalThis.__flacNotificationPermission = async () => notificationPermission;
async function drop(paths, x = 30) {
  assert.ok(dropHandler, "native drop listener is installed");
  dropHandler({ payload: { type: "drop", position: { x, y: 30 }, paths } });
  await tick();
}

test("compare uses only selected tracks visible in table order", async () => {
  const dispose = await appFixture();
  try {
    files = files.map((file, index) =>
      index < 2 ? { ...file, detections: { ...file.detections, lossy: true } } : file,
    );
    await drop(["/fixture"]);
    const rows = () => [...root.querySelectorAll("tr[data-path] .fname")];
    click(rows()[0]);
    click(rows()[2], { ctrlKey: true });
    click(button("Filter lossy tracks"));

    menu("compare");
    assert.equal(root.querySelector(".compare-actions"), null);
    click(root.querySelector(".compare-inner .cover-modal-close"));
    click(rows()[1], { ctrlKey: true });
    menu("compare");
    assert.deepEqual(
      [...root.querySelectorAll(".compare-file strong")].map((name) => name.textContent),
      [files[0].file_name, files[1].file_name],
    );
  } finally {
    dispose();
  }
});

test("an audio comparison cannot reopen its closed dialog", async () => {
  const dispose = await appFixture();
  const invoke = native.invoke;
  let finish;
  native.invoke = (command, args) =>
    command === "compare_audio"
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : invoke.call(native, command, args);
  try {
    await drop(["/music"]);
    const rows = root.querySelectorAll("tr[data-path] .fname");
    click(rows[0]);
    click(rows[1], { ctrlKey: true });
    menu("compare");
    click(button("Compare audio"));
    assert.equal(typeof finish, "function");
    click(root.querySelector(".compare-inner .cover-modal-close"));
    assert.equal(root.querySelector(".compare-inner"), null);
    finish({ identical: true, offset_frames: 0, compared: 1000, sample_rate: 44100 });
    await tick();
    assert.equal(root.querySelector(".compare-inner"), null);
  } finally {
    native.invoke = invoke;
    dispose();
  }
});

async function inspectionFixture(options) {
  const dispose = await appFixture(options);
  const canvas = dom.window.HTMLCanvasElement.prototype;
  const old = canvas.getContext;
  const css = globalThis.getComputedStyle;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  canvas.getContext = () => ({
    scale() {}, fillRect() {}, drawImage() {}, putImageData() {},
    fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, setLineDash() {},
    stroke() {}, closePath() {}, fill() {}, save() {}, restore() {}, rect() {}, clip() {},
    measureText: (text) => ({ width: text.length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    getImageData: (_, __, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
  });
  return () => {
    dispose();
    canvas.getContext = old;
    globalThis.getComputedStyle = css;
  };
}

test("the advanced opening card fits its steps and the report stays scrollable during the plot", async (t) => {
  const dispose = await inspectionFixture();
  const styles = document.createElement("style");
  styles.textContent = (await Promise.all(["TrackInspector", "OpeningStatus"].map((name) =>
    readFile(new URL(`../src/inspection/${name}.css`, import.meta.url), "utf8"),
  ))).join("\n");
  document.head.appendChild(styles);
  t.after(() => styles.remove());
  const invoke = native.invoke.bind(native);
  let finishOpening;
  const gate = new Promise((resolve) => (finishOpening = resolve));
  let openingRequest;
  t.mock.method(native, "invoke", async (command, args) => {
    if (command === "open_inspection") {
      openingRequest = args;
      await gate;
      return { ...(await invoke(command, args)), streamed: true };
    }
    return invoke(command, args);
  });
  const status = () => root.querySelector(".track-inspector .opening-status");
  const progress = () => status().querySelector('[role="progressbar"]');
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    assert.ok(openingRequest);
    const send = openingRequest.preview.onmessage;
    send({ stage: "hashing", done: 123, total: 123456 });
    await new Promise((resolve) => setTimeout(resolve, 260));
    assert.equal(progress().getAttribute("aria-label"), "Reading the file");
    const body = status().closest(".track-body");
    const slot = status().parentElement;
    assert.equal(getComputedStyle(body).overflow, "auto");
    assert.equal(getComputedStyle(slot).flexShrink, "0");
    assert.equal(getComputedStyle(slot).minBlockSize, "100%");
    assert.equal(getComputedStyle(status()).alignSelf, "start");
    assert.equal(getComputedStyle(status().querySelector(".opening-status-head")).flexWrap, "wrap");
    body.scrollTop = 218;
    send({ stage: "counting" });
    await tick();
    assert.equal(progress().getAttribute("aria-label"), "Counting audio samples");
    assert.equal(progress().hasAttribute("aria-valuenow"), false);
    assert.match(status().querySelector('[aria-current="step"]').textContent, /Count audio samples/);
    send({ stage: "decoding", done: 25, total: 100 });
    await new Promise((resolve) => setTimeout(resolve, 600));

    assert.equal(status().querySelector('[role="status"]').textContent, "Decoding audio");
    assert.equal(progress().getAttribute("aria-valuenow"), "25");
    assert.match(status().textContent, /0:45 \/ 3:00 · About \d+ s left/);
    const details = status().querySelector(".opening-status-details");
    assert.equal(details.hidden, false);
    assert.equal(status().querySelector("button"), null);
    assert.match(details.textContent, /Read and fingerprint the file/);
    assert.match(details.querySelector('[aria-current="step"]').textContent, /real time/);

    openingRequest.preview.onmessage({ stage: "measuring" });
    await tick();
    assert.equal(progress().getAttribute("aria-label"), "Measuring peaks and clipping");
    assert.equal(progress().hasAttribute("aria-valuenow"), false);
    assert.equal(status().querySelector(".opening-status-timing"), null);

    send({ sampleRate: 44100, frames: 180 * 44100, width: 4, height: 2049 });
    send(new ArrayBuffer(4 + 2049 * 4));
    await tick();
    assert.ok(slot.querySelector(".stream-plot canvas"));
    assert.equal(body.scrollTop, 218);
    body.scrollTop = 345;
    const rest = new ArrayBuffer(4 + 3 * 2049 * 4);
    new DataView(rest).setUint32(0, 1, true);
    send(rest);
    send({ ready: true });
    finishOpening();
    await tick();
    assert.equal(status(), null);
    assert.equal(root.querySelector(".track-inspector .track-body"), body);
    assert.equal(body.scrollTop, 345);
    assert.ok(body.querySelector(".inspect-plot"));
  } finally {
    finishOpening();
    dispose();
    await tick();
  }
});

test("Normal keeps the live preview when expanding and never computes the same spectrum twice", async (t) => {
  const dispose = await inspectionFixture();
  const invoke = native.invoke.bind(native);
  let finish, request;
  const gate = new Promise((resolve) => (finish = resolve));
  t.mock.method(native, "invoke", async (cmd, args) => {
    if (cmd !== "open_inspection") return invoke(cmd, args);
    request = args;
    const info = await invoke(cmd, args);
    await gate;
    return { ...info, streamed: true };
  });
  try {
    await drop(["/fixture"]);
    await new Promise((resolve) => setTimeout(resolve, 210));
    assert.equal(request.options.fast, false);
    assert.equal(request.options.policy, "auto");
    const send = request.preview.onmessage;
    send({ sampleRate: 44100, frames: 180 * 44100, width: 4, height: 2049 });
    send(new ArrayBuffer(4 + 2049 * 4));
    await tick();
    assert.match(root.querySelector(".track-preview-caption").textContent, /25%/);
    click(button("Full analysis"));
    await tick();
    assert.match(root.querySelector(".track-inspector .track-preview-caption").textContent, /25%/);
    assert.ok(!button("Save view") || button("Save view").disabled);
    const next = new ArrayBuffer(4 + 2049 * 4);
    new DataView(next).setUint32(0, 1, true);
    send(next);
    await tick();
    assert.match(root.querySelector(".track-inspector .track-preview-caption").textContent, /50%/);
    const rest = new ArrayBuffer(4 + 2 * 2049 * 4);
    new DataView(rest).setUint32(0, 2, true);
    send(rest);
    send({ ready: true });
    finish();
    await tick();
    assert.equal(button("Save view").disabled, false);
    assert.equal(calls.filter(([cmd]) => cmd === "inspection_spectrum").length, 0);
  } finally {
    finish();
    dispose();
    await tick();
  }
});

test("full screen follows the live transform and saving waits for acceptance", async (t) => {
  const dispose = await inspectionFixture();
  const invoke = native.invoke.bind(native);
  let finish, request;
  const gate = new Promise((resolve) => (finish = resolve));
  t.mock.method(native, "invoke", async (cmd, args) => {
    if (cmd !== "inspection_spectrum") return invoke(cmd, args);
    request = args;
    return gate;
  });
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    const send = request.preview.onmessage;
    send({ sampleRate: 44100, frames: 180 * 44100, width: 4, height: 2049 });
    send(new ArrayBuffer(4 + 2049 * 4));
    await tick();
    assert.equal(button("Save view").disabled, true);
    click(button("Full screen (F)"));
    const header = document.querySelector(".raw-spectrogram header");
    assert.match(header.textContent, /25%/);
    const rest = new ArrayBuffer(4 + 3 * 2049 * 4);
    new DataView(rest).setUint32(0, 1, true);
    send(rest);
    assert.match(header.textContent, /100%/);
    assert.equal(button("Save view").disabled, true);
    finish(new ArrayBuffer(0));
    send({ ready: true });
    await tick();
    assert.doesNotMatch(header.textContent, /100%/);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "f" }));
    assert.equal(button("Save view").disabled, false);
    assert.equal(calls.filter(([cmd]) => cmd === "open_inspection").length, 1);
  } finally {
    finish();
    dispose();
    await tick();
  }
});

test("the loading label has no collapsed spinner before a deferred panel appears", async () => {
  const dispose = actual.mountDeferredPanel(root);
  try {
    const status = root.querySelector('[role="status"]');
    assert.equal(status.textContent.trim(), "Loading…");
    assert.equal(status.querySelector(".spinner"), null);
    await tick();
    assert.equal(root.textContent, "Ready");
  } finally {
    dispose();
  }
});

test("dropping an album shows findings and a spectrum before any selection", async () => {
  const dispose = await inspectionFixture();
  const sent = (command) => calls.filter(([name]) => name === command).map(([, args]) => args);
  try {
    files[0].clipping.clip_events = 3;
    files[0].clipping.clipped = true;
    files[0].sample_rate = 96_000;
    files[0].ext_mismatch = true;
    files[0].discontinuities = { clicks: { count: 1, events: [] }, dropouts: { count: 0, events: [] } };
    files[1].lattice_score = 0.001;
    await drop(["/fixture"]);
    const preview = () => root.querySelector(".track-preview");
    assert.ok(preview(), "the table needs a visible track preview on drop");
    assert.match(preview().textContent, /Track 0.flac/);
    assert.match(preview().textContent, /File extension mismatch/);
    const summary = preview().querySelector(".inspect-analysis > div");
    assert.deepEqual([...summary.children].map((element) => element.tagName), ["H3", "P"]);
    assert.match(summary.querySelector("p").title, /Clipping[\s\S]*96 kHz/);
    assert.equal(button("Full analysis").disabled, false);
    assert.equal(button("Inspect track"), undefined);
    assert.equal(root.querySelector(".tag-panel"), null);
    assert.equal(root.querySelector(".track-inspector"), null);
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.ok(preview().querySelector("canvas"));
    assert.deepEqual(sent("open_inspection").map(a => a.path), [files[0].path]);
    assert.equal(sent("inspection_spectrum").length, 1);
    assert.equal(sent("play_track").length, 0);
    assert.equal(sent("save_inspection").length, 0);
    click(button("Full analysis"));
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.ok(root.querySelector(".track-inspector"));
    const report = root.querySelector(".track-inspector .inspect-report");
    assert.equal(report.open, false);
    const line = root.querySelector(".inspect-analysis-line");
    const statuses = [...line.querySelectorAll(".inspect-analysis-status")];
    const coverage = statuses.find((status) => status.textContent.includes("unsupported rate"));
    assert.match(coverage.title, /This file is 96 kHz/);
    assert.equal(line.querySelector("button"), null);
    for (const label of ["Clipping", "Possible click", "File extension mismatch", "unsupported rate"]) {
      const status = statuses.find((element) => element.textContent.includes(label));
      click(status);
      assert.equal(report.open, false, `${label} is informational`);
    }
    assert.match(report.textContent, /This file is 96 kHz/);
    report.querySelector("summary").click();
    assert.equal(report.open, true);
    assert.match(report.textContent, /Clipping/);
    assert.equal(sent("open_inspection").length, 1, "expanding reuses the decoded audio");
    assert.deepEqual(
      sent("verify_inspection_source").map(({ id }) => id),
      [sent("open_inspection")[0].id, sent("open_inspection")[0].id],
      "both the inspector opening and the cached plot verify the same session",
    );
    assert.equal(sent("inspection_spectrum").length, 1, "expanding reuses the spectrum");
    click(button("Back to table"));
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    assert.match(preview().textContent, /Track 1.flac/);
    assert.match(preview().textContent, /No findings to review/);
    input(root.querySelector(".topbar-search input"), "Track 2");
    assert.match(preview().textContent, /Track 2.flac/);
    input(root.querySelector(".topbar-search input"), "zzzzzz");
    assert.equal(preview(), null);
  } finally {
    dispose();
  }
});

test("expanding a preview after the file was replaced hides the stale signal and keeps the report", async (t) => {
  await checkReplacedPreview(t, false);
});

test("closing the inspector before a failed check still clears the table preview", async (t) => {
  await checkReplacedPreview(t, true);
});

async function checkReplacedPreview(t, closeBeforeCheck) {
  const dispose = await inspectionFixture();
  const invoke = native.invoke.bind(native);
  const { promise: check, resolve } = Promise.withResolvers();
  let verifyingId;
  t.mock.method(native, "invoke", async (command, args) => {
    if (command === "verify_inspection_source") {
      verifyingId = args.id;
      await check;
    }
    return invoke(command, args);
  });
  const inspector = () => root.querySelector(".track-inspector");
  try {
    menu("spectrogram_load_click");
    await drop(["/fixture"]);
    click(button("Load spectrogram"));
    await tick();
    assert.ok(root.querySelector(".track-preview canvas"));
    const [{ id }] = calls.filter(([name]) => name === "open_inspection").map(([, args]) => args);

    inspectionRevisions.set(files[0].path, "replaced-audio");
    click(button("Full analysis"));
    await tick();
    assert.equal(verifyingId, id);
    assert.equal(inspector().querySelector("canvas"), null, "wait for native verification");
    assert.equal(button("Save view"), undefined);

    if (closeBeforeCheck) click(button("Back to table"));
    resolve();
    await tick();
    if (!closeBeforeCheck) {
      assert.match(inspector().textContent, /The audio file has changed or is unavailable/);
      assert.ok(inspector().querySelector(".inspect-report"));
      assert.equal(inspector().querySelector(".reader-audio"), null);
      click(button("Back to table"));
    }
    assert.equal(calls.filter(([name]) => name === "open_inspection").length, 1);
    assert.ok(calls.some(([name, args]) => name === "close_inspection" && args.id === id));

    assert.equal(root.querySelector(".track-preview canvas"), null);
    assert.match(root.querySelector(".track-preview").textContent, /Analyze the file again/);
  } finally {
    resolve();
    menu("spectrogram_load_auto");
    dispose();
    await tick();
  }
}

test("clicking the spectrogram keeps the preview and measurements behind the inspector", async () => {
  const dispose = await inspectionFixture();
  const preview = () => root.querySelector(".track-preview");
  try {
    menu("spectrogram_load_click");
    await drop(["/fixture"]);
    click(button("Load spectrogram"));
    await tick();
    const canvas = preview().querySelector("canvas");
    const metrics = preview().querySelector(".inspect-metrics");
    assert.ok(canvas && metrics);
    click(canvas);
    assert.equal(preview().querySelector("canvas"), canvas);
    await tick();
    assert.ok(root.querySelector(".track-inspector"));
    assert.equal(preview().querySelector(".inspect-metrics"), metrics);
    assert.equal(preview().inert, true);
    click(button("Settings"));
    assert.equal(inspectorPalette().value, "blue");
    click(button("Back to table"));
    assert.equal(preview().querySelector("canvas"), canvas);
    assert.equal(preview().inert, false);
    assert.equal(calls.filter(([cmd]) => cmd === "inspection_spectrum").length, 1);
  } finally {
    menu("spectrogram_load_auto");
    dispose();
  }
});

test("Normal and Fast previews draw with the preferred spectrogram colours", async (t) => {
  const dispose = await inspectionFixture({ spectrogramColor: "amber" });
  const gradients = [];
  const ramp = (color) => actual.paletteGradient(color).match(/#[a-f0-9]+/gi);
  t.mock.method(ResizeObserver.prototype, "observe", function (element) {
    if (!element.matches(".track-preview canvas")) return;
    Object.defineProperty(element, "clientWidth", { value: 320 });
    this.resize();
  });
  dom.window.HTMLCanvasElement.prototype.getContext = () => ({
    scale() {}, fillRect() {}, drawImage() {}, putImageData() {},
    createLinearGradient() {
      const stops = [];
      gradients.push(stops);
      return { addColorStop: (_, color) => stops.push(color) };
    },
    getImageData: () => ({ data: new Uint8ClampedArray(256 * 4) }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  });
  try {
    files[0].cutoff_hz = files[1].cutoff_hz = null;
    menu("spectrogram_load_click");
    await drop(["/fixture"]);
    click(button("Load spectrogram"));
    await tick();
    assert.deepEqual(gradients.at(-1), ramp("amber"), "restored preference");
    menu("preferences");
    click(root.querySelector("#preferences-panel-tab-spectrograms"));
    click(button("Preview and PNG colours"));
    await tick();
    click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === "Blue"));
    click(root.querySelector(".preferences-inner .cover-modal-close"));
    assert.deepEqual(gradients.at(-1), ramp("blue"), "the open preview updates immediately");
    assert.equal(localStorage.getItem("spectrogramColor"), "blue");
    assert.equal(calls.filter(([cmd]) => cmd === "open_inspection").length, 1);
    assert.equal(calls.filter(([cmd]) => cmd === "inspection_spectrum").length, 1);

    menu("spectrogram_speed_fast");
    streamFastPreview = true;
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    gradients.length = 0;
    click(button("Load spectrogram"));
    await tick();
    assert.ok(gradients.length >= 2, "streaming and completed Fast previews");
    for (const stops of gradients) assert.deepEqual(stops, ramp("blue"));
  } finally {
    menu("spectrogram_speed_normal");
    menu("spectrogram_load_auto");
    dispose();
  }
});

const inspectorPalette = () => root.querySelector('.inspect-settings select:has(option[value="mono"])');

test("the live inspector follows colour changes until a local palette is chosen", async () => {
  const dispose = await inspectionFixture();
  try {
    menu("spectrogram_color_blue");
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Settings"));
    assert.equal(inspectorPalette().value, "blue");
    input(root.querySelector('.inspect-settings input[type="range"]'), "-95");
    click(button("Full screen (F)"));
    const scale = document.querySelector(".raw-spectrogram-scale");
    const blue = scale.style.background;
    const levelTicks = document.querySelector(".raw-spectrogram-db");
    const initialTicks = levelTicks.textContent;
    input(root.querySelector('.inspect-settings input[type="range"]'), "-60");
    assert.notEqual(levelTicks.textContent, initialTicks, "the full-screen dB axis follows the display limits");
    menu("spectrogram_color_violet");
    assert.equal(inspectorPalette().value, "violet");
    assert.notEqual(scale.style.background, blue, "the full-screen legend follows the plot");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "f" }));
    assert.equal(root.querySelector('.inspect-settings input[type="range"]').value, "-60");
    inspectorPalette().value = "mono";
    inspectorPalette().dispatchEvent(new Event("change", { bubbles: true }));
    menu("spectrogram_color_amber");
    assert.equal(inspectorPalette().value, "mono");
    click(button("Back to table"));
    click(button("Full analysis"));
    await tick();
    click(button("Settings"));
    assert.equal(inspectorPalette().value, "mono", "the draft keeps its palette");
    assert.equal(calls.filter(([cmd]) => cmd === "open_inspection").length, 1);
    assert.equal(calls.filter(([cmd]) => cmd === "inspection_spectrum").length, 1);
  } finally {
    dispose();
  }
});

test("a saved editable PNG stays in the gallery and leaves the live palette unchanged", async () => {
  const dispose = await inspectionFixture({ spectrogramColor: "blue" });
  try {
    const view = actual.initialView({ duration: 180, sampleRate: 44100 });
    view.options.palette = "violet_amber";
    const png = await actual.embed(new Blob([savedSpectrogramPng]), files[0].path, view);
    savedInspectionImages.set("track-0_spectrum_v01.png", await png.arrayBuffer());
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    assert.ok(root.querySelector(".reader-audio canvas"));
    assert.equal(root.querySelector(".reader-preview"), null);
    assert.ok(button("Saved images (1)"));
    assert.equal(button("Inspect the signal"), undefined);
    click(button("Settings"));
    assert.equal(inspectorPalette().value, "blue");
  } finally {
    dispose();
  }
});

test("the native menu sets preview loading and the quality of the next decode", async () => {
  const dispose = await inspectionFixture();
  const opened = () => calls.filter(([name]) => name === "open_inspection").map(([, args]) => args.options);
  try {
    menu("spectrogram_load_click");
    await drop(["/fixture"]);
    assert.ok(button("Load spectrogram"));
    assert.match(root.querySelector(".track-preview-wait").textContent, /Inspector Quality/);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(opened(), []);

    streamFastPreview = true;
    menu("spectrogram_speed_fast");
    click(button("Full analysis"));
    await tick();
    assert.deepEqual(opened().map(({ fast }) => fast), [true]);
    const inspector = root.querySelector(".track-inspector");
    assert.ok(inspector);
    assert.ok(button("Spectrogram") && button("Waveform") && button("Settings"));
    assert.equal(inspector.querySelector('[aria-label="Quality"], [aria-label="Load"]'), null);

    menu("spectrogram_speed_normal");
    assert.equal(opened().length, 1, "an open spectrogram keeps its chosen quality");
    click(button("Back to table"));
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    assert.ok(button("Load spectrogram"));
    menu("spectrogram_load_auto");
    await new Promise((resolve) => setTimeout(resolve, 230));
    assert.deepEqual(opened().map(({ fast }) => fast), [true, false]);
  } finally {
    menu("spectrogram_speed_normal");
    menu("spectrogram_load_auto");
    dispose();
    await tick();
  }
});

test("revisiting a track skips the opening transform even if its spectrum was computed after opening", async () => {
  const dispose = await inspectionFixture();
  const count = () => calls.filter(([name]) => name === "inspection_spectrum").length;
  const policy = () => calls.findLast(([name]) => name === "open_inspection")[1].options.policy;
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    assert.equal(count(), 1);
    click(button("Inspect next track"));
    await tick();
    assert.equal(count(), 2);

    click(button("Inspect previous track"));
    await tick();
    assert.equal(policy(), "cached", "the native opener skips its own transform");
    assert.equal(button("Save view").disabled, false, "the spectrum is ready to use");
    assert.equal(count(), 2, "returning to the first track reuses its transform");

    click(button("Inspect next track"));
    await tick();
    inspectionRevisions.set(files[0].path, "replaced-audio");
    click(button("Inspect previous track"));
    await tick();
    assert.equal(count(), 3, "the same path with changed bytes needs a new transform");
  } finally {
    dispose();
    await tick();
  }
});

test("revisiting a Fast preview skips streaming unless the verified file changed", async () => {
  const dispose = await inspectionFixture();
  const opened = () => calls.filter(([name]) => name === "open_inspection").map(([, args]) => args.options);
  try {
    streamFastPreview = true;
    menu("spectrogram_speed_fast");
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Inspect next track"));
    await tick();
    click(button("Inspect previous track"));
    await tick();
    assert.deepEqual(opened().map(({ policy }) => policy), ["live", "live", "cached"]);
    assert.equal(button("Save view").disabled, false, "the spectrum is ready to use");

    click(button("Inspect next track"));
    await tick();
    inspectionRevisions.set(files[0].path, "replaced-audio");
    click(button("Inspect previous track"));
    await tick();
    assert.deepEqual(opened().map(({ policy }) => policy), ["live", "live", "cached", "cached", "cached"]);
    const transforms = calls.filter(([name]) => name === "inspection_spectrum");
    assert.equal(transforms.length, 1, "only changed audio requires a fresh transform");
    assert.equal(transforms[0][1].fast, true);
  } finally {
    menu("spectrogram_speed_normal");
    dispose();
    await tick();
  }
});

test("byte-identical tracks both keep their Fast opening cache entry", async () => {
  const dispose = await inspectionFixture();
  const policies = () => calls
    .filter(([name]) => name === "open_inspection")
    .map(([, args]) => args.options.policy);
  try {
    inspectionRevisions.set(files[1].path, files[0].path);
    streamFastPreview = true;
    menu("spectrogram_speed_fast");
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    for (const step of ["Inspect next track", "Inspect previous track", "Inspect next track"]) {
      click(button(step));
      await tick();
      assert.equal(button("Save view").disabled, false);
    }
    assert.deepEqual(policies(), ["live", "live", "cached", "cached"]);
  } finally {
    menu("spectrogram_speed_normal");
    dispose();
    await tick();
  }
});

test("a report checksum is sent before the inspector requests a live trace", async () => {
  const dispose = await inspectionFixture();
  try {
    files[0].file_crc32 = "ABCDEF01";
    inspectionCrcs.set(files[0].path, "12345678");
    streamFastPreview = true;
    menu("spectrogram_speed_fast");
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    const request = calls.find(([name]) => name === "open_inspection")[1].options;
    assert.equal(request.expectedCrc32, "ABCDEF01");
    assert.match(root.querySelector(".track-inspector").textContent, /The file has changed since analysis/);
    assert.equal(root.querySelector(".track-inspector canvas"), null);
    assert.equal(root.querySelector(".track-inspector .track-opening"), null);
  } finally {
    menu("spectrogram_speed_normal");
    dispose();
    await tick();
  }
});

function mockImageDialog(t) {
  const proto = dom.window.HTMLDialogElement.prototype;
  // jsdom delegates top-layer behavior to real browsers.
  if (!proto.showModal) {
    proto.showModal = function () { this.setAttribute("open", ""); };
    t.after(() => delete proto.showModal);
  }
  if (!proto.close) {
    proto.close = function () {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
    t.after(() => delete proto.close);
  }
}

test("a batch PNG stays in the table while full analysis opens the live signal", async (t) => {
  mockImageDialog(t);
  const dispose = await inspectionFixture();
  const transforms = () => calls.filter(([name]) => name === "inspection_spectrum").length;
  const opened = () => calls.filter(([name]) => name === "open_inspection").length;
  try {
    streamFastPreview = true;
    files[0].path = "/fixture/Track 0.flac";
    savedInspectionImages.set("Track 0.png", savedSpectrogramPng);
    menu("spectrogram_speed_fast");
    await drop(["/fixture"]);
    await new Promise((resolve) => setTimeout(resolve, 210));
    const thumbnail = root.querySelector('.track-preview img[alt="Track 0.png"]');
    assert.ok(thumbnail);
    assert.equal(opened(), 0);

    click(button("Full analysis"));
    await tick();
    assert.ok(root.querySelector(".reader-audio canvas"));
    assert.ok(button("Saved images (1)"));
    assert.equal(button("Inspect the signal"), undefined);
    assert.equal(opened(), 1);
    assert.equal(transforms(), 0, "the inspector streams the mix during opening");
    assert.equal(root.querySelector(".reader-preview"), null);
    click(button("Saved images (1)"));
    await tick();
    click(root.querySelector(".saved-track-thumbnail"));
    const viewer = root.querySelector(".saved-track-lightbox[open]");
    assert.ok(viewer.querySelector("img"));
    assert.equal(viewer.querySelector(".saved-track-lightbox-position"), null);
    click(button("Close saved image"));
    click(button("Inspect next track"));
    await tick();
    assert.equal(root.querySelector(".track-preview img"), thumbnail);
    assert.equal(root.querySelector(".track-preview h2").textContent, "Track 0.flac");
    assert.equal(root.querySelector(".track-inspector h2").textContent, "Track 1.flac");
  } finally {
    menu("spectrogram_speed_normal");
    dispose();
    await tick();
  }
});

test("the saved preview can switch to a computed spectrogram without opening the inspector", async () => {
  const dispose = await inspectionFixture();
  const sent = (command) => calls.filter(([name]) => name === command);
  const plot = () => root.querySelector(".track-preview-plot");
  try {
    files[0].path = "/fixture/Track 0.flac";
    savedInspectionImages.set("Track 0.png", savedSpectrogramPng);
    menu("spectrogram_load_click");
    await drop(["/fixture"]);
    click(button("Load spectrogram"));
    await tick();
    assert.ok(plot().querySelector("img"));
    assert.equal(sent("open_inspection").length, 0);

    const compute = button("Compute spectrogram");
    assert.ok(compute);
    assert.equal(compute.closest(".track-preview-plot"), null);
    click(compute);
    await tick();
    assert.equal(root.querySelector(".track-inspector"), null);
    assert.equal(plot().querySelector("img"), null);
    assert.ok(plot().querySelector("canvas"));
    assert.equal(sent("open_inspection").length, 1);
    assert.equal(sent("inspection_spectrum").length, 1);

    const canvas = plot().querySelector("canvas");
    click(plot());
    await tick();
    const inspector = root.querySelector(".track-inspector");
    assert.ok(inspector);
    assert.equal(sent("open_inspection").length, 1);
    assert.equal(sent("inspection_spectrum").length, 1);

    click(inspector.querySelector(".inspect-report summary"));
    click(inspector.querySelector(".reader-measurements summary"));
    albumResult = {
      album_updates: {
        [files[0].path]: {
          version: 1,
          files: [{ path: files[0].path }],
          measurement: { integrated_lufs: -19.25 },
        },
      },
      measured: 1, errors: [], cancelled: false,
    };
    click(button("Measure album"));
    await tick();
    assert.match(inspector.querySelector(".inspect-report").textContent, /-19\.25 LUFS/);
    click(button("Back to table"));
    assert.equal(plot().querySelector("canvas"), canvas, "updating album loudness keeps the chosen live preview");
    assert.equal(plot().querySelector("img"), null);
  } finally {
    menu("spectrogram_load_auto");
    dispose();
    await tick();
  }
});

test("measuring album loudness from the table keeps the calculated preview mounted", async () => {
  const dispose = await inspectionFixture();
  let finishAlbum;
  albumGate = new Promise((resolve) => (finishAlbum = resolve));
  const plot = () => root.querySelector(".track-preview-plot");
  const callsTo = (command) => calls.filter(([name]) => name === command).length;
  try {
    files[0].path = "/fixture/Track 0.flac";
    savedInspectionImages.set("Track 0.png", savedSpectrogramPng);
    menu("spectrogram_load_click");
    await drop(["/fixture"]);
    click(button("Load spectrogram"));
    await tick();
    click(button("Compute spectrogram"));
    await tick();
    const canvas = plot().querySelector("canvas");
    assert.ok(canvas);
    const openings = callsTo("open_inspection");
    const closings = callsTo("close_inspection");
    const transforms = callsTo("inspection_spectrum");

    await measureAlbums();
    assert.ok(button("Cancel album measurement"));
    assert.equal(plot().querySelector("canvas"), canvas, "the canvas stays visible while measurement runs");

    albumResult = {
      album_updates: {
        [files[0].path]: {
          version: 1,
          files: [{ path: files[0].path }],
          measurement: { integrated_lufs: -19.25 },
        },
      },
      measured: 1, errors: [], cancelled: false,
    };
    finishAlbum();
    await tick();
    assert.equal(button("Cancel album measurement"), undefined);
    assert.equal(plot().querySelector("canvas"), canvas, "updated album measurements keep the live preview");
    assert.equal(plot().querySelector("img"), null);
    assert.equal(callsTo("open_inspection"), openings);
    assert.equal(callsTo("close_inspection"), closings);
    assert.equal(callsTo("inspection_spectrum"), transforms);
  } finally {
    finishAlbum();
    menu("spectrogram_load_auto");
    dispose();
    await tick();
  }
});

test("a broken compact PNG falls back to the live spectrum", async () => {
  const dispose = await inspectionFixture();
  try {
    files[0].path = "/fixture/Track 0.flac";
    savedInspectionImages.set("Track 0.png", savedSpectrogramPng);
    await drop(["/fixture"]);
    await new Promise((resolve) => setTimeout(resolve, 210));
    const preview = root.querySelector(".track-preview img");
    assert.ok(preview);
    preview.dispatchEvent(new Event("error"));
    await tick();
    assert.equal(root.querySelector(".track-preview img"), null);
    assert.ok(root.querySelector(".track-preview canvas"));
    const requests = calls.filter(([name]) => name === "inspection_spectrum");
    assert.equal(requests.length, 1, JSON.stringify(calls.filter(([name]) => name.includes("inspection"))));
  } finally {
    dispose();
    await tick();
  }
});

test("a broken compact PNG tries the legacy folder before decoding the track", async () => {
  const dispose = await inspectionFixture();
  try {
    files[0].path = "/fixture/Track 0.flac";
    savedInspectionImages.set("Track 0.png", savedSpectrogramPng);
    legacyImages.set("Track 0.png", savedSpectrogramPng);
    await drop(["/fixture"]);
    await new Promise((resolve) => setTimeout(resolve, 210));
    const preview = () => root.querySelector(".track-preview img");
    const standard = preview();
    assert.ok(standard);
    standard.dispatchEvent(new Event("error"));
    await tick();
    const legacy = preview();
    assert.ok(legacy);
    assert.notEqual(legacy, standard);
    const thumbnailReads = () => calls
      .filter(([name]) => name === "inspection_thumbnail")
      .map(([, args]) => args.legacyFolder === true);
    assert.deepEqual(thumbnailReads(), [false, true]);
    assert.equal(calls.filter(([name]) => name === "open_inspection").length, 0);

    legacy.dispatchEvent(new Event("error"));
    await tick();
    assert.equal(preview(), null);
    assert.ok(root.querySelector(".track-preview canvas"));
    assert.equal(calls.filter(([name]) => name === "open_inspection").length, 1);
    assert.deepEqual(thumbnailReads(), [false, true]);
  } finally {
    dispose();
    await tick();
  }
});

test("legacy spectres previews and annotated gallery images leave the advanced signal live", async (t) => {
  mockImageDialog(t);
  const dispose = await inspectionFixture();
  try {
    const file = files[0];
    file.path = "/fixture/Track 0.flac";
    legacyImages.set("Track 0.png", savedSpectrogramPng);
    const view = actual.initialView({ duration: 180, sampleRate: 44100, numberOfChannels: 2 });
    view.options.graph = "waveform";
    view.notes = [{ ink: "yellow", start: 5, end: 5, text: "A note" }];
    const png = await actual.embed(new Blob([savedSpectrogramPng]), file.path, view);
    savedInspectionImages.set("track-0_waveform_a-note_v01.png", await png.arrayBuffer());
    savedInspectionImages.set("track-0_waveform_a-note_v02.png", await png.arrayBuffer());
    await drop(["/fixture"]);
    await new Promise((resolve) => setTimeout(resolve, 210));
    assert.ok(root.querySelector('.track-preview img[alt="Track 0.png"]'));
    assert.equal(calls.filter(([name]) => name === "open_inspection").length, 0);

    click(button("Full analysis"));
    await tick();
    assert.ok(root.querySelector(".reader-audio canvas"));
    assert.equal(root.querySelector(".reader-preview"), null);
    const originalPlot = root.querySelector(".reader-audio canvas");
    click(button("Saved images (3)"));
    await tick();
    const tiles = [...root.querySelectorAll(".saved-track-thumbnail")];
    assert.equal(tiles.length, 3);
    assert.ok(tiles.some((item) => item.textContent.includes("waveform")));
    assert.ok(tiles.some((item) => item.title === "spectres/Track 0.png"));
    click(tiles[0], { detail: 1 });
    await tick();
    const dialog = root.querySelector(".saved-track-lightbox[open]");
    assert.ok(dialog.querySelector("img"));
    const position = () => dialog.querySelector(".saved-track-lightbox-position")?.textContent;
    assert.equal(position(), "1 / 3");
    assert.ok(dialog.closest("[data-pointer-focus]"));
    const previous = () => button("Previous saved image");
    const next = () => button("Next saved image");
    const key = (key) => dialog.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    assert.equal(previous(), undefined);
    key("ArrowLeft");
    assert.equal(dialog.querySelector("img").alt, tiles[0].textContent.trim());
    click(next());
    assert.equal(position(), "2 / 3");
    assert.ok(previous());
    assert.ok(next());
    key("ArrowRight");
    assert.equal(position(), "3 / 3");
    assert.equal(dialog.querySelector("img").alt, tiles[2].textContent.trim());
    assert.equal(next(), undefined);
    key("ArrowRight");
    assert.equal(dialog.querySelector("img").alt, tiles[2].textContent.trim());
    click(previous());
    assert.equal(position(), "2 / 3");
    assert.equal(dialog.querySelector("img").alt, tiles[1].textContent.trim());
    assert.ok(next());
    assert.equal(dialog.closest("[data-pointer-focus]"), null);
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(root.querySelector(".reader-audio canvas"), originalPlot);
    click(button("Close saved image"));
    assert.equal(root.querySelector(".saved-track-lightbox[open]"), null);
    assert.equal(document.activeElement, tiles[0]);
    assert.equal(tiles[0].closest("[data-pointer-focus]"), null);
    click(tiles[0], { detail: 0 });
    assert.equal(tiles[0].closest("[data-pointer-focus]"), null);
    click(button("Close saved image"));
    assert.equal(root.querySelector(".reader-audio canvas"), originalPlot);
  } finally {
    dispose();
    await tick();
  }
});

test("the overview resizes either edge independently and still pans from the centre", async () => {
  const dispose = await inspectionFixture();
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Waveform"));
    click(button("Zoom in"));
    const track = root.querySelector(".inspect-track");
    const frame = track.querySelector(".inspect-window-pan");
    const left = track.querySelector('[data-edge="start"]');
    const right = track.querySelector('[data-edge="end"]');
    const slider = root.querySelector('.inspect-player input[type="range"]');
    const range = () => [Number(slider.min), Number(slider.max)];
    track.setPointerCapture = () => {};
    track.getBoundingClientRect = () => ({ left: 0, width: 360 });
    const pointer = (target, type, clientX) => target.dispatchEvent(
      new dom.window.PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, clientX }),
    );
    const drag = (target, start, end) => {
      pointer(target, "pointerdown", start);
      pointer(track, "pointermove", end);
      pointer(track, "pointerup", end);
    };

    assert.deepEqual(range(), [45, 135]);
    drag(left, 90, 60);
    assert.deepEqual(range(), [30, 135]);
    drag(right, 270, 300);
    assert.deepEqual(range(), [30, 150]);
    drag(frame, 180, 200);
    assert.deepEqual(range(), [40, 160]);
    right.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    assert.deepEqual(range(), [40, 148]);

    drag(left, 80, 0);
    assert.deepEqual(range(), [0, 148]);
    pointer(right, "pointerdown", 296);
    pointer(track, "pointermove", 370);
    assert.deepEqual(range(), [0, 180]);
    pointer(track, "pointermove", 260);
    pointer(track, "pointerup", 260);
    assert.deepEqual(range(), [0, 130]);
  } finally {
    dispose();
    await tick();
  }
});

test("the track summary groups file quality, clipping and dynamics from available measurements", async () => {
  const dispose = await inspectionFixture({ fileCount: 6 });
  const cards = () => [...root.querySelectorAll(".track-inspector .track-summary > li")];
  const reading = (index) => cards()[index]?.textContent;
  try {
    const change = (index, levels, clipping) => {
      files[index] = {
        ...files[index],
        ...levels,
        clipping: { ...files[index].clipping, ...clipping },
      };
    };
    change(0, { dr_db: 13, crest_factor_db: 11.8 }, { true_peak_dbtp: -1.24 });
    change(1, { dr_db: 6, crest_factor_db: 18 }, { true_peak_dbtp: 0.25 });
    change(2, { dr_db: 10, crest_factor_db: 12 }, { true_peak_dbtp: -0.7 });
    change(3, { dr_db: null, crest_factor_db: 9 }, {
      clipped: true, clip_events: 2, clipped_samples: 10, true_peak_dbtp: 1.2,
    });
    change(4, { dr_db: null, crest_factor_db: null }, { clipped_samples: 1, true_peak_dbtp: 0 });
    change(5, { analyses_run: ["stereo"] }, { true_peak_dbtp: -6 });

    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    assert.deepEqual(cards().map((card) => card.querySelector("strong").textContent), [
      "File quality", "No clipping detected", "Good dynamic range",
    ]);
    assert.match(reading(0), /CD quality · 16-bit \/ 44\.1 kHz/);
    assert.match(reading(1), /No clipping detected.*Good headroom.*1\.24 dB/);
    assert.match(reading(2), /Good dynamic range.*Crest factor of 11\.8 dB/);
    click(button("Simple"));
    assert.match(reading(0), /File quality/);
    assert.match(reading(1), /No clipping detected/);
    assert.match(reading(2), /Good dynamic range/);

    for (const [clip, dynamics] of [
      [/Peaks above the ceiling.*0\.25 dB/, /Limited dynamic range/],
      [/No clipping detected.*0\.70 dB of headroom/, /Moderate dynamic range/],
      [/Clipping detected.*2 passages/, /Peak-to-average contrast/],
      [/Peaks close to the ceiling/, null],
      [null, null],
    ]) {
      click(button("Inspect next track"));
      await tick();
      assert.match(reading(0), /File quality/);
      assert.equal(cards().length, 1 + Number(Boolean(clip)) + Number(Boolean(dynamics)));
      if (clip) assert.match(reading(1), clip);
      if (dynamics) assert.match(reading(2), dynamics);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("the advanced inspector shows available whole-track PCM, spectrum and stereo measurements", async () => {
  const dispose = await inspectionFixture();
  const metrics = () => Object.fromEntries(
    [...root.querySelectorAll(".track-inspector .inspect-metrics > div")].map((row) => [
      row.querySelector("dt").textContent,
      row.querySelector("dd").textContent,
    ]),
  );
  const details = () => Object.fromEntries(
    [...root.querySelectorAll(".track-inspector .reader-details dl > div")].map((row) => [
      row.querySelector("dt").textContent,
      row.querySelector("dd").textContent,
    ]),
  );
  try {
    files[0] = {
      ...files[0],
      spectral_rolloff_85_hz: 2500,
      sample_rate: 96000,
      fake_stereo: false,
      stereo_balance: { state: "Measured", right_minus_left_db: -1.75 },
      phase_correlation: 0.5425,
      samples_per_channel: 34259071,
      pcm_range: { min: -0.5, max: 1.25 },
      stereo_side_mid: { state: "Measured", side_to_mid_db: -6.0206 },
      stereo_mid_side_energy: { mid: 93.5666, side: 23.39165 },
      noise_floor: { window_secs: 0.5, complete_windows: 100, eligible_windows: 96,
        quiet_percentile_dbfs: -63.25, median_dbfs: -18, estimate_dbfs: -63.25 },
    };
    files[1] = { ...files[1], format: "AAC/MP4", codec: "AAC",
      spectral_rolloff_85_hz: 825, stereo_side_mid: { state: "SideOnly" },
      noise_floor: { ...files[0].noise_floor, median_dbfs: -52, estimate_dbfs: null } };
    files[2] = {
      ...files[2],
      channels: 1,
      clipping: {
        clipped: false, clip_events: 0, clipped_samples: 0, peak: 0, true_peak: 0,
        peak_dbfs: null, true_peak_dbtp: null,
      },
    };
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    assert.deepEqual(
      [...root.querySelectorAll(".track-inspector .inspect-metric-group h3")].map((heading) => heading.textContent),
      ["Source & spectrum", "Levels & dynamics", "Stereo & signal"],
    );
    assert.deepEqual(
      [...root.querySelectorAll(".track-inspector .inspect-metric-group")].map((group) => group.querySelectorAll("dt").length),
      [6, 6, 6],
    );
    assert.match(root.querySelector(".track-body > .inspect-line small").textContent, /Container: FLAC · Lossless/);
    assert.equal(metrics().Authenticity, "No alerts");
    assert.equal(metrics()["Source Nyquist"], "48 kHz");
    assert.equal(metrics()["Spectral rolloff (85%)"], "2.5 kHz");
    assert.equal(metrics()["Global stereo correlation"], "0.5425");
    assert.equal(metrics()["Samples per channel"], (34259071).toLocaleString());
    assert.equal(metrics()["PCM min / max"], "-0.5000 / 1.2500");
    assert.equal(metrics()["Channel mode"], "Stereo");
    assert.equal(metrics()["L/R balance"], "L +1.8 dB");
    assert.equal(metrics()["Global Side/Mid"], "-6.02 dB · Normal");
    assert.equal(metrics()["Noise floor estimate"], "-63.3 dBFS");
    click(root.querySelector(".track-inspector .inspect-report > summary"));
    assert.ok(root.querySelector(".track-inspector .inspect-report").open);
    const measurements = root.querySelector(".track-inspector .reader-measurements");
    assert.equal(measurements.open, false);
    click(measurements.querySelector("summary"));
    assert.ok(measurements.open);
    assert.equal(details()["MIME type"], "audio/flac");
    assert.equal(details()["Raw PCM peak"], "1.250000");
    assert.equal(details()["Mid energy"], "93.5666");
    assert.equal(details()["Side energy"], "23.39165");

    click(button("Inspect next track"));
    await tick();
    assert.equal(metrics()["Spectral rolloff (85%)"], "825 Hz");
    assert.equal(metrics()["Global stereo correlation"], "—");
    assert.equal(metrics()["Global Side/Mid"], "+∞ dB");
    assert.equal(metrics()["Noise floor estimate"], "Cannot estimate");
    assert.equal(metrics()["Channel mode"], "Stereo");
    assert.match(root.querySelector(".track-body > .inspect-line small").textContent, /AAC\/MP4 · Lossy/);
    assert.equal(details()["MIME type"], "audio/mp4");
    assert.equal(details()["Raw PCM peak"], "0.900000");
    assert.equal(details()["Mid energy"], "—");
    assert.ok(root.querySelector('.track-inspector dd[title*="typical level"]'));

    click(button("Inspect next track"));
    await tick();
    assert.equal(metrics()["Spectral rolloff (85%)"], "—");
    assert.equal(metrics()["Samples per channel"], "—");
    assert.equal(metrics()["PCM min / max"], "—");
    assert.equal(metrics()["Clip events"], "—");
    assert.equal(metrics()["Global Side/Mid"], "—");
    assert.equal(metrics()["Channel mode"], "Mono");
    assert.equal(metrics()["Noise floor estimate"], "Not measured");
    assert.equal(details()["Raw PCM peak"], "—", "an unmeasured legacy peak is missing rather than zero");
    assert.equal(details()["Clipped samples"], "—");
  } finally {
    dispose();
    await tick();
  }
});

test("the full analysis shows the estimated bitrate directly below the bitrate", async () => {
  const dispose = await inspectionFixture({ fileCount: 2 });
  try {
    const bitrate = { bitrate_kbps: 320, bitrate_estimate: { kbps: 128, basis: "lower", lowpass_hz: 16000 } };
    files[0] = { ...files[0], ...bitrate, analyses_run: ["spectrum"] };
    files[1] = { ...files[1], ...bitrate, analyses_run: [] };
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    const report = () => root.querySelector(".track-inspector .inspect-report");
    click(report().querySelector("summary"));

    const bitrateRow = () => {
      const source = [...report().querySelectorAll("caption")]
        .find((caption) => caption.textContent === "Source & integrity").closest("table");
      return [...source.rows].find((row) => row.cells[0].textContent === "Bitrate");
    };
    const estimateRow = bitrateRow().nextElementSibling;
    assert.equal(bitrateRow().cells[1].textContent, "320 kbps");
    assert.equal(estimateRow.cells[0].textContent, "Est. bitrate");
    assert.equal(estimateRow.cells[1].textContent, "⚠ 128 kbps");
    assert.ok(estimateRow.cells[1].classList.contains("c-warn"));
    assert.match(estimateRow.cells[1].title, /16\.0 kHz/);
    assert.ok(![...report().querySelectorAll(".reader-measurements dt")]
      .some((label) => ["Bitrate", "Est. bitrate"].includes(label.textContent)));

    click(button("Inspect next track"));
    await tick();
    click(report().querySelector("summary"));
    assert.equal(bitrateRow().nextElementSibling.cells[1].textContent, "—");
  } finally {
    dispose();
    await tick();
  }
});

test("the full analysis copies exact file hashes and explains missing album loudness", async (t) => {
  const dispose = await inspectionFixture();
  const styles = document.createElement("style");
  const stylesheets = await Promise.all([
    "../src/inspection/TrackReportTable.css",
    "../src/components/ResultsTable.css",
  ].map((file) => readFile(new URL(file, import.meta.url), "utf8")));
  // JSDOM cannot resolve the color variable inside a border shorthand.
  styles.textContent = stylesheets.join("\n").replaceAll("var(--border)", "currentColor");
  document.head.appendChild(styles);
  t.after(() => styles.remove());
  const copied = [];
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (hash) => copied.push(hash) },
  });
  t.after(() => {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else delete navigator.clipboard;
  });
  const value = (label) =>
    [...root.querySelectorAll(".track-inspector .reader-details dl > div")]
      .find((row) => row.querySelector("dt").textContent === label).querySelector("dd").textContent;
  const codec = () => [...root.querySelectorAll(".track-groups th")]
    .find((header) => header.textContent === "Codec").nextElementSibling.textContent;
  try {
    const md5 = "56f05ed35615d6b985848e6382572d34";
    const crc32 = "f9d1cda8";
    files[0] = { ...files[0], file_md5: md5, file_crc32: crc32, fake_stereo: null };
    files[1] = { ...files[1], format: "AAC/MP4", codec: "AAC", fake_stereo: true };
    files[2] = { ...files[2], album_loudness: {
      complete: true,
      files: [files[1], files[2]].map(({ path }) => ({ path })),
      measurement: { integrated_lufs: -19.25 },
    } };
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(root.querySelector(".track-inspector .inspect-report > summary"));
    assert.equal(codec(), "FLAC");
    assert.equal(value("Album loudness"), "Measure album");
    assert.ok(root.querySelector('.track-inspector dd[title="No stereo check result in this report."]'));
    const bottomCells = [...root.querySelectorAll(".track-groups tbody tr:last-child > *")];
    assert.equal(bottomCells.length, 6);
    for (const cell of bottomCells) {
      assert.equal(getComputedStyle(cell).borderBottomStyle, "solid");
    }
    click(button("Copy File MD5"));
    click(button("Copy File CRC32"));
    await tick();
    assert.deepEqual(copied, [md5, crc32]);

    click(button("Inspect next track"));
    await tick();
    assert.equal(codec(), "AAC");
    assert.equal(value("Album loudness"), "-19.25 LUFS");
    assert.ok(root.querySelector('.track-inspector dd[title^="Fake stereo"]'));
    assert.equal(button("Copy File MD5"), undefined);
    assert.equal(button("Copy File CRC32"), undefined);
  } finally {
    dispose();
    await tick();
  }
});

test("the Side/Mid width guide distinguishes stereo width from mono cancellation and silent channels", async () => {
  const cases = [
    [{ state: "Measured", side_to_mid_db: -12.1 }, {}, "-12.10 dB · Narrow"],
    [{ state: "Measured", side_to_mid_db: -12 }, {}, "-12.00 dB · Normal"],
    [{ state: "Measured", side_to_mid_db: -3 }, {}, "-3.00 dB · Wide"],
    [{ state: "MidOnly" }, { fake_stereo: true }, "−∞ dB · Narrow"],
    [{ state: "SideOnly" }, {}, "+∞ dB"],
    [{ state: "Measured", side_to_mid_db: 0 }, { stereo_balance: { state: "LeftSilent" } }, "0.00 dB"],
    [{ state: "Measured", side_to_mid_db: 20 }, { phase_inverted: true }, "20.00 dB"],
  ];
  const dispose = await inspectionFixture({ fileCount: cases.length });
  try {
    files = files.map((file, index) => {
      const [ratio, properties] = cases[index];
      return { ...file, stereo_side_mid: ratio, ...properties };
    });
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    for (const [index, [, , expected]] of cases.entries()) {
      if (index > 0) {
        click(button("Inspect next track"));
        await tick();
      }
      const reading = [...root.querySelectorAll(".track-inspector .inspect-metrics dt")]
        .find((metric) => metric.textContent === "Global Side/Mid");
      assert.equal(reading.nextElementSibling.textContent, expected);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("switching tracks starts at the new measurements instead of the previous signal scroll position", async () => {
  const dispose = await inspectionFixture();
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    const body = root.querySelector(".track-inspector .track-body");
    const metrics = () => body.querySelector(".inspect-metric-groups");
    for (const step of ["Inspect next track", "Inspect previous track"]) {
      body.scrollTop = 320;
      click(button(step));
      await tick();
      const signal = body.querySelector(".reader-audio, .track-opening");
      assert.ok(metrics().compareDocumentPosition(signal) & Node.DOCUMENT_POSITION_FOLLOWING);
      assert.equal(body.scrollTop, 0);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("the inspector keeps the expanded report and live graph when album loudness arrives", async () => {
  const dispose = await inspectionFixture();
  let finishAlbum;
  albumGate = new Promise((resolve) => (finishAlbum = resolve));
  const report = () => root.querySelector(".track-inspector .inspect-report");
  const measurements = () => report().querySelector(".reader-measurements");
  const graph = () => root.querySelector(".track-inspector .inspect-plot");
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    click(button("Full analysis"));
    await tick();
    click(button("Inspect next track"));
    await tick();
    const liveGraph = graph();
    assert.ok(liveGraph);
    const body = liveGraph.closest(".track-body");
    body.scrollTop = 218;
    const openings = calls.filter(([name]) => name === "open_inspection").length;
    click(report().querySelector("summary"));
    assert.equal(measurements().open, false);
    click(measurements().querySelector("summary"));
    await tick();
    click(button("Measure album"));
    await tick();
    const request = calls.find(([name]) => name === "measure_album_loudness")[1];
    assert.deepEqual(request.selected, [files[1].path]);
    assert.ok(report().open);
    assert.ok(measurements().open);
    assert.ok(button("Cancel album measurement"));
    assert.match(report().textContent, /Measuring…/);

    albumResult = {
      album_updates: {
        [files[1].path]: {
          version: 1,
          files: [{ path: files[1].path }],
          measurement: { integrated_lufs: -19.25 },
        },
      },
      measured: 1, errors: [], cancelled: false,
    };
    finishAlbum();
    await tick();
    assert.ok(report().open);
    assert.ok(measurements().open);
    assert.match(report().textContent, /-19\.25 LUFS/);
    assert.equal(body.scrollTop, 218);
    assert.equal(button("Cancel album measurement"), undefined);
    assert.equal(calls.filter(([name]) => name === "open_inspection").length, openings);
    assert.ok(graph() === liveGraph, "updating the report keeps the mounted signal graph");
  } finally {
    finishAlbum();
    dispose();
    await tick();
  }
});

test("the waveform readout follows the visible interval when zooming and panning", async (t) => {
  const dispose = await inspectionFixture();
  const intervals = [];
  const invoke = native.invoke.bind(native);
  t.mock.method(native, "invoke", (name, args) => {
    if (name !== "inspection_waveform") return invoke(name, args);
    const peak = [1, 0.5, 0.25][intervals.length];
    intervals.push([args.start, args.end]);
    return Promise.resolve([{ min: [-peak], max: [peak / 2], rms: [peak / 2], mean_square: (peak / 2) ** 2 }]);
  });
  t.mock.method(ResizeObserver.prototype, "observe", function (element) {
    if (!element.matches(".inspect-plot canvas")) return;
    Object.defineProperty(element, "clientWidth", { value: 500 });
    this.resize();
  });
  const readout = () => root.querySelector(".inspect-readout span:last-child").textContent;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 120));
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Waveform"));
    await settle();
    assert.deepEqual(intervals[0], [0, 180]);
    assert.equal(readout(), "Peak 0.00 dBFS · RMS -6.02 dBFS · Crest factor 6.02 dB");

    click(button("Zoom in"));
    await settle();
    assert.equal(intervals[1][1] - intervals[1][0], 90);
    assert.equal(readout(), "Peak -6.02 dBFS · RMS -12.04 dBFS · Crest factor 6.02 dB");

    root.querySelector(".inspect-overview button").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await settle();
    assert.ok(intervals[2][0] > intervals[1][0]);
    assert.equal(intervals[2][1] - intervals[2][0], 90);
    assert.equal(readout(), "Peak -12.04 dBFS · RMS -18.06 dBFS · Crest factor 6.02 dB");
    for (const selector of [".track-inspector .inspect-metric-groups", ".track-groups"]) {
      const text = root.querySelector(selector).textContent;
      assert.match(text, /Track RMS-16\.25 dBFS/);
      assert.match(text, /Crest factor15\.25 dB/);
    }
    assert.doesNotMatch(root.querySelector(".track-preview .inspect-metrics").textContent, /Track RMS/);
  } finally {
    dispose();
    await tick();
  }
});

test("saving the zoomed spectrogram adds the waveform of the same interval to the PNG", async (t) => {
  const dispose = await inspectionFixture();
  const labels = [];
  const context = t.mock.method(dom.window.HTMLCanvasElement.prototype, "getContext", () => ({
    fillRect() {}, drawImage() {}, save() {}, restore() {}, translate() {},
    beginPath() {}, rect() {}, clip() {}, moveTo() {}, lineTo() {}, stroke() {}, setLineDash() {},
    fillText: (label) => labels.push(label),
  }));
  const png = t.mock.method(dom.window.HTMLCanvasElement.prototype, "toBlob", (emit) => {
    emit(new Blob([savedSpectrogramPng], { type: "image/png" }));
  });
  const argsFor = (name) => calls.filter(([command]) => command === name).map(([, args]) => args);
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Zoom in"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    const { start, end, channel } = argsFor("inspection_spectrum").at(-1).request;
    assert.ok(end - start < 180);
    assert.deepEqual(argsFor("inspection_waveform"), []);
    click(button("Save view"));
    await tick();
    const [wave] = argsFor("inspection_waveform");
    assert.deepEqual([wave.start, wave.end, wave.channel], [start, end, channel]);
    assert.ok(labels.includes("Waveform"), "the waveform is rendered into the exported canvas");
    assert.equal(argsFor("save_inspection").length, 1);
    assert.ok(argsFor("save_inspection")[0].byteLength > savedSpectrogramPng.byteLength);
    assert.equal(root.querySelector(".reader-versions"), null);
    assert.equal(button("Versions (1)"), undefined);
    assert.equal(button("Open a PNG"), undefined);

    click(button("Waveform"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    const requested = argsFor("inspection_waveform").length;
    click(button("Save view"));
    await tick();
    assert.equal(argsFor("save_inspection").length, 2);
    assert.equal(argsFor("inspection_waveform").length, requested);
  } finally {
    context.mock.restore();
    png.mock.restore();
    dispose();
    await tick();
  }
});

test("the selected track shows the same integrity, quality and detection badges in both views", async () => {
  const dispose = await inspectionFixture({ fileCount: 7 });
  try {
    files[0] = { ...files[0], declared_bits: 16, sample_rate: 44100, channels: 2, flac_md5: { state: "Match" } };
    files[1] = {
      ...files[1], declared_bits: 24, sample_rate: 96000,
      flac_md5: { state: "Present" },
      detections: { ...files[1].detections, upscaling: true, upsampling: true, summary: "Flagged" },
    };
    files[2].detections.summary = "Digital silence";
    files[2].flac_md5 = { state: "Mismatch" };
    files[3].error = "Unable to decode";
    files[3].flac_md5 = { state: "Error", detail: "FLAC frame could not be decoded" };
    files[4].flac_md5 = { state: "NoSignature" };
    files[5].flac_md5 = null;
    files[6].error = "Unable to open the audio file";
    files[6].flac_md5 = null;
    await drop(["/fixture"]);
    const badges = (view = ".track-preview") =>
      root.querySelector(`${view} .track-title > h2 + .track-badges`);
    const verified = '[role="img"][aria-label="FLAC MD5 verified"]';
    const shield = ".track-md5-shield";
    const checkFailedShield = (view, label, detail) => {
      const icon = view.firstElementChild;
      assert.ok(icon.matches(".track-md5-shield.track-md5-shield-error"));
      assert.equal(icon.getAttribute("aria-label"), label);
      assert.match(icon.title, detail);
    };
    const row = (index) => root.querySelector(`tr[data-path="${files[index].path}"] .fname`);
    assert.match(badges().textContent, /CD.*Clean/);
    assert.ok(badges().querySelector(".phemios-status-clean.has-tip[title]"));
    assert.ok(row(0).closest("tr").querySelector("button.result-filter-chip > .phemios-status-clean:not(.has-tip)"));
    assert.ok(badges().firstElementChild.matches(verified));
    click(button("Full analysis"));
    await tick();
    assert.equal(badges(".track-inspector").textContent, badges().textContent);
    assert.ok(badges(".track-inspector").firstElementChild.matches(verified));
    click(button("Inspect next track"));
    assert.match(badges(".track-inspector").textContent, /Hi-Res.*Upscaled.*Upsampled/);
    for (const detection of ["upscaled", "upsampled"]) {
      assert.ok(badges(".track-inspector").querySelector(`.phemios-status-${detection}.has-tip[title]`));
    }
    assert.equal(badges(".track-inspector").querySelector(shield), null);
    click(button("Inspect next track"));
    checkFailedShield(badges(".track-inspector"), "FLAC MD5 mismatch", /differs from the MD5/);
    click(button("Back to table"));
    click(row(1));
    assert.match(badges().textContent, /Hi-Res.*Upscaled.*Upsampled/);
    assert.equal(badges().querySelector(shield), null);
    click(row(2));
    assert.match(badges().textContent, /Digital silence/);
    checkFailedShield(badges(), "FLAC MD5 mismatch", /differs from the MD5/);
    click(row(3));
    assert.match(badges().textContent, /Error/);
    checkFailedShield(badges(), "FLAC MD5 check failed", /FLAC frame could not be decoded/);
    for (const index of [4, 5, 6]) {
      click(row(index));
      assert.equal(badges().querySelector(shield), null);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("switching tracks ignores late thumbnail reads and errors", async () => {
  const dispose = await inspectionFixture();
  const loading = (mode) => {
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: `spectrogram_load_${mode}` });
    }
  };
  const selectTrack = (path) => {
    const row = [...root.querySelectorAll("tr[data-path]")].find((item) => item.dataset.path === path);
    click(row?.querySelector(".fname"));
  };
  let finishThumbnail;
  try {
    thumbnailRequests.set(files[0].path, new Promise((resolve) => { finishThumbnail = resolve; }));
    files[1].path = "/fixture/Track 1.flac";
    files[2].path = "/fixture/Track 2.flac";
    savedInspectionImages.set("Track 1.png", savedSpectrogramPng);
    savedInspectionImages.set("Track 2.png", savedSpectrogramPng);
    loading("click");
    await drop(["/fixture"]);
    selectTrack(files[0].path);
    await tick();
    click(button("Load spectrogram"));
    assert.ok(calls.some(([name, args]) => name === "inspection_thumbnail" && args.path === files[0].path));
    selectTrack(files[1].path);
    await tick();
    click(button("Load spectrogram"));
    await tick();
    const previous = root.querySelector('.track-preview img[alt="Track 1.png"]');
    assert.ok(previous);
    finishThumbnail(new ArrayBuffer(0));
    await tick();
    assert.equal(root.querySelector('.track-preview img[alt="Track 1.png"]'), previous);
    selectTrack(files[2].path);
    await tick();
    click(button("Load spectrogram"));
    await tick();
    previous.dispatchEvent(new Event("error"));
    await tick();
    assert.ok(root.querySelector('.track-preview img[alt="Track 2.png"]'));
    assert.ok(!calls.some(([name]) => name === "open_inspection"));
  } finally {
    finishThumbnail?.(new ArrayBuffer(0));
    loading("auto");
    dispose();
    await tick();
  }
});

test("the Advanced spectrogram renders with 256- and 512-point FFTs", async () => {
  const dispose = await inspectionFixture();
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Settings"));
    const sizes = root.querySelector('.inspect-settings select:has(option[value="16384"])');
    assert.equal(sizes.value, "4096");
    for (const [fft, resolution] of [
      [256, "Δf 172.27 Hz · 5.8 ms"],
      [512, "Δf 86.13 Hz · 11.6 ms"],
    ]) {
      sizes.value = String(fft);
      assert.equal(sizes.value, String(fft));
      sizes.dispatchEvent(new Event("change", { bubbles: true }));
      assert.equal(root.querySelector(".inspect-settings small").textContent, resolution);
      await new Promise((resolve) => setTimeout(resolve, 120));
      const request = calls.filter(([name]) => name === "inspection_spectrum").at(-1)?.[1].request;
      assert.equal(request?.fft, fft);
      assert.equal(button("Save view").disabled, false);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("reopening a zoom follows Inspector Quality unless the FFT was selected explicitly", async () => {
  const dispose = await inspectionFixture();
  const lastTransform = () => calls.findLast(([name]) => name === "inspection_spectrum")[1].request;
  const settingsFft = () => root.querySelector('.inspect-settings select:has(option[value="16384"])');
  async function returnToTrack() {
    click(button("Inspect next track"));
    await tick();
    click(button("Inspect previous track"));
    await tick();
  }
  try {
    streamFastPreview = true;
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Zoom in"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    const zoom = lastTransform();
    assert.equal(zoom.fft, 4096);
    assert.ok(zoom.end - zoom.start < 180);

    menu("spectrogram_speed_fast");
    await returnToTrack();
    assert.deepEqual(lastTransform(), { ...zoom, fft: 2048 });

    click(button("Settings"));
    const sizes = settingsFft();
    sizes.value = "8192";
    sizes.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(lastTransform().fft, 8192);
    menu("spectrogram_speed_normal");
    await returnToTrack();
    click(button("Settings"));
    assert.equal(settingsFft().value, "8192");
  } finally {
    menu("spectrogram_speed_normal");
    dispose();
    await tick();
  }
});

test("Advanced toggles the spectrogram reference lines without recomputing the signal", async () => {
  const dispose = await inspectionFixture();
  const guides = () => [...root.querySelectorAll(".inspect-plot .frequency-guide")];
  const transforms = () => calls.filter(([name]) => name === "inspection_spectrum").length;
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();

    const lines = button("Lines");
    assert.equal(lines.getAttribute("aria-pressed"), "false");
    assert.deepEqual(guides(), []);
    const before = transforms();
    click(lines);
    assert.equal(lines.getAttribute("aria-pressed"), "true");
    assert.deepEqual(guides().map((line) => line.textContent), ["16 kHz", "20 kHz", "22 kHz"]);
    const top = Number.parseFloat(guides()[0].style.getPropertyValue("--guide-top"));
    assert.ok(Math.abs(top - 27.43764) < 0.00001, "16 kHz on a linear 0–22.05 kHz axis");
    click(lines);
    assert.deepEqual(guides(), []);
    await tick();
    assert.equal(transforms(), before);

    click(lines);
    click(button("Simple"));
    assert.equal(button("Lines"), undefined);
    click(button("Advanced"));
    await tick();
    assert.equal(button("Lines").getAttribute("aria-pressed"), "true");
    click(button("Waveform"));
    assert.equal(button("Lines"), undefined);
    assert.deepEqual(guides(), []);
  } finally {
    dispose();
    await tick();
  }
});

test("the preview target opens one audio file without analyzing or importing the drop", async (t) => {
  const dispose = await inspectionFixture();
  const originalHitTest = document.elementFromPoint;
  const target = button("Preview one file");
  const x = 360;
  t.mock.method(document, "elementFromPoint", (left, top) =>
    left === x ? target.querySelector("strong") : originalHitTest(left, top),
  );
  const opened = () => calls.filter(([name]) => name === "open_inspection");
  const preview = () => root.querySelector(".one-file");
  try {
    streamFastPreview = true;
    dropHandler({ payload: { type: "over", position: { x, y: 30 } } });
    assert.ok(target.classList.contains("drag-over"));
    assert.ok(!button("Analyze files or folders").classList.contains("drag-over"));
    await drop(["/music/One.flac", "/music/Two.flac"], x);
    await drop(["/music/Album"], x);
    assert.match(root.querySelector(".toast").textContent, /Drop one audio file/);
    assert.equal(opened().length, 0);
    assert.ok(!target.classList.contains("drag-over"));

    await drop(["/music/One.FLAC"], x);
    assert.match(preview().textContent, /One\.FLAC/);
    assert.equal(opened().at(-1)[1].path, "/music/One.FLAC");
    click(preview().querySelector(".cover-modal-close"));

    openResult = "/music/Two.flac";
    click(target);
    await tick();
    assert.match(preview().textContent, /Two\.flac/);
    assert.equal(opened().at(-1)[1].path, openResult);
    assert.ok(!calls.some(([name]) => name === "analyze_paths"));
    assert.equal(root.querySelector("tr[data-path]"), null);
  } finally {
    dispose();
    await tick();
  }
});

test("the one-file counter and canvas advance together after the first packet", async (t) => {
  const dispose = await inspectionFixture();
  const invoke = native.invoke.bind(native);
  let finish, request;
  const gate = new Promise((resolve) => (finish = resolve));
  t.mock.method(native, "invoke", async (cmd, args) => {
    if (cmd !== "open_inspection") return invoke(cmd, args);
    request = args;
    await gate;
    return invoke(cmd, args);
  });
  t.mock.method(ResizeObserver.prototype, "observe", function (element) {
    if (!element.matches(".one-file canvas")) return;
    Object.defineProperty(element, "clientWidth", { value: 320 });
    this.resize();
  });
  const canvas = dom.window.HTMLCanvasElement.prototype;
  const context = canvas.getContext();
  const paints = [];
  context.putImageData = (_, first) => paints.push(first);
  canvas.getContext = () => context;
  try {
    openResult = "/music/Preview.flac";
    menu("open_file_spectrogram");
    await tick();
    const send = request.preview.onmessage;
    send({ sampleRate: 44100, frames: 180 * 44100, width: 4, height: 1025 });
    const caption = () => root.querySelector(".one-file .track-preview-caption").textContent;
    for (let i = 0; i < 4; i++) {
      const chunk = new ArrayBuffer(4 + 1025 * 4);
      new DataView(chunk).setUint32(0, i, true);
      send(chunk);
      assert.ok(caption().includes(25 * (i + 1) + "%"));
    }
    assert.deepEqual(paints, [0, 1, 2, 3]);
    send({ ready: true });
    finish();
    await tick();
    assert.equal(caption(), "Fast · Mix");
  } finally {
    finish();
    dispose();
    await tick();
  }
});

test("the Spectrograms menu opens a single-file preview with or without listed tracks", async () => {
  const dispose = await inspectionFixture();
  const analyzeCalls = () => calls.filter(([name]) => name === "analyze_paths");
  const preview = () => root.querySelector(".one-file");
  const listed = () => [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path);
  try {
    streamFastPreview = true;
    openResult = "/music/Preview.flac";
    menu("open_file_spectrogram");
    await tick();
    assert.match(preview().textContent, /Preview\.flac/);
    assert.deepEqual(listed(), []);
    assert.equal(analyzeCalls().length, 0);
    const lines = button("Lines");
    assert.equal(lines.getAttribute("aria-pressed"), "true");
    assert.equal(preview().querySelectorAll(".frequency-guide").length, 3);
    click(lines);
    assert.equal(preview().querySelectorAll(".frequency-guide").length, 0);
    click(preview().querySelector(".cover-modal-close"));

    await drop(["/fixture"]);
    const before = listed();
    assert.ok(before.length > 0);
    assert.equal(button("Preview one file"), undefined);
    click(button("Full analysis"));
    await tick();
    assert.equal(button("Lines").getAttribute("aria-pressed"), "false");
    click(button("Lines"));
    const tableSession = calls.findLast(
      ([name, args]) => name === "open_inspection" && args.path === before[0],
    )[1];
    openResult = "/music/Another.flac";
    menu("open_file_spectrogram");
    await tick();
    assert.match(preview().textContent, /Another\.flac/);
    assert.equal(preview().querySelectorAll(".frequency-guide").length, 0);
    assert.deepEqual(listed(), before);
    assert.equal(analyzeCalls().length, 1, "only the drop ran analysis");
    assert.ok(calls.some(([name, args]) =>
      name === "open_inspection" && args.path === openResult && args.options.fast));
    assert.ok(calls.some(([name, args]) => name === "close_inspection" && args.id === tableSession.id));
    click(preview().querySelector(".cover-modal-close"));
    await tick();
    const reopened = calls.findLast(([name]) => name === "open_inspection")[1];
    assert.equal(reopened.path, tableSession.path);
    assert.notEqual(reopened.id, tableSession.id);
    assert.equal(button("Lines").getAttribute("aria-pressed"), "true");
  } finally {
    dispose();
    await tick();
  }
});

test("track inspection keeps the table, exposes the report and seeks without pausing", async () => {
  const dispose = await inspectionFixture();
  const sent = (command) => calls.filter(([name]) => name === command).map(([, args]) => args);
  try {
    trackTags.set(files[0].path, { extra: [["QUALITY", "Hi-Res"]] });
    await drop(["/fixture"]);
    const row = root.querySelector("tr[data-path]");
    const name = row.querySelector(".fname");
    click(name, { detail: 1 });
    await tick();
    assert.ok(button("Full analysis"));
    assert.equal(root.querySelector(".tag-panel"), null, "the first click keeps the cell in place");
    row.querySelector("button").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    assert.equal(root.querySelector(".track-inspector"), null);
    click(name, { detail: 2 });
    name.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await tick();
    assert.deepEqual(sent("open_inspection").map(a => a.path), [files[0].path]);
    const inspectionId = sent("open_inspection")[0].id;
    assert.match(root.querySelector(".inspect-results").textContent, /12.0 dB/);
    assert.match(root.querySelector(".inspect-report").textContent, /Full analysis results/);
    assert.equal(root.querySelector(".track-groups tbody tr") != null, true);
    const report = root.querySelector(".inspect-report");
    click(button("Simple"));
    assert.match(root.querySelector(".inspect-results").textContent, /12.0 dB/);
    const quality = root.querySelector(".track-summary > li").textContent;
    assert.match(quality, /CD quality/);
    assert.match(quality, /Quality tag · Hi-Res · Does not match/);
    click(report.querySelector("summary"));
    assert.ok(report.open);
    click(button("Advanced"));
    assert.equal(root.querySelector(".inspect-report"), report);
    assert.ok(report.open);
    click(report.querySelector("summary"));
    click(button("Loudness · LUFS"));
    await tick();
    click(root.querySelector(".inspect-loudness-hit"), { clientX: 50, detail: 1 });
    await tick();
    assert.equal(sent("play_track").at(-1).startSeconds, 90);
    assert.equal(sent("play_track").at(-1).inspectionId, inspectionId);
    for (const listener of listeners.get("playback://started") ?? [])
      listener({ payload: { request_id: 42, transport: pcmTransport } });
    await tick();
    assert.deepEqual(sent("seek_playback"), []);
    const slider = root.querySelector('.inspect-player input[type="range"]');
    const position = (seconds, revision) => {
      for (const listener of listeners.get("playback://position") ?? []) {
        listener({
          payload: { request_id: 42, position_secs: seconds, seek_revision: revision },
        });
      }
    };
    const pointer = (kind) => slider.dispatchEvent(new MouseEvent(kind, { bubbles: true }));
    const commit = () => slider.dispatchEvent(new Event("change", { bubbles: true }));

    position(90.1, 0);
    pointer("pointerdown");
    input(slider, "80");
    input(slider, "36");
    position(90.2, 0);
    assert.equal(slider.valueAsNumber, 36);
    assert.deepEqual(sent("seek_playback"), []);
    pointer("pointerup");
    commit();
    position(90.3, 0);
    assert.equal(slider.valueAsNumber, 36);
    assert.deepEqual(sent("seek_playback"), [{ requestId: 42, seconds: 36, seekRevision: 1, inspectionId }]);

    pointer("pointerdown");
    input(slider, "41");
    input(slider, "33");
    position(36.1, 1);
    assert.equal(slider.valueAsNumber, 33);
    assert.equal(sent("seek_playback").length, 1);
    pointer("pointerup");
    commit();
    position(36.2, 1);
    assert.equal(slider.valueAsNumber, 33);
    position(33.1, 2);
    assert.equal(slider.valueAsNumber, 33.1);
    assert.deepEqual(sent("seek_playback"), [
      { requestId: 42, seconds: 36, seekRevision: 1, inspectionId },
      { requestId: 42, seconds: 33, seekRevision: 2, inspectionId },
    ]);
    assert.deepEqual(sent("pause_playback"), []);
    assert.equal(sent("play_track").length, 1);

    pointer("pointerdown");
    input(slider, "28");
    pointer("pointercancel");
    assert.equal(slider.valueAsNumber, 33.1);
    assert.equal(sent("seek_playback").length, 2);

    click(root.querySelector('.inspect-player [aria-label="Pause"]'));
    input(slider, "25");
    commit();
    assert.deepEqual(sent("seek_playback").at(-1), { requestId: 42, seconds: 25, seekRevision: 3, inspectionId });
    assert.deepEqual(sent("pause_playback"), [{ requestId: 42 }]);
    assert.deepEqual(sent("resume_playback"), []);
    click(button("Waveform"));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(sent("inspection_waveform").length, 1);
    click(button("Inspect next track"));
    await tick();
    assert.equal(sent("open_inspection").at(-1).path, files[1].path);
    assert.equal(sent("close_inspection").length, 1);
    click(button("Back to table"));
    assert.equal(root.querySelector("tr[data-path]"), row);
    click(button("Full analysis"));
    await tick();
    assert.equal(sent("open_inspection").at(-1).path, files[0].path);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(root.querySelector(".track-inspector"), null);
  } finally {
    dispose();
  }
});

test("a reopened report previews the first present file automatically after checking its paths", async () => {
  const dispose = await inspectionFixture();
  const opened = () => calls.filter(([name]) => name === "open_inspection").map(([, args]) => args.path);
  const preview = () => root.querySelector(".track-preview");
  let finishPresenceCheck;
  try {
    openResult = "/fixture/report.json";
    missingFixtures.add(files[0].path);
    missingCheckGate = new Promise((resolve) => (finishPresenceCheck = resolve));
    menu("spectrogram_load_auto");
    menu("open_report");
    await tick();
    assert.deepEqual(calls.find(([name]) => name === "load_report")?.[1], { path: openResult });
    assert.equal(root.querySelectorAll("tr[data-path]").length, 3);
    await new Promise((resolve) => setTimeout(resolve, 210));
    assert.deepEqual(opened(), []);

    finishPresenceCheck();
    await new Promise((resolve) => setTimeout(resolve, 330));
    assert.deepEqual(opened(), [files[1].path]);
    assert.equal(preview().querySelector(".track-preview-caption")?.textContent, "Spectrogram");
    assert.equal(root.querySelector(".track-inspector"), null);

    click(button("Full analysis"));
    await tick();
    assert.ok(root.querySelector(".track-inspector"));
    assert.deepEqual(opened(), [files[1].path]);
    click(button("Back to table"));
    assert.ok(preview().querySelector("canvas"));

    menu("spectrogram_load_click");
    click(root.querySelectorAll("tr[data-path] .fname")[2]);
    assert.ok(button("Load spectrogram"));
    assert.deepEqual(opened(), [files[1].path]);
    click(button("Load spectrogram"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.deepEqual(opened(), [files[1].path, files[2].path]);
  } finally {
    finishPresenceCheck?.();
    menu("spectrogram_load_auto");
    dispose();
    await tick();
  }
});

test("the cover zoom control opens the lightbox", async () => {
  const dispose = await appFixture();
  try {
    trackTags.set(files[0].path, {
      pictures: [{
        data_base64: "AA==",
        mime: "image/png",
        picture_type: "CoverFront",
        width: 16,
        height: 16,
        size_bytes: 1,
      }],
    });
    await drop(["/fixture"]);
    assert.equal(button("Enlarge cover"), undefined);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    const zoom = button("Enlarge cover");
    assert.ok(zoom.querySelector('.tag-cover-zoom[aria-hidden="true"]'));
    click(zoom);
    assert.ok(root.querySelector(".cover-modal-img"));
  } finally {
    dispose();
    await tick();
  }
});

test("the launch drop zones fit complete dash and gap pairs as they resize", async (t) => {
  const outlines = [];
  t.mock.method(ResizeObserver.prototype, "observe", function (element) {
    if (!element.matches(".dropzone-outline")) return;
    const rect = element.querySelector("rect");
    const measured = { rect, perimeter: 1805 + outlines.length * 643, resize: this.resize };
    rect.getTotalLength = () => measured.perimeter;
    outlines.push(measured);
    this.resize();
  });
  const dispose = await appFixture();
  try {
    assert.equal(outlines.length, 3);
    for (const outline of outlines) {
      for (const perimeter of [outline.perimeter, outline.perimeter - 437]) {
        outline.perimeter = perimeter;
        outline.resize();
        const dash = Number(outline.rect.getAttribute("stroke-dasharray"));
        const pairs = perimeter / (2 * dash);
        assert.ok(Math.abs(dash - 6) < 0.1);
        assert.ok(Math.abs(pairs - Math.round(pairs)) < 1e-8);
      }
    }
  } finally {
    dispose();
  }
});

test("Solid startup preserves native drop, report loading and the single palette", async () => {
  const dispose = await inspectionFixture();
  try {
    assert.match(root.textContent, /Drop files or folders here/);
    assert.equal(root.querySelector('[title*="Switch theme"]'), null);
    assert.equal(calls.filter(([name]) => name === "stop_playback").length, 1);
    await drop(["/fixture/report.json"]);
    assert.equal(calls.filter(([name]) => name === "load_report").length, 1);
    assert.equal(calls.filter(([name]) => name === "analyze_paths").length, 0);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 3);
    await new Promise(resolve => setTimeout(resolve, 230));
    assert.ok(root.querySelector(".track-preview .inspect-analysis"));
    assert.deepEqual(
      calls.filter(([name]) => name === "open_inspection").map(([, args]) => args.path),
      [files[0].path],
      "a dropped report previews one track rather than opening the whole list",
    );
    assert.match(root.textContent, /3 files/);
    assert.ok(root.querySelector(".phemios-play-button"));
  } finally {
    dispose();
    await tick();
  }
  assert.equal(dropHandler, undefined);
  assert.equal(
    [...listeners.values()].reduce((total, set) => total + set.size, 0),
    0,
  );
});

test("the last visible result has no trailing spacer at the end of the list", async () => {
  const dispose = await appFixture({ fileCount: 100 });
  try {
    await drop(["/fixture"]);
    const table = root.querySelector(".table-wrap");
    const body = table.querySelector("tbody");
    assert.ok(body.lastElementChild.classList.contains("table-spacer"));
    assert.ok(parseFloat(body.lastElementChild.firstElementChild.style.height) > 0);

    table.scrollTop = 10_000;
    table.dispatchEvent(new Event("scroll"));
    await tick();
    assert.equal(body.lastElementChild.dataset.path, files.at(-1).path);
    assert.ok(body.firstElementChild.classList.contains("table-spacer"));
  } finally {
    dispose();
    await tick();
  }
});

test("the default playback waveform reuses the seek control and retains its envelope", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    assert.ok(root.querySelector(".results > .table-wrap + .footer"));
    assert.equal(root.querySelector(".playback-scope"), null);
    const timeline = root.querySelector('input[aria-label="Playback position"]');
    assert.equal(timeline.disabled, true);
    assert.ok(!calls.some(([name]) => name === "playback_waveform"));
    click(root.querySelector(".phemios-play-button"));
    await tick();
    for (const listener of listeners.get("playback://started") ?? []) {
      listener({ payload: { request_id: 42, transport: pcmTransport } });
    }
    await tick();
    assert.equal(timeline.disabled, false);

    const waveformToggle = button("Playback waveform");
    assert.equal(waveformToggle.getAttribute("aria-pressed"), "true");
    assert.match(root.querySelector(".playback-waveform-envelope").getAttribute("d"), /^M0\.00/);
    assert.equal(root.querySelector('input[aria-label="Playback position"]'), timeline);

    input(timeline, "60");
    assert.equal(root.querySelector(".playback-time").textContent, "1:00");
    assert.ok(!calls.some(([name]) => name === "seek_playback"));
    timeline.dispatchEvent(new Event("change", { bubbles: true }));
    assert.deepEqual(calls.filter(([name]) => name === "seek_playback").map(([, args]) => args), [
      { requestId: 42, seconds: 60, seekRevision: 1 },
    ]);
    assert.equal(root.querySelector(".playback-waveform-cursor").getAttribute("x1"), String(1000 / 3));

    click(waveformToggle);
    assert.equal(root.querySelector(".playback-waveform"), null);
    click(waveformToggle);
    await tick();
    assert.ok(root.querySelector(".playback-waveform-envelope"));
    assert.equal(timeline.value, "60");
    assert.deepEqual(calls.filter(([name]) => name === "playback_waveform").map(([, args]) => args), [
      { requestId: 42, path: files[0].path },
    ]);

    const volume = root.querySelector('input[aria-label="Volume"]');
    input(volume, "0.6");
    click(button("Mute"));
    assert.equal(volume.value, "0");
    assert.equal(volume.getAttribute("aria-valuetext"), "0%");
    click(button("Unmute"));
    assert.equal(volume.value, "0.6");
    click(button("Mute"));
    input(volume, "0.35");
    assert.equal(calls.filter(([name]) => name === "set_muted").at(-1)?.[1].muted, false);
    assert.equal(calls.filter(([name]) => name === "set_volume").at(-1)?.[1].volume, 0.35);
  } finally {
    dispose();
    await tick();
  }
});

test("the footer cursor ignores the old clock after a drag without pausing playback", async (t) => {
  const dispose = await appFixture();
  const emit = (event, payload) => {
    for (const listener of listeners.get(event) ?? []) listener({ payload });
  };
  const position = (seconds, revision) =>
    emit("playback://position", { request_id: 42, position_secs: seconds, seek_revision: revision });
  try {
    await drop(["/fixture"]);
    click(root.querySelector(".phemios-play-button"));
    await tick();
    emit("playback://started", { request_id: 42, transport: pcmTransport });
    position(15, 0);
    const slider = root.querySelector('input[aria-label="Playback position"]');
    slider.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    input(slider, "90");
    input(slider, "120");
    assert.equal(slider.value, "120");
    assert.ok(!calls.some(([name]) => name === "seek_playback"));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    slider.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    await tick();
    position(15.1, 0);
    assert.equal(slider.value, "120");

    input(slider, "30");
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    position(120.2, 1);
    assert.equal(slider.value, "30");
    position(30.2, 2);
    position(120.3, 1);
    assert.equal(slider.value, "30.2");
    assert.deepEqual(
      calls.filter(([name]) => name === "seek_playback").map(([, args]) => args),
      [
        { requestId: 42, seconds: 120, seekRevision: 1 },
        { requestId: 42, seconds: 30, seekRevision: 2 },
      ],
    );
    assert.ok(!calls.some(([name]) => name === "pause_playback" || name === "resume_playback"));

    const invoke = native.invoke.bind(native);
    t.mock.method(native, "invoke", (name, args) =>
      name === "seek_playback" ? Promise.reject(new Error("Seek failed")) : invoke(name, args),
    );
    input(slider, "50");
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    assert.equal(slider.value, "30.2");
    assert.match(root.textContent, /Seek failed/);
  } finally {
    dispose();
    await tick();
  }
});

test("waveform prefetch follows the playback queue and waits while paused", async () => {
  const dispose = await appFixture();
  const requests = () => calls
    .filter(([name]) => name === "playback_waveform").map(([, args]) => args);
  try {
    await drop(["/fixture"]);
    const rows = root.querySelectorAll("tr[data-path]");
    click(rows[0]);
    click(rows[2], { ctrlKey: true });
    await tick();
    click(root.querySelector(".footer .phemios-play-button"));
    await tick();
    for (const listener of listeners.get("playback://started") ?? []) {
      listener({ payload: { request_id: 42, transport: pcmTransport } });
    }
    await tick();
    click(root.querySelector(".footer .phemios-play-button"));
    await new Promise((resolve) => setTimeout(resolve, 1050));
    assert.deepEqual(requests(), [{ requestId: 42, path: files[0].path }]);

    click(root.querySelector(".footer .phemios-play-button"));
    await new Promise((resolve) => setTimeout(resolve, 1050));
    assert.deepEqual(requests(), [
      { requestId: 42, path: files[0].path },
      { requestId: 42, path: files[2].path, prefetch: true },
    ]);
  } finally {
    dispose();
    await tick();
  }
});

test("the footer keeps preview controls and never applies a saved hidden DSP profile", async () => {
  const playbackOutput = {
    mode: "pcm",
    device_id: null,
    dop_compatible: false,
    profile_json: "saved profile",
  };
  const dispose = await appFixture({ playbackOutput });
  try {
    await drop(["/fixture"]);
    const footer = root.querySelector(".footer");
    assert.doesNotMatch(footer.textContent, /Aède (?:DSP )?profile|DSP presets|Equalization/);
    assert.ok(footer.querySelector('select[aria-label="Playback output"]'));
    click(footer.querySelector(".phemios-play-button"));
    await tick();
    const play = calls.find(([name]) => name === "play_track");
    assert.ok(play, "footer play reached the preview engine");
    assert.equal(play[1].output.mode, "pcm");
    assert.equal(play[1].output.profile_json, undefined);
    assert.equal(JSON.parse(localStorage.getItem("playbackOutput")).profile_json, "saved profile");
  } finally {
    dispose();
    await tick();
  }
});

async function measureAlbums() {
  for (const listener of listeners.get("menu://action") ?? []) {
    listener({ payload: "measure_album_loudness" });
  }
  await tick();
}

test("notification permission and delivery errors leave the Dock badge working", async (t) => {
  t.mock.method(document, "hasFocus", () => false);
  const dispose = await appFixture();
  let resolvePermission;
  notificationPermission = new Promise((resolve) => (resolvePermission = resolve));
  const notificationCheckbox = () => [...root.querySelectorAll(".preferences-body label")].find(
    (label) => label.textContent.trim() === "Send a system notification",
  )?.querySelector("input");
  const openSettings = () => {
    menu("preferences");
    click(root.querySelector("#preferences-panel-tab-general"));
    return notificationCheckbox();
  };
  try {
    const checkbox = openSettings();
    assert.equal(checkbox.checked, false);
    checkbox.click();
    assert.equal(checkbox.disabled, true);
    resolvePermission("denied");
    await tick();
    assert.equal(checkbox.checked, false);
    assert.equal(checkbox.disabled, false);
    notificationPermission = "granted";
    checkbox.click();
    await tick();
    assert.equal(checkbox.checked, true);

    click(root.querySelector(".preferences-inner .cover-modal-close"));
    notificationError = new Error("System notification unavailable");
    await drop(["/fixture"]);
    assert.equal(calls.filter(([name]) => name === "plugin:notification|notify").length, 1);
    assert.deepEqual(calls.findLast(([name]) => name === "set_dock_status")[1], {
      progress: null,
      failed: false,
      badge: 3,
    });

  } finally {
    resolvePermission("denied");
    const checkbox = notificationCheckbox() ?? openSettings();
    if (checkbox.checked) checkbox.click();
    dispose();
  }
});

test("the Dock stays clear at 0% and shows the imported count after background analysis", async (t) => {
  t.mock.method(document, "hasFocus", () => false);
  const dispose = await appFixture({ fileCount: 14 });
  const dockUpdates = () => calls.filter(([name]) => name === "set_dock_status").map(([, args]) => args);
  const dockProgress = () => dockUpdates().map(({ progress }) => progress);
  let finishAnalysis;
  analysisGate = new Promise((resolve) => (finishAnalysis = resolve));
  try {
    await drop(["/fixture"]);
    assert.deepEqual(dockProgress(), [null]);
    for (const listener of listeners.get("analyze://progress") ?? []) {
      listener({ payload: { current: 0, total: 14, file: "First track.flac" } });
    }
    assert.deepEqual(dockProgress(), [null]);
    for (const listener of listeners.get("analyze://progress") ?? []) {
      listener({ payload: { current: 13, total: 14, file: "Last track.flac" } });
    }
    assert.equal(
      root.querySelector("#progress-text").textContent,
      "Analyzing 14/14 — Last track.flac",
    );
    assert.equal(root.querySelector(".progress-bar").style.width, "93%");
    assert.deepEqual(dockProgress(), [null, 93]);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 0);

    finishAnalysis();
    await tick();
    assert.equal(root.querySelector(".progress"), null);
    assert.deepEqual(dockProgress(), [null, 93, null]);
    assert.deepEqual(dockUpdates().at(-1), { progress: null, failed: false, badge: 14 });
    assert.equal(root.querySelectorAll("tr[data-path]").length, 14);
    window.dispatchEvent(new Event("focus"));
    assert.deepEqual(dockUpdates().at(-1), { progress: null, failed: false, badge: null });
  } finally {
    finishAnalysis();
    dispose();
    await tick();
  }
});

test("the empty screen and toolbar share one mixed analysis picker until dismissed", async () => {
  const dispose = await appFixture();
  let dismiss;
  openResult = new Promise((resolve) => (dismiss = resolve));
  try {
    click(root.querySelector(".dropzone"));
    click(root.querySelector(".dropzone"));
    click(button("Add titles…"));
    const pickers = () => calls.filter(([command]) => command === "pick_audio_targets");
    assert.deepEqual(pickers(), [["pick_audio_targets", { analyze: true }]]);
    dismiss(null);
    await tick();
    assert.equal(calls.some(([command]) => command === "analyze_paths"), false);

    openResult = ["/fixture", "/another/file.flac"];
    click(button("Analyze files or folders"));
    await tick();
    assert.equal(pickers().length, 2);
    assert.equal(folderDialogs, 0);
    assert.deepEqual(calls.find(([command]) => command === "analyze_paths")?.[1].targets, [
      "/fixture",
      "/another/file.flac",
    ]);
  } finally {
    dismiss(null);
    dispose();
    await tick();
  }
});

test("the native Analyze Folders menu forwards multiple directories to analysis", async () => {
  const dispose = await appFixture();
  try {
    openResult = ["/first-album", "/second-album"];
    menu("analyze_folders");
    await tick();
    assert.equal(folderDialogs, 1);
    assert.deepEqual(calls.find(([command]) => command === "analyze_paths")?.[1].targets, openResult);
  } finally {
    dispose();
    await tick();
  }
});

test("a single result uses the singular and a failed decode has no fabricated duration", async () => {
  const dispose = await inspectionFixture({ fileCount: 1 });
  try {
    Object.assign(files[0], {
      format: "", codec: null, duration_secs: 0, channels: 0, sample_rate: 0,
      error: "Incomplete final frame",
    });
    await drop(["/fixture"]);
    assert.equal(root.querySelector(".results-head .count").textContent.trim(), "1 file");
    assert.doesNotMatch(root.querySelector(".footer-stats").textContent, /0:00/);
    click(button("Full analysis"));
    await tick();
    const body = root.querySelector(".track-body");
    assert.match(body.textContent, /Analysis failed.*Incomplete final frame/);
    assert.doesNotMatch(body.querySelector(".inspect-line").textContent, /Container:|0:00/);
  } finally {
    dispose();
    await tick();
  }
});

test("the footer distinguishes a partial duration from a complete total", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    files[0].duration_secs = 65;
    Object.assign(files[1], { duration_secs: 0, error: "Incomplete final frame" });
    await drop(["/fixture"]);
    assert.match(root.querySelector(".footer-stats").textContent, /^≥ 1:05 · /);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    assert.match(root.querySelector(".footer-stats-selected").textContent, /· 1 · 1:05 · /);
  } finally {
    dispose();
    await tick();
  }
});

test("the analysis screen shows stages, workers, an estimate and findings as files finish", async () => {
  const dispose = await appFixture({ fileCount: 3 });
  let finishAnalysis;
  analysisGate = new Promise((resolve) => (finishAnalysis = resolve));
  const send = async (name, payload) => {
    for (const listener of listeners.get(name) ?? []) listener({ payload: structuredClone(payload) });
    await tick();
  };
  const status = {
    phase: "analyzing",
    root: "/fixture",
    found: 4,
    skipped: 1,
    scan_ms: 800,
    total: 3,
    total_bytes: 3_000_000,
    done: 0,
    done_bytes: 0,
    elapsed_ms: 1_000,
    threads: 2,
    active: [
      { index: 1, file: "B / Track.flac", stage: "probing", elapsed_ms: 4_200, size_bytes: 2_000_000 },
      { index: 0, file: "A / Track.flac", stage: "transcoding_search", elapsed_ms: 500, size_bytes: 1_000_000 },
    ],
  };
  try {
    await drop(["/fixture"]);
    await send("analyze://status", { ...status, phase: "scanning", active: [] });
    assert.match(root.querySelector(".analysis-dashboard h2").textContent, /Scanning folders/);

    await send("analyze://status", status);
    const text = () => root.querySelector(".analysis-dashboard").textContent;
    assert.match(text(), /Reusing earlier results/);
    assert.match(text(), /A \/ Track\.flac.*Transcoding search/);
    assert.match(text(), /estimating…/);
    assert.match(text(), /found 4 audio files/);
    assert.match(root.querySelector(".analysis-problems").textContent, /Nothing so far/);
    assert.equal(root.querySelector(".analysis-incomplete"), null);
    const activeRows = () => [...root.querySelectorAll(".analysis-active tbody tr")];
    const names = () => activeRows().map((row) => row.cells[0].textContent);
    assert.deepEqual(names(), ["A / Track.flac", "B / Track.flac"]);
    const first = activeRows()[0];

    const updated = status.active.map((file) =>
      file.index === 0 ? { ...file, elapsed_ms: 5_300 } : { ...file, stage: "decoding" },
    );
    const speed = () =>
      [...root.querySelectorAll(".analysis-tile")]
        .find((tile) => tile.querySelector(".analysis-card-title").textContent === "Speed")
        .querySelector(".analysis-muted").textContent;
    assert.match(speed(), /up to 2 threads$/);
    await send("analyze://status", { ...status, threads: 1, active: updated.reverse() });
    assert.match(speed(), /up to 1 thread$/);
    assert.deepEqual(names(), ["A / Track.flac", "B / Track.flac"]);
    assert.equal(activeRows()[0], first, "updates preserve the mounted row");
    assert.match(activeRows()[1].textContent, /Decoding and measuring/);

    await send("analyze://file", {
      file: { ...files[0], lattice_score: 0.01, fake_stereo: true, flac_md5: { state: "Mismatch" } },
      elapsed_ms: 1_500,
    });
    await send("analyze://file", { file: { ...files[1], sample_rate: 192000 }, elapsed_ms: 1_800 });
    await send("analyze://status", { ...status, done: 1, done_bytes: 2_000_000, elapsed_ms: 20_800 });
    assert.match(speed(), /up to 2 threads$/);
    await send("analyze://progress", { current: 1, total: 3, file: "Second track.flac" });
    assert.equal(root.querySelector(".analysis-bar").style.width, "67%");
    assert.equal(calls.findLast(([name]) => name === "set_dock_status")[1].progress, 67);
    assert.match(text(), /less than a minute left/);
    const review = root.querySelector(".analysis-problems").textContent;
    assert.match(review, /Track 0\.flac.*FLAC MD5 mismatch.*Nearly identical stereo channels/);
    assert.doesNotMatch(review, /Track 1/);
    assert.match(root.querySelector(".analysis-incomplete").textContent, /unsupported rate\s*1 file/);
    assert.equal(root.querySelectorAll(".analysis-log-line").length, 5);

    finishAnalysis();
    await tick();
    assert.equal(root.querySelector(".analysis-dashboard"), null);
  } finally {
    finishAnalysis();
    dispose();
    await tick();
  }
});

test("import includes track LUFS in JSON and leaves album loudness to the menu", async () => {
  const dispose = await appFixture();
  try {
    await measureAlbums();
    assert.match(root.querySelector(".toast").textContent, /Add tracks/);
    files = files.map((file, index) => ({ ...file, integrated_lufs: -12 - index }));
    await drop(["/fixture"]);
    assert.equal(root.querySelector(".progress"), null);
    assert.equal(calls.some(([name]) => name === "measure_album_loudness"), false);
    assert.equal(calls.find(([name]) => name === "analyze_paths")[1].onUpdate, undefined);
    saveResult = "/fixture/report.csv";
    click(button("Save…"));
    await tick();
    const exported = calls.find(([name]) => name === "save_report_json")[1].report;
    assert.deepEqual(exported.files.map((file) => file.integrated_lufs), [-12, -13, -14]);
    assert.ok(exported.files.every((file) => file.album_loudness == null));
  } finally {
    dispose();
    await tick();
  }
});

test("the album menu captures the selection and saves completed albums even after cancellation", async () => {
  const dispose = await appFixture();
  let finishAlbum;
  albumGate = new Promise((resolve) => (finishAlbum = resolve));
  const measured = {
    version: 1,
    files: files.slice(0, 2).map((file) => ({ path: file.path })),
    measurement: { integrated_lufs: -17, true_peak: 0.6 },
  };
  const albumCells = () => {
    const headers = [...root.querySelectorAll(".results th")];
    const column = headers.findIndex((header) => header.textContent.trim() === "Album LUFS");
    assert.ok(column >= 0);
    return [...root.querySelectorAll("tr[data-path]")].map((row) => row.cells[column].textContent);
  };
  try {
    await drop(["/fixture"]);
    assert.deepEqual(albumCells(), ["—", "—", "—"]);
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    await measureAlbums();
    const request = calls.find(([name]) => name === "measure_album_loudness")[1];
    assert.deepEqual(request.selected, [files[1].path]);
    assert.deepEqual(request.listed.map((file) => file.path), files.map((file) => file.path));
    request.onProgress.onmessage({ position: 1, total: 2, album: "Album One" });
    assert.match(root.querySelector("#progress-text").textContent, /1\/2.*Album One/);
    assert.equal(root.querySelector(".progress .spinner"), null);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);

    await measureAlbums();
    assert.equal(calls.filter(([name]) => name === "measure_album_loudness").length, 1);
    request.onProgress.onmessage({ position: 2, total: 2, album: "Album Two" });
    assert.match(root.querySelector("#progress-text").textContent, /2\/2.*Album Two/);
    click(button("Cancel album measurement"));
    assert.ok(calls.some(([name]) => name === "cancel_task"));
    albumResult = {
      album_updates: { [files[0].path]: measured },
      measured: 1,
      errors: [],
      cancelled: true,
    };
    finishAlbum();
    await tick();
    assert.equal(root.querySelector(".progress"), null);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);
    assert.match(root.querySelector(".toast").textContent, /Album loudness cancelled.*Available for 1 album/);
    assert.deepEqual(albumCells(), ["-17.0", "-17.0", "—"]);

    request.onProgress.onmessage({ position: 2, total: 2, album: "Retired" });
    assert.equal(root.querySelector(".progress"), null);
    saveResult = "/fixture/measured.csv";
    click(button("Save…"));
    await tick();
    const saved = calls.find(([name]) => name === "save_report_json")[1].report.files;
    assert.deepEqual(saved[0].album_loudness, measured);
    assert.ok(saved.slice(1).every((file) => file.album_loudness == null));
    files = saved;
    await drop(["/fixture/measured.json"]);
    assert.deepEqual(albumCells(), ["-17.0", "-17.0", "—"]);
    input(root.querySelector('input[placeholder="Filter…"]'), "-17.0 album lufs");
    assert.deepEqual(albumCells(), ["-17.0", "-17.0"]);
  } finally {
    finishAlbum();
    dispose();
    await tick();
  }
});

test("tracks stay selectable by mouse, keyboard and toolbar during album loudness", async () => {
  const dispose = await appFixture();
  let finishAlbum;
  albumGate = new Promise((resolve) => (finishAlbum = resolve));
  const selected = () => [...root.querySelectorAll("tr.selected")].map((row) => row.dataset.path);
  try {
    await drop(["/fixture"]);
    await measureAlbums();
    const [request] = calls.filter(([name]) => name === "measure_album_loudness");
    request[1].onProgress.onmessage({ position: 1, total: 1, album: "Album" });
    const table = root.querySelector(".results");
    const rows = table.querySelectorAll("tr[data-path]");
    assert.equal(table.hasAttribute("inert"), false);
    assert.equal(button("Select all tracks").disabled, false);
    click(button("Select all tracks"));
    assert.deepEqual(selected(), files.map((file) => file.path));
    click(button("Deselect all"));
    click(rows[0].querySelector(".fname"));
    assert.deepEqual(selected(), [files[0].path]);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    assert.deepEqual(selected(), [files[1].path]);

    await tick();
    const title = root.querySelector(".tag-panel input");
    assert.ok(title, "selection opens the tags");
    assert.equal(rows[1].querySelector(".play-btn").disabled, true);
    assert.equal(rows[1].querySelector(".rowdel button").disabled, true);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    assert.equal(table.querySelectorAll("tr[data-path]").length, files.length);
    enableTagEditing();
    const titleInput = [...root.querySelectorAll(".tag-panel input")].find((item) => item.value === tag.title);
    assert.ok(titleInput, "title is loaded");
    input(titleInput, "Pending title");
    assert.equal(root.querySelector(".tag-panel-actions button:last-child").disabled, true);

    finishAlbum();
    await tick();
    assert.equal(root.querySelector(".progress"), null);
    assert.deepEqual(selected(), [files[1].path]);
    assert.equal(titleInput.value, "Pending title");
    assert.equal(root.querySelector(".tag-panel-actions button:last-child").disabled, false);
  } finally {
    finishAlbum();
    dispose();
    await tick();
  }
});

test("an empty folder reports that it contains no supported audio", async () => {
  const dispose = await appFixture({ fileCount: 0 });
  try {
    await drop(["/empty"]);
    assert.equal(root.querySelector(".progress"), null);
    assert.match(root.querySelector(".toast").textContent, /No supported audio files found/);
  } finally {
    dispose();
    await tick();
  }
});

test("an import failure leaves already analyzed tracks visible", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    analysisResult = new Error("Cannot open the next folder");
    await drop(["/another-folder"]);
    assert.equal(root.querySelector(".progress"), null);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);
    assert.match(root.querySelector('[role="alert"]').textContent, /Cannot open the next folder/);
  } finally {
    dispose();
    await tick();
  }
});

test("a failed cancellation restores the control and a final import error stays visible", async () => {
  const dispose = await appFixture();
  let finishAnalysis, rejectCancellation;
  analysisGate = new Promise((resolve) => (finishAnalysis = resolve));
  cancelGate = new Promise((_, reject) => (rejectCancellation = reject));
  try {
    await drop(["/fixture"]);
    click(button("Cancel"));
    rejectCancellation(new Error("Cancellation bridge failed"));
    await tick();
    assert.equal(button("Cancel").disabled, false);
    assert.equal(root.querySelector("#progress-text").textContent, "Analyzing…");
    assert.match(root.querySelector(".toast").textContent, /Cancellation bridge failed/);

    cancelGate = Promise.resolve();
    click(button("Cancel"));
    analysisResult = new Error("The scan worker failed");
    finishAnalysis();
    await tick();
    assert.match(root.querySelector('[role="alert"]').textContent, /The scan worker failed/);
  } finally {
    finishAnalysis();
    dispose();
    await tick();
  }
});

test("another import waits for the preceding cancellation request to settle", async () => {
  const dispose = await appFixture();
  let finishAnalysis, acknowledgeCancellation;
  analysisGate = new Promise((resolve) => (finishAnalysis = resolve));
  cancelGate = new Promise((resolve) => (acknowledgeCancellation = resolve));
  try {
    await drop(["/fixture"]);
    click(button("Cancel"));
    finishAnalysis();
    await tick();
    assert.equal(button("Add titles…").disabled, true);
    await drop(["/fixture"]);
    assert.equal(calls.filter(([command]) => command === "analyze_paths").length, 1);

    acknowledgeCancellation();
    await tick();
    assert.equal(button("Add titles…").disabled, false);
    await drop(["/fixture"]);
    assert.equal(calls.filter(([command]) => command === "analyze_paths").length, 2);
  } finally {
    finishAnalysis();
    acknowledgeCancellation();
    dispose();
    await tick();
  }
});

test("opening a saved report does not offer a cancellation button for another task", async () => {
  const dispose = await appFixture();
  let finishReport;
  reportGate = new Promise((resolve) => (finishReport = resolve));
  try {
    await drop(["/fixture/report.json"]);
    assert.equal(root.querySelector("#progress-text").textContent, "Loading report…");
    assert.equal(button("Cancel"), undefined);
    finishReport();
    await tick();
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);
  } finally {
    finishReport();
    dispose();
    await tick();
  }
});

test("a rejected saved report keeps the listing and the import error visible", async () => {
  const dispose = await appFixture();
  let rejectReport;
  try {
    await drop(["/fixture"]);
    reportGate = new Promise((_, reject) => (rejectReport = reject));
    await drop(["/invalid.json"]);
    rejectReport(new Error("Invalid FlacCompagnon report"));
    await tick();
    assert.match(root.querySelector('[role="alert"]').textContent, /Invalid FlacCompagnon report/);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);

    reportGate = undefined;
    await drop(["/fixture/report.json"]);
    assert.equal(root.querySelector('[role="alert"]'), null);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);
  } finally {
    dispose();
    await tick();
  }
});

test("a failed first import explains the empty list and a retry clears the error", async () => {
  const dispose = await appFixture();
  try {
    analysisResult = new Error("No supported audio files found.");
    await drop(["/fixture"]);
    assert.match(root.querySelector('[role="alert"]').textContent, /No supported audio files/);
    assert.match(root.textContent, /Drop files or folders here/);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 0);

    analysisResult = undefined;
    await drop(["/fixture"]);
    assert.equal(root.querySelector('[role="alert"]'), null);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);
  } finally {
    dispose();
    await tick();
  }
});

test("DoP and integer output share a compact device refresh action", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    const mode = root.querySelector('select[aria-label="Playback output"]');
    assert.equal(button("Refresh output devices"), undefined);
    for (const output of ["dop", "integer"]) {
      input(mode, output);
      await tick();
      const refresh = button("Refresh output devices");
      assert.ok(refresh?.classList.contains("phemios-icon-compact"), output);
      assert.equal(refresh.textContent.trim(), "", output);
      assert.equal(refresh.disabled, false, output);
      const before = calls.filter(([name]) => name === "playback_devices").length;
      click(refresh);
      await tick();
      assert.equal(calls.filter(([name]) => name === "playback_devices").length, before + 1);
    }
    input(mode, "pcm");
    assert.equal(button("Refresh output devices"), undefined);
    const output = mode.closest(".playback-output-controls");
    const help = output.querySelector(".playback-output-note");
    assert.equal(output.querySelector(".playback-output-confirm input"), null);
    assert.match(help.textContent, /next track start/);
    input(mode, "dop");
    await tick();
    const confirmation = output.querySelector(".playback-output-confirm input");
    assert.ok(confirmation.disabled);
    assert.equal(confirmation.getAttribute("aria-describedby"), help.id);
    assert.match(help.textContent, /DAC level before Play/);
  } finally {
    dispose();
    await tick();
  }
});

test("extending a selection in the filtered table leaves hidden rows untouched", async () => {
  const dispose = await appFixture({ fileCount: 6 });
  try {
    files = files.map((file, index) =>
      index % 2 === 0 ? { ...file, detections: { ...file.detections, lossy: true } } : file,
    );
    await drop(["/fixture"]);
    click(button("Filter lossy tracks"));

    const rows = () => [...root.querySelectorAll("tr[data-path]")];
    click(rows()[0]);
    root.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.ok(button("Remove 2 selected tracks from the list"));
    click(rows()[2], { shiftKey: true });
    click(button("Remove 3 selected tracks from the list"));
    await tick();

    click(button("Filter lossy tracks"));
    assert.deepEqual(
      rows().map((row) => row.dataset.path),
      [files[1].path, files[3].path, files[5].path],
    );
  } finally {
    dispose();
    await tick();
  }
});

test("hidden selections do not disable Play or restrict a single displayed selection", async () => {
  const dispose = await appFixture({ fileCount: 5 });
  try {
    files = files.map((file, index) =>
      index < 2 ? file : { ...file, detections: { ...file.detections, lossy: true } },
    );
    await drop(["/fixture"]);
    const rows = () => [...root.querySelectorAll("tr[data-path]")];
    click(rows()[0]);
    click(rows()[1], { ctrlKey: true });
    click(button("Filter lossy tracks"));

    const plays = () => calls.filter(([name]) => name === "play_track").map(([, args]) => args.path);
    assert.equal(button("Play").disabled, false);
    click(button("Play"));
    await tick();
    assert.deepEqual(plays(), [files[2].path]);
    click(rows()[0].querySelector(".play-btn"));
    await tick();

    click(rows()[1], { ctrlKey: true });
    click(button("Play"));
    await tick();
    assert.deepEqual(plays(), [files[2].path, files[3].path]);
    assert.equal(button("Next track").disabled, false);
    click(button("Next track"));
    await tick();
    assert.deepEqual(plays(), [files[2].path, files[3].path, files[4].path]);
  } finally {
    dispose();
  }
});

test("playing a row outside a multi-selection can advance through the table", async () => {
  const dispose = await appFixture({ fileCount: 4 });
  try {
    await drop(["/fixture"]);
    const rows = [...root.querySelectorAll("tr[data-path]")];
    click(rows[0]);
    click(rows[3], { ctrlKey: true });
    click(rows[1].querySelector(".play-btn"));
    await tick();

    const plays = () => calls.filter(([name]) => name === "play_track").map(([, args]) => args.path);
    assert.deepEqual(plays(), [files[1].path]);
    assert.equal(button("Next track").disabled, false);
    for (const listener of listeners.get("playback://finished") ?? []) {
      listener({ payload: { request_id: 42 } });
    }
    await tick();
    assert.deepEqual(plays(), [files[1].path, files[2].path]);
  } finally {
    dispose();
  }
});

test("PDF chart generation shows live columns and restores the table after cancellation", async (t) => {
  const dispose = await inspectionFixture();
  const invoke = native.invoke.bind(native);
  let finish, preview;
  const gate = new Promise((resolve) => (finish = resolve));
  t.mock.method(native, "invoke", async (cmd, args) => {
    if (cmd !== "save_pdf_report") return invoke(cmd, args);
    preview = args.preview;
    return gate;
  });
  const panel = () => root.querySelector(".batch-preview");
  try {
    await drop(["/fixture"]);
    saveResult = "/fixture/report.pdf";
    click(root.querySelector("tr[data-path] .fname"));
    menu("export_pdf");
    await tick();
    preview.onmessage({ file: "Chart.flac" });
    preview.onmessage({ sampleRate: 44100, frames: 44100, width: 4, height: 2 });
    preview.onmessage(new ArrayBuffer(4 + 8));
    assert.match(panel().textContent, /Chart.flac.*25%/);
    preview.onmessage({ file: "Chart.flac", unavailable: true });
    assert.match(panel().textContent, /Charts unavailable · Chart\.flac/);
    assert.equal(panel().querySelector("canvas"), null);
    for (const handle of listeners.get("pdf://progress") ?? []) {
      handle({ payload: { current: 1, total: 1, file: "" } });
    }
    assert.equal(root.querySelector("#progress-text").textContent, "Writing PDF report…");
    assert.equal(root.querySelector(".progress-track"), null);
    click(button("Cancel"));
    finish({ cancelled: true, tracks: 1, without_charts: [] });
    await tick();
    assert.equal(panel(), null);
    assert.ok(button("Full analysis"));
    assert.match(root.textContent, /PDF report cancelled/);
  } finally {
    finish();
    dispose();
    await tick();
  }
});

test("File Export PDF sends one selected track and prompts only with a selection", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    saveResult = "/fixture/report.pdf";
    menu("export_pdf");
    await tick();
    assert.equal(lastSaveOptions, undefined);

    click(root.querySelector("tr[data-path] .fname"));
    menu("export_pdf");
    await tick();
    const [report] = calls.filter(([command]) => command === "save_pdf_report");
    assert.ok(report, "the native Export command must generate a PDF");
    assert.deepEqual(report[1].tracks.map(({ file }) => file.path), [files[0].path]);
    assert.match(lastSaveOptions.defaultPath, /\.pdf$/);
  } finally {
    dispose();
  }
});

test("row menu PDF exports the selected tracks or just the other clicked track", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    saveResult = "/fixture/report.pdf";
    const rows = [...root.querySelectorAll("tr[data-path]")];
    const open = (row) =>
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const exportReport = () => click(button("Generate PDF…"));
    const reportedPaths = () =>
      calls
        .filter(([command]) => command === "save_pdf_report")
        .map(([, args]) => args.tracks.map(({ file }) => file.path));

    click(rows[1].querySelector(".fname"));
    click(rows[0].querySelector(".fname"), { ctrlKey: true });
    open(rows[1]);
    exportReport();
    await tick();
    assert.deepEqual(reportedPaths(), [[files[0].path, files[1].path]]);

    open(rows[2]);
    exportReport();
    await tick();
    assert.deepEqual(reportedPaths(), [[files[0].path, files[1].path], [files[2].path]]);
  } finally {
    dispose();
  }
});

test("the row menu offers Compare only for two visible selected tracks", async () => {
  const dispose = await appFixture();
  try {
    files = files.map((file, index) =>
      index < 2 ? { ...file, detections: { ...file.detections, lossy: true } } : file,
    );
    await drop(["/fixture"]);
    const rows = [...root.querySelectorAll("tr[data-path]")];
    const open = (row) =>
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const close = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    const compare = () => button("Compare Two Selected Files…");

    open(rows[1]);
    assert.ok(root.querySelector(".row-menu"));
    assert.equal(compare(), undefined);
    close();

    click(rows[0], { ctrlKey: true });
    open(rows[1]);
    click(compare());
    assert.equal(root.querySelector(".row-menu"), null);
    assert.deepEqual(
      [...root.querySelectorAll(".compare-file strong")].map((name) => name.textContent),
      [files[0].file_name, files[1].file_name],
    );
    close();

    open(rows[2]);
    assert.equal(compare(), undefined);
    close();

    click(rows[0], { ctrlKey: true });
    click(rows[1], { ctrlKey: true });
    open(rows[0]);
    assert.equal(compare(), undefined);
    close();

    click(button("Filter lossy tracks"));
    open(root.querySelector("tr[data-path]"));
    assert.ok(compare());
  } finally {
    dispose();
  }
});

test("the row menu stops the clicked active track and offers Play for other tracks", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    await drop(["/fixture"]);
    const rows = [...root.querySelectorAll("tr[data-path]")];
    const open = (row) => row.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    }));
    const item = (label) => [...root.querySelectorAll(".row-menu [role=menuitem]")]
      .find((button) => button.firstElementChild.textContent === label);

    click(rows[0]);
    click(rows[1], { ctrlKey: true });
    click(rows[0].querySelector(".play-btn"));
    await tick();
    open(rows[1]);
    assert.ok(item("Play"));
    assert.equal(item("Stop"), undefined);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(root.querySelector(".row-menu"), null);

    open(rows[0]);
    const stops = () => calls.filter(([command]) => command === "stop_playback").length;
    const before = stops();
    click(item("Stop"));
    await tick();
    assert.equal(stops(), before + 1);
    assert.deepEqual(calls.filter(([command]) => command === "play_track").map(([, args]) => args.path),
      [rows[0].dataset.path]);
    open(rows[0]);
    assert.ok(item("Play"));
  } finally {
    dispose();
    await tick();
  }
});

test("the row menu names the platform file browser and shows its keyboard shortcuts", async (t) => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    const row = root.querySelector("tr[data-path]");
    const menuItems = () => [...root.querySelectorAll(".row-menu [role=menuitem]")];
    const platforms = [
      ["Macintosh", "Show in Finder⇧⌘R", "⌥⌘C"],
      ["Windows", "Show in File ExplorerCtrl+Shift+R", "Ctrl+Alt+C"],
      ["Linux", "Show in FolderCtrl+Shift+R", "Ctrl+Alt+C"],
    ];
    for (const [agent, reveal, copy] of platforms) {
      const ua = t.mock.getter(window.navigator, "userAgent", () => agent);
      try {
        row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        assert.ok(menuItems().some((item) => item.textContent === reveal), reveal);
        assert.ok(menuItems().some((item) => item.textContent.endsWith(copy)), copy);
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      } finally {
        ua.mock.restore();
      }
    }
  } finally {
    dispose();
    await tick();
  }
});

test("right-clicking a different track protects the open tag draft", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    await drop(["/fixture"]);
    const rows = [...root.querySelectorAll("tr[data-path]")];
    click(rows[0].querySelector(".fname"));
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(title, "Unsaved");
    rows[1].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await tick();

    assert.ok(button("Discard"));
    assert.equal(root.querySelector(".row-menu"), null);
    click(button("Cancel"));
    await tick();
    assert.equal(title.value, "Unsaved");
    assert.equal(root.querySelector("tr.selected").dataset.path, rows[0].dataset.path);
  } finally {
    dispose();
    await tick();
  }
});

test("Copy Paths keeps table order when the webview needs the clipboard fallback", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  const previousCopy = document.execCommand;
  let copied;
  document.execCommand = (command) => {
    assert.equal(command, "copy");
    copied = document.querySelector('textarea[aria-hidden="true"]').value;
    return true;
  };
  try {
    await drop(["/fixture"]);
    const rows = [...root.querySelectorAll("tr[data-path]")];
    click(rows[1]);
    click(rows[0], { ctrlKey: true });
    rows[1].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const copy = [...root.querySelectorAll(".row-menu [role=menuitem]")]
      .find((item) => item.firstElementChild.textContent === "Copy Paths");
    click(copy);
    await tick();
    assert.equal(copied, rows.map((row) => row.dataset.path).join("\n"));
  } finally {
    document.execCommand = previousCopy;
    dispose();
    await tick();
  }
});

test("an unreadable file shows its error across the measurement columns", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    files = [{ ...files[0], error: "decode error" }, files[1]];
    await drop(["/fixture"]);
    const row = root.querySelector(`tr[data-path="${files[0].path}"]`);
    assert.equal(row.querySelector(".verdict"), null);
    assert.match(row.querySelector(".c-bad").textContent, /decode error/);
    const cells = (tr) =>
      [...tr.children].reduce((sum, td) => sum + Number(td.getAttribute("colspan") ?? 1), 0);
    assert.equal(cells(row), cells(root.querySelector(`tr[data-path="${files[1].path}"]`)));
  } finally {
    dispose();
  }
});

test("the results funnel follows the three selection buttons in the toolbar", async () => {
  const dispose = await appFixture();
  try {
    const group = root.querySelector(".topbar-selection-actions");
    const selection = [...group.querySelectorAll("button")];
    const tools = [...root.querySelectorAll(".topbar .topbar-toolbtn")];
    assert.equal(selection.length, 3);
    selection.forEach((control, index) => assert.equal(tools[index], control));
    assert.equal(tools[3], button("Filter results"));
  } finally {
    dispose();
  }
});

test("the results filter menu includes tracks matching either selected filter without changing the table columns", async () => {
  const dispose = await appFixture({ fileCount: 4 });
  try {
    files[0].lattice_score = 0.01;
    files[1].sample_rate = 192000;
    files[2].sample_rate = 192000;
    files[2].detections.upsampling = true;
    files[3].lattice_score = 0.01;
    files[3].flac_md5 = { state: "Mismatch" };
    missingFixtures.add(files[0].path);
    await drop(["/fixture/report.json"]);
    const rows = () => [...root.querySelectorAll("tr[data-path]")];
    const paths = () => rows().map((row) => row.dataset.path);
    const headers = () => [...root.querySelectorAll(".results th")].map((th) => th.textContent.trim());
    assert.ok(headers().includes("Detections") && headers().includes("MD5"));
    assert.equal(headers().includes("Verdict"), false);
    assert.equal(headers().includes("Checks"), false);
    root.querySelector(".results thead").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    const checks = [...root.querySelectorAll(".column-menu label")].find((label) => label.textContent.trim() === "Checks");
    const checksCheckbox = checks.querySelector("input");
    assert.equal(checksCheckbox.checked, false);
    click(checksCheckbox);
    click(root.querySelector(".column-menu-backdrop"));
    assert.equal(headers().includes("Checks"), true);
    assert.match(rows()[0].textContent, /✓ OK/);
    assert.match(rows()[0].querySelector(".detections").textContent, /Clean/);
    assert.match(rows()[1].querySelector('[title^="The AAC/MP3 signature search"]').title, /192 kHz/);
    assert.match(rows()[2].querySelector(".detections").textContent, /Upsampled/);
    assert.doesNotMatch(root.querySelector(".results-head").textContent, /To review|Incomplete checks|Checks without results/);
    const filterButton = button("Filter results");
    const badge = () => filterButton.querySelector(".result-filter-badge")?.textContent;
    assert.equal(badge(), undefined);
    const panel = document.getElementById(filterButton.getAttribute("aria-controls"));
    const search = root.querySelector('input[placeholder="Filter…"]');
    assert.equal(panel.hidden, true);
    click(filterButton);
    assert.equal(filterButton.getAttribute("aria-expanded"), "true");
    assert.equal(panel.hidden, false);
    const [review, incomplete, missing] = panel.querySelectorAll('input[type="checkbox"]');
    assert.match(review.parentElement.textContent, /To review\s*2/);
    assert.match(incomplete.parentElement.textContent, /Checks without results\s*2/);
    assert.match(missing.parentElement.textContent, /Missing files\s*1/);
    const clear = button("Clear filters");
    assert.equal(clear.disabled, true);

    click(review);
    assert.equal(review.checked, true);
    assert.equal(badge(), "1");
    assert.deepEqual(paths(), [files[2].path, files[3].path]);
    click(incomplete);
    assert.equal(incomplete.checked, true);
    assert.equal(badge(), "2");
    assert.deepEqual(paths(), [files[1].path, files[2].path, files[3].path]);
    click(missing);
    assert.equal(badge(), "3");
    assert.deepEqual(paths(), files.map((file) => file.path));
    click(missing);
    incomplete.focus();
    incomplete.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(panel.hidden, true);
    assert.equal(filterButton.getAttribute("aria-expanded"), "false");
    assert.equal(document.activeElement, filterButton);
    assert.ok(filterButton.classList.contains("result-filter-active"));

    click(filterButton);
    assert.ok(review.checked && incomplete.checked);
    search.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    assert.equal(panel.hidden, true);
    input(search, "Track 1");
    await tick();
    assert.deepEqual(paths(), [files[1].path]);
    input(search, "Track 3");
    await tick();
    assert.deepEqual(paths(), [files[3].path]);
    input(search, "");
    click(filterButton);
    click(review);
    assert.deepEqual(paths(), [files[1].path, files[2].path]);
    click(incomplete);
    assert.equal(incomplete.checked, false);
    assert.equal(filterButton.classList.contains("result-filter-active"), false);
    assert.equal(badge(), undefined);
    await tick();
    assert.deepEqual(paths(), files.map((file) => file.path));

    click(missing);
    assert.deepEqual(paths(), [files[0].path]);
    search.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    missingFixtures.delete(files[0].path);
    missingFixtures.add(files[3].path);
    click(button("Check that every listed file is still on disk"));
    await tick();
    assert.deepEqual(paths(), [files[3].path]);
    input(search, "Track 1");
    await tick();
    assert.deepEqual(paths(), []);
    click(filterButton);
    assert.equal(clear.disabled, false);
    click(clear);
    assert.equal(panel.hidden, true);
    assert.equal(document.activeElement, filterButton);
    assert.equal(badge(), undefined);
    assert.ok(!review.checked && !incomplete.checked && !missing.checked);
    assert.equal(search.value, "Track 1");
    assert.deepEqual(paths(), [files[1].path]);
  } finally {
    dispose();
  }
});

test("the first sort click after dragging a column to another header takes effect", async () => {
  const dispose = await appFixture();
  const originalHitTest = document.elementFromPoint;
  try {
    await drop(["/fixture"]);
    const header = (key) => root.querySelector(`thead th[data-col-key="${key}"]`);
    const format = header("format");
    document.elementFromPoint = () => format;
    header("rate").querySelector("button").dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 100 }),
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    format.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 10 }));
    assert.equal(header("rate").classList.contains("col-dragging"), true);
    format.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 10 }));
    assert.equal(root.querySelector("thead th[data-col-key]").dataset.colKey, "rate");
    assert.equal(header("rate").hasAttribute("aria-sort"), false);
    assert.equal(root.querySelector('thead th[aria-sort="other"]').textContent.trim(), "File");

    const rateButton = header("rate").querySelector("button");
    rateButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    rateButton.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    click(rateButton, { detail: 1 });
    assert.equal(header("rate").getAttribute("aria-sort"), "ascending");
    click(rateButton);
    assert.equal(header("rate").getAttribute("aria-sort"), "descending");
  } finally {
    document.elementFromPoint = originalHitTest;
    dispose();
  }
});

test("a Signal timestamp opens the waveform around the reported event", async () => {
  const dispose = await inspectionFixture();
  const prototype = document.defaultView.HTMLElement.prototype;
  const previous = prototype.scrollIntoView;
  const scrolled = [];
  prototype.scrollIntoView = function () { scrolled.push(this); };
  try {
    localStorage.setItem("resultColumns", JSON.stringify({ order: ["signal"], hidden: [] }));
    files[0].discontinuities = {
      clicks: { count: 0, events: [] },
      dropouts: { count: 1, events: [{ start_secs: 102, duration_secs: 0.1, channel: 1 }] },
    };
    await drop(["/fixture"]);
    click(button("Possible dropout · 1:42.000"));
    await new Promise((resolve) => setTimeout(resolve, 350));
    assert.match(root.querySelector(".track-inspector h2").textContent, /Track 0/);
    assert.ok(scrolled.includes(root.querySelector(".track-inspector .reader-audio")));
    const waveform = calls.filter(([name]) => name === "inspection_waveform");
    assert.ok(waveform.some(([, args]) => args.start < 102 && args.start > 101 && args.end > 102 && args.end < 103));
    assert.equal(calls.some(([name]) => name === "play_track"), false);
  } finally {
    if (previous) prototype.scrollIntoView = previous;
    else delete prototype.scrollIntoView;
    dispose();
    await tick();
  }
});

test("timed analysis labels are static and the Inspect panel can still open their markers", async () => {
  const dispose = await inspectionFixture();
  const inspector = () => root.querySelector(".track-inspector");
  const waves = () => calls
    .filter(([name]) => name === "inspection_waveform").map(([, args]) => args);
  try {
    files[0].discontinuities = {
      clicks: { count: 1, events: [{ start_secs: 45, duration_secs: 0.001, channel: 1 }] },
      dropouts: { count: 1, events: [{ start_secs: 102, duration_secs: 0.1, channel: 1 }] },
    };
    files[1].lattice_score = 0.001;
    files[2].error = "Incomplete final frame";
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();

    click(button("Simple"));
    assert.equal(inspector().querySelector(".inspect-desk"), null);
    const line = inspector().querySelector(".inspect-analysis-line");
    const possibleClick = [...line.querySelectorAll(".inspect-analysis-status")]
      .find((status) => status.textContent.includes("Possible click · 0:45.000"));
    assert.ok(possibleClick);
    assert.equal(line.querySelector("button"), null);
    click(possibleClick);
    assert.equal(inspector().querySelector(".inspect-desk"), null);
    assert.equal(inspector().querySelector(".inspect-report").open, false);

    click(button("Advanced"));
    await new Promise((resolve) => setTimeout(resolve, 350));
    const finding = [...inspector().querySelectorAll(".inspect-side button")]
      .find((item) => item.textContent.includes("Possible dropout"));
    click(finding);
    assert.ok(Number(inspector().querySelector('.inspect-player input[type="range"]').min) > 101);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.ok(waves().some(({ start, end }) => start > 101 && start < 102 && end > 102 && end < 103));
    assert.equal(calls.some(([name]) => name === "play_track"), false);

    click(button("Inspect next track"));
    assert.equal(inspector().querySelector(".inspect-analysis-line, .inspect-analysis"), null);
    click(button("Inspect next track"));
    const blockingError = inspector().querySelector('.inspect-analysis[role="alert"]');
    assert.match(blockingError.textContent, /Analysis failed.*Incomplete final frame/);
    assert.equal(inspector().querySelector(".inspect-analysis-line"), null);
  } finally {
    dispose();
    await tick();
  }
});

test("the advanced waveform shows the visible end before Loop and can clear the zoom", async (t) => {
  t.mock.method(ResizeObserver.prototype, "observe", function (element) {
    if (!element.matches(".inspect-plot canvas")) return;
    Object.defineProperties(element, {
      clientWidth: { value: 400 },
      clientHeight: { value: 100 },
    });
    this.resize();
  });
  const dispose = await inspectionFixture();
  try {
    await drop(["/fixture"]);
    click(button("Full analysis"));
    await tick();
    click(button("Waveform"));
    await tick();
    const player = root.querySelector(".inspect-player");
    const slider = player.querySelector('input[type="range"]');
    const clear = button("Clear selection");
    assert.equal(clear.disabled, true);
    const loop = button("Loop");
    const endTime = player.querySelector("time");
    assert.equal(slider.nextElementSibling, endTime);
    assert.equal(endTime.nextElementSibling, loop);
    assert.equal(endTime.textContent, "3:00.000");
    assert.ok(loop.classList.contains("phemios-icon-row"));
    click(loop);
    assert.equal(loop.getAttribute("aria-pressed"), "true");
    const start = slider.min;
    const end = slider.max;

    const plot = root.querySelector('canvas[aria-label="Waveform"]');
    plot.setPointerCapture = () => {};
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 100 });
    const pointer = (type, x) => plot.dispatchEvent(new dom.window.PointerEvent(type, {
      bubbles: true, isPrimary: true, pointerId: 1, clientX: x, clientY: 40,
    }));
    click(button("Area"));
    pointer("pointerdown", 50);
    pointer("pointermove", 175);
    pointer("pointerup", 175);
    assert.ok(root.querySelector(".inspect-draft"));
    assert.equal(clear.disabled, false);
    click(clear);
    assert.equal(root.querySelector(".inspect-draft"), null);
    assert.equal(root.querySelector(".inspect-editor"), null);
    assert.equal(document.activeElement, button("Area"));
    assert.deepEqual([slider.min, slider.max], [start, end]);
    assert.equal(loop.getAttribute("aria-pressed"), "true");
    assert.equal(clear.disabled, true);

    pointer("pointerdown", 50);
    pointer("pointermove", 175);
    pointer("pointerup", 175);
    assert.ok(Number(slider.min) > Number(start));
    assert.equal(endTime.textContent, "1:18.750");
    const zoomStart = slider.min;
    root.querySelector(".inspect-overview button").dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    assert.ok(Number(slider.min) > Number(zoomStart));
    assert.equal(endTime.textContent, "1:24.375");
    assert.equal(clear.disabled, false);
    click(clear);
    assert.deepEqual([slider.min, slider.max], [start, end]);
    assert.equal(endTime.textContent, "3:00.000");
    assert.equal(document.activeElement, button("Zoom"));
    assert.equal(button("Clear selection"), clear);
    assert.equal(clear.disabled, true);
  } finally {
    dispose();
    await tick();
  }
});

test("detection badges and the funnel share exclusive and combined filters", async () => {
  const dispose = await appFixture({ fileCount: 7 });
  try {
    files[1].detections.transcoding = true;
    files[1].detections.upscaling = true;
    files[2].detections.upsampling = true;
    files[3].detections.lossy = true;
    files[3].lossy_bandwidth_hint = { audio_bitrate_kbps: 320, cutoff_hz: 16000 };
    files[4].error = "Could not decode";
    files[5].detections.transcoding = true;
    files[6].detections.summary = "Digital silence";

    await drop(["/fixture"]);
    const header = root.querySelector(".topbar");
    assert.ok(header.textContent.includes("Add titles…"));
    assert.doesNotMatch(header.textContent, /Generate Spectrograms|Generate PDF/i);
    assert.ok(button("Add titles…").classList.contains("phemios-button-secondary"));

    const row = (index) => root.querySelector(`tr[data-path="${files[index].path}"]`);
    const shown = () => [...root.querySelectorAll("tr[data-path]")].map((r) => r.dataset.path);
    const funnel = button("Filter results");
    const count = () => funnel.querySelector(".result-filter-badge")?.textContent;
    const panel = document.getElementById(funnel.getAttribute("aria-controls"));
    const checkbox = (label) =>
      [...panel.querySelectorAll("label")]
        .find((item) => item.textContent.trim().startsWith(label))
        ?.querySelector("input");
    const transcoded = () => row(1).querySelector('button[aria-label="Filter by transcoded"]');

    click(row(0).querySelector(".fname"));
    assert.ok(transcoded(), row(1).querySelector(".detections")?.outerHTML);
    click(transcoded());
    assert.deepEqual(shown(), [files[1].path, files[5].path]);
    assert.match(root.querySelector(".summary").textContent, /1 selected/);
    assert.equal(count(), "1");
    assert.equal(transcoded().getAttribute("aria-pressed"), "true");

    click(funnel);
    for (const label of ["Clean", "Transcoded", "Upsampled", "Upscaled", "Lossy", "Bandwidth hint", "Error"]) {
      assert.ok(checkbox(label), label);
    }
    const separator = panel.querySelector("hr");
    assert.equal(separator.previousElementSibling, checkbox("Missing files").closest("label"));
    assert.equal(separator.nextElementSibling, checkbox("Clean").closest("label"));
    assert.equal(checkbox("Transcoded").checked, true);
    click(checkbox("Upsampled"));
    assert.equal(count(), "2");
    assert.deepEqual(shown(), [files[1].path, files[2].path, files[5].path]);
    click(transcoded());
    assert.equal(count(), "1");
    assert.equal(checkbox("Upsampled").checked, false);

    click(transcoded());
    assert.equal(count(), undefined);
    assert.equal(shown().length, files.length);
    click(row(4).querySelector('button[aria-label="Filter by error"]'));
    assert.deepEqual(shown(), [files[4].path]);
    assert.equal(checkbox("Error").checked, true);
    click(button("Clear filters"));
    assert.equal(count(), undefined);
    assert.equal(shown().length, files.length);
    click(row(6).querySelector('button[aria-label="Filter by digital silence"]'));
    assert.deepEqual(shown(), [files[6].path]);
    assert.equal(checkbox("Digital silence").checked, true);
    click(button("Clear filters"));
    assert.equal(row(0).classList.contains("selected"), true);
    assert.equal(document.activeElement, funnel);
  } finally {
    dispose();
    await tick();
  }
});

test("lossy and bandwidth chips filter the table without presenting an authenticity verdict", async () => {
  const dispose = await appFixture({ fileCount: 3 });
  try {
    files = [
      {
        ...files[0],
        codec: "MP3",
        detections: {
          ...files[0].detections,
          summary: "Not analyzed",
          lossy: true,
        },
        lossy_bandwidth_hint: { audio_bitrate_kbps: 320, cutoff_hz: 16000 },
      },
      {
        ...files[1],
        codec: "AAC",
        detections: {
          ...files[1].detections,
          summary: "Not analyzed",
          lossy: true,
        },
      },
      {
        ...files[2],
        detections: {
          ...files[2].detections,
          detail: "Lattice search not applicable at 96 kHz; a lossy source cannot be ruled out.",
        },
      },
    ];
    await drop(["/fixture"]);
    const rows = () => [...root.querySelectorAll("tr[data-path]")];
    assert.match(rows()[0].querySelector(".detections").textContent, /Lossy.*Bandwidth hint/);
    const tooltip = rows()[0].querySelector(".bandwidth-hint").title;
    assert.match(tooltip, /320 kbps audio.*16\.0 kHz/);
    assert.match(tooltip, /Source material, encoder settings, and deliberate filtering/);
    assert.doesNotMatch(rows()[0].querySelector(".detections").textContent, /Clean|Transcoded/);

    click(button("Filter lossy tracks"));
    assert.deepEqual(
      rows().map((row) => row.dataset.path),
      files.slice(0, 2).map((file) => file.path),
    );

    click(button("Filter by bandwidth hint"));
    assert.deepEqual(
      rows().map((row) => row.dataset.path),
      [files[0].path],
    );
    assert.equal(button("Filter by bandwidth hint").getAttribute("aria-pressed"), "true");
    click(button("Filter by bandwidth hint"));
    assert.equal(rows().length, 3);

    const filter = root.querySelector('input[placeholder="Filter…"]');
    input(filter, "Lossy");
    await tick();
    assert.deepEqual(
      rows().map((row) => row.dataset.path),
      files.slice(0, 2).map((file) => file.path),
    );

    input(filter, "bandwidth hints");
    await tick();
    assert.deepEqual(
      rows().map((row) => row.dataset.path),
      [files[0].path],
    );
  } finally {
    dispose();
    await tick();
  }
});

test("reanalyzing a changed track replaces its row and refreshes its tags", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    const previous = files[0];
    const changed = {
      ...previous,
      file_name: "New analysis.flac",
      modified_unix: 1720000000,
      modified_subsec_nanos: 100,
    };
    calls.length = 0;
    analysisResult = {
      report: { root: "/fixture", files: [changed], has_flac: true },
      skipped: 2,
      cancelled: false,
      album_updates: {},
    };
    await drop(["/fixture"]);

    const rows = [...root.querySelectorAll("tr[data-path]")];
    assert.deepEqual(
      rows.map((row) => row.dataset.path),
      files.map((file) => file.path),
    );
    assert.match(rows[0].textContent, /New analysis\.flac/);
    assert.match(root.textContent, /Updated 1 · Added 0/);
    assert.ok(
      calls.some(
        ([command, args]) => command === "read_tags_batch" && args.paths.includes(previous.path),
      ),
    );
  } finally {
    dispose();
    await tick();
  }
});

test("the album menu sends saved evidence for retry and preserves it when a later measurement fails", async () => {
  const dispose = await appFixture();
  try {
    files = [
      { ...files[0], album_loudness: { version: 1, complete: false, error: "Source unavailable" } },
      {
        ...files[1],
        album_loudness: { version: 1, complete: false, files: [{ path: files[1].path }] },
      },
      {
        ...files[2],
        album_loudness: {
          version: 1,
          files: [{ path: "/canonical/album/track.flac" }],
          source_paths: [files[2].path],
          measurement: null,
        },
      },
    ];
    await drop(["/fixture/report.json"]);
    albumResult = { album_updates: {}, measured: 0, errors: ["Album — Source unavailable"], cancelled: false };
    await measureAlbums();

    const request = calls.find(([name]) => name === "measure_album_loudness")[1];
    assert.deepEqual(request.selected, []);
    assert.deepEqual(request.listed.map((track) => track.album_loudness), files.map((file) => file.album_loudness));
    assert.equal(calls.some(([name]) => name === "analyze_paths"), false);
    assert.match(root.querySelector(".toast").textContent, /1 failed.*Source unavailable/);
    saveResult = "/fixture/retained.csv";
    click(button("Save…"));
    await tick();
    const saved = calls.find(([name]) => name === "save_report_json")[1].report.files;
    assert.deepEqual(saved[2].album_loudness, files[2].album_loudness);
  } finally {
    dispose();
    await tick();
  }
});

test("cancelling keeps completed rows and adding the same folder resumes with unlisted tracks", async () => {
  const dispose = await appFixture({ fileCount: 5 });
  let finishAnalysis;
  analysisGate = new Promise((resolve) => (finishAnalysis = resolve));
  try {
    await drop(["/fixture"]);
    click(button("Cancel"));
    assert.ok(calls.some(([name]) => name === "cancel_task"));
    analysisResult = {
      report: { root: "/fixture", files: [files[0], files[2]], has_flac: true },
      skipped: 0,
      cancelled: true,
      album_updates: {},
    };
    finishAnalysis();
    await tick();
    const rows = () => [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path);
    assert.deepEqual(rows(), [files[0].path, files[2].path]);
    assert.match(root.textContent, /Analysis cancelled — kept 2 files from this scan/);

    analysisResult = undefined;
    await drop(["/fixture"]);
    const scans = calls.filter(([name]) => name === "analyze_paths");
    assert.deepEqual(
      scans[1][1].listed.map((file) => file.path),
      [files[0].path, files[2].path],
    );
    assert.deepEqual(
      rows(),
      files.map((file) => file.path),
    );
    assert.match(root.textContent, /Added 3 files/);

    await drop(["/fixture"]);
    assert.equal(rows().length, 5);
    assert.match(root.textContent, /All 5 files are already in the list/);
  } finally {
    finishAnalysis();
    dispose();
    await tick();
  }
});

test("MD5 signing and refresh show bottom progress and keep the result rows visible", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  let finishSigning, finishAnalysis;
  try {
    files = files.map((file) => ({ ...file, flac_md5: { state: "NoSignature" } }));
    await drop(["/fixture"]);
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "preferences" });
    }
    const integrity = [...root.querySelectorAll('.preferences-body input[type="checkbox"]')].find(
      (check) => check.getAttribute("aria-label") === "FLAC MD5 signature",
    );
    assert.ok(integrity?.checked);
    integrity.click();
    assert.equal(integrity.checked, false);
    click(root.querySelector(".preferences-inner .cover-modal-close"));
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "add_flac_md5" });
    }
    assert.ok(button("Cancel").classList.contains("btn-ghost"));
    signingGate = new Promise((resolve) => (finishSigning = resolve));
    click(button("Add Signatures"));
    await tick();

    const request = calls.find(([name]) => name === "add_flac_md5");
    const paths = files.map((file) => file.path);
    assert.deepEqual(request[1].paths, paths);
    request[1].onProgress.onmessage({ position: 2, total: 2, file: "Track 1.flac" });
    assert.equal(root.querySelector("#progress-text").textContent, "Adding MD5 signatures 2/2 — Track 1.flac");
    assert.equal(root.querySelector(".progress-bar").style.width, "50%");
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2);
    assert.equal(root.querySelector('.progress [aria-label="Cancel"]').classList.contains("phemios-icon-close"), false);

    analysisGate = new Promise((resolve) => (finishAnalysis = resolve));
    finishSigning({ signed: paths, errors: [], already_signed: 0, cancelled: false });
    await tick();
    for (const listener of listeners.get("analyze://progress") ?? []) {
      listener({ payload: { current: 1, total: 2, file: "Track 1.flac" } });
    }
    const refresh = calls.filter(([name]) => name === "analyze_paths").at(-1)[1];
    assert.deepEqual(refresh.targets, paths);
    assert.equal(refresh.analyses, null, "signature refresh still checks MD5 with a partial preset");
    assert.equal(root.querySelector("#progress-text").textContent, "Refreshing MD5 results 2/2 — Track 1.flac");
    assert.equal(root.querySelector(".progress-bar").style.width, "50%");
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2);

    analysisResult = {
      report: { root: "/fixture", files: files.map((file) => ({ ...file, flac_md5: { state: "Match" } })), has_flac: true },
      skipped: 0,
      cancelled: false,
      album_updates: {},
    };
    finishAnalysis();
    await tick();
    assert.equal(root.querySelector(".progress"), null);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2);
  } finally {
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "preferences" });
    }
    button("All checks")?.click();
    finishSigning?.({ signed: [], errors: [], already_signed: 0, cancelled: true });
    finishAnalysis?.();
    dispose();
    await tick();
  }
});

test("spectrogram rendering uses the listed tracks instead of expanding a dropped folder again", async () => {
  const dispose = await appFixture({ fileCount: 15 });
  try {
    await drop(["/fixture"]);
    const removed = root.querySelector("tr[data-path]");
    const trash = button("Clear the list");
    click(removed.querySelector(".fname"));
    click(trash);
    await tick();
    assert.equal(root.querySelectorAll("tr[data-path]").length, 14);
    menu("generate_spectrograms");
    await tick();
    const request = calls.find(([name]) => name === "generate_spectrograms");
    assert.ok(request);
    assert.equal(request[1].color, "blue");
    assert.deepEqual(
      new Set(request[1].targets),
      new Set(files.filter((file) => file.path !== removed.dataset.path).map((file) => file.path)),
    );
    assert.match(root.textContent, /Rendered 14\/14 spectrograms/);
  } finally {
    dispose();
    await tick();
  }
});

test("batch preview drops the previous image as soon as the next track starts", async () => {
  const dispose = await inspectionFixture();
  let finish;
  spectrogramResult = new Promise((resolve) => (finish = resolve));
  const preview = () => root.querySelector(".batch-preview");
  try {
    await drop(["/fixture"]);
    menu("generate_spectrograms");
    await tick();
    const send = calls.find(([name]) => name === "generate_spectrograms")[1].preview.onmessage;
    send({ file: "First.flac" });
    send({ sampleRate: 44100, frames: 44100, width: 2, height: 2 });
    send(new ArrayBuffer(4 + 8));
    assert.match(preview().textContent, /First.flac.*50%/);
    const next = new ArrayBuffer(4 + 8);
    new DataView(next).setUint32(0, 1, true);
    send(next);
    assert.match(preview().textContent, /First.flac.*100%/);
    send({ file: "Next.flac" });
    assert.match(preview().textContent, /Next.flac/);
    assert.doesNotMatch(preview().textContent, /First.flac|50%/);
    assert.equal(preview().querySelector("canvas"), null);
    finish({ rendered: 3, total: 3, failed: 0, cancelled: false, errors: [], spectrogram_dirs: [] });
    await tick();
    assert.equal(preview(), null);
  } finally {
    finish();
    dispose();
    await tick();
  }
});

test("a late cancel click does not relabel a completed spectrogram batch", async () => {
  const dispose = await appFixture();
  let finish;
  spectrogramResult = new Promise((resolve) => (finish = resolve));
  try {
    await drop(["/fixture"]);
    menu("generate_spectrograms");
    await tick();
    click(button("Cancel"));
    assert.ok(calls.some(([command]) => command === "cancel_task"));
    finish({ rendered: 3, total: 3, failed: 0, cancelled: false, errors: [], spectrogram_dirs: [] });
    await tick();
    assert.match(root.textContent, /Rendered 3\/3 spectrograms/);
    assert.doesNotMatch(root.textContent, /Spectrograms cancelled/);
  } finally {
    finish();
    dispose();
    await tick();
  }
});

test("spectrogram failures show the reason for each track and where any PNGs were written", async () => {
  const dispose = await appFixture({ fileCount: 12 });
  try {
    await drop(["/fixture"]);
    const errors = files
      .slice(1)
      .map((file) => `${file.path}: Cannot render the spectrogram: decoder error`);
    spectrogramResult = {
      rendered: 1,
      total: 12,
      failed: 11,
      cancelled: false,
      errors,
      spectrogram_dirs: ["/fixture/Disc 2/spectrograms"],
    };
    menu("generate_spectrograms");
    await tick();

    const report = root.querySelector(".spectrogram-report");
    assert.ok(report, "failures open a persistent report");
    assert.match(report.textContent, /Rendered 1\/12 spectrograms \(11 failed\)/);
    assert.deepEqual(
      [...report.querySelector("ul").querySelectorAll("li")].map((item) => item.textContent),
      errors,
    );
    assert.match(report.textContent, /\/fixture\/Disc 2\/spectrograms/);
    click(report.querySelector('button[title="Close"]'));
    assert.equal(root.querySelector(".spectrogram-report"), null);
  } finally {
    dispose();
    await tick();
  }
});

test("the toolbar trash action stays visible and clears only the loaded listing", async () => {
  const dispose = await appFixture();
  try {
    const trash = () => button("Clear the list");
    assert.ok(trash(), "the empty toolbar keeps its trash action");
    assert.equal(trash().disabled, true);
    assert.equal(button("Reset"), undefined);
    assert.ok(trash().classList.contains("phemios-icon-button"));
    assert.equal(trash().nextElementSibling.className, "topbar-actions");
    assert.equal(trash().previousElementSibling.className, "topbar-gap");
    await drop(["/fixture"]);
    assert.equal(trash().disabled, false);
    click(trash());
    await tick();
    assert.equal(root.querySelectorAll("tr[data-path]").length, 0);
    assert.match(root.textContent, /Drop files or folders here/);
    assert.equal(trash().disabled, true);
    assert.equal(
      calls.some(([name]) => /delete|remove/.test(name)),
      false,
    );
  } finally {
    dispose();
  }
});

for (const single of [true, false]) {
  const operation = single ? "the final row" : "all selected rows";
  test(`removing ${operation} with artwork restores the drop zone`, async () => {
    const dispose = await appFixture({ fileCount: single ? 1 : 3 });
    try {
      trackTags.set(files[0].path, {
        pictures: [{
          data_base64: "AA==",
          mime: "image/png",
          picture_type: "CoverFront",
          width: 16,
          height: 16,
          size_bytes: 1,
        }],
      });
      await drop(["/fixture/report.json"]);
      click(single ? root.querySelector("tr[data-path] .fname") : button("Select all tracks"));
      await tick();
      assert.ok(button("Enlarge cover"));
      const filter = root.querySelector('input[placeholder="Filter…"]');
      input(filter, "Track");
      click(button(single ? "Remove this row" : "Remove 3 selected tracks from the list"));
      await tick();
      assert.equal(root.querySelector("tr[data-path]"), null);
      assert.equal(root.querySelector(".tag-panel"), null);
      assert.equal(root.querySelector(".cover-modal"), null);
      assert.ok(root.querySelector('.dropzone[data-drop-zone="list"]'));
      assert.equal(button("Write the current listing back over the report it was loaded from"), undefined);
      assert.equal(filter.value, "");
      await drop(["/fixture"]);
      assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);
      assert.equal(root.querySelector(".tag-panel"), null);
      click(root.querySelector("tr[data-path] .fname"));
      await tick();
      click(button("Enlarge cover"));
      assert.ok(root.querySelector(".cover-modal-img"));
    } finally {
      dispose();
      await tick();
    }
  });
}

test("clearing the list also clears the filter shown in the toolbar", async () => {
  const dispose = await appFixture();
  try {
    const filter = root.querySelector('input[placeholder="Filter…"]');
    await drop(["/fixture"]);
    const query = files[0].file_name;
    input(filter, query);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 1);
    click(button("Clear the list"));
    assert.equal(filter.value, "");
    assert.equal(button("Clear filter"), undefined);
    await drop(["/fixture"]);
    assert.equal(root.querySelectorAll("tr[data-path]").length, files.length);

    input(filter, query);
    for (const listener of listeners.get("menu://action") ?? []) listener({ payload: "reset" });
    assert.equal(filter.value, "");
    assert.equal(button("Clear filter"), undefined);
  } finally {
    dispose();
    await tick();
  }
});

for (const { indices, nativeMenu } of [
  { indices: [1], nativeMenu: false },
  { indices: [0, 2], nativeMenu: false },
  { indices: [0, 2], nativeMenu: true },
]) {
  test(`${nativeMenu ? "native Reset" : "toolbar trash"} removes ${indices.length} selected rows, leaves no successor selected, then clears the remainder`, async () => {
    const dispose = await appFixture();
    try {
      await drop(["/fixture"]);
      const trash = button("Clear the list");
      click(root.querySelector(".play-btn"));
      await tick();
      const stopCount = () => calls.filter(([name]) => name === "stop_playback").length;
      const initialStops = stopCount();
      for (const index of indices) {
        click(root.querySelectorAll("tr[data-path] .fname")[index], { metaKey: true });
      }
      await tick();
      const selectionLabel = trash.title;
      const remove = () => {
        if (nativeMenu) {
          for (const listener of listeners.get("menu://action") ?? [])
            listener({ payload: "reset" });
        } else click(trash);
      };
      remove();
      await tick();
      assert.deepEqual(
        [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path),
        files.filter((_, index) => !indices.includes(index)).map((file) => file.path),
      );
      assert.equal(root.querySelector("tr.selected"), null);
      assert.equal(root.querySelector(".tag-panel"), null);
      assert.equal(button("Deselect all").disabled, true);
      assert.equal(trash.title, "Clear the list");
      assert.equal(
        selectionLabel,
        `Remove ${indices.length} selected track${indices.length === 1 ? "" : "s"} from the list`,
      );
      assert.equal(stopCount(), initialStops + (indices.includes(0) ? 1 : 0));
      assert.equal(root.querySelectorAll(".play-btn.playing").length, indices.includes(0) ? 0 : 1);
      remove();
      await tick();
      assert.equal(root.querySelectorAll("tr[data-path]").length, 0);
      assert.equal(trash.disabled, true);
      assert.equal(
        calls.some(([name]) => /delete|remove|write|save/.test(name)),
        false,
      );
    } finally {
      dispose();
      await tick();
    }
  });
}

test("removing a selected row asks before discarding its tag draft", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(title, "Unsaved");

    click(root.querySelectorAll('button[title="Remove this row"]')[2]);
    await tick();
    assert.equal(root.querySelector(".cover-modal"), null);
    assert.equal(title.value, "Unsaved");
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2);

    click(button("Remove 1 selected track from the list"));
    await tick();
    assert.ok(button("Discard"));
    click(button("Cancel"));
    await tick();
    assert.equal(title.value, "Unsaved");
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2);

    root.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
    await tick();
    click(button("Discard"));
    await tick();
    assert.deepEqual(
      [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path),
      [files[1].path],
    );
  } finally {
    dispose();
    await tick();
  }
});

test("keyboard selection scrolls only after the tag draft is discarded", async () => {
  const dispose = await appFixture({ fileCount: 120 });
  try {
    await drop(["/fixture"]);
    const rows = [...root.querySelectorAll("tr[data-path]")];
    const target = rows[1].dataset.path;
    click(rows[0]);
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(title, "Unsaved");
    const viewport = root.querySelector(".table-wrap");
    viewport.scrollTop = 1800;
    viewport.dispatchEvent(new Event("scroll"));
    await tick();
    const top = viewport.scrollTop;
    assert.ok(top > 0);
    const move = () => document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );

    move();
    await tick();
    assert.ok(button("Discard"));
    assert.equal(viewport.scrollTop, top);
    click(button("Cancel"));
    assert.equal(viewport.scrollTop, top);
    assert.equal(title.value, "Unsaved");

    move();
    click(button("Discard"));
    await tick();
    assert.equal(root.querySelector("tr.selected")?.dataset.path, target);
    assert.ok(viewport.scrollTop < top);
  } finally {
    dispose();
    await tick();
  }
});

test("opening a saved report asks before discarding unsaved tags", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(title, "Unsaved");
    await drop(["/saved.json"]);
    assert.equal(calls.some(([command]) => command === "load_report"), false);
    click(button("Cancel"));
    assert.equal(title.value, "Unsaved");

    await drop(["/saved.json"]);
    click(button("Discard"));
    await tick();
    assert.equal(calls.filter(([command]) => command === "load_report").length, 1);
  } finally {
    dispose();
    await tick();
  }
});

test("renumbering uses the displayed sort and skips selected tracks hidden by the filter", async () => {
  const dispose = await appFixture();
  try {
    files[0].file_name = "Chosen B.flac";
    files[1].file_name = "Chosen A.flac";
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    const header = [...root.querySelectorAll("thead .th-sort")]
      .find((element) => /^(?:File|Name)$/.test(element.textContent.trim()));
    click(header);
    input(root.querySelector('input[placeholder="Filter…"]'), "Chosen");
    await tick();
    assert.deepEqual(
      [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path),
      [files[1].path, files[0].path],
    );
    click(root.querySelector('button[title^="Renumber "]'));
    click(button("Renumber"));
    await tick();
    const writes = calls.filter(([command]) => command === "write_tags_batch");
    assert.deepEqual(
      writes.map(([, { paths, edits }]) => [paths[0], edits.track.Set, edits.track_total.Set]),
      [[files[1].path, "1", "2"], [files[0].path, "2", "2"]],
    );

    input(root.querySelector('input[placeholder="Filter…"]'), "Chosen B");
    await tick();
    assert.equal(button("Select at least two visible tracks to renumber").disabled, true);
  } finally {
    dispose();
    await tick();
  }
});

test("renumber confirmation cannot write tags during a scan started by native drop", async () => {
  const dispose = await appFixture();
  let finishScan;
  try {
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    click(root.querySelector('button[title^="Renumber "]'));
    analysisGate = new Promise((resolve) => (finishScan = resolve));
    await drop(["/next-album"]);
    assert.equal(calls.filter(([command]) => command === "analyze_paths").length, 2);

    click(button("Renumber"));
    await tick();
    assert.equal(calls.some(([command]) => command === "write_tags_batch"), false);
  } finally {
    finishScan?.();
    await tick();
    dispose();
    await tick();
  }
});

test("renumber confirmation is retired when the displayed order changes", async () => {
  const dispose = await appFixture();
  try {
    files.at(-1).file_name = "A.flac";
    await drop(["/fixture"]);
    root.querySelector("thead").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    click(button("Manual order"));
    click(button("Select all tracks"));
    click(root.querySelector('button[title^="Renumber "]'));

    const header = [...root.querySelectorAll("thead .th-sort")]
      .find((element) => /^(?:File|Name)$/.test(element.textContent.trim()));
    click(header);
    await tick();
    assert.equal(root.querySelector("tr[data-path]").dataset.path, files.at(-1).path);

    click(button("Renumber"));
    await tick();
    assert.equal(calls.some(([command]) => command === "write_tags_batch"), false);
    assert.match(root.textContent, /selection or order changed/i);
  } finally {
    dispose();
    await tick();
  }
});

test("renumbering shows the first file error and still attempts the remaining tracks", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    tagWriteResult = ([path]) => path === files[0].path
      ? { total: 1, written: 0, failed: 1, errors: ["track-0.flac: permission denied"] }
      : { total: 1, written: 1, failed: 0, errors: [] };
    click(root.querySelector('button[title^="Renumber "]'));
    click(button("Renumber"));
    await tick();
    assert.equal(calls.filter(([command]) => command === "write_tags_batch").length, 3);
    assert.match(root.textContent, /2\/3 tracks renumbered.*track-0\.flac: permission denied/);
  } finally {
    dispose();
    await tick();
  }
});

test("a blocked cover preview keeps text tags editable and explains their preservation", async () => {
  tag.picture_warnings = ["CoverFront: image exceeds the 16 MiB limit"];
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    assert.match(root.querySelector(".tag-picture-warnings").textContent, /16 MiB limit/);
    assert.match(root.querySelector(".tag-picture-warnings").textContent, /pictures are preserved/);
    assert.doesNotMatch(root.textContent, /Tags aren't available/);
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      ?.querySelector("input");
    assert.equal(title.value, "Original title");
    input(title, "Changed title");
    click(button("Save"));
    await tick();
    const write = calls.find(([name]) => name === "write_tags_batch");
    assert.equal(write[1].edits.title.Set, "Changed title");
    assert.deepEqual(write[1].edits.pictures, []);
  } finally {
    dispose();
    delete tag.picture_warnings;
  }
});

test("selection, mixed checkbox, tag drafts and discard confirmation remain reactive", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      ?.querySelector("input");
    assert.ok(title);
    assert.equal(title.value, "Original title");
    input(title, "New title");
    click(button("Save"));
    await tick();
    const write = calls.find(([name]) => name === "write_tags_batch");
    assert.deepEqual(write[1].paths, [files[0].path]);
    assert.deepEqual(write[1].edits.title, { Set: "New title" });
    const currentTitle = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(currentTitle, "Unsaved");
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    await tick();
    assert.match(root.querySelector(".cover-modal").textContent, /Discard/);
    click(button("Cancel"));
    await tick();
    assert.equal(currentTitle.value, "Unsaved");
    assert.equal(root.querySelector("tr.selected").dataset.path, files[0].path);
  } finally {
    dispose();
    await tick();
  }
});

test("the tag panel starts in View despite an old preference and protects drafts in Edit", async () => {
  const dispose = await appFixture({ previousTagMode: "edit" });
  const previousCopy = document.execCommand;
  const longValue = "Full value, including MixedCase and the ending ".repeat(8);
  let copied;
  document.execCommand = (command) => {
    if (command !== "copy") return false;
    copied = document.querySelector('textarea[aria-hidden="true"]').value;
    return true;
  };
  try {
    trackTags.set(files[0].path, {
      extra: [
        ["VendorKey", longValue],
        ["ISRC", "FRTEST000001"],
        ["REPLAYGAIN_TRACK_GAIN", "-7.12 dB"],
        ["MUSICBRAINZ_ALBUMARTISTID", "test-id"],
      ],
    });
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    const toggle = root.querySelector('input[role="switch"][aria-label="Edit tags"]');
    assert.ok(toggle.hasAttribute("switch"));
    assert.equal(toggle.checked, false);
    const coverFrame = root.querySelector(".tag-cover-frame");
    const hoverCover = () =>
      dropHandler({ payload: { type: "over", position: { x: 150, y: 30 } } });
    hoverCover();
    assert.doesNotMatch(coverFrame.textContent, /Release to import|Drop an image/);
    assert.match(coverFrame.textContent, /No front cover/i);
    await drop(["/fixture/cover.png"], 150);
    assert.ok(!calls.some(([command]) => command === "read_cover_image"));
    assert.match(root.textContent, /Switch the tag panel to Edit/);
    assert.equal(root.querySelector(".tag-field input"), null);
    assert.ok(root.querySelector(".tag-panel-actions").hidden);
    assert.match(root.querySelector(".tag-values").textContent, /Original title/);
    const extended = root.querySelector('section[aria-label="Extended tags"]');
    assert.match(extended.textContent, /ISRC.*FRTEST000001/);
    assert.doesNotMatch(root.querySelector(".tag-values").textContent, /ISRC/);
    assert.match(extended.textContent, /ReplayGain Track Gain.*-7.12 dB/s);
    assert.match(extended.textContent, /MusicBrainz Album Artist ID.*test-id/s);
    const copy = extended.querySelector('button[aria-label^="Copy Vendor Key:"]');
    assert.equal(copy.closest(".tag-values-row").querySelector("dt").title, "Vendor Key (VendorKey)");
    assert.equal(copy.title, longValue);
    assert.equal(copy.textContent, longValue);
    click(copy);
    await tick();
    assert.equal(copied, longValue);
    assert.match(root.querySelector('section[aria-label="File location"]').textContent, /Path/);
    localStorage.removeItem("tagPanelMode");
    click(toggle);
    await tick();
    assert.match(coverFrame.textContent, /Drop an image/);
    hoverCover();
    assert.match(coverFrame.textContent, /Release to import/);
    dropHandler({ payload: { type: "leave" } });
    let field = root.querySelector(".tag-field input");
    assert.ok(field);
    assert.equal(localStorage.getItem("tagPanelMode"), null);
    input(field, "Unsaved");
    assert.equal(toggle.disabled, true);
    click(button("Reset"));
    assert.equal(toggle.disabled, false);

    click(toggle);
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    await tick();
    assert.equal(root.querySelector('section[aria-label="Extended tags"]'), null);
  } finally {
    document.execCommand = previousCopy;
    dispose();
    await tick();
  }
});

const onlineAlbum = {
  source: "MusicBrainz",
  id: "00000000-0000-0000-0000-000000000001",
  title: "Test compilation",
  artist: "Various Artists",
  track_count: 2,
  year: "2001",
};

test("the tags list opens files without analysis and adds its selection to conversion", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    assert.equal(root.querySelectorAll(".start-dropzones button").length, 3);
    const preview = button("Preview one file");
    assert.equal(preview.parentElement, button("Open without analysis").parentElement);
    assert.equal(preview.parentElement.className, "start-dropzones-side");
    assert.doesNotMatch(button("Open without analysis").textContent, /spectrogram/);
    openResult = "/fixture";
    click(button("Open without analysis"));
    await tick();
    assert.ok(calls.some(([command]) => command === "pick_audio_targets"));
    assert.equal(folderDialogs, 0, "the start card invokes the native mixed picker directly");
    assert.deepEqual(calls.find(([command]) => command === "open_audio_paths")[1].targets, ["/fixture"]);
    assert.equal(root.querySelector("#tag-sidebar"), null);
    assert.equal(root.querySelector(".track-preview"), null);
    assert.deepEqual(
      [...root.querySelectorAll(".table-wrap th")].map((header) => header.textContent.trim()).filter(Boolean),
      ["File", "Title", "Artist", "Album", "Album Artist", "Composer", "Year", "Genre",
        "Track", "Track Total", "Disc", "Disc Total", "Comment", "Compilation", "Path"],
    );
    assert.equal(button("Search online…").disabled, true);
    assert.equal(button("Save…"), undefined);
    click(button("Select all tracks"));
    assert.equal(button("Search online…").disabled, false);
    await tick();
    assert.ok(root.querySelector("#tag-sidebar"));
    click(button("Convert files…"));
    await tick();
    click(button("Add 2 selected"));
    await tick();
    assert.deepEqual(calls.find(([command]) => command === "list_convert_sources")[1].targets,
      files.map((file) => file.path));
    menu("export_pdf");
    menu("generate_spectrograms");
    await drop(["/fixture"]);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2, "repeat imports keep one row per path");
    assert.ok(root.querySelector("#tag-sidebar"));
    assert.ok(!calls.some(([command]) =>
      /^(analyze_paths|open_inspection|generate_spectrograms|save_report_pdf)$/.test(command)));
    menu("reset");
    await tick();
    assert.ok(button("Open without analysis"));
    await drop(["/fixture"]);
    assert.ok(calls.some(([command]) => command === "analyze_paths"));
  } finally {
    dispose();
    await tick();
  }
});

test("tag cell blur stages changes, Escape cancels and Save writes only pending fields", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  const writes = () => calls.filter(([command]) => command === "write_tags_batch");
  const originalTitle = "Original title ";
  try {
    trackTags.set(files[0].path, { title: originalTitle });
    openResult = files.map((file) => file.path);
    click(button("Open without analysis"));
    await tick();
    assert.ok(calls.some(([command]) => command === "pick_audio_targets"));
    assert.deepEqual(calls.find(([command]) => command === "open_audio_paths")[1].targets, openResult);
    const row = root.querySelector("tr[data-path]");
    const cell = row.querySelector('[data-tag-field="title"]');
    for (const time of [1000, 2000]) {
      const event = new MouseEvent("click", { bubbles: true, detail: 1 });
      Object.defineProperty(event, "timeStamp", { value: time });
      cell.dispatchEvent(event);
    }
    await tick();
    const editor = cell.querySelector("input");
    assert.equal(document.activeElement, editor);
    assert.equal(cell.querySelector(".inline-cell-label").textContent, originalTitle);
    input(editor, "Changed title");
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(cell.querySelector("input"), null);
    assert.equal(writes().length, 0);

    const edit = async () => {
      click(cell.querySelector(".tag-table-value"));
      await tick();
      return cell.querySelector("input");
    };
    const untouched = await edit();
    untouched.blur();
    assert.equal(button("Save tags").disabled, true, "blur alone must not trim a stored tag");

    const firstDraft = await edit();
    input(firstDraft, "Prepared title");
    firstDraft.blur();
    await tick();
    assert.equal(cell.querySelector(".tag-table-value").textContent, "Prepared title");
    assert.ok(cell.classList.contains("tag-table-cell-changed"));
    assert.equal(cell.title, `Original: ${originalTitle}`);
    assert.equal(writes().length, 0);

    const nextDraft = await edit();
    input(nextDraft, "Discard this revision");
    nextDraft.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(cell.querySelector(".tag-table-value").textContent, "Prepared title");
    click(button("Restore Title"));
    assert.equal(cell.querySelector(".tag-table-value").textContent, originalTitle);
    assert.equal(button("Save tags").disabled, true);

    const clearDraft = await edit();
    input(clearDraft, "");
    clearDraft.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.equal(writes().length, 0);

    const compilation = row.querySelector('[data-tag-field="compilation"]');
    click(compilation.querySelector(".tag-table-value"));
    await tick();
    const select = compilation.querySelector("select");
    const nextCompilation = select.value !== "Yes";
    select.value = nextCompilation ? "Yes" : "No";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    assert.equal(writes().length, 0);
    select.blur();

    tagWriteResult = { total: 1, written: 0, failed: 1, errors: ["Read-only file"] };
    click(button("Save tags (1)"));
    await tick();
    assert.ok(cell.classList.contains("tag-table-cell-changed"), "failed writes keep their drafts");
    assert.match(root.querySelector(".toast.error").textContent, /Read-only file/);
    tagWriteResult = undefined;
    trackTags.set(files[0].path, { title: null, compilation: nextCompilation });
    click(button("Save tags (1)"));
    await tick();
    assert.equal(root.querySelector("tr[data-path]"), row);
    assert.equal(row.querySelector('[data-tag-field="title"]'), cell);
    assert.ok(!cell.classList.contains("tag-table-cell-changed"));
    const [, { paths, edits }] = writes().at(-1);
    assert.deepEqual(paths, [files[0].path]);
    assert.deepEqual(Object.entries(edits).filter(([, value]) => value === "Clear"), [["title", "Clear"]]);
    assert.equal(edits.artist, "Unset");
    assert.equal(edits.compilation, nextCompilation);
  } finally {
    dispose();
    await tick();
  }
});

test("tag columns sort by their values, expose full paths and edit extended tags in place", async () => {
  const dispose = await appFixture({ fileCount: 3 });
  try {
    files[0].path = "/z/track-0.flac";
    files[1].path = "/a/track-1.flac";
    files[2].path = "/m/track-2.flac";
    trackTags.set(files[0].path, { track: "10", extra: [["ISRC", "FR42"]] });
    trackTags.set(files[1].path, { track: "2", extra: [["ISRC", "CA01"]] });
    await drop(["/fixture"], 330);
    const [z, a, m] = files.map((file) => file.path);
    const paths = () => [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path);
    const heading = (key) => root.querySelector(`th[data-col-key="${key}"]`);
    const sort = (key) => click(heading(key).querySelector("button"));
    const row = () => root.querySelector(`tr[data-path="${z}"]`);

    assert.equal(row().querySelector(".c-path-full").textContent, z);
    sort("filePath");
    assert.deepEqual(paths(), [a, m, z]);
    sort("filePath");
    assert.deepEqual(paths(), [z, m, a]);
    sort("tag:track");
    assert.equal(heading("tag:track").getAttribute("aria-sort"), "ascending");
    assert.deepEqual(paths(), [a, z, m]);
    sort("tag:track");
    assert.deepEqual(paths(), [z, a, m], "empty fields stay last even in descending order");
    sort("tag:track");
    assert.equal(heading("tag:track").getAttribute("aria-sort"), null);
    sort("tag:extra:ISRC");
    assert.deepEqual(paths(), [a, z, m]);

    heading("tag:extra:ISRC").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    const option = [...root.querySelectorAll(".column-menu label")]
      .find((label) => label.textContent.trim() === "ISRC").querySelector("input");
    input(option, option.value);
    assert.equal(heading("tag:extra:ISRC"), null);
    input(option, option.value);
    click(root.querySelector(".column-menu-backdrop"));

    const cell = row().querySelector('[data-tag-field="extra:ISRC"]');
    click(cell.querySelector("button"));
    await tick();
    const editor = cell.querySelector("textarea");
    input(editor, "FR43");
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.equal(calls.some(([command]) => command === "write_tags_batch"), false);
    trackTags.set(z, { track: "10", extra: [["ISRC", "FR43"]] });
    click(button("Save tags (1)"));
    await tick();
    const [, { paths: edited, edits }] = calls.find(([command]) => command === "write_tags_batch");
    assert.deepEqual(edited, [z]);
    assert.deepEqual(edits.extra, [["ISRC", { Set: "FR43" }]]);
    assert.equal(edits.track, "Unset");
    assert.equal(row().querySelector('[data-tag-field="extra:ISRC"]').textContent, "FR43");
  } finally {
    dispose();
    await tick();
  }
});

test("MusicBrainz from the tags list waits for explicit confirmation before writing", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    lookupCandidates = [onlineAlbum];
    lookupRelease = { ...onlineAlbum, tracks: [], cover: null };
    await drop(["/fixture"], 330);
    click(button("Select all tracks"));
    click(button("Search online…"));
    await tick();
    const search = calls.find(([command]) => command === "lookup_musicbrainz");
    assert.match(search[1].query, /Example Artist Example Album/);
    click(root.querySelector(".lookup-candidate"));
    await tick();
    click(button("Apply to table"));
    assert.ok(!calls.some(([command]) => command === "write_tags_batch"));
    assert.equal(root.querySelectorAll('[data-tag-field="album"].tag-table-cell-changed').length, 2);
    const [first, second] = files.map((file) => file.path);
    tagWriteResult = ([path]) => path === first
      ? { total: 1, written: 1, failed: 0, errors: [] }
      : { total: 1, written: 0, failed: 1, errors: ["Read-only file"] };
    click(button("Save tags (2)"));
    await tick();
    const writes = () => calls.filter(([command]) => command === "write_tags_batch").map(([, args]) => args);
    assert.deepEqual(writes().map(({paths}) => paths), [[first], [second]]);
    assert.deepEqual(writes()[0].edits.album, { Set: onlineAlbum.title });
    assert.equal(writes()[0].edits.title, "Unset");
    tagWriteResult = undefined;
    click(button("Save tags (1)"));
    await tick();
    assert.deepEqual(writes().map(({paths}) => paths), [[first], [second], [second]]);

  } finally {
    dispose();
    await tick();
  }
});

test("the left panel applies only edited tags to the selected tracks before the table saves", async () => {
  const dispose = await appFixture({ fileCount: 3 });
  const writes = () => calls.filter(([command]) => command === "write_tags_batch");
  try {
    const [first, second, other] = files.map((file) => file.path);
    trackTags.set(first, { title: "First title", album: "First album" });
    trackTags.set(second, { title: "Second title", album: "Second album" });
    await drop(["/fixture"], 330);
    const row = (path) => root.querySelector(`tr[data-path="${path}"]`);
    const value = (path, field) => row(path).querySelector(`[data-tag-field="${field}"] .tag-table-value`).textContent;
    click(row(first).querySelector(".fname"), { detail: 1 });
    assert.equal(root.querySelector("#tag-sidebar"), null, "the table stays put for a second click");
    await new Promise((resolve) => setTimeout(resolve, 550));
    await tick();
    assert.ok(root.querySelector("#tag-sidebar"));
    assert.ok(button("Apply").disabled);
    click(button("Hide the tag panel"));
    await tick();
    click(row(second).querySelector(".fname"), { ctrlKey: true });
    assert.equal(root.querySelector("#tag-sidebar"), null);
    click(button("Edit selected tags…"));
    await tick();

    const sidebar = root.querySelector("#tag-sidebar");
    const album = [...sidebar.querySelectorAll(".tag-field")]
      .find((field) => field.querySelector(".tag-field-head span").textContent === "Album");
    const field = album.querySelector("input");
    assert.match(album.textContent, /multiple values/);
    assert.equal(field.value, "");
    input(field, "Shared album");
    assert.equal(writes().length, 0);
    assert.equal(value(first, "album"), "First album");
    click(button("Apply"));
    assert.equal(writes().length, 0);
    assert.equal(field.value, "Shared album");
    assert.equal(value(first, "album"), "Shared album");
    assert.equal(value(second, "album"), "Shared album");
    assert.equal(value(other, "album"), "Example Album");
    assert.equal(value(first, "title"), "First title");
    assert.equal(value(second, "title"), "Second title");

    click(button("Hide the tag panel"));
    await tick();
    assert.equal(root.querySelector("#tag-sidebar"), null);
    click(row(first).querySelector('[title="Restore Album"]'));
    assert.equal(value(first, "album"), "First album");
    assert.equal(value(second, "album"), "Shared album");
    click(button("Save tags (1)"));
    await tick();
    assert.equal(writes().length, 1);
    const [, { paths, edits }] = writes()[0];
    assert.deepEqual(paths, [second]);
    assert.deepEqual(edits.album, { Set: "Shared album" });
    assert.equal(edits.title, "Unset");
  } finally {
    dispose();
    await tick();
  }
});

test("the tag workspace previews one selected file and protects pending fields when removing rows", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    await drop(["/fixture"], 330);
    assert.equal(button("Spectrogram…").disabled, true);
    const row = root.querySelector("tr[data-path]");
    const cell = row.querySelector('[data-tag-field="title"]');
    click(row.querySelector(".fname"));
    click(cell.querySelector(".tag-table-value"));
    await tick();
    const editor = cell.querySelector("input");
    input(editor, "Staged");
    editor.blur();
    assert.ok(cell.classList.contains("tag-table-cell-changed"));
    click(button("Spectrogram…"));
    await tick();
    assert.equal(calls.find(([command]) => command === "open_inspection")[1].path, files[0].path);
    assert.ok(button("Open another file…"));
    click(root.querySelector(".one-file .cover-modal-close"));
    menu("reset");
    assert.ok(root.querySelector(".confirm-dialog-inner"));
    click(button("Cancel"));
    assert.ok(cell.classList.contains("tag-table-cell-changed"));
    menu("reset");
    click(button("Discard"));
    await tick();
    assert.equal(root.querySelectorAll("tr[data-path]").length, 1);
    assert.equal(button("Save tags").disabled, true);
    assert.ok(!calls.some(([command]) => command === "write_tags_batch"));
  } finally {
    dispose();
    await tick();
  }
});

test("dropping a saved report on the tag table protects pending tags before replacing the list", async () => {
  const dispose = await appFixture({ fileCount: 1 });
  try {
    await drop(["/fixture"], 330);
    const cell = root.querySelector('[data-tag-field="title"]');
    click(cell.querySelector(".tag-table-value"));
    await tick();
    const editor = cell.querySelector("input");
    input(editor, "Pending title");
    editor.blur();
    const report = "/fixture/saved.JSON";

    await drop([report], 330);
    assert.ok(root.querySelector(".confirm-dialog-inner"));
    assert.ok(!calls.some(([command]) => command === "load_report"));
    click(button("Cancel"));
    assert.equal(cell.querySelector(".tag-table-value").textContent, "Pending title");

    await drop([report], 330);
    click(button("Discard"));
    await tick();
    assert.equal(calls.find(([command]) => command === "load_report")[1].path, report);
    assert.equal(root.querySelector('th[data-col-key="tag:title"]'), null);
    assert.ok(!calls.some(([command]) => command === "write_tags_batch" || command === "analyze_paths"));
  } finally {
    dispose();
    await tick();
  }
});

test("applying online album tags preserves each track's artist and track total", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    trackTags.set(files[0].path, { artist: "First artist", track_total: "10" });
    trackTags.set(files[1].path, { artist: "Second artist", track_total: "12" });
    lookupCandidates = [onlineAlbum];
    lookupRelease = {
      ...onlineAlbum,
      tracks: [{ title: "First", position: "1" }, { title: "Second", position: "1" }],
      cover: null,
    };
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    await tick();
    enableTagEditing();
    click(button("Search online…"));
    await tick();
    click(root.querySelector(".lookup-candidate"));
    await tick();
    click(button("Apply to tag panel"));
    await tick();
    assert.equal(calls.some(([command]) => command === "write_tags_batch"), false);
    click(button("Save"));
    await tick();
    const [, { paths, edits }] = calls.find(([command]) => command === "write_tags_batch");
    assert.deepEqual(paths, files.map((file) => file.path));
    assert.deepEqual(edits.album, { Set: onlineAlbum.title });
    assert.deepEqual(edits.album_artist, { Set: onlineAlbum.artist });
    assert.deepEqual(edits.year, { Set: "2001" });
    assert.equal(edits.artist, "Unset");
    assert.equal(edits.track_total, "Unset");
  } finally {
    dispose();
    await tick();
  }
});

test("online artwork stays a front cover even while editing the back cover", async () => {
  const dispose = await appFixture({ fileCount: 1 });
  try {
    trackTags.set(files[0].path, { track: "4" });
    lookupCandidates = [onlineAlbum];
    lookupRelease = {
      ...onlineAlbum,
      tracks: [{ title: "Track without a position", position: "" }],
      cover: {
        mime: "image/png",
        picture_type: "CoverFront",
        data_base64: "aW1hZ2U=",
        width: null,
        height: null,
      },
    };
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    input(root.querySelector(".tag-cover-role"), "CoverBack");
    click(button("Search online…"));
    await tick();
    click(root.querySelector(".lookup-candidate"));
    await tick();
    click(root.querySelector(".lookup-track"));
    click(button("Apply to tag panel"));
    await tick();
    assert.equal(root.querySelector(".tag-cover-role").value, "CoverFront");
    click(button("Save"));
    await tick();
    const [, { edits }] = calls.find(([command]) => command === "write_tags_batch");
    assert.deepEqual(edits.pictures.map((edit) => edit.Set.picture_type), ["CoverFront"]);
    assert.deepEqual(edits.title, { Set: "Track without a position" });
    assert.equal(edits.track, "Unset");
  } finally {
    dispose();
    await tick();
  }
});

test("one tagged track does not imply a common MusicBrainz release for a selection", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    trackTags.set(files[0].path, { musicbrainz_release_id: onlineAlbum.id });
    lookupCandidates = [onlineAlbum];
    lookupRelease = { ...onlineAlbum, tracks: [], cover: null };
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    await tick();
    enableTagEditing();
    click(button("Search online…"));
    await tick();
    assert.equal(calls.some(([command]) => command === "lookup_musicbrainz_detail"), false);
    assert.ok(root.querySelector(".lookup-candidate"));
  } finally {
    dispose();
    await tick();
  }
});

test("replacing a report closes the online result when the selection shrinks", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    lookupCandidates = [onlineAlbum];
    lookupRelease = { ...onlineAlbum, tracks: [], cover: null };
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    await tick();
    enableTagEditing();
    click(button("Search online…"));
    await tick();
    click(root.querySelector(".lookup-candidate"));
    await tick();
    assert.ok(button("Apply to tag panel"));

    await drop(["/fixture/same-selection.json"]);
    assert.ok(button("Apply to tag panel"));
    assert.equal(calls.filter(([command]) => command === "lookup_musicbrainz").length, 1);

    files = [files[1]];
    await drop(["/fixture/replacement.json"]);

    assert.ok(root.querySelector(".tag-panel"));
    assert.deepEqual([...root.querySelectorAll("tr.selected")].map((row) => row.dataset.path), [
      files[0].path,
    ]);
    assert.equal(root.querySelector(".lookup-inner"), null);
    assert.equal(button("Save").disabled, true);
  } finally {
    dispose();
    await tick();
  }
});

test("going back from a saved MusicBrainz release uses the current selection's query", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    trackTags.set(files[1].path, {
      album: "Second release",
      album_artist: "Release Artist",
      musicbrainz_release_id: onlineAlbum.id,
    });
    lookupCandidates = [onlineAlbum];
    lookupRelease = { ...onlineAlbum, tracks: [], cover: null };
    await drop(["/fixture"]);
    click(root.querySelectorAll("tr[data-path] .fname")[0]);
    await tick();
    enableTagEditing();
    click(button("Search online…"));
    await tick();
    const lookupInput = () => root.querySelector(".lookup-search-row input");
    input(lookupInput(), "Previous search");
    click(root.querySelector(".lookup-inner .cover-modal-close"));
    await tick();
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    await tick();
    const search = button("Search online…");
    assert.ok(search.querySelector(":scope > svg[aria-hidden=true] + span"));
    click(search);
    await tick();
    const back = button("Back to results");
    assert.ok(back.querySelector(":scope > svg[aria-hidden=true] + span"));
    click(back);
    await tick();
    assert.equal(lookupInput().value, "Release Artist Second release");
    assert.equal(
      calls.filter(([command]) => command === "lookup_musicbrainz").at(-1)[1].query,
      "Release Artist Second release",
    );
  } finally {
    dispose();
    await tick();
  }
});

test("the side handles resize their own panes and reset to the default width", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    const conversion = button("Convert files…");
    assert.equal(conversion.getAttribute("aria-pressed"), "false");
    click(conversion);
    await tick();
    assert.equal(conversion.getAttribute("aria-pressed"), "true");
    const left = root.querySelector('[aria-controls="tag-sidebar"]');
    const right = root.querySelector('[aria-controls="convert-sidebar"]');
    const tags = root.querySelector("#tag-sidebar");
    const convert = root.querySelector("#convert-sidebar");
    assert.ok(tags.querySelector(".tag-cover-frame.sidebar-media-frame"));
    assert.ok(convert.querySelector(".convert-drop-frame.sidebar-media-frame"));
    const center = root.querySelector(".main-col");
    assert.equal(tags.nextElementSibling, left);
    assert.equal(left.nextElementSibling, center);
    assert.equal(center.nextElementSibling, right);
    assert.equal(right.nextElementSibling, convert);
    for (const handle of [left, right])
      assert.equal(handle.querySelectorAll('svg[aria-hidden="true"]').length, 3);
    for (const pane of [tags, convert])
      pane.getBoundingClientRect = () => ({ width: Number.parseFloat(pane.style.width) || 272 });
    center.getBoundingClientRect = () => ({ width: 650 });
    const key = (handle, key) =>
      handle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    key(left, "ArrowRight");
    assert.equal(tags.style.width, "288px");
    assert.equal(convert.style.width, "");
    key(right, "ArrowLeft");
    assert.equal(convert.style.width, "288px");
    assert.equal(tags.style.width, "288px");
    assert.equal(localStorage.getItem("tagPanelWidth"), "288");
    assert.equal(localStorage.getItem("convertPanelWidth"), "288");
    left.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    key(right, "Home");
    assert.equal(tags.style.width, "");
    assert.equal(convert.style.width, "");
    assert.equal(localStorage.getItem("tagPanelWidth"), null);
    assert.equal(localStorage.getItem("convertPanelWidth"), null);
    click(root.querySelector(".convert-panel-close"));
    assert.equal(conversion.getAttribute("aria-pressed"), "false");
  } finally {
    dispose();
    await tick();
  }
});

test("conversion waits until overlapping imports finish discovering all tracks", async () => {
  const dispose = await appFixture();
  let finishSlow;
  try {
    await drop(["/fixture"]);
    click(root.querySelector('[title="Convert files…"]'));
    await tick();
    convertImportGates.set("/fixture/slow.flac", new Promise((resolve) => {
      finishSlow = resolve;
    }));
    await drop(["/fixture/slow.flac"], 250);
    await drop(["/fixture/fast.flac"], 250);
    const convert = () => root.querySelector(".convert-panel-actions button");
    assert.equal(convert().disabled, true);
    assert.match(root.querySelector(".convert-drop-frame").textContent, /Looking for audio files/);

    finishSlow();
    await tick();
    assert.equal(convert().disabled, false);
    openResult = "/export";
    click(convert());
    await tick();
    const [, { targets }] = calls.find(([command]) => command === "convert_files");
    assert.deepEqual(targets.map(({ path }) => path).sort(), ["/fixture/fast.flac", "/fixture/slow.flac"]);
  } finally {
    finishSlow?.();
    dispose();
    await tick();
  }
});

test("clearing the conversion list retires its pending imports", async () => {
  const dispose = await appFixture();
  let finishOld, finishNew;
  try {
    await drop(["/fixture"]);
    click(root.querySelector('[title="Convert files…"]'));
    await tick();
    await drop(files.map(({ path }) => path), 250);
    convertImportGates.set("/fixture/retired.flac", new Promise((resolve) => {
      finishOld = resolve;
    }));
    await drop(["/fixture/retired.flac"], 250);
    click(root.querySelector(".convert-panel .link-btn"));
    convertImportGates.set("/fixture/new.flac", new Promise((resolve) => {
      finishNew = resolve;
    }));
    await drop(["/fixture/new.flac"], 250);

    finishOld();
    await tick();
    assert.equal(root.querySelectorAll(".convert-item").length, 0);
    assert.match(root.querySelector(".convert-drop-frame").textContent, /Looking for audio files/);
    finishNew();
    await tick();
    assert.deepEqual(
      [...root.querySelectorAll(".convert-item-name")].map((element) => element.textContent.trim()),
      ["new.flac"],
    );
  } finally {
    finishOld?.();
    finishNew?.();
    dispose();
    await tick();
  }
});

for (const change of ["clear", "close", "format change"]) {
  test(`a conversion picker cannot start a batch after ${change} on the panel`, async () => {
    const dispose = await appFixture();
    let chooseOutput;
    try {
      click(button("Convert files…"));
      await tick();
      await drop(files.map(({ path }) => path), 250);
      const convert = () => root.querySelector(".convert-panel-actions button");
      openResult = new Promise((resolve) => (chooseOutput = resolve));
      click(convert());

      if (change === "clear") click(root.querySelector(".convert-panel .link-btn"));
      else if (change === "close") click(root.querySelector(".convert-panel-close"));
      else input(root.querySelector(".convert-settings select"), "wav");
      chooseOutput("/export");
      await tick();
      assert.equal(calls.some(([command]) => command === "convert_files"), false);

      if (change === "close") {
        assert.equal(root.querySelector(".convert-panel"), null);
        click(button("Convert files…"));
        await tick();
      } else if (change === "clear") {
        await drop(["/fixture/replacement.flac"], 250);
      }
      openResult = "/export";
      click(convert());
      await tick();
      assert.equal(calls.filter(([command]) => command === "convert_files").length, 1);
    } finally {
      chooseOutput?.();
      dispose();
      await tick();
    }
  });
}

test("conversion waits for analysis even when the destination picker was already open", async () => {
  const dispose = await appFixture();
  let chooseOutput;
  let finishScan;
  try {
    await drop(["/fixture"]);
    click(root.querySelector('[title="Convert files…"]'));
    await tick();
    await drop(["/fixture/another.flac"], 250);
    const convert = () => root.querySelector(".convert-panel-actions button");
    assert.equal(convert().disabled, false);
    openResult = new Promise((resolve) => (chooseOutput = resolve));
    click(convert());
    assert.equal(convert().disabled, true, "one picker owns the destination choice");

    analysisGate = new Promise((resolve) => (finishScan = resolve));
    await drop(["/fixture/recheck"]);
    chooseOutput("/export");
    await tick();
    assert.equal(convert().disabled, true, "the native scan still owns the worker slot");
    assert.equal(calls.some(([command]) => command === "convert_files"), false);

    finishScan();
    await tick();
    assert.equal(convert().disabled, false);
    openResult = "/export";
    click(convert());
    await tick();
    assert.equal(calls.filter(([command]) => command === "convert_files").length, 1);
  } finally {
    chooseOutput?.();
    finishScan?.();
    dispose();
    await tick();
  }
});

test("a late conversion cancellation cannot stop the next audio import", async () => {
  const dispose = await appFixture();
  const summary = {
    total: 1,
    converted: 1,
    failed: 0,
    copied: 0,
    output_root: "/export",
    errors: [],
    tag_warnings: [],
  };
  let finishConversion, acknowledgeCancellation;
  try {
    await drop(["/fixture"]);
    click(button("Convert files…"));
    await tick();
    await drop(["/fixture/another.flac"], 250);
    openResult = "/export";
    conversionResult = new Promise((resolve) => (finishConversion = resolve));
    cancelGate = new Promise((resolve) => (acknowledgeCancellation = resolve));
    click(root.querySelector(".convert-panel-actions button"));
    await tick();
    const close = root.querySelector(".convert-panel-close");
    assert.equal(close.disabled, true, "the running batch keeps its Cancel button accessible");
    close.click();
    assert.ok(root.querySelector(".convert-panel"));
    click(button("Cancel"));

    finishConversion(summary);
    await tick();
    await drop(["/fixture"]);
    assert.equal(calls.filter(([command]) => command === "analyze_paths").length, 1);

    acknowledgeCancellation();
    await tick();
    await drop(["/fixture"]);
    assert.equal(calls.filter(([command]) => command === "analyze_paths").length, 2);
  } finally {
    finishConversion?.(summary);
    acknowledgeCancellation?.();
    dispose();
    await tick();
  }
});

test("companion copy errors stay visible even when every audio track converted", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector('[title="Convert files…"]'));
    await tick();
    await drop(["/fixture/another.flac"], 250);
    openResult = "/export";
    conversionResult = {
      total: 1,
      converted: 1,
      failed: 0,
      copied: 1,
      output_root: "/export",
      errors: ["copy: /fixture/booklet.pdf → /export/booklet.pdf: Permission denied"],
      tag_warnings: [],
    };
    click(root.querySelector(".convert-panel-actions button"));
    await tick();

    assert.match(root.querySelector(".toast.error").textContent, /Converted 1\/1.*companion copy incomplete/);
    const details = root.querySelector(".convert-issues");
    assert.equal(details.open, true);
    assert.match(details.textContent, /booklet.pdf.*Permission denied/);
  } finally {
    dispose();
    await tick();
  }
});

test("conversion pauses an opening preview once it starts and preserves the conversion result", async () => {
  const dispose = await appFixture();
  const summary = {
    total: 1,
    converted: 1,
    failed: 0,
    copied: 0,
    output_root: "/export",
    errors: ["copy: /fixture/booklet.pdf: Permission denied"],
    tag_warnings: [],
  };
  let finishConversion;
  const callsFor = (name) => calls.filter(([command]) => command === name).map(([, args]) => args);
  try {
    await drop(["/fixture"]);
    click(button("Play"));
    await tick();
    assert.equal(callsFor("play_track").length, 1);
    click(root.querySelector('[title="Convert files…"]'));
    await tick();
    await drop(["/fixture/another.flac"], 250);
    openResult = "/export";
    conversionResult = new Promise((resolve) => {
      finishConversion = resolve;
    });
    click(root.querySelector(".convert-panel-actions button"));
    await tick();
    assert.equal(callsFor("convert_files").length, 1);
    assert.deepEqual(callsFor("pause_playback"), []);

    for (const listener of listeners.get("playback://started") ?? []) {
      listener({ payload: { request_id: 42, transport: pcmTransport } });
    }
    await tick();
    assert.deepEqual(callsFor("pause_playback"), [{ requestId: 42 }]);

    finishConversion(summary);
    await tick();
    assert.deepEqual(callsFor("pause_playback"), [{ requestId: 42 }]);
    assert.deepEqual(callsFor("resume_playback"), [{ requestId: 42 }]);
    assert.match(root.querySelector(".toast.error")?.textContent ?? "", /companion copy incomplete/);
  } finally {
    finishConversion?.(summary);
    dispose();
    await tick();
  }
});

test("native conversion and cover drops keep their separate targets", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector('[title="Convert files…"]'));
    await tick();
    await drop(["/fixture/another.flac"], 250);
    assert.equal(calls.filter(([name]) => name === "analyze_paths").length, 1);
    assert.equal(calls.filter(([name]) => name === "list_convert_sources").length, 1);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    nextCover = {
      mime: "image/png",
      data_base64: "AA==",
      size_bytes: 2,
      width: 1,
      height: 1,
      picture_type: "CoverFront",
    };
    await drop(["/fixture/cover.png"], 150);
    assert.equal(calls.filter(([name]) => name === "read_cover_image").length, 1);
    assert.equal(calls.filter(([name]) => name === "analyze_paths").length, 1);
    assert.ok(root.querySelector(".tag-cover-frame img"));
  } finally {
    dispose();
    await tick();
  }
});

test("reversing the scroll at the end of the results leaves the wheel in control", async () => {
  localStorage.clear();
  const fixture = actual.mountTable(root, actual.fixtureFiles(100));
  try {
    await tick();
    const viewport = root.querySelector(".table-wrap");
    let scrollTop = 0;
    const writes = [];
    Object.defineProperty(viewport, "scrollTop", {
      get: () => scrollTop,
      set: (top) => {
        writes.push(top);
        scrollTop = top;
      },
    });

    // WebKit can report elastic overscroll past the last row before returning
    // inside the viewport as the user reverses direction.
    for (const top of [3000, 3003.5, 3001.5, 2996.75, 2981.5]) {
      scrollTop = top;
      viewport.dispatchEvent(new Event("scroll"));
      assert.equal(scrollTop, top);
    }
    assert.deepEqual(writes, []);
    assert.equal([...viewport.querySelectorAll("tr[data-path]")].at(-1)?.dataset.path, fixture.files.at(-1).path);

    fixture.update({ displayedFiles: fixture.files.slice(0, 3), filterKey: "short" });
    await tick();
    assert.deepEqual(writes, [0]);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 3);
  } finally {
    fixture.dispose();
  }
});

test("dragging rows past the window edge hands the present files out instead of reordering", async () => {
  localStorage.clear();
  const fixture = actual.mountTable(root, actual.fixtureFiles(6));
  const [first, second, third] = fixture.files.map((file) => file.path);
  const out = [];
  const reorders = [];
  fixture.update({
    selectedPaths: [first, second, third],
    missing: new Set([second]),
    onDragOut: (paths) => out.push(paths),
    onReorder: (order) => reorders.push(order),
  });
  try {
    await tick();
    const handle = root.querySelector(`tr[data-path="${CSS.escape(first)}"] .drag-handle`);
    const at = (type, x, y) =>
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    handle.dispatchEvent(at("mousedown", 100, 100));
    document.dispatchEvent(at("mousemove", 100, 140));
    assert.ok(document.querySelector(".row-drag-ghost"), "an internal drag is under way");
    document.dispatchEvent(at("mousemove", -5, 140));
    assert.deepEqual(out, [[first, third]]);
    assert.equal(document.querySelector(".row-drag-ghost"), null);
    document.dispatchEvent(at("mouseup", -5, 140));
    assert.deepEqual(reorders, []);
  } finally {
    fixture.dispose();
  }
});

test("switching away from the window cancels an unfinished row drag", async () => {
  localStorage.clear();
  const fixture = actual.mountTable(root, actual.fixtureFiles(4));
  const [first] = fixture.files.map((file) => file.path);
  const handedOff = [];
  const reordered = [];
  fixture.update({
    selectedPaths: [first],
    onDragOut: (paths) => handedOff.push(paths),
    onReorder: (paths) => reordered.push(paths),
  });
  try {
    await tick();
    const handle = root.querySelector("tr[data-path] .drag-handle");
    const at = (type, x, y) =>
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    handle.dispatchEvent(at("mousedown", 100, 100));
    document.dispatchEvent(at("mousemove", 100, 140));
    assert.ok(document.querySelector(".row-drag-ghost"));
    window.dispatchEvent(new Event("blur"));
    assert.equal(document.querySelector(".row-drag-ghost"), null);
    document.dispatchEvent(at("mousemove", -5, 140));
    document.dispatchEvent(at("mouseup", -5, 140));
    assert.deepEqual(handedOff, []);
    assert.deepEqual(reordered, []);
  } finally {
    fixture.dispose();
  }
});

test("the first click after a native row drag can select another track", async () => {
  localStorage.clear();
  const fixture = actual.mountTable(root, actual.fixtureFiles(4));
  const [first, second] = fixture.files.map((file) => file.path);
  fixture.update({ selectedPaths: [first], onDragOut: () => {} });
  try {
    await tick();
    const row = (path) => root.querySelector(`tr[data-path="${CSS.escape(path)}"]`);
    const at = (type, x, y) =>
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    row(first).querySelector(".drag-handle").dispatchEvent(at("mousedown", 100, 100));
    document.dispatchEvent(at("mousemove", -5, 140));
    // The native drop outside this window may leave no trailing DOM click.
    document.dispatchEvent(at("mouseup", -5, 140));

    row(second).dispatchEvent(at("mousedown", 130, 170));
    row(second).dispatchEvent(at("mouseup", 130, 170));
    click(row(second));
    assert.deepEqual(
      [...root.querySelectorAll("tr.selected")].map((item) => item.dataset.path),
      [second],
    );
  } finally {
    fixture.dispose();
  }
});

test("sorted rows can be dragged out in table order while dropping inside keeps the sort", async () => {
  localStorage.clear();
  const fixture = actual.mountTable(root, actual.fixtureFiles(4));
  const [first, second] = fixture.files.map((file) => file.path);
  const out = [];
  const reorders = [];
  fixture.update({
    sort: { column: "file", direction: "desc" },
    files: [...fixture.files].reverse(),
    displayedFiles: [...fixture.files].reverse(),
    selectedPaths: [first, second],
    onDragOut: (paths) => out.push(paths),
    onReorder: (order) => reorders.push(order),
  });
  try {
    await tick();
    const handle = root.querySelector(`tr[data-path="${CSS.escape(first)}"] .drag-handle`);
    const at = (type, x, y) =>
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    handle.dispatchEvent(at("mousedown", 100, 100));
    document.dispatchEvent(at("mousemove", 100, 140));
    assert.ok(document.querySelector(".row-drag-ghost"));
    assert.equal(root.querySelector(".drop-before, .drop-after"), null);
    document.dispatchEvent(at("mouseup", 100, 140));
    assert.deepEqual(out, []);
    assert.deepEqual(reorders, []);

    handle.dispatchEvent(at("mousedown", 100, 100));
    document.dispatchEvent(at("mousemove", -5, 140));
    assert.deepEqual(out, [[second, first]]);
  } finally {
    fixture.dispose();
  }
});

test("reordering a filtered album list keeps hidden tracks in the complete order", async (t) => {
  const dispose = await appFixture({ fileCount: 4 });
  try {
    const paths = ["/fixture/B/1 Cue.flac", "/fixture/A/2 Cue.flac", "/fixture/A/4 Hidden.flac", "/fixture/A/10 Cue.flac"];
    files = files.map((file, i) => ({ ...file, path: paths[i], file_name: paths[i].split("/").at(-1) }));
    await drop(["/fixture"]);
    input(root.querySelector('input[placeholder="Filter…"]'), "Cue");
    await tick();
    const row = (path) => root.querySelector(`tr[data-path="${path}"]`);
    t.mock.method(document, "elementFromPoint", () => row(paths[1]));
    const at = (type, x, y) => new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
    row(paths[0]).querySelector(".drag-handle").dispatchEvent(at("mousedown", 100, 100));
    document.dispatchEvent(at("mousemove", 140, 10));
    document.dispatchEvent(at("mouseup", 140, 10));
    input(root.querySelector('input[placeholder="Filter…"]'), "");
    await tick();
    assert.deepEqual([...root.querySelectorAll("tr[data-path]")].map((item) => item.dataset.path), paths);
    assert.equal(root.querySelector("thead [aria-sort]"), null);
  } finally {
    dispose();
    await tick();
  }
});

test("ten thousand path-keyed rows stay bounded and keep an editor through cache and scroll changes", async () => {
  localStorage.clear();
  const fixture = actual.mountTable(root);
  try {
    await tick();
    assert.ok(root.querySelectorAll("tr[data-path]").length <= 60);
    const path = fixture.files[1].path;
    fixture.update({ selectedPaths: [path], editingPath: path });
    await tick();
    const editor = root.querySelector(".fname-input");
    assert.ok(editor);
    assert.equal(document.activeElement, editor);
    assert.deepEqual([editor.selectionStart, editor.selectionEnd], [0, editor.value.length]);
    input(editor, "Kept draft");
    fixture.update({ tags: new Map([[path, tag]]), covers: new Map() });
    await tick();
    assert.equal(root.querySelector(".fname-input"), editor);
    assert.equal(editor.value, "Kept draft");
    fixture.scrollRef.current.scrollToPath(fixture.files[199].path);
    await tick();
    assert.ok(root.querySelectorAll("tr[data-path]").length <= 60);
    assert.equal(root.querySelector(".fname-input"), editor);
    fixture.update({ displayedFiles: [], filterKey: "none" });
    await tick();
    assert.match(root.textContent, /No files match/);
    fixture.update({ displayedFiles: fixture.files, filterKey: "" });
    await tick();
    assert.equal(root.querySelector("tr[data-path]").dataset.path, fixture.files[0].path);
  } finally {
    fixture.dispose();
  }
});

test("fifty thousand results stay navigable and artwork reads follow the mounted rows", async () => {
  const dispose = await appFixture({ fileCount: 50000 });
  try {
    const last = files.at(-1);
    trackTags.set(last.path, { artist: "Unique album artist for pagination" });
    await drop(["/fixture"]);
    assert.ok(root.querySelector("tr[data-path]"));
    assert.ok(root.querySelectorAll("tr[data-path]").length <= 60);
    const pagination = () => root.querySelector("nav[aria-label='Results pagination']");
    assert.match(pagination().textContent, /1–200\s*\/\s*50,000/);
    const page = pagination().querySelector("input");
    input(page, "250");
    page.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await tick();
    assert.match(pagination().textContent, /49,801–50,000\s*\/\s*50,000/);
    assert.equal(root.querySelector("tr[data-path]").getAttribute("aria-rowindex"), "49802");
    assert.ok(button("Next page").disabled);

    const reads = calls.filter(([command]) => command === "read_tags_batch").map(([, args]) => args);
    const artwork = reads.filter((args) => args.includePictures !== false);
    const metadata = reads.filter((args) => args.includePictures === false);
    assert.ok(artwork.length > 0 && artwork.every((args) => args.paths.length <= 8));
    assert.ok(metadata.length > 1 && metadata.every((args) => args.paths.length <= 256));

    input(root.querySelector('input[placeholder="Filter…"]'), "Unique album artist for pagination");
    await tick();
    assert.equal(pagination(), null);
    assert.equal(root.querySelector("tr[data-path]")?.dataset.path, last.path);
    input(root.querySelector('input[placeholder="Filter…"]'), "");
    await tick();
    assert.match(pagination().textContent, /1–200\s*\/\s*50,000/);
  } finally {
    dispose();
    await tick();
  }
});

test("bulk selection keeps mixed compilation state and serializes only the explicit change", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector('[title="Select all tracks"]'));
    await tick();
    enableTagEditing();
    const checkbox = root.querySelector(".tag-field-checkbox input");
    assert.ok(checkbox);
    assert.equal(checkbox.indeterminate, true);
    checkbox.checked = true;
    checkbox.dispatchEvent(new InputEvent("input", { bubbles: true }));
    assert.equal(checkbox.indeterminate, false);
    click(button("Save"));
    await tick();
    const write = calls.find(([name]) => name === "write_tags_batch");
    assert.equal(write[1].paths.length, 3);
    assert.equal(write[1].edits.compilation, true);
    assert.equal(write[1].edits.title, "Unset");
  } finally {
    dispose();
    await tick();
  }
});

test("removing the row that holds album evidence keeps it on a remaining member", async () => {
  const dispose = await appFixture();
  try {
    const members = files.slice(0, 2).map((file) => file.path);
    const proof = {
      version: 1,
      files: members.map((path) => ({ path })),
      source_paths: members,
      measurement: { integrated_lufs: -19, true_peak: 0.6 },
    };
    files[0] = { ...files[0], album_loudness: proof };
    files[1] = {
      ...files[1],
      album_loudness: { version: 1, complete: false, error: "Previous measurement failed" },
    };
    await drop(["/fixture/report.json"]);
    const rows = () => [...root.querySelectorAll("tr[data-path]")];
    const column = [...root.querySelectorAll(".results th")].findIndex(
      (header) => header.textContent.trim() === "Album LUFS",
    );
    assert.ok(column >= 0);
    assert.deepEqual(rows().map((row) => row.cells[column].textContent), ["-19.0", "-19.0", "—"]);

    click(rows()[0].querySelector(".rowdel button"));
    await tick();
    assert.deepEqual(rows().map((row) => row.cells[column].textContent), ["-19.0", "—"]);

    saveResult = "/fixture/remaining.csv";
    click(button("Save…"));
    await tick();
    const saved = calls.find(([name]) => name === "save_report_json")[1].report.files;
    assert.equal(saved[0].path, members[1]);
    assert.deepEqual(saved[0].album_loudness, proof);
    assert.equal(saved[1].album_loudness, undefined);
  } finally {
    dispose();
    await tick();
  }
});

test("a pending rename protects the list from an import using the old path", async () => {
  const dispose = await appFixture();
  let finishRename;
  renameGate = new Promise((resolve) => (finishRename = resolve));
  const scans = () => calls.filter(([command]) => command === "analyze_paths");
  const rowPaths = () => [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path);
  try {
    await drop(["/fixture"]);
    const name = root.querySelector("tr[data-path] .fname");
    for (const [target, time] of [[name.closest("tr"), 1000], [name, 2000]]) {
      const event = new MouseEvent("click", { bubbles: true });
      Object.defineProperty(event, "timeStamp", { value: time });
      target.dispatchEvent(event);
      await tick();
    }
    const editor = root.querySelector(".fname-input");
    assert.ok(editor);
    input(editor, "Renamed");
    for (const key of ["Enter", "Escape"]) {
      editor.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, isComposing: true }));
      await tick();
      assert.equal(root.querySelector(".fname-input"), editor);
      assert.ok(!calls.some(([command]) => command === "rename_file"));
    }
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await tick();
    assert.ok(calls.some(([command]) => command === "rename_file"));
    dropHandler({ payload: { type: "enter", position: { x: 30, y: 30 }, paths: ["/extra"] } });
    assert.match(root.querySelector(".drop-guard").textContent, /Renaming a file/);
    await drop(["/extra"]);
    assert.equal(scans().length, 1, "an import must wait for the rename");
    assert.equal(button("Add titles…").disabled, true);

    const previousPath = files[0].path;
    const renamed = "/fixture/Renamed.flac";
    files[0] = { ...files[0], path: renamed, file_name: "Renamed.flac" };
    finishRename();
    await tick();
    assert.ok(rowPaths().includes(renamed));
    assert.ok(!rowPaths().includes(previousPath));
    files.push({ ...files[1], path: "/extra/New.flac", file_name: "New.flac" });
    await drop(["/extra"]);
    assert.ok(scans()[1][1].listed.some((file) => file.path === renamed));
    assert.ok(rowPaths().includes("/extra/New.flac"));
  } finally {
    finishRename();
    dispose();
    await tick();
  }
});

test("renaming a track cannot take the path of a missing report row", async () => {
  const dispose = await appFixture();
  try {
    const original = files.map((file) => file.path);
    missingFixtures.add(original[1]);
    await drop(["/fixture/report.json"]);
    const name = root.querySelector("tr[data-path] .fname");
    for (const time of [1000, 2000]) {
      const event = new MouseEvent("click", { bubbles: true });
      Object.defineProperty(event, "timeStamp", { value: time });
      name.dispatchEvent(event);
      await tick();
    }
    const editor = root.querySelector(".fname-input");
    assert.ok(editor);
    input(editor, original[1].slice("/fixture/".length, -".flac".length));
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await tick();

    assert.deepEqual([...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path), original);
    assert.match(root.querySelector(".toast.error").textContent, /already listed/);
    assert.ok(root.querySelector(".fname-input"), "the name stays editable after the refusal");
  } finally {
    dispose();
    await tick();
  }
});

test("renaming a track preserves its selection, tags and historical album loudness in exports", async () => {
  const dispose = await appFixture();
  try {
    const originalPaths = files.slice(0, 2).map((file) => file.path);
    files[0] = {
      ...files[0],
      album_loudness: {
        version: 1,
        files: originalPaths.map((path) => ({ path })),
        source_paths: originalPaths,
        measurement: { integrated_lufs: -18.5, true_peak: 0.6 },
      },
    };
    await drop(["/fixture"]);
    const name = root.querySelectorAll("tr[data-path] .fname")[1];
    for (const time of [1000, 2000]) {
      const event = new MouseEvent("click", { bubbles: true });
      Object.defineProperty(event, "timeStamp", { value: time });
      name.dispatchEvent(event);
      await tick();
    }
    const editor = root.querySelector(".fname-input");
    assert.ok(editor);
    input(editor, "Renamed");
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await tick();
    const renamed = "/fixture/Renamed.flac";
    assert.equal(root.querySelector("tr.selected").dataset.path, renamed);
    assert.ok(root.querySelector(".tag-panel"));

    saveResult = "/fixture/report.csv";
    click(button("Save…"));
    await tick();
    for (const command of ["save_report_csv", "save_report_json"]) {
      const exported = calls.find(([name]) => name === command)[1].report;
      const album = exported.files.find((file) => file.path === originalPaths[0]).album_loudness;
      assert.deepEqual(album.source_paths, [originalPaths[0], renamed]);
      assert.deepEqual(album.files.map((file) => file.path), originalPaths);
      assert.equal(album.measurement.integrated_lufs, -18.5);
      assert.equal(album.historical, true);
      assert.equal(exported.files.some((file) => file.path === renamed), true);
    }

    await drop([renamed]);
    const [, rescan] = calls.filter(([name]) => name === "analyze_paths").at(-1);
    const previousAlbum = rescan.listed.find((file) => file.path === originalPaths[0]);
    assert.equal(previousAlbum.has_album_evidence, true);
    assert.equal(previousAlbum.album_loudness, undefined);
  } finally {
    dispose();
    await tick();
  }
});

test("known missing paths survive unrelated removals and new audio imports", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    missingFixtures.add(files[0].path);
    click(button("Check that every listed file is still on disk"));
    await tick();
    const locate = () => button("Locate the 1 missing file in another folder");
    assert.ok(locate());
    click(root.querySelectorAll("tr[data-path] .rowdel button")[1]);
    await tick();
    assert.ok(locate(), "removing another track keeps the missing indicator");

    const next = { ...files[2], path: "/extra/New.flac", file_name: "New.flac" };
    analysisResult = {
      report: { root: "/extra", files: [next], has_flac: true },
      skipped: 0,
      cancelled: false,
      album_updates: {},
    };
    await drop(["/extra"]);
    assert.ok(locate(), "adding an unrelated track keeps the missing indicator");
    assert.equal(root.querySelectorAll("tr[data-path] .fname-missing").length, 1);
    click(root.querySelector(`tr[data-path="${files[0].path}"] .rowdel button`));
    await tick();
    assert.equal(locate(), undefined);
  } finally {
    dispose();
    await tick();
  }
});

test("reopening a report with identical paths checks for returning files", async () => {
  const dispose = await appFixture();
  try {
    missingFixtures.add(files[0].path);
    await drop(["/fixture/report.json"]);
    const locate = () => button("Locate the 1 missing file in another folder");
    assert.ok(locate());

    calls.length = 0;
    missingFixtures.clear();
    await drop(["/fixture/report.json"]);
    assert.equal(locate(), undefined);
    assert.ok(calls.some(([command]) => command === "missing_paths"));
    assert.ok(calls.some(([command, args]) =>
      command === "read_tags_batch" && args.paths.includes(files[0].path),
    ));
  } finally {
    dispose();
    await tick();
  }
});

test("relocation exports the new filename and keeps album evidence historical", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    files[1] = {
      ...files[1],
      path: "/fixture/Track\\2.flac",
      file_name: "Track\\2.flac",
    };
    const original = files.map((file) => file.path);
    files[0] = {
      ...files[0],
      album_loudness: {
        version: 1,
        files: original.map((path) => ({ path })),
        source_paths: original,
        measurement: { integrated_lufs: -18.5 },
      },
    };
    const moved = "/new/Archive\\Part/Track\\2.FLAC";
    missingFixtures = new Set([original[1]]);
    relocationFixtures = [{ from: original[1], to: moved }];
    await drop(["/fixture/report.json"]);
    openResult = "/new";
    click(button("Locate the 1 missing file in another folder"));
    await tick();

    const rows = [...root.querySelectorAll("tr[data-path]")];
    assert.deepEqual(rows.map((row) => row.dataset.path), [original[0], moved]);
    assert.match(rows[1].querySelector(".fname").textContent, /Track\\2\.FLAC/);
    click(button("Write the current listing back over the report it was loaded from"));
    await tick();

    const exported = calls.find(([name]) => name === "save_report_json")[1].report;
    assert.equal(exported.files[1].file_name, "Track\\2.FLAC");
    const proof = exported.files[0].album_loudness;
    assert.deepEqual(proof.source_paths, [original[0], moved]);
    assert.deepEqual(proof.files.map((file) => file.path), original);
    assert.equal(proof.historical, true);
    assert.equal(proof.measurement.integrated_lufs, -18.5);
  } finally {
    dispose();
    await tick();
  }
});

test("rescanning a relocated album member retires the proof held by a different folder", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    const original = files.map((file) => file.path);
    files[0] = {
      ...files[0],
      album_loudness: {
        version: 1,
        files: original.map((path) => ({ path })),
        source_paths: original,
        measurement: { integrated_lufs: -19, true_peak: 0.6 },
      },
    };
    const moved = "/new/Archive/track-1.flac";
    missingFixtures.add(original[1]);
    relocationFixtures = [{ from: original[1], to: moved }];
    await drop(["/fixture/report.json"]);
    openResult = "/new";
    click(button("Locate the 1 missing file in another folder"));
    await tick();
    const albumColumn = [...root.querySelectorAll("thead th")].findIndex(
      (header) => header.textContent.trim() === "Album LUFS",
    );
    const levels = () => [...root.querySelectorAll("tr[data-path]")]
      .map((row) => row.cells[albumColumn].textContent);
    assert.deepEqual(levels(), ["-19.0", "-19.0"]);

    analysisResult = {
      report: { root: "/new/Archive", files: [{ ...files[1], path: moved }], has_flac: true },
      skipped: 0,
      cancelled: false,
      album_updates: {},
    };
    await drop([moved]);

    assert.deepEqual(levels(), ["—", "—"]);
    saveResult = "/fixture/updated.csv";
    click(button("Save…"));
    await tick();
    const saved = calls.find(([name]) => name === "save_report_json")[1].report.files;
    assert.ok(saved.every((file) => file.album_loudness == null));
  } finally {
    dispose();
    await tick();
  }
});

test("resetting a tag draft also discards a pending cover import", async () => {
  const dispose = await appFixture();
  let finish;
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(title, "Unsaved");
    nextCover = new Promise((resolve) => (finish = resolve));
    await drop(["/fixture/cover.png"], 150);
    assert.ok(root.querySelector(".tag-cover-overlay .spinner"));
    assert.equal(button("Save").disabled, true, "the current cover has not finished loading");

    click(button("Reset"));
    assert.equal(root.querySelector(".tag-cover-overlay"), null);
    finish({
      mime: "image/png",
      data_base64: "AA==",
      size_bytes: 2,
      width: 1,
      height: 1,
      picture_type: "CoverFront",
    });
    await tick();
    assert.equal(title.value, tag.title);
    assert.equal(root.querySelector(".tag-cover-frame img"), null);
    assert.equal(button("Save").disabled, true);
  } finally {
    finish?.();
    dispose();
    await tick();
  }
});

test("a partial tag save explains the failed file and keeps the edit available", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  try {
    await drop(["/fixture"]);
    click(button("Select all tracks"));
    await tick();
    enableTagEditing();
    const title = [...root.querySelectorAll(".tag-field")]
      .find((field) => field.textContent.includes("Title"))
      .querySelector("input");
    input(title, "Retry title");
    tagWriteResult = {
      total: 2,
      written: 1,
      failed: 1,
      errors: ["track-1.flac: permission denied"],
    };
    click(button("Save"));
    await tick();
    assert.match(root.querySelector(".toast.error").textContent, /1\/2 tracks updated.*track-1\.flac: permission denied/);
    assert.equal(title.value, "Retry title");
    assert.equal(button("Save").disabled, false);
  } finally {
    dispose();
    await tick();
  }
});

test("an artwork read from a retired selection cannot stage a cover on its successor", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    let finish;
    nextCover = new Promise((resolve) => {
      finish = resolve;
    });
    await drop(["/fixture/cover.png"], 150);
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    await tick();
    finish({
      mime: "image/png",
      data_base64: "AA==",
      size_bytes: 2,
      width: 1,
      height: 1,
      picture_type: "CoverFront",
    });
    await tick();
    assert.equal(root.querySelector("tr.selected").dataset.path, files[1].path);
    assert.equal(root.querySelector(".tag-cover-frame img"), null);
    assert.equal(button("Save").disabled, true);
  } finally {
    dispose();
    await tick();
  }
});

test("hiding the tag panel keeps the selected track available for analysis", async () => {
  const dispose = await inspectionFixture();
  let failRead;
  try {
    await drop(["/fixture"]);
    click(root.querySelectorAll("tr[data-path] .fname")[1]);
    await tick();
    enableTagEditing();
    nextCover = new Promise((_, reject) => {
      failRead = reject;
    });
    await drop(["/fixture/cover.png"], 150);
    assert.ok(calls.some(([command]) => command === "read_cover_image"));
    click(button("Hide the tag panel"));
    await tick();
    assert.equal(root.querySelector(".tag-panel"), null);
    failRead(Error("retired cover read"));
    await tick();
    assert.doesNotMatch(root.textContent, /retired cover read/);
    assert.equal(root.querySelector("tr.selected").dataset.path, files[1].path);
    assert.equal(root.querySelector(".track-preview h2").textContent, files[1].file_name);
    click(button("Full analysis"));
    await tick();
    assert.equal(root.querySelector(".track-inspector h2").textContent, files[1].file_name);
    click(button("Back to table"));
    click(button("Tags"));
    await tick();
    assert.ok(root.querySelector(".tag-panel"));
  } finally {
    dispose();
    await tick();
  }
});

test("extracting multiple covers keeps their original role if the picker changes", async () => {
  const dispose = await appFixture({ fileCount: 1 });
  let finishFirst;
  try {
    trackTags.set(files[0].path, {
      pictures: ["AA==", "AQ=="].map((data_base64) => ({
        mime: "image/png",
        data_base64,
        picture_type: "CoverFront",
        width: 1,
        height: 1,
        size_bytes: 1,
      })),
    });
    coverExtraction = ({ index }) =>
      index === 1
        ? new Promise((resolve) => {
            finishFirst = resolve;
          })
        : "/fixture/cover-2.png";
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    click(root.querySelector('button[title^="Extract all 2 Front cover"]'));
    await tick();
    input(root.querySelector(".tag-cover-role"), "CoverBack");
    finishFirst("/fixture/cover.png");
    await tick();
    assert.deepEqual(
      calls.filter(([command]) => command === "extract_cover_art")
        .map(([, args]) => [args.index, args.pictureType]),
      [[1, "CoverFront"], [2, "CoverFront"]],
    );
  } finally {
    finishFirst?.("/fixture/cover.png");
    dispose();
    await tick();
  }
});

test("the report dialog preserves literal backslashes in a Unix folder", async () => {
  const dispose = await appFixture();
  try {
    const dir = "/fixture/Disc\\One";
    files = files.map((file) => ({ ...file, path: dir + "/" + file.file_name }));
    await drop([dir]);
    click(button("Save…"));
    await tick();
    assert.equal(lastSaveOptions.defaultPath, "/fixture/Disc\\One/Disc\\One.csv");
  } finally {
    dispose();
    await tick();
  }
});

test("a failed native save dialog shows the error before any report is written", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    saveResult = new Error("Save dialog unavailable");
    click(button("Save…"));
    await tick();
    assert.match(root.querySelector(".toast.error").textContent, /Save dialog unavailable/);
    assert.ok(!calls.some(([name]) => name.startsWith("save_report_")));
  } finally {
    dispose();
    await tick();
  }
});

test("an in-place report update prevents overlapping writes from toolbar and native menu", async () => {
  const dispose = await appFixture();
  let finishUpdate;
  try {
    await drop(["/fixture/report.json"]);
    const update = button("Write the current listing back over the report it was loaded from");
    const writes = () => calls.filter(([command]) => command.startsWith("save_report_"));
    jsonExportGate = new Promise((resolve) => (finishUpdate = resolve));
    saveResult = "/fixture/report.json";
    click(update);
    await tick();
    assert.equal(writes().length, 1);

    click(update);
    click(button("Save…"));
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "export_json" });
    }
    await tick();
    assert.equal(writes().length, 1);
    assert.equal(update.disabled, true);
    assert.equal(button("Save…").disabled, true);

    finishUpdate();
    await tick();
    assert.equal(update.disabled, false);
    click(update);
    await tick();
    assert.equal(writes().length, 2);
  } finally {
    finishUpdate?.();
    await tick();
    dispose();
    await tick();
  }
});

test("combined report export acknowledges the saved CSV if JSON export fails", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    saveResult = "/fixture/report.csv";
    jsonExportError = "JSON report exceeds the 64 MiB import limit.";
    click(button("Save…"));
    await tick();
    assert.match(root.querySelector(".toast.error").textContent, /CSV saved.*JSON report exceeds/);
    const writes = calls.filter(([name]) => name.startsWith("save_report_"));
    assert.deepEqual(writes.map(([name]) => name), ["save_report_csv", "save_report_json"]);
  } finally {
    dispose();
    await tick();
  }
});

test("reports and playlists export the full list in the active table sort order", async () => {
  const dispose = await appFixture();
  try {
    files[0] = { ...files[0], file_name: "C Folk.flac" };
    files[1] = { ...files[1], file_name: "A Jazz.flac" };
    files[2] = { ...files[2], file_name: "B Folk.flac" };
    await drop(["/fixture/report.json"]);
    const sortFile = root.querySelector("thead .th-sort");
    assert.equal(sortFile.textContent.trim(), "File");
    click(sortFile);
    input(root.querySelector('input[placeholder="Filter…"]'), "Folk");
    assert.deepEqual(
      [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path),
      [files[2].path, files[0].path],
    );
    saveResult = "/fixture/sorted.csv";
    click(button("Save…"));
    await tick();
    for (const listener of listeners.get("menu://action") ?? []) listener({ payload: "export_m3u" });
    await tick();
    click(button("Write the current listing back over the report it was loaded from"));
    await tick();

    const expected = [files[1].path, files[2].path, files[0].path];
    const exports = calls
      .filter(([name]) => ["save_report_csv", "save_report_json", "save_playlist"].includes(name));
    assert.deepEqual(exports.map(([name]) => name), ["save_report_csv", "save_report_json", "save_playlist", "save_report_json"]);
    for (const [command, args] of exports) {
      const entries = command === "save_playlist" ? args.entries : args.report.files;
      assert.deepEqual(entries.map((file) => file.path), expected, command);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("File starts with the album icon and cycles through both filename directions", async () => {
  const dispose = await appFixture({ fileCount: 3 });
  try {
    const paths = ["/fixture/B/01.flac", "/fixture/A/02.flac", "/fixture/A/03.flac"];
    files = files.map((file, i) => ({ ...file, path: paths[i], file_name: paths[i].split("/").at(-1) }));
    await drop(["/fixture"]);
    const sortFile = [...root.querySelectorAll("thead .th-sort")]
      .find((element) => element.textContent.trim() === "File");
    const header = sortFile.closest("th");
    const order = () => [...root.querySelectorAll("tr[data-path]")].map((row) => row.dataset.path);
    for (let cycle = 0; cycle < 2; cycle++) {
      assert.equal(header.getAttribute("aria-sort"), "other");
      assert.ok(sortFile.querySelector(".lucide-layers"));
      assert.match(sortFile.getAttribute("aria-description"), /by album/);
      assert.deepEqual(order(), [paths[1], paths[2], paths[0]]);
      click(sortFile);
      assert.equal(header.getAttribute("aria-sort"), "ascending");
      assert.deepEqual(order(), paths);
      click(sortFile);
      assert.equal(header.getAttribute("aria-sort"), "descending");
      assert.deepEqual(order(), [...paths].reverse());
      click(sortFile);
    }
  } finally {
    dispose();
    await tick();
  }
});

test("an extended playlist waits for tags already being read and uses their titles", async () => {
  const dispose = await appFixture({ fileCount: 2 });
  let finishTags;
  try {
    tagReadGate = new Promise((resolve) => (finishTags = resolve));
    trackTags.set(files[0].path, { title: "First title", artist: "First artist" });
    trackTags.set(files[1].path, { title: "Second title", artist: "Second artist" });
    await drop(["/fixture"]);
    assert.equal(calls.filter(([command]) => command === "read_tags_batch").length, 1);

    saveResult = "/fixture/album.m3u8";
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "export_m3u_extended" });
    }
    await tick();
    assert.equal(calls.some(([command]) => command === "save_playlist"), false);

    finishTags();
    await tick();
    const [, { entries, format }] = calls.find(([command]) => command === "save_playlist");
    assert.equal(format, "Extended");
    assert.deepEqual(entries.map(({ title, artist }) => [title, artist]), [
      ["First title", "First artist"],
      ["Second title", "Second artist"],
    ]);
    assert.equal(calls.filter(([command]) => command === "read_tags_batch").length, 1);
  } finally {
    finishTags?.();
    await tick();
    dispose();
    await tick();
  }
});

test("a renamed loose track supplies its new name to the export dialog", async () => {
  const dispose = await appFixture({ fileCount: 1 });
  try {
    await drop([files[0].path]);
    const cell = root.querySelector("tr[data-path] .fname");
    for (const time of [1000, 2000]) {
      const event = new MouseEvent("click", { bubbles: true });
      Object.defineProperty(event, "timeStamp", { value: time });
      cell.dispatchEvent(event);
      await tick();
    }
    const editor = root.querySelector(".fname-input");
    assert.ok(editor);
    input(editor, "New name");
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await tick();

    click(button("Save…"));
    await tick();
    assert.equal(lastSaveOptions.defaultPath, "/fixture/New name.csv");
  } finally {
    dispose();
    await tick();
  }
});

test("a native export captures manual order before the destination picker yields", async () => {
  let dispose, reorder;
  const before = actual.fixtureFiles(3).reverse();
  const controller = actual.createRoot((cleanup) => {
    dispose = cleanup;
    const [order, setOrder] = actual.createSignal(before);
    reorder = setOrder;
    return actual.useExports({
      report: { root: "/fixture", files: before, has_flac: true },
      reportPath: null,
      get orderedFiles() {
        return order();
      },
      targets: ["/fixture"],
      busy: false,
      playlistTags: async () => new Map(),
      onToast() {},
    });
  });
  let choose;
  saveResult = new Promise((resolve) => {
    choose = resolve;
  });
  calls.length = 0;
  try {
    const pending = controller.exportReport("json");
    reorder([...before].reverse());
    choose("/fixture/report.json");
    await pending;
    const saved = calls.find(([name]) => name === "save_report_json");
    assert.deepEqual(
      saved[1].report.files.map((file) => file.path),
      before.map((file) => file.path),
    );
  } finally {
    dispose();
    saveResult = null;
  }
});

test("the bitrate columns are opt-in and their visibility survives reopening", async () => {
  let dispose = await appFixture();
  const header = (key) => root.querySelector(`thead th[data-col-key="${key}"]`);
  try {
    await drop(["/fixture"]);
    assert.equal(header("bitrate"), null);
    assert.equal(header("estBitrate"), null);
    root.querySelector("thead").dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 }),
    );
    const option = (name) => [...root.querySelectorAll(".column-menu label")].find(
      (label) => label.textContent.trim() === name,
    )?.querySelector("input");
    assert.ok(option("Est. bitrate"));
    click(option("Est. bitrate"));
    await tick();
    assert.ok(header("estBitrate"));
    assert.equal(header("bitrate"), null);
    assert.ok(option("Bitrate"));
    click(option("Bitrate"));
    await tick();
    assert.equal(header("bitrate").nextElementSibling, header("estBitrate"));

    dispose();
    dispose = actual.mountApp(root);
    await tick();
    await drop(["/fixture"]);
    assert.ok(header("estBitrate"));
    assert.equal(header("bitrate").nextElementSibling, header("estBitrate"));
  } finally {
    dispose();
  }
});

test("Folder and Path can be shown from the header menu without losing focus", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    root.querySelector("thead").dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 }),
    );
    await tick();
    for (const [key, name] of [["folder", "Folder"], ["path", "Path"]]) {
      const header = () => root.querySelector(`thead th[data-col-key="${key}"]`);
      const option = () => [...root.querySelectorAll(".column-menu label")].find(
        (label) => label.textContent.trim() === name,
      ).querySelector("input");
      assert.equal(header(), null);
      const checkbox = option();
      assert.equal(checkbox.checked, false);
      checkbox.focus();
      click(checkbox);
      await tick();
      assert.equal(header().textContent, name);
      assert.equal(checkbox.checked, true);
      assert.equal(option(), checkbox);
      assert.equal(document.activeElement, checkbox);
    }
  } finally {
    dispose();
  }
});

test("the playback tooltip reports the opened PCM rates and updates after a stream reopen", async () => {
  const dispose = await appFixture();
  const status = () => root.querySelector(".playback-output-status");
  const opened = (request_id, output_rate) => {
    for (const listener of listeners.get("playback://started") ?? []) {
      listener({ payload: { request_id, transport: { mode: "pcm", source_rate: 44100, output_rate } } });
    }
  };
  try {
    await drop(["/fixture"]);
    click(button("Play"));
    await tick();
    opened(42, 48000);
    assert.equal(status().textContent, "Playing PCM");
    assert.match(status().title, /Source PCM: 44\.1 kHz\nOutput stream: 48 kHz\nApp resampling: Yes/);

    click(button("Pause"));
    opened(42, 44100);
    opened(41, 96000);
    assert.equal(status().textContent, "Paused PCM");
    assert.match(status().title, /Source PCM: 44\.1 kHz\nOutput stream: 44\.1 kHz\nApp resampling: No/);
  } finally {
    dispose();
  }
});

test("refreshing DAC choices retains the saved device when it becomes available", async () => {
  const fixture = actual.mountOutput(root);
  try {
    const select = root.querySelector('select[aria-label="DoP DAC"]');
    assert.equal(select.value, "saved-dac");
    fixture.update([
      { id: "other-dac", name: "Other DAC" },
      { id: "saved-dac", name: "Saved DAC" },
    ]);
    await tick();
    assert.equal(select.value, "saved-dac");
  } finally {
    fixture.dispose();
  }
});

test("changing the integer output revokes the DoP confirmation for the previous DAC", async () => {
  const fixture = actual.mountOutput(root);
  try {
    const mode = root.querySelector('select[aria-label="Playback output"]');
    input(mode, "integer");
    const integerOutput = root.querySelector('select[aria-label="Integer PCM output"]');
    assert.equal(integerOutput.value, "saved-dac");

    fixture.update([
      { id: "other-dac", name: "Other DAC" },
      { id: "saved-dac", name: "Saved DAC" },
    ]);
    await tick();
    assert.equal(integerOutput.value, "saved-dac");

    input(mode, "dop");
    assert.equal(root.querySelector(".playback-output-confirm input").checked, true);
    input(mode, "integer");
    input(root.querySelector('select[aria-label="Integer PCM output"]'), "other-dac");
    input(mode, "dop");
    assert.equal(root.querySelector('select[aria-label="DoP DAC"]').value, "other-dac");
    assert.equal(root.querySelector(".playback-output-confirm input").checked, false);
  } finally {
    fixture.dispose();
  }
});

test("changing lossy conversion formats retains an available bitrate selection", async () => {
  const fixture = actual.mountConversionSettings(root);
  try {
    const select = [...root.querySelectorAll("select")].find((element) =>
      element.querySelector('option[value="auto"]'),
    );
    assert.equal(select.value, "192");
    fixture.update("mp3");
    await tick();
    assert.equal(select.value, "192");
  } finally {
    fixture.dispose();
  }
});

test("keyboard and background media commands share playback while editors keep their shortcuts", async () => {
  const dispose = await appFixture();
  const key = (target, value, extra = {}) =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...extra }),
    );
  const emit = (name, payload) => {
    for (const listener of listeners.get(name) ?? []) listener({ payload });
  };
  const plays = () => calls.filter(([name]) => name === "play_track");
  try {
    await drop(["/fixture"]);
    key(root, " ");
    await tick();
    assert.equal(plays().length, 1);
    assert.equal(plays()[0][1].path, files[0].path);
    emit("playback://started", { request_id: 42, transport: pcmTransport });
    key(root, " ");
    await tick();
    assert.equal(calls.filter(([name]) => name === "pause_playback").length, 1);
    emit("media://action", "pause");
    await tick();
    assert.equal(calls.filter(([name]) => name === "pause_playback").length, 1);
    emit("media://action", "play");
    await tick();
    assert.equal(calls.filter(([name]) => name === "resume_playback").length, 1);
    key(root, "MediaPlayPause");
    emit("media://action", "toggle");
    await tick();
    assert.equal(
      calls.filter(([name]) => name === "pause_playback").length,
      2,
      "native events are not duplicated by DOM media keys",
    );
    key(root, "ArrowRight", { ctrlKey: true });
    await tick();
    assert.equal(plays().at(-1)[1].path, files[1].path);
    emit("playback://started", { request_id: 42, transport: pcmTransport });
    key(root, "ArrowLeft", { metaKey: true });
    await tick();
    assert.equal(plays().at(-1)[1].path, files[0].path);
    const before = plays().length;
    key(root.querySelector('input[placeholder="Filter…"]'), " ");
    key(button("Select all tracks"), " ");
    key(root, " ", { repeat: true });
    emit("media://action", "quit");
    await tick();
    assert.equal(plays().length, before);
  } finally {
    dispose();
    await tick();
  }
  assert.equal((listeners.get("media://action") ?? new Set()).size, 0);
});

test("desktop settings switch from a partial report to full checks without duplicating a track", async () => {
  const dispose = await inspectionFixture();
  const openSettings = () => {
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "preferences" });
    }
  };
  const lastScan = () => calls.filter(([name]) => name === "analyze_paths").at(-1)?.[1];
  const selected = ["authenticity", "spectrum", "bit-depth", "flac-md5"];
  const full = {
    ...files[0],
    lattice_score: 0.001,
    integrated_lufs: -14,
    samples_per_channel: 44100,
    spectral_rolloff_85_hz: 1320,
  };
  const partial = { ...full, clipping: null, integrated_lufs: null, analyses_run: selected };
  const setResult = (track) => {
    analysisResult = {
      report: { root: "/fixture", files: [track], has_flac: true },
      skipped: 0,
      cancelled: false,
      album_updates: {},
    };
  };
  const checksColumn = () => root.querySelector('th[data-col-key="checks"]');
  const checksHeading = () =>
    [...root.querySelectorAll(".track-inspector .inspect-report-heading")].find(
      (heading) => heading.textContent === "Checks without results",
    );
  try {
    openSettings();
    click(button("Authenticity and integrity only"));
    assert.equal(button("Authenticity and integrity only").disabled, true);
    click(root.querySelector(".preferences-inner .cover-modal-close"));
    setResult(partial);
    await drop([full.path]);
    assert.deepEqual(lastScan().analyses, selected);
    assert.equal(checksColumn(), null, "Checks is hidden by default");

    root.querySelector("thead").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    const checksLabel = [...root.querySelectorAll(".column-menu label")].find(
      (label) => label.textContent.trim() === "Checks",
    );
    assert.ok(checksLabel);
    checksLabel.querySelector("input").dispatchEvent(new InputEvent("input", { bubbles: true }));
    click(root.querySelector(".column-menu-backdrop"));
    assert.ok(checksColumn(), "the context menu shows Checks");
    assert.match(
      root.querySelector('td[title*="Loudness: Not selected"]').title,
      /Clipping and true peak: Not selected/,
    );

    click(button("Full analysis"));
    await tick();
    const report = root.querySelector(".track-inspector .inspect-report");
    const coverage = root.querySelector(".track-inspector .inspect-analysis-status");
    assert.match(coverage.title, /Loudness: Not selected/);
    assert.match(report.textContent, /Track RMS—Crest factor—/);
    click(coverage);
    assert.equal(report.open, false);
    report.querySelector("summary").click();
    assert.equal(report.open, true);
    assert.match(checksHeading().nextElementSibling.textContent, /Loudness · Not selected/);
    click(button("Back to table"));

    openSettings();
    click(button("All checks"));
    click(root.querySelector(".preferences-inner .cover-modal-close"));
    setResult(full);
    await drop([full.path]);
    assert.equal(lastScan().analyses, null);
    assert.deepEqual(lastScan().listed[0].analyses_run, selected);
    assert.equal(lastScan().listed[0].signal_revision, full.signal_revision ?? null);
    assert.equal(lastScan().listed[0].samples_per_channel, 44100);
    assert.equal(lastScan().listed[0].spectral_rolloff_85_hz, 1320);
    assert.equal(root.querySelectorAll("tr[data-path]").length, 1);
    assert.equal(root.querySelector('td[title*="Loudness: Not selected"]'), null);
    click(button("Full analysis"));
    await tick();
    assert.equal(checksHeading(), undefined);
    assert.match(root.querySelector(".inspect-metrics").textContent, /-14.0 LUFS/);
  } finally {
    dispose();
  }
});

test("Escape dismisses the shared settings choice before closing the settings window", async () => {
  const dispose = await appFixture();
  try {
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "preferences" });
    }
    const settings = () => root.querySelector(".preferences-inner");
    click([...settings().querySelectorAll('[role="tab"]')].find((tab) => tab.textContent.trim() === "Spectrograms"));
    const trigger = settings().querySelector('[role="combobox"][aria-label="Inspector quality"]');
    click(trigger);
    await tick();
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    const escape = () => trigger.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", bubbles: true, cancelable: true,
    }));
    escape();
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.ok(settings());
    click(trigger);
    await tick();
    click([...document.querySelectorAll('[role="option"]')].find((option) => option.textContent.includes("Fast")));
    assert.match(trigger.textContent, /Fast/);
    escape();
    assert.equal(settings(), null);
  } finally {
    dispose();
  }
});

test("settings tabs move selection and focus together with the keyboard", async () => {
  const dispose = await appFixture();
  try {
    for (const listener of listeners.get("menu://action") ?? []) {
      listener({ payload: "preferences" });
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const list = root.querySelector('[role="tablist"][aria-label="Settings sections"]');
    assert.ok(list);
    const [analysis, spectrograms, general] = list.querySelectorAll('[role="tab"]');
    const expectSelected = (tab) => {
      const tabs = [analysis, spectrograms, general];
      assert.deepEqual(tabs.filter((item) => item.tabIndex === 0), [tab]);
      assert.deepEqual(tabs.filter((item) => item.getAttribute("aria-selected") === "true"), [tab]);
      assert.equal(document.activeElement, tab);
      const panel = document.getElementById(tab.getAttribute("aria-controls"));
      assert.equal(panel.getAttribute("role"), "tabpanel");
      assert.equal(panel.getAttribute("aria-labelledby"), tab.id);
    };
    const key = (tab, key, modifiers = {}) =>
      tab.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }));
    expectSelected(analysis);
    key(analysis, "ArrowLeft");
    expectSelected(general);
    key(general, "ArrowRight");
    expectSelected(analysis);
    key(analysis, "ArrowRight");
    expectSelected(spectrograms);
    assert.ok(button("Inspector quality"));
    key(spectrograms, "ArrowRight", { ctrlKey: true });
    expectSelected(spectrograms);
    key(spectrograms, "End");
    expectSelected(general);
    key(general, "Home");
    expectSelected(analysis);
    click(spectrograms);
    expectSelected(spectrograms);
  } finally {
    dispose();
  }
});

test("the General settings leave the tag panel in its current session mode", async () => {
  const dispose = await appFixture();
  try {
    await drop(["/fixture"]);
    click(root.querySelector("tr[data-path] .fname"));
    await tick();
    enableTagEditing();
    const field = root.querySelector(".tag-field input");
    input(field, "Draft title");

    menu("preferences");
    click(root.querySelector("#preferences-panel-tab-general"));
    assert.equal(button("Tag panel opens in"), undefined);
    click(root.querySelector(".preferences-inner .cover-modal-close"));
    assert.equal(tagModeSwitch().checked, true);
    assert.equal(tagModeSwitch().disabled, true);
    assert.equal(field.value, "Draft title");
    assert.equal(localStorage.getItem("tagPanelMode"), null);
  } finally {
    dispose();
  }
});
