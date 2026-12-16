import { createComputed, createMemo, createSignal, on } from "solid-js";
// The tag panel's edit buffer.
//
// Only what the user actually changed is stored; everything else is derived
// from the selection on the fly. That's what makes bulk editing safe: a field
// nobody touched stays `Unset` in the payload, so saving ten files whose
// titles all differ doesn't overwrite nine of them with the tenth's title.
// Clearing the buffer *is* the Reset button, and the same buffer is what an
// applied online-lookup result writes into — so a staged lookup is discarded
// by Reset exactly like a hand-typed edit.
import * as api from "../api";
import type { CoverArt, CoverEdit, FieldEdit, TagEdits, TagSet } from "../types";
import { DraftRevision } from "./draftRevision";
import type { TagFieldValue } from "./TagField";
import { TAG_TEXT_FIELDS, type TagTextField } from "./tagLayout";
import { compilationValue, fieldValues } from "./tagSelection";
/// A `TagEdits` where every field is "Unset" (untouched) — the starting point
/// for any write that only means to touch a couple of fields, rather than
/// hand-repeating all twelve field names at each call site. Used by this
/// hook's own `buildEdits` and by the renumber flow (`useRenumberTracks`),
/// which only ever sets `track`/`track_total`.
export function emptyTagEdits(): TagEdits {
  return {
    title: "Unset",
    artist: "Unset",
    album: "Unset",
    album_artist: "Unset",
    composer: "Unset",
    year: "Unset",
    track: "Unset",
    track_total: "Unset",
    disc: "Unset",
    disc_total: "Unset",
    genre: "Unset",
    comment: "Unset",
    compilation: null,
    pictures: [],
    extra: [],
  };
}
export interface UseTagEditorArgs {
  paths: string[];
  tagSets: TagSet[];
  /// Invalidates the caller's cached tags for these paths and re-reads them.
  onSaved: (paths: string[]) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
interface PictureDraft {
  edit: CoverEdit;
  preview: CoverArt | null;
}
export function useTagEditor(props: UseTagEditorArgs) {
  const [edits, setEdits] = createSignal<Partial<Record<TagTextField, string>>>({});
  const [compilationEdit, setCompilationEdit] = createSignal<boolean | null>(null);
  const [pictureEdits, setPictureEdits] = createSignal<Record<string, PictureDraft>>({});
  // Sparse, keyed by the same raw format-specific tag name `TagSet.extra`
  // pairs use — the extended-tags pop-in's own Save merges its local draft
  // in here rather than writing to disk itself (see ExtendedTagsModal's file
  // header comment), so this buffer is what actually reaches Save/Reset.
  const [extraEdits, setExtraEditsState] = createSignal<Record<string, FieldEdit>>({});
  const [saving, setSaving] = createSignal(false);
  const savingRef = { current: false };
  // Selecting different files discards whatever was half-typed for the
  // previous ones. Without this the buffer would survive the selection change
  // and Save would write it to files the user never edited — the exact
  // clobbering the "only send what was touched" design exists to prevent.
  const selectionKey = createMemo(() => JSON.stringify(props.paths));
  const revision = { current: new DraftRevision(selectionKey()) };
  createComputed(
    on(selectionKey, () => {
      if (revision.current.setScope(selectionKey())) {
        setEdits({});
        setCompilationEdit(null);
        setPictureEdits({});
        setExtraEditsState({});
      }
    }),
  );

  const base = createMemo(() => fieldValues(props.tagSets));
  const baseCompilation = createMemo(() => compilationValue(props.tagSets));
  /// What each box shows: the user's edit if there is one, otherwise the
  /// selection's shared value (or blank + "mixed" when they disagree).
  const values = createMemo(() => {
    const out = {} as Record<TagTextField, TagFieldValue>;
    for (const field of TAG_TEXT_FIELDS) {
      const edited = edits()[field];
      out[field] = edited === undefined ? base()[field] : { value: edited, mixed: false };
    }
    return out;
  });
  const compilation = createMemo(() => compilationEdit() ?? baseCompilation());
  const dirty = createMemo(
    () =>
      Object.keys(edits()).length > 0 ||
      compilationEdit() !== null ||
      Object.keys(pictureEdits()).length > 0 ||
      Object.keys(extraEdits()).length > 0,
  );
  const setField = (field: TagTextField, value: string) => {
    revision.current.touch();
    setEdits((prev) => ({ ...prev, [field]: value }));
  };
  /// Stages a whole online-lookup result at once — same buffer, so Save and
  /// Reset treat it like any other pending edit.
  const setFields = (patch: Partial<Record<TagTextField, string>>) => {
    revision.current.touch();
    setEdits((prev) => ({ ...prev, ...patch }));
  };
  const stageCover = (cover: CoverArt, pictureType: string) => {
    revision.current.touch();
    setPictureEdits((prev) => ({
      ...prev,
      [pictureType]: {
        edit: {
          Set: {
            mime: cover.mime,
            data_base64: cover.data_base64,
            picture_type: pictureType,
          },
        },
        preview: { ...cover, picture_type: pictureType },
      },
    }));
  };
  /// Delete only the selected role, preserving the other embedded pictures.
  const clearCover = (pictureType: string) => {
    revision.current.touch();
    setPictureEdits((prev) => ({
      ...prev,
      [pictureType]: {
        edit: { Clear: { picture_type: pictureType } },
        preview: null,
      },
    }));
  };
  /// Merges the extended-tags pop-in's local draft into this buffer on its
  /// own Save — the pop-in never writes to disk itself, only stages into the
  /// same buffer the panel's own Save/Reset already govern (see
  /// ExtendedTagsModal's file header comment for why).
  const mergeExtraEdits = (patch: Record<string, FieldEdit>) => {
    revision.current.touch();
    setExtraEditsState((prev) => ({ ...prev, ...patch }));
  };
  const reset = () => {
    revision.current.touch();
    setEdits({});
    setCompilationEdit(null);
    setPictureEdits({});
    setExtraEditsState({});
  };
  const setCompilation = (value: boolean) => {
    revision.current.touch();
    setCompilationEdit(value);
  };
  const buildEdits = (): TagEdits => {
    const out: TagEdits = {
      ...emptyTagEdits(),
      compilation: compilationEdit(),
      pictures: Object.values(pictureEdits()).map((draft) => draft.edit),
      extra: Object.entries(extraEdits()),
    };
    for (const field of TAG_TEXT_FIELDS) {
      const edited = edits()[field];
      if (edited === undefined) continue;
      const trimmed = edited.trim();
      out[field] = trimmed === "" ? "Clear" : { Set: trimmed };
    }
    return out;
  };
  const save = async () => {
    if (props.paths.length === 0 || !dirty() || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const target = props.paths;
    const savedRevision = revision.current.capture();
    try {
      const summary = await api.writeTagsBatch(target, buildEdits());
      if (summary.failed > 0) {
        const firstError = summary.errors[0];
        props.onToast(
          `${summary.written}/${summary.total} tracks updated — ${summary.failed} failed` +
            (firstError ? `. ${firstError}` : ""),
          "error",
        );
      } else {
        props.onToast(`${summary.written} track${summary.written === 1 ? "" : "s"} updated`);
      }
      // Preserve a newer draft, including one for a different selection.
      // Partial failures also keep the edits available for a deliberate retry.
      if (summary.failed === 0 && revision.current.isCurrent(savedRevision)) reset();
      props.onSaved(target);
    } catch (e) {
      props.onToast(String(e), "error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  return {
    get values() {
      return values();
    },
    get compilation() {
      return compilation();
    },
    get pictureEdits() {
      return pictureEdits();
    },
    get extraEdits() {
      return extraEdits();
    },
    get dirty() {
      return dirty();
    },
    get saving() {
      return saving();
    },
    setField,
    setFields,
    setCompilation,
    stageCover,
    clearCover,
    mergeExtraEdits,
    reset,
    save,
  };
}
