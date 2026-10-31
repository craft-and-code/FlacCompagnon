import { createSignal, onCleanup } from "solid-js";
/** Local input ownership only. The SDK parses and validates every correction. */
export function createAutoEqInput(maxBytes: () => number, label: (text: string) => string) {
  const [text, writeText] = createSignal(""),
    [metadata, setMetadata] = createSignal<Record<string, string>>({}),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  let epoch = 0;
  let automaticName: string | undefined;
  const setText = (value: string) => {
    setError("");
    writeText(value);
  };
  onCleanup(() => {
    epoch++;
  });
  const file = async (file: Pick<File, "name" | "size" | "arrayBuffer">) => {
    const owner = ++epoch;
    setBusy(true);
    setError("");
    try {
      if (file.size > maxBytes()) throw Error(label("AutoEq text exceeds the supported size."));
      const value = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (owner !== epoch) return;
      setText(value);
      setMetadata((old) => ({
        ...old,
        name: !old.name || old.name === automaticName ? file.name : old.name,
      }));
      automaticName = file.name;
    } catch (failure) {
      if (owner === epoch) setError(String(failure));
    } finally {
      if (owner === epoch) setBusy(false);
    }
  };
  return {
    text,
    setText,
    metadata,
    setMetadata,
    busy,
    error,
    file,
    ready: () => !busy() && !error() && Boolean(text().trim()),
  };
}
