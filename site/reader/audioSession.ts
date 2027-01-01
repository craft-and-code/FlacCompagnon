import type { Session } from "../../src/inspection/AudioPanel";
import { useSignal } from "../../src/inspection/useSignal";
import { useListen } from "../../src/inspection/useListen";
import type { Directory, LocalAudio } from "./files";
import { storeVersion } from "./versions";

/** Only an explicitly writable directory can persist annotated PNGs. */
export function audioSession(
  source: LocalAudio,
  dir?: Directory,
  versions: Session["versions"] = [],
): Session & { source: LocalAudio } {
  return {
    source,
    versions,
    persistent: !!dir,
    store: (...args) => storeVersion(dir, ...args),
    driver: {
      signal: (options, span) => useSignal(source.buffer, options, span),
      listen: (channel, error, initial) => useListen(source.buffer, channel, error, initial),
    },
  };
}
