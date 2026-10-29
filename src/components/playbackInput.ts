import type { MediaAction } from "../types";

export interface PlaybackCommands {
  canStart: boolean;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
}
export type PlaybackState = "stopped" | "opening" | "playing" | "paused";

/** Explicit OS Play/Pause commands are idempotent; Toggle follows the visible button. */
export function dispatchPlaybackInput(
  action: MediaAction,
  commands: PlaybackCommands,
  state: PlaybackState,
  stop: () => void,
): boolean {
  switch (action) {
    case "play":
      if (state === "playing" || state === "opening") return false;
      break;
    case "pause":
      if (state !== "playing") return false;
      break;
    case "toggle":
      break;
    case "next":
      if (!commands.canGoNext) return false;
      commands.onNext();
      return true;
    case "previous":
      if (!commands.canGoPrevious) return false;
      commands.onPrevious();
      return true;
    case "stop":
      if (state === "stopped") return false;
      stop();
      return true;
  }
  if (state === "stopped" && !commands.canStart) return false;
  commands.onPlayPause();
  return true;
}

export function isMediaAction(value: unknown): value is MediaAction {
  return (
    value === "play" ||
    value === "pause" ||
    value === "toggle" ||
    value === "next" ||
    value === "previous" ||
    value === "stop"
  );
}

/** Media keys have a native path too; ordinary shortcuts remain local to the window. */
export function playbackKeyAction(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "repeat" | "defaultPrevented"
  >,
): MediaAction | null {
  if (event.repeat || event.defaultPrevented || event.altKey || event.shiftKey) return null;
  if (event.ctrlKey || event.metaKey) {
    return event.key === "ArrowRight" ? "next" : event.key === "ArrowLeft" ? "previous" : null;
  }
  switch (event.key) {
    case " ":
    case "MediaPlayPause":
      return "toggle";
    case "MediaPlay":
      return "play";
    case "MediaPause":
      return "pause";
    case "MediaTrackNext":
      return "next";
    case "MediaTrackPrevious":
      return "previous";
    case "MediaStop":
      return "stop";
    default:
      return null;
  }
}
