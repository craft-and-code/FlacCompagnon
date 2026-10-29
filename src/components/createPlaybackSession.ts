import type { Accessor } from "solid-js";
import { usePlayback } from "./usePlayback";
import { usePlaybackOutput } from "./usePlaybackOutput";
import type { useToast } from "./useToast";

/** Own the native preview session and its desired output settings together. */
export function createPlaybackSession(
  paths: Accessor<string[]>,
  selected: Accessor<string[]>,
  toast: ReturnType<typeof useToast>,
) {
  const playbackOutput = usePlaybackOutput(() => toast.showToast);
  const playback = usePlayback(
    paths,
    selected,
    () => toast.showToast,
    () => playbackOutput.settings,
  );
  return { playback, playbackOutput };
}
