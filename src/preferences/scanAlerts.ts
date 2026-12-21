import { createSignal } from "solid-js";

// What the Dock icon does when a scan finishes while the window is in the
// background. Both default to on; stored like the other preferences.
function remembered(key: string) {
  const read = () => {
    try {
      return localStorage.getItem(key) !== "off";
    } catch {
      return true;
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
