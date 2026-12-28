import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { hz, position, seconds } from "./geometry";
import { spectrumPercent, type AudioSource, type Snapshot } from "./model";
import type { Driver } from "./driver";
import type { Track } from "./evidence";
import { canvasFrame, spectrumPainter, paletteGradient } from "./plot";
import { usePlotWidth } from "./usePlotWidth";
import { useLanguage } from "./translation";
import "./RawSpectrogram.css";

/** Round values between `low` and `high`, about `count` of them: steps of
 * 1, 2 or 5 times a power of ten, or `steps` when given. */
export function roundTicks(low: number, high: number, count: number, steps?: number[]) {
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    steps?.find((s) => s >= rough) ??
    [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ??
    rough;
  const first = Math.ceil(low / step) * step;
  return Array.from({ length: Math.floor((high - first) / step + 1e-9) + 1 }, (_, i) =>
    Number((first + i * step).toFixed(6)),
  );
}
/** Time steps a reader expects: whole seconds, then minutes. */
const TIME_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600];

type Source = { audio: AudioSource; view: Snapshot; track?: Track };
type Signal = ReturnType<Driver["signal"]>;

/** Full screen follows the same transform as the inspector, even mid-zoom. */
export function useRawSpectrogram(source: Source, signal: Signal) {
  const [visible, setVisible] = createSignal(false);
  const open = () => source.view.options.graph === "spectrum" && (signal.image() || signal.growing?.())
    ? () => setVisible(true)
    : undefined;
  createEffect(() => {
    if (source.view.options.graph !== "spectrum" || signal.failed()) setVisible(false);
  });
  const onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (event.key !== "f" && event.key !== "F") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (target?.closest("input, textarea, select, [contenteditable]")) return;
    open()?.();
  };
  window.addEventListener("keydown", onKey);
  onCleanup(() => window.removeEventListener("keydown", onKey));
  const Overlay = () => (
    <Show when={visible()}>
      <RawSpectrogram audio={source.audio} view={source.view} track={source.track}
        signal={signal} close={() => setVisible(false)} />
    </Show>
  );
  return { open, Overlay };
}

/** The current view with nothing but data: black ground, thin axes in kHz and
 * time, a dB scale and one line of file facts. Layout idea from Spek
 * (GPL-3.0); drawn with this app's own plot code, no Spek code used. */
function RawSpectrogram(props: Source & { signal: Signal; close: () => void }) {
  const t = useLanguage();
  const { sampleRate: rate, numberOfChannels, duration } = props.audio.buffer;
  const facts = [
    props.track?.format,
    props.audio.bits && `${props.audio.bits} bits`,
    `${rate} Hz`,
    `${numberOfChannels} ${t("channels", "canaux")}`,
    seconds(duration, 0),
  ]
    .filter(Boolean)
    .join(", ");
  let canvas!: HTMLCanvasElement;
  let root!: HTMLDivElement;
  const drawSpectrum = spectrumPainter();
  const width = usePlotWidth(() => canvas);
  const progress = () => props.signal.image() ? undefined : props.signal.growing?.();
  createEffect(() => {
    const growing = progress();
    const image = props.signal.image() ?? growing?.spectrum;
    if (!width()) return;
    const frame = canvasFrame(canvas);
    if (image) drawSpectrum(frame, image, props.view, rate, props.track?.cutoff_hz, growing?.done);
  });
  // Capture phase: Escape leaves this view without also closing the inspector.
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" && event.key !== "f" && event.key !== "F") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    props.close();
  };
  window.addEventListener("keydown", onKey, true);
  onCleanup(() => window.removeEventListener("keydown", onKey, true));
  onMount(() => root.focus());
  const span = () => props.view.span;
  const band = () => props.view.band;
  const options = () => props.view.options;
  return (
    <Portal>
      <div
        ref={root}
        class="raw-spectrogram"
        role="dialog"
        aria-modal="true"
        aria-label={t("Full-screen spectrogram", "Spectrogramme en plein écran")}
        tabIndex={-1}
        onClick={(event) => event.target === root && props.close()}
      >
        <header>
          <span>{props.audio.name}</span>
          <span>{facts}</span>
          <span>
            FFT {options().fft} · {options().window} · {options().log ? "Log" : t("Linear", "Linéaire")}
          </span>
          <Show when={progress()}>
            {(g) => <span>{spectrumPercent(g().done, g().spectrum.columns)}</span>}
          </Show>
          <span class="raw-spectrogram-hint">
            {t("F or Esc to exit", "F ou Échap pour quitter")}
          </span>
        </header>
        <div class="raw-spectrogram-body">
          <ol class="raw-spectrogram-hz" aria-hidden="true">
            <For each={roundTicks(band().low, band().high, 8)}>
              {(f) => <li style={{ top: 100 * position(f, band(), options().log) + "%" }}>{hz(f)}</li>}
            </For>
          </ol>
          <canvas
            ref={canvas}
            role="img"
            aria-label={`${t("Spectrogram", "Spectrogramme")} ${hz(band().low)}–${hz(band().high)}`}
          />
          <div
            class="raw-spectrogram-scale"
            style={{ background: paletteGradient(props.view.options.palette) }}
          />
          <ol class="raw-spectrogram-db" aria-hidden="true">
            <For each={roundTicks(options().floor, options().ceiling, 6, [5, 10, 20, 30])}>
              {(db) => (
                <li
                  style={{
                    top: (100 * (options().ceiling - db)) / (options().ceiling - options().floor) + "%",
                  }}
                >
                  {db} dB
                </li>
              )}
            </For>
          </ol>
          <ol class="raw-spectrogram-time" aria-hidden="true">
            <For each={roundTicks(span().start, span().end, 8, TIME_STEPS)}>
              {(time) => (
                <li style={{ left: (100 * (time - span().start)) / (span().end - span().start) + "%" }}>
                  {seconds(time, span().end - span().start < 8 ? 1 : 0)}
                </li>
              )}
            </For>
          </ol>
        </div>
      </div>
    </Portal>
  );
}
