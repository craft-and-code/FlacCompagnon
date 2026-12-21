import { createEffect, onCleanup } from "solid-js";
import { getCurrentWindow, ProgressBarStatus, UserAttentionType } from "@tauri-apps/api/window";
import { badgeWhenDone, bounceWhenDone } from "../preferences/scanAlerts";

export type ScanOutcome = "done" | "cancelled" | "failed";

/** What the Dock shows once a scan ends. Nothing while the window is in
 * front, or after a cancel the user asked for. */
export function scanAlert(input: {
  outcome: ScanOutcome;
  focused: boolean;
  review: number;
  bounce: boolean;
  badge: boolean;
}) {
  const quiet = input.focused || input.outcome === "cancelled";
  return {
    bounce: !quiet && input.bounce,
    badge:
      !quiet && input.badge && input.outcome === "done" && input.review > 0 ? input.review : null,
    failed: !quiet && input.outcome === "failed",
  };
}

/** Dock progress while a task runs; on a background finish, one bounce and
 * the number of files to review, both cleared when the window comes back. */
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
  let failed = false;
  createEffect(() => {
    if (!task.busy()) {
      if (!failed)
        quietly(() => getCurrentWindow().setProgressBar({ status: ProgressBarStatus.None }));
      return;
    }
    failed = false;
    const percent = task.percent();
    quietly(() =>
      getCurrentWindow().setProgressBar(
        percent == null
          ? { status: ProgressBarStatus.Indeterminate }
          : { status: ProgressBarStatus.Normal, progress: percent },
      ),
    );
  });
  const clear = () => {
    failed = false;
    quietly(() => getCurrentWindow().setBadgeCount());
    if (!task.busy())
      quietly(() => getCurrentWindow().setProgressBar({ status: ProgressBarStatus.None }));
  };
  const onFocus = () => clear();
  globalThis.addEventListener?.("focus", onFocus);
  onCleanup(() => globalThis.removeEventListener?.("focus", onFocus));
  return {
    finished(outcome: ScanOutcome) {
      const alert = scanAlert({
        outcome,
        focused: typeof document !== "undefined" && document.hasFocus(),
        review: task.review(),
        bounce: bounceWhenDone(),
        badge: badgeWhenDone(),
      });
      if (alert.bounce)
        quietly(() => getCurrentWindow().requestUserAttention(UserAttentionType.Informational));
      if (alert.badge != null)
        quietly(() => getCurrentWindow().setBadgeCount(alert.badge ?? undefined));
      if (alert.failed) {
        failed = true;
        quietly(() =>
          getCurrentWindow().setProgressBar({ status: ProgressBarStatus.Error, progress: 100 }),
        );
      }
    },
  };
}
