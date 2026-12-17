import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";
import { playbackFixture, deferred, flushPlayback } from "./playback-fixture.mjs";

const pcmTransport = { mode: "pcm", source_rate: 44100, output_rate: 44100 };
const { firstPlayablePath } = await loadTypeScript(
  new URL("../src/components/playbackQueue.ts", import.meta.url),
);
const { readPlaybackOutput } = await loadTypeScript(
  new URL("../src/components/playbackOutput.ts", import.meta.url),
);
const { PendingPlaybackEvents } = await loadTypeScript(
  new URL("../src/components/playbackEvents.ts", import.meta.url),
);

test("footer Play never starts a selected track hidden by the current filter", () => {
  assert.equal(firstPlayablePath(["visible.flac"], ["hidden.flac"]), "visible.flac");
  assert.equal(firstPlayablePath([], ["hidden.flac"]), undefined);
  assert.equal(firstPlayablePath(["a", "b"], ["b"]), "b");
  assert.equal(firstPlayablePath(["a", "b", "c"], ["hidden", "c", "a"]), "a");
});
test("early native completion advances exactly once after Play acknowledgement", async () => {
  const f = await playbackFixture();
  await flushPlayback();
  const start = f.view.play("a.flac");
  await flushPlayback();
  f.emit("finished", { request_id: 42 });
  f.plays[0].resolve(42);
  await start;
  await flushPlayback();
  f.render();
  assert.deepEqual(
    f.plays.map((play) => play.path),
    ["a.flac", "b.flac"],
  );
  assert.equal(f.view.nowPlaying.path, "b.flac");
  f.emit("finished", { request_id: 42 });
  assert.equal(f.plays.length, 2);
  f.unmount();
});
test("early native open/device errors do not leave a silent playing row", async () => {
  const f = await playbackFixture();
  await flushPlayback();
  const start = f.view.play("a.flac");
  await flushPlayback();
  f.emit("error", { request_id: 42, message: "DAC failed" });
  f.plays[0].resolve(42);
  await start;
  f.render();
  assert.equal(f.view.nowPlaying, null);
  assert.equal(f.plays.length, 1);
  assert.deepEqual(
    f.calls.filter((call) => call[0] === "toast"),
    [["toast", "DAC failed", "error"]],
  );
  f.unmount();
});
test("early transport metadata belongs to the actual native owner, not desired settings", async () => {
  const f = await playbackFixture();
  await flushPlayback();
  f.view.setVolume(0);
  f.render();
  const start = f.view.play("a.flac");
  await flushPlayback();
  f.emit("started", {
    request_id: 42,
    transport: {
      mode: "dop",
      source_rate: 2822400,
      carrier_rate: 176400,
      source_channels: 1,
      duration_secs: 2,
    },
  });
  f.plays[0].resolve(42);
  await start;
  f.render();
  assert.equal(f.view.nowPlaying.transport.mode, "dop");
  const before = f.calls.filter((call) => call[0] === "volume").length;
  f.view.setVolume(0.25);
  f.view.toggleMute();
  f.render();
  assert.equal(f.calls.filter((call) => call[0] === "volume").length, before);
  assert.equal(f.view.volume, 0);
  assert.equal(f.view.muted, true);
  assert.deepEqual(f.calls.filter((call) => call[0] === "mute").at(-1), ["mute", true]);
  f.unmount();
});
test("an older pause failure cannot undo a newer pause on the same track", async () => {
  const oldPause = deferred();
  const currentPause = deferred();
  const f = await playbackFixture({ pauseResponses: [oldPause.promise, currentPause.promise] });
  try {
    await flushPlayback();
    const start = f.view.play("a.flac");
    await flushPlayback();
    f.plays[0].resolve(42);
    await start;
    f.emit("started", { request_id: 42, transport: pcmTransport });

    f.view.togglePause();
    f.view.togglePause();
    f.view.togglePause();
    assert.equal(f.view.paused, true);
    assert.deepEqual(f.calls.filter(([name]) => name === "pause" || name === "resume"), [
      ["pause", 42],
      ["resume", 42],
      ["pause", 42],
    ]);
    currentPause.resolve();
    oldPause.reject(new Error("Obsolete pause failure"));
    await flushPlayback();

    assert.equal(f.view.paused, true);
    assert.equal(f.calls.some(([name]) => name === "toast"), false);
  } finally {
    f.unmount();
  }
});

test("Play waits for native listeners and mount Stop before it opens a file", async () => {
  const listenerGate = deferred(),
    stopGate = deferred();
  const f = await playbackFixture({ listenerGate, stopGate });
  const start = f.view.play("a.flac");
  await flushPlayback();
  assert.equal(f.plays.length, 0);
  listenerGate.resolve();
  await flushPlayback();
  assert.equal(f.plays.length, 0);
  stopGate.resolve();
  await flushPlayback();
  assert.equal(f.plays.length, 1);
  f.plays[0].resolve(1);
  await start;
  f.unmount();
});
test("a second click cancels an opening track before listeners are ready", async () => {
  const listenerGate = deferred();
  const f = await playbackFixture({ listenerGate });
  const start = f.view.play("a.flac");
  f.view.togglePlay("a.flac");
  listenerGate.resolve();
  await start;
  f.render();
  assert.equal(f.plays.length, 0);
  assert.equal(f.view.nowPlaying, null);
  f.unmount();
});
test("Stop discards a pending acknowledgement and its early terminal events", async () => {
  const f = await playbackFixture();
  await flushPlayback();
  const start = f.view.play("a.flac");
  await flushPlayback();
  f.emit("finished", { request_id: 42 });
  f.view.stop();
  f.plays[0].resolve(42);
  await start;
  f.render();
  assert.equal(f.view.nowPlaying, null);
  assert.equal(f.plays.length, 1);
  assert.equal(
    f.calls.some((call) => call[0] === "toast"),
    false,
  );
  f.unmount();
});
test("old terminal events cannot overwrite a newer pending native event", () => {
  const pending = new PendingPlaybackEvents();
  pending.record({ kind: "error", payload: { request_id: 42, message: "current" } });
  pending.record({ kind: "finished", payload: { request_id: 2 } });
  assert.deepEqual(pending.take(42), [
    { kind: "error", payload: { request_id: 42, message: "current" } },
  ]);
  assert.deepEqual(pending.take(42), []);
});
test("an obsolete open failure cannot stop the successor after acknowledgement", async () => {
  const f = await playbackFixture();
  await flushPlayback();
  const old = f.view.play("a.flac");
  await flushPlayback();
  const next = f.view.play("b.flac");
  await flushPlayback();
  f.plays[1].resolve(43);
  await next;
  f.emit("started", { request_id: 43, transport: pcmTransport });
  f.plays[0].reject(new Error("old decode failure"));
  await old;
  f.emit("error", { request_id: 42, message: "old event" });
  f.render();
  assert.equal(f.view.nowPlaying.path, "b.flac");
  assert.equal(f.view.nowPlaying.transport.mode, "pcm");
  assert.equal(
    f.calls.some((call) => call[0] === "toast"),
    false,
  );
  f.unmount();
});
test("persisted output settings default to PCM and never infer DAC compatibility", () => {
  assert.deepEqual(readPlaybackOutput(null), {
    mode: "pcm",
    device_id: null,
    dop_compatible: false,
  });
  assert.equal(readPlaybackOutput("garbage").mode, "pcm");
  assert.equal(
    readPlaybackOutput('{"mode":"dop","device_id":"coreaudio:test"}').dop_compatible,
    false,
  );
  assert.equal(
    readPlaybackOutput('{"mode":"dop","device_id":" invalid ","dop_compatible":true}').device_id,
    null,
  );
});

test("a WebView reload restores retained native mute and volume before Play", async () => {
  const f = await playbackFixture({ nativeGain: { volume: 0.25, muted: true } });
  await flushPlayback();
  f.render();
  assert.equal(f.view.volume, 0.25);
  assert.equal(f.view.muted, true);
  assert.equal(
    f.calls.some((call) => call[0] === "volume" || call[0] === "mute"),
    false,
  );
  f.unmount();
});
test("mute and unmute leave a silent PCM volume at zero", async () => {
  const f = await playbackFixture({ nativeGain: { volume: 0, muted: false } });
  try {
    await flushPlayback();
    f.view.toggleMute();
    assert.equal(f.view.muted, true);
    f.view.toggleMute();
    assert.equal(f.view.muted, false);
    assert.equal(f.view.volume, 0);
    assert.deepEqual(
      f.calls.filter(([name]) => name === "volume" || name === "mute"),
      [["mute", true], ["mute", false]],
    );
  } finally {
    f.unmount();
  }
});
test("an in-flight native gain read cannot undo newer user edits", async () => {
  const gainGate = deferred();
  const f = await playbackFixture({ gainGate });
  f.view.setVolume(0.75);
  const start = f.view.play("a.flac");
  await flushPlayback();
  assert.equal(f.plays.length, 0);
  gainGate.resolve({ volume: 0.25, muted: true });
  await flushPlayback();
  f.render();
  assert.equal(f.view.volume, 0.75);
  assert.equal(f.view.muted, true);
  assert.equal(f.plays.length, 1);
  f.plays[0].resolve(42);
  await start;
  f.unmount();
});

test("footer callbacks cancel an opening track and cannot start an empty filtered queue", async () => {
  const f = await playbackFixture();
  await flushPlayback();
  const calls = [];
  const args = {
    orderedPaths: [],
    selectedPaths: ["hidden"],
    nowPlaying: null,
    activeQueue: null,
    play: (path) => calls.push(["play", path]),
    togglePause: () => calls.push(["pause"]),
    stop: () => calls.push(["stop"]),
    stepQueue() {},
  };
  let queue = f.queue(args);
  assert.equal(queue.canStart, false);
  queue.onPlayPause();
  assert.deepEqual(calls, []);
  queue = f.queue({ ...args, orderedPaths: ["visible"] });
  queue.onPlayPause();
  assert.deepEqual(calls, [["play", "visible"]]);
  queue = f.queue({ ...args, nowPlaying: { path: "a", requestId: null, transport: null } });
  queue.onPlayPause();
  assert.deepEqual(calls.at(-1), ["stop"]);
  queue = f.queue({
    ...args,
    nowPlaying: { path: "a", requestId: 42, transport: pcmTransport },
  });
  queue.onPlayPause();
  assert.deepEqual(calls.at(-1), ["pause"]);
  f.unmount();
});
test("disposing a Solid owner cannot revive its pending Play after remount", async () => {
  const listenerGate = deferred();
  const f = await playbackFixture({ listenerGate });
  const retired = f.view.play("a.flac");
  f.replayEffects();
  listenerGate.resolve();
  await retired;
  await flushPlayback();
  f.render();
  assert.equal(f.plays.length, 0);
  assert.equal(f.view.nowPlaying, null);
  const next = f.view.play("b.flac");
  await flushPlayback();
  assert.equal(f.plays.length, 1);
  f.plays[0].resolve(43);
  await next;
  f.unmount();
});
test("failed native listener registration refuses Play with a visible error", async () => {
  const listenerGate = deferred();
  const f = await playbackFixture({ listenerGate });
  const start = f.view.play("a.flac");
  listenerGate.reject(new Error("Native event registration failed"));
  await start;
  f.render();
  assert.equal(f.plays.length, 0);
  assert.equal(f.view.nowPlaying, null);
  assert.equal(f.calls.filter((call) => call[0] === "toast").length, 1);
  f.unmount();
});

test("album programme stays frozen across automatic advance and display changes", async () => {
  const paths = ["a.flac", "b.flac", "c.flac"];
  const f = await playbackFixture({ paths, selected: ["a.flac", "b.flac"] });
  f.setOutput({
    mode: "pcm",
    device_id: null,
    dop_compatible: false,
    profile_json: "opaque shared profile",
  });
  await flushPlayback();
  const start = f.view.play("a.flac");
  await flushPlayback();
  assert.deepEqual(f.plays[0].settings.album_programme, ["a.flac", "b.flac"]);
  paths.splice(0, paths.length, "c.flac");
  f.plays[0].resolve(42);
  await start;
  await flushPlayback();
  f.emit("finished", { request_id: 42 });
  await flushPlayback();
  assert.equal(f.plays[1].path, "b.flac");
  assert.deepEqual(f.plays[1].settings.album_programme, ["a.flac", "b.flac"]);
  f.unmount();
});
