import { Button } from "@phemios/ui";
import { Download, Layers, ImagePlus } from "lucide-solid";
import { createEffect, createMemo, createSignal, For, Show, on, onCleanup } from "solid-js";
import { Inspector, type FindingRequest } from "./Inspector";
import { defaults, initialView, type AudioSource, type Snapshot, type ViewDraft } from "./model";
import { useViewPalette } from "./viewPalette";
import type { Track } from "./evidence";
import { useLanguage } from "./translation";
import { capture, type Capture } from "./capture";
import { embed, readVersion, versionName, type Version } from "./versions";
import type { Driver } from "./driver";
import { SavedView } from "./SavedView";
import "./AudioPanel.css";

export type Session = {
  source: AudioSource;
  driver: Driver;
  persistent: boolean;
  native?: boolean;
  store: (versions: Version[], stem: string, image: Blob, view: Snapshot) => Promise<Version>;
  versions: Version[];
  current?: ViewDraft;
  /** Transform length of the first view; set when a Fast preview is ready for it. */
  fft?: Snapshot["options"]["fft"];
};

export function AudioPanel(props: {
  session: Session;
  track?: Track;
  analysisPending?: boolean;
  findingRequest?: FindingRequest;
}) {
  const t = useLanguage(),
    session = props.session,
    audio = session.source;
  const [versions, setVersions] = createSignal(session.versions);
  const cached = session.native || session.current || props.findingRequest ? undefined : versions()[0];
  const withPalette = useViewPalette();
  const defaultFft = session.fft ?? defaults.fft;
  const [draft, setDraft] = createSignal<ViewDraft>(
    session.current ?? {
      view: cached?.view ?? initialView(audio.buffer, session.fft),
      palettePinned: !!cached?.view,
      fftPinned: !!cached?.view,
    },
  );
  const view = createMemo(() => {
    const current = draft();
    const { view } = current;
    const withFft = current.fftPinned || view.options.fft === defaultFft
      ? view
      : { ...view, options: { ...view.options, fft: defaultFft } };
    return current.palettePinned ? withFft : withPalette(withFft);
  });
  const [saving, setSaving] = createSignal(false),
    [message, status] = createSignal("");
  const [preview, setPreview] = createSignal<Version | undefined>(cached);
  const [expanded, expand] = createSignal(!!cached);
  const urls = new Map<Blob, string>();
  function url(image: Blob) {
    if (!urls.has(image)) urls.set(image, URL.createObjectURL(image));
    return urls.get(image)!;
  }
  onCleanup(() => {
    for (const key of urls.values()) URL.revokeObjectURL(key);
  });
  function change(next: Snapshot, restored = false) {
    const previous = draft();
    const effective = view();
    const palettePinned =
      restored || previous.palettePinned || next.options.palette !== effective.options.palette;
    const fftPinned = restored || previous.fftPinned || next.options.fft !== effective.options.fft;
    const updated = { view: next, palettePinned, fftPinned };
    setDraft(updated);
    session.current = updated;
  }
  async function save(image: Capture) {
    const snapshot = view();
    setSaving(true);
    status("");
    try {
      const data = await embed(await capture(image, audio.name, snapshot), audio.digest, snapshot);
      const stem = versionName(audio.name, snapshot, image.finding);
      const version = await session.store(versions(), stem, data, snapshot);
      session.versions = [version, ...versions()];
      setVersions(session.versions);
      if (!session.native) expand(true);
      status(
        session.persistent
          ? t("Saved in spectrograms/", "Enregistré dans spectrograms/")
          : t(
              "Session copy. Download the PNG to keep it.",
              "Version de session. Téléchargez le PNG pour la conserver.",
            ),
      );
    } catch (error) {
      status(session.native && typeof error === "string" ? error : t(
        "Could not save this view. Check folder access and note length.",
        "Enregistrement impossible. Vérifiez l’accès au dossier et la longueur des notes.",
      ));
    } finally {
      setSaving(false);
    }
  }
  let imageInput!: HTMLInputElement;
  async function importView(file: File) {
    try {
      const version = await readVersion(file, audio);
      if (!version) {
        status(t("This PNG does not match the track.", "Ce PNG ne correspond pas à la piste."));
        return;
      }
      status("");
      if (!versions().some((v) => v.name === version.name)) {
        session.versions = [version, ...versions()];
        setVersions(session.versions);
      }
      setPreview(version);
    } catch {
      status(t("Cannot read this image.", "Image illisible."));
    }
  }
  const [revision, setRevision] = createSignal(1);
  function resume(version?: Version) {
    if (version?.view) {
      // A restored span must never inherit the old transport or an unfinished annotation.
      if (!preview()) setRevision((value) => value + 1);
      change(version.view, true);
    }
    setPreview(undefined);
    expand(false);
    status("");
  }
  let panel!: HTMLElement;
  createEffect(on(() => props.findingRequest, (request) => {
    if (!request) return;
    if (preview()) resume();
    // A direct link to a finding opens the graph below the measurements.
    panel.scrollIntoView?.({ block: "start" });
  }));
  return (
    <section class="reader-audio" ref={panel}>
      <div class="inspect-line">
        <small>
          {audio.bits ? audio.bits + " bits · " : ""} {audio.buffer.sampleRate / 1000} kHz ·{" "}
          {audio.buffer.numberOfChannels === 1
            ? "Mono"
            : audio.buffer.numberOfChannels === 2
              ? t("Stereo", "Stéréo")
              : audio.buffer.numberOfChannels + " ch"}{" "}
          ·{" "}
          {!props.track
            ? props.analysisPending
              ? t("Analyzing…", "Analyse en cours…")
              : t("Audio only", "Audio seul")
            : props.track.file_crc32
              ? t("Matched CRC32", "CRC32 vérifié")
              : t("Report", "Rapport")}
        </small>
        <Show when={!session.native}>
          <Button
            icon={<Layers />}
            aria-expanded={expanded()}
            onClick={() => {
              if (expanded()) resume();
              else expand(true);
            }}
          >
            Versions ({versions().length})
          </Button>
        </Show>
      </div>
      <p role="status">{message()}</p>
      <Show when={!session.native && expanded()}>
        <div class="inspect-actions">
          <input
            ref={imageInput}
            type="file"
            accept=".png,image/png"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importView(file);
            }}
          />
          <Button icon={<ImagePlus />} onClick={() => imageInput.click()}>
            {t("Open a PNG", "Ouvrir un PNG")}
          </Button>
        </div>
        <div class="reader-versions">
          <For
            each={versions()}
            fallback={<span>{t("No saved views yet.", "Aucune vue enregistrée.")}</span>}
          >
            {(version) => (
              <div class="reader-version">
                <Button onClick={() => setPreview(version)}>{version.name}</Button>
                <Show when={version.view}>
                  <Button onClick={() => resume(version)}>{t("Resume", "Reprendre")}</Button>
                </Show>
                <a href={url(version.image)} download={version.name}>
                  <Download size={16} /> PNG
                </a>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show
        when={preview()}
        keyed
        fallback={
          <Show when={revision()} keyed>
            {(_revision) => (
              <Inspector
                audio={audio}
                driver={session.driver}
                track={props.track}
                analysisPending={props.analysisPending}
                findingRequest={props.findingRequest}
                view={view()}
                change={change}
                saving={saving()}
                save={save}
              />
            )}
          </Show>
        }
      >
        {(version) => (
          <SavedView
            version={version}
            inspect={() => resume(version)}
            onError={() => {
              resume();
              status(t("Cannot display this image.", "Impossible d’afficher cette image."));
            }}
          />
        )}
      </Show>
    </section>
  );
}
