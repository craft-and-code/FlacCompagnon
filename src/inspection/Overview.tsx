import { createSignal, onMount, onCleanup } from "solid-js";
import { clamp, pan, resizeSpan, seconds, windowAt, type Span, type SpanEdge } from "./geometry";
import { useLanguage } from "./translation";
import { Playhead } from "./Playhead";
import type { Summary } from "./model";
import "./Overview.css";

type DragMode = "pan" | SpanEdge;

/** The waveform stays stationary while the viewport and playhead move independently. */
export function Overview(props: {
  summary: Summary;
  span: Span;
  duration: number;
  cursor: number;
  move: (span: Span) => void;
  seek: (time: number) => void;
}) {
  const t = useLanguage();
  let waveform!: HTMLCanvasElement;
  let track!: HTMLDivElement;
  let frame!: HTMLButtonElement;
  let drag: { id: number; span: Span; anchor: number; x: number; mode: DragMode } | undefined;
  const [dragging, setDragging] = createSignal<DragMode>();
  const width = () => props.span.end - props.span.start;
  const zoomed = () => width() < props.duration;
  const time = (event: PointerEvent) => {
    const rect = track.getBoundingClientRect();
    return ((event.clientX - rect.left) / rect.width) * props.duration;
  };
  function down(event: PointerEvent, mode: DragMode = "pan") {
    if (event.button !== 0 || !event.isPrimary) return;
    if (mode === "pan" && zoomed()) frame.focus({ preventScroll: true });
    const at = mode === "pan" ? clamp(time(event), 0, props.duration) : time(event);
    const inside = at >= props.span.start && at <= props.span.end;
    const span = mode !== "pan" || inside ? props.span : windowAt(at, width(), props.duration);
    drag = { id: event.pointerId, span, anchor: at, x: event.clientX, mode };
    track.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId || (drag.mode === "pan" && !zoomed())) return;
    if (!dragging() && Math.abs(event.clientX - drag.x) < 3) return;
    setDragging(drag.mode);
    const at = time(event);
    const next = drag.mode === "pan"
      ? pan(drag.span, drag.anchor, clamp(at, 0, props.duration), props.duration)
      : resizeSpan(drag.span, drag.mode, at - drag.anchor, props.duration);
    if (next.start !== props.span.start || next.end !== props.span.end) props.move(next);
  }
  function cancel(event: PointerEvent) {
    if (drag?.id === event.pointerId) {
      drag = undefined;
      setDragging(undefined);
    }
  }
  function up(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    move(event);
    if (drag.mode === "pan" && !dragging() && Math.abs(event.clientX - drag.x) < 3) {
      props.seek(clamp(time(event), 0, props.duration));
    }
    cancel(event);
  }
  function key(event: KeyboardEvent, mode: DragMode = "pan") {
    const step = width() * (event.shiftKey ? 1 : 0.1);
    const target: Record<string, number> = {
      ArrowLeft: -step,
      ArrowRight: step,
      Home: -props.duration,
      End: props.duration,
    };
    if (Object.prototype.hasOwnProperty.call(target, event.key)) {
      event.preventDefault();
      const offset = target[event.key];
      props.move(mode === "pan"
        ? pan(props.span, 0, offset, props.duration)
        : resizeSpan(props.span, mode, offset, props.duration));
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
      "Drag the frame or use the arrow keys to pan",
      "Glissez le cadre ou utilisez les flèches pour déplacer la vue",
    );
  const edgeTitle = (edge: SpanEdge) => edge === "start"
    ? t("Drag the left edge or use the arrow keys to resize", "Glissez le bord gauche ou utilisez les flèches pour redimensionner")
    : t("Drag the right edge or use the arrow keys to resize", "Glissez le bord droit ou utilisez les flèches pour redimensionner");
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
        data-dragging={dragging()}
        onPointerDown={(event) => down(event)}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        <canvas ref={waveform} aria-hidden="true" />
        <div
          class="inspect-window"
          hidden={!zoomed()}
          style={{
            left: (props.span.start / props.duration) * 100 + "%",
            width: (width() / props.duration) * 100 + "%",
          }}
        >
          <button
            ref={frame}
            class="inspect-window-pan"
            type="button"
            onKeyDown={(event) => key(event)}
            aria-label={title()}
            title={title()}
          />
          {(["start", "end"] as const).map((edge) => (
            <button
              class="inspect-window-edge"
              data-edge={edge}
              type="button"
              aria-label={edgeTitle(edge)}
              title={edgeTitle(edge)}
              onPointerDown={(event) => {
                event.stopPropagation();
                down(event, edge);
              }}
              onKeyDown={(event) => key(event, edge)}
            />
          ))}
        </div>
        <Playhead time={props.cursor} span={{ start: 0, end: props.duration }} />
      </div>
      <div class="inspect-line">
        <span>0:00</span>
        <span>{t("Click to move the playhead", "Cliquez pour déplacer la tête de lecture")}</span>
        <span>{seconds(props.duration, 1)}</span>
      </div>
    </section>
  );
}
