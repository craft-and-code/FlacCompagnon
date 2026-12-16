import { createEffect, createSignal, For, onMount, Show } from "solid-js";
import { MapPin } from "lucide-solid";
import type { Note, Snapshot, Spectrum, Summary, Tool } from "./model";
import type { Finding } from "./evidence";
import { clamp, db, frequency, hz, position, seconds } from "./geometry";
import { canvasFrame, drawMean, drawSpectrum, drawWave, timeTicks } from "./plot";
import { useLanguage } from "./translation";
import { usePlotWidth } from "./usePlotWidth";
import "./SignalPlot.css";

type Point = { x: number; y: number };
export function SignalPlot(props: {
  view: Snapshot;
  waves?: Summary[];
  rate: number;
  image?: Spectrum;
  tool: Tool;
  cursor: number;
  draft?: Note;
  cutoff?: number | null;
  events: Finding[];
  seek: (time: number) => void;
  select: (note: Note) => void;
  edit: (index: number) => void;
  refs: (signal: HTMLCanvasElement, average: HTMLCanvasElement) => void;
}) {
  const t = useLanguage();
  let signal!: HTMLCanvasElement, average!: HTMLCanvasElement;
  const width = usePlotWidth(() => signal);
  const [readout, setReadout] = createSignal("");
  const [metrics, setMetrics] = createSignal("");
  const [pointer, setPointer] = createSignal<Point>();
  const [anchor, setAnchor] = createSignal<Point>();
  let dragging: number | undefined;
  const opts = () => props.view.options;
  const spec = () => opts().graph === "spectrum";
  const span = () => props.view.span;
  const x = (time: number) => (time - span().start) / (span().end - span().start);
  const at = (ratio: number) => span().start + ratio * (span().end - span().start);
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
      if (!props.image) return;
      drawSpectrum(frame, props.image, view, props.rate, props.cutoff);
      drawMean(profile, props.image, view, props.rate, props.cutoff);
    } else {
      if (!props.waves) return;
      const { rms, crest } = drawWave(frame, props.waves, view.options);
      setMetrics(
        "RMS " +
          db(rms) +
          " dBFS · " +
          t("Crest factor ", "Facteur de crête ") +
          (crest ? db(crest) + " dB" : "—"),
      );
    }
    const { w, h, line, color, text, ctx } = frame;
    for (const event of props.events) {
      if (
        event.time == null ||
        !Number.isFinite(event.time) ||
        x(event.time) > 1 ||
        x(event.time) < 0
      )
        continue;
      if (
        opts().channel !== "mix" &&
        event.channel &&
        event.channel !== (opts().channel === "left" ? 1 : 2)
      )
        continue;
      const left = w * x(event.time),
        ink = color(event.warning ? "warning" : "accent");
      if (event.length) {
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.16;
        ctx.fillRect(left, 0, (w * event.length) / (span().end - span().start), h);
        ctx.globalAlpha = 1;
      }
      line(left, 0, left, h, ink, true);
      if (props.events.length === 1) {
        const label = event.title,
          box = ctx.measureText(label).width + 14;
        const start = clamp(left + 4, 0, w - box);
        ctx.fillStyle = color("background");
        ctx.fillRect(start, 5, box, 21);
        text(label, start + 7, 16, "left", ink);
      }
    }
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
                  opts().split && opts().channel === "mix" && props.waves?.length === 2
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
          <Show when={!(spec() ? props.image : props.waves)}>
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
          <div class="inspect-playhead" style={{ left: pct(clamp(x(props.cursor), 0, 1)) }} />
        </div>
      </div>
      <div class="inspect-line inspect-ticks">
        <For each={timeTicks(props.view, width())}>{(tick) => <span>{tick}</span>}</For>
      </div>
      <div class="inspect-line inspect-readout">
        <span>{readout() || t("Move over the signal", "Survolez le signal")}</span>
        <span>{spec() ? opts().floor + " … " + opts().ceiling + " dBFS" : metrics()}</span>
      </div>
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
