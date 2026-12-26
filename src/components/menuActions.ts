// Native menu events use the same availability gate as the toolbar. The OS
// menu can still emit an action while the corresponding webview control is disabled.
import type { SpectrogramColor, SpectrogramSize } from "../types";
import type { SpectrogramLoad, SpectrogramSpeed } from "../inspection/spectrogramPrefs";
import { isSpectrogramColor } from "../spectrogramColors";
export interface MenuActions {
  exportM3u: () => void;
  exportM3uExtended: () => void;
  exportCsv: () => void;
  exportJson: () => void;
  exportPdf: () => void;
  openReport: () => void;
  openAudioFolder?: () => void;
  analyzeFolders?: () => void;
  openFileSpectrogram: () => void;
  generateSpectrograms: () => void;
  measureAlbumLoudness: () => void;
  addMissingMd5: () => void;
  compareSelectedFiles: () => void;
  reset: () => void;
  setSpectrogramSize: (size: SpectrogramSize) => void;
  setSpectrogramColor: (color: SpectrogramColor) => void;
  setSpectrogramSpeed: (speed: SpectrogramSpeed) => void;
  setSpectrogramLoad: (load: SpectrogramLoad) => void;
}
const SPEEDS: Record<string, SpectrogramSpeed> = {
  spectrogram_speed_normal: "normal",
  spectrogram_speed_fast: "fast",
};
const LOADS: Record<string, SpectrogramLoad> = {
  spectrogram_load_auto: "auto",
  spectrogram_load_click: "click",
};
export function dispatchMenuAction(action: string, actions: MenuActions, enabled: boolean): void {
  // Set spectrogram preferences without interrupting an analysis already in progress.
  if (action in SPEEDS) return actions.setSpectrogramSpeed(SPEEDS[action]);
  if (action in LOADS) return actions.setSpectrogramLoad(LOADS[action]);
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
    case "export_pdf":
      actions.exportPdf();
      break;
    case "open_report":
      actions.openReport();
      break;
    case "open_audio_folder":
      actions.openAudioFolder?.();
      break;
    case "analyze_folders":
      actions.analyzeFolders?.();
      break;
    case "open_file_spectrogram":
      actions.openFileSpectrogram();
      break;
    case "generate_spectrograms":
      actions.generateSpectrograms();
      break;
    case "measure_album_loudness":
      actions.measureAlbumLoudness();
      break;
    case "add_flac_md5":
      actions.addMissingMd5();
      break;
    case "compare":
      actions.compareSelectedFiles();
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
