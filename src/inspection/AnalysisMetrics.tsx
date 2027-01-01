import { createMemo, For, Show } from "solid-js";
import {
  analysisWasRun, DIGITAL_SILENCE, DUAL_MONO_DETAIL, effectiveDepthLabel, fmtMeasurement, fmtTrackLevel,
  measuredClipping, stereoBalanceLabel, stereoStatus,
} from "../format";
import { signatureLabel, type Track } from "./evidence";
import { hz } from "./geometry";
import type { Translator } from "./model";
import { useLanguage } from "./translation";
import "./AnalysisMetrics.css";

type Metric = { label: string; value: string; detail?: string | undefined; qualifier?: string };

export function AnalysisMetrics(props: { track: Track; compact?: boolean; pending?: boolean }) {
  const t = useLanguage();
  const metrics = createMemo(() => trackMetrics(props.track, t));
  return (
    <Show when={!props.compact} fallback={<MetricList metrics={metrics().compact} pending={!!props.pending} />}>
      <div class="inspect-metric-groups" aria-busy={props.pending || undefined}>
        <For each={metrics().groups}>
          {(group) => (
            <section class="inspect-metric-group" aria-label={group.label}>
              <h3>{group.label}</h3>
              <MetricList metrics={group.metrics} pending={!!props.pending} />
            </section>
          )}
        </For>
      </div>
    </Show>
  );
}

function trackMetrics(file: Track, t: Translator) {
  const checked = (name: string) => !file.error && analysisWasRun(file, name);
  const metric = (label: string, value: string, detail?: string): Metric => ({ label, value, detail });
  const cutoff = metric(t("Cutoff", "Coupure"), fmtMeasurement(
    checked("spectrum") && file.cutoff_hz != null ? file.cutoff_hz / 1000 : undefined,
    " kHz",
    2,
  ));
  const dynamics = metric(t("Dynamics", "Dynamique"), fmtMeasurement(checked("dynamics") && file.dr_db, " dB"));
  const loudness = metric(t("Loudness", "Sonie"), fmtMeasurement(checked("loudness") && file.integrated_lufs, " LUFS"));
  const clipping = measuredClipping(file);
  const truePeak = metric(t("True peak", "Crête vraie"), fmtMeasurement(clipping?.true_peak_dbtp, " dBTP", 2));
  const pcm = checked("clipping") ? file.pcm_range : undefined;
  const frames = file.error ? undefined : file.samples_per_channel;
  const authenticity = checked("authenticity") ? file.detections?.summary : undefined;
  const authenticityLabel = authenticity === "Clean" ? t("No alerts", "Aucune alerte")
    : authenticity === "Flagged" ? t("Flagged", "À vérifier")
    : authenticity === DIGITAL_SILENCE ? t(DIGITAL_SILENCE, "Silence numérique") : "—";
  const groups = [
    {
      label: t("Source & spectrum", "Source et spectre"),
      metrics: [
        metric(t("Authenticity", "Authenticité"), authenticityLabel,
          authenticity === "Clean" ? t(
            "The available authenticity checks found no signs of bit-depth upscaling, upsampling or transcoding.",
            "Les contrôles d’authenticité effectués n’ont relevé aucun indice d’augmentation de la profondeur en bits, de suréchantillonnage ou de transcodage.",
          ) : authenticity === "Flagged" ? signatureLabel(file, t) : undefined),
        metric(t("Effective depth", "Précision réelle"), checked("bit-depth") ? effectiveDepthLabel(file, " bits") : "—"),
        metric(t("Samples per channel", "Échantillons par canal"),
          typeof frames === "number" && Number.isSafeInteger(frames) && frames > 0 ? frames.toLocaleString() : "—"),
        metric(t("Source Nyquist", "Nyquist de la source"),
          file.sample_rate ? frequency(file.sample_rate / 2) : "—",
          t("Half the source sample rate. DSD spectra use the decoded PCM rate.",
            "La moitié de la fréquence d’échantillonnage source. Le spectre DSD utilise la fréquence du PCM décodé.")),
        cutoff,
        metric(t("Spectral rolloff (85%)", "Rolloff spectral (85 %)"),
          checked("spectrum") ? frequency(file.spectral_rolloff_85_hz) : "—"),
      ],
    },
    {
      label: t("Levels & dynamics", "Niveaux et dynamique"),
      metrics: [
        dynamics,
        loudness,
        truePeak,
        metric(t("Track RMS", "RMS de la piste"), fmtTrackLevel(file, "rms_dbfs")),
        metric(t("Crest factor", "Facteur de crête"), fmtTrackLevel(file, "crest_factor_db")),
        noiseFloorMetric(file, t),
      ],
    },
    {
      label: t("Stereo & signal", "Stéréo et signal"),
      metrics: [
        channelModeMetric(file, t),
        metric(t("L/R balance", "Balance G/D"),
          file.channels === 2 && checked("stereo") ? stereoBalanceLabel(file.stereo_balance) : "—"),
        metric(t("Global stereo correlation", "Corrélation stéréo globale"),
          fmtMeasurement(file.channels === 2 && checked("phase") ? file.phase_correlation : undefined, "", 4)),
        sideMidMetric(file, t),
        metric(t("Clip events", "Écrêtages"), fmtMeasurement(clipping?.clip_events, "", 0)),
        metric(t("PCM min / max", "Min / max PCM"),
          pcm && Number.isFinite(pcm.min) && Number.isFinite(pcm.max)
            ? `${fmtMeasurement(pcm.min, "", 4)} / ${fmtMeasurement(pcm.max, "", 4)}`
            : "—"),
      ],
    },
  ];

  return { groups, compact: [cutoff, dynamics, loudness, truePeak] };
}

function channelModeMetric(file: Track, t: Translator): Metric {
  const label = t("Channel mode", "Configuration des canaux");
  if (file.error || !file.channels) return { label, value: "—" };
  if (file.channels !== 2) {
    return {
      label, value: file.channels === 1 ? t("Mono", "Mono") : t("Multichannel", "Multicanal"),
      detail: t("Channel count reported by the decoder.", "Nombre de canaux indiqué par le décodeur."),
    };
  }
  const status = analysisWasRun(file, "stereo") ? stereoStatus(file) : "unknown";
  if (status === "unknown") {
    return {
      label, value: t("2 channels", "2 canaux"),
      detail: t("No stereo check result in this report.", "Ce rapport ne contient aucun résultat du contrôle stéréo."),
    };
  }
  const energy = file.stereo_mid_side_energy;
  if (file.detections?.summary === DIGITAL_SILENCE || (energy?.mid === 0 && energy.side === 0)) {
    return { label, value: t("Digital silence", "Silence numérique") };
  }
  if (hasSingleActiveChannel(file)) {
    return { label, value: t("One active channel", "Un canal actif") };
  }
  if (status === "dual-mono") {
    return {
      label, value: t("Dual mono", "Double mono"),
      detail: t(DUAL_MONO_DETAIL,
        "Fausse stéréo. Les deux canaux portent un signal presque identique."),
    };
  }
  return {
    label, value: t("Stereo", "Stéréo"),
    detail: t("The stereo check found no dual-mono signal in the decoded channels.",
      "Le contrôle stéréo n’a pas détecté de double mono dans les canaux décodés."),
  };
}

function hasSingleActiveChannel(file: Track) {
  const balance = file.stereo_balance?.state;
  return balance === "LeftSilent" || balance === "RightSilent";
}

function sideMidMetric(file: Track, t: Translator): Metric {
  const label = t("Global Side/Mid", "Side/Mid global");
  const ratio = !file.error && file.channels === 2 && analysisWasRun(file, "stereo")
    ? file.stereo_side_mid : undefined;
  if (!ratio) return { label, value: "—" };
  if (ratio.state === "SideOnly") {
    return {
      label, value: "+∞ dB",
      detail: t("The two channels cancel in mono.", "Les deux canaux s’annulent en mono."),
    };
  }
  const inverted = file.phase_inverted && analysisWasRun(file, "phase");
  const db = ratio.state === "Measured" ? ratio.side_to_mid_db : -Infinity;
  const value = ratio.state === "MidOnly" ? "−∞ dB" : fmtMeasurement(db, " dB", 2);
  if (value === "—") return { label, value };
  if (hasSingleActiveChannel(file)) {
    return { label, value, detail: t("Only one channel contains audio.", "Un seul canal contient du signal.") };
  }
  if (inverted) {
    return {
      label, value,
      detail: t("The phase check indicates a likely polarity inversion.",
        "Le contrôle de phase indique une inversion de polarité probable."),
    };
  }

  // The display bands put the boundaries near 1/16 and 1/2 as much Side
  // power as Mid power. They describe the mix and do not grade its quality.
  const qualifier = db < -12 ? t("Narrow", "Étroite")
    : db < -3 ? t("Normal", "Normale") : t("Wide", "Large");
  return {
    label, value, qualifier,
    detail: t("Stereo width guide: narrow below −12 dB, normal from −12 to below −3 dB, wide from −3 dB.",
      "Repère de largeur stéréo : étroite sous −12 dB, normale de −12 à moins de −3 dB, large dès −3 dB."),
  };
}

function noiseFloorMetric(file: Track, t: Translator): Metric {
  const label = t("Noise floor estimate", "Bruit de fond estimé");
  if (file.error) return { label, value: "—" };
  const checked = analysisWasRun(file, "noise-floor");
  const noise = checked ? file.noise_floor : undefined;
  if (!noise) {
    return {
      label,
      value: checked ? t("Not measured", "Non mesuré") : t("Not run", "Non analysé"),
      detail: t("Reanalyze the track with the noise floor check enabled.",
        "Relancez l’analyse avec le contrôle du bruit de fond activé."),
    };
  }
  if (noise.estimate_dbfs == null) {
    return {
      label, value: t("Cannot estimate", "Impossible à estimer"),
      detail: noise.quiet_percentile_dbfs == null
        ? t("At least 20 eligible half-second windows are needed.", "Il faut au moins 20 fenêtres admissibles d’une demi-seconde.")
        : t("Quiet passages are within 20 dB of the typical level.", "L’écart entre les passages calmes et le niveau médian est inférieur à 20 dB."),
    };
  }
  return {
    label,
    value: fmtMeasurement(noise.estimate_dbfs, " dBFS"),
    detail: t(
      `Tenth-percentile RMS from ${noise.eligible_windows} eligible windows.`,
      `Dixième percentile du RMS sur ${noise.eligible_windows} fenêtres admissibles.`,
    ),
  };
}

function frequency(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? hz(value) : "—";
}

function MetricList(props: { metrics: Metric[]; pending: boolean }) {
  return (
    <dl class="inspect-metrics">
      <For each={props.metrics}>
        {({ label, value, detail, qualifier }) => (
          <div>
            <dt>{label}</dt>
            <dd title={props.pending ? undefined : detail}>
              <Show when={!props.pending} fallback={<span class="inspect-placeholder" aria-hidden="true" />}>
                {value}
                {qualifier && <span class="inspect-metric-qualifier"> · {qualifier}</span>}
              </Show>
            </dd>
          </div>
        )}
      </For>
    </dl>
  );
}
