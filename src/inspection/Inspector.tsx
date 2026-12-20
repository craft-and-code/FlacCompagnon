import { Button, IconButton, PlayButton } from "@phemios/ui";
import { Repeat, Save } from "lucide-solid";
import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import { type Snapshot, type Options, type Tool, type Note, type AudioSource } from "./model";
import { findings, type Track, type Finding } from "./evidence";
import { clamp, seconds, windowAt, type Span } from "./geometry";
import { useLanguage } from "./translation";
import { PlotToolbar } from "./PlotToolbar";
import { Overview } from "./Overview";
import { Notes, type Draft } from "./Notes";
import { Findings } from "./Findings";
import { SignalPlot } from "./SignalPlot";
import { RawSpectrogram, useRawShortcut } from "./RawSpectrogram";
import type { Driver } from "./driver";
import "./Inspector.css";
export type Capture = { plot: HTMLCanvasElement; average: HTMLCanvasElement; finding?: string };
export type FindingRequest = { finding: Finding; reveal?: (element: HTMLElement) => void };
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
  let plot!: HTMLCanvasElement, average!: HTMLCanvasElement, desk!: HTMLDivElement;
  const [tool, setTool] = createSignal<Tool>("zoom");
  const [draft, setDraft] = createSignal<Draft>(),
    [playError, setPlayError] = createSignal(false);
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
  const items = createMemo(() => findings(props.track, signal.peaks(), t));
  const active = () => selected() ?? items().find((item) => item.graph === options().graph);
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
    request.reveal?.(desk);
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
      move(windowAt((note.start + note.end) / 2, note.end - note.start, duration));
      if (note.low != null && note.high != null && note.high > note.low)
        change({ band: { low: note.low, high: note.high } });
    } else if (!draft()) {
      setDraft({ index: -1, note });
      setTool("zoom");
    }
  }
  const spec = () => options().graph === "spectrum";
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
  function playFrom(time: number) {
    const range = span();
    // At the last source frame there is no audible interval left to start.
    const latest = Math.max(range.start, range.end - 1 / rate);
    void player.play(range, clamp(time, range.start, latest));
  }
  return (
    <div class="inspect-desk" role="region" aria-label={t("Signal inspector", "Inspecteur du signal")} tabIndex={-1} ref={desk}>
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
          cursor={player.cursor()}
          rate={rate}
          image={signal.image()}
          waves={signal.waves()}
          draft={draft()?.note}
          events={events()}
          loudness={props.driver.loudness}
          loudnessEvents={loudnessEvents()}
          playFrom={playFrom}
          cutoff={props.track?.cutoff_hz}
          edit={edit}
          select={select}
          seek={(time) => player.seek(time, span())}
          refs={(a, b) => {
            plot = a;
            average = b;
          }}
        />
        <div class="inspect-actions inspect-player">
          <PlayButton
            state={player.playing() ? "pause" : "play"}
            label={player.playing() ? "Pause" : t("Play selection", "Lire la sélection")}
            onClick={() => (player.playing() ? player.stop() : void player.play(span()))}
          />
          <IconButton
            icon={<Repeat size={18} />}
            label={t("Loop", "Lecture en boucle")}
            aria-pressed={player.loop()}
            onClick={player.toggleLoop}
          />
          <output>{seconds(player.cursor())}</output>
          <input
            aria-label={t("Playback position", "Position de lecture")}
            type="range"
            min={span().start}
            max={span().end}
            step="any"
            value={player.cursor()}
            onInput={(e) => player.seek(e.currentTarget.valueAsNumber, span())}
          />
          <Show when={player.mono && buffer.numberOfChannels === 2 && options().channel === "mix"}>
            <Button aria-pressed={player.mono?.()} onClick={player.toggleMono}>
              Mono
            </Button>
          </Show>
        </div>
        <Show when={playError()}>
          <p role="alert">{t("Playback unavailable.", "Lecture indisponible.")}</p>
        </Show>
        <Show when={signal.overview()} keyed>
          {(summary) => (
            <Overview summary={summary} span={span()} duration={duration} move={move} />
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
