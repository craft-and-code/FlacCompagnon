import { SearchInput } from "./SearchInput";
import { CheckboxRow } from "./CheckboxRow";
import { ChoiceSelect } from "./ChoiceSelect";
import { createSignal, Show } from "solid-js";
import { Button } from "./Button";
import { createAutoEqCatalogue } from "./autoeq-catalogue";
import type { EqView } from "./equalizer-view";
import "./AutoEqCatalogue.css";
/** Shared catalogue controls. The host forwards opaque operations; no provider logic lives here. */
export function AutoEqCatalogue(props: {
  view: EqView;
  channel: number;
  disabled: boolean;
  label: (key: string) => string;
  query: (request: Record<string, unknown>) => Promise<string | null>;
  download: (request: Record<string, unknown>) => void;
}) {
  const model = createAutoEqCatalogue(props.query),
    [combine, setCombine] = createSignal(false);
  const disabled = () => props.disabled || model.busy();
  return (
    <details class="autoeq-catalogue">
      <summary>{props.label("Search AutoEq profiles")}</summary>
      <p>
        {props.label(
          "Search uses the shared local cache. A missing catalogue or an explicit refresh downloads the pinned index; only Download fetches a selected correction. Apply remains separate.",
        )}
      </p>
      <div class="autoeq-catalogue-actions">
        <label>
          {props.label("Headphone / model")}
          <SearchInput
            value={model.query()}
            maxLength={props.view.autoeq_catalogue?.max_query_bytes}
            disabled={disabled()}
            onInput={(event) => model.setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !disabled()) {
                event.preventDefault();
                if (!event.isComposing && event.keyCode !== 229) void model.search();
              }
            }}
          />
        </label>
        <Button
          type="button"
          disabled={disabled() || !model.query().trim()}
          onClick={() => void model.search()}
        >
          {props.label("Search")}
        </Button>
        <Button
          type="button"
          disabled={disabled() || !model.query().trim()}
          onClick={() => void model.search(0, true)}
        >
          {props.label("Refresh catalogue")}
        </Button>
      </div>
      <Show when={model.error()}>
        <p role="alert">{model.error()}</p>
      </Show>
      <Show when={model.page()}>
        {(page) => (
          <>
            <p role="status">
              {props.label("Results")}: {page().total} ·{" "}
              {props.label(page().cached ? "Cached catalogue" : "Downloaded catalogue")} ·{" "}
              {props.label("Data revision")}: {page().revision}
            </p>
            <label>
              {props.label("Prepared correction")}
              <ChoiceSelect
                value={model.selected() ?? ""}
                disabled={disabled()}
                onChange={(event: string) => model.setSelected(event === "" ? null : Number(event))}
                label={[props.label("Prepared correction")].join("")}
                options={[
                  { value: String(""), label: [props.label("Choose a correction")].join("") },
                  ...(page().records ?? []).map((row) => ({
                    value: String(row.id),
                    label: [row.name, " · ", row.measurement].join(""),
                  })),
                ]}
              />
            </label>
            <div class="autoeq-catalogue-actions">
              <Button
                type="button"
                disabled={disabled() || page().offset === 0}
                onClick={() => void model.search(Math.max(0, page().offset - page().page_size))}
              >
                {props.label("Previous results")}
              </Button>
              <Button
                type="button"
                disabled={disabled() || page().offset + page().records.length >= page().total}
                onClick={() => void model.search(page().offset + page().page_size)}
              >
                {props.label("Next results")}
              </Button>
            </div>
            <Show when={props.view.has_impulse}>
              <CheckboxRow
                checked={combine()}
                disabled={disabled()}
                onChange={(event) => setCombine(event.currentTarget.checked)}
              >
                {props.label("Explicitly combine with the loaded convolution")}
              </CheckboxRow>
            </Show>
            <Button
              type="button"
              disabled={
                disabled() || model.selected() === null || (props.view.has_impulse && !combine())
              }
              onClick={() =>
                props.download({
                  action: "autoeq_download",
                  id: model.selected(),
                  revision: page().revision,
                  channel: props.channel,
                  combine_impulse: combine(),
                })
              }
            >
              {props.label("Download and preview correction")}
            </Button>
            <p>
              {props.label(
                "Measurement variants remain distinct. Unspecified targets are not inferred from the measurement rig. Unsupported controls are refused without replacing the draft.",
              )}
            </p>
          </>
        )}
      </Show>
    </details>
  );
}
