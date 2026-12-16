import { spectrum, locate, envelope } from "./signal";
import type { AnalysisRequest } from "./model";

type Work =
  | { peaks: true }
  | { audio: Float32Array[]; rate: number }
  | { id: number; request: AnalysisRequest };
let audio: Float32Array[];
let rate: number;
self.onmessage = ({ data }: MessageEvent<Work>) => {
  try {
    if ("audio" in data) {
      audio = data.audio;
      rate = data.rate;
      self.postMessage({ overview: envelope(audio, 0, audio[0].length, 2048) });
    } else if ("peaks" in data) {
      self.postMessage({ peaks: locate(audio, rate) });
    } else {
      const result = spectrum(audio, rate, data.request);
      self.postMessage(
        { id: data.id, spectrum: result },
        { transfer: [result.powers.buffer, result.mean.buffer] },
      );
    }
  } catch {
    self.postMessage({ error: true });
  }
};
