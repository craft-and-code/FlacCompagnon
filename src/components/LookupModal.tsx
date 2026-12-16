import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
// Online lookup pop-in (MusicBrainz + Discogs). Only ever runs on the tag
// panel's explicit "Search online" click, never automatically.
//
// Nothing here writes a file: applying a result stages it into the tag panel's
// own fields and cover, exactly like typing them by hand, so the tag panel's
// Save button stays the only thing that ever touches a file — and its Reset
// still discards a staged lookup like any other unsaved edit.
import type { LookupCandidate, LookupRelease } from "../types";
import { LookupDetailView } from "./LookupDetailView";
import "./LookupModal.css";
import { LookupSearchView } from "./LookupSearchView";
import { Modal } from "./Modal";
import type { DiscogsCredential } from "./useDiscogsCredential";
import { useLookup } from "./useLookup";
export interface LookupModalProps {
  open: boolean;
  onClose: () => void;
  /// Paths in the current selection — drives the single-file/multi-file rules
  /// and the file-name fallback query.
  selectedPaths: string[];
  /// A MusicBrainz Release ID shared by every file in the selection, if
  /// any (e.g. left by Picard) — lets the fuzzy text search be skipped.
  existingReleaseId: string | null;
  /// Current tag panel values, used to prefill the query.
  prefill: {
    artist: string;
    album: string;
  };
  discogsCredential: DiscogsCredential;
  onApply: (release: LookupRelease, trackIndex: number | null) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
// Best-effort query guess from a file name when there are no usable tags to
// prefill from — strips a leading track number and, when the name looks like
// "Artist - Title" (the most common rip naming), splits on the dash so both
// halves end up in the query. Never applied silently: it only prefills the
// box, the user still has to confirm.
function guessQueryFromFilename(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  const stem = base.replace(/\.[A-Za-z0-9]+$/, "");
  const cleaned = stem.replace(/^\d{1,3}[.\-_\s]+/, "").trim();
  const m = cleaned.match(/^(.+?)\s*[-–—]\s*(.+)$/);
  return m ? `${m[1].trim()} ${m[2].trim()}`.trim() : cleaned;
}
export function LookupModal(props: LookupModalProps) {
  const [query, setQuery] = createSignal("");
  const [matchedByExistingId, setMatchedByExistingId] = createSignal(false);
  const [selectedTrackIndex, setSelectedTrackIndex] = createSignal<number | null>(null);
  const lookup = useLookup(() => props.discogsCredential);
  const selectionKey = createMemo(() => JSON.stringify(props.selectedPaths));
  const runSearch = async (q: string) => {
    const partialFailure = await lookup.search(q);
    if (partialFailure?.isCurrent()) props.onToast(partialFailure.message, "error");
  };
  // Prefill from whatever's already in the fields (whether it came from the
  // files' own tags or a previous lookup) so the common case is just "open,
  // hit Enter". With no tags at all, fall back to a guess from the file name —
  // shown but not auto-searched, since it's a guess rather than a tag value.
  const prefillAndMaybeSearch = () => {
    const fromTags = [props.prefill.artist.trim(), props.prefill.album.trim()]
      .filter(Boolean)
      .join(" ");
    if (fromTags) {
      setQuery(fromTags);
      void runSearch(fromTags);
      return;
    }
    const guessed = props.selectedPaths[0] ? guessQueryFromFilename(props.selectedPaths[0]) : "";
    setQuery(guessed);
    if (guessed) lookup.setStatus("Guessed from the file name — check it before searching.");
  };
  // Keep the lookup tied to the tracks it opened for. Tag changes on those
  // tracks do not restart the lookup, but loading another report can prune
  // the selection even while the dialog is open.
  createEffect(
    on(
      () => [props.open, selectionKey()] as const,
      ([open, paths], previous) => {
        if (!open) return;
        if (previous?.[0] && paths !== previous[1]) {
          props.onClose();
          return;
        }
        let closed = false;
        lookup.reset();
        setQuery("");
        setMatchedByExistingId(false);
        setSelectedTrackIndex(null);
        // Already tagged with a MusicBrainz Release ID? Skip the text search and
        // go straight to that exact release, falling back to a normal search if
        // the tagged ID turns out to be stale.
        if (props.existingReleaseId) {
          setMatchedByExistingId(true);
          void lookup
            .selectCandidate({
              source: "MusicBrainz",
              id: props.existingReleaseId,
              title: "",
              artist: "",
              year: null,
              track_count: null,
            })
            .then((ok) => {
              if (!closed && !ok) {
                setMatchedByExistingId(false);
                prefillAndMaybeSearch();
              }
            });
        } else {
          prefillAndMaybeSearch();
        }
        onCleanup(() => {
          closed = true;
          lookup.reset();
        });
      },
    ),
  );
  const onPick = (candidate: LookupCandidate) => {
    setSelectedTrackIndex(null);
    setMatchedByExistingId(false);
    void lookup.selectCandidate(candidate);
  };
  const onBack = () => {
    lookup.clearDetail();
    // Coming back from the "matched via existing ID" shortcut, the search box
    // was never filled in — do it now so there's something to search manually.
    if (matchedByExistingId() && !query().trim()) {
      setMatchedByExistingId(false);
      prefillAndMaybeSearch();
    }
  };
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      innerClassName="modal-card lookup-inner"
      title="Search online"
    >
      {lookup.loading.on && (
        <div class="lookup-loading">
          <span class="spinner" />
          <span>{lookup.loading.label}</span>
        </div>
      )}

      {lookup.detail ? (
        <LookupDetailView
          release={lookup.detail}
          selectionCount={props.selectedPaths.length}
          matchedByExistingId={matchedByExistingId()}
          selectedTrackIndex={selectedTrackIndex()}
          onSelectTrack={setSelectedTrackIndex}
          onBack={onBack}
          onApply={() => {
            const release = lookup.detail;
            if (!release) return;
            props.onApply(release, props.selectedPaths.length === 1 ? selectedTrackIndex() : null);
            props.onClose();
            props.onToast("Online result staged into the tag panel — review it, then Save.");
          }}
        />
      ) : (
        <LookupSearchView
          query={query()}
          onQueryChange={setQuery}
          onSubmit={() => void runSearch(query())}
          searching={lookup.searching}
          discogsCredential={props.discogsCredential}
          status={lookup.status}
          candidates={lookup.candidates}
          onPick={onPick}
        />
      )}
    </Modal>
  );
}
