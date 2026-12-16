import { createEffect, on } from "solid-js";
import { useConvertProgress } from "./useAppEvents";
import { useConvertPanel } from "./useConvertPanel";
import type { usePlayback } from "./usePlayback";
import type { useToast } from "./useToast";
/** Pause native playback only for the lifetime of a CPU-intensive conversion batch. */
export function createConversionSession(
  playback: ReturnType<typeof usePlayback>,
  toastState: ReturnType<typeof useToast>,
  blocked: () => boolean,
) {
  let pausedForConversion: number | null = null;
  const convert = useConvertPanel({
    get blocked() {
      return blocked();
    },
    get onToast() {
      return toastState.showToast;
    },
  });
  useConvertProgress(() => convert.updateProgress);
  createEffect(
    on(
      () => [convert.busy, playback.nowPlaying] as const,
      ([busy, playing]) => {
        if (!busy) {
          const owner = pausedForConversion;
          pausedForConversion = null;
          if (owner != null && playing?.requestId === owner && playback.paused) {
            playback.togglePause();
          }
          return;
        }
        // An opening preview cannot be paused until its native transport starts.
        const owner = playing?.requestId;
        if (owner == null || !playing?.transport || playback.paused || owner === pausedForConversion) {
          return;
        }
        pausedForConversion = owner;
        playback.togglePause();
      },
    ),
  );
  return convert;
}
