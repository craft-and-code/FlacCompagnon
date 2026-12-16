import { createEffect, createSignal, onCleanup, untrack } from "solid-js";
import type { usePlayback } from "../components/usePlayback";
import type { Span } from "./geometry";

export type Playback = ReturnType<typeof usePlayback>;

/** Share the footer's native transport, including its request ownership and gain.
 * A local cue must never seek another track, or auto-start playback. */
export function useNativeListen(playback: Playback, path: string, initial: number) {
  const [cue, setCue] = createSignal(initial);
  const [loop, setLoop] = createSignal(false);
  const mine = () => playback.nowPlaying?.path === path;
  const ready = () => mine() && !!playback.nowPlaying?.transport;
  const playing = () => mine() && !playback.paused;
  let opening = false;
  let selection: Span | undefined;
  function seek(time: number, span?: Span) {
    setCue(time);
    if (span && playing()) selection = span;
    if (ready()) playback.seek(time);
  }
  function stop() {
    selection = undefined;
    opening = false;
    if (!playing()) return;
    if (ready()) void playback.togglePause();
    else playback.stopIfPlaying(path);
  }
  function play(span: Span) {
    const from = cue() >= span.start && cue() < span.end ? cue() : span.start;
    selection = span;
    setCue(from);
    if (ready()) {
      playback.seek(from);
      if (playback.paused) void playback.togglePause();
    } else {
      opening = true;
      void playback.audition(path);
    }
  }
  onCleanup(
    playback.observeEnd((ended) => {
      if (ended !== path || !selection) return false;
      setCue(selection.start);
      if (!loop()) return false;
      opening = true;
      void playback.audition(path);
      return true;
    }),
  );
  createEffect(() => {
    if (!mine()) {
      selection = undefined;
      opening = false;
      return;
    }
    if (!ready()) return;
    if (opening) {
      opening = false;
      const start = untrack(cue);
      if (start > 0) playback.seek(start);
      return;
    }
    const position = playback.position;
    if (!playback.paused && selection && position >= selection.end) {
      const start = selection.start;
      if (!loop()) stop();
      seek(start);
    } else setCue(position);
  });
  return { cursor: cue, loop, playing, stop, play, seek, toggleLoop: () => setLoop(!loop()) };
}
