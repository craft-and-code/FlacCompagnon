import type { AnalysisRequest, Peaks, Spectrum, Summary } from "./model";

/** Overview columns retain extremes so an isolated impulse is visible even on a long track. */
export function envelope(
  audio: Float32Array[],
  start: number,
  end: number,
  width: number,
): Summary {
  end = Math.min(end, audio[0]?.length ?? 0);
  width = Math.min(width, Math.max(0, end - start));
  let energy = 0;
  const min = new Float32Array(width),
    max = new Float32Array(width),
    rms = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const from = start + Math.floor((x * (end - start)) / width),
      to = start + Math.floor(((x + 1) * (end - start)) / width);
    let lo = Infinity,
      hi = -Infinity,
      squares = 0;
    for (const channel of audio) {
      for (let i = from; i < to; i++) {
        const s = channel[i] ?? 0;
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
        squares += s * s;
      }
    }
    min[x] = lo;
    max[x] = hi;
    energy += squares;
    rms[x] = Math.sqrt(squares / ((to - from) * audio.length));
  }
  return { min, max, rms, meanSquare: energy / Math.max(1, (end - start) * audio.length) };
}

/** Same 4× Blackman-windowed sinc as core/src/analysis/truepeak.rs, normalized per phase. */
function coefficients() {
  const taps = Float32Array.from({ length: 48 }, (_, i) => {
    const a = (2 * Math.PI * i) / 47,
      x = ((i - 23.5) * Math.PI) / 4;
    return (Math.sin(x) / x) * (0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a));
  });
  for (let p = 0; p < 4; p++) {
    let sum = 0;
    for (let i = p; i < 48; i += 4) sum += taps[i];
    for (let i = p; i < 48; i += 4) taps[i] /= sum;
  }
  return taps;
}

/** The report carries clip counts but no sample offsets. Locate those on the decoded audio. */
export function locate(audio: Float32Array[], rate: number): Peaks {
  const taps = coefficients();
  const result: Peaks = { peak: 0, time: 0, channel: 1, truePeak: 0, count: 0, clips: [] };
  audio.forEach((samples, index) => {
    const channel = index + 1;
    let run = 0;
    const history = new Float32Array(24);
    for (let i = 0; i < samples.length + 11; i++) {
      const s = samples[i] ?? 0;
      const abs = Math.abs(s);
      if (abs >= 0.9997) run++;
      else {
        if (run >= 3) {
          result.count++;
          if (result.clips.length < 256)
            result.clips.push({ start: (i - run) / rate, end: i / rate, channel });
        }
        run = 0;
      }
      result.peak = Math.max(result.peak, abs);
      // Mirror a 12-sample ring so the inner FIR needs no allocations or modulo.
      const offset = 11 - (i % 12);
      history[offset] = history[offset + 12] = s;
      for (let p = 0; p < 4; p++) {
        let v = 0;
        for (let k = 0; k < 12; k++) v += history[offset + k] * taps[k * 4 + p];
        if (Math.abs(v) > result.truePeak) {
          result.truePeak = Math.abs(v);
          result.channel = channel;
          result.time = Math.max(0, Math.min(samples.length, i + (p - 23.5) / 4)) / rate;
        }
      }
    }
  });
  result.clips.sort((a, b) => a.start - b.start);
  return result;
}

/** Pack L + iR in one transform. Pair mirrored bins to average power without cancelling antiphase stereo. */
export function spectrum(
  audio: Float32Array[],
  rate: number,
  request: AnalysisRequest,
  columns = 768,
  progress?: (spectrum: Spectrum, done: number) => void,
): Spectrum {
  const { fft: n, window, channel, start, end } = request;
  const left = audio[channel === "right" ? 1 : 0] ?? audio[0],
    right = channel === "mix" ? audio[1] : undefined;
  const bins = n / 2 + 1;
  const powers = new Float32Array(columns * bins),
    mean = new Float32Array(bins);
  const re = new Float64Array(n),
    im = new Float64Array(n),
    cos = new Float64Array(n / 2),
    sin = new Float64Array(n / 2);
  const win = new Float64Array(n),
    rev = new Uint16Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    if (i < n / 2) {
      cos[i] = Math.cos(a);
      sin[i] = -Math.sin(a);
    }
    rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? n >> 1 : 0);
    win[i] =
      window === "Hamming"
        ? 0.54 - 0.46 * Math.cos(a)
        : window === "Hann"
          ? 0.5 - 0.5 * Math.cos(a)
          : 0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a);
    sum += win[i];
  }
  const result = { powers, mean, columns, bins };
  const factor = 4 / (sum * sum);
  let last = 0;
  for (let x = 0; x < columns; x++) {
    const mid = Math.round(rate * (start + ((end - start) * (x + 0.5)) / columns));
    for (let i = 0; i < n; i++) {
      const j = mid + i - n / 2;
      re[rev[i]] = (left[j] ?? 0) * win[i];
      im[rev[i]] = (right?.[j] ?? 0) * win[i];
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2,
        step = n / size;
      for (let base = 0; base < n; base += size) {
        for (let index = 0, tw = 0; index < half; index++, tw += step) {
          const i = base + index,
            j = i + half;
          const r = re[j] * cos[tw] - im[j] * sin[tw];
          const q = re[j] * sin[tw] + im[j] * cos[tw];
          re[j] = re[i] - r;
          im[j] = im[i] - q;
          re[i] += r;
          im[i] += q;
        }
      }
    }
    for (let k = 0; k < bins; k++) {
      const mirrored = (n - k) % n;
      let energy = re[k] * re[k] + im[k] * im[k];
      if (right) energy = (energy + re[mirrored] * re[mirrored] + im[mirrored] * im[mirrored]) / 4;
      const value = energy * factor * (k === 0 || k === n / 2 ? 0.25 : 1);
      powers[x * bins + k] = value;
      mean[k] += value / columns;
    }
    if (progress && x + 1 < columns && (!x || performance.now() - last >= 80)) {
      progress(result, x + 1);
      last = performance.now();
    }
  }
  return result;
}
