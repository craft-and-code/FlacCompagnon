// Test-only hook runtime: executes the shipped callbacks, refs and effects.
// Native IPC/events are controlled so response ordering is deterministic.
import { readFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const root = fileURLToPath(new URL("../", import.meta.url));
const data = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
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
  nativeGain = { volume: 1, muted: false },
} = {}) {
  const key = `__fc_playback_test_${++serial}`;
  const slots = [];
  const effects = [];
  const events = new Map();
  const calls = [];
  const plays = [];
  const retainedGain = { ...nativeGain };
  let cursor = 0;
  let view;
  let output;
  const same = (a, b) =>
    a?.length === b?.length && a.every((value, index) => Object.is(value, b[index]));
  const fixture = {
    useRef(value) {
      const id = cursor++;
      if (!(id in slots)) slots[id] = { current: value };
      return slots[id];
    },
    useState(value) {
      const id = cursor++;
      if (!(id in slots)) slots[id] = typeof value === "function" ? value() : value;
      return [
        slots[id],
        (value) => {
          slots[id] = typeof value === "function" ? value(slots[id]) : value;
        },
      ];
    },
    useCallback(fn, deps) {
      const id = cursor++;
      if (!slots[id] || !same(slots[id].deps, deps)) slots[id] = { fn, deps };
      return slots[id].fn;
    },
    useEffect(fn, deps) {
      const id = cursor++;
      if (!slots[id] || !same(slots[id].deps, deps)) {
        const prior = slots[id];
        slots[id] = { fn, deps };
        effects.push(() => {
          prior?.cleanup?.();
          slots[id].cleanup = fn();
        });
      }
    },
    api: {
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
        return Promise.resolve();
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
  const react = data(
    `export const {useRef,useState,useCallback,useEffect}=globalThis[${JSON.stringify(key)}];`,
  );
  const api = data(
    `export const {playbackGain,playTrack,stopPlayback,pausePlayback,resumePlayback,seekPlayback,setVolume,setMuted}=globalThis[${JSON.stringify(key)}].api;`,
  );
  const eventModule = data(`export const listen=globalThis[${JSON.stringify(key)}].listen;`);
  const cache = new Map();
  async function module(path) {
    if (cache.has(path)) return cache.get(path);
    let source = ts.transpileModule(readFileSync(resolve(root, path), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const imports = [...source.matchAll(/from "([^"]+)"/g)];
    for (const match of imports) {
      const name = match[1];
      let url;
      if (name === "react") url = react;
      else if (name === "@tauri-apps/api/event") url = eventModule;
      else {
        const dependency = relative(root, resolve(root, dirname(path), `${name}.ts`));
        url = dependency === "src/api.ts" ? api : await module(dependency);
      }
      source = source.replaceAll(`from "${name}"`, `from "${url}"`);
    }
    const url = data(source);
    cache.set(path, url);
    return url;
  }
  const { usePlayback } = await import(await module("src/components/usePlayback.ts"));
  const { usePlaybackQueue } = await import(await module("src/components/usePlaybackQueue.ts"));
  const toast = (...args) => calls.push(["toast", ...args]);
  function render() {
    cursor = 0;
    view = usePlayback(paths, selected, toast, output);
    while (effects.length) effects.shift()();
    return view;
  }
  render();
  return {
    get view() {
      return view;
    },
    calls,
    plays,
    render,
    setOutput(value) {
      output = value;
      render();
    },
    emit(name, payload) {
      for (const fn of events.get(`playback://${name}`) ?? []) fn({ payload });
    },
    queue(args) {
      return usePlaybackQueue(args);
    },
    replayEffects() {
      const mounted = slots.filter((slot) => slot?.cleanup);
      for (const slot of mounted) slot.cleanup();
      for (const slot of mounted) slot.cleanup = slot.fn();
    },
    unmount() {
      for (const slot of slots) slot?.cleanup?.();
      delete globalThis[key];
    },
  };
}
