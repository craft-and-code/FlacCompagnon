import { Accessor, createEffect, createSignal, mergeProps, on } from "solid-js";
// App owns one credential session even while the tag panel is closed. The
// backend exposes presence only; the OS credential value never enters Solid.
import * as api from "../api";
import {
  DiscogsCredentialController,
  initialDiscogsCredential,
  type DiscogsCredentialSnapshot,
} from "./discogsCredential";
import { useLatest } from "./useLatest";
export interface DiscogsCredential extends DiscogsCredentialSnapshot {
  readyForLookup: () => Promise<boolean>;
  save: (token: string) => Promise<boolean>;
  forget: () => Promise<boolean>;
  retry: () => Promise<boolean>;
}
export function useDiscogsCredential(
  onError: Accessor<(message: string) => void>,
): DiscogsCredential {
  const [snapshot, setSnapshot] = createSignal(initialDiscogsCredential());
  const notify = useLatest(() => onError());
  const [controller] = createSignal(
    (() =>
      new DiscogsCredentialController(
        api,
        () => localStorage,
        setSnapshot,
        (message) => notify.current(message),
      ))(),
  );
  createEffect(
    on(
      () => [controller()],
      () => {
        void controller().initialize();
      },
    ),
  );
  const readyForLookup = () => controller().readyForLookup();
  const save = (token: string) => controller().save(token);
  const forget = () => controller().forget();
  const retry = () => controller().retry();
  return mergeProps(snapshot, {
    readyForLookup,
    save,
    forget,
    retry,
  });
}
