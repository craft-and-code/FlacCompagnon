import { splitProps, type JSX } from "solid-js";
import "./IconButton.css";

export type IconButtonProps = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: JSX.Element;
  label: string;
  size?: "compact" | "row" | "control" | undefined;
  tone?: "neutral" | "primary" | "close" | "danger" | "danger-persistent" | undefined;
};

/** A named native button; size describes its placement, while tone describes the action. */
export function IconButton(props: IconButtonProps) {
  const [own, rest] = splitProps(props, [
    "icon",
    "label",
    "size",
    "tone",
    "class",
    "classList",
    "title",
  ]);
  return (
    <button
      type="button"
      {...rest}
      class={`phemios-icon-button phemios-icon-${own.size ?? "control"} phemios-icon-${own.tone ?? "neutral"} ${own.class ?? ""}`}
      classList={own.classList}
      title={own.title ?? own.label}
      aria-label={own.label}
    >
      {own.icon}
    </button>
  );
}
