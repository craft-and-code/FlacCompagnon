import { Button } from "@phemios/ui";
import { listen } from "@tauri-apps/api/event";
import { For, Match, Show, Switch, createSignal, onCleanup } from "solid-js";
import { compareAudio, type Comparison } from "../api";
import { Modal } from "../components/Modal";
import type { FileAnalysis } from "../types";
import { compareRows, differentMasterings, verdict } from "./compareRows";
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
      busy?: boolean;
    };

/** Tools → Compare Two Selected Files: the two rows' measurements side by
 * side, then a bit-identity test of their decoded audio on request. */
export function CompareWindow(props: { selected: () => FileAnalysis[] }) {
  const [state, setState] = createSignal<Step>({ step: "closed" });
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
    if (!s) return;
    setState({ ...s, busy: true, result: undefined, error: undefined });
    try {
      const result = await compareAudio(s.a.path, s.b.path);
      setState({ ...s, busy: false, result });
    } catch (e) {
      setState({ ...s, busy: false, error: String(e) });
    }
  };
  return (
    <Modal
      open={state().step !== "closed"}
      onClose={() => setState({ step: "closed" })}
      innerClassName="modal-card compare-inner"
      title="Compare"
    >
      <Switch>
        <Match when={state().step === "pick"}>
          <p>
            Select exactly two files in the list, then choose Tools → Compare Two Selected Files
            again.
          </p>
        </Match>
        <Match when={ready()}>
          {(s) => (
            <>
              <div class="compare-files">
                <p>
                  <b>A</b> {s().a.file_name}
                </p>
                <p>
                  <b>B</b> {s().b.file_name}
                </p>
              </div>
              <Show when={differentMasterings(s().a, s().b)}>
                <p class="compare-warning">
                  These look like different masterings: loudness or dynamics differ, so the audio
                  cannot be identical. A difference here says the files differ, not that either is
                  damaged or better.
                </p>
              </Show>
              <table class="compare-table">
                <thead>
                  <tr>
                    <th>Measure</th>
                    <th>A</th>
                    <th>B</th>
                    <th>B − A</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={compareRows(s().a, s().b)}>
                    {(r) => (
                      <tr>
                        <td>{r.label}</td>
                        <td>{r.a}</td>
                        <td>{r.b}</td>
                        <td>{r.delta}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
              <div class="compare-actions">
                <Button onClick={swap} disabled={s().busy}>
                  Swap A and B
                </Button>
                <Button onClick={() => void run()} disabled={s().busy}>
                  {s().busy ? "Comparing…" : "Test bit identity"}
                </Button>
              </div>
              <Show when={s().error}>{(m) => <p class="compare-error">{m()}</p>}</Show>
              <Show when={s().result}>
                {(r) => <p class="compare-result">{verdict(r(), s().a.sample_rate)}</p>}
              </Show>
            </>
          )}
        </Match>
      </Switch>
    </Modal>
  );
}
