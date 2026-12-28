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

test("two paths share one opening spectrum and both miss after its eviction", () => {
  const cache = new SpectrumCache(16);
  const entry = {
    digest: "identical",
    spectrum: { bins: 2, columns: 1, powers: new Float32Array(2), mean: new Float32Array(2) },
  };
  cache.set("shared", entry);
  cache.rememberOpening("/a.flac", true, "shared");
  cache.rememberOpening("/b.flac", true, "shared");
  assert.equal(cache.getOpening("/a.flac", true), entry);
  assert.equal(cache.getOpening("/b.flac", true), entry);
  assert.equal(cache.getOpening("/b.flac", false), undefined);
  cache.set("other", { ...entry, digest: "other" });
  assert.equal(cache.getOpening("/a.flac", true), undefined);
  assert.equal(cache.getOpening("/b.flac", true), undefined);
});
