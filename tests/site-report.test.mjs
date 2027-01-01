import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";
import { createReportImport, MAX_REPORT_BYTES } from "../site/report-import.js";
import { reportPage } from "../scripts/site/report-page.mjs";
import { reportTranslate } from "../site/report-copy.js";

// The parser's only browser initialization is Solid's event registration; no DOM rendering is simulated.
globalThis.window = { document: { addEventListener() {} } };
const { parseAnalysisDocument, mountAnalysisReport } =
  await import("../site/vendor/phemios-analysis/flac-analysis-report.js");
delete globalThis.window;
const track = (name = "Track.flac") => ({
  file_name: name,
  format: "FLAC",
  flac_md5: { state: "Match" },
});
const envelope = (files) =>
  JSON.stringify({ format: "flaccompagnon-report", version: 1, report: { files } });
const file = (text, extra = {}) => ({
  name: "report.json",
  size: text.length,
  text: async () => text,
  ...extra,
});
function fixture() {
  let shown = null;
  const states = [];
  const importer = createReportImport({
    show: async (text, current) => {
      const parsed = parseAnalysisDocument(text);
      if (current()) shown = parsed;
    },
    clear: () => {
      shown = null;
    },
    state: (next) => states.push(next),
  });
  return {
    importer,
    states,
    get shown() {
      return shown;
    },
  };
}

test("website import preserves album order and accepts legacy and single-track reports", async () => {
  const f = fixture();
  await f.importer.open([file(envelope([track("B.flac"), track("A.flac")]))]);
  assert.deepEqual(
    f.shown.map((row) => row.source_data.file_name),
    ["B.flac", "A.flac"],
  );
  await f.importer.open([file(JSON.stringify({ files: [track()] }))]);
  assert.equal(f.shown.length, 1);
  await f.importer.open([file(JSON.stringify(track()))]);
  assert.equal(f.shown[0].source_data.flac_md5.state, "Match");
});

test("invalid JSON, unsupported versions and malformed evidence preserve the displayed report", async () => {
  const f = fixture();
  await f.importer.open([file(envelope([track()]))]);
  const previous = f.shown;
  for (const text of [
    "not JSON",
    "{}",
    envelope([]),
    envelope([{}, track()]),
    envelope([{ ...track(), sample_rate: -1 }]),
    envelope([track()]).replace('"version":1', '"version":2'),
  ]) {
    await f.importer.open([file(text)]);
    assert.equal(f.shown, previous);
    assert.ok(f.states.at(-1).error);
  }
});

test("website import recognizes explicit legacy silence without reclassifying one-bit signals", async () => {
  const f = fixture();
  const row = (detail) => ({
    ...track(),
    real_bit_depth: 1,
    bit_depth_evidence: { method: "Stored", stored_bits: 1 },
    detections: { upscaling: true, detail, summary: "Flagged" },
  });
  const silent = row("Upscaling: digital silence in 24-bit PCM (all samples are zero; reported as 1 bit by convention)");
  await f.importer.open([file(envelope([silent, row("Samples use one bit.")]))]);
  const [zero, signal] = f.shown.map(({ source_data }) => source_data);
  assert.equal(zero.detections.summary, "Digital silence");
  assert.equal(zero.detections.upscaling, false);
  assert.equal(zero.real_bit_depth, null);
  assert.equal(zero.bit_depth_evidence, null);
  assert.equal(signal.detections.upscaling, true);
  assert.equal(signal.real_bit_depth, 1);
});

test("website import preserves evidence from reports with the original transcoding verdicts", async () => {
  const f = fixture();
  const detection = (transcoding) => ({
    upscaling: false,
    upsampling: false,
    transcoding,
    detail: "Spectral analysis detail",
    summary: "Clean",
  });
  await f.importer.open([file(envelope(
    ["none", "detected", "suspected"].map((verdict) => ({
      ...track(`${verdict}.flac`),
      detections: detection(verdict),
    })),
  ))]);
  assert.deepEqual(f.shown.map(({ source_data }) => source_data.detections.transcoding), [
    false,
    true,
    undefined,
  ]);
  assert.equal(f.shown[2].source_data.detections.detail, "Spectral analysis detail");
  const displayed = f.shown;
  await f.importer.open([file(envelope([{ ...track(), detections: detection("unexpected") }]))]);
  assert.equal(f.shown, displayed);
  assert.ok(f.states.at(-1).error);
});

test("website import hides unmeasured DSD verdicts and silence cutoffs", async () => {
  const f = fixture();
  const dsd = {
    file_name: "Header only.dsf",
    format: "DSD64",
    badge: "DSD64 (unverified)",
    detections: { summary: "Clean", detail: "Content analysis is unavailable." },
  };
  const silent = {
    ...track("Silent.flac"),
    cutoff_hz: 0,
    cutoff_ratio: 0,
    spectral_rolloff_85_hz: null,
    detections: { summary: "Digital silence" },
  };
  const dc = { ...silent, file_name: "DC.flac", detections: { summary: "Clean" },
    spectral_rolloff_85_hz: 0, signal_revision: 10 };
  await f.importer.open([file(envelope([dsd, silent, dc]))]);
  const [unmeasured, zero, measured] = f.shown.map(({ source_data }) => source_data);
  assert.equal(unmeasured.detections.summary, "Not analyzed");
  assert.equal(zero.cutoff_hz, null);
  assert.equal(zero.cutoff_ratio, null);
  assert.equal(measured.cutoff_hz, 0);
});

test("oversized or multiple dropped files are rejected before reading", async () => {
  const f = fixture();
  const unreadable = file("", {
    size: MAX_REPORT_BYTES + 1,
    text: () => {
      throw new Error("must not read");
    },
  });
  await f.importer.open([unreadable]);
  assert.match(f.states.at(-1).error, /16 MiB/);
  await f.importer.open([unreadable, unreadable]);
  assert.match(f.states.at(-1).error, /one JSON/);
  await f.importer.open([file("{}", { name: "audio.flac" })]);
  assert.match(f.states.at(-1).error, /JSON report/);
  assert.throws(() => parseAnalysisDocument(envelope(Array.from({ length: 2001 }, () => track()))));
});

test("clear and newer drops prevent late reads from restoring an earlier report", async () => {
  const f = fixture();
  let finish;
  const delayed = file("", {
    text: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const first = f.importer.open([delayed]);
  f.importer.reset();
  finish(envelope([track("old.flac")]));
  await first;
  assert.equal(f.shown, null);
  const second = f.importer.open([delayed]);
  await f.importer.open([file(envelope([track("new.flac")]))]);
  finish(envelope([track("old.flac")]));
  await second;
  assert.equal(f.shown[0].source_data.file_name, "new.flac");
  await f.importer.open([]);
  assert.equal(f.shown[0].source_data.file_name, "new.flac");
});

test("untrusted filenames and diagnostics remain literal report data", () => {
  const value = '<img src="https://example.invalid/leak" onerror="alert(1)">';
  const rows = parseAnalysisDocument(
    envelope([{ ...track(value), detections: { detail: value } }]),
  );
  assert.equal(rows[0].source_data.file_name, value);
  assert.equal(rows[0].source_data.detections.detail, value);
});

test("choosing audio can cancel a pending replacement without clearing the current report", async () => {
  const f = fixture();
  await f.importer.open([file(envelope([track()]))]);
  const current = f.shown;
  let release;
  const pending = f.importer.open([
    file("", {
      text: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    }),
  ]);
  f.importer.cancel();
  release(envelope([track("stale.flac")]));
  await pending;
  assert.equal(f.shown, current);
  assert.equal(f.states.at(-1).busy, false);
});

test("both reader pages deny network connections and expose local-only import", () => {
  for (const language of ["fr", "en"]) {
    const html = reportPage(language);
    assert.match(html, /connect-src 'none'/);
    assert.match(html, /form-action 'none'/);
    assert.match(html, /<flac-report-viewer>/);
    assert.doesNotMatch(html, /src="https?:/);
    assert.match(html, new RegExp('<html lang="' + language + '"'));
  }
  assert.match(reportTranslate("en")("Le fichier JSON est illisible."), /JSON file/);
  assert.doesNotMatch(
    reportTranslate("en")(
      "Conforme dans le rapport ; le fichier actuel n’a pas été vérifié par Phémios.",
    ),
    /Phémios/,
  );
});

test("the web report presents measured values without slider rails", async () => {
  const css = await readFile(new URL("../site/report-viewer.css", import.meta.url), "utf8");
  const dom = new JSDOM('<div class="reader-details"></div>');
  const { window } = dom;
  const style = window.document.createElement("style");
  style.textContent = css;
  window.document.head.append(style);
  globalThis.window = window;
  globalThis.document = window.document;
  let view;
  try {
    view = mountAnalysisReport(window.document.querySelector(".reader-details"), {
      document: JSON.stringify({ ...track(), integrated_lufs: -13.2, dr_db: 11 }),
      locale: "en",
      translate: reportTranslate("en"),
    });
    const card = window.document.querySelector(".far-measures figure");
    assert.match(card.textContent, /-13\.2\s*LUFS/);
    assert.match(card.querySelector("p").textContent, /zero/);
    assert.equal(window.getComputedStyle(card.querySelector(".far-marker-hint")).display, "none");
    assert.equal(window.getComputedStyle(card.querySelector(".far-scale-labels")).display, "none");
    assert.notEqual(window.getComputedStyle(card.querySelector("p")).display, "none");
    assert.equal(window.getComputedStyle(window.document.querySelector(".far-integrity")).display, "none");
  } finally {
    view?.dispose();
    delete globalThis.window;
    delete globalThis.document;
    window.close();
  }
});

test("the web report shares integrity controls and updates them with the selected track", async () => {
  const { window } = new JSDOM('<div id="reader"></div>');
  const globalKeys = ["window", "document", "Node", "HTMLElement"];
  const previous = Object.fromEntries(globalKeys.map((key) => [key, globalThis[key]]));
  for (const key of globalKeys) globalThis[key] = window[key];
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const copied = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (hash) => copied.push(hash) },
  });
  let dispose;
  try {
    const styles = await Promise.all(["../site/report-viewer.css", "../site/reader/inspection.css", "../src/shared.css"]
      .map((path) => readFile(new URL(path, import.meta.url), "utf8")));
    const style = window.document.createElement("style");
    style.textContent = styles.join("\n");
    window.document.head.append(style);
    const { mountReader } = await loadSolid(
      'export { mountReader } from "./site/reader/inspection.tsx";', {}, "dom",
    );
    let importer;
    let legacyTrack;
    const root = window.document.querySelector("#reader");
    dispose = mountReader(root, {
      french: false,
      parse: parseAnalysisDocument,
      render: (_element, track) => {
        legacyTrack = track;
        return () => {};
      },
      translate: (message) => message,
      reportImport: (callbacks) => {
        importer = callbacks;
        return { open: async () => {}, cancel: () => {}, reset: () => {} };
      },
    });
    const reader = root.querySelector(".reader");
    const drop = reader.querySelector(".report-drop");
    drop.dispatchEvent(new window.Event("dragenter", { bubbles: true }));
    assert.equal(reader.dataset.dragging, "true");
    const rules = [...style.sheet.cssRules];
    assert.match(rules.find((rule) => rule.selectorText === ".report-drop").style.border, /dashed/);
    const readerDragRule = rules.find((rule) => rule.selectorText === '.reader[data-dragging="true"]');
    assert.doesNotMatch(readerDragRule?.style.outline ?? "", /dashed/);
    drop.dispatchEvent(new window.Event("dragleave", { bubbles: true }));
    assert.equal(reader.dataset.dragging, "false");
    const first = {
      ...track("A.flac"), path: "/album/A.flac", channels: 2,
      sample_rate: 44100, declared_bits: 16,
      bitrate_kbps: 900, bitrate_estimate: { kbps: 320, basis: "lower" },
      detections: { summary: "Clean", detail: "No alerts" },
      clipping: { clipped: false, clip_events: 0, clipped_samples: 0, peak: 0,
        peak_dbfs: null, true_peak: 0, true_peak_dbtp: null },
      file_md5: "56f05ed35615d6b985848e6382572d34", file_crc32: "f9d1cda8",
    };
    importer.show(envelope([first]), () => true);
    assert.equal(root.querySelector(".track-title h2").textContent, "A.flac");
    const second = {
      ...track("B.flac"), path: "/album/B.flac", flac_md5: { state: "Mismatch" },
      detections: { upsampling: true, summary: "Flagged" },
      clipping: first.clipping, pcm_range: { min: 0, max: 0 },
    };
    importer.show(envelope([
      { ...first, album_loudness: {
        files: [{ path: first.path }, { path: second.path }],
        measurement: { integrated_lufs: -19.25 },
      } },
      second,
      { ...track("C.flac"), path: "/other/C.flac", flac_md5: { state: "NoSignature" } },
    ]), () => true);
    const pick = (index) => {
      const select = root.querySelector(".reader-name select");
      select.selectedIndex = index;
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    };
    const measurement = (label) => [...root.querySelectorAll(".reader-details dt")]
      .find((term) => term.textContent === label).nextElementSibling.textContent;
    const shield = () => root.querySelector(".track-title .track-md5-shield");
    const copy = (label) => root.querySelector(`.track-report-table button[aria-label="${label}"]`);
    assert.equal(shield().getAttribute("aria-label"), "FLAC MD5 verified");
    assert.match(root.querySelector(".track-badges").textContent, /CD.*Clean/);
    const clean = root.querySelector(".track-badges .phemios-status-clean");
    assert.equal(clean.title, "No alerts");
    assert.equal(window.getComputedStyle(clean).cursor, "help");
    assert.equal(root.querySelector(".track-report-table caption").textContent, "Source & integrity");
    assert.equal(measurement("Bitrate"), "900 kbps");
    assert.equal(measurement("Est. bitrate"), "⚠ 320 kbps");
    copy("Copy File MD5").click();
    copy("Copy File CRC32").click();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(copied, [first.file_md5, first.file_crc32]);
    assert.equal(legacyTrack.file_md5, undefined);
    assert.equal(legacyTrack.file_crc32, undefined);
    assert.equal(legacyTrack.clipping, undefined);
    assert.equal(measurement("Clipped samples"), "—");
    assert.equal(measurement("Album loudness"), "-19.25 LUFS");
    pick(1);
    assert.equal(shield().getAttribute("aria-label"), "FLAC MD5 mismatch");
    assert.equal(shield().classList.contains("track-md5-shield-error"), true);
    const upsampled = root.querySelector(".track-badges .phemios-status-upsampled");
    assert.equal(window.getComputedStyle(upsampled).cursor, "help");
    assert.match(upsampled.title, /signs of upsampling/);
    assert.equal(copy("Copy File MD5"), null);
    assert.deepEqual(legacyTrack.clipping, first.clipping);
    assert.equal(measurement("Clipped samples"), "0");
    assert.equal(measurement("Album loudness"), "-19.25 LUFS");
    pick(2);
    assert.equal(shield(), null);
    assert.equal(measurement("Album loudness"), "Not measured");

    // The pinned parser accepts old flat MD5 states and passes through the quality badge.
    importer.show(JSON.stringify({
      ...first, flac_md5: undefined, md5_state: "Mismatch", badge: 42,
    }), () => true);
    assert.equal(shield().getAttribute("aria-label"), "FLAC MD5 mismatch");
    assert.match(root.querySelector(".track-report-table").textContent, /MD5.*Mismatch/);
    assert.doesNotMatch(root.querySelector(".inspect-results").textContent, /MD5 · unverified/);
    assert.match(root.querySelector(".track-badges").textContent, /CD.*Clean/);

    // Checks explicitly omitted by the report cannot supply badges or copy actions.
    importer.show(envelope([{
      ...first, flac_md5: undefined, md5_state: "Match", analyses_run: [],
    }]), () => true);
    assert.equal(shield(), null);
    assert.equal(root.querySelector(".track-badges .phemios-status-clean"), null);
    assert.equal(copy("Copy File MD5"), null);
    assert.match(root.querySelector(".track-report-table td").title, /not requested/);
  } finally {
    dispose?.();
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else delete navigator.clipboard;
    for (const key of globalKeys) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
    window.close();
  }
});

test("the vendored renderer matches its immutable provenance", async () => {
  const bundle = await readFile(
    new URL("../site/vendor/phemios-analysis/flac-analysis-report.js", import.meta.url),
  );
  const provenance = JSON.parse(
    await readFile(new URL("../site/vendor/phemios-analysis/provenance.json", import.meta.url)),
  );
  assert.equal(createHash("sha256").update(bundle).digest("hex"), provenance.sha256);
  assert.match(provenance.revision, /^[a-f0-9]{40}$/);
  assert.doesNotMatch(bundle.toString(), /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/);
});

test("only freshly analyzed FLACs are labeled as local measurements", async () => {
  const { window } = new JSDOM("<main></main>");
  globalThis.window = window;
  globalThis.document = window.document;
  try {
    const { reportRenderer } = await import("../site/report-render.js");
    const host = document.querySelector("main");
    const imported = reportRenderer("en", reportTranslate("en"))(host, track());
    assert.match(host.textContent, /current file not verified/);
    imported();
    for (const locale of ["en", "fr"]) {
      const render = reportRenderer(locale, reportTranslate(locale, "local"));
      const dispose = render(host, track());
      assert.doesNotMatch(host.textContent, /not verified|does not reverify|non vérifié|ne revérifie/);
      assert.match(host.textContent, /Local analysis|Analyse locale/);
      dispose();
    }
  } finally {
    delete globalThis.window;
    delete globalThis.document;
    window.close();
  }
});
