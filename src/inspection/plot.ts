import { clamp, frequency, hz, position, seconds, visibleEvent, type Span } from "./geometry";
import type { Finding } from "./evidence";
import type { Channel, Options, Snapshot, Spectrum, Summary } from "./model";

// Signal intensity lookup tables are data palettes, independent of status colours.
const ramps: Record<Options["palette"], string[]> = {
  green: ["071010", "0c413b", "1b9c84", "7aefb3", "fafed1"],
  blue: ["070914", "12204c", "245cac", "45bde8", "e4fcff"],
  amber: ["0d0b09", "573110", "b96519", "f9c858", "fffbea"],
  violet: ["09091b", "3a1c66", "8448c3", "d493fc", "fff1fd"],
  blue_amber: ["050713", "18386d", "367fc5", "f2a64d", "fffbe1"],
  violet_amber: ["080712", "411059", "962268", "ef8641", "fff1b1"],
  blue_violet_amber: [
    "070810",
    "13112e",
    "352574",
    "7738b3",
    "d0509d",
    "fa8459",
    "ffd168",
    "fff7ce",
  ],
  legacy_intensity: ["040411", "271251", "731164", "c32752", "ec6327", "fed954", "fff9df"],
  mono: ["000000", "ffffff"],
};
/** The palette as a CSS gradient from loud (top) to silent (bottom), for a dB scale. */
export function paletteGradient(palette: Options["palette"]) {
  return "linear-gradient(to top, " + ramps[palette].map((v) => "#" + v).join(", ") + ")";
}
export function canvasFrame(canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    scale = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  return plotFrame(ctx, w, h, getComputedStyle(canvas));
}
export function plotFrame(ctx: CanvasRenderingContext2D, w: number, h: number, css: CSSStyleDeclaration) {
  ctx.font = "11px monospace";
  ctx.textBaseline = "middle";
  const color = (key: string) => css.getPropertyValue("--" + key).trim();
  function text(
    value: string,
    x: number,
    y: number,
    align: CanvasTextAlign = "left",
    ink = color("muted"),
  ) {
    ctx.fillStyle = ink;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  }
  function line(x: number, y: number, u: number, v: number, ink = color("border"), dashed = false) {
    ctx.strokeStyle = ink;
    ctx.setLineDash(dashed ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  return { ctx, w, h, text, line, color };
}
type Frame = ReturnType<typeof canvasFrame>;

export function drawEvents(frame: Frame, span: Span, events: Finding[], channel: Channel = "mix") {
  const { w, h, line, color, text, ctx } = frame;
  for (const event of events) {
    if (channel !== "mix" && event.channel && event.channel !== (channel === "left" ? 1 : 2))
      continue;
    const region = visibleEvent(span, event.time, event.length);
    if (!region) continue;
    const left = w * region.left;
    const ink = color(event.warning ? "warning" : "accent");
    if (event.length) {
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(left, 0, w * (region.right - region.left), h);
      ctx.globalAlpha = 1;
    }
    if (region.first >= 0) line(left, 0, left, h, ink, true);
    if (events.length === 1) {
      const box = ctx.measureText(event.title).width + 14;
      const start = clamp(left + 4, 0, Math.max(0, w - box));
      ctx.fillStyle = color("background");
      ctx.fillRect(start, 5, box, 21);
      text(event.title, start + 7, 16, "left", ink);
    }
  }
}

export function drawSpectrum(
  frame: Frame,
  result: Spectrum,
  view: Snapshot,
  rate: number,
  cutoff?: number | null,
) {
  const { ctx, w, h, line, text, color } = frame;
  const { options: o, band } = view;
  const { bins, columns, powers } = result;
  const scratch = document.createElement("canvas");
  scratch.width = columns;
  scratch.height = h;
  const pen = scratch.getContext("2d")!;
  const gradient = pen.createLinearGradient(0, 0, 256, 0);
  ramps[o.palette].forEach((value, i, ramp) =>
    gradient.addColorStop(i / (ramp.length - 1), "#" + value),
  );
  pen.fillStyle = gradient;
  pen.fillRect(0, 0, 256, 1);
  const lut = new Uint32Array(pen.getImageData(0, 0, 256, 1).data.buffer);
  const image = pen.createImageData(columns, h),
    pixels = new Uint32Array(image.data.buffer);
  const bin = (y: number) =>
    clamp(Math.round((frequency(y / h, band, o.log) * (bins - 1) * 2) / rate), 0, bins - 1);
  for (let y = 0; y < h; y++) {
    const lo = bin(y + 1),
      hi = bin(y);
    for (let i = 0; i < columns; i++) {
      let power = 0;
      for (let k = lo; k <= hi; k++) power = Math.max(power, powers[i * bins + k]);
      pixels[y * columns + i] =
        lut[
          clamp(
            Math.round(((10 * Math.log10(power) - o.floor) * 255) / (o.ceiling - o.floor)),
            0,
            255,
          )
        ];
    }
  }
  pen.putImageData(image, 0, 0);
  ctx.drawImage(scratch, 0, 0, w, h);
  if (cutoff && cutoff > band.low && cutoff < band.high - 10) {
    const y = h * position(cutoff, band, o.log);
    line(0, y, w, y, color("warning"), true);
    text(hz(cutoff), w - 6, clamp(y - 10, 10, h - 10), "right", color("warning"));
  }
}

export function drawMean(
  frame: Frame,
  result: Spectrum,
  view: Snapshot,
  rate: number,
  cutoff?: number | null,
) {
  const { ctx, w, h, text, line, color } = frame;
  const { options: o, band } = view;
  const { bins, mean } = result;
  const left = 34,
    right = w - 12,
    top = 12,
    bottom = h - 24;
  const freq = (x: number) => frequency(1 - (x - left) / (right - left), band, o.log);
  for (let i = 0; i <= 3; i++) {
    const y = top + ((bottom - top) * i) / 3;
    text(String(Math.round(o.ceiling - ((o.ceiling - o.floor) * i) / 3)), left - 5, y, "right");
    line(left, y, right, y);
  }
  const ticks = Math.max(2, Math.floor(w / 105));
  for (let i = 0; i <= ticks; i++) {
    const x = left + ((right - left) * i) / ticks;
    line(x, top, x, bottom);
    text(hz(freq(x)), x, h - 10, i === 0 ? "left" : i === ticks ? "right" : "center");
  }
  ctx.beginPath();
  for (let x = left; x <= right; x++) {
    const k = clamp(Math.round((freq(x) * 2 * (bins - 1)) / rate), 0, bins - 1);
    const y = clamp((o.ceiling - 10 * Math.log10(mean[k])) / (o.ceiling - o.floor), 0, 1);
    ctx.lineTo(x, top + y * (bottom - top));
  }
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color("success");
  ctx.stroke();
  ctx.lineTo(right, bottom);
  ctx.lineTo(left, bottom);
  ctx.closePath();
  ctx.fillStyle = color("success");
  ctx.globalAlpha = 0.085;
  ctx.fill();
  ctx.globalAlpha = 1;
  if (cutoff && cutoff > band.low && cutoff < band.high - 10) {
    const x = left + (right - left) * (1 - position(cutoff, band, o.log));
    line(x, top, x, bottom, color("warning"), true);
  }
}

export function drawWave(frame: Frame, lanes: Summary[], o: Options) {
  const { ctx, w, h, line, color, text } = frame;
  let sum = 0,
    peak = 0;
  lanes.forEach((lane, i) => {
    const { min, max, rms } = lane;
    const step = w / min.length;
    const height = h / lanes.length,
      center = height * (i + 0.5),
      gain = (height / 2 - 6) * o.gain;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, i * height, w, height);
    ctx.clip();
    const ink = color(i === 0 ? "wave" : "accent"),
      highlight = color("text"),
      warn = color("error");
    for (let x = 0; x < min.length; x++) {
      const level = Math.max(Math.abs(min[x]), Math.abs(max[x]));
      peak = Math.max(peak, level);
      sum += rms[x] ** 2;
      ctx.fillStyle = o.peaks && level >= 0.9997 ? warn : ink;
      ctx.fillRect(
        Math.floor(x * step),
        center - max[x] * gain,
        Math.ceil(step),
        Math.max(1, (max[x] - min[x]) * gain),
      );
      if (o.rms) {
        ctx.fillStyle = highlight;
        ctx.globalAlpha = 0.48;
        ctx.fillRect(
          Math.floor(x * step),
          center - rms[x] * gain,
          Math.ceil(step),
          2 * rms[x] * gain,
        );
        ctx.globalAlpha = 1;
      }
    }
    line(0, center, w, center, color("muted"));
    if (lanes.length > 1) text(i ? "R" : "L", 7, i * height + 12, "left", highlight);
    ctx.restore();
  });
  const rms = Math.sqrt(sum / (lanes[0].min.length * lanes.length));
  return { rms, crest: rms ? peak / rms : 0 };
}

export function timeTicks(view: Snapshot, width: number) {
  const { start, end } = view.span;
  const intervals = Math.max(1, Math.floor(width / 110));
  return Array.from({ length: intervals + 1 }, (_, i) =>
    seconds(
      start + ((end - start) * i) / intervals,
      end - start < 1 ? 4 : end - start < 10 ? 2 : 1,
    ),
  );
}
