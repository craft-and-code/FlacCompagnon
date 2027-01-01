import { batch, createMemo, createSignal, onCleanup } from "solid-js";
import type { FileAnalysis } from "../../src/types";
import type { Translator } from "../../src/inspection/model";
import { orderedInputs, type Input } from "./inputs";
import type { ListedFile } from "../../src/components/tableSort";

type Stage = "probing" | "decoding" | "transcoding_search";
type Result = { report: FileAnalysis; timing: { elapsedMs: number; wasmBytes: number } };
type Reply = Result | { error: string };
export type Completed = Input & Result;
type Progress = { index: number; total: number; path: string; stage?: Stage; file?: File };

function analyze(file: File, full: boolean, signal: AbortSignal, stage: (value: Stage) => void) {
  const worker = new Worker(new URL("./analysis-worker.js", import.meta.url), { type: "module" });
  let active = true;
  let started = false;
  let abort: () => void;
  return new Promise<Reply>((resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    // A missing worker script affects the whole queue. A crash during decoding
    // belongs to this track only, since the next file gets its own worker.
    worker.onerror = (event) => {
      event.preventDefault?.();
      if (started) resolve({ error: "The WebAssembly worker stopped during analysis." });
      else reject(Error("Cannot run the WebAssembly worker."));
    };
    worker.onmessageerror = () => resolve({ error: "Cannot read the analysis result." });
    worker.onmessage = ({ data }: MessageEvent<Reply | { stage: Stage }>) => {
      if (!active || signal.aborted) return;
      if ("stage" in data) {
        started = true;
        stage(data.stage);
      } else resolve(data);
    };
    try {
      worker.postMessage({ file, full });
    } catch (error) {
      resolve({ error: String(error) });
    }
  }).finally(() => {
    active = false;
    signal.removeEventListener("abort", abort);
    worker.terminate();
  });
}

/** Release each Wasm heap before starting another file. Only completed results
 * are selectable, so a failed track cannot replace the signal being inspected. */
export function useBatch(t: Translator) {
  const [results, setResults] = createSignal<Completed[]>([]);
  const [errors, setErrors] = createSignal<string[]>([]);
  const [progress, setProgress] = createSignal<Progress>();
  const [rows, setRows] = createSignal<ListedFile[]>([]);
  const isBatch = createMemo(() => rows().length > 0);
  const current = createMemo(() => (isBatch() ? undefined : results()[0]));
  // Preview the first decodable file while AAC/MP3 runs. Keep its File identity
  // when the report arrives so an active selection or playback is not reset.
  const selectedFile = createMemo(() =>
    isBatch() ? undefined : (current()?.file ?? progress()?.file),
  );
  const [cancelled, setCancelled] = createSignal(false);
  let controller: AbortController | undefined;
  onCleanup(() => controller?.abort());

  function stop() {
    controller?.abort();
    controller = undefined;
    setProgress(undefined);
    setCancelled(true);
  }
  function clear() {
    batch(() => {
      stop();
      setCancelled(false);
      setRows([]);
      setResults([]);
      setErrors([]);
    });
  }
  async function start(
    read: (signal: AbortSignal) => Input[] | Promise<Input[]>,
    full: boolean,
    fromFolder = false,
  ) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    batch(() => {
      setErrors([]);
      setCancelled(false);
      setProgress({ index: 0, total: 0, path: "" });
    });
    try {
      const selection = await read(signal);
      if (signal.aborted) return;
      if (!selection.length) throw Error(t("No FLAC files found.", "Aucun fichier FLAC trouvé."));
      const inputs = orderedInputs(selection);
      // Keep finished reports until the replacement selection is usable.
      batch(() => {
        setResults([]);
        setRows([]);
      });
      if (fromFolder || inputs.length > 1 || inputs[0].path.includes("/")) {
        setRows(
          inputs.map(({ path, file }) => ({
            path,
            file_name: file.name,
            format: "FLAC",
            unmeasured: true,
            error: null,
          })),
        );
      }
      for (const [index, input] of inputs.entries()) {
        const item = { index, total: inputs.length, ...input };
        setProgress(item);
        const reply = await analyze(input.file, full, signal, (stage) =>
          setProgress({ ...item, stage }),
        );
        if (signal.aborted) return;
        batch(() => {
          const { path, file } = input;
          const error = "error" in reply ? reply.error : reply.report.error;
          if (!error && "report" in reply) setResults((list) => [...list, { ...input, ...reply }]);
          if (!isBatch()) {
            if (error) setErrors([path + " — " + error]);
            return;
          }
          setRows((previous) => {
            const next = previous.slice();
            next[index] =
              "error" in reply
                ? { ...previous[index], error: reply.error }
                : { ...reply.report, path, modified_unix: Math.floor(file.lastModified / 1000) };
            return next;
          });
        });
      }
    } catch (error) {
      if (!signal.aborted)
        setErrors((list) => [...list, error instanceof Error ? error.message : String(error)]);
    } finally {
      if (!signal.aborted) {
        controller = undefined;
        setProgress(undefined);
      }
    }
  }
  return {
    start,
    stop,
    clear,
    progress,
    cancelled,
    results,
    errors,
    current,
    selectedFile,
    rows,
    isBatch,
  };
}
