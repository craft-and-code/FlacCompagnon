import { listen } from "@tauri-apps/api/event";
import { Accessor, createEffect, on, onCleanup } from "solid-js";
import * as api from "../api";
import type { MutableRef } from "../handles";
import type {
  PlaybackFailure,
  PlaybackFinished,
  PlaybackPosition,
  PlaybackStarted,
} from "../types";
import { PlaybackReadiness, type PlaybackEvent } from "./playbackEvents";
interface Handlers {
  event: (event: PlaybackEvent) => void;
  position: (payload: PlaybackPosition) => void;
  cleanup: (payload: PlaybackFailure) => void;
}
export function usePlaybackEvents(
  handlers: Accessor<Handlers>,
  stop: Accessor<() => void>,
  gainReady: Accessor<MutableRef<PlaybackReadiness>>,
) {
  const current = {
    get current() {
      return handlers();
    },
  };
  const readiness = { current: new PlaybackReadiness() };
  createEffect(
    on(
      () => [stop(), gainReady()],
      () => {
        const subscriptions = [
          listen<PlaybackStarted>("playback://started", (e) =>
            current.current.event({ kind: "started", payload: e.payload }),
          ),
          listen<PlaybackFinished>("playback://finished", (e) =>
            current.current.event({ kind: "finished", payload: e.payload }),
          ),
          listen<PlaybackFailure>("playback://error", (e) =>
            current.current.event({ kind: "error", payload: e.payload }),
          ),
          listen<PlaybackPosition>("playback://position", (e) =>
            current.current.position(e.payload),
          ),
          listen<PlaybackFailure>("playback://cleanup-error", (e) =>
            current.current.cleanup(e.payload),
          ),
        ];
        readiness.current.connect(
          Promise.all([api.stopPlayback(), gainReady().current.wait(), ...subscriptions]),
        );
        const gate = readiness.current;
        onCleanup(() => {
          gate.close();
          stop()();
          for (const subscription of subscriptions)
            void subscription.then(
              (unlisten) => unlisten(),
              () => {},
            );
        });
      },
    ),
  );
  return readiness;
}
