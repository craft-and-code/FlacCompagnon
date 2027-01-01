import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { loadSolid } from "./solid-build.mjs";

const { createRoot, useBatch, dropped, picked, fixtureFiles } = await loadSolid(
  `export { createRoot } from "solid-js";
   export { fixtureFiles } from "./tests/analysis-fixtures";
   export { useBatch } from "./prototype/wasm/useBatch";
   export { dropped, picked } from "./prototype/wasm/inputs";`,
  {},
  "dom",
);

function workers(t) {
  const jobs = [];
  const original = globalThis.Worker;
  globalThis.Worker = class {
    postMessage(data) {
      this.data = data;
      jobs.push(this);
    }
    terminate() {
      this.stopped = true;
    }
    send(data) {
      this.onmessage({ data });
    }
  };
  t.after(() => {
    if (original) globalThis.Worker = original;
    else delete globalThis.Worker;
  });
  return jobs;
}

function page(t) {
  const jobs = workers(t);
  const batch = createRoot((dispose) => {
    t.after(dispose);
    return useBatch((en) => en);
  });
  const start = (...files) => batch.start(() => picked(files), true);
  return { batch, start, jobs };
}

const sample = new File(["fLaC"], "test.flac");
const result = {
  report: { ...fixtureFiles(1)[0], file_name: sample.name },
  timing: { elapsedMs: 42, wasmBytes: 8000 },
};

test("a failed WebAssembly worker launch leaves the next selection usable", async (t) => {
  const { batch, jobs, start } = page(t);
  const Worker = globalThis.Worker;
  globalThis.Worker = class {
    constructor() {
      throw new Error("Workers unavailable");
    }
  };
  await start(sample);
  assert.equal(batch.progress(), undefined);
  assert.match(batch.errors()[0], /Workers unavailable/);
  globalThis.Worker = Worker;
  const task = start(sample);
  await tick();
  jobs[0].send(result);
  await task;
  assert.equal(batch.current().file, sample);
  assert.deepEqual(batch.errors(), []);
});

test("a worker failure during decoding marks only that row and continues the folder", async (t) => {
  const { batch, jobs, start } = page(t);
  const task = start(new File([], "01.flac"), new File([], "02.flac"), sample);
  await tick();
  jobs[0].send({ stage: "decoding" });
  jobs[0].onerror({ message: "Worker stopped" });
  await tick();
  assert.ok(jobs[0].stopped);
  assert.match(batch.rows()[0].error, /stopped during analysis/);
  jobs[1].onmessageerror();
  await tick();
  assert.match(batch.rows()[1].error, /Cannot read/);
  jobs[2].send(result);
  await task;
  assert.equal(batch.results()[0].file, sample);
  assert.equal(batch.progress(), undefined);
  assert.deepEqual(batch.errors(), []);
});

test("a selection with no FLAC files does not discard the previous results", async (t) => {
  const { batch, jobs, start } = page(t);
  const task = batch.start(() => picked([sample]), true, true);
  await tick();
  jobs[0].send(result);
  await task;
  const rows = batch.rows();
  assert.equal(rows.length, 1);
  await start(new File([], "cover.jpg"));
  assert.match(batch.errors()[0], /No FLAC/);
  assert.equal(batch.rows(), rows);
  assert.equal(batch.results()[0].file, sample);
  assert.equal(jobs.length, 1);
  const replacement = start(sample);
  await tick();
  assert.equal(batch.isBatch(), false);
  jobs[1].send(result);
  await replacement;
  assert.equal(batch.current().file, sample);
  assert.deepEqual(batch.errors(), []);
});

test("cancelled WebAssembly work cannot replace a retry or stop its worker", async (t) => {
  const { jobs, start, batch } = page(t);
  const first = start(sample);
  await tick();
  batch.stop();
  const second = start(sample);
  await first;
  assert.equal(jobs[0].stopped, true);
  jobs[1].send({ stage: "decoding" });
  jobs[0].send({ error: "Late result" });
  jobs[0].send({ stage: "probing" });
  jobs[0].onerror({ message: "Late failure" });
  assert.equal(batch.progress().stage, "decoding");
  assert.ok(!jobs[1].stopped);
  jobs[1].send({ error: "Unreadable FLAC" });
  await second;
  assert.match(batch.errors()[0], /Unreadable FLAC/);
  assert.equal(batch.progress(), undefined);
  assert.equal(batch.selectedFile(), undefined);
  assert.equal(jobs[1].stopped, true);
});

test("dropped folders read every page and preserve identical names in subfolders", async () => {
  const directory = (...pages) => ({
    isDirectory: true,
    createReader: () => ({ readEntries: (resolve) => resolve(pages.shift() ?? []) }),
  });
  const entry = (path, name = "song.FLAC") => ({
    isFile: true,
    isDirectory: false,
    name,
    fullPath: "/" + path + "/" + name,
    file: (resolve) => resolve(new File([], name)),
  });
  const dir = directory([entry("one"), entry("one", "cover.png")], [directory([entry("two")])]);
  const data = { items: [{ kind: "file", webkitGetAsEntry: () => dir }] };
  const inputs = await dropped(data, new AbortController().signal);
  assert.deepEqual(
    inputs.map((item) => item.path),
    ["one/song.FLAC", "two/song.FLAC"],
  );
  const direct = await dropped({ files: [sample] }, new AbortController().signal);
  assert.equal(direct[0].file, sample);
});

test("only a single file outside a folder starts the signal preview during analysis", async (t) => {
  const { jobs, start, batch } = page(t);
  const task = start(sample);
  await tick();
  jobs[0].send({ stage: "decoding" });
  assert.equal(batch.selectedFile(), sample);
  jobs[0].send({ stage: "transcoding_search" });
  assert.equal(batch.selectedFile(), sample);
  jobs[0].send(result);
  await task;
  assert.equal(batch.selectedFile(), sample);
  const folder = batch.start(() => [{ file: sample, path: "Album/test.flac" }], true);
  await tick();
  jobs[1].send({ stage: "decoding" });
  assert.equal(batch.selectedFile(), undefined);
  jobs[1].send(result);
  await folder;
  assert.equal(batch.isBatch(), true);
  assert.equal(batch.rows()[0].path, "Album/test.flac");
  assert.equal(batch.selectedFile(), undefined);
});

test("identically named files keep distinct row identities and source files", async (t) => {
  const { jobs, start, batch } = page(t);
  const other = new File(["fLaC2"], sample.name);
  const task = start(sample, other);
  await tick();
  const paths = batch.rows().map((row) => row.path);
  assert.equal(new Set(paths).size, 2);
  jobs[0].send(result);
  await tick();
  jobs[1].send(result);
  await task;
  assert.deepEqual(
    batch.results().map((x) => x.path),
    paths,
  );
  assert.equal(batch.results()[1].file, other);
});

test("a folder keeps completed rows and errors through cancellation without automatic preview", async (t) => {
  const { jobs, start, batch } = page(t);
  const a = new File([], "2.flac"),
    b = new File([], "10.flac");
  const task = start(b, sample, new File([], "cover.jpg"), a);
  await tick();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].data.file, a);
  jobs[0].send({ stage: "decoding" });
  assert.equal(batch.selectedFile(), undefined);
  assert.deepEqual(
    batch.rows().map((row) => row.path),
    ["2.flac", "10.flac", "test.flac"],
  );
  jobs[0].send({ stage: "transcoding_search" });
  assert.equal(batch.selectedFile(), undefined);
  jobs[0].send(result);
  await tick();
  assert.ok(jobs[0].stopped);
  assert.equal(jobs[1].data.file, b);
  assert.equal(batch.selectedFile(), undefined);
  jobs[1].send({ error: "Corrupt" });
  await tick();
  assert.equal(batch.rows()[1].error, "Corrupt");
  jobs[2].send({ stage: "decoding" });
  assert.equal(batch.selectedFile(), undefined);
  batch.stop();
  await task;
  assert.ok(jobs[2].stopped);
  assert.equal(batch.results().length, 1);
  assert.equal(batch.results()[0].file, a);
  assert.equal(batch.rows()[2].unmeasured, true);
  assert.equal(batch.current(), undefined);
  batch.clear();
  assert.equal(batch.isBatch(), false);
  assert.equal(batch.selectedFile(), undefined);
  assert.deepEqual(batch.errors(), []);
});

test("a late folder scan cannot start a second worker after a replacement", async (t) => {
  const { jobs, start, batch } = page(t);
  let finish;
  const scan = batch.start(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    true,
  );
  const next = start(sample);
  finish(picked([new File([], "old.flac")]));
  await scan;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].data.file, sample);
  jobs[0].send(result);
  await next;
  assert.equal(batch.current().file, sample);
});

async function withAnalyzer(t, run, locale = "en", folders = true) {
  const { window } = new JSDOM("<main></main>", { url: "http://localhost/" });
  if (folders) window.HTMLInputElement.prototype.webkitdirectory = false;
  else delete window.HTMLInputElement.prototype.webkitdirectory;
  const jobs = workers(t);
  const keys = ["window", "document", "Node", "HTMLElement", "ResizeObserver", "localStorage"];
  const previous = new Map(
    keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  for (const key of keys)
    Object.defineProperty(globalThis, key, {
      value: window[key],
      configurable: true,
      writable: true,
    });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new window.Event("close"));
  };
  let dispose;
  try {
    const { mountAnalyzer, reconcile } = await loadSolid(
      `export { mountAnalyzer } from "./prototype/wasm/Analyzer.tsx";
       export { reconcile } from "./src/components/useColumnPrefs";`,
      { loader: { ".svg": "text", ".css": "empty" } },
      "dom",
    );
    const root = document.querySelector("main");
    dispose = mountAnalyzer(root, locale, () => () => {});
    const drop = async (...files) => {
      const event = new window.Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", { value: { files } });
      (root.querySelector(".report-drop") ?? root.querySelector(".reader")).dispatchEvent(event);
      await tick();
      assert.ok(event.defaultPrevented);
    };
    await run({ root, jobs, drop, window, reconcile });
  } finally {
    dispose?.();
    for (const [key, value] of previous) {
      if (value === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, value);
    }
    window.close();
  }
}

test("clicking the dashed area offers both native pickers and can be dismissed", async (t) => {
  await withAnalyzer(t, async ({ root, jobs, window }) => {
    const drop = root.querySelector(".report-drop");
    const opened = [];
    for (const input of root.querySelectorAll('input[type="file"]')) {
      input.addEventListener("click", (event) => {
        event.preventDefault();
        assert.equal(root.querySelector("dialog[open]"), null);
        opened.push(input.webkitdirectory ? "folder" : "files");
      });
    }
    drop.click();
    root.querySelector('dialog[open] [aria-label="Close"]').click();
    assert.deepEqual(opened, []);
    for (const name of ["Open files", "Open folder"]) {
      drop.click();
      const buttons = root.querySelectorAll("dialog[open] button");
      [...buttons].find((button) => button.textContent.trim() === name).click();
    }
    for (const button of root.querySelectorAll(".batch-actions .phemios-button")) button.click();
    assert.deepEqual(opened, ["files", "folder", "files", "folder"]);
    assert.equal(jobs.length, 0);
    const folder = [...root.querySelectorAll('input[type="file"]')].find(
      (input) => input.webkitdirectory,
    );
    Object.defineProperty(folder, "files", { value: [sample] });
    folder.dispatchEvent(new window.Event("change", { bubbles: true }));
    await tick();
    assert.ok(root.querySelector(".batch-results"));
    assert.equal(root.querySelector(".report-drop"), null);
    jobs[0].send(result);
    await tick();
    assert.ok(root.querySelector(".batch-results"));
  });
});

test("browsers without directory selection open files directly from the dashed area", async (t) => {
  await withAnalyzer(
    t,
    async ({ root }) => {
      let clicks = 0;
      root.querySelector("input[accept]").addEventListener("click", (event) => {
        event.preventDefault();
        clicks++;
      });
      root.querySelector(".report-drop").click();
      assert.equal(clicks, 1);
      assert.equal(root.querySelector("dialog"), null);
      assert.doesNotMatch(root.textContent, /Open folder/);
    },
    "en",
    false,
  );
});

test("the first drop shows indeterminate progress and Cancel restores the dashed picker", async (t) => {
  await withAnalyzer(t, async ({ root, jobs, drop }) => {
    await drop(sample);
    assert.equal(jobs.length, 1);
    assert.equal(root.querySelector("progress").position, -1);
    root.querySelector(".batch-progress button").click();
    await tick();
    assert.equal(jobs[0].stopped, true);
    assert.ok(root.querySelector(".report-drop"));
    assert.equal(root.querySelector("progress"), null);
    assert.equal(root.querySelector(".inspect-results"), null);
  });
});

test("the analyzer opens a dropped report in place and keeps the FLAC result if import fails", async (t) => {
  await withAnalyzer(t, async ({ root, jobs, drop, window }) => {
    await drop(sample);
    jobs[0].send(result);
    await tick();
    assert.match(root.querySelector(".reader h2").textContent, /test\.flac/);

    await drop(new File(["this is not JSON"], "invalid.json"));
    assert.match(root.querySelector(".reader h2").textContent, /test\.flac/);
    assert.ok(root.querySelector(".reader [role='alert']")?.textContent);

    const tracks = [
      { file_name: "Saved track.flac", format: "FLAC", flac_md5: { state: "Match" } },
      { file_name: "Another track.flac", format: "FLAC" },
    ];
    const bytes = JSON.stringify({
      format: "flaccompagnon-report",
      version: 1,
      report: { files: tracks },
    });
    await drop(new File([bytes], "album.JSON"));
    assert.equal(jobs.length, 1, "The JSON report never starts a FLAC analysis worker");
    assert.ok(jobs[0].stopped);
    assert.match(root.querySelector(".reader h2").textContent, /Saved track\.flac/);
    assert.match(root.querySelector(".reader-name small").textContent, /album\.JSON/);

    root.querySelector('[aria-label="Clear all"]').click();
    const input = root.querySelector("input[accept]");
    assert.match(input.accept, /\.json/);
    assert.ok(root.querySelector(".report-drop"));
    Object.defineProperty(input, "files", { value: [new File([bytes], "reopened.json")] });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    await tick();
    assert.match(root.querySelector(".reader h2").textContent, /Saved track\.flac/);
    assert.match(root.querySelector(".reader-name small").textContent, /reopened\.json/);
    assert.equal(jobs.length, 1);
  });
});

function assertMeasurementsFirst(container, window) {
  const groups = container.querySelector(".inspect-metric-groups");
  const signal = container.querySelector(".reader-audio, [role=alert]");
  assert.ok(groups && signal);
  assert.ok(
    groups.compareDocumentPosition(signal) & window.Node.DOCUMENT_POSITION_FOLLOWING,
    "The report must precede the signal, even if the browser cannot decode audio",
  );
  assert.equal(container.querySelector('a[href="#measurements"]'), null);
}

test("single file measures are above the signal after the background analysis completes", async (t) => {
  await withAnalyzer(t, async ({ root, jobs, drop, window }) => {
    await drop(sample);
    const labels = () =>
      [...root.querySelectorAll(".inspect-metrics dt")].map((cell) => cell.textContent);
    const pending = labels();
    assert.equal(pending.length, 18);
    assert.equal(root.querySelectorAll(".track-summary-card").length, 3);
    assert.equal(root.querySelector(".inspect-metric-groups").getAttribute("aria-busy"), "true");
    assert.equal(root.querySelectorAll("dd .inspect-placeholder").length, 18);
    assert.ok(
      [...root.querySelectorAll("dd")].every((cell) => !cell.textContent.trim() && !cell.title),
    );
    assert.equal(root.querySelector("details"), null);
    assert.equal(root.querySelector("[role=alert]"), null);
    jobs[0].send({ stage: "decoding" });
    await tick();
    const message = root.querySelector("[role=alert]");
    assert.ok(message);
    const progress = root.querySelector(".inspect-results .batch-progress [role=status]");
    assert.match(progress.textContent, /Decoding/);
    jobs[0].send({ stage: "transcoding_search" });
    assert.match(progress.textContent, /AAC and MP3/);
    jobs[0].send(result);
    await tick();
    assert.equal(root.querySelector("[role=alert]"), message);
    assert.deepEqual(labels(), pending);
    assert.equal(root.querySelector("[aria-busy=true], progress, .inspect-placeholder"), null);
    assert.ok(root.querySelector("details.inspect-report"));
    assert.ok(root.querySelector(".batch-timing"));
    assertMeasurementsFirst(root, window);
  });
});

test("clearing an empty filter after analysis sizes the columns with actual data", async (t) => {
  await withAnalyzer(t, async ({ root, jobs, drop, window }) => {
    window.HTMLTableCellElement.prototype.getBoundingClientRect = function () {
      const row = this.closest("table")?.querySelector("tr[data-path] .batch-open button:enabled");
      return { width: row ? 180 : 40, height: 35 };
    };
    await drop(sample, new File(["fLaC"], "other.flac"));
    const search = root.querySelector('input[type="search"]');
    const filter = (value) => {
      search.value = value;
      search.dispatchEvent(new window.Event("input", { bubbles: true }));
    };
    filter("absent");
    assert.ok(root.querySelector(".no-matches"));
    for (let i = 0; i < 2; i++) {
      jobs[i].send({ ...result, report: { ...result.report, file_name: jobs[i].data.file.name } });
      await tick();
    }
    filter("");
    await tick();
    assert.equal(root.querySelectorAll("tr[data-path]").length, 2);
    assert.equal(root.querySelector("col").style.width, "180px");
  });
});

test("the results table opens only finished tracks, preserves selection and skips errors", async (t) => {
  await withAnalyzer(t, async ({ root, jobs, drop, window }) => {
    const rows = () => [...root.querySelectorAll("tr[data-path]")];
    const inspect = (row) =>
      row
        .querySelector(".fname")
        .dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
    await drop(...["a", "b", "c"].map((name) => new File(["fLaC"], name + ".flac")));
    assert.equal(rows().length, 3);
    const first = rows()[0];
    const state = root.querySelector(".batch-state");
    assert.ok(state.querySelector("progress"));
    assert.match(state.textContent, /1 \/ 3/);
    const counts = () =>
      [...root.querySelectorAll(".result-filter-count")].map((x) => Number(x.textContent));
    assert.ok(counts().every((count) => count === 0));
    const rate = root.querySelector('th[data-col-key="rate"] button');
    rate.click();
    assert.equal(document.activeElement, rate);
    assert.equal(rate.parentElement.getAttribute("aria-sort"), "ascending");
    inspect(first);
    assert.equal(root.querySelector("dialog"), null);
    const complete = (index) =>
      jobs[index].send({
        ...result,
        report: {
          ...result.report,
          file_name: jobs[index].data.file.name,
        },
      });
    complete(0);
    await tick();
    assert.equal(rows()[0], first);
    assert.match(first.textContent, /✓ OK/);
    assert.equal(root.querySelector(".reader-name"), null);
    inspect(first);
    await tick();
    assert.equal(root.querySelector("dialog h2").textContent, "a.flac");
    assertMeasurementsFirst(root.querySelector("dialog"), window);
    jobs[1].send({ error: "Corrupt" });
    await tick();
    complete(2);
    await tick();
    assert.equal(root.querySelector("dialog h2").textContent, "a.flac");
    assert.deepEqual(
      rows().map((row) => row.dataset.path),
      ["a.flac", "c.flac", "b.flac"],
    );
    assert.equal(state.querySelector("progress"), null);
    assert.ok(state.querySelector(".batch-hint"));
    root.querySelector("dialog").scrollTop = 500;
    root.querySelector('[aria-label="Next track"]').click();
    assert.equal(root.querySelector("dialog").scrollTop, 0);
    assert.equal(root.querySelector("dialog h2").textContent, "c.flac");
    root.querySelector("dialog").close();
    assert.equal(root.querySelector("tr.selected").dataset.path, "c.flac");
    inspect(rows()[2]);
    assert.equal(root.querySelector("dialog"), null);
    rows()[2].querySelector(".result-filter-chip").click();
    assert.equal(rows().length, 1);
    assert.match(rows()[0].textContent, /Corrupt/);
    root.querySelector(".result-filter-clear").click();
    assert.equal(rows().length, 3);
  });
});

test("a folder in French keeps the app's column order and technical results above the signal", async (t) => {
  await withAnalyzer(
    t,
    async ({ root, jobs, window, reconcile }) => {
      const show = window.HTMLDialogElement.prototype.showModal;
      window.HTMLDialogElement.prototype.showModal = function () {
        show.call(this);
        this.scrollTop = 450;
      };
      const input = [...root.querySelectorAll('input[type="file"]')].find(
        (item) => item.webkitdirectory,
      );
      const files = ["01.flac", "02.flac", "03.flac", "04.flac", "05.flac"].map((name) => {
        const file = new File(["fLaC"], name);
        Object.defineProperty(file, "webkitRelativePath", { value: "Album/" + name });
        return file;
      });
      Object.defineProperty(input, "files", { value: files });
      input.dispatchEvent(new window.Event("change", { bubbles: true }));
      await tick();
      const statuses = ["Match", "NoSignature", "Mismatch", "Present", "Error"];
      for (const [index, file] of files.entries()) {
        jobs[index].send({
          ...result,
          report: {
            ...result.report,
            file_name: file.name,
            badge: index === 0 ? "CD" : null,
            flac_md5: { state: statuses[index], detail: "Test" },
            detections:
              index === 1
                ? {
                    ...result.report.detections,
                    upscaling: true,
                    upsampling: true,
                    transcoding: true,
                    summary: "Flagged",
                  }
                : result.report.detections,
          },
        });
        await tick();
      }
      const grid = root.querySelector(".batch-results table");
      const rows = [...grid.querySelectorAll("tr[data-path]")];
      const headers = [...grid.querySelectorAll("th[data-col-key]")].map((th) => th.dataset.colKey);
      const defaults = reconcile({ order: [], hidden: [] });
      const expected = defaults.order.filter(
        (key) => !defaults.hidden.has(key) && key !== "albumLoudness",
      );
      assert.deepEqual(headers, expected);
      const column = (key) => grid.querySelector('th[data-col-key="' + key + '"]').cellIndex;
      assert.deepEqual(
        rows.map((row) => row.cells[column("md5")].textContent.trim()),
        ["✓ OK", "No signature", "✗ Mismatch", "Present", "Error"],
      );
      assert.equal(rows[0].cells[column("detections")].textContent.trim(), "Clean");
      for (const label of ["Transcoded", "Upsampled", "Upscaled"]) {
        assert.ok(rows[1].cells[column("detections")].textContent.includes(label));
      }
      assert.match(
        root.querySelector(".result-filter-panel").textContent,
        /À examiner.*Clean.*Transcoded/,
      );
      rows[0]
        .querySelector(".fname")
        .dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
      await tick();
      const dialog = root.querySelector("dialog[open]");
      assert.equal(dialog.scrollTop, 0);
      assertMeasurementsFirst(dialog, window);
      assert.ok(
        dialog
          .querySelector(".inspect-report")
          .compareDocumentPosition(dialog.querySelector("[role=alert]")) &
          window.Node.DOCUMENT_POSITION_FOLLOWING,
      );
      assert.match(dialog.querySelector(".track-badges").textContent, /Clean/);
      assert.equal(dialog.querySelector(".track-report-table td").textContent.trim(), "✓ OK");
      assert.match(
        dialog.querySelector(".inspect-metric-group h3").textContent,
        /Source et spectre/,
      );
      dialog.querySelector('[aria-label="Piste suivante"]').click();
      await tick();
      assertMeasurementsFirst(dialog, window);
      assert.match(dialog.querySelector(".track-badges").textContent, /Upscaled/);
    },
    "fr",
  );
});
