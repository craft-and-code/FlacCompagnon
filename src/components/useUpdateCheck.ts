import { createSignal } from "solid-js";
// Tools → Check for Updates…: ask GitHub for the latest release, and on
// request download its installer for this computer, verified against the
// checksum GitHub publishes, then hand it to the operating system.
//
// The network is only reached when the user asks, or at startup when they
// have ticked "Check when FlacCompagnon starts" (off until they do).
import * as api from "../api";
import type { UpdateInfo } from "../types";

export type UpdateState =
  | { step: "closed" }
  | { step: "checking" }
  | { step: "result"; info: UpdateInfo }
  | { step: "downloading"; info: UpdateInfo; received: number; total: number }
  | { step: "downloaded"; info: UpdateInfo; path: string }
  | { step: "failed"; message: string; info?: UpdateInfo };

const STARTUP_KEY = "checkUpdatesAtStartup";

function readStartupPreference() {
  try {
    return localStorage.getItem(STARTUP_KEY) === "yes";
  } catch {
    return false;
  }
}

export function useUpdateCheck() {
  const [state, setState] = createSignal<UpdateState>({ step: "closed" });
  const [atStartup, setAtStartupSignal] = createSignal(readStartupPreference());
  // A result belongs to the window operation that started it.
  let operation = 0;
  const publish = (started: number, next: UpdateState) => {
    if (started === operation) setState(next);
  };
  const close = () => {
    operation++;
    setState({ step: "closed" });
  };
  const setAtStartup = (on: boolean) => {
    setAtStartupSignal(on);
    try {
      localStorage.setItem(STARTUP_KEY, on ? "yes" : "no");
    } catch {
      /* storage disabled: the choice lasts until the app quits */
    }
  };
  const check = async () => {
    const started = ++operation;
    setState({ step: "checking" });
    try {
      publish(started, { step: "result", info: await api.checkForUpdates() });
    } catch (error) {
      publish(started, { step: "failed", message: String(error) });
    }
  };
  /** Startup check: silent unless a newer version exists. */
  const checkQuietly = async () => {
    if (!atStartup()) return;
    const started = operation;
    try {
      const info = await api.checkForUpdates();
      if (info.newer && state().step === "closed") publish(started, { step: "result", info });
    } catch {
      /* offline at startup is not worth a message */
    }
  };
  const download = async () => {
    const current = state();
    if (current.step !== "result" && current.step !== "failed") return;
    const info = current.info;
    if (!info) return;
    const started = ++operation;
    setState({ step: "downloading", info, received: 0, total: info.asset?.size ?? 0 });
    try {
      const path = await api.downloadUpdate(info.latest, ({ received, total }) => {
        if (state().step === "downloading")
          publish(started, { step: "downloading", info, received, total });
      });
      publish(started, { step: "downloaded", info, path });
    } catch (error) {
      publish(started, { step: "failed", message: String(error), info });
    }
  };
  const fail =
    (info: UpdateInfo, started = operation) =>
    (error: unknown) =>
      publish(started, { step: "failed", message: String(error), info });
  const openInstaller = () => {
    const current = state();
    if (current.step === "downloaded")
      api.openUpdateInstaller(current.path).catch(fail(current.info));
  };
  const showInstaller = () => {
    const current = state();
    if (current.step === "downloaded") api.revealInFolder(current.path).catch(fail(current.info));
  };
  const openReleasePage = () => {
    const current = state();
    const info = "info" in current ? current.info : undefined;
    if (info?.page) api.openReleasePage(info.page).catch(fail(info));
  };
  return {
    state,
    atStartup,
    setAtStartup,
    check,
    checkQuietly,
    download,
    openInstaller,
    showInstaller,
    openReleasePage,
    close,
  };
}
