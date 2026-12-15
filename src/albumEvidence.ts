function albumEvidencePaths(value: unknown): string[] | null {
  if (
    typeof value !== "object" ||
    value === null ||
    "error" in value ||
    ("complete" in value && value.complete === false) ||
    !("measurement" in value) ||
    !("files" in value) ||
    !Array.isArray(value.files) ||
    value.files.length === 0
  ) {
    return null;
  }
  const paths =
    "source_paths" in value ? value.source_paths : value.files.map((file) => file?.path);
  return Array.isArray(paths) &&
    paths.length === value.files.length &&
    paths.every((path) => typeof path === "string" && path.length > 0)
    ? paths
    : null;
}

export function reusableAlbumEvidencePaths(value: unknown): string[] | null {
  if (typeof value === "object" && value !== null && "historical" in value) return null;
  return albumEvidencePaths(value);
}

/** Keep the historical display alias current while the old identities await a fresh scan. */
export function renameAlbumEvidencePath(value: unknown, from: string, to: string): unknown {
  if (typeof value !== "object" || value === null || from === to) return value;
  const paths = albumEvidencePaths(value);
  if (!paths?.includes(from)) return value;
  return { ...value, historical: true, source_paths: paths.map((path) => (path === from ? to : path)) };
}
