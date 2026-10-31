import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import { parseDspFeedback, type DspFeedback } from "./dsp-feedback";
export interface DspEvent {
  request_id: number;
  feedback?: unknown;
}
/** Retire listeners and observations with the native owner, including late registrations. */
export function createDspFeedback(
  owner: Accessor<number | null>,
  active: Accessor<boolean>,
  subscribe: (receive: (event: DspEvent) => void) => Promise<() => void>,
) {
  const [value, setValue] = createSignal<DspFeedback | null>(null),
    [error, setError] = createSignal("");
  const observedOwner = createMemo(owner),
    observedActive = createMemo(active);
  createEffect(
    on(
      () => [observedOwner(), observedActive()] as const,
      ([id, enabled]) => {
        setValue(null);
        setError("");
        if (id == null || !enabled) return;
        let retired = false;
        const subscription = subscribe((event) => {
          if (retired || event.request_id !== id) return;
          try {
            setValue(parseDspFeedback(event.feedback));
            setError("");
          } catch (e) {
            setValue(null);
            setError(String(e));
          }
        });
        void subscription.catch((e) => {
          if (!retired) setError(String(e));
        });
        onCleanup(() => {
          retired = true;
          void subscription.then(
            (close) => close(),
            () => {},
          );
        });
      },
    ),
  );
  return { value, error };
}
