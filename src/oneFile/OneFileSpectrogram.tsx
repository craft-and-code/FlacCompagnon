import { Button } from "@phemios/ui";
import { AudioLines } from "lucide-solid";
import { For, Show, createSignal } from "solid-js";
import { Modal } from "../components/Modal";
import { fmtDuration } from "../format";
import { channels, initialView, type Channel } from "../inspection/model";
import { openingLine } from "../inspection/openingSteps";
import { FAST_FFT } from "../inspection/spectrogramPrefs";
import { SpectrumCanvas } from "../inspection/TrackPreview";
import type { useOneFileSpectrogram } from "./useOneFileSpectrogram";
import { FrequencyMarks } from "./FrequencyMarks";
import { GUIDES } from "./frequencyGuides";
import "./OneFileSpectrogram.css";

type OneFile = ReturnType<typeof useOneFileSpectrogram>;
const GUIDE_HELP =
  "Dashed reference lines: " +
  GUIDES.map((g) => `${g.hz / 1000} kHz, ${g.meaning}`).join("; ") +
  ". Landmarks only, not a verdict.";
const GUIDES_KEY = "oneFileGuides";

/** Whether the guide lines show, remembered across launches (on by default). */
function rememberedGuides() {
  const read = () => {
    try {
      return localStorage.getItem(GUIDES_KEY) !== "0";
    } catch {
      return true;
    }
  };
  const [on, setOn] = createSignal(read());
  const choose = (next: boolean) => {
    setOn(next);
    try {
      localStorage.setItem(GUIDES_KEY, next ? "1" : "0");
    } catch {
      /* storage disabled: the choice lasts until the window closes */
    }
  };
  return [on, choose] as const;
}
const CHANNEL_LABELS: Record<Channel, string> = { mix: "Mix", left: "L", right: "R" };

/** The start screen's corner button. It sits beside the drop zone, not in it,
 * so a click on the zone still chooses a folder. */
export function OneFileButton(props: { oneFile: OneFile; disabled?: boolean }) {
  return (
    <button
      type="button"
      class="one-file-button"
      disabled={props.disabled}
      title="Show the spectrogram of one file without analyzing it"
      onClick={() => void props.oneFile.pick()}
    >
      <AudioLines size={15} strokeWidth={1.8} aria-hidden="true" />
      One-file spectrogram…
    </button>
  );
}

/** One file's Fast spectrogram, and nothing else: no checks, no verdict. */
export function OneFileSpectrogram(props: { oneFile: OneFile; onAnalyze: (path: string) => void }) {
  const oneFile = props.oneFile;
  const [log, setLog] = createSignal(false);
  const [guides, chooseGuides] = rememberedGuides();
  const meta = () => {
    const v = oneFile.view();
    if (!v || v.sampleRate == null) return "";
    const rate = `${(v.sampleRate / 1000).toLocaleString("en", { maximumFractionDigits: 1 })} kHz`;
    const count = v.channels === 1 ? "mono" : `${v.channels} ch`;
    return [rate, count, fmtDuration(v.duration ?? 0)].join(" · ");
  };
  return (
    <Modal
      open={!!oneFile.view()}
      onClose={oneFile.close}
      innerClassName="modal-card one-file"
      title="One-file spectrogram"
    >
      <Show when={oneFile.view()}>
        {(v) => {
          const growing = () => oneFile.growing();
          const image = () =>
            v().spectrum ?? (v().channel === "mix" ? growing()?.spectrum : undefined);
          const rate = () => v().sampleRate ?? growing()?.sampleRate ?? 0;
          const duration = () => v().duration ?? growing()?.duration ?? 0;
          const view = () => {
            const base = initialView({ duration: duration(), sampleRate: rate() }, FAST_FFT);
            return { ...base, options: { ...base.options, log: log(), channel: v().channel } };
          };
          const caption = () => {
            const g = growing();
            if (!v().spectrum && g && v().channel === "mix")
              return `Computing (Fast) · ${Math.floor((100 * g.done) / g.spectrum.columns)}%`;
            return `Fast · ${CHANNEL_LABELS[v().channel]}`;
          };
          const waiting = () => v().error ?? openingLine(oneFile.stage() ?? { stage: "waiting" });
          return (
            <>
              <div class="one-file-head">
                <strong title={v().path}>{v().name}</strong>
                <span class="one-file-meta">{meta()}</span>
                <span class="one-file-spacer" />
                <div class="one-file-seg" role="group" aria-label="Channel">
                  <For each={channels}>
                    {(channel) => (
                      <button
                        type="button"
                        aria-pressed={v().channel === channel}
                        disabled={v().duration == null || (channel !== "mix" && v().channels === 1)}
                        onClick={() => void oneFile.chooseChannel(channel)}
                      >
                        {CHANNEL_LABELS[channel]}
                      </button>
                    )}
                  </For>
                </div>
                <div class="one-file-seg" role="group" aria-label="Frequency scale">
                  <button type="button" aria-pressed={!log()} onClick={() => setLog(false)}>
                    Linear
                  </button>
                  <button type="button" aria-pressed={log()} onClick={() => setLog(true)}>
                    Log
                  </button>
                </div>
                <div class="one-file-seg">
                  <button
                    type="button"
                    aria-pressed={guides()}
                    title={GUIDE_HELP}
                    onClick={() => chooseGuides(!guides())}
                  >
                    Lines
                  </button>
                </div>
              </div>
              <FrequencyMarks rate={rate()} log={log()} guides={guides()}>
                <div class="track-preview-plot one-file-plot">
                  <SpectrumCanvas
                    image={image}
                    redraw={() => growing()?.done}
                    view={view()}
                    rate={rate()}
                    duration={duration()}
                    cutoff={null}
                    caption={caption()}
                    waiting={waiting()}
                  />
                </div>
              </FrequencyMarks>
              <Show when={v().error && image()}>
                <p role="alert">{v().error}</p>
              </Show>
              <div class="one-file-foot">
                <span>No checks run on this file; it is not added to the list.</span>
                <span class="one-file-spacer" />
                <Button onClick={() => void oneFile.pick()}>Open another file…</Button>
                <Button
                  tone="primary"
                  onClick={() => {
                    const path = v().path;
                    oneFile.close();
                    props.onAnalyze(path);
                  }}
                >
                  Analyze this file
                </Button>
              </div>
            </>
          );
        }}
      </Show>
    </Modal>
  );
}
