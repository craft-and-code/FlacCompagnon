import { Button } from "@phemios/ui";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeftRight, AudioLines } from "lucide-solid";
import { For, Match, Show, Switch, createSignal, onCleanup } from "solid-js";
import { compareAudio } from "../api";
import { Modal } from "../components/Modal";
import type { Comparison, FileAnalysis } from "../types";
import { compareRows, comparisonSummary } from "./compareRows";
import "./CompareWindow.css";

type Step =
  | { step: "closed" }
  | { step: "pick" }
  | {
      step: "ready";
      a: FileAnalysis;
      b: FileAnalysis;
      result?: Comparison;
      error?: string;
    };

/** Side-by-side analysis measurements and on-demand comparison of decoded audio. */
export function CompareWindow(props: { selected: () => FileAnalysis[] }) {
  const [state, setState] = createSignal<Step>({ step: "closed" });
  const [busy, setBusy] = createSignal(false);
  const unlisten = listen<string>("menu://action", (e) => {
    if (e.payload !== "compare") return;
    const [a, b, ...rest] = props.selected();
    setState(a && b && rest.length === 0 ? { step: "ready", a, b } : { step: "pick" });
  });
  onCleanup(() => void unlisten.then((f) => f()));
  const ready = () => {
    const s = state();
    return s.step === "ready" ? s : undefined;
  };
  const swap = () => {
    const s = ready();
    if (s) setState({ step: "ready", a: s.b, b: s.a });
  };
  const run = async () => {
    const s = ready();
    if (!s || busy()) return;
    const pending = { ...s, result: undefined, error: undefined };
    setState(pending);
    setBusy(true);
    try {
      const result = await compareAudio(s.a.path, s.b.path);
      if (state() === pending) setState({ ...pending, result });
    } catch (e) {
      if (state() === pending) setState({ ...pending, error: String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={state().step !== "closed"}
      onClose={() => setState({ step: "closed" })}
      innerClassName="modal-card compare-inner"
      title="Compare tracks"
    >
      <div class="compare-body">
        <Switch>
          <Match when={state().step === "pick"}>
            <p>
              Select exactly two visible tracks, then choose Tools → Compare Two Selected Files
              again.
            </p>
          </Match>
          <Match when={ready()}>
            {(s) => (
              <>
                <div class="compare-files">
                  <For each={["A", "B"] as const}>
                    {(slot) => {
                      const file = () => (slot === "A" ? s().a : s().b);
                      return (
                        <div class="compare-file" title={file().path}>
                          <span class="compare-slot">{slot}</span>
                          <div class="compare-file-text">
                            <strong>{file().file_name}</strong>
                            <Show when={s().a.file_name === s().b.file_name}>
                              <small>{file().path}</small>
                            </Show>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
                <div
                  class="compare-measurements"
                  role="region"
                  aria-label="Track measurements"
                  tabIndex={0}
                >
                  <table class="compare-table">
                    <thead>
                      <tr>
                        <th scope="col">Measure</th>
                        <th scope="col">A</th>
                        <th scope="col">B</th>
                        <th scope="col">B − A</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={compareRows(s().a, s().b)}>
                        {(r) => (
                          <tr>
                            <th scope="row">{r.label}</th>
                            <td>{r.a}</td>
                            <td>{r.b}</td>
                            <td>{r.delta}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
                <div>
                  <div class="compare-controls">
                    <p>Check whether the decoded audio samples match.</p>
                    <div class="compare-actions">
                      <Button onClick={swap} icon={<ArrowLeftRight size={16} aria-hidden="true" />}>
                        Swap A and B
                      </Button>
                      <Button
                        onClick={() => void run()}
                        tone="primary"
                        icon={<AudioLines size={16} aria-hidden="true" />}
                        busy={busy()}
                      >
                        Compare audio
                      </Button>
                    </div>
                  </div>
                  <Show when={s().error}>
                    {(error) => (
                      <div class="compare-result" data-tone="error" role="alert">
                        <h4>Cannot compare audio</h4>
                        <p>{error()}</p>
                      </div>
                    )}
                  </Show>
                  <div role="status" aria-atomic="true">
                    <Show when={s().result}>
                      {(result) => {
                        const summary = () => comparisonSummary(result());
                        const tone = () =>
                          result().identical
                            ? "match"
                            : result().incomparable
                              ? "error"
                              : "difference";
                        return (
                          <div class="compare-result" data-tone={tone()}>
                            <h4>{summary().title}</h4>
                            <p>{summary().detail}</p>
                            <Show when={summary().metrics.length > 0}>
                              <dl>
                                <For each={summary().metrics}>
                                  {(metric) => (
                                    <div>
                                      <dt>{metric.label}</dt>
                                      <dd>{metric.value}</dd>
                                    </div>
                                  )}
                                </For>
                              </dl>
                            </Show>
                          </div>
                        );
                      }}
                    </Show>
                  </div>
                </div>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </Modal>
  );
}
