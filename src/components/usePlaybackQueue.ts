import { createMemo } from "solid-js";
// What the footer's transport controls (Play/Pause, Previous, Next) show and
// trigger — `usePlayback` owns the actual queue (see its `activeQueue` and
// `stepQueue`), this hook only derives the UI-facing bits from it:
// Previous/Next's enabled state, and what a bare Play press (nothing loaded)
// should start.
//
// That last case is the one moment this hook reads the order/selection live
// rather than through `activeQueue` — there's no session yet to have frozen
// one. `usePlayback.play` freezes its own `activeQueue` copy right after,
// from the same order/selection, so the two computations agree.
import { firstPlayablePath } from "./playbackQueue";
import { usePlaybackInput } from "./usePlaybackInput";
import type { NowPlaying } from "./usePlayback";
export interface UsePlaybackQueueArgs {
  paused?: boolean;
  enabled?: boolean;
  onError?: (message: string) => void;
  orderedPaths: string[];
  selectedPaths: string[];
  nowPlaying: NowPlaying | null;
  activeQueue: string[] | null;
  play: (path: string) => void | Promise<void>;
  togglePause: () => void;
  stop: () => void;
  stepQueue: (delta: 1 | -1) => void;
}
export function usePlaybackQueue(props: UsePlaybackQueueArgs) {
  const index = createMemo(() =>
    props.activeQueue && props.nowPlaying ? props.activeQueue.indexOf(props.nowPlaying.path) : -1,
  );
  const canGoPrevious = createMemo(() => props.activeQueue != null && index() > 0);
  const nextPath = () => index() >= 0 ? props.activeQueue?.[index() + 1] : undefined;
  // Doubles as "start": with nothing loaded, the button plays the sole
  // selected track, the first of the selection, or the first of the table —
  // whichever `orderedPaths`/`selectedPaths` currently call for. Once
  // something is loaded, it's a plain pause/resume regardless of the
  // selection.
  const onPlayPause = () => {
    if (props.nowPlaying) {
      if (props.nowPlaying.requestId == null || !props.nowPlaying.transport) props.stop();
      else props.togglePause();
      return;
    }
    const first = firstPlayablePath(props.orderedPaths, props.selectedPaths);
    if (first) void props.play(first);
  };
  const onPrevious = () => props.stepQueue(-1);
  const onNext = () => props.stepQueue(1);
  const commands = {
    get canGoPrevious() {
      return canGoPrevious();
    },
    get canGoNext() {
      return nextPath() != null;
    },
    get nextPath() {
      return nextPath();
    },
    get canStart() {
      return firstPlayablePath(props.orderedPaths, props.selectedPaths) != null;
    },
    onPlayPause,
    onPrevious,
    onNext,
  };
  usePlaybackInput(commands, props);
  return commands;
}
