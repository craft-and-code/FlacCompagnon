import { analysisWasRun, DIGITAL_SILENCE, isDsdFormat } from "../format";
import type { TagSet } from "../types";
import type { Track } from "./evidence";

type Quality = "cd" | "hires" | "lossy" | "dsd" | "other" | "unknown";
type Evidence = "consistent" | "transcode" | "resolution" | "unchecked";
type Claim = {
  quality?: Quality | "lossless";
  bits?: number;
  rate?: number;
  codec?: string;
  label: string;
};
const lossyFormats = /^(AAC(?:\/MP4)?|MP[123]|OPUS|VORBIS|SPEEX|MUSEPACK|ADPCM|A-LAW|MU-LAW)$/i;

/** Classify the current encoding using the decoder's format or codec label. */
export function audioEncoding(track: Track): "lossy" | "lossless" | "pcm" | undefined {
  if (track.error) return undefined;
  const name = (track.codec ?? track.format).toUpperCase();
  if (track.detections?.lossy || lossyFormats.test(name)) return "lossy";
  if (name === "PCM") return "pcm";
  if (name === "WAVPACK" && (track.declared_bits ?? 0) > 0) return "lossless";
  if (name === "FLAC" || name === "ALAC" || name === "APE") return "lossless";
}

/** An imported badge is usable only when the report supplies it as text. */
export function reportedQualityBadge(track: Track): string | undefined {
  return typeof track.badge === "string" ? track.badge.trim() || undefined : undefined;
}

/** Present the format declared by the decoder separately from the evidence about its source. */
export function sourceQuality(track: Track): { quality: Quality; evidence: Evidence } {
  const { detections, sample_rate: rate, declared_bits: bits } = track;
  if (track.error || detections?.summary === DIGITAL_SILENCE)
    return { quality: "unknown", evidence: "unchecked" };
  if (audioEncoding(track) === "lossy")
    return { quality: "lossy", evidence: "consistent" };

  const dsd = isDsdFormat(track.format);
  // Use the PCM Hi-Res threshold already used for the Rust quality badge.
  const quality = dsd
    ? "dsd"
    : (rate ?? 0) > 48_000 || (bits ?? 0) > 16
      ? "hires"
      : rate === 44_100 && bits === 16 && track.channels === 2
        ? "cd"
        : rate && rate > 0
          ? "other"
          : "unknown";
  if (!analysisWasRun(track, "authenticity")) return { quality, evidence: "unchecked" };
  if (detections?.transcoding) return { quality, evidence: "transcode" };
  if (detections?.upsampling || detections?.upscaling) return { quality, evidence: "resolution" };
  const badge = reportedQualityBadge(track) ?? "";
  const supported =
    detections?.summary === "Clean" &&
    (dsd
      ? /^DSD\d+$/i.test(badge)
      : track.lattice_score != null || /^Hi-Res/.test(badge));
  return { quality, evidence: supported ? "consistent" : "unchecked" };
}

function rateInHz(value: string) {
  const match = /^(\d+(?:[.,]\d+)?)\s*(k?hz)?$/i.exec(value.trim());
  if (!match?.[1]) return undefined;
  const rate = Number(match[1].replace(",", "."));
  const hz = Math.round(rate * (match[2]?.toLowerCase() === "khz" ? 1000 : 1));
  return hz >= 8_000 && hz <= 50_000_000 ? hz : undefined;
}

function tagClaim(key: string, value: string): Claim | undefined {
  const label = value.trim();
  if (!label || label.length > 64) return;
  if (key === "SAMPLERATE") {
    const rate = rateInHz(label);
    if (rate) return { rate, label };
  }
  if (key === "BITDEPTH" || key === "BITSPERSAMPLE") {
    const match = /^(\d{1,2})(?:\s*[- ]?\s*bits?)?$/i.exec(label);
    if (match && Number(match[1]) > 0) return { bits: Number(match[1]), label };
  }
  if (!["QUALITY", "AUDIOQUALITY", "RESOLUTION", "AUDIORESOLUTION"].includes(key)) return;
  const resolution =
    /^(\d{1,2})(?:\s*[- ]?\s*bits?)?\s*[\/×x]\s*(\d+(?:[.,]\d+)?\s*(?:k?hz)?)$/i.exec(label);
  if (resolution?.[2] && Number(resolution[1]) > 0) {
    const raw = resolution[2].trim();
    const rate = rateInHz(
      /[a-z]/i.test(raw) || Number(raw.replace(",", ".")) >= 8_000 ? raw : raw + " kHz",
    );
    if (rate) return { bits: Number(resolution[1]), rate, label };
  }
  const name = label.toLowerCase().replace(/[-_ ]+/g, "");
  if (name === "cd" || name === "cdquality") return { quality: "cd", label };
  if (name === "hires" || name === "highresolution") return { quality: "hires", label };
  if (name === "lossless" || name === "sansperte") return { quality: "lossless", label };
  if (name === "lossy" || name === "avecperte") return { quality: "lossy", label };
  if (lossyFormats.test(label))
    return { quality: "lossy", codec: label.toUpperCase(), label };
  if (/^dsd\d*$/.test(name)) {
    const rate = Number(name.slice(3)) * 44_100;
    return rate ? { quality: "dsd", rate, label } : { quality: "dsd", label };
  }
}

/** A tag can claim format or resolution; its wording alone never establishes provenance. */
export function compareQualityTags(track: Track, tags?: Pick<TagSet, "extra"> | null) {
  const claims = tags?.extra
    .map(([key, value]) => tagClaim(key.toUpperCase().replace(/[^A-Z]/g, ""), value))
    .filter((claim): claim is Claim => claim != null);
  if (!claims?.length) return;
  const { quality, evidence } = sourceQuality(track);
  let matches = true;
  let complete = quality !== "unknown";
  for (const claim of claims) {
    if (claim.quality === "lossless") {
      if (quality === "lossy") matches = false;
      else if (evidence !== "consistent") complete = false;
    } else if (claim.quality && quality !== "unknown") {
      if (claim.quality !== quality) matches = false;
    }
    if (claim.codec && claim.codec !== (track.codec ?? track.format).split("/")[0]?.toUpperCase())
      matches = false;
    if (claim.bits != null) {
      if (!track.declared_bits) complete = false;
      else if (claim.bits !== track.declared_bits) matches = false;
      else if (
        analysisWasRun(track, "bit-depth") &&
        track.real_bit_depth &&
        track.real_bit_depth !== claim.bits &&
        track.detections?.upscaling
      )
        matches = false;
    }
    if (claim.rate != null) {
      if (!track.sample_rate) complete = false;
      else if (claim.rate !== track.sample_rate) matches = false;
    }
  }
  return {
    label: [...new Set(claims.map((claim) => claim.label))].join(" · "),
    match:
      track.error || quality === "unknown"
        ? "unverified"
        : !matches
          ? "differs"
          : complete && evidence === "consistent"
            ? "matches"
            : "unverified",
  } as const;
}
