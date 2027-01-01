// Local file admission is separate from presentation so late reads cannot restore a cleared report.
export const MAX_REPORT_BYTES = 16 * 1024 * 1024;
export const isReportFile = (file) => /\.json$/i.test(file.name);

function normalizeLegacyDetections(text) {
  const legacyFields =
    /"transcoding"\s*:\s*"(?:none|detected|suspected)"|Upscaling: digital silence in |"Digital silence"| \(unverified\)"|"cutoff_hz"\s*:\s*0\b/;
  if (!legacyFields.test(text)) return text;
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    return text;
  }
  const report = document?.format === "flaccompagnon-report" ? document.report : document;
  const files = Array.isArray(report?.files) ? report.files : [report];
  let changed = false;
  for (const file of files) {
    let detection = file?.detections;
    // Match the explicit legacy explanation used by the desktop reader. A
    // one-bit result alone is possible on non-silent audio.
    if (
      detection?.upscaling === true &&
      typeof detection.detail === "string" &&
      detection.detail.startsWith("Upscaling: digital silence in ") &&
      detection.detail.includes("all samples are zero")
    ) {
      detection = file.detections = {
        summary: "Digital silence",
        detail: "All samples are zero on every channel. Effective bit depth is unknown.",
        upscaling: false,
        upsampling: false,
        transcoding: false,
        lossy: false,
      };
      file.real_bit_depth = null;
      file.bit_depth_evidence = null;
      file.badge = null;
      changed = true;
    }
    if (
      detection?.summary === "Clean" &&
      (detection.transcoding == null ||
        detection.transcoding === false ||
        detection.transcoding === "none") &&
      typeof file.badge === "string" &&
      file.badge.startsWith("DSD") &&
      file.badge.endsWith(" (unverified)")
    ) {
      file.detections = {
        summary: "Not analyzed",
        detail: "DSD header verified. Content analysis is unavailable for this source profile.",
        upscaling: false,
        upsampling: false,
        transcoding: false,
      };
      file.lattice_score = null;
      changed = true;
      continue;
    }
    const emptyLegacySpectrum =
      typeof file?.signal_revision === "number" &&
      file.signal_revision >= 5 &&
      file.signal_revision <= 10 &&
      file.spectral_rolloff_85_hz == null &&
      file.cutoff_hz === 0 &&
      file.cutoff_ratio === 0;
    if (
      (detection?.summary === "Digital silence" || emptyLegacySpectrum) &&
      (file.cutoff_hz != null ||
        file.cutoff_ratio != null ||
        file.spectral_rolloff_85_hz != null ||
        file.band_edge != null)
    ) {
      file.cutoff_hz = null;
      file.cutoff_ratio = null;
      file.spectral_rolloff_85_hz = null;
      file.band_edge = null;
      changed = true;
    }
    switch (detection?.transcoding) {
      case "detected":
      case "none":
        detection.transcoding = detection.transcoding === "detected";
        changed = true;
        break;
      case "suspected":
        // Keep the diagnostic text without promoting a suspicion to a detection.
        delete detection.transcoding;
        changed = true;
        break;
    }
  }
  return changed ? JSON.stringify(document) : text;
}

export function createReportImport({ show, clear, state }) {
  let generation = 0;
  return {
    async open(files) {
      if (!files?.length) return;
      const ticket = ++generation;
      state({ busy: true, error: null });
      try {
        if (files.length !== 1) throw new Error("Choose one JSON report at a time.");
        const file = files[0];
        if (!isReportFile(file))
          throw new Error("Choose a JSON report exported by FlacCompagnon.");
        if (file.size > MAX_REPORT_BYTES) throw new Error("The report exceeds the 16 MiB limit.");
        const document = await file.text();
        if (ticket !== generation) return;
        // show validates before replacing an existing report, including when the renderer loads lazily.
        await show(normalizeLegacyDetections(document), () => ticket === generation);
        if (ticket === generation) state({ busy: false, error: null, name: file.name });
      } catch (error) {
        if (ticket === generation)
          state({
            busy: false,
            error: error instanceof Error ? error.message : "Unable to read this report.",
          });
      }
    },
    cancel() {
      generation++;
      state({ busy: false, error: null });
    },
    reset() {
      generation++;
      clear();
      state({ busy: false, error: null, name: "" });
    },
  };
}
