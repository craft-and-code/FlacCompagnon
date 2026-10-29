import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";
const { playbackKeyAction, dispatchPlaybackInput, isMediaAction } = await loadTypeScript(
  new URL("../src/components/playbackInput.ts", import.meta.url),
);
const key = (value, extra = {}) => ({
  key: value,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  ...extra,
});

test("media and window shortcuts map to transport actions without capturing typing or repeats", () => {
  for (const [input, action] of [
    ["MediaPlayPause", "toggle"],
    ["MediaPlay", "play"],
    ["MediaPause", "pause"],
    ["MediaTrackNext", "next"],
    ["MediaTrackPrevious", "previous"],
    ["MediaStop", "stop"],
    [" ", "toggle"],
  ])
    assert.equal(playbackKeyAction(key(input)), action);
  for (const modifier of ["ctrlKey", "metaKey"]) {
    assert.equal(playbackKeyAction(key("ArrowRight", { [modifier]: true })), "next");
    assert.equal(playbackKeyAction(key("ArrowLeft", { [modifier]: true })), "previous");
  }
  for (const input of [
    key("ArrowRight"),
    key("a"),
    key(" ", { repeat: true }),
    key(" ", { defaultPrevented: true }),
    key(" ", { altKey: true }),
    key(" ", { ctrlKey: true }),
    key("ArrowLeft", { metaKey: true, shiftKey: true }),
  ])
    assert.equal(playbackKeyAction(input), null);
  for (const input of [null, {}, "raise", "quit", "seek"])
    assert.equal(isMediaAction(input), false);
});

test("explicit OS play and pause are idempotent and cannot cancel a pending open", () => {
  const calls = [];
  const commands = {
    canStart: true,
    canGoNext: true,
    canGoPrevious: false,
    onPlayPause: () => calls.push("toggle"),
    onNext: () => calls.push("next"),
    onPrevious: () => calls.push("previous"),
  };
  const stop = () => calls.push("stop");
  for (const [action, state] of [
    ["play", "playing"],
    ["play", "opening"],
    ["pause", "paused"],
    ["pause", "opening"],
    ["pause", "stopped"],
    ["previous", "playing"],
    ["stop", "stopped"],
  ])
    assert.equal(dispatchPlaybackInput(action, commands, state, stop), false);
  assert.deepEqual(calls, []);
  for (const [action, state] of [
    ["play", "stopped"],
    ["play", "paused"],
    ["pause", "playing"],
    ["toggle", "opening"],
    ["next", "paused"],
    ["stop", "playing"],
  ])
    assert.equal(dispatchPlaybackInput(action, commands, state, stop), true);
  assert.deepEqual(calls, ["toggle", "toggle", "toggle", "toggle", "next", "stop"]);
  assert.equal(
    dispatchPlaybackInput("play", { ...commands, canStart: false }, "stopped", stop),
    false,
  );
  assert.equal(
    dispatchPlaybackInput("next", { ...commands, canGoNext: false }, "playing", stop),
    false,
  );
});
