import * as api from "../api";
import type { CoverArt, CoverEdit, FieldEdit, LookupRelease, TagEdits } from "../types";
import { TAG_TEXT_FIELDS, type TagTextField } from "./tagLayout";

export interface TagArtworkDraft {
  edit: CoverEdit;
  preview: CoverArt | null;
}

export type StageTagEdits = (
  paths: string[],
  edits: Omit<TagEdits, "pictures">,
  artwork: readonly TagArtworkDraft[],
) => boolean;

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

export function tagTextEdit(value: string): FieldEdit {
  const trimmed = value.trim();
  return trimmed ? { Set: trimmed } : "Clear";
}

export function tagEditsFromText(patch: Partial<Record<TagTextField, string>>): TagEdits {
  const edits = emptyTagEdits();
  for (const field of TAG_TEXT_FIELDS) {
    const value = patch[field];
    if (value !== undefined) edits[field] = tagTextEdit(value);
  }
  return edits;
}

export function replaceTagArtwork(cover: CoverArt, pictureType = cover.picture_type): CoverEdit {
  return { Set: { mime: cover.mime, data_base64: cover.data_base64, picture_type: pictureType } };
}

export function tagArtworkDraft(
  cover: CoverArt,
  pictureType = cover.picture_type,
): TagArtworkDraft {
  return {
    edit: replaceTagArtwork(cover, pictureType),
    preview: { ...cover, picture_type: pictureType },
  };
}

export function lookupTextPatch(release: LookupRelease, trackIndex: number | null) {
  const patch: Partial<Record<TagTextField, string>> = {
    album: release.title,
    album_artist: release.artist,
  };
  if (release.year) patch.year = release.year;
  const track = trackIndex == null ? undefined : release.tracks[trackIndex];
  if (track) {
    patch.title = track.title;
    if (track.position.trim()) patch.track = track.position;
  }
  return patch;
}

export async function saveTagEdits(
  paths: string[],
  edits: TagEdits,
  onToast: (message: string, kind?: "info" | "error") => void,
) {
  const summary = await api.writeTagsBatch(paths, edits);
  if (summary.failed > 0) {
    const firstError = summary.errors[0];
    onToast(
      `${summary.written}/${summary.total} tracks updated — ${summary.failed} failed` +
        (firstError ? `. ${firstError}` : ""),
      "error",
    );
  } else {
    onToast(`${summary.written} track${summary.written === 1 ? "" : "s"} updated`);
  }
  return summary;
}
