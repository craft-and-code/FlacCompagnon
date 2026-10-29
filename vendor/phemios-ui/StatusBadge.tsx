import type { JSX } from "solid-js";
import "./StatusBadge.css";

export type StatusTone =
  "clean" | "upscaled" | "upsampled" | "transcoded" | "error" | "quality" | "muted";
/** Evidence labels retain distinct semantic colours independently of the brand accent. */
export function StatusBadge(props: {
  tone: StatusTone;
  children: JSX.Element;
  title?: string | undefined;
  class?: string | undefined;
}) {
  return (
    <span
      class={`phemios-status phemios-status-${props.tone} ${props.class ?? ""}`}
      title={props.title}
    >
      {props.children}
    </span>
  );
}
