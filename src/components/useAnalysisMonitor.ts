import { listen } from "@tauri-apps/api/event";
import { batch, createEffect, createSignal, on, onCleanup, type Accessor } from "solid-js";
import type { AnalysisFileDone, AnalysisStatus } from "../types";
import { isProblem, verdictOf, type VerdictLevel } from "../verdict";
import { fileLine, scanLines, type LogLine } from "./analysisStatusFormat";

/// Most recent lines kept in the live log; older ones scroll away.
export const LOG_LIMIT = 500;
const PROBLEMS_SHOWN = 5;

export interface Problem {
  file: string;
  level: VerdictLevel;
  reason: string;
}

/// Follows `analyze://status` and `analyze://file` while an analysis runs:
/// the latest snapshot, a running verdict tally, the
/// newest problems and a terminal-style log. Everything resets when a new
/// batch starts, so nothing from the previous run leaks into the next.
export function useAnalysisMonitor(running: Accessor<boolean>) {
  const [status, setStatus] = createSignal<AnalysisStatus | null>(null);
  // A fresh Map per update: a few entries, cheap, and Solid sees the change.
  const [counts, setCounts] = createSignal<Map<VerdictLevel, number>>(new Map());
  const [problems, setProblems] = createSignal<Problem[]>([]);
  const [audioSeconds, setAudioSeconds] = createSignal(0);
  const [log, setLog] = createSignal<LogLine[]>([]);
  const append = (lines: LogLine[]) =>
    setLog((prev) => {
      const next = [...prev, ...lines];
      return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next;
    });

  createEffect(
    on(running, (active) => {
      if (!active) return;
      batch(() => {
        setStatus(null);
        setCounts(new Map());
        setProblems([]);
        setAudioSeconds(0);
        setLog([]);
      });
      const s = listen<AnalysisStatus>("analyze://status", (e) => {
        const prev = status();
        batch(() => {
          // The first snapshot can beat this listener, so "not yet analyzing"
          // includes having seen nothing at all.
          if (prev?.phase !== "analyzing" && e.payload.phase === "analyzing")
            append(scanLines(e.payload));
          setStatus(e.payload);
        });
      });
      const f = listen<AnalysisFileDone>("analyze://file", (e) => {
        const file = e.payload.file;
        const verdict = verdictOf(file);
        batch(() => {
          setAudioSeconds((prev) => prev + (file.duration_secs || 0));
          setCounts((prev) => new Map(prev).set(verdict.level, (prev.get(verdict.level) ?? 0) + 1));
          if (isProblem(verdict.level))
            setProblems((prev) =>
              [
                { file: file.file_name, level: verdict.level, reason: verdict.reason },
                ...prev,
              ].slice(0, PROBLEMS_SHOWN),
            );
          append([fileLine(e.payload)]);
        });
      });
      onCleanup(() => {
        void s.then((stop) => stop());
        void f.then((stop) => stop());
      });
    }),
  );

  return { status, counts, problems, audioSeconds, log };
}
