import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
type Label =
  | "title"
  | "refresh"
  | "choose"
  | "apply"
  | "name"
  | "save"
  | "copy"
  | "rename"
  | "replace"
  | "delete"
  | "confirm"
  | "cancel"
  | "import"
  | "export"
  | "download"
  | "document"
  | "tooLarge";
interface Entry {
  id: string;
  name: string;
  readonly: boolean;
  source?: string | null;
}
interface Snapshot {
  revision: number;
  presets: Entry[];
  id?: string;
  profile?: unknown;
  document?: unknown;
}
export interface PresetLibraryProps {
  disabled?: boolean;
  /** Identity-stable host context, rechecked at native boundaries as well as rendering updates. */
  value?: unknown;
  labels?: Partial<Record<Label, string>>;
  call: (request: string) => Promise<string>;
  read: () => Promise<string>;
  commit: (profile: string) => Promise<void> | void;
}

/** Retires stale native replies before they can apply a profile or replace the current library view. */
export function createPresetLibrary(props: PresetLibraryProps) {
  const [snapshot, setSnapshot] = createSignal<Snapshot>({ revision: 0, presets: [] });
  const [loaded, setLoaded] = createSignal(false),
    [selected, setSelected] = createSignal("");
  const [name, setName] = createSignal(""),
    [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal(""),
    [exported, setExported] = createSignal("");
  const [download, setDownload] = createSignal("");
  const [confirm, setConfirm] = createSignal<"delete" | "replace" | null>(null);
  let epoch = 0;
  const label = (key: Label, fallback: string) => props.labels?.[key] ?? fallback;
  const entry = () => snapshot().presets.find((row) => row.id === selected());
  const disabled = () => !!props.disabled || busy();
  const retire = () => {
    epoch++;
    setBusy(false);
    setConfirm(null);
  };
  onCleanup(() => {
    retire();
    if (download()) URL.revokeObjectURL(download());
  });
  const contextDisabled = createMemo(() => Boolean(props.disabled)),
    contextValue = createMemo(() => props.value);
  createEffect(on([contextDisabled, contextValue], retire, { defer: true }));
  const run = async (operation: () => Promise<Record<string, unknown>>, apply = false) => {
    if (disabled()) return;
    const owner = ++epoch,
      context = props.value;
    const current = () => owner === epoch && !props.disabled && Object.is(context, props.value);
    setBusy(true);
    setError("");
    setConfirm(null);
    try {
      const request = await operation();
      if (!current()) return;
      const reply = JSON.parse(await props.call(JSON.stringify(request))) as Snapshot & {
        version: number;
      };
      if (!current()) return;
      if (
        reply.version !== 1 ||
        !Number.isSafeInteger(reply.revision) ||
        !Array.isArray(reply.presets)
      )
        throw Error("Invalid preset library response.");
      setSnapshot(reply);
      setLoaded(true);
      if (reply.id && reply.presets.some((row) => row.id === reply.id)) setSelected(reply.id);
      else if (!reply.presets.some((row) => row.id === selected())) setSelected("");
      if (reply.document !== undefined) {
        const text = JSON.stringify(reply.document, null, 2);
        if (download()) URL.revokeObjectURL(download());
        setExported(text);
        setDownload(URL.createObjectURL(new Blob([text], { type: "application/json" })));
      }
      if (apply) {
        if (reply.profile === undefined) throw Error("Missing preset profile.");
        await props.commit(JSON.stringify(reply.profile));
      }
    } catch (failure) {
      if (current()) setError(String(failure));
    } finally {
      if (owner === epoch) setBusy(false);
    }
  };
  const action = (action: string, extra: Record<string, unknown> = {}) =>
    run(async () => ({ action, revision: snapshot().revision, id: selected(), ...extra }));
  const current = (action: "save" | "replace") =>
    run(async () => ({
      action,
      revision: snapshot().revision,
      ...(action === "replace" ? { id: selected() } : { name: name() }),
      profile: JSON.parse(await props.read()) as unknown,
    }));
  const refresh = () => run(async () => ({ action: "list" }));

  return {
    snapshot,
    selected,
    setSelected,
    name,
    setName,
    busy,
    error,
    setError,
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
  };
}
