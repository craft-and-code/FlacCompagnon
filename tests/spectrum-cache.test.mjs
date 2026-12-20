import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const { SpectrumCache } = await loadTypeScript(new URL("../src/inspection/spectrumCache.ts", import.meta.url));

test("the spectrum cache limits bytes and evicts the least recently used result", () => {
  const cache = new SpectrumCache(16);
  const entry = (digest, bins = 1) => ({
    digest,
    spectrum: { bins, columns: 1, powers: new Float32Array(bins), mean: new Float32Array(bins) },
  });
  const a = entry("a");
  const b = entry("b");
  cache.set("a", a);
  cache.set("b", b);
  assert.equal(cache.get("a"), a);
  cache.set("c", entry("c"));
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), a);
  cache.set("a", entry("larger-replacement", 2));
  assert.equal(cache.get("c"), undefined);
  cache.set("oversized", entry("oversized", 3));
  assert.equal(cache.get("oversized"), undefined);
  assert.equal(cache.get("a").digest, "larger-replacement");
});
