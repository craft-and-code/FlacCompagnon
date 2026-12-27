import "@phemios/ui/tokens.css";
import { render } from "solid-js/web";
import { createMemo, createSignal, Show } from "solid-js";
import { Button, IconButton } from "@phemios/ui";
import { AudioLines, FileJson, FolderOpen, Upload, X } from "lucide-solid";
import { Language } from "../../src/inspection/translation";
import { DIGITAL_SILENCE, measuredClipping } from "../../src/format";
import { albumLoudnessByPath } from "../../src/albumEvidence";
import type { Translator } from "../../src/inspection/model";
import { useReader, type Host } from "./useReader";
import { SelectField } from "../../src/inspection/SelectField";
import { AudioPanel } from "../../src/inspection/AudioPanel";
import { AnalysisResults } from "../../src/inspection/AnalysisResults";
import { ReportDetails } from "../../src/inspection/ReportDetails";
import { BadgedTrackTitle } from "../../src/inspection/TrackBadges";
import { pickDirectory } from "./files";
import { ReportIntegrity } from "./ReportIntegrity";
import "../../src/shared.css";
import "../../src/inspection/inspection.css";
import "../../src/fieldFocus.css";
import "./inspection.css";

export function mountReader(element: HTMLElement, host: Host) {
  const t: Translator = (en, fr) => (host.french ? fr : en);
  return render(
    () => (
      <Language.Provider value={t}>
        <Reader host={host} t={t} />
      </Language.Provider>
    ),
    element,
  );
}
function Reader(props: { host: Host; t: Translator }) {
  const { host, t } = props;
  let input!: HTMLInputElement;
  const {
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
  } = useReader(host, t);
  const albumLevels = createMemo(() => albumLoudnessByPath(tracks()));
  const [dragging, drag] = createSignal(false);
  let depth = 0;
  function chooseFile(accept: string) {
    input.accept = accept;
    input.click();
  }
  return (
    <div
      class="reader inspection"
      data-loaded={loaded()}
      data-dragging={dragging()}
      onDragEnter={(e) => {
        e.preventDefault();
        depth++;
        drag(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        if (--depth <= 0) {
          depth = 0;
          drag(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        drag(false);
        depth = 0;
        open(Array.from(e.dataTransfer?.files ?? []));
      }}
    >
      <input
        type="file"
        ref={input}
        hidden
        aria-label={t("Local file", "Fichier local")}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          open(files);
        }}
      />
      <Show when={!loaded()}>
        <button class="report-drop" type="button" onClick={() => chooseFile(".json,.flac,.wav")}>
          <Upload size={30} />
          <strong>
            {t("Drop a report or audio file here", "Déposez un rapport ou un fichier audio ici")}
          </strong>
          <span>
            {t("or click to browse", "ou cliquez pour parcourir")} · JSON (16 {t("MiB", "Mio")}) ·
            FLAC · WAV
          </span>
        </button>
      </Show>
      <div class="inspect-line">
        <div class="inspect-actions">
          <Button icon={<FileJson />} onClick={() => chooseFile(".json")}>
            {t("Open report", "Ouvrir un rapport")}
          </Button>
          <Button icon={<AudioLines />} onClick={() => chooseFile(".flac,.wav")}>
            {t("Open audio", "Ouvrir l’audio")}
          </Button>
          <Show when={pickDirectory}>
            <Button icon={<FolderOpen />} onClick={folder}>
              {t("Open folder", "Ouvrir un dossier")}
            </Button>
          </Show>
        </div>
        <Show when={loaded() || busy() || reading() || directory()}>
          <IconButton
            label={t("Clear all", "Tout effacer")}
            tone="close"
            icon={<X size={18} />}
            onClick={clear}
          />
        </Show>
      </div>
      <Show when={directory()}>
        <div class="inspect-actions reader-chooser">
          <SelectField
            inline
            label={directory()!.name}
            choices={files()}
            value={chosen()}
            onSelect={select}
          />
          <Button
            tone="primary"
            disabled={!files().includes(chosen()) || reading()}
            onClick={inspectChosen}
          >
            {t("Inspect", "Inspecter")}
          </Button>
        </div>
      </Show>
      <p role="status">{reading() || busy() ? t("Reading locally…", "Lecture locale…") : ""}</p>
      <p role="alert">{error()}</p>
      <Show when={loaded()}>
        <div class="inspect-line">
          <div class="reader-name">
            <Show when={report()}>
              <small>{report()}</small>
            </Show>
            <Show when={track()} fallback={<h2>{audio()?.source.name}</h2>}>
              {(file) => (
                <BadgedTrackTitle file={file()}>
                  <Show when={tracks().length > 1}>
                    <SelectField
                      inline
                      label={t("Track", "Piste")}
                      choices={numbers()}
                      value={index()}
                      format={(i) => i + 1 + " · " + tracks()[i].file_name}
                      onSelect={switchTrack}
                    />
                  </Show>
                </BadgedTrackTitle>
              )}
            </Show>
          </div>
          <Show when={track()}>
            <div class="inspect-actions">
              <Button aria-pressed={!advanced()} onClick={() => setAdvanced(false)}>
                Simple
              </Button>
              <Button aria-pressed={advanced()} onClick={() => setAdvanced(true)}>
                {t("Advanced", "Avancée")}
              </Button>
            </div>
          </Show>
        </div>
        <Show
          when={track()}
          keyed
          fallback={
            <div class="reader-unmatched">
              <strong>
                {t("Audio only · No analysis report", "Audio seul · Rapport d’analyse absent")}
              </strong>
              <p>
                {t(
                  "You can inspect peaks and clipping here. Open the JSON exported by FlacCompagnon to see source quality, dynamics, loudness and phase.",
                  "Vous pouvez examiner les crêtes et l’écrêtage. Ouvrez le JSON exporté par FlacCompagnon pour voir la qualité de la source, la dynamique, la sonie et la phase.",
                )}
              </p>
              <Button icon={<FileJson />} onClick={() => chooseFile(".json")}>
                {t("Link report", "Associer un rapport")}
              </Button>
            </div>
          }
        >
          {(f) => (
            <AnalysisResults track={f}>
              <ReportIntegrity track={f} />
              {/* Shared results already handle silence, which the pinned renderer labels "Not analyzed". */}
              <ReportDetails
                track={f}
                showBitrates
                albumLufs={f.path ? albumLevels().get(f.path)?.lufs ?? null : undefined}
                render={f.detections?.summary === DIGITAL_SILENCE
                  ? undefined
                  // Keep clipping availability in sync with the shared results.
                  // The shared integrity table already presents both fingerprints.
                  : (element, track) => host.render(element, {
                    ...track,
                    clipping: measuredClipping(track),
                    file_md5: undefined,
                    file_crc32: undefined,
                  })}
              />
            </AnalysisResults>
          )}
        </Show>
        <Show when={advanced()}>
          <Show
            when={audio()}
            keyed
            fallback={
              <p>
                {t(
                  "Open the matching audio file to display the signal.",
                  "Ouvrez le fichier audio correspondant pour afficher le signal.",
                )}
              </p>
            }
          >
            {(current) => <AudioPanel session={current} track={track()} />}
          </Show>
        </Show>
      </Show>
    </div>
  );
}
