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
        hint: "The Cutoff column; also needed by the authenticity checks.",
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
        name: "clipping",
        label: "Clipping and true peak",
        labelFr: "Écrêtage et crête vraie",
        hint: "Sample clipping and the highest inter-sample peak in dBTP.",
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
        hint: "Fake stereo, mono and channel balance.",
      },
      {
        name: "phase",
        label: "Phase",
        labelFr: "Phase",
        hint: "Polarity, band phase and local phase.",
      },
      {
        name: "hf-stereo",
        label: "High-frequency stereo",
        labelFr: "Stéréo dans les aigus",
        hint: "Stereo width above 10 kHz.",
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
