import type { JSX } from "solid-js";
import "./DropHint.css";

/** A shared invitation for native drop targets; event routing stays with the application. */
export function DropHint(props: { icon: JSX.Element; label: string; tone?: "rest" | "over" }) {
  return (
    <span class={`phemios-drop-hint phemios-drop-${props.tone ?? "rest"}`}>
      {props.icon}
      <span>{props.label}</span>
    </span>
  );
}
