import { For, Show } from "solid-js";
import { commonDir, folderName, parentDir } from "../format";
import { MarqueeText } from "./MarqueeText";
import type { TagFieldValue } from "./TagField";
import { TAG_LAYOUT, type TagTextField } from "./tagLayout";
import type { ExtendedRow } from "./tagSelection";
import "./TagValues.css";

export interface TagValuesProps {
  values: Record<TagTextField, TagFieldValue>;
  compilation: boolean | null;
  /// Every other tag the files carry (ISRC, ReplayGain, MusicBrainz ids,
  /// custom frames, ...), the same rows the extended-tags pop-in lists.
  extended: ExtendedRow[];
  /// The encoding tool the files name, `null` when they disagree.
  encoder: { value: string; mixed: boolean };
  selectedPaths: string[];
  onCopied: (text: string) => void;
}

type Row = { label: string; text: string | null; mixed?: boolean; mono?: boolean };

function shown(value: TagFieldValue): Pick<Row, "text" | "mixed"> {
  return value.mixed ? { text: null, mixed: true } : { text: value.value || null };
}

/// The read-only view of the tag panel: each value on one line, whole. A value
/// longer than the panel slides to its end and back rather than wrapping or being cut,
/// shows in full in its tooltip, and is copied by a click. Below the common
/// fields come every other tag in the files, so nothing they carry is hidden.
export function TagValues(props: TagValuesProps) {
  const rows = (): Row[] => {
    const list: Row[] = [];
    for (const entry of TAG_LAYOUT) {
      if (entry.kind === "text")
        list.push({ label: entry.label, ...shown(props.values[entry.field]) });
      else if (entry.kind === "narrow-row")
        for (const item of entry.items)
          list.push({ label: item.label, ...shown(props.values[item.field]) });
      else
        for (const item of entry.items) {
          const main = props.values[item.field];
          const total = props.values[item.totalField];
          if (main.mixed || total.mixed) list.push({ label: item.label, text: null, mixed: true });
          else
            list.push({
              label: item.label,
              text: [main.value, total.value].filter(Boolean).join(" / ") || null,
            });
        }
    }
    list.push({
      label: "Compilation",
      text: props.compilation === null ? null : props.compilation ? "Yes" : "No",
      mixed: props.compilation === null,
    });
    list.push({ label: "Encoder", ...shown(props.encoder) });
    for (const row of props.extended)
      list.push({ label: row.key, ...shown(row) });
    const one = props.selectedPaths.length === 1 ? props.selectedPaths[0] : null;
    const dir = one ? parentDir(one) : commonDir(props.selectedPaths);
    if (one) list.push({ label: "Folder", text: folderName(one) || null });
    list.push({ label: one ? "Path" : "Common folder", text: dir || null, mono: true });
    return list;
  };
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => props.onCopied(text),
      () => undefined,
    );
  };
  return (
    <dl class="tag-values">
      <For each={rows()}>
        {(row) => (
          <div class="tag-values-row">
            <dt title={row.label}>{row.label}</dt>
            <dd>
              <Show
                when={row.text}
                fallback={<span class="c-muted">{row.mixed ? "Multiple values" : "—"}</span>}
              >
                {(text) => (
                  <button
                    type="button"
                    class={row.mono ? "tag-values-copy tag-values-mono" : "tag-values-copy"}
                    aria-label={`Copy ${row.label}: ${text()}`}
                    onClick={() => copy(text())}
                  >
                    <MarqueeText text={text()} mode="bounce" />
                  </button>
                )}
              </Show>
            </dd>
          </div>
        )}
      </For>
    </dl>
  );
}
