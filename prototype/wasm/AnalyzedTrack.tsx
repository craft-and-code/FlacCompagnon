import { createEffect, createMemo, createSignal, type JSX, on, onCleanup, Show } from "solid-js";
import { PendingResults } from "./PendingResults";
import { parentDir } from "../../src/format";
import { BadgedTrackTitle } from "../../src/inspection/TrackBadges";
import { AudioPanel, type Session } from "../../src/inspection/AudioPanel";
import { useLanguage } from "../../src/inspection/translation";
import type { FindingRequest } from "../../src/inspection/Inspector";
import type { RenderReport } from "../../src/inspection/ReportDetails";
import { audioSession } from "../../site/reader/audioSession";
import { decode, matches } from "../../site/reader/files";
import { ReaderResults } from "../../site/reader/ReaderResults";
import type { Completed } from "./useBatch";

export type SavedViews = WeakMap<File, Pick<Session, "current" | "versions">>;

/** Mounted by file identity. Release playback and decoded PCM on navigation,
 * retaining only edits and explicitly saved PNGs for the lifetime of the batch. */
export function AnalyzedTrack(props: {
  file: File;
  item?: Completed;
  progress?: JSX.Element;
  waitForProbe?: boolean;
  findingRequest?: FindingRequest;
  views: SavedViews;
  render: RenderReport;
}) {
  const t = useLanguage();
  const [session, setSession] = createSignal<ReturnType<typeof audioSession>>();
  const [error, setError] = createSignal("");
  const report = () => props.item?.report;
  const folder = () => props.item && parentDir(props.item.path);
  const signalError = createMemo(() => {
    const source = session()?.source;
    const track = report();
    return source && track && !matches(track, source)
      ? t("The audio no longer matches the report.", "L’audio ne correspond plus au rapport.")
      : error();
  });
  const metadata = { file_name: props.file.name, format: "FLAC", analyses_run: [] };
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    const active = session();
    if (active) props.views.set(props.file, { current: active.current, versions: active.versions });
  });
  async function load() {
    try {
      const source = await decode(props.file, t);
      if (!disposed) setSession({ ...audioSession(source), ...props.views.get(props.file) });
    } catch (reason) {
      if (!disposed) setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  // Show labels immediately, but wait for the worker to validate the FLAC
  // header before allocating a second, decoded copy in the browser.
  createEffect(
    on(
      () => !props.waitForProbe,
      (ready) => {
        if (ready) void load();
      },
    ),
  );
  return (
    <>
      <div class="inspect-line">
        <div class="reader-name">
          <BadgedTrackTitle file={report() ?? metadata} />
          <Show when={folder()}>{(path) => <small>{path()}</small>}</Show>
        </div>
      </div>
      <Show
        when={props.item}
        keyed
        fallback={<PendingResults metadata={metadata} progress={props.progress} />}
      >
        {({ report, timing }) => (
          <ReaderResults
            track={report}
            render={props.render}
            status={
              <small class="batch-timing">
                {t("Analysis", "Analyse")} · {(timing.elapsedMs / 1000).toFixed(2)} s ·{" "}
                {(timing.wasmBytes / 1048576).toFixed(1)} {t("MiB", "Mio")} Wasm
              </small>
            }
          />
        )}
      </Show>
      <Show
        when={!signalError()}
        fallback={
          <p role="alert">
            {t("Signal unavailable", "Signal indisponible")} — {signalError()}
          </p>
        }
      >
        <Show
          when={session()}
          keyed
          fallback={<p role="status">{t("Preparing the signal…", "Préparation du signal…")}</p>}
        >
          {(current) => (
            <AudioPanel
              findingRequest={props.findingRequest}
              session={current}
              track={report()}
              analysisPending={!report()}
            />
          )}
        </Show>
      </Show>
    </>
  );
}
