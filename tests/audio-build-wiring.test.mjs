import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("native dev/build hooks and the CLI verify their pin without updating dependencies", () => {
  const config = JSON.parse(
    readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
  );
  for (const hook of [config.build.beforeDevCommand, config.build.beforeBuildCommand])
    assert.match(hook, /^node scripts\/audio-source\.mjs --locked && npm run /);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(
    pkg.scripts["build:cli"],
    /^node scripts\/audio-source\.mjs --locked && cargo build/,
  );
  assert.equal(pkg.scripts["audio:prepare"], "node scripts/audio-source.mjs");
});

test("CI, release reruns and documentation keep the reviewed dependency graph", () => {
  for (const [file, jobs] of [
    ["ci.yml", ["windows-check", "build-and-test"]],
    ["release.yml", ["release", "cli"]],
    ["docs.yml", ["docs"]],
  ]) {
    const workflow = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(workflow, /--resolve|AEDE_AUDIO_RELEASE|needs: audio-source/);
    for (const job of jobs) {
      const body = workflow.split(`  ${job}:\n`)[1]?.split(/\n  [a-z][a-z-]*:\n/)[0];
      assert.ok(body, `${file}: ${job}`);
      assert.match(body, /run: node scripts\/audio-source\.mjs --locked/);
    }
  }
});
