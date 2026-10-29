import { Button } from "@phemios/ui";
import { createEffect, createMemo, createSignal, on } from "solid-js";
// The form contains only a newly entered draft. A saved OS credential is
// represented by its presence indicator and is never read back into the input.
import { finishCredentialDraft } from "./credentialDraft";
import "./DiscogsCredentialSettings.css";
import { DraftRevision } from "./draftRevision";
import type { DiscogsCredential } from "./useDiscogsCredential";
export interface DiscogsCredentialSettingsProps {
  credential: DiscogsCredential;
}
export function DiscogsCredentialSettings(props: DiscogsCredentialSettingsProps) {
  const [draft, setDraft] = createSignal("");
  const [expanded, setExpanded] = createSignal(false);
  const revision = { current: new DraftRevision("discogs") };
  createEffect(
    on(
      () => [
        props.credential.error,
        props.credential.recoveryPending,
        props.credential.legacyCleanupPending,
      ],
      () => {
        if (
          props.credential.error ||
          props.credential.recoveryPending ||
          props.credential.legacyCleanupPending
        ) {
          setExpanded(true);
        }
      },
    ),
  );
  const unavailable = createMemo(() => !props.credential.ready || props.credential.busy);
  const forgettable = createMemo(
    () =>
      props.credential.configured ||
      props.credential.recoveryPending ||
      props.credential.legacyCleanupPending,
  );
  const status = createMemo(() =>
    !props.credential.ready
      ? "Checking system credential storage…"
      : props.credential.busy
        ? "Updating system credential storage…"
        : props.credential.configured
          ? "Token saved in system credential storage."
          : props.credential.error
            ? "Discogs is unavailable until secure storage is ready."
            : "No Discogs token saved.",
  );
  return (
    <details
      class="discogs-settings"
      open={expanded()}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>Discogs token{props.credential.configured ? " — saved" : ""}</summary>
      <p class="muted">
        Optional. MusicBrainz remains available without a saved Discogs token. Get a personal access
        token from discogs.com → Settings → Developers.
      </p>
      <p class="discogs-settings-status" role="status">
        {status()}
      </p>
      <input
        type="password"
        placeholder={
          props.credential.configured
            ? "Enter a replacement token"
            : "Discogs personal access token"
        }
        aria-label="New Discogs personal access token"
        autocomplete="off"
        spellcheck={false}
        value={draft()}
        onInput={(event) => {
          revision.current.touch();
          setDraft(event.target.value);
        }}
      />
      <div class="discogs-settings-actions">
        <Button
          class="btn btn-secondary"
          type="button"
          disabled={unavailable() || !draft().trim()}
          onClick={() =>
            void finishCredentialDraft(
              revision.current,
              () => props.credential.save(draft()),
              () => setDraft(""),
            )
          }
          tone="secondary"
        >
          Save token
        </Button>
        <Button
          class="btn btn-ghost"
          type="button"
          disabled={unavailable() || !forgettable()}
          onClick={() =>
            void finishCredentialDraft(revision.current, props.credential.forget, () =>
              setDraft(""),
            )
          }
          tone="ghost"
        >
          Forget token
        </Button>
        {(props.credential.error ||
          props.credential.recoveryPending ||
          props.credential.legacyCleanupPending) && (
          <Button
            class="btn btn-ghost"
            type="button"
            disabled={unavailable()}
            onClick={() => void props.credential.retry()}
            tone="ghost"
          >
            Retry secure storage
          </Button>
        )}
      </div>
      {props.credential.recoveryPending && (
        <p class="muted">
          A recovery copy is held in memory for this session. Retry or Forget before closing the
          app.
        </p>
      )}
      {props.credential.error && (
        <p class="discogs-settings-error" role="alert">
          {props.credential.error}
        </p>
      )}
    </details>
  );
}
