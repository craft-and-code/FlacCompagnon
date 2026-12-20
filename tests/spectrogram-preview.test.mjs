import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { buildSolid } from "./solid-build.mjs";

// The real stream module with a Channel that hands its callback to the test,
// the way Tauri delivers what `open_inspection` sends.
const bundled = await buildSolid({
  stdin: {
    contents: `export { previewStream } from "./src/inspection/previewStream";
    export * from "./src/inspection/spectrogramPrefs";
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

test("the Fast preview uses the accepted retry instead of the completed first attempt", async () => {
  const stream = actual.previewStream();
  const send = stream.channel.send;
  const info = { sampleRate: 44100, frames: 44100, width: 2, height: 1 };
  send(info);
  send(columns(0, 1, 2));
  assert.equal(stream.growing().done, 2);

  // The ordered channel can still be delivering the retry after the invoke returns.
  stream.opened();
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
  assert.equal(stream.growing().confirmed, false);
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
