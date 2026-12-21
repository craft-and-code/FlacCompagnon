import { createSignal } from "solid-js";

import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";

// What happens when a scan finishes while the window is in the background.
// The Dock alerts default to on; the system notification asks macOS for
// permission, so it stays off until chosen. Stored like the other preferences.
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
const [notifyChoice, setNotifyChoice] = remembered("scanAlertNotify", false);
export const notifyWhenDone = notifyChoice;

/** Turning notifications on asks for permission first and stays off if the
 * system refuses, so the checkbox never claims more than macOS allows. */
export async function chooseNotifyWhenDone(on: boolean) {
  if (!on) {
    setNotifyChoice(false);
    return false;
  }
  try {
    const granted = (await isPermissionGranted()) || (await requestPermission()) === "granted";
    setNotifyChoice(granted);
    return granted;
  } catch {
    setNotifyChoice(false);
    return false;
  }
}
