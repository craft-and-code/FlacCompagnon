import type { Driver } from "./driver";
import type { Snapshot } from "./model";
import { position, seconds, hz } from "./geometry";
import { drawWave, plotFrame } from "./plot";

export type Capture = {
  plot: HTMLCanvasElement;
  average: HTMLCanvasElement;
  finding?: string;
  loadWaveform: ReturnType<Driver["signal"]>["loadWaveform"];
};

/** Export the same raster plus time and frequency anchors. Never serialize the report or paths. */
export async function capture({ plot, average, finding, loadWaveform }: Capture, name: string, view: Snapshot) {
  const { options, span, notes, band } = view;
  const spectrum = options.graph === "spectrum";
  const canvas = document.createElement("canvas");
  const w = 1200,
    h = Math.round((w * plot.height) / plot.width);
  const x = (time: number) => 64 + (w * (time - span.start)) / (span.end - span.start);
  const y = (frequency: number) => 110 + h * position(frequency, band, options.log);
  const subtitle = spectrum
    ? [
        "FFT " + options.fft,
        options.window,
        options.palette,
        options.log ? "log" : "linear",
        options.floor + " … " + options.ceiling + " dBFS",
      ]
    : [options.split ? "L/R" : "Mix", "×" + options.gain, options.rms ? "RMS" : "PCM"];
  const footer = 110 + h + 48;
  const waveHeight = options.split && options.channel === "mix" ? 160 : 100;
  const waveSection = spectrum ? waveHeight + 48 : 0;
  const profile = spectrum ? 210 : 0;
  const notesTop = footer + profile + waveSection;
  canvas.width = w + 100;
  canvas.height = notesTop + notes.length * 28 + 40;
  const ctx = canvas.getContext("2d")!,
    styles = getComputedStyle(plot);
  const color = (key: string) => styles.getPropertyValue("--" + key).trim();
  ctx.fillStyle = color("background");
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = "bold 23px sans-serif";
  ctx.fillStyle = color("text");
  ctx.fillText(name, 64, 36, w);
  ctx.font = "16px monospace";
  ctx.fillStyle = color("muted");
  ctx.fillText(
    ["FlacCompagnon", ...subtitle, options.channel, finding].filter(Boolean).join(" · "),
    64,
    72,
    w,
  );
  ctx.drawImage(plot, 64, 110, w, h);
  ctx.fillText(seconds(span.start, 4), 64, footer - 18);
  ctx.fillText(seconds(span.end, 4), w - 40, footer - 18);
  if (spectrum) {
    ctx.fillText(hz(band.high), 64, 102);
    ctx.fillText(hz(band.low), w - 40, 102);
    ctx.drawImage(average, 64, footer, w, profile);
  }
  ctx.lineWidth = 2;
  notes.forEach((note, i) => {
    const ink = color(note.ink);
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    const label =
      i +
      1 +
      " · " +
      seconds(note.start, 4) +
      (note.end > note.start ? "–" + seconds(note.end, 4) : "") +
      (note.low != null
        ? " · " + hz(note.low) + (note.high !== note.low ? "–" + hz(note.high!) : "")
        : "") +
      " · " +
      note.text;
    ctx.fillText(label, 64, notesTop + 24 + i * 28, w);
    if (note.end < span.start || note.start > span.end) return;
    const left = x(note.start),
      top = spectrum && note.high != null ? y(note.high) : 110;
    const bottom = spectrum && note.low != null ? y(note.low) : 110 + h;
    ctx.save();
    ctx.beginPath();
    ctx.rect(64, 110, w, h);
    ctx.clip();
    if (note.start === note.end) {
      const tip = spectrum && note.high != null ? top : 110 + (note.waveY ?? 0.18) * h;
      ctx.fillRect(left - 1, 110, 2, h);
      ctx.beginPath();
      ctx.arc(left, tip - 12, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color("background");
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1), left, tip - 7);
    } else {
      ctx.strokeRect(left, top, x(note.end) - left, bottom - top);
      ctx.fillText(String(i + 1), left + 6, top + 18);
    }
    ctx.restore();
  });
  if (spectrum) {
    // Copy the live canvases before awaiting PCM envelopes: the user can change the view while saving.
    const lanes = await loadWaveform(span, options);
    if (!lanes.length) throw Error("Waveform unavailable");
    const top = footer + profile + 28;
    ctx.fillStyle = color("muted");
    ctx.fillText("Waveform", 64, top - 8);
    ctx.save();
    ctx.translate(64, top);
    drawWave(plotFrame(ctx, w, waveHeight, styles), lanes, options);
    ctx.restore();
  }
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error())), "image/png"),
  );
}
