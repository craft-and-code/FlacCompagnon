import { IconButton as SharedIconButton } from "@phemios/ui";
import { AudioLines, TriangleAlert, Volume1, Volume2, VolumeX } from "lucide-solid";
import { createEffect, createResource, createSignal, onCleanup, Show } from "solid-js";
import { playbackWaveform } from "../api";
import { fmtDuration } from "../format";
import { IconButton } from "./IconButton";
import { PlaybackWaveform } from "./PlaybackWaveform";
import type { NowPlaying } from "./usePlayback";
import "./PlaybackSeekBar.css";

const SHOW_REMAINING_KEY = "playbackShowRemaining";

function storedShowRemaining(): boolean {
  try {
    return localStorage.getItem(SHOW_REMAINING_KEY) === "1";
  } catch {
    return false;
  }
}

export interface PlaybackSeekBarProps {
  track: NowPlaying | null;
  nextWaveformPath?: string;
  position: number;
  duration: number | null;
  volume: number;
  muted: boolean;
  volumeDisabled?: boolean;
  muteDisabled?: boolean;
  onSeek: (seconds: number) => void;
  /** A pointer drag of the position began: pause until it ends. */
  onScrubStart?: () => void;
  /** The drag ended, at `seconds`, or `null` when the position did not change. */
  onScrubEnd?: (seconds: number | null) => void;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
}

function volumeIcon(pct: number, muted: boolean) {
  if (muted || pct === 0) return <VolumeX size={16} strokeWidth={1.7} />;
  if (pct < 50) return <Volume1 size={16} strokeWidth={1.7} />;
  return <Volume2 size={16} strokeWidth={1.7} />;
}

export function PlaybackSeekBar(props: PlaybackSeekBarProps) {
  const displayedVolume = () => props.volumeDisabled ? 1 : props.muted ? 0 : props.volume;
  const [showRemaining, setShowRemaining] = createSignal(storedShowRemaining());
  createEffect(() => {
    const value = showRemaining();
    try {
      localStorage.setItem(SHOW_REMAINING_KEY, value ? "1" : "0");
    } catch {
      /* ignore */
    }
  });

  const duration = () => props.duration ?? 0;
  const requestId = () => props.track?.requestId ?? undefined;
  const seekDisabled = () => requestId() == null || duration() <= 0;
  const [waveformVisible, setWaveformVisible] = createSignal(true);
  const [waveformOwner, setWaveformOwner] = createSignal<number>();
  createEffect(() => {
    if (waveformVisible() && !seekDisabled()) setWaveformOwner(requestId());
  });
  // Keep the result for this playback request when the user switches back to the rail.
  const [waveform] = createResource(
    () => {
      const track = props.track;
      return track?.requestId != null && waveformOwner() === track.requestId
        ? track.requestId
        : undefined;
    },
    async (owner) => {
      const path = props.track?.path;
      const envelope = path
        ? await playbackWaveform(owner, path).catch(() => undefined)
        : undefined;
      return { owner, envelope: envelope && envelope.duration_ms > 0 ? envelope : undefined };
    },
  );
  const currentWaveform = () => {
    const result = waveform.latest;
    return result?.owner === requestId() ? result : undefined;
  };
  const visibleWaveform = () => (waveformVisible() ? currentWaveform()?.envelope : undefined);
  // Give the current track time to settle before starting one speculative read.
  createEffect(() => {
    const owner = requestId();
    const next = props.nextWaveformPath;
    if (owner == null || !next || !visibleWaveform()) return;
    const timer = setTimeout(() => {
      void playbackWaveform(owner, next, true).catch(() => undefined);
    }, 1000);
    onCleanup(() => clearTimeout(timer));
  });
  const waveformLoading = () => waveformVisible() && waveform.loading;
  const waveformUnavailable = () =>
    waveformVisible() && !waveformLoading() && !!currentWaveform() && !visibleWaveform();
  // As in Phémios' MediaSeekTimeline, retain the cursor during a drag while
  // the native player still publishes its own clock for this request.
  const [draft, setDraft] = createSignal<{ owner: number | undefined; seconds: number }>();
  const position = () => {
    const preview = draft() ?? settling();
    const seconds = preview?.owner === requestId() ? preview?.seconds : undefined;
    return Math.max(0, Math.min(duration(), seconds ?? props.position));
  };
  // After a release the cursor stays where it was dropped until the player
  // reports a position near it, instead of jumping back to the old clock
  // for the moment the seek takes.
  const SETTLE_SECONDS = 0.75;
  const [settling, setSettling] = createSignal<{ owner: number | undefined; seconds: number }>();
  createEffect(() => {
    const held = settling();
    if (!held) return;
    if (held.owner !== requestId() || Math.abs(props.position - held.seconds) < SETTLE_SECONDS) {
      setSettling(undefined);
      return;
    }
    const timer = setTimeout(() => setSettling(undefined), 1500);
    onCleanup(() => clearTimeout(timer));
  });
  let scrubbing = false;
  const endScrub = (seconds: number | null) => {
    if (!scrubbing) return false;
    scrubbing = false;
    if (seconds != null) setSettling({ owner: requestId(), seconds });
    props.onScrubEnd?.(seconds);
    return true;
  };
  const preview = (input: HTMLInputElement) => {
    const held = draft();
    if (!held || held.owner === requestId()) {
      setDraft({ owner: requestId(), seconds: input.valueAsNumber });
    }
  };

  return (
    <div class="playback-seekbar">
      <SharedIconButton
        icon={
          waveformLoading() ? (
            <span class="spinner playback-waveform-spinner" aria-hidden="true" />
          ) : waveformUnavailable() ? (
            <TriangleAlert size={16} strokeWidth={1.7} />
          ) : (
            <AudioLines size={16} strokeWidth={1.7} />
          )
        }
        label="Playback waveform"
        size="compact"
        class="icon-btn playback-waveform-toggle"
        aria-pressed={waveformVisible()}
        aria-busy={waveformLoading()}
        disabled={seekDisabled()}
        onClick={() => setWaveformVisible((shown) => !shown)}
      />
      <span class="playback-time">{fmtDuration(position())}</span>
      <div
        class="playback-timeline"
        classList={{ "playback-timeline-waveform": !!visibleWaveform() }}
      >
        <Show when={visibleWaveform()}>
          {(envelope) => (
            <PlaybackWaveform envelope={envelope()} progress={position() / (duration() || 1)} />
          )}
        </Show>
        <input
          class="playback-position"
          type="range"
          min="0"
          max={duration() || 1}
          step="0.1"
          value={position()}
          disabled={seekDisabled()}
          aria-label="Playback position"
          aria-valuetext={fmtDuration(position())}
          onPointerDown={(event) => {
            setDraft(undefined);
            setSettling(undefined);
            if (props.onScrubStart && !seekDisabled()) {
              scrubbing = true;
              props.onScrubStart();
            }
            preview(event.currentTarget);
          }}
          onInput={(event) => preview(event.currentTarget)}
          onChange={(event) => {
            const held = draft();
            if (!seekDisabled() && (!held || held.owner === requestId())) {
              const seconds = event.currentTarget.valueAsNumber;
              if (!endScrub(seconds)) props.onSeek(seconds);
            }
            setDraft(undefined);
          }}
          onPointerUp={() => {
            // Releasing at the initial position need not emit a native change.
            const held = draft();
            requestAnimationFrame(() => {
              if (held && draft() === held) setDraft(undefined);
              // No change event: the drag ended where it began.
              endScrub(null);
            });
          }}
          onPointerCancel={() => {
            setDraft(undefined);
            endScrub(null);
          }}
          onBlur={() => {
            setDraft(undefined);
            endScrub(null);
          }}
        />
      </div>
      <Show when={waveformUnavailable()}>
        <span class="playback-waveform-status" role="status">
          Waveform unavailable
        </span>
      </Show>
      <button
        type="button"
        class="playback-time playback-time-total"
        title={showRemaining() ? "Show total duration" : "Show remaining time"}
        onClick={() => setShowRemaining((v) => !v)}
      >
        {!duration()
          ? "—:—"
          : showRemaining()
            ? `-${fmtDuration(Math.max(0, duration() - position()))}`
            : fmtDuration(duration())}
      </button>
      <div class="playback-volume">
        <IconButton
          icon={volumeIcon(
            props.volumeDisabled ? 100 : Math.round(props.volume * 100),
            props.muted,
          )}
          title={props.muted ? "Unmute" : "Mute"}
          onClick={props.onToggleMute}
          disabled={props.muteDisabled}
        />
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={displayedVolume()}
          disabled={props.volumeDisabled}
          title={props.volumeDisabled ? "Volume is controlled by the audio device" : undefined}
          aria-label="Volume"
          aria-valuetext={`${Math.round(displayedVolume() * 100)}%`}
          onInput={(event) => {
            const value = Number(event.currentTarget.value);
            if (props.muted) props.onToggleMute();
            props.onVolumeChange(value);
          }}
        />
      </div>
    </div>
  );
}
