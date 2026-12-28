import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSolid } from "./solid-build.mjs";

// The real hook over a fake save dialog and a fake `invoke`.
const actual = await loadSolid(
  `export { usePdfReport } from "./src/components/usePdfReport";
  export { useExportPreview } from "./src/inspection/previewStream";
  export { reportWarnings, english } from "./src/inspection/coverage";
  export { besideFiles, reportNameFrom } from "./src/format";`,
  {
    plugins: [
      {
        name: "mock-tauri",
        setup(builder) {
          builder.onResolve({ filter: /^@tauri-apps\/(api\/core|plugin-dialog)$/ }, (args) => ({
            path: args.path,
            namespace: "mock-tauri",
          }));
          builder.onLoad({ filter: /.*/, namespace: "mock-tauri" }, () => ({
            contents: `
              export class Channel {}
              export const invoke = (...args) => globalThis.__pdf.invoke(...args);
              export const save = (...args) => globalThis.__pdf.save(...args);`,
            loader: "js",
          }));
        },
      },
    ],
  },
);

const track = (path, more = {}) => ({
  path,
  file_name: path.split("/").pop(),
  format: "WAV",
  detections: { summary: "Clean", detail: "" },
  clipping: { clipped: false, clip_events: 0 },
  ...more,
});

function fixture({ dest = "/music/Album/Album.pdf", answer } = {}) {
  const seen = { saves: [], calls: [], toasts: [], steps: [] };
  let busy = false;
  globalThis.__pdf = {
    save: async (options) => {
      seen.saves.push(options);
      return typeof dest === "function" ? dest() : dest;
    },
    invoke: async (command, args) => {
      seen.calls.push([command, args]);
      if (answer instanceof Error) throw answer;
      return { path: args.dest, tracks: args.tracks.length, cancelled: false, without_charts: [], ...answer };
    },
  };
  const generate = actual.usePdfReport({
    withPreview: actual.useExportPreview().run,
    busy: () => busy,
    start: () => seen.steps.push("start"),
    finish: async () => seen.steps.push("finish"),
    onToast: (message, kind) => seen.toasts.push([message, kind]),
  });
  return { generate, seen, setBusy: (value) => (busy = value) };
}

test("the selected tracks reach the backend in order with the list's own warnings", async () => {
  const { generate, seen } = fixture();
  const files = [
    track("/music/Album/b.wav", { fake_stereo: true }),
    track("/music/Album/a.wav"),
  ];
  await generate(files);
  assert.equal(seen.saves[0].defaultPath, "/music/Album/Album.pdf");
  const [command, { dest, tracks, created }] = seen.calls[0];
  assert.equal(command, "save_pdf_report");
  assert.equal(dest, "/music/Album/Album.pdf");
  assert.deepEqual(tracks.map((item) => item.file.path), files.map((file) => file.path));
  assert.deepEqual(tracks.map((item) => item.warnings), [["Nearly identical stereo channels"], []]);
  assert.match(created, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  assert.deepEqual(seen.toasts, [["PDF saved (2 tracks).", undefined]]);
  assert.deepEqual(seen.steps, ["start", "finish"]);
});

test("one track names the PDF after itself", async () => {
  const { generate, seen } = fixture();
  await generate([track("/music/Album/01 - Song.flac")]);
  assert.equal(seen.saves[0].defaultPath, "/music/Album/01 - Song.pdf");
});

test("nothing starts without a selection, a destination or a free worker", async () => {
  const empty = fixture();
  await empty.generate([]);
  assert.equal(empty.seen.saves.length, 0);

  const dismissed = fixture({ dest: null });
  await dismissed.generate([track("/a.wav")]);
  assert.deepEqual([dismissed.seen.calls, dismissed.seen.steps], [[], []]);

  // Another batch may start while the dialog is open.
  const raced = fixture({ dest: () => (raced.setBusy(true), "/a.pdf") });
  await raced.generate([track("/a.wav")]);
  assert.equal(raced.seen.calls.length, 0);
});

test("a second click cannot open a second dialog", async () => {
  let answer;
  const { generate, seen } = fixture({ dest: () => new Promise((resolve) => (answer = resolve)) });
  const first = generate([track("/a.wav")]);
  await generate([track("/a.wav")]);
  assert.equal(seen.saves.length, 1);
  answer("/a.pdf");
  await first;
  assert.equal(seen.calls.length, 1);
});

test("missing charts, cancellation and failures are reported and always finish", async () => {
  const partial = fixture({ answer: { without_charts: ["a.wav"] } });
  await partial.generate([track("/a.wav")]);
  assert.equal(partial.seen.toasts[0][0], "PDF saved (1 track, 1 without charts).");

  const cancelled = fixture({ answer: { cancelled: true } });
  await cancelled.generate([track("/a.wav")]);
  assert.equal(cancelled.seen.toasts[0][0], "PDF report cancelled. Nothing was written.");

  const failed = fixture({ answer: new Error("disk full") });
  await failed.generate([track("/a.wav")]);
  assert.deepEqual(failed.seen.toasts[0], ["Error: disk full", "error"]);
  assert.deepEqual(failed.seen.steps, ["start", "finish"]);
});

test("report warnings drop positions so equal findings can be counted", () => {
  const events = [{ start_secs: 3.5, duration_secs: 0.001, channel: 1 }];
  const file = track("/a.wav", {
    ext_mismatch: true,
    discontinuities: { clicks: { count: 1, events }, dropouts: { count: 0, events: [] } },
  });
  assert.deepEqual(actual.reportWarnings(file, actual.english), [
    "File extension mismatch",
    "Possible click",
  ]);
  assert.deepEqual(actual.reportWarnings({ ...file, error: "broken" }, actual.english), []);
});
