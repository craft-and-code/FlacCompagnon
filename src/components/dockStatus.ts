import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { setDockStatus } from "../api";
import { badgeWhenDone, bounceWhenDone, notifyWhenDone } from "../preferences/scanAlerts";

export type ScanOutcome = "done" | "cancelled" | "failed";

/** What the Dock shows once a scan ends. Nothing while the window is in
 * front, or after a cancel the user asked for. */
export function scanAlert(input: {
  outcome: ScanOutcome;
  focused: boolean;
  imported: number;
  review: number;
  bounce: boolean;
  badge: boolean;
  notify?: boolean;
}) {
  const quiet = input.focused || input.outcome === "cancelled";
  return {
    bounce: !quiet && input.bounce,
    badge:
      !quiet && input.badge && input.outcome === "done" && input.imported > 0
        ? input.imported
        : null,
    failed: !quiet && input.outcome === "failed",
    notification:
      quiet || !input.notify
        ? null
        : input.outcome === "failed"
          ? "The analysis stopped with an error."
          : input.review === 0
            ? "No files to review."
            : `${input.review} ${input.review === 1 ? "file" : "files"} to review.`,
  };
}

/** Dock progress once a task advances and the imported count after a background scan. */
export function useDockStatus(task: {
  busy: () => boolean;
  percent: () => number | null;
  review: () => number;
}) {
  // Every call is cosmetic: an unsupported platform, a closed window or a
  // test without Tauri must never surface as an error.
  const quietly = (call: () => Promise<unknown>) => {
    try {
      void call().catch(() => {});
    } catch {
      /* not running inside Tauri */
    }
  };
  const idle = { failed: false, badge: null };
  const [alertState, setAlertState] = createSignal<{ failed: boolean; badge: number | null }>(idle);
  createEffect(
    on(task.busy, (busy) => {
      if (busy) setAlertState(idle);
    }),
  );
  const progress = createMemo(() => {
    const percent = task.busy() ? task.percent() : null;
    return percent != null && percent > 0 ? percent : null;
  });
  createEffect(() => {
    const { failed, badge } = alertState();
    quietly(() => setDockStatus(failed ? 100 : progress(), failed, badge));
  });
  const onFocus = () => setAlertState(idle);
  window.addEventListener("focus", onFocus);
  onCleanup(() => window.removeEventListener("focus", onFocus));
  return {
    finished(outcome: ScanOutcome, imported: number) {
      const alert = scanAlert({
        outcome,
        focused: typeof document !== "undefined" && document.hasFocus(),
        imported,
        review: task.review(),
        bounce: bounceWhenDone(),
        badge: badgeWhenDone(),
        notify: notifyWhenDone(),
      });
      if (alert.notification) {
        try {
          sendNotification({ title: "FlacCompagnon: analysis finished", body: alert.notification });
        } catch {
          /* permission withdrawn in System Settings */
        }
      }
      if (alert.bounce)
        quietly(() => getCurrentWindow().requestUserAttention(UserAttentionType.Informational));
      setAlertState({ failed: alert.failed, badge: alert.badge });
    },
  };
}
