import type { Setter } from "solid-js";
import { createSignal, onCleanup, onMount } from "solid-js";
import * as api from "../api";
import type { MutableRef } from "../handles";
import { PlaybackReadiness } from "./playbackEvents";
import type { NowPlaying } from "./usePlayback";
interface Options {
  nowPlaying: NowPlaying | null;
  current: MutableRef<NowPlaying | null>;
  paused: boolean;
  setPaused: Setter<boolean>;
  setPosition: Setter<number>;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function usePlaybackControls(props: Options) {
  const [volume, setVolumeState] = createSignal(1);
  const [muted, setMuted] = createSignal(false);
  const ready = { current: new PlaybackReadiness() };
  const volumeEdits = { current: 0 };
  const muteEdits = { current: 0 };
  onMount(() => {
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
    onCleanup(() => {
      active = false;
      gate.close();
    });
  });
  const togglePause = () => {
    if (!props.nowPlaying?.transport || props.nowPlaying.requestId == null) return;
    const owner = props.nowPlaying.requestId;
    const next = !props.paused;
    props.setPaused(next);
    const call = next
      ? api.pausePlayback(props.nowPlaying.requestId)
      : api.resumePlayback(props.nowPlaying.requestId);
    void call.catch((error) => {
      if (props.current.current?.requestId !== owner) return;
      props.setPaused(!next);
      props.onToast(String(error), "error");
    });
  };
  const seek = (seconds: number) => {
    if (!props.nowPlaying?.transport || props.nowPlaying.requestId == null) return;
    props.setPosition(seconds);
    const owner = props.nowPlaying.requestId;
    void api.seekPlayback(owner, seconds).catch((error) => {
      if (props.current.current?.requestId === owner) props.onToast(String(error), "error");
    });
  };
  const setVolume = (value: number) => {
    if (["dop", "integer"].includes(props.current.current?.transport?.mode ?? "")) return;
    volumeEdits.current++;
    const clamped = Math.min(1, Math.max(0, value));
    setVolumeState(clamped);
    void api.setVolume(clamped).catch((error) => props.onToast(String(error), "error"));
  };
  const toggleMute = () => {
    if (props.current.current?.transport?.mode === "integer") return;
    if (props.current.current?.transport?.mode !== "dop" && Math.round(volume() * 100) === 0) {
      volumeEdits.current++;
      setVolumeState(1);
      void api.setVolume(1).catch((error) => props.onToast(String(error), "error"));
      if (muted()) {
        muteEdits.current++;
        setMuted(false);
        void api.setMuted(false).catch((error) => props.onToast(String(error), "error"));
      }
      return;
    }
    muteEdits.current++;
    const next = !muted();
    setMuted(next);
    void api.setMuted(next).catch((error) => props.onToast(String(error), "error"));
  };
  return {
    get volume() {
      return volume();
    },
    get muted() {
      return muted();
    },
    togglePause,
    seek,
    setVolume,
    toggleMute,
    ready,
  };
}
