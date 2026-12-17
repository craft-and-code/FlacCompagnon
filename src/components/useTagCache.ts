import { createSignal } from "solid-js";
import * as api from "../api";
import type { TagReadResult, TagSet } from "../types";
import { TagCache, type TagCacheSnapshot } from "./tagCache";
import { RESULTS_PAGE_SIZE } from "./useResultsPage";

export const MAX_SELECTED_ARTWORK = 32;
const ARTWORK_BATCH_SIZE = 8;
const METADATA_BATCH_SIZE = 256;

async function readBatches(
  paths: string[],
  size: number,
  includePictures: boolean,
  needed: (path: string) => boolean,
) {
  const results: TagReadResult[] = [];
  for (let i = 0; i < paths.length; i += size) {
    const batch = paths.slice(i, i + size).filter(needed);
    if (batch.length) results.push(...(await api.readTagsBatch(batch, includePictures)));
  }
  return results;
}

/** Keep a text index for large lists and hold artwork only for active rows and selections. */
export function useTagCache() {
  const [pictures, setPictures] = createSignal<TagCacheSnapshot>();
  const [metadata, setMetadata] = createSignal<TagCacheSnapshot>();
  const [indexing, setIndexing] = createSignal(false);
  const [large, setLarge] = createSignal(false);
  const empty = new Map<string, null>();
  const exported = new Set<string>();
  let artworkPaths = new Set<string>();
  let indexedPaths = new Set<string>();
  let previousListing: string[] | undefined;
  let artworkQueue = Promise.resolve();
  let metadataPending = Promise.resolve();
  const artwork = new TagCache((paths) => {
    if (!large()) return api.readTagsBatch(paths);
    const read = artworkQueue.then(() =>
      readBatches(paths, ARTWORK_BATCH_SIZE, true, (path) => artworkPaths.has(path)),
    );
    artworkQueue = read.then(
      () => undefined,
      () => undefined,
    );
    return read;
  }, setPictures);
  const text = new TagCache(
    (paths) =>
      readBatches(
        paths,
        METADATA_BATCH_SIZE,
        false,
        (path) => indexedPaths.has(path) || exported.has(path),
      ),
    setMetadata,
  );
  const tags = {
    get(path: string) {
      const current = pictures()?.tags.get(path);
      return current === undefined ? metadata()?.tags.get(path) : current;
    },
  };
  function prefetch(listed: string[], rendered: string[], selected: string[]) {
    const isLarge = listed.length > RESULTS_PAGE_SIZE;
    setLarge(isLarge);
    artworkPaths = new Set(
      isLarge ? [...rendered, ...selected.slice(0, MAX_SELECTED_ARTWORK)] : listed,
    );
    artwork.retain(artworkPaths);
    void artwork.fetchMissing([...artworkPaths]);
    if (listed === previousListing) return;
    previousListing = listed;
    indexedPaths = new Set(isLarge ? listed : []);
    text.retain(indexedPaths);
    setIndexing(isLarge);
    if (isLarge) {
      metadataPending = Promise.all([metadataPending, text.fetchMissing(listed)]).then(() => {});
      void metadataPending.then(() => {
        if (previousListing === listed) setIndexing(false);
      });
    }
  }
  return {
    tags,
    large,
    indexing,
    get searchTags() {
      return (large() ? metadata()?.tags : pictures()?.tags) ?? empty;
    },
    get covers() {
      return pictures()?.covers ?? empty;
    },
    prefetch,
    invalidate(paths: string[]) {
      artwork.invalidate(paths);
      text.invalidate(paths);
    },
    clear() {
      previousListing = undefined;
      artworkPaths.clear();
      indexedPaths.clear();
      artwork.clear();
      text.clear();
      setIndexing(false);
    },
    async readSnapshot(paths: string[]) {
      if (!large()) return artwork.readSnapshot(paths);
      for (const path of paths) exported.add(path);
      try {
        return await text.readSnapshot(paths);
      } finally {
        for (const path of paths) exported.delete(path);
      }
    },
    tagSetsFor: (paths: string[]) =>
      paths.map((path) => tags.get(path)).filter((tag): tag is TagSet => tag != null),
  };
}
