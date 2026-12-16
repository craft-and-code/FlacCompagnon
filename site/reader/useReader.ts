import { batch, createMemo, createSignal, onCleanup } from "solid-js";
import type { Track } from "../../src/inspection/evidence";
import type { Translator } from "../../src/inspection/model";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import type { Session as PanelSession } from "../../src/inspection/AudioPanel";
import { useSignal } from "../../src/inspection/useSignal";
import { useListen } from "../../src/inspection/useListen";
import type { LocalAudio } from "./files";
type Session = PanelSession & { source: LocalAudio };
import { audioFiles, decode, matches, pickDirectory, type Directory } from "./files";
import { existing, storeVersion } from "./versions";
export interface Host {
  french: boolean;
  parse: (text: string) => { source_data: Track }[];
  render: RenderReport;
  reportImport: (callbacks: {
    show: (text: string, current: () => boolean) => void;
    clear: () => void;
    state: (state: { error?: string; busy: boolean; name?: string }) => void;
  }) => { open: (files: File[]) => Promise<void>; reset: () => void; cancel: () => void };
  translate: (message: string) => string;
}

export function useReader(host: Host, t: Translator) {
  const [tracks, setTracks] = createSignal<Track[]>([]),
    [index, setIndex] = createSignal(0);
  const [report, setReport] = createSignal(""),
    [busy, setBusy] = createSignal(false);
  const [session, setSession] = createSignal<Session>();
  const [directory, setDirectory] = createSignal<Directory>(),
    [files, setFiles] = createSignal<string[]>([]);
  const [chosen, select] = createSignal("");
  const [error, setError] = createSignal(""),
    [reading, loading] = createSignal(false);
  const [advanced, setAdvanced] = createSignal(false);
  const track = () => tracks()[index()];
  const audio = createMemo(() => {
    const current = session();
    return current && (!track() || matches(track(), current.source)) ? current : undefined;
  });
  const loaded = () => !!track() || !!audio();
  let generation = 0;
  const importer = host.reportImport({
    show: (text, current) => {
      const rows = host.parse(text).map((row) => row.source_data);
      if (!current()) return;
      const source = session()?.source;
      const i = source ? rows.findIndex((row) => matches(row, source)) : -1;
      batch(() => {
        setTracks(rows);
        setIndex(Math.max(0, i));
        setAdvanced(i >= 0);
      });
      const selected = rows[Math.max(0, i)].file_name;
      if (files().includes(selected)) select(selected);
    },
    clear: () => {
      setTracks([]);
      setIndex(0);
      setReport("");
    },
    state: (state) => {
      setBusy(state.busy);
      setError(state.error ? host.translate(state.error) : "");
      if (state.name !== undefined) setReport(state.name);
    },
  });
  function clear() {
    generation++;
    loading(false);
    setSession(undefined);
    setFiles([]);
    setDirectory(undefined);
    importer.reset();
    setAdvanced(false);
    select("");
  }
  onCleanup(() => {
    generation++;
    importer.reset();
  });
  async function local(action: (id: number) => Promise<void>) {
    importer.cancel();
    const id = ++generation;
    loading(true);
    setError("");
    try {
      await action(id);
    } catch (e) {
      if (id === generation && !(e instanceof DOMException && e.name === "AbortError"))
        setError(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : t(
                "Cannot open this file or folder.",
                "Impossible d’ouvrir ce fichier ou ce dossier.",
              ),
        );
    } finally {
      if (id === generation) loading(false);
    }
  }
  async function inspect(file: File, dir?: Directory) {
    await local(async (id) => {
      const source = await decode(file, t);
      if (id !== generation) return;
      const i = tracks().findIndex((f) => matches(f, source));
      if (tracks().length && i < 0)
        throw Error(
          t(
            "No matching name, size and CRC32. Clear the report to inspect audio alone.",
            "Nom, taille ou CRC32 incompatibles avec le rapport. Effacez le rapport pour examiner l’audio seul.",
          ),
        );
      const versions = dir ? await existing(dir, source) : [];
      if (id !== generation) return;
      batch(() => {
        setIndex(Math.max(0, i));
        setSession({
          source,
          versions,
          persistent: !!dir,
          store: (...args) => storeVersion(dir, ...args),
          driver: {
            signal: (options, span) => useSignal(source.buffer, options, span),
            listen: (channel, error, initial) => useListen(source.buffer, channel, error, initial),
          },
        });
        setAdvanced(true);
      });
    });
  }
  function open(list: File[]) {
    if (!list.length) return;
    if (list.length === 1 && /\.(flac|wav)$/i.test(list[0].name)) void inspect(list[0]);
    else {
      generation++;
      loading(false);
      void importer.open(list);
    }
  }
  function folder() {
    void local(async (id) => {
      const dir = await pickDirectory!({ mode: "readwrite" });
      const names = await audioFiles(dir);
      if (!names.length)
        throw Error(
          t("No FLAC or WAV files in this folder.", "Aucun FLAC ou WAV dans ce dossier."),
        );
      if (id !== generation) return;
      setDirectory(dir);
      setFiles(names);
      select(names.includes(track()?.file_name) ? track().file_name : names[0]);
    });
  }
  function inspectChosen() {
    void local(async (id) => {
      const dir = directory()!;
      const file = await (await dir.getFileHandle(chosen())).getFile();
      if (id === generation) await inspect(file, dir);
    });
  }
  function switchTrack(i: number) {
    generation++;
    loading(false);
    setIndex(i);
    setError("");
    if (files().includes(tracks()[i].file_name)) select(tracks()[i].file_name);
  }
  const numbers = createMemo(() => tracks().map((_, i) => i));

  return {
    track,
    tracks,
    index,
    report,
    busy,
    audio,
    directory,
    files,
    chosen,
    select,
    error,
    reading,
    advanced,
    setAdvanced,
    loaded,
    clear,
    folder,
    inspectChosen,
    open,
    numbers,
    switchTrack,
  };
}
