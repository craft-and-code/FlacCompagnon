import { createComputed, createMemo, createSignal, on, onCleanup } from "solid-js";
import type { MutableRef } from "../handles";
import { bindHandle } from "../handles";
// The tag panel: everything about the tags of the currently selected rows.
//
// It composes the pieces rather than implementing them — fields from
// `TagFields`, artwork from `CoverArt`, the edit buffer from `useTagEditor`,
// and the three pop-ins it can open. The imperative handle exists because the
// OS file-drop arrives as a Tauri window event, outside Solid: the app-level
// handler needs to ask "is the pointer over the cover box?" and, if an image
// lands there, hand it in.
import * as api from "../api";
import { PICTURE_TYPE_LABELS, commonDir, pictureTypeLabel } from "../format";
import type { CoverArt as CoverArtData, LookupRelease, TagSet } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { CoverArt } from "./CoverArt";
import { CoverModal } from "./CoverModal";
import { ExtendedTagsModal } from "./ExtendedTagsModal";
import { LatestRequest } from "./latestRequest";
import { LookupModal } from "./LookupModal";
import { TagFields } from "./TagFields";
import { TagPanelActions } from "./TagPanelActions";
import { TagPanelHead } from "./TagPanelHead";
import { TagValues } from "./TagValues";
import { TagPictureWarnings } from "./TagPictureWarnings";
import type { TagTextField } from "./tagLayout";
import "./TagPanel.css";
import { applyExtraEdits, commonReleaseId, distinctCovers, encoderValue, extendedRows } from "./tagSelection";
import type { DiscogsCredential } from "./useDiscogsCredential";
import { useTagEditor } from "./useTagEditor";
import type { useTagPanelMode } from "./useTagPanelMode";
export interface TagPanelHandle {
  /// Stage a dropped image only if the original selection and role remain
  /// active when its backend read finishes. A newer drop supersedes this one.
  importCover(read: () => Promise<CoverArtData>): Promise<void>;
  /// True while there's an unsaved edit (a field, the cover, or the
  /// compilation flag) for the current selection — the caller uses this to
  /// decide whether switching to a different selection needs confirming
  /// first, since by the time this component re-renders with new paths the
  /// edit buffer has already been wiped.
  isDirty(): boolean;
  /// Whether changing the tag panel mode would interrupt an edit or cover import.
  /// Silently discards the current edit buffer — used right before honoring
  /// a confirmed "switch selection anyway" so the wipe that would otherwise
  /// happen implicitly (see `useTagEditor`'s selection-key reset) is instead
  /// an explicit, intentional step.
  discardEdits(): void;
}
export interface TagPanelProps {
  width?: number | null;
  selectedPaths: string[];
  /// Tags for the selection, with unreadable/unsupported files already
  /// dropped — an empty array with a non-empty selection means "no taggable
  /// file here".
  tagSets: TagSet[];
  /// Every distinct file format in the selection (e.g. `["FLAC"]`, or
  /// `["FLAC", "MP3"]` for a mixed one) — passed through to the extended-tags
  /// pop-in, since extended tags (and what its "+" picker can offer) depend
  /// on the format.
  formats: string[];
  coverDragOver: boolean;
  discogsCredential: DiscogsCredential;
  /// A scan may still read the selected files while their staged edits are visible.
  savingBlocked: boolean;
  readingTags?: boolean;
  limitedArtwork?: boolean;
  onClose: () => void;
  onSaved: (paths: string[]) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
  handleRef?: MutableRef<TagPanelHandle | null>;
  tagMode: ReturnType<typeof useTagPanelMode>;
}
export function TagPanel(props: TagPanelProps) {
  // Snapshotted from CoverArt's `covers`/`index` at the moment the image is
  // clicked — not read live from `shownCovers` below, so an edit made while
  // the lightbox is open (unlikely, but the cover box stays interactive
  // behind it) can't shift what the lightbox is showing out from under it.
  const [lightbox, setLightbox] = createSignal<{
    covers: CoverArtData[];
    index: number;
  } | null>(null);
  const [extendedOpen, setExtendedOpen] = createSignal(false);
  const [lookupOpen, setLookupOpen] = createSignal(false);
  const [coverLoading, setCoverLoading] = createSignal(false);
  const [deleteCoverOpen, setDeleteCoverOpen] = createSignal(false);
  const [pictureType, setPictureType] = createSignal("CoverFront");
  const coverRequest = new LatestRequest();
  const cancelCoverImport = () => {
    coverRequest.cancel();
    setCoverLoading(false);
  };
  onCleanup(() => coverRequest.cancel());
  createComputed(
    on(() => JSON.stringify([props.selectedPaths, pictureType()]), cancelCoverImport, { defer: true }),
  );
  const mode = () => props.tagMode.mode();
  const canImportCover = () => mode() === "edit";
  const editor = useTagEditor({
    get paths() {
      return props.selectedPaths;
    },
    get tagSets() {
      return props.tagSets;
    },
    get onSaved() {
      return props.onSaved;
    },
    get onToast() {
      return props.onToast;
    },
  });
  const modeChangeBlocked = () => editor.dirty || coverLoading();
  const resetDraft = () => {
    cancelCoverImport();
    editor.reset();
  };
  const canSave = () =>
    !props.savingBlocked && !props.readingTags && editor.dirty && !editor.saving && !coverLoading();
  const covers = createMemo(() => distinctCovers(props.tagSets, pictureType()));
  const extended = createMemo(() => extendedRows(props.tagSets));
  // What the "Extended tags (N)" button's count shows — the base rows with
  // whatever's already staged in `editor.extraEdits` overlaid, so an add or
  // remove made in the pop-in is reflected immediately, not just after Save.
  const effectiveExtended = createMemo(() => applyExtraEdits(extended(), editor.extraEdits));
  const releaseId = createMemo(() => commonReleaseId(props.tagSets, props.selectedPaths.length));
  // The selected type shows its own staged image or deletion immediately;
  // edits to other types stay in the buffer without changing this view.
  const shownCovers = createMemo(() => {
    const staged = editor.pictureEdits[pictureType()];
    if (!staged) return covers();
    return staged.preview ? [staged.preview] : [];
  });
  bindHandle(
    props.handleRef,
    (() => ({
      async importCover(read: () => Promise<CoverArtData>) {
        if (!canImportCover()) throw new Error("Switch the tag panel to Edit to replace artwork.");
        setCoverLoading(true);
        const result = await coverRequest.run(read);
        if (!result.isCurrent() || result.status === "superseded") return;
        setCoverLoading(false);
        if (result.status === "success") editor.stageCover(result.value, pictureType());
        else throw result.error;
      },
      isDirty() {
        return editor.dirty;
      },
      discardEdits: resetDraft,
    }))(),
  );
  // Export every distinct image of the selected type into the selection's
  // common folder. The backend names front images "cover", back images
  // "back", and numbers additional images of that type.
  const extractCovers = async (toExtract: CoverArtData[]) => {
    if (toExtract.length === 0) return;
    const dir = commonDir(props.selectedPaths);
    if (!dir) {
      props.onToast("Select tracks that share an output folder to extract their artwork.", "error");
      return;
    }
    const role = pictureType();
    try {
      const written: string[] = [];
      for (let i = 0; i < toExtract.length; i++) {
        const c = toExtract[i];
        written.push(await api.extractCoverArt(dir, c.mime, c.data_base64, role, i + 1));
      }
      props.onToast(
        written.length === 1
          ? `Cover saved to ${written[0]}`
          : `${written.length} covers saved to ${dir}`,
      );
    } catch (e) {
      props.onToast(String(e), "error");
    }
  };
  const applyLookup = (release: LookupRelease, trackIndex: number | null) => {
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
    editor.setFields(patch);
    if (release.cover) {
      cancelCoverImport();
      const role = release.cover.picture_type;
      editor.stageCover(release.cover, role);
      setPictureType(role);
    }
  };
  const taggable = createMemo(() => props.tagSets.length > 0);
  return (
    <aside
      id="tag-sidebar"
      class="tag-panel"
      style={{ width: props.width == null ? undefined : `${props.width}px` }}
    >
      <TagPanelHead
        mode={mode()}
        dirty={modeChangeBlocked()}
        onModeChange={props.tagMode.choose}
        onClose={props.onClose}
      />

      <CoverArt
        covers={shownCovers()}
        pictureType={pictureType()}
        pictureTypes={Object.keys(PICTURE_TYPE_LABELS)}
        onTypeChange={(next) => {
          setPictureType(next);
          setLightbox(null);
        }}
        canImport={canImportCover()}
        dragOver={props.coverDragOver}
        loading={coverLoading()}
        onOpenLightbox={(covers, index) => setLightbox({ covers, index })}
        onDelete={mode() === "edit" ? () => setDeleteCoverOpen(true) : undefined}
        onExtract={extractCovers}
      />

      <div class="tag-panel-body">
        <TagPictureWarnings tagSets={props.tagSets} />
        {props.limitedArtwork && <p class="muted">Artwork previews cover a subset of this selection.</p>}
        {props.readingTags ? (
          <p class="muted" role="status">Reading tags for the selection…</p>
        ) : taggable() && mode() === "view" ? (
          <TagValues
            values={editor.values}
            compilation={editor.compilation}
            extended={effectiveExtended()}
            encoder={encoderValue(props.tagSets)}
            selectedPaths={props.selectedPaths}
            onToast={props.onToast}
          />
        ) : taggable() ? (
          <TagFields
            values={editor.values}
            onFieldChange={editor.setField}
            compilation={editor.compilation}
            onCompilationChange={editor.setCompilation}
            extendedCount={effectiveExtended().length}
            onOpenExtended={() => setExtendedOpen(true)}
            onOpenLookup={() => setLookupOpen(true)}
          />
        ) : (
          <p class="muted">Tags aren't available for this selection (unsupported format).</p>
        )}
      </div>

      <TagPanelActions
        hidden={mode() === "view"}
        canReset={(editor.dirty || coverLoading()) && !editor.saving}
        canSave={canSave()}
        onReset={resetDraft}
        onSave={() => {
          if (canSave()) void editor.save();
        }}
      />

      <ConfirmDialog
        open={deleteCoverOpen()}
        title={`Delete ${pictureTypeLabel(pictureType())}`}
        message={`Remove ${pictureTypeLabel(pictureType()).toLowerCase()} images from ${props.selectedPaths.length === 1 ? "this track" : `these ${props.selectedPaths.length} tracks`}? This takes effect once you hit Save.`}
        confirmLabel="Delete"
        danger
        onConfirm={() => {
          cancelCoverImport();
          editor.clearCover(pictureType());
          setDeleteCoverOpen(false);
        }}
        onCancel={() => setDeleteCoverOpen(false)}
      />
      <CoverModal
        covers={lightbox()?.covers ?? []}
        index={lightbox()?.index ?? 0}
        onNavigate={(index) => setLightbox((l) => (l ? { ...l, index } : l))}
        onClose={() => setLightbox(null)}
      />
      <ExtendedTagsModal
        open={extendedOpen()}
        rows={extended()}
        pendingEdits={editor.extraEdits}
        selectedPaths={props.selectedPaths}
        formats={props.formats}
        onClose={() => setExtendedOpen(false)}
        onSave={editor.mergeExtraEdits}
        onToast={props.onToast}
      />
      <LookupModal
        open={lookupOpen()}
        onClose={() => setLookupOpen(false)}
        selectedPaths={props.selectedPaths}
        existingReleaseId={releaseId()}
        prefill={{
          artist: editor.values.album_artist.value || editor.values.artist.value,
          album: editor.values.album.value,
        }}
        discogsCredential={props.discogsCredential}
        onApply={applyLookup}
        onToast={props.onToast}
      />
    </aside>
  );
}
