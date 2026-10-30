import { createSignal, onCleanup, For, Show } from "solid-js";
import { Button } from "./Button";
import type { EqView } from "./equalizer-view";
import "./AutoEqImport.css";
/** File picking and attribution entry only; the SDK parses, previews and validates. */
export function AutoEqImport(props: {
  view: EqView;
  channel: number;
  disabled: boolean;
  label: (key: string) => string;
  import: (request: Record<string, unknown>) => void;
}) {
  const [text, setText] = createSignal(""),
    [metadata, setMetadata] = createSignal<Record<string, string>>({}),
    [combine, setCombine] = createSignal(false),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  let epoch = 0;
  onCleanup(() => {
    epoch++;
  });
  const blocked = () => props.disabled || busy();
  const fields = [
    ["name", "Correction name"],
    ["headphone", "Headphone / model"],
    ["measurement_source", "Measurement source"],
    ["target", "Target curve"],
    ["source_url", "Source URL"],
    ["data_version", "Data version"],
  ];
  const file = async (file: File) => {
    const owner = ++epoch;
    setBusy(true);
    setError("");
    try {
      if (file.size > (props.view.max_import_bytes ?? 0))
        throw Error(props.label("AutoEq text exceeds the supported size."));
      const value = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (owner !== epoch) return;
      setText(value);
      setMetadata((old) => ({ ...old, name: old.name || file.name }));
    } catch (failure) {
      if (owner === epoch) setError(String(failure));
    } finally {
      if (owner === epoch) setBusy(false);
    }
  };
  return (
    <details class="autoeq-import">
      <summary>{props.label("Import AutoEq parametric text")}</summary>
      <p>
        {props.label(
          "Import replaces the selected channel’s parametric filters and the global preamp. Preview first, then Apply to playback.",
        )}
      </p>
      <input
        type="file"
        aria-label={props.label("AutoEq text file")}
        accept=".txt,text/plain"
        disabled={blocked()}
        onChange={(e) => {
          const selected = e.currentTarget.files?.[0];
          if (selected) void file(selected);
        }}
      />
      <textarea
        aria-label={props.label("AutoEq parametric text")}
        value={text()}
        spellcheck={false}
        disabled={blocked()}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <p>
        {props.label("Global preamp preview")}: {props.view.preamp_db} dB
      </p>
      <div class="autoeq-attribution">
        <For each={fields}>
          {([key, name]) => (
            <label>
              {props.label(name!)}
              <input
                type="text"
                value={metadata()[key!] ?? ""}
                disabled={blocked()}
                onInput={(e) => {
                  const value = e.currentTarget.value;
                  setMetadata((old) => ({ ...old, [key!]: value }));
                }}
              />
            </label>
          )}
        </For>
      </div>
      <Show when={props.view.has_impulse}>
        <label>
          <input
            type="checkbox"
            checked={combine()}
            disabled={blocked()}
            onChange={(e) => setCombine(e.currentTarget.checked)}
          />
          {props.label("Explicitly combine with the loaded convolution")}
        </label>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Button
        type="button"
        disabled={blocked() || !text().trim() || (props.view.has_impulse && !combine())}
        onClick={() =>
          props.import({
            action: "autoeq_import",
            channel: props.channel,
            text: text(),
            metadata: Object.fromEntries(
              Object.entries(metadata())
                .map(([key, value]) => [key, value.trim()])
                .filter(([, value]) => value),
            ),
            combine_impulse: combine(),
          })
        }
      >
        {props.label("Preview imported correction")}
      </Button>
      <Show when={props.view.corrections?.some(Boolean)}>
        <div class="autoeq-provenance">
          <For each={props.view.corrections}>
            {(origin, index) => (
              <Show when={origin}>
                <p>
                  {props.label("Imported correction")} ·{" "}
                  {props.label(index() === 0 ? "Left channel" : "Right channel")} ·{" "}
                  {origin?.user_edited
                    ? props.label("Modified from import")
                    : props.label("Original imported controls")}
                  <br />
                  {Object.values(origin?.metadata ?? {})
                    .filter(Boolean)
                    .map((value) => (Array.isArray(value) ? value.join(" · ") : value))
                    .join(" · ")}
                </p>
              </Show>
            )}
          </For>
        </div>
      </Show>
    </details>
  );
}
