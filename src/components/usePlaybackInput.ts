import { listen } from "@tauri-apps/api/event";
import { createSignal, onCleanup, onMount } from "solid-js";
import * as api from "../api";
import {
  dispatchPlaybackInput,
  isMediaAction,
  playbackKeyAction,
  type PlaybackCommands,
  type PlaybackState,
} from "./playbackInput";
import type { NowPlaying } from "./usePlayback";
import { useGlobalShortcut } from "./useGlobalShortcut";

interface Context {
  nowPlaying: NowPlaying | null;
  paused?: boolean;
  enabled?: boolean;
  onError?: (message: string) => void;
  stop: () => void;
}

/** Window and OS inputs share the same transport, queue bounds and availability. */
export function usePlaybackInput(commands: PlaybackCommands, context: Context) {
  if (typeof document === "undefined") return;
  const [nativeState, setNativeState] = createSignal<"pending" | "ready" | "unavailable">(
    "pending",
  );
  const state = (): PlaybackState =>
    !context.nowPlaying
      ? "stopped"
      : !context.nowPlaying.transport
        ? "opening"
        : context.paused
          ? "paused"
          : "playing";
  const dispatch = (action: unknown) => {
    if (context.enabled === false || !isMediaAction(action)) return false;
    return dispatchPlaybackInput(action, commands, state(), context.stop);
  };
  useGlobalShortcut(
    () => (event) => {
      const action = playbackKeyAction(event);
      if (!action) return;
      // Native buttons/sliders keep their own Space and arrow-key activation.
      if (
        event.target instanceof Element &&
        event.target.closest("button, a[href], select, [role=button], [role=slider]")
      )
        return;
      if (event.key.startsWith("Media") && nativeState() !== "unavailable") {
        event.preventDefault();
        return;
      }
      if (dispatch(action)) event.preventDefault();
    },
    () => ({ enabled: context.enabled !== false }),
  );
  onMount(() => {
    let active = true;
    const subscriptions = [
      listen<unknown>("media://action", (event) => {
        if (active) dispatch(event.payload);
      }),
      listen<string>("media://error", (event) => {
        if (active) context.onError?.(event.payload);
      }),
    ];
    void Promise.all([...subscriptions, api.mediaControlsStatus()])
      .then(() => {
        if (active) setNativeState("ready");
      })
      .catch((error) => {
        if (active) {
          setNativeState("unavailable");
          context.onError?.(`Media keys unavailable: ${String(error)}`);
        }
      });
    onCleanup(() => {
      active = false;
      for (const subscription of subscriptions)
        void subscription.then(
          (unlisten) => unlisten(),
          () => {},
        );
    });
  });
}
