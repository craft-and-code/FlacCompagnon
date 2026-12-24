import { batch, createEffect, createSignal } from "solid-js";
import { writeTagsBatch } from "../api";
import { baseName } from "../format";
import type { CoverArt, TagSet } from "../types";
import type { TagTextField } from "./tagLayout";
import type { TagTableField } from "./tagTableColumns";
import {
  changeTagField,
  mergeTagDraft,
  tagDraftEdits,
  tagsWithDraft,
  type TagRowDraft,
} from "./tagTableDraft";
import { tagArtworkDraft, tagEditsFromText, type StageTagEdits } from "./tagWrites";

interface Options {
  enabled: () => boolean;
  blocked: () => boolean;
  listed: () => ReadonlySet<string>;
  missing: () => ReadonlySet<string>;
  tags: Pick<ReadonlyMap<string, TagSet | null>, "get">;
  onSaved: (paths: string[]) => void;
  onToast: (message: string, kind?: "info" | "error") => void;
}

const emptyDraft: TagRowDraft = { fields: new Map(), artwork: new Map() };

function putDraft(drafts: Map<string, TagRowDraft>, path: string, draft: TagRowDraft) {
  if (draft.fields.size || draft.artwork.size) drafts.set(path, draft);
  else drafts.delete(path);
}

export function useTagTable(options: Options) {
  const [editing, setEditing] = createSignal<{ path: string; field: TagTableField } | null>(null);
  const [drafts, setDrafts] = createSignal<ReadonlyMap<string, TagRowDraft>>(new Map());
  const [saving, setSaving] = createSignal(false);
  const available = (path: string) => options.listed().has(path) && !options.missing().has(path);
  const canEdit = (paths: readonly string[]) =>
    options.enabled() &&
    !options.blocked() &&
    paths.length > 0 &&
    paths.every((path) => available(path) && options.tags.get(path) != null);
  const draft = (path: string) => drafts().get(path);
  const dirty = (paths?: readonly string[]) =>
    paths ? paths.some((path) => drafts().has(path)) : drafts().size > 0;

  // A new listing owns new drafts. Removing a row retires just that row's
  // edits. A file renamed in place moves its draft before the list changes.
  createEffect(() => {
    const listed = options.listed();
    if (!options.enabled()) {
      setEditing(null);
      setDrafts((previous) => (previous.size ? new Map() : previous));
      return;
    }
    setDrafts((previous) => {
      if ([...previous.keys()].every((path) => listed.has(path))) return previous;
      return new Map([...previous].filter(([path]) => listed.has(path)));
    });
    setEditing((current) => (current && listed.has(current.path) ? current : null));
  });
  const put = (path: string, next: TagRowDraft) =>
    setDrafts((previous) => {
      const updated = new Map(previous);
      putDraft(updated, path, next);
      return updated;
    });
  const moveDraft = (from: string, to: string) => {
    const previous = draft(from);
    if (!previous) return;
    setDrafts((current) => {
      const updated = new Map(current);
      updated.delete(from);
      updated.set(to, previous);
      return updated;
    });
  };
  const cancel = () => setEditing(null);
  const start = (path: string, field: TagTableField) => {
    if (canEdit([path])) setEditing({ path, field });
  };
  const stage = (path: string, field: TagTableField, value: string) => {
    const cell = editing();
    if (cell?.path !== path || cell.field !== field) return;
    cancel();
    const tags = options.tags.get(path);
    if (tags && canEdit([path])) {
      put(path, changeTagField(draft(path) ?? emptyDraft, tags, field, value));
    }
  };
  const restore = (path: string, field: TagTableField) => {
    const current = draft(path);
    if (!current || options.blocked()) return;
    const fields = new Map(current.fields);
    fields.delete(field);
    put(path, { ...current, fields });
  };
  const restoreArtwork = (path: string) => {
    const current = draft(path);
    if (current && !options.blocked()) put(path, { ...current, artwork: emptyDraft.artwork });
  };
  const stagedTags = (path: string) => {
    const tags = options.tags.get(path);
    const pending = draft(path);
    return tags && pending ? tagsWithDraft(tags, pending) : tags;
  };
  const stageBatch: StageTagEdits = (paths, edits, artwork) => {
    if (!canEdit(paths)) return false;
    setDrafts((previous) => {
      const updated = new Map(previous);
      for (const path of paths) {
        const tags = options.tags.get(path);
        if (tags) {
          const next = mergeTagDraft(updated.get(path) ?? emptyDraft, tags, edits, artwork);
          putDraft(updated, path, next);
        }
      }
      return updated;
    });
    return true;
  };
  const stageLookup = (
    paths: string[],
    fields: Partial<Record<TagTextField, string>>,
    cover: CoverArt | null,
  ) => stageBatch(paths, tagEditsFromText(fields), cover ? [tagArtworkDraft(cover)] : []);
  const canSave = () => options.enabled() && !options.blocked() && !editing() && dirty();
  const save = async () => {
    if (!canSave()) return;
    const pending = [...drafts()];
    setSaving(true);
    const written: string[] = [];
    const errors: string[] = [];
    try {
      // Each track can have a different patch. Clearing successful drafts
      // individually keeps retries from repeating writes that already worked.
      for (const [path, changes] of pending) {
        if (!available(path)) {
          errors.push(`${baseName(path)}: File unavailable.`);
          continue;
        }
        try {
          const result = await writeTagsBatch([path], tagDraftEdits(changes));
          if (result.written === 1 && result.failed === 0) written.push(path);
          else errors.push(result.errors[0] ?? `${baseName(path)}: Could not write tags.`);
        } catch (error) {
          errors.push(`${baseName(path)}: ${String(error)}`);
        }
      }
      if (written.length) {
        batch(() => {
          setDrafts((previous) => {
            const updated = new Map(previous);
            for (const path of written) updated.delete(path);
            return updated;
          });
          options.onSaved(written);
        });
      }
      if (errors.length) {
        options.onToast(
          `${written.length}/${pending.length} tracks updated. ${errors[0]}`,
          "error",
        );
      } else {
        options.onToast(`${written.length} track${written.length === 1 ? "" : "s"} updated.`);
      }
    } finally {
      setSaving(false);
    }
  };
  return {
    editing,
    saving,
    draft,
    dirty,
    canEdit,
    canSave,
    start,
    stage,
    stageLookup,
    stageBatch,
    stagedTags,
    cancel,
    restore,
    restoreArtwork,
    moveDraft,
    save,
    pendingCount: () => drafts().size,
  };
}
