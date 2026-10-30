import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

test("shared UI snapshot is complete, recorded and uses the consumer's Solid/Lucide versions", async () => {
  assert.match(
    execFileSync(process.execPath, ["scripts/sync-phemios-ui.mjs", "--check"], {
      encoding: "utf8",
    }),
    /all 21 source files match/,
  );
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url)));
  const shared = JSON.parse(
    await readFile(new URL("../vendor/phemios-ui/package.json", import.meta.url)),
  );
  assert.equal(manifest.dependencies["@phemios/ui"], "file:vendor/phemios-ui");
  assert.equal(shared.peerDependencies["solid-js"], `^${manifest.dependencies["solid-js"]}`);
  assert.equal(
    shared.peerDependencies["lucide-solid"],
    `^${manifest.dependencies["lucide-solid"]}`,
  );
  for (const name of ["react", "react-dom", "lucide-react"])
    assert.equal(manifest.dependencies[name], undefined);
});

test("the application palette cannot follow old theme preferences or OS appearance", async () => {
  const theme = await readFile(new URL("../src/theme.css", import.meta.url), "utf8");
  const tokens = await readFile(
    new URL("../vendor/phemios-ui/tokens.css", import.meta.url),
    "utf8",
  );
  assert.match(theme, /@phemios\/ui\/tokens.css/);
  assert.match(tokens, /color-scheme: dark/);
  assert.doesNotMatch(theme + tokens, /prefers-color-scheme|data-theme/);
});
