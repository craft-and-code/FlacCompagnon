import { Show } from "solid-js";
import { timeFraction, type Span } from "./geometry";

export function Playhead(props: { time: number; span: Span }) {
  const fraction = () => timeFraction(props.time, props.span);
  return (
    <Show when={fraction() >= 0 && fraction() <= 1}>
      <div class="inspect-playhead" aria-hidden="true" style={{ left: fraction() * 100 + "%" }} />
    </Show>
  );
}
