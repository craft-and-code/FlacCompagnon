import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSolid } from "./solid-build.mjs";

// The real hook over a fake Tauri: `invoke` answers like the native commands,
// and the Channel hands its callback to the test the way Tauri delivers the
// Fast preview's columns.
const bundled = await buildSolid({
  stdin: {
    contents: `export { useOneFileSpectrogram } from "./src/oneFile/useOneFileSpectrogram";
    export { createRoot } from "solid-js";
    export { tauri } from "@tauri-apps/api/core";`,
    resolveDir: process.cwd(),
  },
  plugins: [
    {
      name: "mock-tauri",
      setup(builder) {
        builder.onResolve({ filter: /^@tauri-apps\/(api\/core|plugin-dialog)$/ }, (args) => ({
          path: args.path,
          namespace: "mock-tauri",
        }));
        builder.onLoad({ filter: /.*/, namespace: "mock-tauri" }, () => ({
          contents: `
            // Both mocked modules share one state, whichever is loaded first.
            export const tauri = (globalThis.__tauriMock ??= { calls: [], channels: [], answer: () => undefined, picked: null });
            export class Channel { constructor(f) { this.send = f; tauri.channels.push(this); } }
            export async function invoke(cmd, args) { tauri.calls.push([cmd, args]); return tauri.answer(cmd, args); }
            export async function open() { return tauri.picked; }`,
          loader: "js",
        }));
      },
    },
  ],
});
const { useOneFileSpectrogram, createRoot, tauri } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);

const opened = (fastPreview) => ({
  sampleRate: 44100,
  numberOfChannels: 2,
  duration: 2,
  digest: "d",
  crc: "c",
  savedViews: fastPreview ? [] : ["track_fft4096.png"],
  fastPreview,
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
async function called(cmd) {
  for (let i = 0; i < 50; i++) {
    const call = tauri.calls.find(([name]) => name === cmd);
    if (call) return call;
    await tick();
  }
  throw Error(cmd + " was never invoked");
}
function columns(first, ...values) {
  const bytes = new ArrayBuffer(4 + values.length * 4);
  new DataView(bytes).setUint32(0, first, true);
  new Float32Array(bytes, 4).set(values);
  return bytes;
}
function hook() {
  tauri.calls = [];
  tauri.channels = [];
  return createRoot((dispose) => ({ ...useOneFileSpectrogram(), dispose }));
}
const commands = () => tauri.calls.map(([cmd]) => cmd);

test("a picked file opens in Fast mode and runs no analysis", async () => {
  tauri.picked = "/music/track.flac";
  tauri.answer = (cmd) => (cmd === "open_inspection" ? opened(true) : undefined);
  const one = hook();
  const picking = one.pick();
  const [, args] = await called("open_inspection");
  assert.equal(args.path, "/music/track.flac");
  assert.equal(args.fast, true);
  const send = tauri.channels.at(-1).send;
  send({ sampleRate: 44100, frames: 88200, width: 2, height: 1 });
  send(columns(0, 1, 3));
  assert.equal(one.growing().done, 2);
  send({ ready: true });
  await picking;
  assert.deepEqual([...one.view().spectrum.powers], [1, 3]);
  assert.equal(one.view().name, "track.flac");
  assert.equal(one.view().duration, 2);
  assert.deepEqual(commands(), ["open_inspection"]);
  one.close();
  assert.equal(one.view(), undefined);
  assert.equal(commands().at(-1), "close_inspection");
  one.dispose();
});

test("with saved views beside the file, the same whole-track view is computed", async () => {
  tauri.answer = (cmd) => {
    if (cmd === "open_inspection") return opened(false);
    if (cmd === "inspection_spectrum") return new Float32Array(1025 * 2).fill(0.5).buffer;
  };
  const one = hook();
  await one.show("/music/track.flac");
  const [, { request }] = tauri.calls.find(([cmd]) => cmd === "inspection_spectrum");
  assert.deepEqual(request, { start: 0, end: 2, fft: 2048, window: "Hann", channel: "mix" });
  assert.equal(one.view().spectrum.columns, 2);
  await one.chooseChannel("left");
  assert.equal(tauri.calls.at(-1)[1].request.channel, "left");
  assert.equal(one.view().channel, "left");
  one.dispose();
});

test("a file chosen while another is opening replaces it, and the late result is dropped", async () => {
  let release;
  tauri.answer = (cmd, args) => {
    if (cmd !== "open_inspection") return undefined;
    if (args.path === "/slow.flac") return new Promise((resolve) => (release = resolve));
    return opened(true);
  };
  const one = hook();
  const slow = one.show("/slow.flac");
  await called("open_inspection");
  void one.show("/fast.flac");
  await tick();
  release(opened(false));
  await slow;
  assert.equal(one.view().path, "/fast.flac");
  assert.ok(!commands().includes("inspection_spectrum"));
  one.dispose();
});

const spectrumBytes = (power) => new Float32Array(1025).fill(power).buffer;

test("a late transform from an earlier file cannot replace the current file's Mix", async () => {
  const { promise: oldSpectrum, resolve } = Promise.withResolvers();
  let firstSession;
  tauri.answer = (cmd, args) => {
    if (cmd === "open_inspection") {
      if (args.path === "/first.flac") firstSession = args.id;
      return opened(false);
    }
    if (cmd === "inspection_spectrum") {
      if (args.id === firstSession) return oldSpectrum;
      return spectrumBytes(args.request.channel === "mix" ? 2 : 3);
    }
  };
  const one = hook();
  try {
    const first = one.show("/first.flac");
    await called("inspection_spectrum");
    await one.show("/second.flac");
    resolve(spectrumBytes(1));
    await first;
    await one.chooseChannel("left");
    await one.chooseChannel("mix");
    assert.equal(one.view().spectrum.powers[0], 2);
  } finally {
    one.dispose();
  }
});

test("finishing the Mix preview does not paint it over a selected side channel", async () => {
  const { promise: leftSpectrum, resolve } = Promise.withResolvers();
  tauri.answer = (cmd) => {
    if (cmd === "open_inspection") return opened(true);
    if (cmd === "inspection_spectrum") return leftSpectrum;
  };
  const one = hook();
  try {
    const opening = one.show("/track.flac");
    await tick();
    const left = one.chooseChannel("left");
    const send = tauri.channels.at(-1).send;
    send({ sampleRate: 44100, frames: 88200, width: 1, height: 1 });
    send(columns(0, 1));
    send({ ready: true });
    await opening;
    assert.equal(one.view().channel, "left");
    assert.equal(one.view().spectrum, undefined);
    resolve(spectrumBytes(2));
    await left;
    assert.equal(one.view().spectrum.powers[0], 2);
  } finally {
    one.dispose();
  }
});

test("a side channel that is no longer selected cannot display its error", async () => {
  const { promise: leftSpectrum, reject } = Promise.withResolvers();
  tauri.answer = (cmd, args) => {
    if (cmd === "open_inspection") return opened(false);
    if (cmd === "inspection_spectrum")
      return args.request.channel === "left" ? leftSpectrum : spectrumBytes(1);
  };
  const one = hook();
  try {
    await one.show("/track.flac");
    const left = one.chooseChannel("left");
    await one.chooseChannel("mix");
    reject(new Error("Channel failed"));
    await left;
    assert.equal(one.view().error, undefined);
  } finally {
    one.dispose();
  }
});

const marks = await import(
  `data:text/javascript;base64,${Buffer.from(
    (
      await buildSolid({
        stdin: {
          contents: `export * from "./src/oneFile/frequencyGuides";`,
          resolveDir: process.cwd(),
        },
      })
    ).outputFiles[0].text,
  ).toString("base64")}`
);

test("guides sit at 16, 20 and 22 kHz and only inside the file's band", () => {
  // 44.1 kHz: the plot runs from 22.05 kHz at the top to 0 at the bottom.
  const cd = marks.guidesFor(44100, false);
  assert.deepEqual(cd.map((g) => g.label), ["16 kHz", "20 kHz", "22 kHz"]);
  assert.ok(Math.abs(cd[0].top - (22050 - 16000) / 22050) < 1e-9);
  assert.ok(Math.abs(cd[2].top - 50 / 22050) < 1e-9);
  // 32 kHz files end at 16 kHz: no guide fits.
  assert.deepEqual(marks.guidesFor(32000, false), []);
});

test("the scale steps by 2 kHz at CD rates and stays inside the band", () => {
  const ticks = marks.scaleFor(44100, false);
  assert.deepEqual(
    ticks.map((t) => t.label),
    ["0", "2", "4", "6", "8", "10", "12", "14", "16", "18", "20", "22"],
  );
  assert.equal(ticks[0].top, 1); // 0 Hz at the bottom
  // 96 kHz: a 48 kHz band gets coarser steps, never past the top.
  const hires = marks.scaleFor(96000, false).map((t) => t.hz);
  assert.equal(Math.max(...hires), 45000);
  assert.ok(hires.every((hz, i) => i === 0 || hz - hires[i - 1] === 5000));
  // Log: 1-2-5 steps, rising towards the top.
  const log = marks.scaleFor(44100, true);
  assert.deepEqual(log.map((t) => t.hz), [100, 200, 500, 1000, 2000, 5000, 10000, 20000]);
  assert.ok(log.every((t, i) => i === 0 || t.top < log[i - 1].top));
});
