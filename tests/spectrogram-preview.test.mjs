import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { buildSolid } from "./solid-build.mjs";

// The real stream module with a Channel that hands its callback to the test,
// the way Tauri delivers what `open_inspection` sends.
const bundled = await buildSolid({
  stdin: {
    contents: `export { previewStream } from "./src/inspection/previewStream";
    export * from "./src/inspection/spectrogramPrefs";
    export { spectrumPainter } from "./src/inspection/plot";
    export { initialView } from "./src/inspection/model";
    export { roundTicks } from "./src/inspection/RawSpectrogram";
    export { channels } from "@tauri-apps/api/core";`,
    resolveDir: process.cwd(),
  },
  plugins: [
    {
      name: "mock-channel",
      setup(builder) {
        builder.onResolve({ filter: /^@tauri-apps\/api\/core$/ }, (args) => ({
          path: args.path,
          namespace: "mock-tauri",
        }));
        builder.onLoad({ filter: /.*/, namespace: "mock-tauri" }, () => ({
          contents:
            "export const channels = []; export class Channel { constructor(f) { this.send = f; channels.push(this); } }",
          loader: "js",
        }));
      },
    },
  ],
});
const actual = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);

function columns(first, ...values) {
  const bytes = new ArrayBuffer(4 + values.length * 4);
  new DataView(bytes).setUint32(0, first, true);
  new Float32Array(bytes, 4).set(values);
  return bytes;
}

test("an unopened or saved-image preview does not register a Tauri channel", () => {
  const count = actual.channels.length;
  const stream = actual.previewStream();
  assert.equal(stream.growing(), undefined);
  assert.equal(actual.channels.length, count);
  assert.equal(stream.channel, stream.channel);
  assert.equal(actual.channels.length, count + 1);
});

test("incremental drawing only paints new columns and invalidates on palette or source changes", () => {
  const previous = globalThis.document;
  const writes = [];
  const context = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    getImageData: () => ({ data: new Uint8ClampedArray(256 * 4) }),
    createImageData: (width, height) => ({ width, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: ({ width }, x) => writes.push([x, width]),
    drawImage() {},
  };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    const draw = actual.spectrumPainter();
    const frame = { ctx: context, w: 200, h: 32 };
    const view = actual.initialView({ duration: 1, sampleRate: 44100 });
    const data = { powers: new Float32Array(20), columns: 4, bins: 5 };
    draw({ ...frame, h: 0 }, data, view, 44100, null, 1);
    assert.deepEqual(writes, [], "a hidden canvas does not allocate or paint a raster");
    draw(frame, data, view, 44100, null, 1);
    draw(frame, data, view, 44100, null, 3);
    draw(frame, data, view, 44100);
    draw(frame, data, view, 44100);
    assert.deepEqual(writes, [[0, 1], [1, 2], [3, 1]]);
    view.options.palette = view.options.palette === "mono" ? "blue" : "mono";
    draw(frame, data, view, 44100);
    draw(frame, { ...data }, view, 44100, null, 2);
    assert.deepEqual(writes.slice(3), [[0, 4], [0, 2]]);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test("the Fast preview fills in from the left and completes with every column", async () => {
  const stream = actual.previewStream();
  const send = stream.channel.send;
  send({ sampleRate: 4, frames: 12, width: 3, height: 2 });
  send(columns(0, 1, 2));
  assert.equal(stream.growing().done, 1);
  assert.equal(stream.growing().duration, 3);
  send(columns(2, 9, 9)); // out of order: ignored, never painted in the wrong place
  assert.equal(stream.growing().done, 1);
  send(columns(1, 3, 4, 5, 6));
  assert.equal(stream.growing().confirmed, false);
  send({ ready: true });
  const spectrum = await stream.complete;
  assert.deepEqual([...spectrum.powers], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...spectrum.mean], [3, 4]);
  assert.equal(stream.growing().done, 3);
});

test("an abandoned preview clears its columns and ignores late acceptance", async () => {
  const stream = actual.previewStream();
  const send = stream.channel.send;
  send({ sampleRate: 4, frames: 12, width: 2, height: 1 });
  send(columns(0, 1));
  stream.opened();
  stream.discard();
  send(columns(1, 2));
  send({ ready: true });
  await assert.rejects(stream.complete, /incomplete/);
  assert.equal(stream.growing(), undefined);
});

test("the Fast preview uses the accepted retry instead of the completed first attempt", async () => {
  const stream = actual.previewStream();
  const send = stream.channel.send;
  const info = { sampleRate: 44100, frames: 44100, width: 2, height: 1 };
  send(info);
  send(columns(0, 1, 2));
  assert.equal(stream.growing().done, 2);

  // The ordered channel can still be delivering the retry after the invoke returns.
  stream.opened();
  send({ stage: "hashing", done: 0, total: 100 });
  assert.equal(stream.growing(), undefined);
  send(info);
  assert.equal(stream.growing(), undefined);
  send(columns(0, 3, 4));
  send({ ready: true });

  const spectrum = await stream.complete;
  assert.deepEqual([...spectrum.powers], [3, 4]);
  assert.deepEqual([...spectrum.mean], [3.5]);
  assert.equal(stream.growing().confirmed, true);
});

test("an incomplete accepted retry never reuses a complete rejected preview", async () => {
  const stream = actual.previewStream();
  const send = stream.channel.send;
  const info = { sampleRate: 44100, frames: 44100, width: 2, height: 1 };
  send(info);
  send(columns(0, 1, 2));
  send(info);
  send(columns(0, 3));
  send({ ready: true });
  stream.opened();
  await assert.rejects(stream.complete, /incomplete/);
  assert.equal(stream.growing(), undefined);
});

test("a preview that stops short gives up shortly after the track opened", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const stream = actual.previewStream();
    stream.channel.send({ sampleRate: 4, frames: 12, width: 3, height: 1 });
    stream.channel.send(columns(0, 1));
    stream.opened();
    mock.timers.tick(2000);
    await assert.rejects(stream.complete, /incomplete/);
    assert.equal(stream.growing(), undefined);
  } finally {
    mock.timers.reset();
  }
});

test("columns arriving after the command returns keep the live preview active", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const stream = actual.previewStream();
    const send = stream.channel.send;
    send({ sampleRate: 4, frames: 12, width: 3, height: 1 });
    send(columns(0, 1));
    stream.opened();
    mock.timers.tick(1500);
    send(columns(1, 2));
    mock.timers.tick(1500);
    send(columns(2, 3));
    send({ ready: true });
    assert.deepEqual([...(await stream.complete).powers], [1, 2, 3]);
  } finally {
    mock.timers.reset();
  }
});

test("spectrogram modes default to Normal and automatic loading without storage", () => {
  assert.equal(actual.spectrogramSpeed(), "normal");
  assert.equal(actual.spectrogramLoad(), "auto");
  actual.setSpectrogramSpeed("fast");
  actual.setSpectrogramLoad("click");
  assert.equal(actual.spectrogramSpeed(), "fast");
  assert.equal(actual.spectrogramLoad(), "click");
});

test("the raw view labels its axes with round values", () => {
  assert.deepEqual(actual.roundTicks(0, 22050, 8), [0, 5000, 10000, 15000, 20000]);
  assert.deepEqual(actual.roundTicks(-115, 0, 6, [5, 10, 20, 30]), [-100, -80, -60, -40, -20, 0]);
  assert.deepEqual(actual.roundTicks(0, 150, 8, [10, 15, 30, 60]), [0, 30, 60, 90, 120, 150]);
  assert.deepEqual(actual.roundTicks(12.3, 12.9, 6), [12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9]);
});
