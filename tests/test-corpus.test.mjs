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
  flac|wavpack|wvunpack)
    blocksize=
    while [ "$1" != -o ]; do
      if [ "$1" = -b ]; then
        shift
        blocksize="$1"
      fi
      shift
    done
    dest="$2"
    if [[ "$dest" == */lossywav-standard.flac && "$blocksize" != 512 ]]; then
      printf 'lossyWAV requires 512-sample FLAC blocks\\n' >&2
      exit 1
    fi
    ;;
  lossyWAV)
    if [[ "$1" != cd.wav || "$2" != --quality || "$3" != standard ]]; then
      printf 'wrong lossyWAV arguments\\n' >&2
      exit 1
    fi
    dest=cd.lossy.wav
    ;;
esac
printf 'fLaC____________________________________________' > "$dest"
`;

test(
  "the test corpus generates the available optional samples when Apple AAC cannot start",
  {
    skip: process.platform === "win32",
  },
  () => {
    // The stubs test script control flow. They create placeholders, not audio.
    const sandbox = mkdtempSync(join(tmpdir(), "flac-corpus-test-"));
    try {
      for (const command of ["ffmpeg", "flac", "lame", "lossyWAV", "wavpack", "wvunpack"]) {
        writeFileSync(join(sandbox, command), encoder, { mode: 0o755 });
      }
      const out = join(sandbox, "corpus");
      const run = spawnSync("bash", ["tools/test-corpus/make.sh", out], {
        env: { ...process.env, PATH: sandbox + delimiter + process.env.PATH },
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr || run.error?.message);
      assert.doesNotMatch(run.stderr, /unbound variable/);
      const manifest = readFileSync(join(out, "MANIFEST.tsv"), "utf8");
      assert.match(manifest, /^formats\/pcm.aiff\t/m);
      assert.doesNotMatch(manifest, /^transcoded\/aac-apple256\.flac\t/m);
      assert.match(manifest, /^traps\/lossywav-standard\.flac\t/m);
      assert.match(manifest, /^traps\/wavpack-hybrid-320\.wv\t/m);
      assert.match(manifest, /^traps\/wavpack-hybrid-320\.flac\t/m);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  },
);
