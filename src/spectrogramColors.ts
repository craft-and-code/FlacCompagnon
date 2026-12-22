/** Persisted native-menu values; existing monochrome preferences remain valid. */
export const SPECTROGRAM_COLORS = [
  "blue",
  "green",
  "amber",
  "violet",
  "blue_amber",
  "violet_amber",
  "blue_violet_amber",
  "legacy_intensity",
] as const;
export type SpectrogramColor = (typeof SPECTROGRAM_COLORS)[number];

/** The native menu checks its first entry until the stored preference arrives. */
export const DEFAULT_SPECTROGRAM_COLOR = SPECTROGRAM_COLORS[0];

/** Validate menu payloads and saved preferences against the same finite choices. */
export function isSpectrogramColor(value: unknown): value is SpectrogramColor {
  return SPECTROGRAM_COLORS.some((color) => color === value);
}
