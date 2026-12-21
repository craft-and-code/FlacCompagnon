import { Accessor, createEffect, createSignal, on } from "solid-js";
import * as api from "../api";
import {
  setSpectrogramLoad,
  setSpectrogramSpeed,
  spectrogramLoad,
  spectrogramSpeed,
} from "../inspection/spectrogramPrefs";
import { DEFAULT_SPECTROGRAM_COLOR, isSpectrogramColor } from "../spectrogramColors";
import type { SpectrogramColor, SpectrogramSize } from "../types";
export const SPECTROGRAM_SIZE_STORAGE_KEY = "spectrogramSize";
export const SPECTROGRAM_COLOR_STORAGE_KEY = "spectrogramColor";
export function readSpectrogramSize(value: string | null): SpectrogramSize {
  return value === "full" ? "full" : "half";
}
export function readSpectrogramColor(value: string | null): SpectrogramColor {
  return isSpectrogramColor(value) ? value : DEFAULT_SPECTROGRAM_COLOR;
}
export function writeSpectrogramSize(storage: Pick<Storage, "setItem">, value: SpectrogramSize) {
  storage.setItem(SPECTROGRAM_SIZE_STORAGE_KEY, value);
}
function usePreference<T extends string>(
  key: Accessor<string>,
  read: Accessor<(value: string | null) => T>,
  synchronize: Accessor<(value: T) => Promise<void>>,
) {
  const [value, setValue] = createSignal<T>(
    (() => {
      try {
        return read()(localStorage.getItem(key()));
      } catch {
        return read()(null);
      }
    })(),
  );
  createEffect(
    on(
      () => [key(), value(), synchronize()],
      () => {
        try {
          localStorage.setItem(key(), value());
        } catch {
          /* Storage may be unavailable. */
        }
        void synchronize()(value()).catch(() => {
          /* The local preference remains usable. */
        });
      },
    ),
  );
  return [value, setValue] as const;
}
export function useSpectrogramSettings() {
  const [size, setSize] = usePreference(
    () => SPECTROGRAM_SIZE_STORAGE_KEY,
    () => readSpectrogramSize,
    () => api.syncSpectrogramSize,
  );
  const [color, setColor] = usePreference(
    () => SPECTROGRAM_COLOR_STORAGE_KEY,
    () => readSpectrogramColor,
    () => api.syncSpectrogramColor,
  );
  // The inspector's two choices live in spectrogramPrefs (its toolbar sets
  // them too); only their menu checkmarks are kept in step here.
  createEffect(() => void api.syncSpectrogramSpeed(spectrogramSpeed()).catch(() => {}));
  createEffect(() => void api.syncSpectrogramLoad(spectrogramLoad()).catch(() => {}));
  return {
    setSpeed: setSpectrogramSpeed,
    setLoad: setSpectrogramLoad,
    get size() {
      return size();
    },
    setSize,
    get color() {
      return color();
    },
    setColor,
  };
}
