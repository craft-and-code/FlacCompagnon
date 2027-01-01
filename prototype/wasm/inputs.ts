export type Input = { file: File; path: string };

const flac = (name: string) => /\.flac$/i.test(name);

export function picked(files: File[]): Input[] {
  return files
    .filter((file) => flac(file.name))
    .map((file) => ({
      file,
      path: file.webkitRelativePath || file.name,
    }));
}

/** Capture the entries before returning from the drop event. The drag store closes
 * at the first await, even when the directory reader still has more pages. */
export async function dropped(data: DataTransfer, signal: AbortSignal): Promise<Input[]> {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  const entries = items.map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile());
  if (!entries.some((entry) => entry && "isDirectory" in entry && entry.isDirectory))
    return picked(Array.from(data.files));

  const inputs: Input[] = [];
  async function visit(entry: FileSystemEntry) {
    signal.throwIfAborted();
    if (entry.isFile && flac(entry.name)) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      inputs.push({ file, path: entry.fullPath.replace(/^\//, "") });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        signal.throwIfAborted();
        const page = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (!page.length) break;
        for (const child of page) await visit(child);
      }
    }
  }
  for (const entry of entries) {
    if (!entry) throw Error("Cannot read a dropped item.");
    if ("isDirectory" in entry) await visit(entry);
    else inputs.push(...picked([entry]));
  }
  return inputs;
}

// Individual file picks can omit the directory, even for two different files
// with the same name. The table and selection both use the path as identity.
export function orderedInputs(selection: Input[]): Input[] {
  const order = new Intl.Collator(undefined, { numeric: true });
  const used = new Set<string>();
  const sequence = new Map<string, number>();
  return [...selection]
    .sort((a, b) => order.compare(a.path, b.path))
    .map((input) => {
      let path = input.path;
      let number = sequence.get(path) ?? 1;
      while (used.has(path)) path = input.path + " [" + ++number + "]";
      sequence.set(input.path, number);
      used.add(path);
      return { file: input.file, path };
    });
}
