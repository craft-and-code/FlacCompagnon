import { IconButton as PhemiosIconButton } from "@phemios/ui";
import type { JSX } from "solid-js";
import "./IconButton.css";

export interface IconButtonProps {
  icon: JSX.Element;
  title: string;
  onClick: JSX.EventHandler<HTMLButtonElement, MouseEvent>;
  onMouseDown?: JSX.EventHandler<HTMLButtonElement, MouseEvent>;
  variant?: "neutral" | "close" | "danger" | "danger-persistent";
  disabled?: boolean;
  pressed?: boolean;
  class?: string;
}

/** FlacCompagnon's compact placement of the shared Phémios action button. */
export function IconButton(props: IconButtonProps) {
  return (
    <PhemiosIconButton
      icon={props.icon}
      label={props.title}
      size="compact"
      tone={props.variant}
      disabled={props.disabled}
      aria-pressed={props.pressed}
      class={`icon-btn ${props.class ?? ""}`}
      onMouseDown={(event) => props.onMouseDown?.(event)}
      onClick={(event) => props.onClick(event)}
    />
  );
}
