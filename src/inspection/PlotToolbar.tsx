import { Button, IconButton } from "@phemios/ui";
import {
  AudioLines,
  ChartNoAxesColumn,
  Fullscreen,
  MapPin,
  Maximize2,
  SlidersHorizontal,
  SquareDashed,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-solid";
import { createSignal, Show } from "solid-js";
import { MIN_VIEW_SECONDS } from "./geometry";
import { channels, type Options, type Tool, type Channel, type AudioSource } from "./model";
import { useLanguage } from "./translation";
import { SelectField } from "./SelectField";
import { Settings } from "./Settings";

export function PlotToolbar(props: {
  options: Options;
  tool: Tool;
  select: (tool: Tool) => void;
  editing: boolean;
  update: (change: Partial<Options>) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  buffer: AudioSource["buffer"];
  width: number;
  names: Record<Channel, string>;
  /** Opens the raw full-screen spectrogram; absent while there is none to show. */
  fullscreen?: () => void;
  showGuides: boolean;
  toggleGuides: () => void;
  selection?: "area" | "zoom";
  clearSelection: () => void;
}) {
  const t = useLanguage(),
    [settings, setSettings] = createSignal(false);
  let areaButton!: HTMLButtonElement, zoomButton!: HTMLButtonElement;
  const spec = () => props.options.graph === "spectrum";
  return (
    <>
      <div class="inspect-line">
        <div class="inspect-actions">
          <Button
            icon={<ChartNoAxesColumn />}
            aria-pressed={spec()}
            onClick={() => props.update({ graph: "spectrum" })}
          >
            {t("Spectrogram", "Spectrogramme")}
          </Button>
          <Button
            icon={<AudioLines />}
            aria-pressed={!spec()}
            onClick={() => props.update({ graph: "waveform" })}
          >
            {t("Waveform", "Forme d’onde")}
          </Button>
        </div>
        <div class="inspect-actions">
          <Show when={spec()}>
            <Button
              aria-pressed={props.showGuides}
              title={t(
                "Show or hide frequency guides",
                "Afficher ou masquer les repères de fréquence",
              )}
              onClick={props.toggleGuides}
            >
              {t("Lines", "Lignes")}
            </Button>
          </Show>
          <Button
            icon={<SlidersHorizontal />}
            aria-expanded={settings()}
            onClick={() => setSettings(!settings())}
          >
            {t("Settings", "Réglages")}
          </Button>
        </div>
      </div>
      <Show when={settings()}>
        <Settings rate={props.buffer.sampleRate} options={props.options} update={props.update} />
      </Show>
      <div class="inspect-line">
        <div class="inspect-actions">
          <Button
            ref={zoomButton}
            icon={<ZoomIn />}
            aria-pressed={props.tool === "zoom"}
            onClick={() => props.select("zoom")}
          >
            Zoom
          </Button>
          <Button
            icon={<MapPin />}
            aria-pressed={props.tool === "marker"}
            disabled={props.editing}
            onClick={() => props.select("marker")}
          >
            {t("Marker", "Repère")}
          </Button>
          <Button
            ref={areaButton}
            icon={<SquareDashed />}
            aria-pressed={props.tool === "area"}
            disabled={props.editing}
            onClick={() => props.select("area")}
          >
            {t("Area", "Zone")}
          </Button>
          <Button
            icon={<X />}
            disabled={!props.selection}
            onClick={() => {
              const toolButton = props.selection === "area" ? areaButton : zoomButton;
              props.clearSelection();
              toolButton.focus();
            }}
          >
            {t("Clear selection", "Effacer la sélection")}
          </Button>
        </div>
        <Show when={props.buffer.numberOfChannels > 1}>
          <SelectField
            inline
            label={t("Channel", "Canal")}
            choices={channels}
            value={props.options.channel}
            format={(v) => props.names[v]}
            onSelect={(channel) => props.update({ channel })}
          />
        </Show>
        <div class="inspect-actions">
          <IconButton
            label={t("Zoom out", "Dézoomer")}
            icon={<ZoomOut size={18} />}
            disabled={props.width >= props.buffer.duration}
            onClick={() => props.zoom(0.5)}
          />
          <IconButton
            label={t("Full track", "Afficher toute la piste")}
            icon={<Maximize2 size={18} />}
            onClick={props.reset}
          />
          <IconButton
            label={t("Full screen (F)", "Plein écran (F)")}
            icon={<Fullscreen size={18} />}
            disabled={!props.fullscreen}
            onClick={() => props.fullscreen?.()}
          />
          <IconButton
            label={t("Zoom in", "Zoomer")}
            icon={<ZoomIn size={18} />}
            disabled={props.width <= MIN_VIEW_SECONDS + 0.00001}
            onClick={() => props.zoom(2)}
          />
        </div>
      </div>
    </>
  );
}
