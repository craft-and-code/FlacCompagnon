import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";
import { JSDOM } from "jsdom";
import { loadTypeScript } from "./load-typescript.mjs";

const { pan, resizeSpan, windowAt, position, frequency, timeAt, timeFraction, visibleEvent } = await loadTypeScript(
  new URL("../src/inspection/geometry.ts", import.meta.url),
);

const { audioEncoding, sourceQuality, compareQualityTags } = await loadSolid(
  'export { audioEncoding, sourceQuality, compareQualityTags } from "./src/inspection/qualityEvidence.ts";',
);

test("the inspector labels WavPack lossless only with integer source evidence", () => {
  const file = { format: "WavPack", codec: "WavPack", declared_bits: 24 };
  assert.equal(audioEncoding(file), "lossless");
  assert.equal(audioEncoding({ ...file, declared_bits: null }), undefined);
  assert.equal(audioEncoding({ ...file, error: "CRC" }), undefined);
});

test("the quality summary distinguishes CD, Hi-Res, lossy codecs and flagged conversions", () => {
  const cd = {
    format: "FLAC", channels: 2, sample_rate: 44100, declared_bits: 16,
    detections: { summary: "Clean" }, lattice_score: 0.001,
  };
  const hiRes = { ...cd, sample_rate: 96000, declared_bits: 24, badge: "Hi-Res" };
  assert.deepEqual(sourceQuality(cd), { quality: "cd", evidence: "consistent" });
  assert.deepEqual(sourceQuality(hiRes), { quality: "hires", evidence: "consistent" });
  assert.deepEqual(sourceQuality({ ...hiRes, detections: { summary: "Digital silence" } }), {
    quality: "unknown",
    evidence: "unchecked",
  });
  assert.equal(sourceQuality({ ...cd, channels: 1 }).quality, "other");
  assert.equal(sourceQuality({ ...hiRes, format: "MP4", codec: "AAC" }).quality, "lossy");
  assert.equal(sourceQuality({ ...hiRes, detections: { transcoding: true } }).evidence, "transcode");
  assert.equal(sourceQuality({ ...hiRes, detections: { upsampling: true } }).evidence, "resolution");
  assert.equal(sourceQuality({ ...hiRes, analyses_run: ["spectrum"] }).evidence, "unchecked");
  assert.equal(sourceQuality({ ...hiRes, format: "DSD64", badge: "DSD64 (unverified)" }).evidence, "unchecked");
});

test("explicit quality tags compare with the measured source rather than its filename", () => {
  const file = {
    file_name: "Master (24-96).flac", format: "FLAC", channels: 2,
    sample_rate: 44100, declared_bits: 16, lattice_score: 0.001,
    detections: { summary: "Clean" },
  };
  const tag = (key, value) => ({ extra: [[key, value]] });
  assert.equal(compareQualityTags(file, tag("SOURCE", "CD")), undefined);
  assert.equal(compareQualityTags(file, tag("Audio Quality", "CD")).match, "matches");
  assert.equal(compareQualityTags(file, tag("Resolution", "24/96")).match, "differs");
  assert.equal(compareQualityTags(file, tag("Sample rate", "44,1 kHz")).match, "matches");
  assert.equal(compareQualityTags({ ...file, error: "Decode failed" }, tag("QUALITY", "CD")).match, "unverified");
  assert.equal(compareQualityTags({ ...file, detections: { transcoding: true } }, tag("QUALITY", "CD")).match, "unverified");
  assert.equal(compareQualityTags({ ...file, codec: "AAC" }, tag("QUALITY", "MP3")).match, "differs");
});

test("an off-centre grab keeps the original zoom and anchor, even after reaching an edge", () => {
  const view = { start: 20, end: 40 };
  const move = (x) => pan(view, 36, x, 100);
  assert.deepEqual(move(36), view);
  assert.deepEqual(move(46), { start: 30, end: 50 });
  assert.deepEqual(move(-40), { start: 0, end: 20 });
  assert.deepEqual(move(150), { start: 80, end: 100 });
  assert.deepEqual(move(35), { start: 19, end: 39 });
  assert.deepEqual(windowAt(100, 20, 100), move(150));
});

test("resizing either edge keeps the other fixed within the track and minimum zoom", () => {
  const view = { start: 20, end: 40 };
  assert.deepEqual(resizeSpan(view, "start", -50, 100), { start: 0, end: 40 });
  assert.deepEqual(resizeSpan(view, "end", 90, 100), { start: 20, end: 100 });
  assert.deepEqual(resizeSpan(view, "start", 50, 100), { start: 39.996, end: 40 });
  assert.deepEqual(resizeSpan(view, "end", -50, 100), { start: 20, end: 20.004 });
  const short = { start: 0, end: 0.001 };
  assert.deepEqual(resizeSpan(short, "end", -1, 0.001), short);
  const saved = { start: 99.999, end: 100 };
  assert.deepEqual(resizeSpan(saved, "end", 1, 100), saved);
});
test("a marker stays at its frequency when switching scales and zoom", () => {
  for (const log of [true, false]) {
    const band = { low: 0, high: 22050 };
    for (const hz of [20, 1400, 17000, 22050]) {
      assert.ok(Math.abs(frequency(position(hz, band, log), band, log) - hz) < 1e-6);
    }
  }
});

test("an event remains shaded when its onset is left of the zoomed viewport", () => {
  const span = { start: 5, end: 9 };
  assert.deepEqual(visibleEvent(span, 4, 2), { first: -0.25, left: 0, right: 0.25 });
  assert.equal(visibleEvent(span, 4), undefined);
  assert.equal(visibleEvent(span, 10), undefined);
  assert.equal(timeAt(timeFraction(7, span), span), 7);
});

const { spectrum, locate, envelope } = await loadTypeScript(
  new URL("../src/inspection/signal.ts", import.meta.url),
);
test("the web reader streams settled columns without changing the final spectrum", () => {
  const audio = [Float32Array.from({ length: 4096 }, (_, i) => Math.sin(2 * Math.PI * i / 32))];
  const request = { start: 0, end: 1, fft: 256, window: "Hann", channel: "mix" };
  const expected = spectrum(audio, 4096, request, 8);
  const updates = [];
  const result = spectrum(audio, 4096, request, 8, ({ powers, bins }, done) => {
    updates.push(done);
    assert.deepEqual(powers.slice(0, done * bins), expected.powers.slice(0, done * bins));
  });
  assert.equal(updates[0], 1);
  assert.deepEqual(result, expected);
});

test("window normalization preserves a known sinusoid and antiphase stereo power at all FFT sizes", () => {
  for (const fft of [256, 512, 1024, 2048, 4096, 8192, 16384]) {
    const left = Float32Array.from(
      { length: fft },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * 121 * i) / fft),
    );
    const right = left.map((x) => -0.5 * x);
    for (const window of ["Hann", "Hamming", "Blackman-Harris"]) {
      for (const [channel, expected] of [
        ["left", 0.25],
        ["right", 0.0625],
        ["mix", 0.15625],
      ]) {
        const { mean } = spectrum(
          [left, right],
          fft,
          { start: 0, end: 1, fft, window, channel },
          1,
        );
        assert.ok(Math.abs(mean[121] - expected) < 1e-6);
      }
    }
  }
});

test("clipping runs are channel-specific and the overview retains a short impulse", () => {
  const left = Float32Array.of(0, 0, 1, 1, 1, 0, 0, 0);
  const right = Float32Array.of(0, 1, 1, 0, 0, 0, 0, 0);
  const { clips, count } = locate([left, right], 8000);
  assert.equal(count, 1);
  assert.deepEqual(clips, [{ channel: 1, start: 2 / 8000, end: 5 / 8000 }]);
  assert.equal(envelope([left, right], 0, 8, 1).max[0], 1);
});

test("true peak recovers the intersample crest of a quarter-rate tone", () => {
  const tone = Float32Array.from(
    { length: 2048 },
    (_, i) => 0.98 * Math.sin((Math.PI * i) / 2 + Math.PI / 4),
  );
  const result = locate([tone], 44100);
  assert.ok(result.peak < 0.7);
  assert.ok(result.truePeak > 0.95 && result.truePeak < 1.01);
});

const lib = await loadSolid(`
export * from "./site/reader/files.ts";
export * from "./site/reader/versions.ts";
export {defaults} from "./src/inspection/model.ts";
`);
const source = {
  name: "Track.flac",
  size: 123,
  crc: "cbf43926",
  digest: "digest",
  buffer: { duration: 6, sampleRate: 48000, numberOfChannels: 2 },
};
const snapshot = {
  span: { start: 1, end: 3 },
  band: { low: 20, high: 20000 },
  options: lib.defaults,
  notes: [{ start: 2, end: 2, low: 4000, high: 4000, ink: "gold", text: "Écho" }],
};

test("a report filename alone cannot attach findings to replacement audio", () => {
  assert.equal(lib.crc32(new TextEncoder().encode("123456789")).toString(16), source.crc);
  const track = { file_name: source.name, size_bytes: source.size, file_crc32: source.crc };
  assert.ok(lib.matches(track, source));
  for (const different of [
    { size_bytes: 122 },
    { file_crc32: null },
    { file_crc32: "00000000" },
    { file_name: "New.flac" },
  ])
    assert.equal(lib.matches({ ...track, ...different }, source), false);
  assert.equal(lib.describe(new Uint8Array([0x66, 0x4c, 0x61, 0x43])), undefined);
});

test("PNG metadata links an editable view to the exact audio and rejects invalid settings", async () => {
  const image = new Blob([
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  ]);
  const name = lib.versionName(source.name, snapshot, "Clipping") + "_v01.png";
  const encode = async (value) => new File([await lib.embed(image, source.digest, value)], name);
  const version = await lib.readVersion(await encode(snapshot), source);
  assert.deepEqual(version.view, snapshot);
  assert.match(name, /fft4096_hann.*clipping.*echo_v01.png/);
  for (const fft of [256, 512]) {
    const view = { ...snapshot, options: { ...snapshot.options, fft } };
    assert.deepEqual((await lib.readVersion(await encode(view), source)).view, view);
  }
  assert.equal(
    await lib.readVersion(await encode(snapshot), { ...source, digest: "different" }),
    undefined,
  );
  for (const corrupt of [
    { options: { ...lib.defaults, fft: 384 } },
    { options: { ...lib.defaults, fft: 2 ** 30 } },
    { notes: [{ ...snapshot.notes[0], waveY: -1 }] },
    { span: { start: 0, end: 8 } },
  ]) {
    assert.equal(
      await lib.readVersion(await encode({ ...snapshot, ...corrupt }), source),
      undefined,
    );
  }
  assert.equal((await lib.readVersion(new File([image], "Track.png"), source)).view, undefined);
});

test("existing spectrograms are preserved and each save reserves the next free filename", async () => {
  const files = new Map([["track_v01.png", new Blob(["original"])]]);
  const dir = {
    getDirectoryHandle: async (name) => {
      assert.equal(name, "spectrograms");
      return {
        getFileHandle: async (name, options) => {
          if (!files.has(name) && !options?.create)
            throw new DOMException("Missing", "NotFoundError");
          return {
            getFile: async () => files.get(name) ?? new Blob([]),
            createWritable: async () => ({
              write: async (blob) => files.set(name, blob),
              close: async () => {},
            }),
          };
        },
      };
    },
  };
  for (const n of [2, 3]) {
    const record = await lib.storeVersion(dir, [], "track", new Blob(["new"]), snapshot);
    assert.equal(record.name, "track_v0" + n + ".png");
  }
  assert.equal(await files.get("track_v01.png").text(), "original");
});

test("the overview separates playhead taps from dragging and keyboard panning", async () => {
  const { window } = new JSDOM("<div id='root'></div>");
  for (const key of ["window", "document", "Node", "Element", "HTMLElement", "getComputedStyle"])
    globalThis[key] = window[key];
  window.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {} });
  const { mount } = await loadSolid(
    `
    import {createSignal,createComponent} from "solid-js";
    import {render} from "solid-js/web";
    import {Overview} from "./src/inspection/Overview.tsx";
    export function mount(root){
      const [span,move]=createSignal({start:20,end:40});
      const [cursor,setCursor]=createSignal(0);
      const dispose=render(()=>createComponent(Overview,{
        get span(){return span()},get cursor(){return cursor()},
        summary:{min:[0],max:[1]},duration:100,move,seek:setCursor
      }),root);
      return {dispose,span,cursor,move};
    }
  `,
    {},
    "dom",
  );
  const { dispose, span, cursor, move } = mount(document.getElementById("root"));
  const track = document.querySelector(".inspect-track");
  const button = track.querySelector(".inspect-window-pan");
  track.getBoundingClientRect = () => ({ left: 10, width: 100 });
  let captured;
  track.setPointerCapture = (id) => {
    captured = id;
  };
  const pointer = (type, x) => {
    const event = new window.Event(type, { bubbles: true });
    Object.assign(event, { isPrimary: true, pointerId: 6, button: 0, clientX: x + 10 });
    track.dispatchEvent(event);
  };
  pointer("pointerdown", 36);
  assert.equal(captured, 6);
  assert.deepEqual(span(), { start: 20, end: 40 });
  pointer("pointermove", 46);
  assert.deepEqual(span(), { start: 30, end: 50 });
  assert.equal(cursor(), 0);
  pointer("lostpointercapture", 46);
  pointer("pointermove", 80);
  assert.deepEqual(span(), { start: 30, end: 50 });
  pointer("pointerdown", 77);
  pointer("pointerup", 77);
  assert.deepEqual(span(), { start: 30, end: 50 });
  assert.equal(cursor(), 77);
  assert.equal(track.querySelector(".inspect-playhead").style.left, "77%");
  button.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.deepEqual(span(), { start: 32, end: 52 });
  move({ start: 0, end: 100 });
  pointer("pointerdown", 50);
  pointer("pointerup", 50);
  assert.equal(cursor(), 50);
  dispose();
  window.close();
});

test("loudness loads on demand and a chart click plays at the zoomed source time", async () => {
  const { window } = new JSDOM("<div id='root'></div>");
  for (const key of ["window", "document", "Node", "Element", "HTMLElement", "getComputedStyle"])
    globalThis[key] = window[key];
  const previousObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  const { mount } = await loadSolid(
    `
    import {createSignal,createComponent} from "solid-js";
    import {render} from "solid-js/web";
    import {LoudnessPlot} from "./src/inspection/LoudnessPlot.tsx";
    export function mount(root,load,playFrom){
      const [span,zoom]=createSignal({start:0,end:40});
      const dispose=render(()=>createComponent(LoudnessPlot,{
        load,playFrom,get span(){return span()},events:[],cursor:25
      }),root);
      return {dispose,zoom};
    }
  `,
    {},
    "dom",
  );
  let loads = 0;
  const played = [];
  const { dispose, zoom } = mount(document.getElementById("root"), async () => {
    loads++;
    return [{ time: 25, momentary: -18, shortTerm: -20 }];
  }, (at) => played.push(at));
  const toggle = document.querySelector("[aria-expanded]");
  try {
    assert.equal(loads, 0);
    toggle.click();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    const surface = document.querySelector('[aria-label="Play from the loudness chart"]');
    surface.querySelector("canvas").getBoundingClientRect = () => ({ left: 10, width: 100 });
    zoom({start: 20, end: 30});
    surface.dispatchEvent(new window.MouseEvent("click", {bubbles: true, clientX: 80, detail: 1}));
    surface.click();
    assert.deepEqual(played, [27, 25]);
    toggle.click();
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    toggle.click();
    assert.equal(loads, 1);
    assert.match(document.body.textContent, /400 ms · -18\.0 LUFS/);
  } finally {
    dispose();
    window.close();
    globalThis.ResizeObserver = previousObserver;
  }
});

test("area editor precedes the note list and deleting an earlier note preserves the active edit", async () => {
  const { window } = new JSDOM("<div id='root'></div>");
  for (const key of ["window", "document", "Node", "Element", "HTMLElement", "getComputedStyle"])
    globalThis[key] = window[key];
  const { mount } = await loadSolid(
    `
    import {createSignal,createComponent} from "solid-js";
    import {render} from "solid-js/web";
    import {Notes} from "./src/inspection/Notes.tsx";
    export function mount(root){
      const initial=[{start:0,end:0,text:"Pin",ink:"blue"},{start:1,end:3,text:"Area",ink:"gold",low:200,high:1000}];
      const [notes,save]=createSignal(initial);
      const [draft,change]=createSignal({index:1,note:initial[1]});
      const dispose=render(()=>createComponent(Notes,{
        get notes(){return notes()},get draft(){return draft()},duration:5,nyquist:22050,
        change,save,edit:()=>{},add:()=>{}
      }),root);
      return {dispose,draft,notes};
    }
  `,
    {},
    "dom",
  );
  const { dispose, draft, notes } = mount(document.getElementById("root"));
  assert.deepEqual(
    [...document.querySelectorAll("h3")].map((e) => e.textContent),
    ["Edit area", "My notes"],
  );
  const remove = document.querySelector('[aria-label="Delete note Pin"]');
  assert.equal(remove.type, "button");
  const input = document.querySelector('input[type="text"]');
  input.value = "Transient";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  remove.click();
  assert.equal(notes().length, 1);
  assert.equal(draft().index, 0);
  assert.equal(draft().note.text, "Transient");
  document
    .querySelector("form")
    .dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.deepEqual(
    notes().map((n) => n.text),
    ["Transient"],
  );
  dispose();
  window.close();
});

test("browser seeking keeps the current play intent through rapid inputs and respects pause", async () => {
  const { mount } = await loadSolid(
    `
    import {createRoot} from "solid-js";
    import {useListen} from "./src/inspection/useListen";
    export const mount=()=> createRoot(dispose=>({dispose, player:useListen({numberOfChannels:1},()=>"mix",()=>{throw Error("Playback failed")})}));
  `,
    {},
    "dom",
  );
  const starts = [];
  const old = [
    globalThis.AudioContext,
    globalThis.requestAnimationFrame,
    globalThis.cancelAnimationFrame,
  ];
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.AudioContext = class {
    currentTime = 0;
    async resume() {}
    async close() {}
    createGain() {
      return { gain: {}, connect() {} };
    }
    createBufferSource() {
      return {
        connect() {},
        stop() {},
        disconnect() {},
        start(...args) {
          starts.push(args);
        },
      };
    }
  };
  const { dispose, player } = mount();
  try {
    const span = { start: 5, end: 15 };
    await player.play(span);
    player.seek(8, span);
    player.seek(12, span);
    await Promise.resolve();
    assert.deepEqual(starts, [
      [0, 5, 10],
      [0, 12, 3],
    ]);
    assert.equal(player.playing(), true);
    player.stop();
    player.seek(6, span);
    await Promise.resolve();
    assert.equal(player.playing(), false);
    assert.equal(player.cursor(), 6);
    assert.equal(starts.length, 2);
  } finally {
    dispose();
    [globalThis.AudioContext, globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] =
      old;
  }
});

test("starting inspection playback at a chart cue opens at that time and tracks the first transport", async () => {
  const { setup } = await loadSolid(
    `
    import {createRoot, createSignal} from "solid-js";
    import {useNativeListen} from "./src/inspection/useNativeListen.ts";
    export const setup = () => createRoot(dispose => {
      const [transport, setTransport] = createSignal(null);
      const [position, setPosition] = createSignal(0);
      const [paused, setPaused] = createSignal(false);
      const calls = [];
      let onEnd;
      const playback = {
        get nowPlaying(){ return transport(); },
        get position(){ return position(); },
        get paused(){ return paused(); },
        togglePause(){ setPaused(!paused()); calls.push([paused() ? "pause" : "resume"]); },
        audition(path, time){
          calls.push(["open", path, time]);
          setPosition(time ?? 0);
          setTransport({path, transport: null});
        },
        seek(time){ calls.push(["seek", time]); setPosition(time); },
        stopIfPlaying(path){ calls.push(["stop", path]); setTransport(null); },
        observeEnd(listener){ onEnd = listener; return () => {}; },
      };
      const player = useNativeListen(playback, "track.flac", 0, 7);
      return {dispose, player, setPosition, calls, opened(){
        setTransport({path: "track.flac", transport: {mode: "pcm"}});
      }, finished(){ return onEnd("track.flac"); }};
    });
    `,
    {},
    "dom",
  );
  const session = setup();
  try {
    session.player.play({ start: 5, end: 15 }, 8);
    session.opened();
    session.setPosition(9);
    assert.deepEqual(session.calls, [["open", "track.flac", 8]]);
    assert.equal(session.player.cursor(), 9);
    session.player.stop();
    session.player.play({ start: 5, end: 15 });
    assert.deepEqual(session.calls.slice(1), [["pause"], ["resume"]]);
    session.player.stop();
    session.player.seek(11);
    session.player.play({ start: 5, end: 15 });
    assert.deepEqual(session.calls.slice(3), [["pause"], ["seek", 11], ["resume"]]);
    assert.equal(session.finished(), true);
    assert.deepEqual(session.calls.at(-1), ["stop", "track.flac"]);
  } finally {
    session.dispose();
  }
});

test("Checks distinguishes unavailable integer evidence from disabled checks", async () => {
  const { missingChecks } = await loadSolid('export { missingChecks } from "./src/inspection/coverage";');
  for (const format of ["APE", "WavPack", "Musepack"]) {
    const file = { format, codec: format, declared_bits: null, analyses_run: ["spectrum"] };
    const missing = missingChecks(file, (en) => en);
    const unavailable = missing.filter((item) => item.kind === "unavailable");
    assert.deepEqual(unavailable.map((item) => item.label), [
      "Upscaling, upsampling, transcoding", "Real bit depth",
    ]);
    assert.match(unavailable[0].detail, /original integer samples/);
    assert.match(missingChecks(file, (_, fr) => fr)[0].detail, /Indisponible/);
    if (format === "Musepack") continue;
    for (const profile of [{ declared_bits: 24 }, { codec: null }]) {
      const partial = missingChecks({ ...file, ...profile }, (en) => en);
      assert.ok(partial.every((item) => item.kind === "skipped"));
    }
  }
});

test("a partial analysis names the checks that gave no result", async () => {
  const { missingChecks, CHECK_GROUPS } = await loadSolid(`
    export { missingChecks } from "./src/inspection/coverage";
    export { CHECK_GROUPS } from "./src/preferences/checkCatalog";
  `);
  const t = (english) => english;
  const clean = {
    file_name: "a.flac", format: "FLAC", sample_rate: 44100,
    detections: { summary: "Clean" }, lattice_score: 0.001, clipping: { clipped: false, peak: 0.5 },
    flac_md5: { state: "Match" },
  };
  assert.deepEqual(missingChecks(clean, t), []);
  const silence = { ...clean, detections: { summary: "Digital silence" }, lattice_score: null };
  assert.deepEqual(missingChecks(silence, t), []);
  assert.deepEqual(missingChecks({ ...silence, sample_rate: 96000 }, t), []);
  const hiRes = missingChecks({ ...clean, sample_rate: 96000, lattice_score: null }, t);
  assert.equal(hiRes.length, 1);
  assert.equal(hiRes[0].kind, "unsupported-rate");
  assert.match(hiRes[0].detail, /96 kHz/);
  const dsd = {
    ...clean, format: "DSD64", sample_rate: 2822400, lattice_score: null,
    badge: "DSD64",
  };
  assert.deepEqual(missingChecks(dsd, t), []);
  const headerOnly = missingChecks({
    ...dsd, badge: "DSD64 (unverified)",
    detections: { summary: "Not analyzed", detail: "Content analysis is unavailable for this source profile." },
  }, t);
  assert.equal(headerOnly[0].label, "DSD content");
  assert.equal(headerOnly[0].kind, "unavailable");
  assert.match(headerOnly[0].detail, /Content analysis is unavailable/);
  assert.match(missingChecks({ ...clean, lattice_score: null }, t)[0].detail, /too short/);
  const selected = missingChecks({
    ...clean, analyses_run: ["spectrum"], sample_rate: 96000, lattice_score: null, clipping: undefined,
  }, t);
  const omitted = CHECK_GROUPS.flatMap(({ checks }) => checks).filter(({ name }) => name !== "spectrum");
  assert.deepEqual(selected.map(({ label }) => label), omitted.map(({ label }) => label));
  assert.ok(selected.some(({ label }) => label === "FLAC MD5 signature"));
  assert.ok(selected.some(({ label }) => label === "Noise floor estimate"));
  assert.ok(selected.every(({ kind }) => kind === "skipped"));
  const wav = missingChecks({ ...clean, format: "WAV", analyses_run: ["spectrum"] }, t);
  assert.deepEqual(wav.map(({ label }) => label), omitted.filter(({ name }) => name !== "flac-md5").map(({ label }) => label));
  assert.match(missingChecks({ ...clean, clipping: undefined }, t)[0].detail, /older version/);

});

test("waveform level weights the original samples even at high zoom", () => {
  for (const width of [2, 2048]) {
    const signal = Float32Array.of(0, 0, 1);
    const silence = Float32Array.of(0, 0, 0);
    const wave = envelope([signal, silence], 0, 3, width);
    assert.equal(wave.meanSquare, 1 / 6);
  }
});

test("the AAC confidence describes only AAC and preserves a concurrent MP3 finding", async () => {
  const { fileWarnings } = await loadSolid('export { fileWarnings } from "./src/inspection/coverage.ts";');
  const en = (english) => english;
  const fr = (_, french) => french;
  const track = { detections: { transcoding: true } };
  assert.deepEqual(fileWarnings(track, en), ["Possible AAC or MP3 source"]);
  track.detections.transcode_signatures = { mp3: true, aac: "uncertain" };
  assert.deepEqual(fileWarnings(track, en), ["MP3 + AAC (uncertain)"]);
  assert.deepEqual(fileWarnings(track, fr), ["MP3 + AAC (incertain)"]);
  track.detections.transcode_signatures = { mp3: false, aac: "unverified" };
  assert.deepEqual(fileWarnings(track, en), ["AAC (unverified)"]);
  track.detections.transcode_signatures.aac = "stable";
  assert.deepEqual(fileWarnings(track, en), ["AAC (stable)"]);
  track.detections.transcoding = false;
  assert.deepEqual(fileWarnings(track, en), []);
});

test("the shared results panel replaces all measurements when the selected track changes", async () => {
  const { window } = new JSDOM("<div id='root'></div>");
  for (const key of ["window", "document", "Node", "Element", "HTMLElement", "getComputedStyle"])
    globalThis[key] = window[key];
  const { mount } = await loadSolid(
    `
      import {createSignal,createComponent} from "solid-js";
      import {render} from "solid-js/web";
      import {AnalysisResults} from "./src/inspection/AnalysisResults";
      export function mount(root, initial) {
        const [track, select] = createSignal(initial);
        const dispose = render(() => createComponent(AnalysisResults, {
          get track() { return track(); }
        }), root);
        return {select, dispose};
      }
    `,
    {},
    "dom",
  );
  const root = document.getElementById("root");
  const { select, dispose } = mount(root, {
    format: "FLAC", file_name: "one.flac", integrated_lufs: -21.54, rms_dbfs: -23.78,
    clipping: { true_peak_dbtp: -3.07, clipped: false },
  });
  const metrics = () => root.querySelector(".inspect-metric-groups").textContent;
  assert.match(metrics(), /-3.07 dBTP/);
  select({ format: "FLAC", file_name: "two.flac", integrated_lufs: -14, analyses_run: ["loudness"] });
  assert.match(metrics(), /-14.0 LUFS/);
  assert.doesNotMatch(metrics(), /-3.07|-23.78|-21.5/);
  assert.match(root.querySelector(".inspect-report").textContent, /Not selected/);
  dispose();
  window.close();
});
