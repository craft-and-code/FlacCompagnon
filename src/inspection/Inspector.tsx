import { Button } from "@phemios/ui";
import { Save } from "lucide-solid";
import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import { type Snapshot, type Options, type Tool, type Note, type AudioSource } from "./model";
import { findings, type Track, type Finding } from "./evidence";
import { clamp, seconds, windowAt, type Span } from "./geometry";
import { useLanguage } from "./translation";
import { PlotToolbar } from "./PlotToolbar";
import { Overview } from "./Overview";
import { Notes, type Draft } from "./Notes";
import { Findings } from "./Findings";
import { InspectorPlayback } from "./InspectorPlayback";
import { useSeekSlider } from "../components/useSeekSlider";
import { SignalPlot } from "./SignalPlot";
import { RawSpectrogram, useRawShortcut } from "./RawSpectrogram";
import { useSpectrogramGuides } from "./spectrogramPrefs";
import type { Driver } from "./driver";
import "./Inspector.css";
export type Capture = { plot: HTMLCanvasElement; average: HTMLCanvasElement; finding?: string };
export type FindingRequest = { finding: Finding };
export function Inspector(props: {
  audio: AudioSource;
  driver: Driver;
  track?: Track;
  findingRequest?: FindingRequest;
  view: Snapshot;
  change: (view: Snapshot) => void;
  save: (image: Capture) => void;
  saving: boolean;
}) {
  const t = useLanguage(),
    buffer = props.audio.buffer;
  const { duration, sampleRate: rate } = buffer;
  const full = { start: 0, end: duration },
    band = { low: 0, high: rate / 2 };
  let plot!: HTMLCanvasElement, average!: HTMLCanvasElement;
  const [tool, setTool] = createSignal<Tool>("zoom");
  const [draft, setDraft] = createSignal<Draft>(),
    [playError, setPlayError] = createSignal(false);
  const [zoomBeforeSelection, setZoomBeforeSelection] = createSignal<Pick<Snapshot, "span" | "band">>();
  const [selected, setSelected] = createSignal<Finding>(),
    [index, setIndex] = createSignal(0);
  const options = () => props.view.options,
    span = () => props.view.span;
  const signal = props.driver.signal(options, span);
  const player = props.driver.listen(
    () => options().channel,
    () => setPlayError(true),
    span().start,
  );
  const slider = useSeekSlider({ position: player.cursor, seek: seekInView, scope: span });
  const items = createMemo(() => findings(props.track, signal.peaks(), t));
  const active = () => selected() ?? items().find((item) => item.graph === options().graph);
  const clearableArea = () => {
    const current = draft();
    return current != null && current.index < 0 && current.note.end > current.note.start;
  };
  const clips = () => signal.peaks()?.clips ?? [];
  const channelNames = {
    mix: t("Mix", "Mix"),
    left: t("Left", "Gauche"),
    right: t("Right", "Droite"),
  };
  const width = () => span().end - span().start;
  function change(patch: Partial<Snapshot>) {
    props.change({ ...props.view, ...patch });
  }
  function update(patch: Partial<Options>) {
    const restart = patch.channel != null && player.mono && player.playing();
    change({ options: { ...options(), ...patch } });
    if (restart) void player.play(span());
  }
  function move(next: Span) {
    setZoomBeforeSelection(undefined);
    player.stop();
    player.seek(next.start);
    change({ span: next });
  }
  function zoom(factor: number) {
    const center =
      player.cursor() === span().start ? (span().start + span().end) / 2 : player.cursor();
    move(windowAt(center, width() / factor, duration));
  }
  function reset() {
    move(full);
    change({ band });
    setSelected(undefined);
  }
  function choose(item: Finding, i = 0) {
    setSelected(item);
    setIndex(i);
    const radius = item.clip ? 0.005 : item.length ? 0.25 : 0.045;
    const length = item.length ?? 0;
    move(
      item.time == null ? full : windowAt(item.time + length / 2, length + radius * 2, duration),
    );
    change({ band });
    update({ graph: item.graph, channel: "mix", split: true });
  }
  createEffect(on(() => props.findingRequest, (request) => {
    if (!request) return;
    choose(request.finding);
  }));
  function next() {
    const i = (index() + 1) % clips().length;
    const clip = clips()[i];
    const item = active();
    if (!item) return;
    choose({ ...item, time: clip.start, channel: clip.channel, detail: seconds(clip.start, 4) }, i);
  }
  function listen() {
    const item = active();
    if (!item) return;
    const next = windowAt(
      (item.time ?? 0) + (item.length ?? 0) / 2,
      2 + (item.length ?? 0),
      duration,
    );
    move(next);
    void player.play(next);
  }
  function edit(i: number) {
    if (draft()) return;
    const note = props.view.notes[i];
    if (note.start < span().start || note.end > span().end)
      move(
        windowAt(
          (note.start + note.end) / 2,
          Math.max(width(), (note.end - note.start) * 1.2),
          duration,
        ),
      );
    if (note.low != null && (note.low < props.view.band.low || note.high! > props.view.band.high))
      change({ band });
    player.stop();
    player.seek(note.start);
    setDraft({ index: i, note });
  }
  function select(note: Note) {
    if (tool() === "zoom") {
      const previous = { span: span(), band: props.view.band };
      move(windowAt((note.start + note.end) / 2, note.end - note.start, duration));
      if (note.low != null && note.high != null && note.high > note.low)
        change({ band: { low: note.low, high: note.high } });
      setZoomBeforeSelection(previous);
    } else if (!draft()) {
      setDraft({ index: -1, note });
      setTool("zoom");
    }
  }
  function clearSelection() {
    if (clearableArea()) {
      setDraft(undefined);
      return;
    }
    const previous = zoomBeforeSelection();
    if (!previous) return;
    move(previous.span);
    change({ band: previous.band });
  }
  const spec = () => options().graph === "spectrum";
  const [showGuides, toggleGuides] = useSpectrogramGuides("inspector");
  const [raw, setRaw] = createSignal(false);
  const fullscreen = () => (spec() && signal.image() ? () => setRaw(true) : undefined);
  useRawShortcut(() => fullscreen()?.());
  const events = () =>
    (selected() ? [selected()!] : items().filter((item) => item.warning)).filter(
      (item) => item.time != null,
    );
  const loudnessEvents = () =>
    selected()
      ? events()
      : items().filter((item) => item.time != null && (item.warning || item.level));
  function playableTime(time: number, range: Span) {
    return clamp(time, range.start, Math.max(range.start, range.end - 1 / rate));
  }
  function seekInView(time: number) {
    player.seek(playableTime(time, span()), span());
  }
  function seekOverview(time: number) {
    const range = span();
    const next =
      time < range.start || time >= range.end ? windowAt(time, width(), duration) : range;
    if (next !== range) change({ span: next });
    player.seek(playableTime(time, next), next);
  }
  return (
    <div class="inspect-desk" role="region" aria-label={t("Signal inspector", "Inspecteur du signal")}>
      <section class="inspect-work">
        <PlotToolbar
          options={options()}
          tool={tool()}
          select={setTool}
          editing={!!draft()}
          update={update}
          zoom={zoom}
          reset={reset}
          buffer={buffer}
          width={width()}
          names={channelNames}
          fullscreen={fullscreen()}
          showGuides={showGuides()}
          toggleGuides={toggleGuides}
          selection={clearableArea() ? "area" : zoomBeforeSelection() ? "zoom" : undefined}
          clearSelection={clearSelection}
        />
        <Show when={raw()}>
          <RawSpectrogram
            image={signal.image()}
            view={props.view}
            audio={props.audio}
            track={props.track}
            close={() => setRaw(false)}
          />
        </Show>
        <Show when={signal.failed()}>
          <p role="alert">
            {t(
              "Audio processing failed. Try a shorter track.",
              "Le calcul a échoué. Essayez un extrait plus court.",
            )}
          </p>
        </Show>
        <SignalPlot
          view={props.view}
          tool={tool()}
          cursor={slider.position()}
          rate={rate}
          image={signal.image()}
          showGuides={showGuides()}
          waves={signal.waves()}
          draft={draft()?.note}
          events={events()}
          loudness={props.driver.loudness}
          loudnessEvents={loudnessEvents()}
          playFrom={(time) => void player.play(span(), playableTime(time, span()))}
          cutoff={props.track?.cutoff_hz}
          edit={edit}
          select={select}
          seek={seekInView}
          refs={(a, b) => {
            plot = a;
            average = b;
          }}
        />
        <InspectorPlayback
          player={player}
          span={span()}
          slider={slider}
          allowMono={buffer.numberOfChannels === 2 && options().channel === "mix"}
          error={playError()}
        />
        <Show when={signal.overview()} keyed>
          {(summary) => (
            <Overview
              summary={summary}
              span={span()}
              duration={duration}
              cursor={slider.position()}
              move={(next) => change({ span: next })}
              seek={seekOverview}
            />
          )}
        </Show>
        <div class="inspect-line">
          <small>
            {spec()
              ? "FFT " +
                options().fft +
                " · " +
                options().window +
                " · " +
                (options().log ? "Log" : t("Linear", "Linéaire"))
              : t("Display gain", "Gain visuel") + " ×" + options().gain}{" "}
            · {channelNames[options().channel]}
          </small>
          <Button
            busy={props.saving}
            disabled={!!draft() || !(spec() ? signal.image() : signal.waves())}
            icon={<Save />}
            onClick={() => props.save({ plot, average, finding: selected()?.title })}
          >
            {t("Save view", "Enregistrer la vue")}
          </Button>
        </div>
      </section>
      <aside class="inspect-side">
        <Findings
          items={items()}
          active={active()}
          choose={choose}
          listen={listen}
          hasReport={!!props.track}
          next={clips().length > 1 ? next : undefined}
        />
        <Notes
          duration={duration}
          nyquist={rate / 2}
          draft={draft()}
          notes={props.view.notes}
          edit={edit}
          change={setDraft}
          add={() =>
            setDraft({
              index: -1,
              note: { ink: "mint", start: player.cursor(), end: player.cursor(), text: "" },
            })
          }
          save={(notes) => {
            if (notes.length >= props.view.notes.length) setDraft(undefined);
            change({ notes });
          }}
        />
      </aside>
    </div>
  );
}
