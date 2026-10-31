import { render } from "solid-js/web";
import { EqualizerPoints } from "../vendor/phemios-ui/EqualizerPoints";
import type { EqView, PointHandle } from "../vendor/phemios-ui/equalizer-view";
/** Synthetic UI projection; real coefficient/parameter policies are exercised in Aède. */
export function mountPoints(
  element: HTMLElement,
  points: unknown[],
  ends: unknown[],
  keys: unknown[],
  axes: Partial<PointHandle> = {},
) {
  const view = {
    equalizer: { enabled: true },
    handles: [
      [
        {
          band: 0,
          x: 1,
          y: 0.4375,
          move_x: true,
          move_y: true,
          adjust_q: true,
          clipped: true,
          ...axes,
        },
      ],
    ],
    response: { channels: [{ bands: [{ enabled: true, frequency_hz: 30000, gain_db: 3, q: 1 }] }] },
  } as EqView;
  return render(
    () => (
      <svg>
        <EqualizerPoints
          view={view}
          channel={0}
          disabled={false}
          label={(text) => text}
          begin={() => 1}
          point={(id, request) => points.push([id, request])}
          end={(id, cancel) => ends.push([id, cancel])}
          key={(request) => keys.push(request)}
        />
      </svg>
    ),
    element,
  );
}
