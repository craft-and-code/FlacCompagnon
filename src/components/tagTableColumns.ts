import type { TagSet } from "../types";
import { TAG_LAYOUT, type TagTextField } from "./tagLayout";

export type ExtraTagField = `extra:${string}`;
export type TagTableField = TagTextField | "compilation" | ExtraTagField;
export type TagSortColumn = `tag:${TagTableField}`;

export interface TagTableColumn {
  key: TagSortColumn | "filePath";
  sort: TagSortColumn | "filePath";
  label: string;
  defaultVisible: boolean;
  field?: TagTableField;
  numeric?: boolean;
  multiline?: boolean;
}

export const compilationChoices = ["No", "Yes"] as const;

export function isTagSortColumn(column: string): column is TagSortColumn {
  return column.startsWith("tag:");
}

export function isExtraTagField(field: TagTableField): field is ExtraTagField {
  return field.startsWith("extra:");
}

export function extraTagKey(field: ExtraTagField): string {
  return field.slice("extra:".length);
}

export function tagTableValue(
  tags: TagSet | null | undefined,
  field: TagTableField,
): string | null {
  if (!tags) return null;
  if (field === "compilation")
    return tags.compilation ? compilationChoices[1] : compilationChoices[0];
  if (isExtraTagField(field))
    return tags.extra.find(([key]) => key === extraTagKey(field))?.[1] || null;
  return tags[field] || null;
}

function tagColumn(entry: {
  field: TagTableField;
  label: string;
  numeric?: boolean;
  multiline?: boolean;
}): TagTableColumn {
  const key = `tag:${entry.field}` as const;
  return { ...entry, key, sort: key, defaultVisible: true };
}

const standardColumns = TAG_LAYOUT.flatMap((entry) => {
  if (entry.kind === "text") return [tagColumn(entry)];
  if (entry.kind === "narrow-row") return entry.items.map(tagColumn);
  return entry.items.flatMap(({ field, totalField, label }) => [
    tagColumn({ field, label, numeric: true }),
    tagColumn({ field: totalField, label: `${label} Total`, numeric: true }),
  ]);
});
const compilationColumn = tagColumn({ field: "compilation", label: "Compilation" });
const pathColumn: TagTableColumn = {
  key: "filePath",
  sort: "filePath",
  label: "Path",
  defaultVisible: true,
};

export function tagTableColumns(
  keys: ReadonlySet<string>,
  previous: readonly TagTableColumn[],
): TagTableColumn[] {
  // Loading an extra field from a later file must not replace the editor
  // already mounted in another column.
  const known = new Map(previous.map((column) => [column.key, column]));
  return [
    ...standardColumns,
    compilationColumn,
    ...[...keys]
      .sort((a, b) => a.localeCompare(b))
      .map(
        (key) =>
          known.get(`tag:extra:${key}`) ??
          tagColumn({ field: `extra:${key}`, label: key, multiline: true }),
      ),
    pathColumn,
  ];
}
