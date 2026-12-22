import { createContext, useContext, type Accessor } from "solid-js";
import { defaults, type Options, type Snapshot } from "./model";

/** The standalone reader has no desktop colour preference. */
export const PreferredPalette = createContext<Accessor<Options["palette"]>>(() => defaults.palette);

/** Only explicit choices and restored versions pin a palette to a track. */
export type ViewDraft = { view: Snapshot; palettePinned: boolean };

export function useViewPalette() {
  const preferred = useContext(PreferredPalette);
  return (view: Snapshot): Snapshot => {
    const palette = preferred();
    return view.options.palette === palette
      ? view
      : { ...view, options: { ...view.options, palette } };
  };
}
