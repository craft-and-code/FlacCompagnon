import { DropHint as PhemiosDropHint } from "@phemios/ui";
import type { LucideIcon } from "lucide-solid";
import { Dynamic } from "solid-js/web";
import "./DropHint.css";

export interface DropHintProps {
  icon: LucideIcon;
  label: string;
  tone?: "rest" | "over";
}

/** Native targets share their invitation with the Phémios component explorer. */
export function DropHint(props: DropHintProps) {
  return (
    <PhemiosDropHint
      icon={<Dynamic component={props.icon} size={32} strokeWidth={1.4} />}
      label={props.label}
      tone={props.tone}
    />
  );
}
