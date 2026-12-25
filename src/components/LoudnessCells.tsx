// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { dynamicRangeBand, TRUE_PEAK_HEADROOM_DBTP } from "../format";
import "./ResultCells.css";
const DR_TIP =
  "Dynamic range (crest of the loud passages): peak level vs the RMS of the loudest 20% of ~3 s blocks. " +
  "High values mean a dynamic master (Full Dynamic Range editions); low values a compressed “loudness war” master. " +
  "Independent of whether the file is lossless.";
/// >= 12 dB green (dynamic master), 8-12 neutral, < 8 amber (loudness-war).
export function DynamicRangeCell(props: { dr: number | null }) {
  return (
    <>
      {(() => {
        const { dr } = props;
        if (dr == null || !Number.isFinite(dr)) return <td class="c-muted">—</td>;
        const band = dynamicRangeBand(dr);
        const cls = band === "good" ? "c-ok" : band === "limited" ? "c-warn" : "";
        return (
          <td class={`${cls} has-tip`} title={DR_TIP}>
            {dr.toFixed(1)} dB
          </td>
        );
      })()}
    </>
  );
}
export function LoudnessCell(props: {
  value: number | null | undefined;
  mode: "integrated" | "range" | "album";
  duration?: number;
  historical?: boolean;
}) {
  return (
    <>
      {(() => {
        const { value, mode, duration } = props;
        const isRange = mode === "range";
        const isAlbum = mode === "album";
        if (value == null || !Number.isFinite(value)) {
          const reason = isRange ? "3 s" : "400 ms";
          return (
            <td
              class="c-muted has-tip"
              title={
                isAlbum
                  ? "No album LUFS value is available for this track. Use Analysis → Measure Album Loudness."
                  : `No ${isRange ? "LRA" : "LUFS"} reading is available for silence, audio shorter than ${reason}, invalid samples, unsupported sample rates or channel layouts, and older saved reports.`
              }
            >
              —
            </td>
          );
        }
        // EBU Tech 3341 (2023), section 2.4: mark LRA as unstable before 60 s.
        const unstable = isRange && duration != null && duration < 60;
        const title = isRange
          ? "Loudness range (EBU Tech 3342): variation between the 10th and 95th percentiles of short-term loudness. A larger value means more level variation, not necessarily better quality."
          : isAlbum
            ? props.historical
              ? "Historical album loudness retained after a file was moved or renamed."
              : "Integrated loudness of the measured album. Each track in the measurement shares this value."
            : "Integrated loudness measured across the whole track using ITU-R BS.1770-5 / EBU R 128 K-weighting and gates. This is a level measurement, not a quality verdict or a target for every release.";
        return (
          <td
            class={isAlbum && props.historical ? "c-muted has-tip" : "has-tip"}
            title={
              title +
              (unstable
                ? " Under 60 s: this LRA may not be stable; track boundaries can noticeably affect the result."
                : "")
            }
          >
            {unstable ? "≈" : ""}
            {value.toFixed(1)}
            {isRange ? " LU" : ""}
          </td>
        );
      })()}
    </>
  );
}
/// True peak is a level measurement, not an event count, so it shows for every
/// track whether or not sample-domain clipping fired.
///
/// Four tiers, each pinned to a reference rather than to a round number:
///
/// | dBTP | Colour | Meaning |
/// |---|---|---|
/// | ≤ −1.0 | green | meets the EBU R128 ceiling every major platform adopted |
/// | −1.0 … 0.0 | neutral | sound, just without the recommended headroom |
/// | 0.0 … +1.0 | amber | real inter-sample overs, but small |
/// | > +1.0 | red | enough to distort when re-encoded to a lossy format |
///
/// Red used to start at 0 dBTP, which was technically defensible and
/// practically useless: essentially every commercial master since the 1990s
/// clears 0 dBTP, so the colour fired on almost everything and stopped
/// carrying information. The line the industry actually draws is −1 dBTP
/// (EBU R128, and Spotify/Apple Music/Tidal after it), and the reason it sits
/// there is specific: a lossy encoder *adds* overshoot of its own, so a file
/// at +1 dBTP can leave an AAC encoder at +2 or +3. Below that, an over is a
/// fact worth showing and not a problem worth alarming about.
export function TruePeakCell(props: { dbtp: number }) {
  return (
    <>
      {(() => {
        const { dbtp } = props;
        if (!Number.isFinite(dbtp)) return <td class="c-muted">—</td>;
        // Classify off the *rounded* value, not the raw one: a raw +1.02 dBTP
        // still displays as "+1.0" at one decimal, so coloring it red anyway would
        // show two identical-looking "+1.0 dBTP" cells with no visible reason one
        // is flagged and the other isn't. What's on screen has to be what decides
        // the color.
        const rounded = Number(dbtp.toFixed(1));
        const over = rounded > 0;
        const cls = rounded > 1 ? "c-bad" : over ? "c-mid" : rounded <= TRUE_PEAK_HEADROOM_DBTP ? "c-ok" : "";
        const text = `${over ? "+" : ""}${rounded.toFixed(1)} dBTP`;
        const title =
          rounded > 1
            ? `True peak ${text}: the waveform a DAC reconstructs between samples overshoots full scale by more than 1 dB. Lossy encoders add overshoot of their own, so converting this file can push it well past the point of audible distortion. Independent of whether the file is lossless.`
            : over
              ? `Inter-sample over: no stored sample reaches full scale, but the true peak (4x-oversampled, BS.1770-style) reaches ${text}. Common on modern masters and benign at this size — it only becomes a problem past +1 dBTP, where re-encoding to a lossy format can distort.`
              : rounded <= TRUE_PEAK_HEADROOM_DBTP
                ? `True peak ${text}: at or below the −1 dBTP ceiling of EBU R128, which Spotify, Apple Music and Tidal all adopted. Enough headroom to survive lossy encoding intact.`
                : `True peak ${text}: below full scale, so no inter-sample clipping — but without the −1 dBTP of headroom broadcast and streaming delivery ask for.`;
        return (
          <td class={`${cls} has-tip`} title={title}>
            {text}
          </td>
        );
      })()}
    </>
  );
}
