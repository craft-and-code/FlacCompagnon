import * as api from "../api";
import type { AnalysisRequest, Spectrum } from "./model";
import { previewStream, type GrowingPreview } from "./previewStream";

export type TransformJob = {
  result: Promise<Spectrum>;
  growing?: () => GrowingPreview | undefined;
};

/** A completed transform is reusable only while its inspection still matches the file. */
export function reuseSpectrum(id: number, spectrum: Spectrum | Promise<Spectrum>): TransformJob {
  const result = Promise.resolve(spectrum).then(async (completed) => {
    await api.verifyInspectionSource(id);
    return completed;
  });
  return { result };
}

function unpack(buffer: ArrayBuffer, fft: number): Spectrum {
  const bins = fft / 2 + 1;
  const powers = new Float32Array(buffer);
  const columns = powers.length / bins;
  if (!Number.isInteger(columns) || !columns) throw Error("Incomplete spectrum");
  const mean = new Float32Array(bins);
  for (let i = 0; i < powers.length; i += bins) {
    for (let k = 0; k < bins; k++) mean[k] += powers[i + k] / columns;
  }
  return { powers, bins, columns, mean };
}

/** Share one transform and its progress. Only a complete, accepted result may enter the cache. */
export function transformSpectrum(id: number, request: AnalysisRequest, fast: boolean): TransformJob {
  const stream = previewStream();
  const result = api.inspectionSpectrum(id, request, fast, stream.channel).then(async (bytes) => {
    if (bytes?.byteLength) {
      stream.discard();
      return unpack(bytes, request.fft);
    }
    stream.opened();
    return stream.complete.catch(async () =>
      unpack(await api.inspectionSpectrum(id, request, fast), request.fft),
    );
  }).catch((error) => {
    stream.discard();
    throw error;
  });
  return { result, growing: stream.growing };
}
