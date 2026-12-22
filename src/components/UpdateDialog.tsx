import { Button } from "@phemios/ui";
import { listen } from "@tauri-apps/api/event";
import { Match, Show, Switch, onCleanup, onMount } from "solid-js";
import { fmtSize } from "../format";
import { desktopPlatform } from "../platform";
import { Modal } from "./Modal";
import type { useUpdateCheck, UpdateState } from "./useUpdateCheck";
import "./UpdateDialog.css";

function installHint() {
  return desktopPlatform() === "macos"
    ? "Quit FlacCompagnon, then drag the new version from the opened disk image to Applications."
    : "Quit FlacCompagnon before the installer replaces it.";
}

/** The Check for Updates window. Like Help, it opens from the menu even while
 * a batch runs, since checking touches no listed file. */
export function UpdateCenter({ updates }: { updates: ReturnType<typeof useUpdateCheck> }) {
  const unlisten = listen<string>("menu://action", (e) => {
    if (e.payload === "check_for_updates") void updates.check();
  });
  onCleanup(() => void unlisten.then((f) => f()));
  onMount(() => void updates.checkQuietly());
  const info = () => {
    const s = updates.state();
    return "info" in s ? s.info : undefined;
  };
  const step = <K extends UpdateState["step"]>(name: K) => {
    const s = updates.state();
    return s.step === name ? (s as Extract<UpdateState, { step: K }>) : undefined;
  };
  return (
    <Modal
      open={updates.state().step !== "closed"}
      onClose={updates.close}
      innerClassName="modal-card update-inner"
      title="Check for Updates"
    >
      <Switch>
        <Match when={step("checking")}>
          <p class="update-line">Asking GitHub for the latest release…</p>
        </Match>
        <Match when={step("failed")}>
          {(s) => <p class="update-line update-error">{s().message}</p>}
        </Match>
        <Match when={info()}>
          {(i) => (
            <p class="update-line">
              {i().newer
                ? `FlacCompagnon ${i().latest} is available — you have ${i().current}.`
                : `You have the latest version, ${i().current}.`}
            </p>
          )}
        </Match>
      </Switch>

      <Show when={info()?.newer && info()?.notes}>
        <pre class="update-notes">{info()?.notes}</pre>
      </Show>

      <Show when={step("downloading")}>
        {(s) => (
          <div
            class="update-progress"
            role="progressbar"
            aria-valuemax={s().total}
            aria-valuenow={s().received}
          >
            <div style={{ width: `${s().total ? (100 * s().received) / s().total : 0}%` }} />
            <span>
              {fmtSize(s().received)} of {fmtSize(s().total)}
            </span>
          </div>
        )}
      </Show>

      <Show when={step("downloaded")}>
        {(s) => (
          <p class="update-line">
            Saved and checked: {s().path}. {installHint()}
          </p>
        )}
      </Show>

      <div class="update-actions">
        <Show when={step("downloaded")}>
          <Button class="btn" tone="primary" type="button" onClick={updates.openInstaller}>
            Open Installer
          </Button>
          <Button class="btn btn-ghost" tone="ghost" type="button" onClick={updates.showInstaller}>
            Show in Folder
          </Button>
        </Show>
        <Show when={!step("downloaded") && !step("downloading") && info()?.newer}>
          <Show when={info()?.asset}>
            {(asset) => (
              <Button
                class="btn"
                tone="primary"
                type="button"
                onClick={() => void updates.download()}
              >
                Download ({fmtSize(asset().size)})
              </Button>
            )}
          </Show>
          <Button
            class="btn btn-ghost"
            tone="ghost"
            type="button"
            onClick={updates.openReleasePage}
          >
            Release Page
          </Button>
        </Show>
        <Show when={step("failed")}>
          <Button
            class="btn btn-ghost"
            tone="ghost"
            type="button"
            onClick={() => void updates.check()}
          >
            Try Again
          </Button>
        </Show>
      </div>

      <label class="update-startup">
        <input
          type="checkbox"
          checked={updates.atStartup()}
          onInput={(ev) => updates.setAtStartup(ev.target.checked)}
        />
        <span>Check when FlacCompagnon starts (asks GitHub once per launch)</span>
      </label>
    </Modal>
  );
}
