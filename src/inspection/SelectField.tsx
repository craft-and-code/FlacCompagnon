import { For } from "solid-js";
import { ChevronDown } from "lucide-solid";
import "./SelectField.css";

/** Keep native keyboard navigation and the mobile picker inside the shared field frame. */
export function SelectField<T extends string | number>(props: {
  label: string;
  value: T;
  choices: readonly T[];
  onSelect: (value: T) => void;
  format?: (value: T) => string;
  disabled?: boolean;
  inline?: boolean;
}) {
  return (
    <label class="inspect-select" classList={{ "inspect-inline": props.inline }}>
      <span>{props.label}</span>
      <span class="inspect-select-box">
        <select
          value={String(props.value)}
          disabled={props.disabled}
          onChange={(event) => {
            const option = props.choices[event.currentTarget.selectedIndex];
            if (option !== undefined) props.onSelect(option);
          }}
        >
          <For each={props.choices}>
            {(value) => (
              <option value={String(value)} selected={props.value === value}>
                {props.format?.(value) ?? value}
              </option>
            )}
          </For>
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </span>
    </label>
  );
}
