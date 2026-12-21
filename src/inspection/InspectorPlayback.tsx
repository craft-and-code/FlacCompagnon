import { Button, IconButton, PlayButton } from "@phemios/ui";
import { Repeat } from "lucide-solid";
import { Show } from "solid-js";
import type { Driver } from "./driver";
import { seconds, type Span } from "./geometry";
import { useLanguage } from "./translation";
import "./InspectorPlayback.css";

export function InspectorPlayback(props: {
  player: ReturnType<Driver["listen"]>;
  span: Span;
  seek: (time: number) => void;
  allowMono: boolean;
  error: boolean;
}) {
  const t = useLanguage();
  const player = props.player;
  return (
    <>
      <div class="inspect-actions inspect-player">
        <PlayButton
          state={player.playing() ? "pause" : "play"}
          label={player.playing() ? "Pause" : t("Play selection", "Lire la sélection")}
          onClick={() => (player.playing() ? player.stop() : void player.play(props.span))}
        />
        <output>{seconds(player.cursor())}</output>
        <input
          aria-label={t("Playback position", "Position de lecture")}
          type="range"
          min={props.span.start}
          max={props.span.end}
          step="any"
          value={player.cursor()}
          onInput={(event) => props.seek(event.currentTarget.valueAsNumber)}
        />
        <IconButton
          class="inspect-loop"
          size="row"
          icon={<Repeat size={18} aria-hidden="true" />}
          label={t("Loop", "Lecture en boucle")}
          aria-pressed={player.loop()}
          onClick={player.toggleLoop}
        />
        <Show when={player.mono && props.allowMono}>
          <Button aria-pressed={player.mono?.()} onClick={player.toggleMono}>
            Mono
          </Button>
        </Show>
      </div>
      <Show when={props.error}>
        <p role="alert">{t("Playback unavailable.", "Lecture indisponible.")}</p>
      </Show>
    </>
  );
}
