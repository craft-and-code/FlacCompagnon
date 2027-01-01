import type { JSX } from "solid-js";
import { DIGITAL_SILENCE, measuredClipping } from "../../src/format";
import type { Track } from "../../src/inspection/evidence";
import { AnalysisResults } from "../../src/inspection/AnalysisResults";
import { ReportDetails, type RenderReport } from "../../src/inspection/ReportDetails";
import { ReportIntegrity } from "./ReportIntegrity";

/** Imported reports and freshly analyzed tracks share the same reading of missing checks. */
export function ReaderResults(props: {
  track: Track;
  render: RenderReport;
  albumLufs?: number | null;
  status?: JSX.Element;
}) {
  return (
    <AnalysisResults track={props.track} status={props.status}>
      <ReportIntegrity track={props.track} />
      {/* The pinned renderer labels digital silence "Not analyzed". The shared integrity table
          already presents both fingerprints. */}
      <ReportDetails
        track={props.track}
        showBitrates
        albumLufs={props.albumLufs}
        render={
          props.track.detections?.summary === DIGITAL_SILENCE
            ? undefined
            : (element, track) =>
                props.render(element, {
                  ...track,
                  clipping: measuredClipping(track),
                  file_md5: undefined,
                  file_crc32: undefined,
                })
        }
      />
    </AnalysisResults>
  );
}
