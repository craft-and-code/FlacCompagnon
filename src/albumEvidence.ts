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

/** Update display paths while retaining the original measured file identities. */
export function repointAlbumEvidencePaths(value: unknown, moves: ReadonlyMap<string, string>): unknown {
  if (typeof value !== "object" || value === null) return value;
  const paths = albumEvidencePaths(value);
  if (!paths?.some((path) => moves.has(path))) return value;
  return { ...value, historical: true, source_paths: paths.map((path) => moves.get(path) ?? path) };
}
