import { listen } from "@tauri-apps/api/event";
import { batch, createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { AnalysisFileDone, AnalysisStatus } from "../types";
import { english, missingChecks, trackWarnings } from "../inspection/coverage";
import { estimate, fileLine, scanLines, type LogLine } from "./analysisStatusFormat";

/// Most recent lines kept in the live log; older ones scroll away.
export const LOG_LIMIT = 500;
const PROBLEMS_SHOWN = 5;

export interface Problem {
  file: string;
  reasons: string[];
}

/// Follows `analyze://status` and `analyze://file` while an analysis runs:
/// the latest snapshot, incomplete check counts, the
/// newest problems and a terminal-style log. Everything resets when a new
/// batch starts, so nothing from the previous run leaks into the next.
export function useAnalysisMonitor(running: Accessor<boolean>) {
  const [snapshot, setSnapshot] = createStore<{ value: AnalysisStatus | null }>({ value: null });
  const status = () => snapshot.value;
  const dashboard = createMemo(() => {
    const current = status();
    return current && { status: current, estimate: estimate(current) };
  });
  const [checks, setChecks] = createSignal<Map<string, number>>(new Map());
  const [reviewCount, setReviewCount] = createSignal(0);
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
      batch(() => {
        setSnapshot("value", null);
        setChecks(new Map());
        setReviewCount(0);
        setProblems([]);
        setAudioSeconds(0);
        setLog([]);
      });
      if (!active) return;
      const s = listen<AnalysisStatus>("analyze://status", (e) => {
        const prev = status();
        batch(() => {
          // The first snapshot can beat this listener, so "not yet analyzing"
          // includes having seen nothing at all.
          if (prev?.phase !== "analyzing" && e.payload.phase === "analyzing")
            append(scanLines(e.payload));
          // Worker snapshots arrive as new objects with changing elapsed times.
          // Reconcile by scan position so rows keep their identity and order.
          const active = [...e.payload.active].sort((a, b) => a.index - b.index);
          setSnapshot("value", reconcile({ ...e.payload, active }, { key: "index" }));
        });
      });
      const f = listen<AnalysisFileDone>("analyze://file", (e) => {
        const file = e.payload.file;
        const reasons = trackWarnings(file, english);
        const missing = missingChecks(file, english);
        batch(() => {
          setAudioSeconds((prev) => prev + (file.duration_secs || 0));
          if (reasons.length) {
            setReviewCount((count) => count + 1);
            setProblems((prev) =>
              [{ file: file.file_name, reasons }, ...prev].slice(0, PROBLEMS_SHOWN),
            );
          }
          if (missing.length) {
            setChecks((prev) => {
              const next = new Map(prev);
              for (const { label } of missing) next.set(label, (next.get(label) ?? 0) + 1);
              return next;
            });
          }
          append([fileLine(e.payload, { reasons, missing })]);
        });
      });
      onCleanup(() => {
        void s.then((stop) => stop());
        void f.then((stop) => stop());
      });
    }),
  );

  return { dashboard, checks, reviewCount, problems, audioSeconds, log };
}
