import { analysisWasRun, measuredClipping, measuredDiscontinuity } from "../format";
import type { FileAnalysis, FlacMd5Status } from "../types";
import type { Peaks, Translator, Options } from "./model";
import { db, hz, seconds } from "./geometry";

export type Finding = {
  title: string;
  detail: string;
  help: string;
  graph: Options["graph"];
  time?: number | undefined;
  length?: number | undefined;
  channel?: number | undefined;
  clip?: boolean;
  warning?: boolean;
  /// A mastering or production remark.
  minor?: boolean;
  click?: boolean;
  level?: boolean;
};
export type Track = Partial<FileAnalysis> & Pick<FileAnalysis, "file_name" | "format">;

/** Older web reports stored the FLAC verification as a flat state. */
export function reportedFlacMd5(track: Track): FlacMd5Status | undefined {
  if (!analysisWasRun(track, "flac-md5")) return;
  const status = track.flac_md5;
  const legacyState = track.analyses_run == null && "md5_state" in track ? track.md5_state : undefined;
  const state = status?.state ?? legacyState;
  switch (state) {
    case "Match":
    case "Mismatch":
    case "NoSignature":
    case "Present":
      return { state };
    case "Error":
      return { state, detail: status?.state === "Error" && typeof status.detail === "string" ? status.detail : "" };
  }
}

export function signatureLabel(file: Track | undefined, t: Translator) {
  const d = file?.detections;
  const signatures = d?.transcoding && d.transcode_signatures;
  if (!signatures) return undefined;
  const { mp3, aac } = signatures;
  const prefix = mp3 ? "MP3 + " : "";
  switch (aac) {
    case "stable": return prefix + "AAC (stable)";
    case "uncertain": return prefix + t("AAC (uncertain)", "AAC (incertain)");
    case "unverified": return prefix + t("AAC (unverified)", "AAC (non vérifié)");
    default: return mp3 ? t("Possible MP3 source", "Source MP3 possible") : undefined;
  }
}

export function findings(file: Track | undefined, peaks: Peaks | undefined, t: Translator) {
  const list: Finding[] = [];
  const entire = t("Entire track", "Toute la piste");
  const source = file?.detections;
  const cut = file?.cutoff_hz;
  if (source?.transcoding || source?.lossy)
    list.push({
      title: t("Lossy encoding", "Compression avec perte"),
      detail: signatureLabel(file, t) ?? entire,
      graph: "spectrum",
      warning: true,
      help: t(
        "Codec evidence applies to the whole track. A frequency cutoff alone cannot identify an encoder.",
        "L’indice de compression concerne la piste entière. Une coupure seule ne permet pas de reconnaître le codec.",
      ),
    });
  if (source?.upscaling || source?.upsampling)
    list.push({
      title: t("Check resolution", "Résolution à vérifier"),
      detail: source.upsampling && cut ? hz(cut) : entire,
      graph: "spectrum",
      warning: true,
      help: t(
        "Compare effective bandwidth and bit depth with the declared resolution.",
        "Comparez la bande passante et la précision effective au format annoncé.",
      ),
    });
  const clip = peaks?.clips[0];
  const count = peaks?.count ?? (file ? measuredClipping(file)?.clip_events : undefined);
  if (count)
    list.push({
      title: t("Clipping", "Écrêtage"),
      detail: count + " ×" + (clip ? " · " + seconds(clip.start, 4) : ""),
      graph: "waveform",
      time: clip?.start,
      channel: clip?.channel,
      clip: true,
      warning: true,
      help: t(
        "Flattened peaks can introduce distortion. Compare the attack on both channels.",
        "Les sommets aplatis peuvent introduire une distorsion. Comparez l’attaque sur les deux canaux.",
      ),
    });
  for (const key of ["clicks", "dropouts"] as const) {
    const click = key === "clicks";
    const events = file && measuredDiscontinuity(file, key);
    if (!events?.count) continue;
    const title = click
      ? t("Possible click", "Clic possible")
      : t("Possible dropout", "Coupure possible");
    const help = click
      ? t(
          "Listen for an impulse distinct from the music.",
          "Écoutez si une impulsion se détache de la musique.",
        )
      : t(
          "Check the silence and the return of the signal on both channels.",
          "Comparez le silence et la reprise sur les deux canaux.",
        );
    const entries = Array.isArray(events.events) ? events.events.slice(0, 32) : [];
    if (!entries.length)
      list.push({
        title,
        help,
        graph: "waveform",
        detail: String(events.count),
        warning: true,
        minor: click,
        click,
      });
    for (const e of entries) {
      if (
        !Number.isFinite(e?.start_secs) ||
        e.start_secs < 0 ||
        !Number.isFinite(e.duration_secs) ||
        e.duration_secs < 0
      )
        continue;
      const channel = file?.channels === 2
        ? e.channel === 1 ? t("L", "G") : t("R", "D")
        : t(`Ch ${e.channel}`, `Canal ${e.channel}`);
      list.push({
        title,
        help,
        graph: "waveform",
        time: e.start_secs,
        channel: e.channel,
        length: e.duration_secs,
        warning: true,
        minor: click,
        click,
        detail:
          seconds(e.start_secs) +
          " · " +
          channel +
          " · " +
          Number((e.duration_secs * 1000).toPrecision(3)) +
          " ms",
      });
    }
  }
  if (peaks?.truePeak)
    list.push({
      title: t("True peak", "Crête vraie"),
      level: true,
      graph: "waveform",
      time: peaks.time,
      channel: peaks.channel,
      warning: peaks.truePeak > 1,
      minor: true,
      detail: db(peaks.truePeak) + " dBTP · " + seconds(peaks.time),
      help: t(
        "An estimated inter-sample maximum above 0 dBTP may overload some playback systems.",
        "Un maximum reconstruit supérieur à 0 dBTP peut saturer certains systèmes de lecture.",
      ),
    });
  const phase = file?.local_phase?.broadband;
  const localCancellation = phase && phase.minimum_correlation < -0.5;
  if (file?.phase_inverted || (file?.phase_correlation ?? 1) < 0 || localCancellation) {
    const time = localCancellation && Number.isFinite(phase.minimum_start_secs)
      ? phase.minimum_start_secs
      : undefined;
    const window = file?.local_phase?.window_secs;
    list.push({
      title: t("Possible cancellation in mono", "Atténuation possible en mono"),
      detail: time == null ? entire : seconds(time),
      graph: "waveform",
      time,
      length: time != null && window != null && Number.isFinite(window) ? window : undefined,
      warning: true,
      minor: true,
      help: t(
        "Parts of the left and right channels may cancel when mixed to mono. If the track will be played in mono, listen to the mono mix to check how it sounds.",
        "Une partie du signal gauche et droit peut s’annuler lorsque les deux canaux sont mélangés en mono. Si la piste doit être diffusée en mono, écoutez le mélange mono pour vérifier le rendu.",
      ),
    });
  }
  if (file?.high_frequency_stereo?.narrowed)
    list.push({
      title: t("Narrow high frequencies", "Aigus resserrés"),
      detail: entire,
      graph: "spectrum",
      warning: true,
      minor: true,
      help: t(
        "Compare the left and right spectra. A narrower image may be intentional.",
        "Comparez les spectres gauche et droit. Le resserrement peut être intentionnel.",
      ),
    });
  const loud = file?.loudness_peaks?.short_term;
  if (loud && Number.isFinite(loud.start_secs))
    list.push({
      title: t("Loudest passage", "Passage le plus fort"),
      level: true,
      detail: seconds(loud.start_secs) + " · 3 s",
      time: loud.start_secs,
      length: 3,
      graph: "waveform",
      help: t(
        "Compare the dynamics of this passage with the rest of the track.",
        "Comparez la dynamique de ce passage avec le reste de la piste.",
      ),
    });
  return list;
}
