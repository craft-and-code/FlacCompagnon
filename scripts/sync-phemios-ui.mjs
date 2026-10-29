import { createHash } from "node:crypto";
import { readFile, readdir, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = join(root, "vendor/phemios-ui");
const provenance = join(root, "vendor/phemios-ui.provenance.json");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function contents(directory) {
  const files = {};
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isFile()) throw new Error(`Unexpected directory in shared UI: ${entry.name}`);
    files[entry.name] = await readFile(join(directory, entry.name));
  }
  return files;
}

const source = process.argv[2];
if (source === "--check") {
  const expected = JSON.parse(await readFile(provenance, "utf8"));
  const actual = Object.fromEntries(
    Object.entries(await contents(destination)).map(([name, bytes]) => [name, hash(bytes)]),
  );
  if (JSON.stringify(actual) !== JSON.stringify(expected.sha256))
    throw new Error(
      "Shared UI snapshot differs from its recorded source. Run the explicit sync command after reviewing the canonical Phémios changes.",
    );
  console.log(
    `Phémios UI ${expected.version}: all ${Object.keys(actual).length} source files match.`,
  );
} else {
  if (!source || process.argv.length !== 3)
    throw new Error("Use sync-phemios-ui.mjs --check or sync-phemios-ui.mjs /path/to/phemios.");
  const checkout = resolve(source),
    files = await contents(join(checkout, "packages/ui"));
  const manifest = JSON.parse(files["package.json"].toString("utf8"));
  if (manifest.name !== "@phemios/ui")
    throw new Error("Source is not the canonical Phémios UI package.");
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(destination, { withFileTypes: true })) {
    if (!entry.isFile()) throw new Error(`Unexpected directory in shared UI: ${entry.name}`);
    if (!(entry.name in files)) await rm(join(destination, entry.name));
  }
  for (const [name, bytes] of Object.entries(files))
    await writeFile(join(destination, name), bytes);
  await writeFile(
    provenance,
    JSON.stringify(
      {
        source: "https://github.com/craft-and-code/phemios",
        sourceDirectory: "packages/ui",
        version: manifest.version,
        baseRevision: execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], {
          encoding: "utf8",
        }).trim(),
        delivery:
          "Reviewed Phémios source snapshot; base revision and per-file hashes recorded; not published to npm.",
        sha256: Object.fromEntries(
          Object.entries(files).map(([name, bytes]) => [name, hash(bytes)]),
        ),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Copied canonical Phémios UI ${manifest.version}; no sibling path is used by the application build.`,
  );
}
