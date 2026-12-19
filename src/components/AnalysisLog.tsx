import { Button } from "@phemios/ui";
import { createEffect, createSignal, For, on, Show } from "solid-js";
import { logText, type LogLine } from "./analysisStatusFormat";
import "./AnalysisLog.css";

/// The live, terminal-style log of an analysis: one line per finished file,
/// newest at the bottom, kept scrolled to the end unless the user scrolls up.
export function AnalysisLog(props: { lines: readonly LogLine[]; onCopied: () => void }) {
  const [open, setOpen] = createSignal(true);
  let box: HTMLDivElement | undefined;
  let pinned = true;
  createEffect(
    on(
      () => props.lines.length,
      () => {
        if (box && pinned) box.scrollTop = box.scrollHeight;
      },
    ),
  );
  const copy = () =>
    void navigator.clipboard?.writeText(logText(props.lines)).then(props.onCopied, () => undefined);
  return (
    <section class="analysis-log" aria-label="Analysis log">
      <div class="analysis-log-head">
        <h3>Live log</h3>
        <span class="analysis-log-hint">the last 500 lines</span>
        <Button disabled={props.lines.length === 0} onClick={copy}>
          Copy log
        </Button>
        <Button aria-expanded={open()} onClick={() => setOpen(!open())}>
          {open() ? "Hide" : "Show"}
        </Button>
      </div>
      <Show when={open()}>
        <div
          class="analysis-log-lines"
          ref={box}
          role="log"
          tabIndex={0}
          onScroll={() => {
            if (box) pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
          }}
        >
          <Show
            when={props.lines.length}
            fallback={<span class="analysis-log-empty">Waiting for the first file…</span>}
          >
            <For each={props.lines}>
              {(line) => (
                <div class={`analysis-log-line log-${line.kind}`}>
                  <span class="analysis-log-at">[{line.at}]</span>
                  <span class="analysis-log-kind">{line.kind}</span>
                  {line.file && <span class="analysis-log-file">{line.file}</span>}
                  <span>{line.text}</span>
                </div>
              )}
            </For>
          </Show>
        </div>
      </Show>
    </section>
  );
}
