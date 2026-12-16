// Real Solid owners/signals execute the shipped playback controllers.
// Native IPC/events are controlled so response ordering is deterministic.
import { loadSolid } from "./solid-build.mjs";
let serial = 0;
export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
export const flushPlayback = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
export async function playbackFixture({
  paths = ["a.flac", "b.flac"],
  selected = [],
  listenerGate,
  stopGate,
  gainGate,
  pauseResponses = [],
  nativeGain = { volume: 1, muted: false },
} = {}) {
  const key = `__fc_playback_test_${++serial}`;
  const events = new Map();
  const calls = [];
  const plays = [];
  const retainedGain = { ...nativeGain };
  let view;
  let output = { mode: "pcm", device_id: null, dop_compatible: false };
  const fixture = {
    api: {
      mediaControlsStatus: () => Promise.resolve(),
      playbackGain() {
        calls.push(["read-gain"]);
        return gainGate?.promise ?? Promise.resolve({ ...retainedGain });
      },
      playTrack(path, settings) {
        const request = { path, settings, ...deferred() };
        plays.push(request);
        calls.push(["play", path, settings]);
        return request.promise;
      },
      stopPlayback() {
        calls.push(["stop"]);
        return stopGate?.promise ?? Promise.resolve();
      },
      pausePlayback(id) {
        calls.push(["pause", id]);
        return pauseResponses.shift() ?? Promise.resolve();
      },
      resumePlayback(id) {
        calls.push(["resume", id]);
        return Promise.resolve();
      },
      seekPlayback(id, seconds) {
        calls.push(["seek", id, seconds]);
        return Promise.resolve();
      },
      setVolume(value) {
        retainedGain.volume = value;
        calls.push(["volume", value]);
        return Promise.resolve();
      },
      setMuted(value) {
        retainedGain.muted = value;
        calls.push(["mute", value]);
        return Promise.resolve();
      },
    },
    listen(name, fn) {
      const handlers = events.get(name) ?? new Set();
      handlers.add(fn);
      events.set(name, handlers);
      return (listenerGate?.promise ?? Promise.resolve()).then(() => () => handlers.delete(fn));
    },
  };
  globalThis[key] = fixture;
  const runtime = await loadSolid(
    `
    export { createRoot, createSignal, runWithOwner, getOwner } from "solid-js";
    export { usePlayback } from "./src/components/usePlayback";
    export { usePlaybackQueue } from "./src/components/usePlaybackQueue";
  `,
    {
      plugins: [
        {
          name: "native-playback-fixture",
          setup(builder) {
            builder.onResolve({ filter: /^(\.\.\/api|@tauri-apps\/api\/event)$/ }, (args) => ({
              path: args.path,
              namespace: "native-fixture",
            }));
            builder.onLoad({ filter: /.*/, namespace: "native-fixture" }, (args) => ({
              contents: args.path.endsWith("/event")
                ? `export const listen = globalThis[${JSON.stringify(key)}].listen;`
                : `export const {playbackGain,playTrack,stopPlayback,pausePlayback,resumePlayback,seekPlayback,setVolume,setMuted,mediaControlsStatus} = globalThis[${JSON.stringify(key)}].api;`,
              loader: "js",
            }));
          },
        },
      ],
    },
    "dom",
  );
  const { usePlayback, usePlaybackQueue, createRoot, createSignal, runWithOwner, getOwner } =
    runtime;
  const toast = (...args) => calls.push(["toast", ...args]);
  let dispose, owner, changeOutput;
  function mount() {
    createRoot((cleanup) => {
      dispose = cleanup;
      owner = getOwner();
      const [currentOutput, setOutput] = createSignal(output);
      changeOutput = setOutput;
      view = usePlayback(
        () => paths,
        () => selected,
        () => toast,
        currentOutput,
      );
    });
  }
  const render = () => view;
  mount();
  return {
    get view() {
      return view;
    },
    calls,
    plays,
    render,
    setOutput(value) {
      output = value;
      changeOutput(value);
    },
    emit(name, payload) {
      for (const fn of events.get(`playback://${name}`) ?? []) fn({ payload });
    },
    queue(args) {
      return runWithOwner(owner, () => usePlaybackQueue(args));
    },
    replayEffects() {
      dispose();
      mount();
    },
    unmount() {
      dispose();
      delete globalThis[key];
    },
  };
}
