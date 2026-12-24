import { Button } from "@phemios/ui";
import { createMemo } from "solid-js";
// Lookup pop-in, detail step: the chosen release's cover, metadata and track
// list. Picking a track is only offered for a single-file selection — with
// several files there's no way to know which track goes with which file, so
// only the album-level fields can be applied.
import { ChevronLeft } from "lucide-solid";
import { coverDataUrl } from "../format";
import type { LookupRelease } from "../types";
import "./LookupDetailView.css";
export interface LookupDetailViewProps {
  release: LookupRelease;
  selectionCount: number;
  /// The release was reached via a MusicBrainz ID already in the file's tags
  /// rather than a text search — worth saying, since the search step was
  /// skipped entirely.
  matchedByExistingId: boolean;
  selectedTrackIndex: number | null;
  onSelectTrack: (index: number | null) => void;
  onBack: () => void;
  onApply: () => void;
  applyLabel: string;
}
export function LookupDetailView(props: LookupDetailViewProps) {
  const singleFile = createMemo(() => props.selectionCount === 1);
  const coverUrl = createMemo(() =>
    props.release.cover ? coverDataUrl(props.release.cover) : null,
  );
  return (
    <div class="lookup-view">
      <Button
        class="lookup-back-btn"
        icon={<ChevronLeft aria-hidden="true" />}
        type="button"
        onClick={props.onBack}
        tone="ghost"
      >
        Back to results
      </Button>

      <div class="lookup-detail-body">
        <div class="lookup-detail-head">
          {coverUrl() ? (
            <img class="lookup-detail-cover" src={coverUrl() ?? undefined} alt="" />
          ) : (
            <div class="lookup-detail-cover" />
          )}
          <div class="lookup-detail-meta">
            <p class="lookup-detail-title">{props.release.title}</p>
            <p class="lookup-detail-artist">
              {props.release.artist}
              {props.release.year ? ` · ${props.release.year}` : ""}
            </p>
          </div>
        </div>

        {props.matchedByExistingId && (
          <p class="lookup-note lookup-note-match">
            Matched via the MusicBrainz release ID in the selected tags.
          </p>
        )}

        <p class="lookup-note">
          {singleFile()
            ? "Pick a track to fill in its title and track number when available. You can also apply the album details on their own."
            : `${props.selectionCount} files selected. Apply the album, album artist, year and front cover where available. Select a single file to match a track title.`}
        </p>

        {props.release.tracks.length === 0 ? (
          <p class="lookup-note">No track list available.</p>
        ) : (
          <div class="lookup-tracklist">
            {props.release.tracks.map((t, i) => (
              <button
                type="button"
                class={props.selectedTrackIndex === i ? "lookup-track selected" : "lookup-track"}
                disabled={!singleFile()}
                onClick={() => props.onSelectTrack(props.selectedTrackIndex === i ? null : i)}
              >
                <span class="lookup-track-pos">{t.position}</span>
                <span class="lookup-track-title">{t.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div class="lookup-detail-actions">
        <Button class="btn" type="button" onClick={props.onApply} tone="primary">
          {props.applyLabel}
        </Button>
      </div>
    </div>
  );
}
