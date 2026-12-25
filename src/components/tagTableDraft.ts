import type { CoverArt, FieldEdit, TagEdits, TagSet } from "../types";
import { TAG_TEXT_FIELDS } from "./tagLayout";
import {
  compilationChoices,
  extraTagKey,
  isExtraTagField,
  tagTableValue,
  type TagTableField,
} from "./tagTableColumns";
import { emptyTagEdits, tagTextEdit, type TagArtworkDraft } from "./tagWrites";

export interface TagRowDraft {
  fields: ReadonlyMap<TagTableField, string>;
  artwork: ReadonlyMap<string, TagArtworkDraft>;
}

function setField(
  fields: Map<TagTableField, string>,
  tags: TagSet,
  field: TagTableField,
  value: string,
) {
  const next = value.trim();
  if (next === (tagTableValue(tags, field) ?? "")) fields.delete(field);
  else fields.set(field, next);
}

export function changeTagField(
  draft: TagRowDraft,
  tags: TagSet,
  field: TagTableField,
  value: string,
): TagRowDraft {
  const fields = new Map(draft.fields);
  setField(fields, tags, field, value);
  return { ...draft, fields };
}

export function mergeTagDraft(
  draft: TagRowDraft,
  tags: TagSet,
  edits: Omit<TagEdits, "pictures">,
  artwork: readonly TagArtworkDraft[],
): TagRowDraft {
  const fields = new Map(draft.fields);
  const pictures = new Map(draft.artwork);
  const apply = (field: TagTableField, edit: FieldEdit) => {
    if (edit !== "Unset") setField(fields, tags, field, edit === "Clear" ? "" : edit.Set);
  };
  for (const field of TAG_TEXT_FIELDS) apply(field, edits[field]);
  for (const [key, edit] of edits.extra) apply(`extra:${key}`, edit);
  if (edits.compilation != null) {
    setField(fields, tags, "compilation", compilationChoices[Number(edits.compilation)]);
  }
  for (const picture of artwork) {
    const { edit } = picture;
    const role = "Set" in edit ? edit.Set.picture_type : edit.Clear.picture_type;
    pictures.set(role, picture);
  }
  return { fields, artwork: pictures };
}

export function tagDraftEdits(draft: TagRowDraft) {
  const edits = emptyTagEdits();
  for (const [field, value] of draft.fields) {
    if (field === "compilation") edits.compilation = value === compilationChoices[1];
    else if (isExtraTagField(field)) edits.extra.push([extraTagKey(field), tagTextEdit(value)]);
    else edits[field] = tagTextEdit(value);
  }
  edits.pictures = [...draft.artwork.values()].map(({ edit }) => edit);
  return edits;
}

/** Replace or remove the staged picture roles while leaving the others alone. */
export function tagDraftPictures(pictures: CoverArt[], draft: TagRowDraft): CoverArt[] {
  if (!draft.artwork.size) return pictures;
  return [
    ...pictures.filter((picture) => !draft.artwork.has(picture.picture_type)),
    ...[...draft.artwork.values()].flatMap(({ preview }) => (preview ? [preview] : [])),
  ];
}

/** Present the table's pending values when the group form is opened again. */
export function tagsWithDraft(tags: TagSet, draft: TagRowDraft): TagSet {
  const next = { ...tags, pictures: tagDraftPictures(tags.pictures, draft) };
  const extra = new Map<string, string>();
  for (const [field, value] of draft.fields) {
    if (field === "compilation") next.compilation = value === compilationChoices[1];
    else if (isExtraTagField(field)) extra.set(extraTagKey(field), value);
    else next[field] = value || null;
  }
  if (extra.size) {
    next.extra = [
      ...tags.extra.filter(([key]) => !extra.has(key)),
      ...[...extra].filter(([, value]) => value !== ""),
    ];
  }
  return next;
}
