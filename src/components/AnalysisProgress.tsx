import { Show } from "solid-js";
import { AnalysisDashboard } from "./AnalysisDashboard";
import { Progress, type ProgressProps } from "./Progress";
import type { useAnalysisMonitor } from "./useAnalysisMonitor";

export interface AnalysisProgressProps extends ProgressProps {
  monitor: ReturnType<typeof useAnalysisMonitor>;
  onToast: (message: string) => void;
}

/// Mounted for the length of one batch: the full analysis screen once the
/// backend reports detail, the slim progress bar otherwise.
export function AnalysisProgress(props: AnalysisProgressProps) {
  return (
    <Show when={props.monitor.dashboard()} fallback={<Progress {...props} />}>
      {(dashboard) => (
        <AnalysisDashboard
          status={dashboard().status}
          estimate={dashboard().estimate}
          reviewCount={props.monitor.reviewCount()}
          checks={props.monitor.checks()}
          problems={props.monitor.problems()}
          audioSeconds={props.monitor.audioSeconds()}
          log={props.monitor.log()}
          cancelling={props.cancelDisabled}
          onCancel={props.onCancel}
          onCopied={() => props.onToast("Log copied to the clipboard.")}
        />
      )}
    </Show>
  );
}
