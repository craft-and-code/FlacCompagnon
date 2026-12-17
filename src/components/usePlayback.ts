import { Accessor, createSignal, mergeProps } from "solid-js";
import * as api from "../api";
import type { FileAnalysis, PlaybackOutputSettings, PlaybackTransport } from "../types";
import { LatestRequest } from "./latestRequest";
import { PendingPlaybackEvents, type PlaybackEvent } from "./playbackEvents";
import { effectiveQueue } from "./playbackQueue";
import { usePlaybackControls } from "./usePlaybackControls";
import { usePlaybackEvents } from "./usePlaybackEvents";
export interface NowPlaying {
  path: string;
  requestId: number | null;
  transport?: PlaybackTransport | null;
}
const PCM: PlaybackOutputSettings = { mode: "pcm", device_id: null, dop_compatible: false };
export function usePlayback(
  orderedPaths: Accessor<string[]>,
  selectedPaths: Accessor<string[]>,
  onToast: Accessor<(msg: string, kind?: "info" | "error") => void>,
  output: Accessor<PlaybackOutputSettings> = () => PCM,
  analyses: Accessor<FileAnalysis[]> = () => [],
) {
  const [nowPlaying, setNowPlaying] = createSignal<NowPlaying | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [position, setPosition] = createSignal(0);
  const [activeQueue, setActiveQueueState] = createSignal<string[] | null>(null);
  const current = { current: null } as {
    current: (NowPlaying | null) | null;
  };
  const requests = { current: new LatestRequest() };
  const pending = { current: new PendingPlaybackEvents() };
  const activeQueueRef = { current: null } as {
    current: (string[] | null) | null;
  };
  const orderRef = {
    get current() {
      return orderedPaths();
    },
  };
  const selectedRef = {
    get current() {
      return selectedPaths();
    },
  };
  const outputRef = {
    get current() {
      return output();
    },
  };
  const applyEvent = { current: () => {} } as {
    current: (event: PlaybackEvent) => void;
  };
  const setActiveQueue = (queue: string[] | null) => {
    activeQueueRef.current = queue;
    setActiveQueueState(queue);
  };
  const stop = () => {
    requests.current.cancel();
    pending.current.clear();
    current.current = null;
    setNowPlaying(null);
    setPaused(false);
    setPosition(0);
    setActiveQueue(null);
    void api.stopPlayback().catch((error) => onToast()(String(error), "error"));
  };
  const startTrack = async (path: string, startSeconds?: number) => {
    const opening: NowPlaying = { path, requestId: null, transport: null };
    current.current = opening;
    setNowPlaying(opening);
    setPaused(false);
    setPosition(startSeconds ?? 0);
    pending.current.clear();
    const settings = { ...outputRef.current };
    if (settings.profile_json) {
      settings.album_programme = [...(activeQueueRef.current ?? [path])];
      const reports = analyses().filter((file) => settings.album_programme?.includes(file.path) && file.album_loudness != null).map((file) => file.album_loudness);
      if (reports.length) settings.album_reports = reports;
    }
    const analysis = settings.profile_json
      ? analyses().find((row) => row.path === path)
      : undefined;
    if (analysis)
      settings.analysis = {
        analyses_run: analysis.analyses_run ?? null,
        path: analysis.path,
        size_bytes: analysis.size_bytes,
        modified_unix: analysis.modified_unix,
        format: analysis.format,
        codec: analysis.codec,
        channels: analysis.channels,
        bits_per_sample: analysis.declared_bits,
        decoder_provenance: analysis.decoder_provenance ?? null,
        track_lufs: analysis.integrated_lufs ?? null,
        peak: analysis.clipping.true_peak,
      };
    const result = await requests.current.run(async (isCurrent) => {
      await readiness.current.wait();
      if (!isCurrent()) throw new Error("Playback request was superseded.");
      return api.playTrack(path, settings, startSeconds);
    });
    if (result.status === "superseded" || !result.isCurrent()) return;
    if (result.status === "success") {
      const playing: NowPlaying = { path, requestId: result.value, transport: null };
      current.current = playing;
      setNowPlaying(playing);
      for (const event of pending.current.take(result.value)) applyEvent.current(event);
    } else {
      current.current = null;
      pending.current.clear();
      setNowPlaying(null);
      setActiveQueue(null);
      onToast()(String(result.error), "error");
    }
  };
  const play = async (path: string) => {
    setActiveQueue(effectiveQueue(orderRef.current, selectedRef.current, path));
    await startTrack(path);
  };
  // A bounded inspection must not advance into the next song on natural completion.
  const audition = async (path: string, startSeconds?: number) => {
    setActiveQueue([path]);
    await startTrack(path, startSeconds);
  };
  const togglePlay = (path: string) => {
    if (current.current?.path === path) {
      stop();
      return;
    }
    void play(path);
  };
  const stopIfPlaying = (path: string) => {
    if (current.current?.path === path) stop();
  };
  const stepQueue = (delta: 1 | -1) => {
    const queue = activeQueueRef.current;
    const playing = current.current;
    if (!queue || !playing) return;
    const index = queue.indexOf(playing.path);
    if (index === -1) return;
    const target = queue[index + delta];
    if (target) void startTrack(target);
  };
  // Only a natural end can repeat an excerpt. Stop and device errors also
  // clear nowPlaying, so observing that signal alone would restart on failure.
  let onEnd: ((path: string) => boolean) | undefined;
  const observeEnd = (listener: (path: string) => boolean) => {
    onEnd = listener;
    return () => { if (onEnd === listener) onEnd = undefined; };
  };
  const handleEvent = (event: PlaybackEvent) => {
    const playing = current.current;
    if (!playing) return;
    if (playing.requestId == null) {
      pending.current.record(event);
      return;
    }
    if (event.payload.request_id !== playing.requestId) return;
    if (event.kind === "started") {
      const opened = { ...playing, transport: event.payload.transport };
      current.current = opened;
      setNowPlaying(opened);
      return;
    }
    if (event.kind === "error") {
      stop();
      onToast()(event.payload.message, "error");
      return;
    }
    if (onEnd?.(playing.path)) return;
    const queue = activeQueueRef.current;
    const index = queue?.indexOf(playing.path) ?? -1;
    const next = index === -1 ? undefined : queue?.[index + 1];
    if (next) void startTrack(next);
    else {
      current.current = null;
      setNowPlaying(null);
      setPaused(false);
      setPosition(0);
      setActiveQueue(null);
    }
  };
  applyEvent.current = handleEvent;
  const controls = usePlaybackControls({
    get nowPlaying() {
      return nowPlaying();
    },
    current,
    get paused() {
      return paused();
    },
    setPaused,
    setPosition,
    get onToast() {
      return onToast();
    },
  });
  const readiness = usePlaybackEvents(
    () => ({
      event: handleEvent,
      position: (payload) => {
        if (current.current?.requestId === payload.request_id) setPosition(payload.position_secs);
      },
      cleanup: (payload) => onToast()(payload.message, "error"),
    }),
    () => stop,
    () => controls.ready,
  );
  return mergeProps(controls, {
    get nowPlaying() {
      return nowPlaying();
    },
    get paused() {
      return paused();
    },
    get position() {
      return position();
    },
    get activeQueue() {
      return activeQueue();
    },
    play,
    togglePlay,
    audition,
    observeEnd,
    stopIfPlaying,
    stop,
    stepQueue,
  });
}
