// Desired route changes are separate from the current track's actual transport.
import { useCallback, useEffect, useState } from "react";
import * as api from "../api";
import type { PlaybackDevice, PlaybackOutputSettings } from "../types";
import { PLAYBACK_OUTPUT_KEY, readPlaybackOutput } from "./playbackOutput";
export function usePlaybackOutput(onToast: (message: string, kind?: "info" | "error") => void) {
  const [settings, setSettings] = useState<PlaybackOutputSettings>(() => {
    try {
      return readPlaybackOutput(localStorage.getItem(PLAYBACK_OUTPUT_KEY));
    } catch {
      return readPlaybackOutput(null);
    }
  });
  const [devices, setDevices] = useState<PlaybackDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshId, setRefreshId] = useState(0);
  useEffect(() => {
    try {
      localStorage.setItem(PLAYBACK_OUTPUT_KEY, JSON.stringify(settings));
    } catch {
      /* Storage may be unavailable. */
    }
  }, [settings]);
  useEffect(() => {
    if (settings.mode !== "dop") return;
    let active = true;
    setLoading(true);
    void api
      .playbackDevices()
      .then(
        (value) => {
          if (active) setDevices(value);
        },
        (error) => {
          if (active) onToast(String(error), "error");
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [settings.mode, refreshId, onToast]);
  const refresh = useCallback(() => setRefreshId((value) => value + 1), []);
  return { settings, setSettings, devices, loading, refresh };
}
