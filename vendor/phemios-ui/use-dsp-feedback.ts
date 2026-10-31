import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import { parseDspFeedback, type DspFeedback } from "./dsp-feedback";
import { parsePlaybackEvidence, type PlaybackEvidence } from "./playback-evidence";
export interface DspEvent {
  evidence?: unknown;
  request_id: number;
  feedback?: unknown;
}
/** Retire listeners and observations with the native owner, including late registrations. */
export function createDspFeedback(
  owner: Accessor<number | null>,
  active: Accessor<boolean>,
  subscribe: (receive: (event: DspEvent) => void) => Promise<() => void>,
) {
  const [evidence, setEvidence] = createSignal<PlaybackEvidence | null>(null);
  const [value, setValue] = createSignal<DspFeedback | null>(null),
    [error, setError] = createSignal("");
  const observedOwner = createMemo(owner),
    observedActive = createMemo(active);
  createEffect(
    on(
      () => [observedOwner(), observedActive()] as const,
      ([id, enabled]) => {
        setValue(null);
        setEvidence(null);
        setError("");
        if (id == null || !enabled) return;
        let retired = false;
        let subscription: Promise<() => void>;
        try {
          subscription = subscribe((event) => {
            if (retired || event.request_id !== id) return;
            try {
              const next = parseDspFeedback(event.feedback),
                proof = parsePlaybackEvidence(event.evidence);
              setValue(next);
              setEvidence(proof);
              setError("");
            } catch (e) {
              setValue(null);
              setEvidence(null);
              setError(String(e));
            }
          });
        } catch (e) {
          retired = true;
          setValue(null);
          setEvidence(null);
          setError(String(e));
          return;
        }
        void subscription.catch((e) => {
          if (!retired) {
            retired = true;
            setValue(null);
            setEvidence(null);
            setError(String(e));
          }
        });
        onCleanup(() => {
          retired = true;
          void subscription
            .then(
              (close) => close(),
              () => {},
            )
            .catch((error) =>
              console.warn("Unable to release the retired DSP feedback listener.", error),
            );
        });
      },
    ),
  );
  return { value, error, evidence };
}
