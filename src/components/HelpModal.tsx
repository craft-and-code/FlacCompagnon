import { For, Show } from "solid-js";
import { VERDICT_LEVELS, VERDICT_LABELS, VERDICT_MEANINGS } from "../verdict";
import { COLUMN_HELP } from "./columnHelp";
import { HELP_TOPICS, type HelpEntry, type HelpTopicId } from "./helpTopics";
import { Modal } from "./Modal";
import { ALL_COLUMNS } from "./resultColumns";
import { VerdictIcon } from "./VerdictCell";
import "./HelpModal.css";

/** The Help window opened from the Help menu: topics on the left, the chosen
 * one on the right. `topic` is `null` while it is closed. */
export function HelpModal(props: {
  topic: HelpTopicId | null;
  onTopic: (topic: HelpTopicId) => void;
  onClose: () => void;
}) {
  const topic = () => HELP_TOPICS.find((t) => t.id === props.topic) ?? HELP_TOPICS[0];
  const entries = (): HelpEntry[] =>
    topic().id === "columns"
      ? ALL_COLUMNS.map((c) => ({ term: c.label, text: COLUMN_HELP[c.key] }))
      : topic().entries;
  return (
    <Modal
      open={props.topic !== null}
      onClose={props.onClose}
      innerClassName="help-inner modal-card"
      title="FlacCompagnon Help"
    >
      <div class="help-layout">
        <nav class="help-nav" aria-label="Help topics">
          <For each={HELP_TOPICS}>
            {(t) => (
              <button
                type="button"
                class="help-nav-item"
                aria-current={t.id === topic().id ? "page" : undefined}
                onClick={() => props.onTopic(t.id)}
              >
                {t.title}
              </button>
            )}
          </For>
        </nav>
        <article class="help-body">
          <h4>{topic().title}</h4>
          <p>{topic().intro}</p>
          <Show when={topic().id === "verdicts"}>
            <dl class="help-entries">
              {/* Best first, the order the footer legend reads in. */}
              <For each={[...VERDICT_LEVELS].reverse()}>
                {(level) => (
                  <>
                    <dt>
                      <span class={`verdict verdict-${level}`}>
                        <VerdictIcon level={level} />
                        {VERDICT_LABELS[level]}
                      </span>
                    </dt>
                    <dd>{VERDICT_MEANINGS[level]}.</dd>
                  </>
                )}
              </For>
            </dl>
          </Show>
          <Show when={entries().length}>
            <dl class="help-entries">
              <For each={entries()}>
                {(entry) => (
                  <>
                    <dt>{entry.term}</dt>
                    <dd>{entry.text}</dd>
                  </>
                )}
              </For>
            </dl>
          </Show>
        </article>
      </div>
    </Modal>
  );
}
