import { createSignal } from "solid-js";

import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";

// What happens when a scan finishes while the window is in the background.
// The Dock alerts default to on; system notifications are opt-in.
function remembered(key: string, fallback = true) {
  const read = () => {
    try {
      const value = localStorage.getItem(key);
      return value == null ? fallback : value !== "off";
    } catch {
      return fallback;
    }
  };
  const [on, set] = createSignal(read());
  const choose = (next: boolean) => {
    set(next);
    try {
      localStorage.setItem(key, next ? "on" : "off");
    } catch {
      /* storage disabled: the choice lasts until the app quits */
    }
  };
  return [on, choose] as const;
}

export const [bounceWhenDone, setBounceWhenDone] = remembered("scanAlertBounce");
export const [badgeWhenDone, setBadgeWhenDone] = remembered("scanAlertBadge");
const [notifyWhenDone, setNotifyWhenDone] = remembered("scanAlertNotify", false);
const [requestingNotificationPermission, setRequestingNotificationPermission] = createSignal(false);
export { notifyWhenDone, requestingNotificationPermission };

/** Keep the preference off if the notification API denies permission. */
export async function chooseNotifyWhenDone(on: boolean) {
  if (!on) {
    setNotifyWhenDone(false);
    return;
  }
  setRequestingNotificationPermission(true);
  try {
    const granted = (await isPermissionGranted()) || (await requestPermission()) === "granted";
    setNotifyWhenDone(granted);
  } catch {
    setNotifyWhenDone(false);
  } finally {
    setRequestingNotificationPermission(false);
  }
}
