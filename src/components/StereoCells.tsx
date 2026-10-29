// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { stereoBalanceLabel, stereoLabel, stereoStatus } from "../format";
import type { FileAnalysis } from "./../types";
import "./ResultCells.css";
export function StereoBalanceCell(props: { f: FileAnalysis }) {
  return (
    <>
      {(() => {
        const { f } = props;
        const balance = f.stereo_balance;
        const label = stereoBalanceLabel(balance);
        const title =
          label === "—"
            ? "No L/R balance reading: both channels are silent, the layout is not stereo, samples are invalid, or this is an older report."
            : balance?.state === "Measured"
              ? "Whole-track unweighted RMS difference. L/R identifies the louder channel. Equal RMS does not imply identical channels. Panning and DC offset can affect this measurement; an imbalance alone does not establish a defect."
              : `${balance?.state === "LeftSilent" ? "Left" : "Right"} channel is digitally silent throughout the track; the other channel contains signal.`;
        return (
          <td class={`${label === "—" ? "c-muted " : ""}has-tip`} title={title}>
            {label}
          </td>
        );
      })()}
    </>
  );
}
export function StereoCell(props: { f: FileAnalysis }) {
  return (
    <>
      {(() => {
        const { f } = props;
        const status = stereoStatus(f);
        if (status === "unknown" || status === "mono") {
          return (
            <td>
              <span class="c-muted">{stereoLabel(f)}</span>
            </td>
          );
        }
        if (status === "dual-mono") {
          return (
            <td>
              <span
                class="c-bad has-tip"
                title={
                  'Both channels are identical: this "stereo" file is really mono duplicated onto two channels (fake stereo).'
                }
              >
                dual-mono
              </span>
            </td>
          );
        }
        if (status === "polarity" || status === "phase-risk") {
          const correlation = f.phase_correlation?.toFixed(2) ?? "?";
          const title =
            status === "polarity"
              ? `L/R correlation ${correlation}: the channels are strongly opposed. One channel may have inverted polarity, and the mono mix may lose signal. A reference recording would be needed to establish the intended polarity.`
              : `L/R correlation ${correlation} is negative. Some content may cancel in mono; this alone does not prove a polarity inversion.`;
          return (
            <td>
              <span class={`${status === "polarity" ? "c-bad" : "c-warn"} has-tip`} title={title}>
                {stereoLabel(f)}
              </span>
            </td>
          );
        }
        return (
          <td>
            <span class="c-ok">{stereoLabel(f)}</span>
          </td>
        );
      })()}
    </>
  );
}
