import { For, Show, createMemo } from "solid-js";
import type { TagSet } from "../types";
import "./TagPictureWarnings.css";

/** Preview admission is separate from the ability to preserve and edit text metadata. */
export function TagPictureWarnings(props: { tagSets: TagSet[] }) {
  const warnings = createMemo(() => [
    ...new Set(props.tagSets.flatMap((tags) => tags.picture_warnings ?? [])),
  ]);
  return (
    <Show when={warnings().length > 0}>
      <div class="tag-picture-warnings" role="status">
        <p>
          Some embedded pictures cannot be previewed. Text tags remain editable; existing pictures
          are preserved when saving text changes.
        </p>
        <For each={warnings()}>{(warning) => <p>{warning}</p>}</For>
      </div>
    </Show>
  );
}
