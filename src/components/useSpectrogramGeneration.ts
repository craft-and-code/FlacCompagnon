import { createSignal, type Accessor } from "solid-js";
// Generate Spectrograms: one PNG per listed track, in display order. Failures
// are kept for a dismissible report rather than a toast, since there can be many.
import * as api from "../api";
import type { WithPreview } from "../inspection/previewStream";
import type { SpectrogramColor, SpectrogramSize } from "../types";

interface Options {
  withPreview: WithPreview;
  busy: Accessor<boolean>;
  paths: () => string[];
  start: (label: string) => void;
  finish: () => Promise<void>;
  onToast: (message: string) => void;
}

export interface SpectrogramBatchReport {
  message: string;
  errors: string[];
  directories: string[];
}

export function useSpectrogramGeneration(options: Options) {
  const [report, setReport] = createSignal<SpectrogramBatchReport | null>(null);
  const generate = async (size?: SpectrogramSize, color?: SpectrogramColor) => {
    const paths = options.paths();
    if (options.busy() || paths.length === 0) return;
    setReport(null);
    options.start(
      size === "full" ? "Rendering full-size spectrograms…" : "Rendering spectrograms…",
    );
    try {
      const s = await options.withPreview((channel) =>
        api.generateSpectrograms(paths, size, color, channel),
      );
      const failures = s.failed ? ` (${s.failed} failed)` : "";
      const message = s.cancelled
        ? `Spectrograms cancelled — ${s.rendered}/${s.total} rendered${failures}.`
        : `Rendered ${s.rendered}/${s.total} spectrograms${failures}.`;
      if (s.errors.length > 0) {
        setReport({ message, errors: s.errors, directories: s.spectrogram_dirs });
      } else {
        options.onToast(message);
      }
    } catch (e) {
      setReport({
        message: "Spectrogram generation could not finish.",
        errors: [String(e)],
        directories: [],
      });
    } finally {
      await options.finish();
    }
  };
  return {
    generate,
    get report() {
      return report();
    },
    dismiss: () => setReport(null),
  };
}
