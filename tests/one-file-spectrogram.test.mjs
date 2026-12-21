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
