import { listen } from "@tauri-apps/api/event";
import { DspFeedback, createDspFeedback, type DspEvent } from "@phemios/ui";
/** Native event wiring only; owner retirement, parsing and rendering are common. */
export function PlaybackDspFeedback(props: { requestId: number | null; active: boolean }) {
  const feedback = createDspFeedback(
    () => props.requestId,
    () => props.active,
    (receive) => listen<DspEvent>("playback://level", (event) => receive(event.payload)),
  );
  return (
    <DspFeedback evidence={feedback.evidence()} value={feedback.value()} error={feedback.error()} />
  );
}
