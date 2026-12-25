export interface CheckChoice {
  name: string;
  label: string;
  labelFr: string;
  hint: string;
}

/** Every check, grouped as the Settings window shows them. */
export const CHECK_GROUPS: { title: string; checks: CheckChoice[] }[] = [
  {
    title: "Authenticity",
    checks: [
      {
        name: "authenticity",
        label: "Upscaling, upsampling, transcoding",
        labelFr: "Authenticité",
        hint: "The Detections column and authenticity findings.",
      },
      {
        name: "spectrum",
        label: "Spectral cutoff",
        labelFr: "Coupure spectrale",
        hint: "Cutoff and 85% spectral rolloff. Authenticity also uses the spectrum.",
      },
      {
        name: "bit-depth",
        label: "Real bit depth",
        labelFr: "Précision réelle",
        hint: "The Real bits column.",
      },
    ],
  },
  {
    title: "Integrity",
    checks: [
      {
        name: "flac-md5",
        label: "FLAC MD5 signature",
        labelFr: "Signature MD5 du FLAC",
        hint: "Decodes every FLAC frame against its stored MD5.",
      },
      {
        name: "fingerprints",
        label: "File MD5 and CRC32",
        labelFr: "Empreintes MD5 et CRC32 du fichier",
        hint: "Fingerprints of the file's bytes, for checksum lists.",
      },
    ],
  },
  {
    title: "Levels",
    checks: [
      {
        name: "loudness",
        label: "Loudness",
        labelFr: "Sonie",
        hint: "Integrated LUFS, momentary and short-term loudness, and loudness range.",
      },
      {
        name: "dynamics",
        label: "Dynamic range",
        labelFr: "Dynamique",
        hint: "DR, whole-track RMS and crest factor.",
      },
      {
        name: "noise-floor",
        label: "Noise floor estimate",
        labelFr: "Estimation du bruit de fond",
        hint: "Unweighted RMS of quiet passages with enough separation from typical levels.",
      },
      {
        name: "clipping",
        label: "Clipping and true peak",
        labelFr: "Écrêtage et crête vraie",
        hint: "Clipped samples, PCM min/max and the highest inter-sample peak in dBTP.",
      },
    ],
  },
  {
    title: "Channels",
    checks: [
      {
        name: "stereo",
        label: "Stereo and balance",
        labelFr: "Stéréo et balance",
        hint: "Mono and dual mono, channel balance and the global Side/Mid ratio.",
      },
      {
        name: "phase",
        label: "Phase",
        labelFr: "Phase",
        hint: "Global stereo correlation, polarity, local phase and band phase.",
      },
      {
        name: "hf-stereo",
        label: "High-frequency stereo",
        labelFr: "Stéréo dans les aigus",
        hint: "Side/Mid width in 6–20 kHz compared with 1.5–5 kHz, within Nyquist.",
      },
      {
        name: "dc-offset",
        label: "DC offset",
        labelFr: "Décalage continu",
        hint: "A constant offset on either channel.",
      },
    ],
  },
  {
    title: "Defects",
    checks: [
      {
        name: "clicks",
        label: "Clicks",
        labelFr: "Clics",
        hint: "Short impulses that may be audible.",
      },
      {
        name: "dropouts",
        label: "Dropouts",
        labelFr: "Coupures",
        hint: "Short silences inside the music.",
      },
    ],
  },
];
