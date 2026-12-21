import assert from "node:assert/strict";
import test from "node:test";
import { loadSolid } from "./solid-build.mjs";

const { ALL_CHECKS, CHECK_GROUPS, analysisChecks, analysesToRun, setAnalysisChecks } =
  await loadSolid('export * from "./src/preferences/analysisChecks"; export { CHECK_GROUPS } from "./src/preferences/checkCatalog";');
const { ANALYSIS_NAMES } = await loadSolid(
  `import fs from "node:fs";
   const source = fs.readFileSync("core/src/selection/mod.rs", "utf8");
   const list = source.slice(source.indexOf("pub const ANALYSES"), source.indexOf("];"));
   export const ANALYSIS_NAMES = [...list.matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);`,
);

test("Settings offers every check the core can run, each once", () => {
  assert.deepEqual([...ALL_CHECKS].sort(), [...ANALYSIS_NAMES].sort());
  const shown = CHECK_GROUPS.flatMap((g) => g.checks.map((c) => c.name));
  assert.equal(new Set(shown).size, shown.length);
});

test("all checks are sent as no selection, fewer as their names in a stable order", () => {
  assert.equal(analysesToRun(ALL_CHECKS), null);
  setAnalysisChecks(["flac-md5", "authenticity"]);
  assert.deepEqual(analysisChecks(), ["authenticity", "flac-md5"]);
  assert.deepEqual(analysesToRun(), ["authenticity", "flac-md5"]);
});

test("unknown names are dropped and an empty choice is refused", () => {
  setAnalysisChecks(["loudness", "nonsense"]);
  assert.deepEqual(analysisChecks(), ["loudness"]);
  setAnalysisChecks([]);
  assert.deepEqual(analysisChecks(), ["loudness"]);
  setAnalysisChecks(ALL_CHECKS);
  assert.equal(analysesToRun(), null);
});
