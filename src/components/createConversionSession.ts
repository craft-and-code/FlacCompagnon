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
  // The conversion panel's own session — entirely separate from `analysis`
  // (its imports never touch the results table). Pausing playback before a
  // batch starts is this app's job, not the hook's: `useConvertPanel` has no
  // idea whether anything is playing, so it just calls back here.
  //
  // The pause itself isn't just cosmetic: a batch runs the CPU-heavy encoders
  // in parallel across cores (see `commands::batch::parallel_map_ordered`),
  // and the audio callback thread competing for the same cores is a real way
  // to get dropouts — pausing avoids that rather than hoping it doesn't
  // happen. It's remembered in a ref (not state — nothing needs to re-render
  // off it) so it can be resumed the moment the freeze lifts, rather than
  // leaving the track paused for no reason once the batch is done.
  const resumeAfterConvertRef = { current: false };
  const convert = useConvertPanel({
    get blocked() {
      return blocked();
    },
    get onToast() {
      return toastState.showToast;
    },
    get onBeforeStart() {
      return () => {
        resumeAfterConvertRef.current = playback.nowPlaying !== null && !playback.paused;
        if (resumeAfterConvertRef.current) {
          playback.togglePause();
          toastState.showToast("Playback paused for the conversion");
        }
      };
    },
  });
  useConvertProgress(() => convert.updateProgress);
  // Fires once per batch, on the busy -> idle transition (success, failure,
  // or cancel all end up here the same way, via `useConvertPanel`'s own
  // `finally`) — the counterpart to `onBeforeStart` above.
  const wasConvertBusy = { current: convert.busy };
  createEffect(
    on(
      () => [convert.busy, playback, toastState.showToast],
      () => {
        if (wasConvertBusy.current && !convert.busy && resumeAfterConvertRef.current) {
          playback.togglePause();
          resumeAfterConvertRef.current = false;
          toastState.showToast("Playback resumed");
        }
        wasConvertBusy.current = convert.busy;
      },
    ),
  );
  return convert;
}
