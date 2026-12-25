import { createSignal } from "solid-js";
import type { Track } from "../../src/inspection/evidence";
import { TrackIntegrityRows } from "../../src/inspection/TrackIntegrityRows";
import { TrackReportTable } from "../../src/inspection/TrackReportTable";
import { useLanguage } from "../../src/inspection/translation";

export function ReportIntegrity(props: { track: Track }) {
  const t = useLanguage();
  const [message, setMessage] = createSignal("");
  return (
    <>
      <TrackReportTable title={t("Source & integrity", "Source et intégrité")}>
        <TrackIntegrityRows track={props.track} onToast={setMessage} />
      </TrackReportTable>
      <p role="status">{message()}</p>
    </>
  );
}
