import init, { analyze } from "./dist/flac.js";

const reader = new FileReaderSync();
let active;

// Keep the compressed file outside the Wasm heap. Rust requests one buffered
// slice per read and also seeks past tags when counting encoded audio bytes.
globalThis.readSlice = (start, length) =>
  new Uint8Array(reader.readAsArrayBuffer(active.slice(start, start + length)));

let started;
let stages;
globalThis.onStage = (stage) => {
  stages[stage] = performance.now() - started;
  self.postMessage({ stage });
};

self.onmessage = async ({ data: { file, full } }) => {
  try {
    if (!file || file.size > 0xffffffff) throw Error("Select a FLAC smaller than 4 GiB.");
    active = file;
    const loading = performance.now();
    const { memory } = await init();
    const initialBytes = memory.buffer.byteLength;
    stages = {};
    started = performance.now();
    const json = analyze(file.name, file.size, full);
    const elapsedMs = performance.now() - started;
    self.postMessage({
      report: JSON.parse(json).report.files[0],
      timing: {
        initMs: started - loading,
        elapsedMs,
        stages,
        initialBytes,
        wasmBytes: memory.buffer.byteLength,
      },
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  } finally {
    active = undefined;
  }
};
