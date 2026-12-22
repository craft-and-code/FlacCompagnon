import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

const encoder = `#!/usr/bin/env bash
set -eu
dest="\${!#}"
case "\${0##*/}" in
  ffmpeg)
    for option in "$@"; do
      case "$option" in
        -encoders) printf ' A..... aac_at Apple AAC\\n'; exit 0 ;;
        aac_at) printf 'Apple AAC could not start\\n' >&2; exit 1 ;;
      esac
    done
    ;;
  flac)
    while [ "$1" != -o ]; do shift; done
    dest="$2"
    ;;
esac
printf 'fLaC____________________________________________' > "$dest"
`;

test(
  "the test corpus finishes when FFmpeg advertises an unusable Apple AAC encoder",
  {
    skip: process.platform === "win32",
  },
  () => {
    // The stubs test script control flow. They create placeholders, not audio.
    const sandbox = mkdtempSync(join(tmpdir(), "flac-corpus-test-"));
    try {
      for (const command of ["ffmpeg", "flac", "lame"]) {
        writeFileSync(join(sandbox, command), encoder, { mode: 0o755 });
      }
      const out = join(sandbox, "corpus");
      const run = spawnSync("bash", ["tools/test-corpus/make.sh", out], {
        env: { ...process.env, PATH: sandbox + delimiter + process.env.PATH },
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr || run.error?.message);
      const manifest = readFileSync(join(out, "MANIFEST.tsv"), "utf8");
      assert.match(manifest, /^formats\/pcm.aiff\t/m);
      assert.doesNotMatch(manifest, /^transcoded\/aac-apple256.flac\t/m);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  },
);
