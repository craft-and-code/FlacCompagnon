// Preview lifecycle: one owner-qualified track and a queue frozen at Play.
// Register native events before opening; terminal events may beat the IPC reply.
import { useCallback, useRef, useState } from "react";
import * as api from "../api";
import type { PlaybackOutputSettings, PlaybackTransport } from "../types";
import { effectiveQueue } from "./playbackQueue";
import { LatestRequest } from "./latestRequest";
import { PendingPlaybackEvents, type PlaybackEvent } from "./playbackEvents";
import { usePlaybackEvents } from "./usePlaybackEvents";
import { usePlaybackControls } from "./usePlaybackControls";
export interface NowPlaying {
  path: string;
  requestId: number | null;
  transport?: PlaybackTransport | null;
}
const PCM: PlaybackOutputSettings = { mode: "pcm", device_id: null, dop_compatible: false };
export function usePlayback(
  orderedPaths: string[],
  selectedPaths: string[],
  onToast: (msg: string, kind?: "info" | "error") => void,
  output: PlaybackOutputSettings = PCM,
) {
  const [nowPlaying, setNowPlaying] = useState<NowPlaying | null>(null);
  const [paused, setPaused] = useState(false);
  const [position, setPosition] = useState(0);
  const [activeQueue, setActiveQueueState] = useState<string[] | null>(null);
  const current = useRef<NowPlaying | null>(null);
  const requests = useRef(new LatestRequest());
  const pending = useRef(new PendingPlaybackEvents());
  const activeQueueRef = useRef<string[] | null>(null);
  const orderRef = useRef(orderedPaths);
  orderRef.current = orderedPaths;
  const selectedRef = useRef(selectedPaths);
  selectedRef.current = selectedPaths;
  const outputRef = useRef(output);
  outputRef.current = output;
  const applyEvent = useRef<(event: PlaybackEvent) => void>(() => {});
  const setActiveQueue = useCallback((queue: string[] | null) => {
    activeQueueRef.current = queue;
    setActiveQueueState(queue);
  }, []);
  const stop = useCallback(() => {
    requests.current.cancel();
    pending.current.clear();
    current.current = null;
    setNowPlaying(null);
    setPaused(false);
    setPosition(0);
    setActiveQueue(null);
    void api.stopPlayback().catch((error) => onToast(String(error), "error"));
  }, [setActiveQueue, onToast]);
  const startTrack = useCallback(
    async (path: string) => {
      const opening: NowPlaying = { path, requestId: null, transport: null };
      current.current = opening;
      setNowPlaying(opening);
      setPaused(false);
      setPosition(0);
      pending.current.clear();
      const settings = { ...outputRef.current };
      const result = await requests.current.run(async (isCurrent) => {
        await readiness.current.wait();
        if (!isCurrent()) throw new Error("Playback request was superseded.");
        return api.playTrack(path, settings);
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
        onToast(String(result.error), "error");
      }
    },
    [onToast, setActiveQueue],
  );
  const play = useCallback(
    async (path: string) => {
      setActiveQueue(effectiveQueue(orderRef.current, selectedRef.current));
      await startTrack(path);
    },
    [setActiveQueue, startTrack],
  );
  const togglePlay = useCallback(
    (path: string) => {
      if (current.current?.path === path) {
        stop();
        return;
      }
      void play(path);
    },
    [play, stop],
  );
  const stopIfPlaying = useCallback(
    (path: string) => {
      if (current.current?.path === path) stop();
    },
    [stop],
  );
  const stepQueue = useCallback(
    (delta: 1 | -1) => {
      const queue = activeQueueRef.current;
      const playing = current.current;
      if (!queue || !playing) return;
      const index = queue.indexOf(playing.path);
      if (index === -1) return;
      const target = queue[index + delta];
      if (target) void startTrack(target);
    },
    [startTrack],
  );
  const handleEvent = useCallback(
    (event: PlaybackEvent) => {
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
        onToast(event.payload.message, "error");
        return;
      }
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
    },
    [onToast, setActiveQueue, startTrack, stop],
  );
  applyEvent.current = handleEvent;
  const controls = usePlaybackControls({
    nowPlaying,
    current,
    paused,
    setPaused,
    setPosition,
    onToast,
  });
  const readiness = usePlaybackEvents(
    {
      event: handleEvent,
      position: (payload) => {
        if (current.current?.requestId === payload.request_id) setPosition(payload.position_secs);
      },
      cleanup: (payload) => onToast(payload.message, "error"),
    },
    stop,
    controls.ready,
  );

  return {
    nowPlaying,
    paused,
    position,
    activeQueue,
    play,
    togglePlay,
    stopIfPlaying,
    stop,
    stepQueue,
    ...controls,
  };
}
