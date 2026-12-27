import { ChoiceSelect } from "./ChoiceSelect";
import { Show, onMount } from "solid-js";
import { Button } from "./Button";
import { createPresetLibrary, type PresetLibraryProps } from "./preset-library";
export type { PresetLibraryProps } from "./preset-library";
import "./PresetLibrary.css";
/** Shared presentation; Rust owns library operations, portable formats and DSP validation. */
export function PresetLibrary(props: PresetLibraryProps) {
  const {
    error,
    setError,
    snapshot,
    selected,
    setSelected,
    name,
    setName,
    exported,
    download,
    confirm,
    setConfirm,
    setExported,
    loaded,
    label,
    entry,
    disabled,
    run,
    action,
    current,
    refresh,
  } = createPresetLibrary(props);
  onMount(() => void refresh());
  return (
    <details class="preset-library">
      <summary>{label("title", "DSP presets")}</summary>
      <div class="preset-library-actions">
        <ChoiceSelect
          value={selected()}
          disabled={disabled()}
          onChange={(event: string) => {
            setSelected(event);
            setConfirm(null);
            setExported("");
          }}
          label={label("choose", "Preset")}
          options={[
            { value: String(""), label: [label("choose", "Choose a preset")].join("") },
            ...(snapshot().presets ?? []).map((row) => ({
              value: String(row.id),
              label: [row.name, row.readonly ? " ◆" : ""].join(""),
            })),
          ]}
        />
        <Button type="button" disabled={disabled()} onClick={() => void refresh()}>
          {label("refresh", "Refresh")}
        </Button>
        <Button
          type="button"
          disabled={disabled() || !entry()}
          onClick={() => void run(async () => ({ action: "profile", id: selected() }), true)}
        >
          {label("apply", "Apply to next starts")}
        </Button>
      </div>
      <Show when={entry()?.source}>
        <p>{entry()?.source}</p>
      </Show>
      <label>
        {label("name", "Preset name")}{" "}
        <input
          value={name()}
          disabled={disabled()}
          maxLength={120}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <div class="preset-library-actions">
        <Button
          type="button"
          disabled={disabled() || !loaded() || !name().trim()}
          onClick={() => void current("save")}
        >
          {label("save", "Save current profile")}
        </Button>
        <Button
          type="button"
          disabled={disabled() || !entry() || !name().trim()}
          onClick={() => void action("duplicate", { name: name() })}
        >
          {label("copy", "Duplicate")}
        </Button>
        <Button
          type="button"
          disabled={disabled() || !entry() || entry()?.readonly || !name().trim()}
          onClick={() => void action("rename", { name: name() })}
        >
          {label("rename", "Rename")}
        </Button>
        <Button
          type="button"
          disabled={disabled() || !entry() || entry()?.readonly}
          onClick={() => setConfirm("replace")}
        >
          {label("replace", "Replace with current profile")}
        </Button>
        <Button
          type="button"
          disabled={disabled() || !entry() || entry()?.readonly}
          onClick={() => setConfirm("delete")}
        >
          {label("delete", "Delete")}
        </Button>
      </div>
      <Show when={confirm()}>
        {(kind) => (
          <div
            class="preset-library-actions"
            role="group"
            aria-label={label("confirm", "Confirm modification")}
          >
            <span>
              {kind() === "delete"
                ? label("delete", "Delete")
                : label("replace", "Replace with current profile")}{" "}
              — {entry()?.name}
            </span>
            <Button
              type="button"
              disabled={disabled()}
              onClick={() => {
                if (kind() === "replace") void current("replace");
                else void action("delete");
              }}
            >
              {label("confirm", "Confirm")}
            </Button>
            <Button type="button" disabled={disabled()} onClick={() => setConfirm(null)}>
              {label("cancel", "Cancel")}
            </Button>
          </div>
        )}
      </Show>
      <div class="preset-library-actions">
        <label>
          {label("import", "Import preset JSON")}{" "}
          <input
            type="file"
            accept=".json,application/json"
            disabled={disabled() || !loaded()}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              if (file.size > 4 * 1024 * 1024 + 16384) {
                setError(label("tooLarge", "Preset document is too large."));
                return;
              }
              void run(async () => ({
                action: "import",
                revision: snapshot().revision,
                document: JSON.parse(await file.text()) as unknown,
              }));
            }}
          />
        </label>
        <Button
          type="button"
          disabled={disabled() || !entry()}
          onClick={() => void run(async () => ({ action: "export", id: selected() }))}
        >
          {label("export", "Export preset")}
        </Button>
      </div>
      <Show when={exported()}>
        <textarea
          aria-label={label("document", "Exported preset JSON")}
          readOnly
          value={exported()}
        />
        <a href={download()} download="aede-preset.json">
          {label("download", "Download JSON")}
        </a>
      </Show>
      <p role="alert">{error()}</p>
    </details>
  );
}
