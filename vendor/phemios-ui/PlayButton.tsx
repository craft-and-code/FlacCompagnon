import { Match, Switch, splitProps, type JSX } from "solid-js";
import { Pause, Play, Square } from "lucide-solid";
import "./PlayButton.css";

export type PlayButtonProps = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  state: "play" | "pause" | "stop";
  label: string;
};

/** The same circular transport control in Phémios and its companion applications. */
export function PlayButton(props: PlayButtonProps) {
  const [own, rest] = splitProps(props, ["state", "label", "class"]);
  return (
    <button
      type="button"
      {...rest}
      class={`phemios-play-button ${own.class ?? ""}`}
      title={own.label}
      aria-label={own.label}
    >
      <Switch fallback={<Play size={19} strokeWidth={1.6} aria-hidden="true" />}>
        <Match when={own.state === "pause"}>
          <Pause size={19} strokeWidth={1.6} aria-hidden="true" />
        </Match>
        <Match when={own.state === "stop"}>
          <Square size={19} strokeWidth={1.6} viewBox="-2 -2 28 28" aria-hidden="true" />
        </Match>
      </Switch>
    </button>
  );
}
