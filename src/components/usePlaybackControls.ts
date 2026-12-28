import type { Setter } from "solid-js";
import { createSignal, onCleanup, onMount } from "solid-js";
import * as api from "../api";
import type { MutableRef } from "../handles";
import type { PlaybackPosition } from "../types";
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
  let seekRevision = 0;
  let pendingSeek: { owner: number; revision: number } | undefined;
  let nativePosition: PlaybackPosition | undefined;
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
  const togglePause = async (inspectionId?: number) => {
    if (!props.nowPlaying?.transport || props.nowPlaying.requestId == null) return;
    const owner = props.nowPlaying.requestId;
    const next = !props.paused;
    props.setPaused(next);
    const result = await pauseRequest.run(() =>
      next ? api.pausePlayback(owner) : api.resumePlayback(owner, inspectionId),
    );
    if (
      result.status !== "error" ||
      !result.isCurrent() ||
      props.current.current?.requestId !== owner
    ) return;
    props.setPaused(!next);
    props.onToast(String(result.error), "error");
  };
  const seek = (seconds: number, inspectionId?: number) => {
    if (!props.nowPlaying?.transport || props.nowPlaying.requestId == null) return;
    const owner = props.nowPlaying.requestId;
    const request = { owner, revision: ++seekRevision };
    pendingSeek = request;
    props.setPosition(seconds);
    void api.seekPlayback(owner, seconds, request.revision, inspectionId).catch((error) => {
      if (pendingSeek !== request || props.current.current?.requestId !== owner) return;
      pendingSeek = undefined;
      if (nativePosition?.request_id === owner) props.setPosition(nativePosition.position_secs);
      props.onToast(String(error), "error");
    });
  };
  const receivePosition = (sample: PlaybackPosition) => {
    if (props.current.current?.requestId !== sample.request_id) return;
    if (
      nativePosition?.request_id === sample.request_id &&
      sample.seek_revision < nativePosition.seek_revision
    ) return;
    nativePosition = sample;
    // The optimistic cursor is independent of the last native position. Only
    // the audio thread can confirm that a sample belongs to the new seek.
    if (pendingSeek?.owner === sample.request_id && sample.seek_revision < pendingSeek.revision)
      return;
    pendingSeek = undefined;
    props.setPosition(sample.position_secs);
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
    receivePosition,
    setVolume,
    toggleMute,
    ready,
  };
}
