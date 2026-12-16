import { createSignal, onMount, onCleanup } from "solid-js";
import { clamp, pan, seconds, windowAt, type Span } from "./geometry";
import { useLanguage } from "./translation";
import type { Summary } from "./model";
import "./Overview.css";

/** The waveform stays stationary. Only the time viewport moves. */
export function Overview(props: {
  summary: Summary;
  span: Span;
  duration: number;
  move: (span: Span) => void;
}) {
  const t = useLanguage();
  let waveform!: HTMLCanvasElement;
  let track!: HTMLDivElement;
  let drag: { id: number; span: Span; anchor: number } | undefined;
  const [grabbing, setGrabbing] = createSignal(false);
  const width = () => props.span.end - props.span.start;
  const zoomed = () => width() < props.duration;
  const time = (event: PointerEvent) => {
    const rect = track.getBoundingClientRect();
    return clamp((event.clientX - rect.left) / rect.width, 0, 1) * props.duration;
  };
  function down(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || !zoomed()) return;
    track.querySelector("button")?.focus({ preventScroll: true });
    const at = time(event);
    const inside = at >= props.span.start && at <= props.span.end;
    const span = inside ? props.span : windowAt(at, width(), props.duration);
    drag = { id: event.pointerId, span, anchor: at };
    track.setPointerCapture(event.pointerId);
    setGrabbing(true);
    if (!inside) props.move(span);
  }
  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const next = pan(drag.span, drag.anchor, time(event), props.duration);
    if (next.start !== props.span.start) props.move(next);
  }
  function end(event: PointerEvent) {
    if (drag?.id === event.pointerId) {
      drag = undefined;
      setGrabbing(false);
    }
  }
  function key(event: KeyboardEvent) {
    const step = width() * (event.shiftKey ? 1 : 0.1);
    const target: Record<string, number> = {
      ArrowLeft: -step,
      ArrowRight: step,
      Home: -props.duration,
      End: props.duration,
    };
    if (Object.prototype.hasOwnProperty.call(target, event.key)) {
      event.preventDefault();
      props.move(pan(props.span, 0, target[event.key], props.duration));
    }
  }
  onMount(() => {
    const { min, max } = props.summary;
    waveform.width = min.length;
    waveform.height = 112;
    const ctx = waveform.getContext("2d")!;
    ctx.fillStyle = getComputedStyle(waveform).color;
    for (let i = 0; i < min.length; i++)
      ctx.fillRect(i, 56 - 54 * max[i], 1, Math.max(1, (max[i] - min[i]) * 54));
    onCleanup(() => {
      drag = undefined;
    });
  });
  const title = () =>
    t(
      "Drag the frame or use the arrow keys to move",
      "Glissez le cadre ou utilisez les flèches pour le déplacer",
    );
  return (
    <section class="inspect-overview">
      <div class="inspect-line">
        <strong>{t("Overview", "Vue d’ensemble")}</strong>
        <output aria-live="polite">
          {seconds(props.span.start)} – {seconds(props.span.end)}
        </output>
      </div>
      <div
        class="inspect-track"
        ref={track}
        data-zoomed={zoomed()}
        data-dragging={grabbing()}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <canvas ref={waveform} aria-hidden="true" />
        <button
          type="button"
          disabled={!zoomed()}
          onKeyDown={key}
          aria-label={title()}
          title={title()}
          style={{
            left: (props.span.start / props.duration) * 100 + "%",
            width: (width() / props.duration) * 100 + "%",
          }}
        />
      </div>
      <div class="inspect-line">
        <span>0:00</span>
        <span>{zoomed() ? title() : ""}</span>
        <span>{seconds(props.duration, 1)}</span>
      </div>
    </section>
  );
}
