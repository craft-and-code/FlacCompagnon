import { Button } from "@phemios/ui";
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  createUniqueId,
  For,
  Show,
} from "solid-js";
import type { InspectionLoudnessPoint } from "../types";
import type { Finding } from "./evidence";
import { clamp, seconds, timeAt, timeFraction, type Span } from "./geometry";
import { canvasFrame, drawEvents } from "./plot";
import { useLanguage } from "./translation";
import { usePlotWidth } from "./usePlotWidth";
import "./LoudnessPlot.css";

export type LoudnessLoader = () => Promise<InspectionLoudnessPoint[]>;

type Timeline = {
  span: Span;
  cursor: number;
  events: Finding[];
  playFrom: (time: number) => void;
};

const curves = [
  { field: "momentary", duration: "400 ms", ink: "mint", dash: [] },
  { field: "shortTerm", duration: "3 s", ink: "gold", dash: [5, 3] },
] as const;
const floor = -60;
const inset = 5;

export function LoudnessPlot(props: Timeline & { load: LoudnessLoader }) {
  const t = useLanguage();
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const [requested, request] = createSignal(false);
  const [points, { refetch }] = createResource(requested, () =>
    props.load().catch(() => undefined),
  );

  return (
    <div class="inspect-loudness">
      <Button
        aria-expanded={open()}
        aria-controls={id}
        onClick={() => {
          setOpen(!open());
          if (open()) request(true);
        }}
      >
        {t("Loudness", "Sonie")} · LUFS
      </Button>
      <div id={id} hidden={!open()}>
        <Show when={open()}>
          <Show
            when={!points.loading}
            fallback={<p>{t("Computing loudness…", "Calcul de la sonie…")}</p>}
          >
            <Show
              when={points()}
              keyed
              fallback={
                <div class="inspect-line" role="status">
                  <p>{t("Loudness calculation failed.", "Le calcul de la sonie a échoué.")}</p>
                  <Button onClick={() => void refetch()}>{t("Retry", "Réessayer")}</Button>
                </div>
              }
            >
              {(data) => (
                <Show
                  when={data.length > 0}
                  fallback={
                    <p role="status">
                      {t(
                        "No loudness reading for this audio.",
                        "Aucune mesure de sonie disponible pour cet audio.",
                      )}
                    </p>
                  }
                >
                  <LoudnessCurve
                    points={data}
                    span={props.span}
                    cursor={props.cursor}
                    events={props.events}
                    playFrom={props.playFrom}
                  />
                </Show>
              )}
            </Show>
          </Show>
        </Show>
      </div>
    </div>
  );
}

function LoudnessCurve(props: Timeline & { points: InspectionLoudnessPoint[] }) {
  const t = useLanguage();
  let canvas!: HTMLCanvasElement;
  const width = usePlotWidth(() => canvas);
  const [hover, setHover] = createSignal<number>();
  const ceiling =
    Math.ceil(
      Math.max(0, ...props.points.map((p) => Math.max(p.momentary ?? 0, p.shortTerm ?? 0))) / 20,
    ) * 20;
  const ticks = Array.from({ length: 1 + (ceiling - floor) / 20 }, (_, i) => ceiling - i * 20);
  const at = (clientX: number) => {
    const box = canvas.getBoundingClientRect();
    return timeAt(clamp((clientX - box.left) / box.width, 0, 1), props.span);
  };
  const sample = createMemo(() => {
    const time = hover() ?? props.cursor;
    const i = props.points.findIndex((point) => point.time >= time);
    const before = props.points[i < 0 ? props.points.length - 1 : i - 1];
    const after = props.points[i];
    if (!before) return time === after?.time ? after : undefined;
    return after && after.time - time < time - before.time ? after : before;
  });

  createEffect(() => {
    if (!width()) return;
    const frame = canvasFrame(canvas);
    const { ctx, w, h, line, color } = frame;
    const y = (value: number) =>
      inset + ((ceiling - Math.max(value, floor)) / (ceiling - floor)) * (h - 2 * inset);
    for (const tick of ticks) line(0, y(tick), w, y(tick));
    const index = props.points.findIndex((point) => point.time >= props.span.start);
    for (const curve of curves) {
      ctx.beginPath();
      ctx.setLineDash([...curve.dash]);
      ctx.strokeStyle = color(curve.ink);
      ctx.lineWidth = 1.5;
      let connected = false;
      for (let i = Math.max(0, index - 1); index >= 0 && i < props.points.length; i++) {
        const point = props.points[i];
        const value = point[curve.field];
        const x = timeFraction(point.time, props.span) * w;
        if (value == null) connected = false;
        else if (connected) ctx.lineTo(x, y(value));
        else {
          ctx.moveTo(x, y(value));
          ctx.lineTo(x + 1, y(value));
          connected = true;
        }
        if (point.time > props.span.end) break;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    drawEvents(frame, props.span, props.events);
  });

  return (
    <>
      <div class="inspect-chart">
        <div class="inspect-axis inspect-loudness-axis" aria-hidden="true">
          <div>
            <For each={ticks}>
              {(tick, i) => (
                <span style={{ top: `${(i() / (ticks.length - 1)) * 100}%` }}>{tick}</span>
              )}
            </For>
          </div>
        </div>
        <div class="inspect-plot">
          <button
            type="button"
            class="inspect-loudness-hit"
            aria-label={t("Play from the loudness chart", "Écouter depuis la courbe de sonie")}
            onPointerMove={(event) => setHover(at(event.clientX))}
            onPointerLeave={() => setHover(undefined)}
            onClick={(event) => props.playFrom(event.detail ? at(event.clientX) : props.cursor)}
          >
            <canvas ref={canvas} aria-hidden="true" />
          </button>
          <div
            class="inspect-playhead"
            style={{ left: `${clamp(timeFraction(props.cursor, props.span), 0, 1) * 100}%` }}
          />
        </div>
      </div>
      <div class="inspect-line inspect-loudness-legend">
        <span>{seconds(sample()?.time ?? hover() ?? props.cursor, 2)}</span>
        <For each={curves}>
          {(curve) => (
            <span data-curve={curve.field}>
              {curve.duration} · {sample()?.[curve.field]?.toFixed(1) ?? "—"} LUFS
            </span>
          )}
        </For>
      </div>
    </>
  );
}
