import { Accessor, createEffect, createSignal, on, onCleanup } from "solid-js";
import * as api from "../api";
import type { PlaybackDevice, PlaybackOutputSettings } from "../types";
import { PLAYBACK_OUTPUT_KEY, readPlaybackOutput } from "./playbackOutput";
export function usePlaybackOutput(
  onToast: Accessor<(message: string, kind?: "info" | "error") => void>,
) {
  const [settings, setSettings] = createSignal<PlaybackOutputSettings>(
    (() => {
      try {
        return readPlaybackOutput(localStorage.getItem(PLAYBACK_OUTPUT_KEY));
      } catch {
        return readPlaybackOutput(null);
      }
    })(),
  );
  const [devices, setDevices] = createSignal<PlaybackDevice[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [refreshId, setRefreshId] = createSignal(0);
  createEffect(
    on(
      () => [settings()],
      () => {
        try {
          localStorage.setItem(PLAYBACK_OUTPUT_KEY, JSON.stringify(settings()));
        } catch {
          /* Storage may be unavailable. */
        }
      },
    ),
  );
  createEffect(
    on(
      () => [settings().mode, refreshId(), onToast()],
      () => {
        if (settings().mode !== "dop") return;
        let active = true;
        setLoading(true);
        void api
          .playbackDevices()
          .then(
            (value) => {
              if (active) setDevices(value);
            },
            (error) => {
              if (active) onToast()(String(error), "error");
            },
          )
          .finally(() => {
            if (active) setLoading(false);
          });
        onCleanup(() => {
          active = false;
        });
      },
    ),
  );
  const refresh = () => setRefreshId((value) => value + 1);
  return {
    get settings() {
      return settings();
    },
    setSettings,
    get devices() {
      return devices();
    },
    get loading() {
      return loading();
    },
    refresh,
  };
}
