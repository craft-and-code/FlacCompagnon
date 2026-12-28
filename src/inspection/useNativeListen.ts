import { createEffect, createSignal, onCleanup, untrack } from "solid-js";
import type { usePlayback } from "../components/usePlayback";
import type { Span } from "./geometry";

export type Playback = ReturnType<typeof usePlayback>;

/** Share the footer's native transport, including its request ownership and gain.
 * A local cue must never seek another track, or auto-start playback. */
export function useNativeListen(playback: Playback, path: string, initial: number, inspectionId: number) {
  const [cue, setCue] = createSignal(initial);
  const [loop, setLoop] = createSignal(false);
  const mine = () => playback.nowPlaying?.path === path;
  const ready = () => mine() && !!playback.nowPlaying?.transport;
  const playing = () => mine() && !playback.paused;
  let openingAt: number | undefined;
  let selection: Span | undefined;
  function seek(time: number, span?: Span) {
    setCue(time);
    if (span && playing()) selection = span;
    if (ready()) playback.seek(time, inspectionId);
  }
  function stop() {
    selection = undefined;
    openingAt = undefined;
    if (!playing()) return;
    if (ready()) void playback.togglePause();
    else playback.stopIfPlaying(path);
  }
  function play(span: Span, at = cue()) {
    const from = at >= span.start && at < span.end ? at : span.start;
    selection = span;
    setCue(from);
    if (ready()) {
      if (from !== playback.position) playback.seek(from, inspectionId);
      if (playback.paused) void playback.togglePause(inspectionId);
    } else {
      openingAt = from;
      void playback.audition(path, from, inspectionId);
    }
  }
  onCleanup(
    playback.observeEnd((ended) => {
      if (ended !== path || !selection) return false;
      const start = selection.start;
      setCue(start);
      if (loop()) {
        openingAt = start;
        void playback.audition(path, start, inspectionId);
      } else playback.stopIfPlaying(path);
      return true;
    }),
  );
  createEffect(() => {
    if (!mine()) {
      selection = undefined;
      openingAt = undefined;
      return;
    }
    if (!ready()) return;
    const position = playback.position;
    if (openingAt !== undefined) {
      const pendingCue = untrack(cue);
      const openedAt = openingAt;
      openingAt = undefined;
      if (pendingCue !== openedAt) {
        playback.seek(pendingCue, inspectionId);
        return;
      }
    }
    if (!playback.paused && selection && position >= selection.end) {
      const start = selection.start;
      if (!loop()) stop();
      seek(start);
    } else setCue(position);
  });
  return { cursor: cue, loop, playing, stop, play, seek, toggleLoop: () => setLoop(!loop()) };
}
