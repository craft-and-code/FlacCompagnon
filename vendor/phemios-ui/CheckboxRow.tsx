import { splitProps, type JSX } from "solid-js";
import "./CheckboxRow.css";
export type CheckboxRowProps = Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  "type" | "children"
> & {
  children: JSX.Element;
  labelProps?: Omit<JSX.LabelHTMLAttributes<HTMLLabelElement>, "children">;
};
/** One labelled checkbox centres its indicator and clickable caption under host form styles. */
export function CheckboxRow(props: CheckboxRowProps) {
  const [own, input] = splitProps(props, ["children", "labelProps"]);
  return (
    <label {...own.labelProps} class={`phemios-checkbox-row ${own.labelProps?.class ?? ""}`}>
      <input {...input} type="checkbox" />
      <span>{own.children}</span>
    </label>
  );
}
