// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { IconButton } from "@phemios/ui";
import { Copy } from "lucide-solid";
import type { ClippingInfo, FileAnalysis, FlacMd5Status } from "./../types";
import { DIGITAL_SILENCE, effectiveDepthLabel } from "../format";
import { useLanguage } from "../inspection/translation";
import "./ResultCells.css";
/// A whole-file fingerprint, shown monospaced so digits line up between rows
/// — the only way a column of hex is scannable at all.
///
/// The full value is always rendered: these columns are hidden by default, so
/// a user who turned one on wants the hash, not an abbreviation they then
/// have to hover to complete. The `title` repeats it anyway, for the case
/// where the column has been narrowed.
export function FileHashCell(props: {
  hash: string | null;
  copy?: { label: string; run: (hash: string) => void };
}) {
  return (
    <>
      {(() => {
        const { hash, copy } = props;
        if (!hash) return <td class="c-muted">—</td>;
        return (
          <td class="file-hash" title={hash}>
            {copy ? (
              <span class="file-hash-value">
                <span>{hash}</span>
                <IconButton
                  label={copy.label}
                  size="compact"
                  icon={<Copy size={13} strokeWidth={1.7} />}
                  onClick={() => copy.run(hash)}
                />
              </span>
            ) : hash}
          </td>
        );
      })()}
    </>
  );
}
export function Md5Cell(props: { m: FlacMd5Status | null }) {
  const t = useLanguage();
  return (
    <>
      {(() => {
        const { m } = props;
        if (!m) return <td class="c-muted">—</td>;
        switch (m.state) {
          case "Match":
            return <td class="c-ok">{t("✓ OK", "✓ Conforme")}</td>;
          case "Mismatch":
            return <td class="c-bad">{t("✗ Mismatch", "✗ Différent")}</td>;
          case "NoSignature":
            return <td class="c-muted">{t("No signature", "Signature absente")}</td>;
          case "Present":
            return <td class="c-warn">{t("Present", "Présent")}</td>;
          case "Error":
            // Red, not amber. `Error` means the file could not be decoded at all —
            // the decoder gave up part-way, which is how a truncated or corrupted
            // stream shows up. That is not a lesser finding than `Mismatch`: a
            // mismatch says the audio changed, this says the audio cannot even be
            // read to the end. Amber read as "worth a look" for a file that is
            // damaged.
            return (
              <td class="c-bad has-tip" title={m.detail}>
                {t("Error", "Erreur")}
              </td>
            );
        }
      })()}
    </>
  );
}
/// Sample-domain clipping, severity-graded: amber (a little), orange (a lot),
/// red (heavy).
export function ClippingCell(props: { c: ClippingInfo }) {
  return (
    <>
      {(() => {
        const { c } = props;
        if (!c.clipped) {
          return (
            <td>
              <span class="c-muted">none</span>
            </td>
          );
        }
        const n = c.clip_events;
        const cls = n >= 1000 ? "c-bad" : n >= 50 ? "c-mid" : "c-warn";
        const peak = Number.isFinite(c.peak_dbfs) ? c.peak_dbfs.toFixed(1) : "0.0";
        const title = `${n} clip event${n === 1 ? "" : "s"} (runs of ≥3 consecutive samples at full scale), peak ${peak} dBFS. Indicates a loud/clipped master — independent of whether the file is lossless.`;
        return (
          <td>
            <span class={`${cls} has-tip`} title={title}>
              {n} events
            </span>
          </td>
        );
      })()}
    </>
  );
}
/// Grid estimates are marked explicitly; occupied bits include noise as well as audio.
export function RealBitsCell(props: { f: FileAnalysis }) {
  return (
    <>
      {(() => {
        const { f } = props;
        if (f.detections.summary === DIGITAL_SILENCE)
          return <td class="c-muted has-tip" title={f.detections.detail}>—</td>;
        if (f.real_bit_depth == null) return <td class="c-muted">—</td>;
        const label = effectiveDepthLabel(f, "-bit");
        if (f.bit_depth_evidence?.method === "NarrowGrid") {
          return (
            <td
              class="c-bad has-tip"
              title={`Estimated ${f.real_bit_depth}-bit depth from quantization grids measured separately on every channel, with low-level residuals. Stored samples occupy ${f.bit_depth_evidence.stored_bits} bits; this estimate does not establish the recording history.`}
            >
              {label}
            </td>
          );
        }
        if (f.declared_bits != null && f.real_bit_depth < f.declared_bits) {
          return (
            <td
              class="c-bad has-tip"
              title={`Samples fit exactly in ${f.real_bit_depth} of the declared ${f.declared_bits} bits: the remaining low bits are always zero.`}
            >
              {label}
            </td>
          );
        }
        return <td class="c-ok">{label}</td>;
      })()}
    </>
  );
}
export { DetectionsCell, QualityBadgeCell } from "./DetectionCells";
export { DynamicRangeCell, LoudnessCell, TruePeakCell } from "./LoudnessCells";
export { StereoBalanceCell, StereoCell } from "./StereoCells";
