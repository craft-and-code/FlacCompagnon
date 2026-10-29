import { Show, splitProps, type JSX } from "solid-js";
import "./Button.css";

export type ButtonTone = "secondary" | "primary" | "ghost" | "danger";
export type ButtonProps = JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: JSX.Element;
  busy?: boolean | undefined;
  tone?: ButtonTone | undefined;
};

/** Native form actions keep their label and geometry while work replaces the icon. */
export function Button(props: ButtonProps) {
  const [own, rest] = splitProps(props, ["icon", "busy", "tone", "class", "children", "disabled"]);
  return (
    <button
      type="button"
      {...rest}
      class={`phemios-button phemios-button-${own.tone ?? "secondary"} ${own.icon ? "phemios-button-with-icon" : ""} ${own.class ?? ""}`}
      disabled={own.disabled || own.busy}
      aria-busy={own.busy || undefined}
    >
      <Show when={own.busy} fallback={own.icon}>
        <span class="phemios-button-spinner spinner" aria-hidden="true" />
      </Show>
      <span>{own.children}</span>
    </button>
  );
}
