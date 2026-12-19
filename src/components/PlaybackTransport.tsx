import { IconButton, PlayButton } from "@phemios/ui";
import { SkipBack, SkipForward } from "lucide-solid";
import { PlaybackScope } from "./PlaybackScope";
import "./PlaybackTransport.css";

export interface PlaybackTransportProps {
  canGoPrevious: boolean;
  canGoNext: boolean;
  playing: boolean;
  opening?: boolean;
  disabled?: boolean;
  /// The playing request, whose live level the scope beside the buttons draws.
  requestId?: number | null;
  onPrevious: () => void;
  onTogglePause: () => void;
  onNext: () => void;
}

/** Native playback ownership stays in usePlayback; this is the shared Phémios transport. */
export function PlaybackTransport(props: PlaybackTransportProps) {
  return (
    <div class="playback-transport">
      <PlaybackScope requestId={props.requestId ?? null} />
      <IconButton
        icon={<SkipBack size={19} strokeWidth={1.6} />}
        size="row"
        label="Previous track"
        disabled={!props.canGoPrevious}
        onClick={() => props.onPrevious()}
      />
      <PlayButton
        state={props.opening ? "stop" : props.playing ? "pause" : "play"}
        label={props.opening ? "Cancel opening" : props.playing ? "Pause" : "Play"}
        disabled={props.disabled}
        onClick={() => props.onTogglePause()}
      />
      <IconButton
        icon={<SkipForward size={19} strokeWidth={1.6} />}
        size="row"
        label="Next track"
        disabled={!props.canGoNext}
        onClick={() => props.onNext()}
      />
    </div>
  );
}
