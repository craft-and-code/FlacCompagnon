// Owner-qualified controls and retained PCM gain, independent of queue lifecycle.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type Dispatch,
  type SetStateAction,
} from "react";
import * as api from "../api";
import { PlaybackReadiness } from "./playbackEvents";
import type { NowPlaying } from "./usePlayback";
interface Options {
  nowPlaying: NowPlaying | null;
  current: RefObject<NowPlaying | null>;
  paused: boolean;
  setPaused: Dispatch<SetStateAction<boolean>>;
  setPosition: Dispatch<SetStateAction<number>>;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function usePlaybackControls({
  nowPlaying,
  current,
  paused,
  setPaused,
  setPosition,
  onToast,
}: Options) {
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const ready = useRef(new PlaybackReadiness());
  const volumeEdits = useRef(0);
  const muteEdits = useRef(0);
  useEffect(() => {
    let active = true;
    const volumeRevision = volumeEdits.current;
    const muteRevision = muteEdits.current;
    const gate = ready.current;
    gate.connect(
      api.playbackGain().then((value) => {
        if (!active) return;
        if (volumeEdits.current === volumeRevision) setVolumeState(value.volume);
        if (muteEdits.current === muteRevision) setMuted(value.muted);
      }),
    );
    return () => {
      active = false;
      gate.close();
    };
  }, []);

  const togglePause = useCallback(() => {
    if (!nowPlaying?.transport || nowPlaying.requestId == null) return;
    const next = !paused;
    setPaused(next);
    const call = next
      ? api.pausePlayback(nowPlaying.requestId)
      : api.resumePlayback(nowPlaying.requestId);
    void call.catch((error) => {
      if (current.current?.requestId !== nowPlaying.requestId) return;
      setPaused(!next);
      onToast(String(error), "error");
    });
  }, [nowPlaying, current, paused, setPaused, onToast]);
  const seek = useCallback(
    (seconds: number) => {
      if (!nowPlaying?.transport || nowPlaying.requestId == null) return;
      setPosition(seconds);
      const owner = nowPlaying.requestId;
      void api.seekPlayback(owner, seconds).catch((error) => {
        if (current.current?.requestId === owner) onToast(String(error), "error");
      });
    },
    [nowPlaying, current, setPosition, onToast],
  );
  const setVolume = useCallback(
    (value: number) => {
      if (current.current?.transport?.mode === "dop") return;
      volumeEdits.current++;
      const clamped = Math.min(1, Math.max(0, value));
      setVolumeState(clamped);
      void api.setVolume(clamped).catch((error) => onToast(String(error), "error"));
    },
    [current, onToast],
  );
  const toggleMute = useCallback(() => {
    if (current.current?.transport?.mode !== "dop" && Math.round(volume * 100) === 0) {
      volumeEdits.current++;
      setVolumeState(1);
      void api.setVolume(1).catch((error) => onToast(String(error), "error"));
      if (muted) {
        muteEdits.current++;
        setMuted(false);
        void api.setMuted(false).catch((error) => onToast(String(error), "error"));
      }
      return;
    }
    muteEdits.current++;
    const next = !muted;
    setMuted(next);
    void api.setMuted(next).catch((error) => onToast(String(error), "error"));
  }, [current, volume, muted, onToast]);
  return { volume, muted, togglePause, seek, setVolume, toggleMute, ready };
}
