import type { Setter } from "solid-js";
import { createSignal, onCleanup, onMount } from "solid-js";
import * as api from "../api";
import type { MutableRef } from "../handles";
import { LatestRequest } from "./latestRequest";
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
  const pauseRequest = new LatestRequest();
  onCleanup(() => pauseRequest.cancel());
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
  const togglePause = async () => {
    if (!props.nowPlaying?.transport || props.nowPlaying.requestId == null) return;
    const owner = props.nowPlaying.requestId;
    const next = !props.paused;
    props.setPaused(next);
    const result = await pauseRequest.run(() =>
      next ? api.pausePlayback(owner) : api.resumePlayback(owner),
    );
    if (
      result.status !== "error" ||
      !result.isCurrent() ||
      props.current.current?.requestId !== owner
    ) return;
    props.setPaused(!next);
    props.onToast(String(result.error), "error");
  };
  const seek = (seconds: number) => {
    if (!props.nowPlaying?.transport || props.nowPlaying.requestId == null) return;
    props.setPosition(seconds);
    const owner = props.nowPlaying.requestId;
    void api.seekPlayback(owner, seconds).catch((error) => {
      if (props.current.current?.requestId === owner) props.onToast(String(error), "error");
    });
  };
  // Dragging the position: the audio pauses while the cursor follows the
  // pointer, so the player is not asked to seek on every move, and resumes
  // after one seek on release if it was playing.
  const scrub = { owner: null as number | null };
  const scrubStart = () => {
    const owner = props.nowPlaying?.requestId;
    if (!props.nowPlaying?.transport || owner == null || props.paused) return;
    scrub.owner = owner;
    void api.pausePlayback(owner).catch(() => {});
  };
  const scrubEnd = async (seconds: number | null) => {
    const resume = scrub.owner;
    scrub.owner = null;
    const owner = props.nowPlaying?.requestId;
    if (!props.nowPlaying?.transport || owner == null) return;
    try {
      if (seconds != null) {
        props.setPosition(seconds);
        await api.seekPlayback(owner, seconds);
      }
      if (resume === owner && props.current.current?.requestId === owner && !props.paused)
        await api.resumePlayback(owner);
    } catch (error) {
      if (props.current.current?.requestId === owner) props.onToast(String(error), "error");
    }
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
    scrubStart,
    scrubEnd,
    setVolume,
    toggleMute,
    ready,
  };
}
