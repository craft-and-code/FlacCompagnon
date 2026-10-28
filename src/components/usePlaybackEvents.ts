// Register once per mounted player; handler refs retain current ownership rules.
import { useEffect, useRef, type RefObject } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../api";
import type {
  PlaybackPosition,
  PlaybackFailure,
  PlaybackStarted,
  PlaybackFinished,
} from "../types";
import { PlaybackReadiness, type PlaybackEvent } from "./playbackEvents";
interface Handlers {
  event: (event: PlaybackEvent) => void;
  position: (payload: PlaybackPosition) => void;
  cleanup: (payload: PlaybackFailure) => void;
}
export function usePlaybackEvents(
  handlers: Handlers,
  stop: () => void,
  gainReady: RefObject<PlaybackReadiness>,
) {
  const current = useRef(handlers);
  current.current = handlers;
  const readiness = useRef(new PlaybackReadiness());
  useEffect(() => {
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
      listen<PlaybackPosition>("playback://position", (e) => current.current.position(e.payload)),
      listen<PlaybackFailure>("playback://cleanup-error", (e) =>
        current.current.cleanup(e.payload),
      ),
    ];
    readiness.current.connect(
      Promise.all([api.stopPlayback(), gainReady.current.wait(), ...subscriptions]),
    );
    const gate = readiness.current;
    return () => {
      gate.close();
      stop();
      for (const subscription of subscriptions)
        void subscription.then(
          (unlisten) => unlisten(),
          () => {},
        );
    };
  }, [stop, gainReady]);
  return readiness;
}
