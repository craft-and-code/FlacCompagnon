import { createEffect, createSignal, on, onCleanup } from "solid-js";
import { Button } from "./Button";
import "./ProfileEditor.css";
export interface ProfileEditorProps {
  /** Retire draft work when its profile changes while keeping the disclosure in place. */
  scope?: unknown;
  value?: string | null;
  disabled?: boolean;
  labels?: Partial<Record<"title" | "load" | "apply" | "clear" | "import" | "tooLarge", string>>;
  read: () => Promise<string>;
  validate: (text: string) => Promise<string>;
  commit: (text: string) => void | Promise<void>;
  clear?: () => void;
}
/** Opaque portable documents: the backend owns every DSP field and validation rule. */
export function ProfileEditor(props: ProfileEditorProps) {
  const [text, setText] = createSignal(props.value ?? ""),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  let epoch = 0;
  onCleanup(() => {
    epoch++;
  });
  createEffect(
    on(
      [() => props.scope, () => props.value],
      ([, value]) => {
        epoch++;
        setBusy(false);
        setText(value ?? "");
        setError("");
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => props.disabled,
      () => {
        epoch++;
        setBusy(false);
      },
      { defer: true },
    ),
  );
  const label = (key: keyof NonNullable<ProfileEditorProps["labels"]>, fallback: string) =>
    props.labels?.[key] ?? fallback;
  const run = async (operation: () => Promise<string>, apply: boolean) => {
    const owner = ++epoch,
      scope = props.scope;
    setBusy(true);
    setError("");
    try {
      const value = await operation();
      if (owner !== epoch || scope !== props.scope || props.disabled) return;
      if (apply) await props.commit(value);
      if (owner === epoch) setText(value);
    } catch (failure) {
      if (owner === epoch) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (owner === epoch) setBusy(false);
    }
  };
  const imported = async (file: File) => {
    if (file.size > 4 * 1024 * 1024) {
      setError(label("tooLarge", "Profile exceeds 4 MiB."));
      return;
    }
    await run(() => file.text(), false);
  };
  return (
    <details class="profile-editor">
      <summary>{label("title", "Aède DSP profile")}</summary>
      <textarea
        aria-label={label("title", "Aède DSP profile")}
        value={text()}
        disabled={props.disabled || busy()}
        onInput={(event) => setText(event.currentTarget.value)}
        spellcheck={false}
      />
      <div class="profile-editor-actions">
        <Button
          type="button"
          disabled={props.disabled || busy()}
          onClick={() => void run(props.read, false)}
        >
          {label("load", "Read profile")}
        </Button>
        <label>
          {label("import", "Import JSON")}
          <input
            type="file"
            accept=".json,application/json"
            disabled={props.disabled || busy()}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void imported(file);
              event.currentTarget.value = "";
            }}
          />
        </label>
        <Button
          type="button"
          disabled={props.disabled || busy() || !text().trim()}
          onClick={() => void run(() => props.validate(text()), true)}
        >
          {label("apply", "Apply to next starts")}
        </Button>
        {props.clear && (
          <Button
            type="button"
            disabled={props.disabled || busy()}
            onClick={() => {
              epoch++;
              props.clear?.();
              setText("");
              setError("");
            }}
          >
            {label("clear", "Disable profile")}
          </Button>
        )}
      </div>
      <p role="alert">{error()}</p>
    </details>
  );
}
