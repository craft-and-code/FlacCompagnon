import { createEffect, createSignal, For, onMount, Show } from "solid-js";
import { MapPin } from "lucide-solid";
import { spectrumPercent, type Note, type Snapshot, type Tool } from "./model";
import type { Driver } from "./driver";
import type { Finding } from "./evidence";
import { clamp, db, frequency, hz, position, seconds, timeAt, timeFraction } from "./geometry";
import { canvasFrame, drawEvents, drawMean, spectrumPainter, drawWave, timeTicks } from "./plot";
import { LoudnessPlot, type LoudnessLoader } from "./LoudnessPlot";
import { Playhead } from "./Playhead";
import { FrequencyGuides } from "./FrequencyGuides";
import { guideMarks } from "./frequencyGuideMarks";
import { useLanguage } from "./translation";
import { usePlotWidth } from "./usePlotWidth";
import "./SignalPlot.css";
import "./SpectrumCanvas.css";

type Point = { x: number; y: number };
export function SignalPlot(props: {
  view: Snapshot;
  signal: ReturnType<Driver["signal"]>;
  rate: number;
  showGuides: boolean;
  tool: Tool;
  cursor: number;
  draft?: Note;
  cutoff?: number | null;
  events: Finding[];
  loudness?: LoudnessLoader;
  loudnessEvents: Finding[];
  playFrom: (time: number) => void;
  seek: (time: number) => void;
  select: (note: Note) => void;
  edit: (index: number) => void;
  refs: (signal: HTMLCanvasElement, average: HTMLCanvasElement) => void;
}) {
  const t = useLanguage();
  const waves = () => props.signal.waves();
  const image = () => props.signal.image();
  const progress = () => image() ? undefined : props.signal.growing?.();
  let signal!: HTMLCanvasElement, average!: HTMLCanvasElement;
  const drawSpectrum = spectrumPainter();
  const width = usePlotWidth(() => signal);
  const [readout, setReadout] = createSignal("");
  const [metrics, setMetrics] = createSignal("");
  const [pointer, setPointer] = createSignal<Point>();
  const [anchor, setAnchor] = createSignal<Point>();
  let dragging: number | undefined;
  const opts = () => props.view.options;
  const spec = () => opts().graph === "spectrum";
  const span = () => props.view.span;
  const x = (time: number) => timeFraction(time, span());
  const at = (ratio: number) => timeAt(ratio, span());
  const freq = (y: number) => clamp(frequency(y, props.view.band, opts().log), 0, props.rate / 2);
  const y = (f: number) => position(f, props.view.band, opts().log);
  const pct = (n: number) => n * 100 + "%";
  onMount(() => props.refs(signal, average));
  createEffect(() => {
    if (!width()) return;
    const frame = canvasFrame(signal);
    const view = props.view;
    if (spec()) {
      const profile = canvasFrame(average);
      const growing = progress();
      const spectrum = image() ?? growing?.spectrum;
      if (!spectrum) return;
      drawSpectrum(frame, spectrum, view, props.rate, props.cutoff, growing?.done);
      if (!growing) drawMean(profile, spectrum, view, props.rate, props.cutoff);
    } else {
      const lanes = waves();
      if (!lanes) return;
      const { peak, rms, crest } = drawWave(frame, lanes, view.options);
      setMetrics(
        `${t("Peak", "Crête")} ${db(peak)} dBFS · RMS ${db(rms)} dBFS · ` +
          `${t("Crest factor", "Facteur de crête")} ${crest ? db(crest) + " dB" : "—"}`,
      );
    }
    drawEvents(frame, span(), props.events, opts().channel);
  });
  function point(event: PointerEvent) {
    const rect = signal.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }
  function region(a: Point, b: Point): Note {
    return {
      start: at(Math.min(a.x, b.x)),
      end: at(Math.max(a.x, b.x)),
      ink: "mint",
      text: "",
      ...(spec()
        ? { low: freq(Math.max(a.y, b.y)), high: freq(Math.min(a.y, b.y)) }
        : { waveY: a.y }),
    };
  }
  function cancel() {
    dragging = undefined;
    setAnchor(undefined);
    setPointer(undefined);
    setReadout("");
  }
  function up(event: PointerEvent) {
    const a = anchor();
    if (!a || dragging !== event.pointerId) return;
    const b = point(event);
    cancel();
    if (props.tool === "marker") {
      props.select(region(b, b));
      return;
    }
    if (Math.abs(b.x - a.x) * width() < 3) {
      props.seek(at(b.x));
      return;
    }
    const selection = region(a, b);
    if (Math.abs(b.y - a.y) * signal.clientHeight < 5) {
      selection.low = undefined;
      selection.high = undefined;
    }
    props.select(selection);
  }
  const preview = () =>
    anchor() && pointer() && props.tool !== "marker" ? region(anchor()!, pointer()!) : props.draft;
  function marker(note: Note, index?: () => number) {
    const top = () => (spec() && note.high != null ? y(note.high) : 0);
    const bottom = () => (spec() && note.low != null ? y(note.low) : 1);
    const pin = note.start === note.end;
    const pinTop = () => (spec() && note.high != null ? top() : (note.waveY ?? 0.18));
    const left = () => clamp(x(note.start), 0, 1);
    const right = () => clamp(x(note.end), 0, 1);
    const first = () => clamp(top(), 0, 1);
    const last = () => clamp(bottom(), 0, 1);
    return (
      <Show when={x(note.end) >= 0 && x(note.start) <= 1 && top() <= 1 && bottom() >= 0}>
        <div
          class="inspect-mark"
          classList={{ "inspect-point": pin, "inspect-draft": index == null }}
          style={{
            "--ink": "var(--" + note.ink + ")",
            left: pct(left()),
            top: pct(pin ? 0 : first()),
            width: pct(right() - left()),
            height: pct(pin ? 1 : last() - first()),
          }}
        >
          <Show
            when={index != null}
            fallback={
              pin ? (
                <MapPin
                  class="inspect-reticle"
                  size={24}
                  style={{ top: pct(pinTop()), color: "var(--ink)" }}
                />
              ) : null
            }
          >
            <button
              type="button"
              class="inspect-pin"
              style={{ top: pin ? pct(pinTop()) : "0" }}
              title={note.text}
              aria-label={t("Edit note ", "Modifier la note ") + note.text}
              onClick={() => props.edit(index!())}
            >
              <Show when={pin} fallback={<span>{(index?.() ?? 0) + 1}</span>}>
                <MapPin size={24} strokeWidth={2} />
              </Show>
            </button>
          </Show>
        </div>
      </Show>
    );
  }
  return (
    <section class="inspect-signal">
      <div class="inspect-chart">
        <div class="inspect-axis">
          <Show
            when={spec()}
            fallback={
              <For
                each={
                  opts().split && opts().channel === "mix" && waves()?.length === 2
                    ? [0, 1]
                    : [0]
                }
              >
                {() => (
                  <div>
                    <span>+{1 / opts().gain}</span>
                    <span>0</span>
                    <span>−{1 / opts().gain}</span>
                  </div>
                )}
              </For>
            }
          >
            <div>
              <For each={[0, 0.25, 0.5, 0.75, 1]}>
                {(p) => <span>{hz(freq(p)).replace(" kHz", "k").replace(" Hz", "")}</span>}
              </For>
            </div>
          </Show>
        </div>
        <div class="inspect-plot">
          <canvas
            ref={signal}
            aria-label={spec() ? t("Spectrogram", "Spectrogramme") : t("Waveform", "Forme d’onde")}
            data-tool={props.tool}
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary) return;
              dragging = event.pointerId;
              event.currentTarget.setPointerCapture(event.pointerId);
              setAnchor(point(event));
              setPointer(point(event));
            }}
            onPointerMove={(event) => {
              if (!event.isPrimary) return;
              const p = point(event);
              setPointer(p);
              setReadout(seconds(at(p.x), 4) + (spec() ? " · " + hz(freq(p.y)) : ""));
            }}
            onPointerLeave={() => {
              if (dragging == null) cancel();
            }}
            onPointerUp={up}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
          />
          <Show when={spec() && (image() || progress()) && props.showGuides}>
            <FrequencyGuides marks={guideMarks(props.view.band, opts().log)} />
          </Show>
          <Show when={spec() && progress()}>
            {(g) => <span class="track-preview-caption">
              {t("Computing spectrum", "Calcul du spectre")} · {spectrumPercent(g().done, g().spectrum.columns)}
            </span>}
          </Show>
          <Show when={props.signal.failed()}>
            <span class="inspect-wait" role="alert">
              {t("Audio processing failed. Try a shorter track.", "Le calcul a échoué. Essayez un extrait plus court.")}
            </span>
          </Show>
          <Show when={!props.signal.failed() && !(spec() ? image() || progress() : waves())}>
            <span class="inspect-wait">
              {spec()
                ? t("Computing spectrum…", "Calcul du spectre…")
                : t("Computing waveform…", "Calcul de la forme d’onde…")}
            </span>
          </Show>
          <For each={props.view.notes}>{(note, i) => marker(note, i)}</For>
          <Show when={preview()} keyed>
            {(note) => marker(note)}
          </Show>
          <Show when={props.tool === "marker" && pointer()} keyed>
            {(p) => (
              <MapPin class="inspect-reticle" size={24} style={{ left: pct(p.x), top: pct(p.y) }} />
            )}
          </Show>
          <Playhead time={props.cursor} span={span()} />
        </div>
      </div>
      <div class="inspect-line inspect-ticks">
        <For each={timeTicks(props.view, width())}>{(tick) => <span>{tick}</span>}</For>
      </div>
      <div class="inspect-line inspect-readout">
        <span>{readout() || t("Move over the signal", "Survolez le signal")}</span>
        <span>{spec() ? opts().floor + " … " + opts().ceiling + " dBFS" : waves() && metrics()}</span>
      </div>
      <Show when={props.loudness} keyed>
        {(load) => (
          <LoudnessPlot
            load={load}
            span={span()}
            cursor={props.cursor}
            events={props.loudnessEvents}
            playFrom={props.playFrom}
          />
        )}
      </Show>
      <div hidden={!spec()} class="inspect-average">
        <div class="inspect-line">
          <strong>{t("Mean spectrum", "Spectre moyen")}</strong>
          <span>{t("Visible interval", "Zone visible")} · dBFS</span>
        </div>
        <canvas
          ref={average}
          aria-label={t("Mean level by frequency", "Niveau moyen par fréquence")}
        />
      </div>
    </section>
  );
}
