import { listen } from "@tauri-apps/api/event";
import { createEffect, on, onCleanup, type Accessor } from "solid-js";
import type { PlaybackLevel } from "../types";

/// Live output level of one playback request, from the Rust audio callback's
/// `playback://level` event (~16 per second, see `src-tauri/src/playback.rs`).
///
/// `onReset` runs whenever the request changes, before any level for it
/// arrives. A level from a superseded request is dropped, so a track that a
/// newer `play` replaced can never drive the meters of the one now playing.
export function usePlaybackLevel(
  requestId: Accessor<number | null | undefined>,
  onLevel: (level: number) => void,
  onReset: () => void,
) {
  createEffect(
    on(requestId, (id) => {
      onReset();
      if (id == null) return;
      const unlisten = listen<PlaybackLevel>("playback://level", (e) => {
        if (e.payload.request_id !== id) return;
        onLevel(Math.min(1, Math.max(0, e.payload.level)));
      });
      onCleanup(() => {
        void unlisten.then((f) => f());
      });
    }),
  );
}
