import { batch, createSignal, type Accessor } from "solid-js";
import { cancelTask } from "../api";

export function useBatchCancellation(
  canCancel: Accessor<boolean>,
  showError: (message: string) => void,
) {
  const [cancelling, setCancelling] = createSignal(false);
  let request: Promise<void> | undefined;
  const cancel = () => {
    if (!canCancel() || cancelling()) return;
    setCancelling(true);
    request = cancelTask().catch((error: unknown) => {
      setCancelling(false);
      const message = error instanceof Error ? error.message : String(error);
      showError(`Could not cancel this task. ${message}`);
    });
  };
  const settle = async (finish: () => void) => {
    // The native cancel command addresses the active batch slot. Wait for its
    // acknowledgement before the UI can start another batch.
    if (request) await request;
    request = undefined;
    batch(() => {
      setCancelling(false);
      finish();
    });
  };
  return { cancelling, cancel, settle };
}
