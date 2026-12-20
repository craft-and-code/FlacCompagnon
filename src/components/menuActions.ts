// Native menu events use the same availability gate as the toolbar. The OS
// menu can still emit an action while the corresponding webview control is disabled.
import type { SpectrogramColor, SpectrogramSize } from "../types";
import { isSpectrogramColor } from "../spectrogramColors";
export interface MenuActions {
  exportM3u: () => void;
  exportM3uExtended: () => void;
  exportCsv: () => void;
  exportJson: () => void;
  openReport: () => void;
  measureAlbumLoudness: () => void;
  reset: () => void;
  setSpectrogramSize: (size: SpectrogramSize) => void;
  setSpectrogramColor: (color: SpectrogramColor) => void;
}
export function dispatchMenuAction(action: string, actions: MenuActions, enabled: boolean): void {
  if (!enabled) return;
  if (action.startsWith("spectrogram_color_")) {
    const color = action.slice("spectrogram_color_".length);
    if (isSpectrogramColor(color)) actions.setSpectrogramColor(color);
    return;
  }
  switch (action) {
    case "export_m3u":
      actions.exportM3u();
      break;
    case "export_m3u_extended":
      actions.exportM3uExtended();
      break;
    case "export_csv":
      actions.exportCsv();
      break;
    case "export_json":
      actions.exportJson();
      break;
    case "open_report":
      actions.openReport();
      break;
    case "measure_album_loudness":
      actions.measureAlbumLoudness();
      break;
    case "reset":
      actions.reset();
      break;
    case "spectrogram_size_small":
      actions.setSpectrogramSize("half");
      break;
    case "spectrogram_size_full":
      actions.setSpectrogramSize("full");
      break;
  }
}
