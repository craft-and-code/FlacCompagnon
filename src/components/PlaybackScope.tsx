import { createSignal, Index } from "solid-js";
import { usePlaybackLevel } from "./usePlaybackLevel";
import "./PlaybackScope.css";

// About three seconds of history at the ~16 levels per second the audio
// callback sends.
const SAMPLES = 48;
// Music RMS mostly sits well below 0.3 of full scale, so a linear height
// would leave the scope nearly flat; the square root spreads quiet and loud
// passages over the whole box.
const shape = (level: number) => Math.sqrt(level);
// Each level is the RMS of the one ~10 ms audio buffer that happened to be
// playing when the meter was read, so a short gap between notes or a single
// late buffer reads as near-silence and left an empty dot in the strip. A bar
// never drops below this share of the one before it: a real fade or pause
// still sinks to the floor within about a second, but the strip stays whole.
const HOLD = 0.8;
const silence = () => Array.from({ length: SAMPLES }, () => 0);

/** A scrolling strip of the playing track's recent level, beside the transport. */
export function PlaybackScope(props: { requestId: number | null }) {
  const [history, setHistory] = createSignal(silence());
  usePlaybackLevel(
    () => props.requestId,
    (level) =>
      setHistory((h) => [...h.slice(1), Math.max(shape(level), (h[h.length - 1] ?? 0) * HOLD)]),
    () => setHistory(silence()),
  );
  return (
    <div class="playback-scope" aria-hidden="true">
      <Index each={history()}>
        {(value) => <span style={{ height: `${Math.max(2, value() * 100)}%` }} />}
      </Index>
    </div>
  );
}
