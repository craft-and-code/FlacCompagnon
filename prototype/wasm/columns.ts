import { ALL_COLUMNS, type ColumnDef, type ColumnKey } from "../../src/components/resultColumns";
import type { Translator } from "../../src/inspection/model";

const french: Partial<Record<ColumnKey, string>> = {
  quality: "Qualité",
  rate: "Fréquence",
  realBits: "Bits réels",
  bitrate: "Débit",
  estBitrate: "Débit estimé",
  length: "Durée",
  modified: "Modification",
  size: "Taille",
  detections: "Détections",
  checks: "Contrôles",
  cutoff: "Coupure",
  channels: "Canaux",
  stereo: "Stéréo",
  localPhase: "Phase locale",
  bandPhase: "Phase par bande",
  hfStereo: "Stéréo HF",
  clicks: "Impulsions",
  dropouts: "Coupures",
  clipping: "Écrêtage",
  dynamics: "Dynamique",
  trackRms: "RMS de la piste",
  crestFactor: "Facteur de crête",
  folder: "Dossier",
  path: "Chemin",
  fileMd5: "MD5 du fichier",
  fileCrc32: "CRC32 du fichier",
};

// Inherit the app's order, including its insertion points for new columns.
// The browser has no tag cache or album-level pass.
export function browserColumns(t: Translator): ColumnDef[] {
  return ALL_COLUMNS.filter(
    (col) =>
      !["artist", "album", "title", "track", "year", "genre", "encoder", "albumLoudness"].includes(
        col.key,
      ),
  ).map((col) => ({
    ...col,
    label: t(col.label, french[col.key] ?? col.label),
  }));
}
