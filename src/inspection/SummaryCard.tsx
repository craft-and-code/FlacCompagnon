import { Dynamic } from "solid-js/web";
import type { ParentProps } from "solid-js";
import { CircleCheck, Info, TriangleAlert } from "lucide-solid";
import "./SummaryCard.css";

const icons = { positive: CircleCheck, notice: TriangleAlert, neutral: Info };
export type SummaryTone = keyof typeof icons;

export function SummaryCard(props: ParentProps<{
  label: string;
  tone: SummaryTone;
  help?: string | undefined;
}>) {
  return (
    <li class="track-summary-card" data-tone={props.tone}>
      <Dynamic component={icons[props.tone]} size={16} aria-hidden="true" />
      <div>
        <strong title={props.help}>{props.label}</strong>
        {props.children}
      </div>
    </li>
  );
}
