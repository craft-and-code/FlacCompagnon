import { createMemo, For, Show } from "solid-js";
import { commonDir, folderName, parentDir } from "../format";
import { copyText } from "../clipboard";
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
  onToast: (message: string, kind?: "info" | "error") => void;
}

type Row = { label: string; key?: string; text: string | null; mixed?: boolean; mono?: boolean };

const TAG_WORDS = new Map([
  ["ALBUMARTISTID", "Album Artist ID"],
  ["ALBUMARTISTSORT", "Album Artist Sort"],
  ["ARTISTID", "Artist ID"],
  ["ARTISTSORT", "Artist Sort"],
  ["BPM", "BPM"],
  ["CATALOGNUMBER", "Catalog Number"],
  ["ID", "ID"],
  ["ISRC", "ISRC"],
  ["MUSICBRAINZ", "MusicBrainz"],
  ["ORIGINALDATE", "Original Date"],
  ["REPLAYGAIN", "ReplayGain"],
  ["TRACKID", "Track ID"],
  ["URL", "URL"],
]);

function extendedTagLabel(key: string): string {
  return key.split(/[_\s]+/).filter(Boolean).map((word) => {
    const known = TAG_WORDS.get(word.toUpperCase());
    if (known) return known;
    const spaced = word.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
    return spaced.replace(/\p{L}+/gu, (part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase());
  }).join(" ") || key;
}

function shown(value: TagFieldValue): Pick<Row, "text" | "mixed"> {
  return value.mixed ? { text: null, mixed: true } : { text: value.value || null };
}

/// The read-only tag panel keeps the full value in the tooltip and clipboard,
/// even when the visible line is clipped to the panel width.
export function TagValues(props: TagValuesProps) {
  const standard = createMemo((): Row[] => {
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
    return list;
  });
  const extended = createMemo(() =>
    props.extended.map((row) => ({ label: extendedTagLabel(row.key), key: row.key, ...shown(row) })),
  );
  const location = createMemo((): Row[] => {
    const list: Row[] = [];
    const one = props.selectedPaths.length === 1 ? props.selectedPaths[0] : null;
    const dir = one ? parentDir(one) : commonDir(props.selectedPaths);
    if (one) list.push({ label: "Folder", text: folderName(one) || null });
    list.push({ label: one ? "Path" : "Common folder", text: dir || null, mono: true });
    return list;
  });
  return (
    <div class="tag-values-groups">
      <TagValueList rows={standard()} onToast={props.onToast} />
      <Show when={extended().length}>
        <section class="tag-values-section" aria-label="Extended tags">
          <h3>Extended tags</h3>
          <TagValueList rows={extended()} onToast={props.onToast} />
        </section>
      </Show>
      <section class="tag-values-section" aria-label="File location">
        <TagValueList rows={location()} onToast={props.onToast} />
      </section>
    </div>
  );
}

function TagValueList(props: { rows: Row[]; onToast: TagValuesProps["onToast"] }) {
  async function copy(value: string) {
    const copied = await copyText(value);
    props.onToast(
      copied ? "Copied to the clipboard." : "Could not reach the clipboard.",
      copied ? "info" : "error",
    );
  }
  return (
    <dl class="tag-values">
      <For each={props.rows}>
        {(row) => (
          <div class="tag-values-row">
            <dt title={row.key && row.key !== row.label ? `${row.label} (${row.key})` : row.label}>
              {row.label}
            </dt>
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
                    title={text()}
                    onClick={() => void copy(text())}
                  >
                    {text()}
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
