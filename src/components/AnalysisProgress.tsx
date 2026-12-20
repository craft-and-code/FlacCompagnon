import { Show } from "solid-js";
import { AnalysisDashboard } from "./AnalysisDashboard";
import { Progress, type ProgressProps } from "./Progress";
import { useAnalysisMonitor } from "./useAnalysisMonitor";

export interface AnalysisProgressProps extends ProgressProps {
  /// True while the batch is an analysis that hides the results table, the
  /// one case with live detail to show. Other work keeps the slim bar.
  analyzing: boolean;
  onToast: (message: string) => void;
}

/// Mounted for the length of one batch: the full analysis screen once the
/// backend reports detail, the slim progress bar otherwise.
export function AnalysisProgress(props: AnalysisProgressProps) {
  const monitor = useAnalysisMonitor(() => true);
  return (
    <Show when={props.analyzing && monitor.status()} fallback={<Progress {...props} />}>
      {(status) => (
        <AnalysisDashboard
          status={status()}
          reviewCount={monitor.reviewCount()}
          checks={monitor.checks()}
          problems={monitor.problems()}
          audioSeconds={monitor.audioSeconds()}
          log={monitor.log()}
          cancelling={props.cancelDisabled}
          onCancel={props.onCancel}
          onCopied={() => props.onToast("Log copied to the clipboard.")}
        />
      )}
    </Show>
  );
}
