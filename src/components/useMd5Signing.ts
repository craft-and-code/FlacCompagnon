import { createSignal, type Accessor } from "solid-js";
// Tools → Add Missing MD5 Signatures…: find the listed FLAC files whose
// encoder left the STREAMINFO MD5 empty, ask once, sign them, then analyze
// them again so every column reflects the file as it now is on disk.
import { addFlacMd5 } from "../api";
import type { FileAnalysis, FolderReport, SignBatch } from "../types";

interface Options {
  busy: Accessor<boolean>;
  report: Accessor<FolderReport | null>;
  start: () => void;
  finish: () => Promise<void>;
  onProgressLabel: (label: string) => void;
  onToast: (message: string, kind?: "info" | "error") => void;
  reanalyze: (paths: string[]) => Promise<void>;
}

/** Listed FLAC files with no MD5 signature, among `selected` when any are. */
export function unsignedFlacPaths(files: FileAnalysis[], selected: string[]): string[] {
  const chosen = new Set(selected);
  return files
    .filter((file) => chosen.size === 0 || chosen.has(file.path))
    .filter((file) => file.flac_md5?.state === "NoSignature")
    .map((file) => file.path);
}

export function signResultMessage(result: SignBatch): { text: string; error: boolean } {
  const signed = result.signed.length;
  const parts = [
    result.cancelled ? "Cancelled." : "",
    signed ? `Added an MD5 signature to ${signed} ${signed === 1 ? "file" : "files"}.` : "",
    result.already_signed ? `${result.already_signed} already had one.` : "",
    result.errors.length ? `${result.errors.length} not signed: ${result.errors[0]}` : "",
  ].filter(Boolean);
  return { text: parts.join(" ") || "Nothing to sign.", error: result.errors.length > 0 };
}

export function useMd5Signing(options: Options) {
  const [pending, setPending] = createSignal<string[]>([]);
  const open = (selected: string[]) => {
    if (options.busy()) return;
    const paths = unsignedFlacPaths(options.report()?.files ?? [], selected);
    if (paths.length === 0) {
      options.onToast(
        selected.length
          ? "None of the selected tracks is a FLAC file without an MD5 signature."
          : "No listed FLAC file lacks an MD5 signature.",
      );
      return;
    }
    setPending(paths);
  };
  const cancel = () => setPending([]);
  const confirm = async () => {
    const paths = pending();
    cancel();
    if (paths.length === 0 || options.busy()) return;
    options.start();
    let result: SignBatch | null = null;
    try {
      result = await addFlacMd5(paths, ({ position, total, file }) =>
        options.onProgressLabel(`Adding MD5 signatures ${position}/${total} — ${file}`),
      );
    } catch (error) {
      options.onToast(String(error), "error");
    } finally {
      await options.finish();
    }
    if (!result) return;
    const message = signResultMessage(result);
    options.onToast(message.text, message.error ? "error" : "info");
    if (result.signed.length) await options.reanalyze(result.signed);
  };
  return {
    open,
    cancel,
    confirm,
    get count() {
      return pending().length;
    },
  };
}
