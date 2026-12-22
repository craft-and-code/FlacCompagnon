// Local file admission is separate from presentation so late reads cannot restore a cleared report.
export const MAX_REPORT_BYTES = 16 * 1024 * 1024;

function normalizeLegacyDetections(text) {
  if (!/"transcoding"\s*:\s*"(?:none|detected|suspected)"|Upscaling: digital silence in /.test(text))
    return text;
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
    const detection = file?.detections;
    // Match the explicit legacy explanation used by the desktop reader. A
    // one-bit result alone is possible on non-silent audio.
    if (
      detection?.upscaling === true &&
      typeof detection.detail === "string" &&
      detection.detail.startsWith("Upscaling: digital silence in ") &&
      detection.detail.includes("all samples are zero")
    ) {
      file.detections = {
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
      continue;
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
        if (!/\.json$/i.test(file.name))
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
