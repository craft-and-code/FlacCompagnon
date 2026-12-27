import "./RotaryControl.css";
/** Native range semantics retain touch, keyboard and screen-reader controls around a rotary dial. */
export function RotaryControl(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  display?: string;
  onInput: (value: number) => void;
  onReset?: () => void;
}) {
  const angle = () => -135 + (270 * (props.value - props.min)) / (props.max - props.min);
  return (
    <label class="rotary-control">
      <span>{props.label}</span>
      <span class="rotary-dial">
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle cx="40" cy="40" r="30" />
          <line x1="40" y1="40" x2="40" y2="16" transform={`rotate(${angle()} 40 40)`} />
        </svg>
        <input
          type="range"
          aria-label={props.label}
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          disabled={props.disabled}
          onInput={(event) => props.onInput(event.currentTarget.valueAsNumber)}
          onDblClick={props.onReset}
        />
      </span>
      <output>{props.display ?? props.value}</output>
    </label>
  );
}
