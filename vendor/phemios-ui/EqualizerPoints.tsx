import { watchEqualizerValues } from "./equalizer-lifecycle";
import { For, Show, Index, onCleanup } from "solid-js";
import { formatEqualizerNumber as number, type EqView } from "./equalizer-view";
import { PointDrag, plotPosition, pointerPosition } from "./equalizer-geometry";
interface Props {
  view: EqView;
  channel: number;
  disabled: boolean;
  label: (key: string) => string;
  begin: () => number | null;
  point: (id: number, request: Record<string, unknown>) => void;
  end: (id: number, cancel: boolean) => void;
  key: (request: Record<string, unknown>) => void;
}
/** Pointer capture and keyboard events only. Parameter mapping and constraints live in Aède. */
export function EqualizerPoints(props: Props) {
  let active: {
    id: number;
    pointer: number;
    node: SVGCircleElement;
    band: number;
    channel: number;
    moved: boolean;
    lastAt: number;
    last: { x: number; y: number } | null;
    drag: PointDrag;
    width: "center" | "left" | "right";
  } | null = null;
  const finish = (cancel: boolean) => {
    const current = active;
    if (!current) return;
    active = null;
    props.end(current.id, cancel);
    if (current.node.hasPointerCapture(current.pointer))
      current.node.releasePointerCapture(current.pointer);
  };
  onCleanup(() => finish(true));
  watchEqualizerValues([() => props.channel], () => finish(true));
  const position = (event: PointerEvent & { currentTarget: SVGCircleElement }, force = false) => {
    const current = active;
    if (!current || event.pointerId !== current.pointer) return;
    const p = pointerPosition(current.node, event.clientX, event.clientY);
    if (!p) return;
    const handle = props.view.handles?.[current.channel]?.find((h) => h.band === current.band);
    if (!handle) return;
    if (
      !current.moved &&
      current.last &&
      Math.hypot(p.x - current.last.x, p.y - current.last.y) < 0.004
    )
      return;
    if (!force && performance.now() - current.lastAt < 40) return;
    const coordinates = current.drag.position(p);
    if (coordinates.x === undefined && coordinates.y === undefined) return;
    current.lastAt = performance.now();
    current.moved = true;
    current.last = p;
    props.point(current.id, {
      action: handle.curve_y !== undefined ? "equalizer_curve_point" : "equalizer_point",
      channel: current.channel,
      band: current.band,
      position:
        current.width === "center"
          ? coordinates
          : { q_x: coordinates.x, q_right: current.width === "right" },
    });
  };
  return (
    <Index each={props.view.handles?.[props.channel] ?? []}>
      {(handle) => {
        const band = () => props.view.response.channels[props.channel]?.bands[handle().band];
        const title = () =>
          `${props.label("Band")} ${handle().band + 1}: ${number(band()?.frequency_hz)} Hz, ${number(band()?.gain_db)} dB, Q ${number(band()?.q)}${handle().clipped ? ` · ${props.label("Outside displayed frequency range")}` : ""}`;
        return (
          <>
            <Show when={handle().q_left != null && handle().q_right != null}>
              <path
                class="equalizer-q-guide"
                d={`M${plotPosition(handle().x, handle().curve_y ?? handle().y).x},${plotPosition(handle().x, handle().curve_y ?? handle().y).y + 6}v10M${plotPosition(handle().q_left!, handle().y).x},${plotPosition(handle().x, handle().curve_y ?? handle().y).y + 16}H${plotPosition(handle().q_right!, handle().y).x}`}
              />
            </Show>
            <For each={["center", "left", "right"] as const}>
              {(width) => {
                const x = () =>
                  width === "center"
                    ? handle().x
                    : width === "left"
                      ? handle().q_left
                      : handle().q_right;
                const endpointTitle = () =>
                  width === "center" ? title() : `${props.label("Q width")} ${width}: ${title()}`;
                return (
                  <Show when={x() != null}>
                    <circle
                      class={width === "center" ? "equalizer-point" : "equalizer-q-width"}
                      classList={{
                        "equalizer-point-inactive":
                          !props.view.equalizer.enabled || !band()?.enabled,
                        "equalizer-point-clipped": handle().clipped,
                      }}
                      cx={plotPosition(x() ?? handle().x, handle().curve_y ?? handle().y).x}
                      cy={
                        plotPosition(handle().x, handle().curve_y ?? handle().y).y +
                        (width === "center" ? 0 : 16)
                      }
                      r={width === "center" ? "6" : "4"}
                      role="button"
                      tabindex={props.disabled ? -1 : 0}
                      aria-disabled={props.disabled}
                      aria-label={endpointTitle()}
                      aria-keyshortcuts={[
                        ...(width !== "center"
                          ? ["ArrowUp", "ArrowDown", "Shift+ArrowUp", "Shift+ArrowDown"]
                          : []),
                        ...(width === "center" && handle().move_x
                          ? ["ArrowLeft", "ArrowRight", "Shift+ArrowLeft", "Shift+ArrowRight"]
                          : []),
                        ...(width === "center" && handle().move_y
                          ? ["ArrowUp", "ArrowDown", "Shift+ArrowUp", "Shift+ArrowDown"]
                          : []),
                        ...(handle().adjust_q
                          ? [
                              "Alt+ArrowUp",
                              "Alt+ArrowDown",
                              "Shift+Alt+ArrowUp",
                              "Shift+Alt+ArrowDown",
                            ]
                          : []),
                        "Escape",
                      ].join(" ")}
                      onPointerDown={(event) => {
                        if (props.disabled || event.button !== 0 || active) return;
                        const id = props.begin();
                        if (id === null) return;
                        event.preventDefault();
                        event.currentTarget.focus({ preventScroll: true });
                        event.currentTarget.setPointerCapture(event.pointerId);
                        active = {
                          id,
                          pointer: event.pointerId,
                          node: event.currentTarget,
                          band: handle().band,
                          channel: props.channel,
                          moved: false,
                          lastAt: 0,
                          last: pointerPosition(event.currentTarget, event.clientX, event.clientY),
                          width,
                          drag: new PointDrag(
                            width === "center"
                              ? { ...handle(), y: handle().curve_y ?? handle().y }
                              : {
                                  x: x() ?? handle().x,
                                  y: handle().curve_y ?? handle().y,
                                  move_x: true,
                                  move_y: false,
                                },
                            pointerPosition(event.currentTarget, event.clientX, event.clientY) ??
                              handle(),
                          ),
                        };
                      }}
                      onPointerMove={(event) => {
                        if (active && event.pointerId === active.pointer) {
                          event.preventDefault();
                          position(event);
                        }
                      }}
                      onPointerUp={(event) => {
                        if (active?.pointer !== event.pointerId) return;
                        position(event, true);
                        finish(false);
                      }}
                      onPointerCancel={(event) => {
                        if (active?.pointer === event.pointerId) finish(true);
                      }}
                      onLostPointerCapture={(event) => {
                        if (active?.pointer === event.pointerId) finish(true);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Escape" && active) {
                          event.preventDefault();
                          finish(true);
                          return;
                        }
                        if (
                          props.disabled ||
                          active ||
                          event.ctrlKey ||
                          event.metaKey ||
                          !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
                        )
                          return;
                        event.preventDefault();
                        const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
                        const adjustQ = event.altKey || width !== "center";
                        const allowed = adjustQ
                          ? vertical && handle().adjust_q
                          : vertical
                            ? handle().move_y
                            : handle().move_x;
                        if (!allowed) return;
                        props.key({
                          action:
                            handle().curve_y !== undefined
                              ? "equalizer_curve_point"
                              : "equalizer_point",
                          channel: props.channel,
                          band: handle().band,
                          key: event.key,
                          fine: event.shiftKey,
                          adjust_q: adjustQ,
                        });
                      }}
                    >
                      <title>{endpointTitle()}</title>
                    </circle>
                  </Show>
                );
              }}
            </For>
          </>
        );
      }}
    </Index>
  );
}
