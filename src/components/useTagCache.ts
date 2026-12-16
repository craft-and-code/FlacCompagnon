import { Accessor, createEffect, createSignal, on } from "solid-js";
// Lazily-fetched tags and cover art, shared by the table's thumbnail column
// and the tag panel.
//
// One cache, one fetch: selecting a row whose thumbnail already loaded doesn't
// re-read its tags. A `null` entry means "fetched, nothing there" — distinct
// from a missing key ("not fetched yet"), which is what lets the table render
// placeholders immediately instead of blocking on a batch read.
import * as api from "../api";
import type { CoverArt, TagSet } from "../types";
import { TagCache, type TagCacheSnapshot } from "./tagCache";
export function useTagCache() {
  const [snapshot, setSnapshot] = createSignal<TagCacheSnapshot>(
    (() => ({
      tags: new Map<string, TagSet | null>(),
      covers: new Map<string, CoverArt | null>(),
    }))(),
  );
  const [cache] = createSignal((() => new TagCache(api.readTagsBatch, setSnapshot))());
  const fetchMissing = (paths: string[]) => cache().fetchMissing(paths);
  /// Re-read these paths from disk — used after a successful tag write.
  ///
  /// The refetch is kicked off here rather than left to the prefetch effect:
  /// that effect only fires when the *set of visible paths* changes, which a
  /// save doesn't do, so dropping the entries alone would leave the panel
  /// showing nothing until the selection changed.
  const invalidate = (paths: string[]) => cache().invalidate(paths);
  const clear = () => cache().clear();
  const retain = (present: Set<string>) => cache().retain(present);
  /// Tags for a selection, with unreadable/unsupported files dropped.
  const tagSetsFor = (paths: string[]): TagSet[] =>
    paths.map((p) => snapshot().tags.get(p)).filter((t): t is TagSet => t != null);
  return {
    get tags() {
      return snapshot().tags;
    },
    get covers() {
      return snapshot().covers;
    },
    fetchMissing,
    readSnapshot: (paths: string[]) => cache().readSnapshot(paths),
    invalidate,
    clear,
    retain,
    tagSetsFor,
  };
}
/// Keeps the cache filled for whatever paths are currently on screen.
export function useTagPrefetch(
  paths: Accessor<string[]>,
  fetchMissing: Accessor<(paths: string[]) => void>,
) {
  createEffect(
    on(
      () => [paths(), fetchMissing()],
      () => {
        if (paths().length > 0) fetchMissing()(paths());
      },
    ),
  );
}
